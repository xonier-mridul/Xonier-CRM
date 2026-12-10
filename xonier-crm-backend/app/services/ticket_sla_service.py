"""Pure SLA helpers: due-date calculation (24x7 or business hours) and live SLA state."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from app.utils.timezone_utils import resolve_timezone

WARN_RATIO = 0.2  # warn when <= 20% of the SLA window is left


def ensure_utc(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _hhmm(value: str):
    hour, minute = value.split(":")
    return int(hour), int(minute)


def add_sla_minutes(start: datetime, minutes: int, business_hours) -> datetime:
    """Add `minutes` to `start`; only working minutes count when business hours are enabled."""
    start = ensure_utc(start)
    if not business_hours or not business_hours.enabled:
        return start + timedelta(minutes=minutes)

    zone = resolve_timezone(business_hours.timezone)
    start_h, start_m = _hhmm(business_hours.start)
    end_h, end_m = _hhmm(business_hours.end)
    days = set(business_hours.days or [0, 1, 2, 3, 4])

    cursor = start.astimezone(zone)
    remaining = float(minutes)
    for _ in range(800):  # hard guard (~2 years of days)
        if cursor.weekday() in days:
            day_start = cursor.replace(hour=start_h, minute=start_m, second=0, microsecond=0)
            day_end = cursor.replace(hour=end_h, minute=end_m, second=0, microsecond=0)
            if cursor < day_start:
                cursor = day_start
            if cursor < day_end:
                available = (day_end - cursor).total_seconds() / 60
                if remaining <= available:
                    return (cursor + timedelta(minutes=remaining)).astimezone(timezone.utc)
                remaining -= available
        cursor = (cursor + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return start + timedelta(minutes=minutes)


def compute_due_dates(created_at: datetime, rule, business_hours, paused_total_ms: int = 0):
    shift = timedelta(milliseconds=paused_total_ms)
    return (
        add_sla_minutes(created_at, rule.firstResponseMinutes, business_hours) + shift,
        add_sla_minutes(created_at, rule.resolutionMinutes, business_hours) + shift,
    )


def phase_state(due_at, done_at, started_at, now, paused: bool) -> dict:
    """state: met | breached | paused | due_soon | on_track."""
    due_at, done_at, started_at = ensure_utc(due_at), ensure_utc(done_at), ensure_utc(started_at)
    base = {"dueAt": due_at.isoformat() if due_at else None}
    if done_at:
        return {**base, "state": "breached" if done_at > due_at else "met", "remainingMs": 0}
    remaining_ms = int((due_at - now).total_seconds() * 1000)
    if paused:
        return {**base, "state": "paused", "remainingMs": max(remaining_ms, 0)}
    if remaining_ms <= 0:
        return {**base, "state": "breached", "remainingMs": remaining_ms}
    window_ms = max((due_at - started_at).total_seconds() * 1000, 1)
    state = "due_soon" if remaining_ms <= window_ms * WARN_RATIO else "on_track"
    return {**base, "state": state, "remainingMs": remaining_ms}


def sla_summary(ticket, now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    sla = ticket.sla
    paused = sla.pausedAt is not None
    return {
        "response": phase_state(sla.firstResponseDueAt, sla.firstRespondedAt, ticket.createdAt, now, paused),
        "resolution": phase_state(sla.resolutionDueAt, sla.resolvedAt, ticket.createdAt, now, paused),
        "paused": paused,
    }
