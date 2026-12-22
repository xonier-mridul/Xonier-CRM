"""Sales Calling KPA (Key Performance Area) targets, department scoping & scoring engine."""
from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from bson import DBRef, ObjectId

from app.core.enums import DEPARTMENT_TYPE
from app.db.db import Client
from app.core.config import get_setting
from app.db.models.activity_model import ActivityModel
from app.db.models.call_session_model import CallSessionModel
from app.db.models.calender_event_model import CalenderEventModel
from app.db.models.deal_model import DealModel
from app.db.models.next_action_model import NextActionModel
from app.db.models.quotation_model import QuotationModel
from app.db.models.team_category_model import TeamCategoryModel, infer_department_type
from app.db.models.team_model import TeamModel
from app.db.models.user_model import UserModel
from app.utils.custom_exception import AppException

COLLECTION = "sales_kpa_settings"

DEFAULT_DAILY_TARGETS = {
    "calls": 60,
    "connectedCalls": 20,
    "talkTimeMinutes": 90,
    "meaningfulCalls": 6,
    "followUps": 10,
}

DEFAULT_WEIGHTS = {
    "talkTime": 35,
    "connectedCalls": 20,
    "calls": 15,
    "meaningfulCalls": 15,
    "followUps": 15,
}

DEFAULT_MONTHLY_KRA_TARGETS = {
    "revenue": 500000,
    "wonDeals": 5,
    "demosConducted": 12,
    "proposalsShared": 15,
}

DEFAULT_KRA_WEIGHTS = {
    "revenue": 50,
    "wonDeals": 25,
    "demosConducted": 15,
    "proposalsShared": 10,
}

# Non-sales departments that must never be included by default in Calling KPA.
EXCLUDED_DEFAULT_TYPES = {DEPARTMENT_TYPE.DEVELOPMENT.value, DEPARTMENT_TYPE.HR.value}


def _db():
    return Client[get_setting().DATABASE_NAME]


def _collection(model):
    return model.get_pymongo_collection()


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


