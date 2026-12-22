"""Batch call-duration summary enrichment for Leads and Deals."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Iterable, Optional

from bson import DBRef, ObjectId

from app.core.tenant import current_company
from app.db.models.activity_model import ActivityModel
from app.db.models.call_session_model import CallSessionModel


def _ref_oid(val: Any) -> Optional[ObjectId]:
    if val is None:
        return None
    if isinstance(val, ObjectId):
        return val
    if isinstance(val, DBRef):
        return val.id if isinstance(val.id, ObjectId) else (ObjectId(str(val.id)) if ObjectId.is_valid(str(val.id)) else None)
    if isinstance(val, dict):
        raw = val.get("$id") or val.get("id") or val.get("_id")
        return ObjectId(str(raw)) if raw and ObjectId.is_valid(str(raw)) else None
    raw = getattr(val, "id", val)
    return ObjectId(str(raw)) if raw and ObjectId.is_valid(str(raw)) else None


def _utc(value: Any) -> Optional[datetime]:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def empty_call_summary() -> Dict[str, Any]:
    return {
        "totalCalls": 0,
        "connectedCalls": 0,
        "totalTalkTimeSec": 0,
        "avgDurationSec": 0,
        "longestCallSec": 0,
        "zeroDurationCalls": 0,
        "lastCallAt": None,
        "lastCallDurationSec": None,
    }


async def get_call_summaries_for_leads(
    lead_ids: Iterable[Any],
    company_id: Optional[Any] = None,
) -> Dict[str, Dict[str, Any]]:
    """Return per-lead call count & verified talk-time summaries in 2 batch queries."""
    oids = list({oid for raw in lead_ids if (oid := _ref_oid(raw)) is not None})
    if not oids:
        return {}

    cid = _ref_oid(company_id) if company_id is not None else _ref_oid(current_company.get())
    tenant_clause: Dict[str, Any] = {"companyId": cid} if cid else {}

    buckets: Dict[str, Dict[str, Any]] = {}
    seen_sessions: set[ObjectId] = set()
    seen_time_buckets: set[tuple] = set()

    def _record(lid: ObjectId, at: Optional[datetime], duration: int, connected: bool) -> None:
        key = str(lid)
        entry = buckets.get(key)
        if entry is None:
            entry = {
                "totalCalls": 0,
                "connectedCalls": 0,
                "totalTalkTimeSec": 0,
                "verifiedTalkCalls": 0,
                "longestCallSec": 0,
                "zeroDurationCalls": 0,
                "lastCallDt": None,
                "lastCallDurationSec": None,
            }
            buckets[key] = entry
        entry["totalCalls"] += 1
        if connected:
            entry["connectedCalls"] += 1
        if duration > 0:
            entry["totalTalkTimeSec"] += duration
            entry["verifiedTalkCalls"] += 1
            if duration > entry["longestCallSec"]:
                entry["longestCallSec"] = duration
        else:
            entry["zeroDurationCalls"] += 1
        if at and (entry["lastCallDt"] is None or at > entry["lastCallDt"]):
            entry["lastCallDt"] = at
            entry["lastCallDurationSec"] = duration

    # 1) ActivityModel call records (call_made or connectStatus updates)
    act_query = {
        **tenant_clause,
        "entityType": "lead",
        "entityId": {"$in": oids},
        "$or": [
            {"action": "call_made"},
            {"action": "updated", "metadata.connectStatus": {"$exists": True, "$ne": None}},
        ],
    }
    act_cursor = ActivityModel.get_pymongo_collection().find(
        act_query,
        {"entityId": 1, "userId": 1, "metadata": 1, "createdAt": 1},
    ).sort([("createdAt", -1), ("_id", -1)])

    async for row in act_cursor:
        lid = _ref_oid(row.get("entityId"))
        if not lid:
            continue
        meta = row.get("metadata") or {}
        sess_oid = _ref_oid(meta.get("callSessionId"))
        if sess_oid:
            if sess_oid in seen_sessions:
                continue
            seen_sessions.add(sess_oid)
        at = _utc(meta.get("callCompletedAt")) or _utc(row.get("createdAt"))
        owner = _ref_oid(row.get("userId"))
        if at and owner:
            seen_time_buckets.add((lid, owner, int(at.timestamp() // 90)))
        outcome = str(meta.get("connectStatus") or "").lower()
        try:
            duration = max(0, int(meta.get("callDuration") or 0))
        except (TypeError, ValueError, OverflowError):
            duration = 0
        connected = duration > 0 or bool(outcome and outcome not in {"not_connected", "not_reached", "wrong_number"})
        _record(lid, at, duration, connected)

    # 2) CallSessionModel click-to-call / mobile dialer sessions
    cs_query = {
        **tenant_clause,
        "leadId": {"$in": oids},
        "$or": [
            {"status": {"$in": ["ended", "dialing"]}},
            {"disposition": {"$ne": None}},
        ],
    }
    cs_cursor = CallSessionModel.get_pymongo_collection().find(
        cs_query,
        {"leadId": 1, "agentId": 1, "durationSec": 1, "disposition": 1, "endedAt": 1, "dialedAt": 1, "requestedAt": 1},
    )
    async for cs in cs_cursor:
        if cs.get("_id") in seen_sessions:
            continue
        lid = _ref_oid(cs.get("leadId"))
        if not lid:
            continue
        at = _utc(cs.get("endedAt")) or _utc(cs.get("dialedAt")) or _utc(cs.get("requestedAt"))
        owner = _ref_oid(cs.get("agentId"))
        if at and owner:
            b = int(at.timestamp() // 90)
            if (lid, owner, b) in seen_time_buckets or (lid, owner, b - 1) in seen_time_buckets or (lid, owner, b + 1) in seen_time_buckets:
                continue
            seen_time_buckets.add((lid, owner, b))
        disposition = str(cs.get("disposition") or "").lower()
        try:
            duration = max(0, int(cs.get("durationSec") or 0))
        except (TypeError, ValueError, OverflowError):
            duration = 0
        connected = duration > 0 or disposition == "connected"
        _record(lid, at, duration, connected)

    out: Dict[str, Dict[str, Any]] = {}
    for key, e in buckets.items():
        base = e["verifiedTalkCalls"] if e["verifiedTalkCalls"] > 0 else e["connectedCalls"]
        avg_sec = round(e["totalTalkTimeSec"] / base) if base > 0 else 0
        out[key] = {
            "totalCalls": e["totalCalls"],
            "connectedCalls": e["connectedCalls"],
            "totalTalkTimeSec": e["totalTalkTimeSec"],
            "avgDurationSec": avg_sec,
            "longestCallSec": e["longestCallSec"],
            "zeroDurationCalls": e["zeroDurationCalls"],
            "lastCallAt": e["lastCallDt"].isoformat() if e["lastCallDt"] else None,
            "lastCallDurationSec": e["lastCallDurationSec"],
        }
    return out
