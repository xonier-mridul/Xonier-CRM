"""Explainable attention signals for open deals within the viewer's sales scope."""
from datetime import datetime, timezone

from beanie import PydanticObjectId
from app.db.models.company_model import CompanyModel
from app.db.models.deal_model import DealModel
from app.db.models.next_action_model import NextActionModel
from app.db.models.user_model import UserModel
from app.services.deal_service import DealService
from app.services.deal_stage_service import DealStageService, stage_key
from app.services.revenue_forecast_service import reference_id
from app.utils.record_visibility import live_deal_filter
from app.utils.timezone_utils import resolve_timezone
from app.utils.validate_admin import validate_admin_company_admin


async def deals_needing_attention(user, scope):
    company_id = PydanticObjectId(user["companyId"])
    user_id = PydanticObjectId(user["_id"])
    admin = validate_admin_company_admin(user.get("userRole") or [])
    members = [] if admin else await DealService().getTeamMem.get_team_members(str(user_id))
    can_view_team = admin or bool(members)
    stages = await DealStageService().list()
    stage_map = {s["key"]: s for s in stages}
    closed = {"won", "closed_won", "lost", "closed_lost", "delete", "deleted"} | {
        s["key"] for s in stages if s.get("type") == "final"
    }
    company = await CompanyModel.get_pymongo_collection().find_one(
        {"_id": company_id}, {"timezone": 1, "dealAttentionThresholds": 1}
    ) or {}
    thresholds = company.get("dealAttentionThresholds") or {}
    zone = resolve_timezone(company.get("timezone"))
    now = datetime.now(timezone.utc)
    today = now.astimezone(zone).date()
    query = live_deal_filter({
        "companyId": company_id, "dealStage": {"$nin": list(closed)},
        "status": "active",
    })
    if not admin:
        ids = [user_id, *[PydanticObjectId(str(member)) for member in (members or [])]]
        query["createdBy.$id"] = {"$in": ids}
    if scope == "mine" or not can_view_team:
        query["$and"] = [*query.get("$and", []), {"$or": [
            {"assignedTo.$id": user_id},
            {"assignedTo": None, "createdBy.$id": user_id},
        ]}]
    # Join pending actions once, rather than making a query for every deal.
    docs = await DealModel.get_pymongo_collection().aggregate([
        {"$match": query},
        {"$lookup": {
            "from": NextActionModel.Settings.name,
            "let": {"dealId": "$_id"},
            "pipeline": [
                {"$match": {"companyId": company_id, "entityType": "deal", "completedAt": None,
                            "$expr": {"$eq": ["$entityId", "$$dealId"]}}},
                {"$sort": {"dueAt": 1}}, {"$limit": 1},
                {"$project": {"dueAt": 1, "title": 1}},
            ],
            "as": "pendingActions",
        }},
        {"$project": {"dealName": 1, "deal_id": 1, "amount": 1, "dealStage": 1,
                      "stageEnteredAt": 1, "createdAt": 1, "createDate": 1, "closeDate": 1,
                      "assignedTo": 1, "createdBy": 1, "pendingActions": 1}},
    ]).to_list(length=None)
    rows = []
    for deal in docs:
        key = stage_key(deal.get("dealStage"))
        stage = stage_map.get(key, {})
        threshold = thresholds.get(key, 14)
        if not isinstance(threshold, int) or not 1 <= threshold <= 365:
            threshold = 14
        entered = deal.get("stageEnteredAt")
        age_known = isinstance(entered, datetime)
        days = max(0, (now - entered.replace(tzinfo=entered.tzinfo or timezone.utc)).days) if age_known else None
        close = deal.get("closeDate")
        overdue = max(0, (today - close.date()).days) if isinstance(close, datetime) else 0
        pending = deal.get("pendingActions") or []
        has_action = bool(pending)
        reasons = []
        if overdue:
            reasons.append({"key": "close_passed", "label": f"Close date passed {overdue} day{'s' if overdue != 1 else ''} ago"})
        if not has_action:
            reasons.append({"key": "no_action", "label": "No pending next action"})
        if days is not None and days >= threshold:
            reasons.append({"key": "stuck", "label": f"{days} days in {stage.get('name', key or 'this stage')} · threshold {threshold} days"})
        if not reasons:
            continue
        owner = reference_id(deal.get("assignedTo")) or reference_id(deal.get("createdBy"))
        rows.append({
            "id": str(deal["_id"]), "name": deal.get("dealName") or deal.get("deal_id") or "Deal",
            "code": deal.get("deal_id"), "amount": deal.get("amount") or 0,
            "stage": key, "stageName": stage.get("name", str(key or "").replace("_", " ").title()),
            "ownerId": str(owner) if owner else None,
            "daysInStage": days, "stageAgeKnown": age_known,
            "closeDate": close.isoformat() if isinstance(close, datetime) else None,
            "nextAction": {"title": pending[0].get("title"), "dueAt": pending[0]["dueAt"].replace(tzinfo=pending[0]["dueAt"].tzinfo or timezone.utc).isoformat()} if pending else None,
            "reasons": reasons, "overdueDays": overdue,
        })
    ids = {PydanticObjectId(row["ownerId"]) for row in rows if row["ownerId"]}
    owners = await UserModel.find({"companyId": company_id, "_id": {"$in": list(ids)}}).to_list() if ids else []
    names = {str(owner.id): " ".join(filter(None, [owner.firstName, owner.lastName])) for owner in owners}
    for row in rows:
        row["ownerName"] = names.get(row["ownerId"], "Unassigned")
    rows.sort(key=lambda row: (-row["overdueDays"], -len(row["reasons"]), -(row["daysInStage"] or 0), -row["amount"], row["id"]))
    return {
        "data": rows,
        "summary": {
            "total": len(rows), "amount": sum(row["amount"] for row in rows),
            "counts": {key: sum(any(reason["key"] == key for reason in row["reasons"]) for row in rows)
                       for key in ("no_action", "close_passed", "stuck")},
            "timezone": str(zone), "canViewTeam": can_view_team, "canConfigure": admin,
            "stages": [{"key": s["key"], "name": s["name"], "days": thresholds.get(s["key"], 14)}
                       for s in stages if s["key"] not in closed],
            "unknownStageAge": sum(row["daysInStage"] is None for row in rows),
        },
    }