def _zone(tz_name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def _count_working_days(start: date, end: date, working_days_per_week: int = 5) -> int:
    """Count elapsed working days between start and end inclusive (Mon..Fri for 5, Mon..Sat for 6)."""
    if end < start:
        return 1
    max_weekday = max(4, min(6, working_days_per_week - 1))  # 4=Fri, 5=Sat, 6=Sun
    days = 0
    cur = start
    while cur <= end:
        if cur.weekday() <= max_weekday:
            days += 1
        cur += timedelta(days=1)
    return max(1, days)


def compute_kpa_score(
    actuals: Dict[str, int],
    targets: Dict[str, int],
    weights: Dict[str, int],
) -> Dict[str, Any]:
    """Compute weighted KPA score (0-100) with per-pillar capping so gaming dials cannot hide 0 talk time."""
    pillars_spec = [
        ("talkTime", "Talk Time", actuals.get("talkTimeSeconds", 0), max(0, targets.get("talkTimeMinutes", 0)) * 60, "duration"),
        ("connectedCalls", "Connected Calls", actuals.get("connectedCalls", 0), max(0, targets.get("connectedCalls", 0)), "count"),
        ("calls", "Total Calls", actuals.get("calls", 0), max(0, targets.get("calls", 0)), "count"),
        ("meaningfulCalls", "Meaningful Calls (≥2m)", actuals.get("meaningfulCalls", 0), max(0, targets.get("meaningfulCalls", 0)), "count"),
        ("followUps", "Follow-ups & Meetings", actuals.get("followUps", 0), max(0, targets.get("followUps", 0)), "count"),
    ]

    total_active_weight = 0
    weighted_sum = 0.0
    pillars: Dict[str, Dict[str, Any]] = {}
    gaps: List[str] = []

    for key, label, actual, target, unit in pillars_spec:
        weight = max(0, int(weights.get(key, 0)))
        if target > 0:
            raw_pct = round((actual / target) * 100)
            capped_pct = min(100.0, (actual / target) * 100.0)
            remaining = max(0, target - actual)
        else:
            raw_pct = 100 if actual > 0 else 0
            capped_pct = 100.0 if actual > 0 else 0.0
            remaining = 0

        if weight > 0 and target > 0:
            total_active_weight += weight
            weighted_sum += capped_pct * weight

        pillars[key] = {
            "label": label,
            "actual": actual,
            "target": target,
            "unit": unit,
            "pct": raw_pct,
            "cappedPct": round(capped_pct),
            "remaining": remaining,
            "weight": weight,
            "achieved": target > 0 and actual >= target,
        }

        if remaining > 0 and weight > 0:
            if unit == "duration":
                rem_min = max(1, round(remaining / 60))
                gaps.append(f"{rem_min}m talk time short")
            else:
                gaps.append(f"{remaining} {label.lower()} short")

    score = round(weighted_sum / total_active_weight) if total_active_weight > 0 else 0
    if score >= 100:
        status = "achieved"
    elif score >= 75:
        status = "on_track"
    elif score >= 50:
        status = "needs_push"
    else:
        status = "lagging"

    return {
        "score": score,
        "status": status,
        "pillars": pillars,
        "gaps": gaps[:3],
    }


def compute_kra_score(
    actuals: Dict[str, float],
    targets: Dict[str, float],
    weights: Dict[str, int],
    currency: str = "USD",
) -> Dict[str, Any]:
    """Compute weighted Monthly KRA (Key Result Area) score (0-100) for revenue & closing outcomes."""
    pillars_spec = [
        ("revenue", "Sales Revenue", float(actuals.get("revenue", 0.0)), max(0.0, float(targets.get("revenue", 0))), "money"),
        ("wonDeals", "Deals Closed (Won)", int(actuals.get("wonDeals", 0)), max(0, int(targets.get("wonDeals", 0))), "count"),
        ("demosConducted", "Demos Conducted", int(actuals.get("demosConducted", 0)), max(0, int(targets.get("demosConducted", 0))), "count"),
        ("proposalsShared", "Proposals Shared", int(actuals.get("proposalsShared", 0)), max(0, int(targets.get("proposalsShared", 0))), "count"),
    ]

    total_active_weight = 0
    weighted_sum = 0.0
    pillars: Dict[str, Dict[str, Any]] = {}
    gaps: List[str] = []

    for key, label, actual, target, unit in pillars_spec:
        weight = max(0, int(weights.get(key, 0)))
        if target > 0:
            raw_pct = round((actual / target) * 100)
            capped_pct = min(100.0, (actual / target) * 100.0)
            remaining = max(0.0, target - actual)
        else:
            raw_pct = 100 if actual > 0 else 0
            capped_pct = 100.0 if actual > 0 else 0.0
            remaining = 0.0

        if weight > 0 and target > 0:
            total_active_weight += weight
            weighted_sum += capped_pct * weight

        pillars[key] = {
            "label": label,
            "actual": round(actual, 2) if unit == "money" else int(actual),
            "target": round(target, 2) if unit == "money" else int(target),
            "unit": unit,
            "pct": raw_pct,
            "cappedPct": round(capped_pct),
            "remaining": round(remaining, 2) if unit == "money" else int(remaining),
            "weight": weight,
            "achieved": target > 0 and actual >= target,
        }

        if remaining > 0 and weight > 0:
            if unit == "money":
                gaps.append(f"{currency} {int(round(remaining)):,} revenue short")
            else:
                gaps.append(f"{int(remaining)} {label.lower()} short")

    score = round(weighted_sum / total_active_weight) if total_active_weight > 0 else 0
    if score >= 100:
        status = "achieved"
    elif score >= 75:
        status = "on_track"
    elif score >= 50:
        status = "needs_push"
    else:
        status = "lagging"

    return {
        "score": score,
        "status": status,
        "pillars": pillars,
        "gaps": gaps[:3],
    }


def _default_settings_doc(company_oid: ObjectId) -> Dict[str, Any]:
    return {
        "companyId": company_oid,
        "dailyTargets": dict(DEFAULT_DAILY_TARGETS),
        "weights": dict(DEFAULT_WEIGHTS),
        "monthlyKraTargets": dict(DEFAULT_MONTHLY_KRA_TARGETS),
        "kraWeights": dict(DEFAULT_KRA_WEIGHTS),
        "workingDaysPerWeek": 5,
        "enabledDepartmentIds": [],  # empty = automatically all departments with departmentType == 'sales'
        "agentOverrides": {},        # { userId: { calls?, connectedCalls?, talkTimeMinutes?, meaningfulCalls?, followUps? } }
        "agentKraOverrides": {},     # { userId: { revenue?, wonDeals?, demosConducted?, proposalsShared? } }
    }


async def get_kpa_settings(company_id: Any) -> Dict[str, Any]:
    cid = _ref_oid(company_id)
    if not cid:
        raise AppException(403, "Company context required")
    doc = await _db()[COLLECTION].find_one({"companyId": cid})
    base = _default_settings_doc(cid)
    if doc:
        base["dailyTargets"] = {**DEFAULT_DAILY_TARGETS, **(doc.get("dailyTargets") or {})}
        base["weights"] = {**DEFAULT_WEIGHTS, **(doc.get("weights") or {})}
        base["monthlyKraTargets"] = {**DEFAULT_MONTHLY_KRA_TARGETS, **(doc.get("monthlyKraTargets") or {})}
        base["kraWeights"] = {**DEFAULT_KRA_WEIGHTS, **(doc.get("kraWeights") or {})}
        base["workingDaysPerWeek"] = int(doc.get("workingDaysPerWeek") or 5)
        base["enabledDepartmentIds"] = [str(x) for x in (doc.get("enabledDepartmentIds") or [])]
        base["agentOverrides"] = doc.get("agentOverrides") or {}
        base["agentKraOverrides"] = doc.get("agentKraOverrides") or {}
    return {
        "dailyTargets": base["dailyTargets"],
        "weights": base["weights"],
        "monthlyKraTargets": base["monthlyKraTargets"],
        "kraWeights": base["kraWeights"],
        "workingDaysPerWeek": base["workingDaysPerWeek"],
        "enabledDepartmentIds": base["enabledDepartmentIds"],
        "agentOverrides": base["agentOverrides"],
        "agentKraOverrides": base["agentKraOverrides"],
    }


async def save_kpa_settings(company_id: Any, payload: Dict[str, Any], actor_id: Optional[str] = None) -> Dict[str, Any]:
    cid = _ref_oid(company_id)
    if not cid:
        raise AppException(403, "Company context required")
    existing = await get_kpa_settings(cid)

    daily_targets = {**existing["dailyTargets"], **(payload.get("dailyTargets") or {})}
    weights = {**existing["weights"], **(payload.get("weights") or {})}
    monthly_kra = {**existing["monthlyKraTargets"], **(payload.get("monthlyKraTargets") or {})}
    kra_weights = {**existing["kraWeights"], **(payload.get("kraWeights") or {})}
    working_days = int(payload.get("workingDaysPerWeek") or existing["workingDaysPerWeek"])
    if working_days < 1 or working_days > 7:
        raise AppException(422, "workingDaysPerWeek must be between 1 and 7")

    for k, v in daily_targets.items():
        if int(v) < 0:
            raise AppException(422, f"Target '{k}' cannot be negative")
        daily_targets[k] = int(v)

    for k, v in weights.items():
        if int(v) < 0 or int(v) > 100:
            raise AppException(422, f"Weight '{k}' must be between 0 and 100")
        weights[k] = int(v)

    for k, v in monthly_kra.items():
        num = float(v) if k == "revenue" else int(v)
        if num < 0:
            raise AppException(422, f"Monthly KRA target '{k}' cannot be negative")
        monthly_kra[k] = round(num, 2) if k == "revenue" else int(num)

    for k, v in kra_weights.items():
        if int(v) < 0 or int(v) > 100:
            raise AppException(422, f"KRA weight '{k}' must be between 0 and 100")
        kra_weights[k] = int(v)

    if sum(weights.values()) <= 0:
        raise AppException(422, "At least one KPA weight must be greater than 0")
    if sum(kra_weights.values()) <= 0:
        raise AppException(422, "At least one KRA weight must be greater than 0")

    enabled_depts = (
        [str(x) for x in payload["enabledDepartmentIds"]]
        if "enabledDepartmentIds" in payload and payload["enabledDepartmentIds"] is not None
        else existing["enabledDepartmentIds"]
    )

    overrides = dict(existing["agentOverrides"])
    if "agentOverrides" in payload and isinstance(payload["agentOverrides"], dict):
        for uid, ov in payload["agentOverrides"].items():
            if not ov:
                overrides.pop(str(uid), None)
            else:
                overrides[str(uid)] = {
                    k: max(0, int(v))
                    for k, v in ov.items()
                    if k in DEFAULT_DAILY_TARGETS and v is not None
                }

    kra_overrides = dict(existing["agentKraOverrides"])
    if "agentKraOverrides" in payload and isinstance(payload["agentKraOverrides"], dict):
        for uid, ov in payload["agentKraOverrides"].items():
            if not ov:
                kra_overrides.pop(str(uid), None)
            else:
                kra_overrides[str(uid)] = {
                    k: (round(max(0.0, float(v)), 2) if k == "revenue" else max(0, int(v)))
                    for k, v in ov.items()
                    if k in DEFAULT_MONTHLY_KRA_TARGETS and v is not None
                }

    now = datetime.now(timezone.utc)
    await _db()[COLLECTION].update_one(
        {"companyId": cid},
        {
            "$set": {
                "dailyTargets": daily_targets,
                "weights": weights,
                "monthlyKraTargets": monthly_kra,
                "kraWeights": kra_weights,
                "workingDaysPerWeek": working_days,
                "enabledDepartmentIds": enabled_depts,
                "agentOverrides": overrides,
                "agentKraOverrides": kra_overrides,
                "updatedBy": str(actor_id) if actor_id else None,
                "updatedAt": now,
            },
            "$setOnInsert": {"createdAt": now},
        },
        upsert=True,
    )
    return await get_kpa_settings(cid)


async def resolve_sales_kpa_roster(
    company_oid: ObjectId,
    enabled_dept_ids: List[str],
    filter_department_id: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Dict[ObjectId, str], Dict[str, List[Dict[str, Any]]]]:
    """
    Resolve only Sales-eligible departments & their active agents.
    Developers (development) and HR (hr) are excluded by default even if departments have custom names.
    """
    all_depts: List[Dict[str, Any]] = []
    dept_by_id: Dict[str, Dict[str, Any]] = {}
    async for cat in _collection(TeamCategoryModel).find(
        {"companyId": company_oid, "deletedAt": None, "isActive": {"$ne": False}},
        {"name": 1, "departmentType": 1},
    ):
        did = str(cat["_id"])
        dtype = infer_department_type(cat.get("name"), cat.get("departmentType"))
        item = {"id": did, "name": cat.get("name") or "Department", "departmentType": dtype}
        all_depts.append(item)
        dept_by_id[did] = item

    enabled_set = set(enabled_dept_ids or [])
    if enabled_set:
        eligible_depts = [d for d in all_depts if d["id"] in enabled_set and d["departmentType"] not in EXCLUDED_DEFAULT_TYPES]
    else:
        eligible_depts = [d for d in all_depts if d["departmentType"] == DEPARTMENT_TYPE.SALES.value]

    eligible_ids = {d["id"] for d in eligible_depts}
    if filter_department_id:
        if filter_department_id not in eligible_ids:
            return all_depts, eligible_depts, {}, {}
        active_dept_ids = {filter_department_id}
    else:
        active_dept_ids = eligible_ids

    if not active_dept_ids:
        return all_depts, eligible_depts, {}, {}

    member_depts: Dict[str, List[Dict[str, Any]]] = {}
    member_oids: set[ObjectId] = set()

    # 1) Team membership -> Team.category
    active_dept_oids = [ObjectId(did) for did in active_dept_ids if ObjectId.is_valid(did)]
    async for team in _collection(TeamModel).find(
        {"companyId": company_oid, "deletedAt": None, "category": {"$in": active_dept_oids}},
        {"members": 1, "manager": 1, "category": 1},
    ):
        cat_oid = _ref_oid(team.get("category"))
        if not cat_oid or str(cat_oid) not in active_dept_ids:
            continue
        dept_meta = dept_by_id.get(str(cat_oid))
        for raw_u in list(team.get("members") or []) + list(team.get("manager") or []):
            uoid = _ref_oid(raw_u)
            if not uoid:
                continue
            member_oids.add(uoid)
            if dept_meta:
                lst = member_depts.setdefault(str(uoid), [])
                if not any(d["id"] == dept_meta["id"] for d in lst):
                    lst.append(dept_meta)

    # 2) Direct user -> department link (UserModel.department)
    async for u in _collection(UserModel).find(
        {
            "companyId": company_oid,
            "deletedAt": None,
            "status": {"$nin": ["deleted", "inactive", "suspended"]},
            "$or": [
                {"department": {"$in": active_dept_oids}},
                {"department.$id": {"$in": active_dept_oids}},
            ],
        },
        {"firstName": 1, "lastName": 1, "email": 1, "department": 1},
    ):
        uoid = u["_id"]
        dept_oid = _ref_oid(u.get("department"))
        if dept_oid and str(dept_oid) in active_dept_ids:
            member_oids.add(uoid)
            dept_meta = dept_by_id.get(str(dept_oid))
            if dept_meta:
                lst = member_depts.setdefault(str(uoid), [])
                if not any(d["id"] == dept_meta["id"] for d in lst):
                    lst.append(dept_meta)

    if not member_oids:
        return all_depts, eligible_depts, {}, member_depts

    names: Dict[ObjectId, str] = {}
    async for u in _collection(UserModel).find(
        {
            "_id": {"$in": list(member_oids)},
            "companyId": company_oid,
            "deletedAt": None,
            "status": {"$nin": ["deleted", "inactive", "suspended"]},
        },
        {"firstName": 1, "lastName": 1},
    ):
        full = f"{u.get('firstName') or ''} {u.get('lastName') or ''}".strip() or "Sales Agent"
        names[u["_id"]] = full

    return all_depts, eligible_depts, names, member_depts


async def _collect_agent_actuals(
    company_oid: ObjectId,
    agent_oids: set[ObjectId],
    start_utc: datetime,
    end_utc: datetime,
) -> Dict[str, Counter]:
    actuals: Dict[str, Counter] = {str(oid): Counter() for oid in agent_oids}
    if not agent_oids:
        return actuals

    bounds = {"$gte": start_utc, "$lt": end_utc}
    seen_sessions: set[ObjectId] = set()
    seen_buckets: set[tuple] = set()

    # 1) Call logs from ActivityModel (match DBRef / ObjectId / string userId via Python _ref_oid)
    call_types = {"$or": [
        {"action": "call_made"},
        {"action": "updated", "metadata.connectStatus": {"$exists": True, "$ne": None}},
    ]}
    date_filter = {"$or": [
        {"createdAt": {"$lt": end_utc + timedelta(days=1), "$gte": start_utc - timedelta(days=2)}},
        {"metadata.callCompletedAt": {"$exists": True}},
    ]}
    act_query = {
        "companyId": company_oid,
        "entityType": "lead",
        "$and": [call_types, date_filter],
    }
    async for row in _collection(ActivityModel).find(
        act_query, {"entityId": 1, "userId": 1, "metadata": 1, "createdAt": 1}
    ).sort([("createdAt", -1), ("_id", -1)]):
        owner = _ref_oid(row.get("userId"))
        if not owner or owner not in agent_oids:
            continue
        meta = row.get("metadata") or {}
        at = _utc(meta.get("callCompletedAt")) or _utc(row.get("createdAt"))
        if not at or not (start_utc <= at < end_utc):
            continue
        sess = _ref_oid(meta.get("callSessionId"))
        if sess:
            if sess in seen_sessions:
                continue
            seen_sessions.add(sess)
        lid = _ref_oid(row.get("entityId"))
        if at and lid:
            seen_buckets.add((lid, owner, int(at.timestamp() // 90)))
        outcome = str(meta.get("connectStatus") or "").lower()
        try:
            dur = max(0, int(meta.get("callDuration") or 0))
        except (TypeError, ValueError, OverflowError):
            dur = 0
        connected = dur > 0 or bool(outcome and outcome not in {"not_connected", "not_reached", "wrong_number"})
        c = actuals[str(owner)]
        c["calls"] += 1
        if connected:
            c["connectedCalls"] += 1
        if dur > 0:
            c["talkTimeSeconds"] += dur
            if dur >= 120:
                c["meaningfulCalls"] += 1
        else:
            c["zeroDurationCalls"] += 1

    # 2) Click-to-call / mobile dialer sessions from CallSessionModel
    cs_query = {
        "companyId": company_oid,
        "$and": [
            {"$or": [{"status": {"$in": ["ended", "dialing"]}}, {"disposition": {"$ne": None}}]},
            {"$or": [{"endedAt": bounds}, {"dialedAt": bounds}, {"requestedAt": bounds}]},
        ],
    }
    async for cs in _collection(CallSessionModel).find(
        cs_query,
        {"agentId": 1, "leadId": 1, "durationSec": 1, "disposition": 1, "endedAt": 1, "dialedAt": 1, "requestedAt": 1},
    ):
        if cs.get("_id") in seen_sessions:
            continue
        owner = _ref_oid(cs.get("agentId"))
        if not owner or owner not in agent_oids:
            continue
        at = _utc(cs.get("endedAt")) or _utc(cs.get("dialedAt")) or _utc(cs.get("requestedAt"))
        if not at or not (start_utc <= at < end_utc):
            continue
        lid = _ref_oid(cs.get("leadId"))
        if at and lid:
            b = int(at.timestamp() // 90)
            if (lid, owner, b) in seen_buckets or (lid, owner, b - 1) in seen_buckets or (lid, owner, b + 1) in seen_buckets:
                continue
            seen_buckets.add((lid, owner, b))
        disposition = str(cs.get("disposition") or "").lower()
        try:
            dur = max(0, int(cs.get("durationSec") or 0))
        except (TypeError, ValueError, OverflowError):
            dur = 0
        connected = dur > 0 or disposition == "connected"
        c = actuals[str(owner)]
        c["calls"] += 1
        if connected:
            c["connectedCalls"] += 1
        if dur > 0:
            c["talkTimeSeconds"] += dur
            if dur >= 120:
                c["meaningfulCalls"] += 1
        else:
            c["zeroDurationCalls"] += 1

    # 3) Completed Follow-ups (NextActionModel) + Scheduled Meetings (CalenderEventModel)
    async for na in _collection(NextActionModel).find(
        {"companyId": company_oid, "completedAt": bounds},
        {"ownerId": 1},
    ):
        owner = _ref_oid(na.get("ownerId"))
        if owner and owner in agent_oids:
            actuals[str(owner)]["followUps"] += 1

    async for ev in _collection(CalenderEventModel).find(
        {"companyId": company_oid, "createdAt": bounds, "deletedAt": None},
        {"createdBy": 1},
    ):
        owner = _ref_oid(ev.get("createdBy"))
        if owner and owner in agent_oids:
            actuals[str(owner)]["followUps"] += 1

    return actuals


async def _collect_monthly_kra_actuals(
    company_oid: ObjectId,
    agent_oids: set[ObjectId],
    month_start_utc: datetime,
    month_end_utc: datetime,
) -> Dict[str, Dict[str, float]]:
    """Aggregate monthly business outcomes (Revenue, Won Deals, Demos Conducted, Proposals Shared)."""
    actuals: Dict[str, Dict[str, float]] = {
        str(oid): {"revenue": 0.0, "wonDeals": 0, "demosConducted": 0, "proposalsShared": 0}
        for oid in agent_oids
    }
    if not agent_oids:
        return actuals

    bounds = {"$gte": month_start_utc, "$lt": month_end_utc}

    # 1) Won Deals & Booked Revenue in this month
    deal_query = {
        "companyId": company_oid,
        "deletedAt": None,
        "$or": [
            {"dealStage": {"$in": ["won", "closed_won"]}},
            {"status": {"$in": ["won", "closed_won"]}},
        ],
    }
    async for deal in _collection(DealModel).find(
        deal_query,
        {"assignedTo": 1, "createdBy": 1, "amount": 1, "bookedRevenue": 1, "wonAt": 1, "closedAt": 1, "updatedAt": 1, "createdAt": 1},
    ):
        at = _utc(deal.get("wonAt")) or _utc(deal.get("closedAt")) or _utc(deal.get("updatedAt")) or _utc(deal.get("createdAt"))
        if not at or not (month_start_utc <= at < month_end_utc):
            continue
        owner = _ref_oid(deal.get("assignedTo")) or _ref_oid(deal.get("createdBy"))
        if not owner or owner not in agent_oids:
            continue
        amt = float(deal.get("bookedRevenue") or deal.get("amount") or 0.0)
        entry = actuals[str(owner)]
        entry["wonDeals"] += 1
        entry["revenue"] += max(0.0, amt)

    # 2) Demos Conducted (NextActionModel kind=demo, demoOutcome=conducted)
    async for na in _collection(NextActionModel).find(
        {
            "companyId": company_oid,
            "kind": "demo",
            "demoOutcome": "conducted",
            "completedAt": bounds,
        },
        {"ownerId": 1},
    ):
        owner = _ref_oid(na.get("ownerId"))
        if owner and owner in agent_oids:
            actuals[str(owner)]["demosConducted"] += 1

    # 3) Proposals & Quotations Shared
    async for act in _collection(ActivityModel).find(
        {
            "companyId": company_oid,
            "metadata.reportEvent": "proposal_shared",
            "createdAt": bounds,
        },
        {"userId": 1},
    ):
        owner = _ref_oid(act.get("userId"))
        if owner and owner in agent_oids:
            actuals[str(owner)]["proposalsShared"] += 1

    async for q in _collection(QuotationModel).find(
        {
            "companyId": company_oid,
            "deletedAt": None,
            "quotationStatus": {"$nin": ["delete", "deleted"]},
            "$or": [{"firstSentAt": bounds}, {"sentAt": bounds}],
        },
        {"createdBy": 1},
    ):
        owner = _ref_oid(q.get("createdBy"))
        if owner and owner in agent_oids:
            actuals[str(owner)]["proposalsShared"] += 1

    return actuals


async def get_kpa_dashboard(
    company_id: Any,
    timezone_name: Optional[str],
    period: str = "daily",
    ref_date: Optional[date] = None,
    department_id: Optional[str] = None,
    now_utc: Optional[datetime] = None,
    currency: str = "USD",
) -> Dict[str, Any]:
    cid = _ref_oid(company_id)
    if not cid:
        raise AppException(403, "Company context required")
    if period not in ("daily", "weekly", "monthly"):
        raise AppException(422, "Period must be 'daily', 'weekly', or 'monthly'")

    zone = _zone(timezone_name)
    now = now_utc or datetime.now(timezone.utc)
    today_local = ref_date or now.astimezone(zone).date()

    settings_cfg = await get_kpa_settings(cid)
    working_days_per_week = settings_cfg["workingDaysPerWeek"]

    if period == "daily":
        start_local, end_local = today_local, today_local
        multiplier = 1
    elif period == "weekly":
        start_local = today_local - timedelta(days=today_local.weekday())
        end_local = today_local
        multiplier = _count_working_days(start_local, end_local, working_days_per_week)
    else:
        start_local = today_local.replace(day=1)
        end_local = today_local
        multiplier = _count_working_days(start_local, end_local, working_days_per_week)

    start_utc = datetime(start_local.year, start_local.month, start_local.day, tzinfo=zone).astimezone(timezone.utc)
    next_day = end_local + timedelta(days=1)
    end_utc = datetime(next_day.year, next_day.month, next_day.day, tzinfo=zone).astimezone(timezone.utc)

    # Monthly window for KRA (always 1st of current month -> today)
    month_start_local = today_local.replace(day=1)
    month_start_utc = datetime(month_start_local.year, month_start_local.month, month_start_local.day, tzinfo=zone).astimezone(timezone.utc)
    month_end_utc = end_utc

    all_depts, eligible_depts, names, member_depts = await resolve_sales_kpa_roster(
        cid, settings_cfg["enabledDepartmentIds"], filter_department_id=department_id
    )

    agent_oid_set = set(names.keys())
    actuals_map = await _collect_agent_actuals(cid, agent_oid_set, start_utc, end_utc)
    kra_actuals_map = await _collect_monthly_kra_actuals(cid, agent_oid_set, month_start_utc, month_end_utc)

    base_daily = settings_cfg["dailyTargets"]
    weights = settings_cfg["weights"]
    overrides = settings_cfg["agentOverrides"]
    base_kra = settings_cfg["monthlyKraTargets"]
    kra_weights = settings_cfg["kraWeights"]
    kra_overrides = settings_cfg["agentKraOverrides"]

    agents_out: List[Dict[str, Any]] = []
    status_counts = Counter()
    kra_status_counts = Counter()
    total_talk_sec = 0
    total_target_talk_sec = 0
    total_revenue = 0.0
    total_target_revenue = 0.0

    for uoid, name in names.items():
        uid = str(uoid)
        agent_daily = {**base_daily, **(overrides.get(uid) or {})}
        scaled_targets = {k: int(v) * multiplier for k, v in agent_daily.items()}
        act = actuals_map.get(uid, Counter())
        scored = compute_kpa_score(act, scaled_targets, weights)
        status_counts[scored["status"]] += 1
        total_talk_sec += act["talkTimeSeconds"]
        total_target_talk_sec += scaled_targets["talkTimeMinutes"] * 60

        agent_kra_target = {**base_kra, **(kra_overrides.get(uid) or {})}
        kra_act = kra_actuals_map.get(uid, {"revenue": 0.0, "wonDeals": 0, "demosConducted": 0, "proposalsShared": 0})
        kra_scored = compute_kra_score(kra_act, agent_kra_target, kra_weights, currency=currency)
        kra_status_counts[kra_scored["status"]] += 1
        total_revenue += float(kra_act["revenue"])
        total_target_revenue += float(agent_kra_target["revenue"])

        agents_out.append({
            "id": uid,
            "name": name,
            "departments": member_depts.get(uid, []),
            "hasCustomTarget": uid in overrides,
            "hasCustomKraTarget": uid in kra_overrides,
            "dailyTarget": agent_daily,
            "periodTarget": scaled_targets,
            "actuals": {
                "calls": act["calls"],
                "connectedCalls": act["connectedCalls"],
                "talkTimeSeconds": act["talkTimeSeconds"],
                "meaningfulCalls": act["meaningfulCalls"],
                "zeroDurationCalls": act["zeroDurationCalls"],
                "followUps": act["followUps"],
            },
            "kpaScore": scored["score"],
            "status": scored["status"],
            "pillars": scored["pillars"],
            "gaps": scored["gaps"],
            "kra": {
                "monthlyTarget": agent_kra_target,
                "actuals": {
                    "revenue": round(float(kra_act["revenue"]), 2),
                    "wonDeals": int(kra_act["wonDeals"]),
                    "demosConducted": int(kra_act["demosConducted"]),
                    "proposalsShared": int(kra_act["proposalsShared"]),
                },
                "kraScore": kra_scored["score"],
                "status": kra_scored["status"],
                "pillars": kra_scored["pillars"],
                "gaps": kra_scored["gaps"],
            },
        })

    agents_out.sort(key=lambda a: (a["kpaScore"], a["kra"]["kraScore"], a["actuals"]["talkTimeSeconds"], a["name"]), reverse=True)
    avg_score = round(sum(a["kpaScore"] for a in agents_out) / len(agents_out)) if agents_out else 0
    avg_kra_score = round(sum(a["kra"]["kraScore"] for a in agents_out) / len(agents_out)) if agents_out else 0

    return {
        "period": period,
        "start": start_local.isoformat(),
        "end": end_local.isoformat(),
        "monthStart": month_start_local.isoformat(),
        "monthEnd": today_local.isoformat(),
        "workingDaysMultiplier": multiplier,
        "timezone": str(zone),
        "currency": currency,
        "settings": settings_cfg,
        "allDepartments": all_depts,
        "eligibleDepartments": eligible_depts,
        "summary": {
            "totalAgents": len(agents_out),
            "avgKpaScore": avg_score,
            "achievedCount": status_counts["achieved"],
            "onTrackCount": status_counts["on_track"],
            "needsPushCount": status_counts["needs_push"],
            "laggingCount": status_counts["lagging"],
            "totalTalkTimeSeconds": total_talk_sec,
            "totalTargetTalkTimeSeconds": total_target_talk_sec,
            "avgKraScore": avg_kra_score,
            "kraAchievedCount": kra_status_counts["achieved"],
            "kraLaggingCount": kra_status_counts["lagging"],
            "totalRevenue": round(total_revenue, 2),
            "totalTargetRevenue": round(total_target_revenue, 2),
        },
        "agents": agents_out,
    }


async def get_my_kpa(
    company_id: Any,
    user: Dict[str, Any],
    timezone_name: Optional[str],
    period: str = "daily",
) -> Dict[str, Any]:
    """Return the logged-in agent's KPA only if they belong to a Sales KPA department."""
    uid = str(user.get("_id") or user.get("id") or "")
    dashboard = await get_kpa_dashboard(company_id, timezone_name, period=period)
    mine = next((a for a in dashboard["agents"] if a["id"] == uid), None)
    if not mine:
        return {"applicable": False, "period": period, "agent": None}
    return {
        "applicable": True,
        "period": period,
        "start": dashboard["start"],
        "end": dashboard["end"],
        "workingDaysMultiplier": dashboard["workingDaysMultiplier"],
        "agent": mine,
    }
