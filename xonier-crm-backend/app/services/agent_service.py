from collections import Counter, defaultdict
from typing import Optional

from beanie import PydanticObjectId
from bson import ObjectId

from app.utils.record_visibility import live_lead_filter, live_campaign_lead_join
from app.core.crypto import Encryption
from app.db.models.campaign_model import CampaignModel
from app.db.models.campaign_lead_model import CampaignLeadModel
from app.db.models.lead_model import LeadsModel
from app.db.models.user_model import UserModel
from app.utils.lead_assignment_access import can_assign_leads


def _extract_id(ref) -> Optional[str]:
    if ref is None:
        return None
    if isinstance(ref, dict):
        val = ref.get("$id") or ref.get("_id") or ref.get("id")
        return str(val) if val is not None else None
    val = getattr(ref, "id", ref)
    return str(val) if val is not None else None


_STATUS_FIELDS = {
    "not_reached": "notReached",
    "connected": "connected",
    "interested": "interested",
    "call_back": "callBack",
    "not_interested": "notInterested",
}


class AgentService:
    async def get_breakdown(self, user, *, selected_users=None, company_id=None):
        company_id = company_id or PydanticObjectId(user["companyId"])
        scope = {"companyId": company_id, "deletedAt": None}
        # Same rule as campaigns/leads: only admins, managers and users who can
        # manage below see every agent; everyone else sees only themselves.
        own_id = None if can_assign_leads(user.get("userRole", [])) else str(user.get("_id") or user.get("id"))
        campaigns = await CampaignModel.get_pymongo_collection().find(
            {**scope, "status": {"$ne": "deleted"}}, {"agents": 1}
        ).to_list(length=None)
        campaign_counts = Counter()
        for campaign in campaigns:
            ids = {uid for ref in campaign.get("agents", []) if (uid := _extract_id(ref))}
            campaign_counts.update(ids)

        # 1. Global lead assignments (LeadsModel.assignedTo)
        lead_rows = await LeadsModel.get_pymongo_collection().aggregate([
            {"$match": live_lead_filter(scope)},
            {"$unwind": "$assignedTo"},
            {"$project": {
                "_id": 1,
                "agentRef": "$assignedTo",
                "contact": "$connectStatus",
                "meeting": "$meetingScheduled",
            }},
        ]).to_list(length=None)

        # 2. Campaign lead assignments (CampaignLeadModel.assignedTo)
        campaign_lead_rows = await CampaignLeadModel.get_pymongo_collection().aggregate([
            {"$match": {"companyId": company_id, "deletedAt": None, "assignedTo": {"$ne": None}}},
            *live_campaign_lead_join(company_id),
            {"$project": {
                "_id": "$lead._id",
                "agentRef": "$assignedTo",
                "contact": "$lead.connectStatus",
                "meeting": "$lead.meetingScheduled",
            }},
        ]).to_list(length=None)

        by_agent = defaultdict(lambda: {
            "totalLeads": 0,
            "notReached": 0,
            "connected": 0,
            "interested": 0,
            "callBack": 0,
            "notInterested": 0,
            "meetings": 0,
        })
        seen_pairs = set()

        for row in (*lead_rows, *campaign_lead_rows):
            uid = _extract_id(row.get("agentRef"))
            lead_id = str(row.get("_id") or "")
            if not uid or not ObjectId.is_valid(uid) or not lead_id:
                continue
            pair = (uid, lead_id)
            if pair in seen_pairs:
                continue
            seen_pairs.add(pair)

            entry = by_agent[uid]
            entry["totalLeads"] += 1
            contact = row.get("contact")
            if contact in _STATUS_FIELDS:
                entry[_STATUS_FIELDS[contact]] += 1
            if row.get("meeting") == "yes" or contact == "meeting_scheduled":
                entry["meetings"] += 1

        agent_ids = {uid for uid in (set(campaign_counts) | set(by_agent)) if ObjectId.is_valid(uid)}
        if own_id and selected_users is None:
            agent_ids &= {own_id}
        if selected_users is not None:
            agent_ids.intersection_update(map(str, selected_users))
        users = await UserModel.get_pymongo_collection().find(
            {**scope, "status": {"$ne": "deleted"},
             "_id": {"$in": [PydanticObjectId(uid) for uid in agent_ids]}},
            {"firstName": 1, "lastName": 1, "email": 1, "phone": 1, "status": 1},
        ).sort([("firstName", 1), ("lastName", 1)]).to_list(length=None)
        encryption = Encryption()
        rows = []
        for agent in users:
            uid = str(agent.pop("_id"))
            for field in ("email", "phone"):
                if agent.get(field):
                    agent[field] = encryption.decrypt_data(agent[field])
            rows.append({**agent, "id": uid, "campaigns": campaign_counts[uid],
                         **{key: 0 for key in ("totalLeads", "notReached", "connected",
                                               "interested", "callBack", "notInterested", "meetings")},
                         **by_agent.get(uid, {})})
        return {"agents": rows}
