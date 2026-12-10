import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from beanie import PydanticObjectId
from pydantic import BaseModel

from app.core.enums import COMPANY_STATUS, TICKET_PRIORITY, TICKET_SOURCE, TICKET_STATUS
from app.core.notification_enum import NOTIFICATION_PRIORITY, NOTIFICATION_TYPE
from app.core.tenant import current_company, system_query
from app.db.models.company_model import CompanyModel
from app.db.models.support_ticket_model import (
    SupportTicketModel,
    TicketCustomer,
    TicketMeta,
    TicketSlaState,
)
from app.db.models.ticket_comment_model import TicketCommentModel
from app.db.models.ticket_settings_model import BusinessHours, SlaRule, TicketSettingsModel
from app.db.models.user_model import UserModel
from app.services.ticket_notification_service import notify_ticket
from app.services.ticket_sla_service import compute_due_dates, ensure_utc, sla_summary
from app.utils.custom_exception import AppException

ACTIVE_STATUSES = [TICKET_STATUS.OPEN.value, TICKET_STATUS.IN_PROGRESS.value, TICKET_STATUS.WAITING.value]
PUBLIC_HOURLY_CAP = 100
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _clean(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    return _CONTROL_CHARS.sub("", value).strip()


def _oid(value: Any, label: str = "id") -> PydanticObjectId:
    if not value or not PydanticObjectId.is_valid(str(value)):
        raise AppException(400, f"Invalid {label}")
    return PydanticObjectId(str(value))


def _user_oid(user: dict) -> PydanticObjectId:
    return _oid(user.get("_id") or user.get("id"), "user id")


def _user_name(user: dict) -> str:
    return " ".join(p for p in [user.get("firstName"), user.get("lastName")] if p) or "User"


def _company_oid() -> PydanticObjectId:
    cid = current_company.get()
    if not cid:
        raise AppException(403, "Company context missing")
    return PydanticObjectId(str(cid))


class _TicketMailCommand(BaseModel):
    requestId: str
    to: List[str]
    cc: List[str] = []
    bcc: List[str] = []
    subject: str
    body: str
    leadId: Optional[str] = None
    replyToMessageId: Optional[str] = None


class SupportTicketService:
    # ------------------------------------------------------------------ helpers
    async def _next_number(self, company_id: PydanticObjectId) -> str:
        counters = SupportTicketModel.get_pymongo_collection().database["ticket_counters"]
        doc = await counters.find_one_and_update(
            {"_id": str(company_id)}, {"$inc": {"seq": 1}}, upsert=True, return_document=True
        )
        return f"TKT-{1000 + int(doc['seq'])}"

    async def get_settings_doc(self, company_id: PydanticObjectId) -> TicketSettingsModel:
        settings = await TicketSettingsModel.find_one({"companyId": company_id})
        if not settings:
            settings = TicketSettingsModel(companyId=company_id)
            await settings.insert()
        return settings

    async def _users_map(self, ids) -> Dict[str, dict]:
        ids = [i for i in set(ids) if i]
        if not ids:
            return {}
        users = await UserModel.find({"_id": {"$in": ids}}).to_list()
        return {
            str(u.id): {"_id": str(u.id), "name": " ".join(p for p in [u.firstName, u.lastName] if p)}
            for u in users
        }

    def _serialize(self, ticket: SupportTicketModel, users: Dict[str, dict], now: datetime) -> dict:
        data = ticket.model_dump(mode="json")
        data["_id"] = data["id"] = str(ticket.id)
        data["assignee"] = users.get(str(ticket.assignedTo)) if ticket.assignedTo else None
        data["slaStatus"] = sla_summary(ticket, now)
        return data

    async def _log(self, ticket: SupportTicketModel, user: Optional[dict], message: str):
        await TicketCommentModel(
            companyId=ticket.companyId,
            ticketId=ticket.id,
            userId=_user_oid(user) if user else None,
            authorName=_user_name(user) if user else "System",
            kind="system",
            message=message,
            isInternal=True,
        ).insert()

    def _visibility_query(self, user: dict, see_all: bool) -> dict:
        query: Dict[str, Any] = {"deletedAt": None}
        if not see_all:
            query["assignedTo"] = _user_oid(user)
        return query

    async def _get_visible(self, ticket_id: str, user: dict, see_all: bool) -> SupportTicketModel:
        ticket = await SupportTicketModel.find_one(
            {"_id": _oid(ticket_id, "ticket id"), **self._visibility_query(user, see_all)}
        )
        if not ticket:
            raise AppException(404, "Ticket not found")
        return ticket

    async def _validate_assignee(self, assignee_id: Optional[str]) -> Optional[PydanticObjectId]:
        if not assignee_id:
            return None
        oid = _oid(assignee_id, "assignee id")
        user = await UserModel.find_one({"_id": oid, "deletedAt": None})
        if not user:
            raise AppException(404, "Assignee not found in your company")
        return oid

    async def _create_ticket(
        self,
        *,
        company_id: PydanticObjectId,
        settings: TicketSettingsModel,
        source: TICKET_SOURCE,
        customer: TicketCustomer,
        subject: str,
        description: str,
        category: Optional[str],
        priority: TICKET_PRIORITY,
        meta: Optional[TicketMeta] = None,
        created_by: Optional[PydanticObjectId] = None,
        assigned_to: Optional[PydanticObjectId] = None,
        assigned_by: Optional[PydanticObjectId] = None,
    ) -> SupportTicketModel:
        now = _now()
        rule = settings.rule_for(priority.value)
        resp_due, res_due = compute_due_dates(now, rule, settings.businessHours)
        ticket = SupportTicketModel(
            companyId=company_id,
            ticketNumber=await self._next_number(company_id),
            source=source,
            customer=customer,
            subject=subject,
            description=description,
            category=category,
            priority=priority,
            assignedTo=assigned_to,
            assignedBy=assigned_by,
            assignedAt=now if assigned_to else None,
            createdBy=created_by,
            meta=meta,
            createdAt=now,
            sla=TicketSlaState(
                firstResponseMinutes=rule.firstResponseMinutes,
                resolutionMinutes=rule.resolutionMinutes,
                firstResponseDueAt=resp_due,
                resolutionDueAt=res_due,
            ),
        )
        await ticket.insert()
        return ticket

    # ------------------------------------------------------------------ public API
    async def create_public(self, *, api_key: str, origin: Optional[str], user_agent: Optional[str], payload: dict) -> dict:
        key_hash = hashlib.sha256(api_key.encode()).hexdigest()
        with system_query():
            settings = await TicketSettingsModel.find_one({"apiKeyHash": key_hash})
            if not settings or not settings.enabled:
                raise AppException(401, "Invalid API key")

            company = await CompanyModel.find_one({"_id": settings.companyId})
            if not company or company.status != COMPANY_STATUS.ACTIVE:
                raise AppException(403, "Support is not available for this account")

            clean_origin = (origin or "").rstrip("/").lower()
            if settings.allowedOrigins and clean_origin and clean_origin not in settings.allowedOrigins:
                raise AppException(403, "This website is not allowed to submit tickets")

            recent = await SupportTicketModel.find(
                {
                    "companyId": settings.companyId,
                    "source": TICKET_SOURCE.WEBSITE.value,
                    "createdAt": {"$gte": _now() - timedelta(hours=1)},
                }
            ).count()
            if recent >= PUBLIC_HOURLY_CAP:
                raise AppException(429, "Too many tickets submitted. Please try again later.")

            category = _clean(payload.get("category"))
            if category not in settings.categories:
                category = settings.defaultCategory

            ticket = await self._create_ticket(
                company_id=settings.companyId,
                settings=settings,
                source=TICKET_SOURCE.WEBSITE,
                customer=TicketCustomer(
                    name=_clean(payload["name"]),
                    email=str(payload["email"]).lower(),
                    phone=_clean(payload.get("phone")),
                ),
                subject=_clean(payload["subject"]),
                description=_clean(payload["description"]),
                category=category,
                priority=TICKET_PRIORITY.MEDIUM,
                meta=TicketMeta(
                    pageUrl=_clean(payload.get("pageUrl")),
                    origin=clean_origin or None,
                    userAgent=(user_agent or "")[:300] or None,
                ),
                assigned_to=settings.defaultAssigneeId,
            )
            await self._log(ticket, None, "Ticket created from website")
            await notify_ticket(
                ticket,
                notification_type=NOTIFICATION_TYPE.TICKET_CREATED,
                title=f"New support ticket {ticket.ticketNumber}",
                body=f"{ticket.customer.name}: {ticket.subject}",
                include_admins=settings.defaultAssigneeId is None,
            )
        return {"ticketNumber": ticket.ticketNumber}

    # ------------------------------------------------------------------ CRM API
    async def create_manual(self, user: dict, payload: dict) -> dict:
        company_id = _company_oid()
        settings = await self.get_settings_doc(company_id)
        assignee = await self._validate_assignee(payload.get("assignedTo"))
        ticket = await self._create_ticket(
            company_id=company_id,
            settings=settings,
            source=TICKET_SOURCE.MANUAL,
            customer=TicketCustomer(
                name=_clean(payload["name"]), email=str(payload["email"]).lower(), phone=_clean(payload.get("phone"))
            ),
            subject=_clean(payload["subject"]),
            description=_clean(payload["description"]),
            category=_clean(payload.get("category")),
            priority=TICKET_PRIORITY(payload.get("priority") or TICKET_PRIORITY.MEDIUM.value),
            created_by=_user_oid(user),
            assigned_to=assignee,
            assigned_by=_user_oid(user) if assignee else None,
        )
        await self._log(ticket, user, f"Ticket created by {_user_name(user)}")
        if assignee:
            await notify_ticket(
                ticket,
                notification_type=NOTIFICATION_TYPE.TICKET_ASSIGNED,
                title=f"Ticket {ticket.ticketNumber} assigned to you",
                body=ticket.subject,
                exclude_user_id=_user_oid(user),
            )
        return {"_id": str(ticket.id), "ticketNumber": ticket.ticketNumber}

    async def get_all(self, user: dict, filters: dict, see_all: bool) -> dict:
        page = max(int(filters.get("page") or 1), 1)
        limit = min(max(int(filters.get("limit") or 10), 1), 100)
        query = self._visibility_query(user, see_all)

        if filters.get("status"):
            statuses = [s for s in str(filters["status"]).split(",") if s in {e.value for e in TICKET_STATUS}]
            if statuses:
                query["status"] = {"$in": statuses}
        if filters.get("priority"):
            priorities = [p for p in str(filters["priority"]).split(",") if p in {e.value for e in TICKET_PRIORITY}]
            if priorities:
                query["priority"] = {"$in": priorities}
        if filters.get("category"):
            query["category"] = str(filters["category"])

        assignee = filters.get("assignedTo")
        if assignee and see_all:
            if assignee == "me":
                query["assignedTo"] = _user_oid(user)
            elif assignee == "unassigned":
                query["assignedTo"] = None
            else:
                query["assignedTo"] = _oid(assignee, "assignee id")

        if filters.get("sla") == "breached":
            query["status"] = query.get("status") or {"$in": ACTIVE_STATUSES}
            query["$or"] = [
                {"sla.responseBreached": True, "sla.firstRespondedAt": None},
                {"sla.resolutionBreached": True},
            ]

        search = _clean(filters.get("search"))
        if search:
            pattern = {"$regex": re.escape(search[:100]), "$options": "i"}
            search_or = [
                {"ticketNumber": pattern},
                {"subject": pattern},
                {"customer.name": pattern},
                {"customer.email": pattern},
            ]
            if "$or" in query:
                query["$and"] = [{"$or": query.pop("$or")}, {"$or": search_or}]
            else:
                query["$or"] = search_or

        total = await SupportTicketModel.find(query).count()
        tickets = await (
            SupportTicketModel.find(query).sort("-createdAt").skip((page - 1) * limit).limit(limit).to_list()
        )
        users = await self._users_map([t.assignedTo for t in tickets])
        now = _now()
        return {
            "data": [self._serialize(t, users, now) for t in tickets],
            "pagination": {
                "page": page,
                "limit": limit,
                "total": total,
                "totalPages": (total + limit - 1) // limit,
            },
        }

    async def get_by_id(self, user: dict, ticket_id: str, see_all: bool) -> dict:
        ticket = await self._get_visible(ticket_id, user, see_all)
        users = await self._users_map([ticket.assignedTo])
        return self._serialize(ticket, users, _now())

    async def stats(self, user: dict, see_all: bool) -> dict:
        base = self._visibility_query(user, see_all)

        async def count(extra: dict) -> int:
            return await SupportTicketModel.find({**base, **extra}).count()

        breached_q = {
            "status": {"$in": ACTIVE_STATUSES},
            "$or": [
                {"sla.responseBreached": True, "sla.firstRespondedAt": None},
                {"sla.resolutionBreached": True},
            ],
        }
        return {
            "open": await count({"status": TICKET_STATUS.OPEN.value}),
            "inProgress": await count({"status": TICKET_STATUS.IN_PROGRESS.value}),
            "waiting": await count({"status": TICKET_STATUS.WAITING.value}),
            "resolved": await count({"status": TICKET_STATUS.RESOLVED.value}),
            "closed": await count({"status": TICKET_STATUS.CLOSED.value}),
            "slaBreached": await count(breached_q),
            "unassigned": await count({"assignedTo": None, "status": {"$in": ACTIVE_STATUSES}}),
        }

    def _unpause(self, ticket: SupportTicketModel, now: datetime):
        sla = ticket.sla
        if not sla.pausedAt:
            return
        paused_ms = max(int((now - ensure_utc(sla.pausedAt)).total_seconds() * 1000), 0)
        shift = timedelta(milliseconds=paused_ms)
        sla.pausedTotalMs += paused_ms
        sla.firstResponseDueAt = ensure_utc(sla.firstResponseDueAt) + shift
        sla.resolutionDueAt = ensure_utc(sla.resolutionDueAt) + shift
        sla.pausedAt = None

    def _apply_status(self, ticket: SupportTicketModel, new_status: TICKET_STATUS, now: datetime):
        old, sla = ticket.status, ticket.sla
        if new_status == TICKET_STATUS.WAITING:
            if sla.pausedAt is None:
                sla.pausedAt = now
        else:
            self._unpause(ticket, now)

        if new_status in (TICKET_STATUS.RESOLVED, TICKET_STATUS.CLOSED):
            if not sla.resolvedAt:
                sla.resolvedAt = now
                if now > ensure_utc(sla.resolutionDueAt):
                    sla.resolutionBreached = True
            if not sla.firstRespondedAt:
                sla.firstRespondedAt = now
                if now > ensure_utc(sla.firstResponseDueAt):
                    sla.responseBreached = True
            if new_status == TICKET_STATUS.CLOSED:
                ticket.closedAt = now
        elif old in (TICKET_STATUS.RESOLVED, TICKET_STATUS.CLOSED):
            sla.resolvedAt = None
            ticket.closedAt = None
            sla.resolutionBreached = now > ensure_utc(sla.resolutionDueAt)
        ticket.status = new_status

    async def update(self, user: dict, ticket_id: str, payload: dict, see_all: bool) -> dict:
        ticket = await self._get_visible(ticket_id, user, see_all)
        now = _now()
        changes: List[str] = []

        new_status = payload.get("status")
        if new_status and TICKET_STATUS(new_status) != ticket.status:
            new_status = TICKET_STATUS(new_status)
            changes.append(f"Status: {ticket.status.value} → {new_status.value}")
            self._apply_status(ticket, new_status, now)

        new_priority = payload.get("priority")
        if new_priority and TICKET_PRIORITY(new_priority) != ticket.priority:
            new_priority = TICKET_PRIORITY(new_priority)
            changes.append(f"Priority: {ticket.priority.value} → {new_priority.value}")
            settings = await self.get_settings_doc(ticket.companyId)
            rule = settings.rule_for(new_priority.value)
            resp_due, res_due = compute_due_dates(
                ensure_utc(ticket.createdAt), rule, settings.businessHours, ticket.sla.pausedTotalMs
            )
            sla = ticket.sla
            sla.firstResponseMinutes, sla.resolutionMinutes = rule.firstResponseMinutes, rule.resolutionMinutes
            sla.firstResponseDueAt, sla.resolutionDueAt = resp_due, res_due
            sla.responseWarnedAt = sla.resolutionWarnedAt = None
            sla.responseBreached = (ensure_utc(sla.firstRespondedAt) or now) > resp_due
            sla.resolutionBreached = (ensure_utc(sla.resolvedAt) or now) > res_due
            ticket.priority = new_priority

        if "category" in payload and payload["category"] != ticket.category:
            ticket.category = _clean(payload["category"]) or None
            changes.append(f"Category: {ticket.category or '—'}")

        if not changes:
            return await self.get_by_id(user, ticket_id, see_all)

        await ticket.save()
        await self._log(ticket, user, f"{_user_name(user)} updated — " + "; ".join(changes))
        users = await self._users_map([ticket.assignedTo])
        return self._serialize(ticket, users, now)

    async def assign(self, user: dict, ticket_id: str, assignee_id: Optional[str], see_all: bool) -> dict:
        ticket = await self._get_visible(ticket_id, user, see_all)
        assignee = await self._validate_assignee(assignee_id)
        if assignee == ticket.assignedTo:
            return await self.get_by_id(user, ticket_id, see_all)

        ticket.assignedTo = assignee
        ticket.assignedBy = _user_oid(user) if assignee else None
        ticket.assignedAt = _now() if assignee else None
        await ticket.save()

        users = await self._users_map([assignee])
        label = users.get(str(assignee), {}).get("name") if assignee else None
        await self._log(
            ticket, user, f"{_user_name(user)} assigned ticket to {label}" if assignee else f"{_user_name(user)} unassigned the ticket"
        )
        if assignee:
            await notify_ticket(
                ticket,
                notification_type=NOTIFICATION_TYPE.TICKET_ASSIGNED,
                title=f"Ticket {ticket.ticketNumber} assigned to you",
                body=ticket.subject,
                recipient_ids=[assignee],
                exclude_user_id=_user_oid(user),
            )
        return self._serialize(ticket, users, _now())

    async def add_comment(self, user: dict, ticket_id: str, payload: dict, see_all: bool) -> dict:
        ticket = await self._get_visible(ticket_id, user, see_all)
        now = _now()
        is_internal = bool(payload.get("isInternal"))
        clean_msg = _clean(payload["message"])
        email_sent = False
        email_error: Optional[str] = None

        if not is_internal and ticket.customer and ticket.customer.email:
            try:
                from app.services.gmail_service import GmailService

                cmd = _TicketMailCommand(
                    requestId=f"ticket-{ticket.id}-{secrets.token_hex(8)}",
                    to=[ticket.customer.email],
                    subject=f"Re: [{ticket.ticketNumber}] {ticket.subject}",
                    body=f"Hi {ticket.customer.name},\n\n{clean_msg}\n\n--\nTicket: {ticket.ticketNumber}",
                )
                await GmailService().send(user, cmd, [])
                email_sent = True
            except AppException as exc:
                email_error = exc.message
            except Exception:
                email_error = "Failed to send email via connected mailbox"

        comment = TicketCommentModel(
            companyId=ticket.companyId,
            ticketId=ticket.id,
            userId=_user_oid(user),
            authorName=_user_name(user),
            kind="comment",
            message=clean_msg,
            isInternal=is_internal,
            emailSent=email_sent,
            emailError=email_error,
        )
        await comment.insert()

        if not is_internal and not ticket.sla.firstRespondedAt:
            ticket.sla.firstRespondedAt = now
            if now > ensure_utc(ticket.sla.firstResponseDueAt):
                ticket.sla.responseBreached = True
            if ticket.status == TICKET_STATUS.OPEN:
                ticket.status = TICKET_STATUS.IN_PROGRESS
            await ticket.save()
        return self._serialize_comment(comment)

    def _serialize_comment(self, comment: TicketCommentModel) -> dict:
        data = comment.model_dump(mode="json")
        data["_id"] = data["id"] = str(comment.id)
        return data

    async def get_comments(self, user: dict, ticket_id: str, see_all: bool) -> List[dict]:
        ticket = await self._get_visible(ticket_id, user, see_all)
        comments = await TicketCommentModel.find({"ticketId": ticket.id}).sort("+createdAt").to_list()
        return [self._serialize_comment(c) for c in comments]

    async def delete(self, user: dict, ticket_id: str, see_all: bool) -> None:
        ticket = await self._get_visible(ticket_id, user, see_all)
        ticket.deletedAt = _now()
        await ticket.save()

    # ------------------------------------------------------------------ settings
    def _serialize_settings(self, settings: TicketSettingsModel) -> dict:
        data = settings.model_dump(mode="json", exclude={"apiKeyHash"})
        data["_id"] = data["id"] = str(settings.id)
        data["hasApiKey"] = bool(settings.apiKeyHash)
        return data

    async def get_settings(self) -> dict:
        return self._serialize_settings(await self.get_settings_doc(_company_oid()))

    async def update_settings(self, payload: dict) -> dict:
        settings = await self.get_settings_doc(_company_oid())
        if "enabled" in payload and payload["enabled"] is not None:
            settings.enabled = payload["enabled"]
        if payload.get("sla"):
            merged = dict(settings.sla)
            for priority, rule in payload["sla"].items():
                merged[priority] = SlaRule(**rule)
            settings.sla = merged
        if payload.get("businessHours") is not None:
            settings.businessHours = BusinessHours(**payload["businessHours"])
        if payload.get("allowedOrigins") is not None:
            settings.allowedOrigins = payload["allowedOrigins"]
        if payload.get("categories") is not None:
            settings.categories = payload["categories"]
        if "defaultCategory" in payload:
            settings.defaultCategory = _clean(payload["defaultCategory"]) or None
        if "defaultAssigneeId" in payload:
            settings.defaultAssigneeId = await self._validate_assignee(payload["defaultAssigneeId"])
        await settings.save()
        return self._serialize_settings(settings)

    async def regenerate_api_key(self) -> dict:
        settings = await self.get_settings_doc(_company_oid())
        raw_key = "tkt_" + secrets.token_urlsafe(32)
        settings.apiKeyHash = hashlib.sha256(raw_key.encode()).hexdigest()
        settings.apiKeyPrefix = raw_key[:10]
        settings.apiKeyCreatedAt = _now()
        await settings.save()
        # The plaintext key is returned exactly once and never stored.
        return {"apiKey": raw_key, "apiKeyPrefix": settings.apiKeyPrefix}
