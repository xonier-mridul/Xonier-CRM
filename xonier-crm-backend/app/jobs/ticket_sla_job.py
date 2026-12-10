"""Flags SLA breaches / near-breaches on open support tickets and notifies the team."""
import logging
from datetime import datetime, timedelta, timezone

from app.core.enums import TICKET_STATUS
from app.core.notification_enum import NOTIFICATION_PRIORITY, NOTIFICATION_TYPE
from app.core.tenant import bypass_scope
from app.db.models.support_ticket_model import SupportTicketModel
from app.services.ticket_notification_service import notify_ticket
from app.services.ticket_sla_service import WARN_RATIO, ensure_utc

logger = logging.getLogger(__name__)

_OPEN_STATES = [TICKET_STATUS.OPEN.value, TICKET_STATUS.IN_PROGRESS.value]


async def _check_phase(ticket, *, label, due_at, started_at, now, breached_attr, warned_attr):
    """Returns 'breached' / 'warning' when a notification is due, else None. Mutates ticket.sla flags."""
    sla = ticket.sla
    due_at, started_at = ensure_utc(due_at), ensure_utc(started_at)
    if now >= due_at:
        setattr(sla, breached_attr, True)
        return "breached"
    warn_at = due_at - timedelta(seconds=(due_at - started_at).total_seconds() * WARN_RATIO)
    if now >= warn_at and getattr(sla, warned_attr) is None:
        setattr(sla, warned_attr, now)
        return "warning"
    return None


async def check_ticket_sla():
    token = bypass_scope.set(True)
    try:
        now = datetime.now(timezone.utc)
        tickets = await SupportTicketModel.find(
            {
                "status": {"$in": _OPEN_STATES},
                "deletedAt": None,
                "sla.pausedAt": None,
                "$or": [
                    {"sla.firstRespondedAt": None, "sla.responseBreached": False},
                    {"sla.resolutionBreached": False},
                ],
            }
        ).limit(500).to_list()

        for ticket in tickets:
            try:
                sla = ticket.sla
                events = []

                if sla.firstRespondedAt is None and not sla.responseBreached:
                    result = await _check_phase(
                        ticket, label="first response", due_at=sla.firstResponseDueAt, started_at=ticket.createdAt,
                        now=now, breached_attr="responseBreached", warned_attr="responseWarnedAt",
                    )
                    if result:
                        events.append(("first response", result))

                if not sla.resolutionBreached:
                    result = await _check_phase(
                        ticket, label="resolution", due_at=sla.resolutionDueAt, started_at=ticket.createdAt,
                        now=now, breached_attr="resolutionBreached", warned_attr="resolutionWarnedAt",
                    )
                    if result:
                        events.append(("resolution", result))

                if not events:
                    continue

                await ticket.save()
                for label, result in events:
                    breached = result == "breached"
                    await notify_ticket(
                        ticket,
                        notification_type=(
                            NOTIFICATION_TYPE.TICKET_SLA_BREACHED if breached else NOTIFICATION_TYPE.TICKET_SLA_WARNING
                        ),
                        title=(
                            f"SLA breached: {ticket.ticketNumber}"
                            if breached
                            else f"SLA due soon: {ticket.ticketNumber}"
                        ),
                        body=(
                            f"{label.capitalize()} SLA {'was missed' if breached else 'is about to be missed'} "
                            f"for \"{ticket.subject}\"."
                        ),
                        priority=NOTIFICATION_PRIORITY.URGENT if breached else NOTIFICATION_PRIORITY.HIGH,
                        include_admins=breached,
                    )
            except Exception:
                logger.exception("ticket SLA check failed for %s", getattr(ticket, "ticketNumber", "?"))
    finally:
        bypass_scope.reset(token)
