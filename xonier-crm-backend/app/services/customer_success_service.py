"""Customer Success Service: Onboarding Checklists, Account Health Scores & Churn Warnings (Module 5)."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from bson import ObjectId

from app.core.config import get_setting
from app.utils.custom_exception import AppException

CS_ACCOUNTS_COLLECTION = "cs_accounts"
SUBSCRIPTIONS_COLLECTION = "client_subscriptions"

DEFAULT_ONBOARDING_STEPS = [
    "Kickoff call completed",
    "Contract signed & commercial terms confirmed",
    "Access, credentials & workspace provisioned",
    "Data / initial setup completed",
    "Client team training session done",
    "First milestone / Go-Live signed off",
]

VALID_SENTIMENTS = {"promoter", "neutral", "detractor"}
VALID_TIERS = {"enterprise", "growth", "starter"}


def _get_db():
    from app.db.db import Client

    return Client[get_setting().DATABASE_NAME]


def _oid(val: Any) -> Optional[ObjectId]:
    if isinstance(val, ObjectId):
        return val
    if val and ObjectId.is_valid(str(val)):
        return ObjectId(str(val))
    return None


def _actor_label(actor: Dict[str, Any]) -> str:
    raw_email = actor.get("email")
    if raw_email and isinstance(raw_email, str):
        if raw_email.startswith("gAAAAA"):
            try:
                from app.services.commercial_relationship_service import decrypt_safe
                dec = decrypt_safe(raw_email)
                if dec and not dec.startswith("gAAAAA"):
                    return dec
            except Exception:
                pass
        else:
            return raw_email
    name = f"{actor.get('firstName') or ''} {actor.get('lastName') or ''}".strip()
    return name or "Admin"


def _compute_health(doc: Dict[str, Any], sub: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    checklist = doc.get("onboardingChecklist") or []
    total_steps = len(checklist)
    done_steps = sum(1 for item in checklist if item.get("done"))
    onboarding_pct = round((done_steps / total_steps) * 100) if total_steps > 0 else 100

    # 1. Onboarding score (0-25)
    onboarding_pts = round((onboarding_pct / 100) * 25)

    # 2. Engagement / Recency score (0-25)
    last_touch = doc.get("lastTouchpointAt") or doc.get("createdAt")
    days_since_touch = 0
    if isinstance(last_touch, datetime):
        lt_utc = last_touch if last_touch.tzinfo else last_touch.replace(tzinfo=timezone.utc)
        days_since_touch = max(0, (datetime.now(timezone.utc) - lt_utc).days)
    if days_since_touch <= 7:
        engagement_pts = 25
    elif days_since_touch <= 14:
        engagement_pts = 20
    elif days_since_touch <= 30:
        engagement_pts = 12
    else:
        engagement_pts = 4

    # 3. Sentiment & Escalations score (0-25)
    sentiment = doc.get("sentiment") or "neutral"
    open_escalations = int(doc.get("openEscalations") or 0)
    sentiment_base = 25 if sentiment == "promoter" else 17 if sentiment == "neutral" else 5
    sentiment_pts = max(0, sentiment_base - (open_escalations * 6))

    # 4. Subscription / Renewal signal (0-25)
    sub_pts = 22
    days_to_renewal: Optional[int] = None
    if sub:
        st = sub.get("status") or "active"
        if st == "active":
            sub_pts = 25
        elif st == "renewal_due":
            sub_pts = 15
        elif st == "paused":
            sub_pts = 8
        else:
            sub_pts = 0
        if sub.get("endDate"):
            try:
                days_to_renewal = (date.fromisoformat(str(sub["endDate"])[:10]) - date.today()).days
            except ValueError:
                days_to_renewal = None

    score = max(0, min(100, onboarding_pts + engagement_pts + sentiment_pts + sub_pts))
    risk = "healthy" if score >= 75 else "watch" if score >= 50 else "at_risk"

    warnings: List[str] = []
    if sentiment == "detractor":
        warnings.append("Client sentiment marked Detractor")
    if open_escalations > 0:
        warnings.append(f"{open_escalations} open escalation(s)")
    if days_since_touch > 21:
        warnings.append(f"No check-in for {days_since_touch} days")
    if onboarding_pct < 100 and days_since_touch > 14:
        warnings.append(f"Onboarding stalled at {onboarding_pct}%")
    if days_to_renewal is not None and days_to_renewal <= 45 and score < 70:
        warnings.append(f"Renewal in {max(0, days_to_renewal)}d with low health ({score})")

    return {
        "score": score,
        "risk": risk,
        "onboardingPct": onboarding_pct,
        "onboardingDone": done_steps,
        "onboardingTotal": total_steps,
        "daysSinceTouchpoint": days_since_touch,
        "daysToRenewal": days_to_renewal,
        "warnings": warnings,
    }


def _serialize_account(doc: Dict[str, Any], sub: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    health = _compute_health(doc, sub)
    return {
        "id": str(doc["_id"]),
        "clientName": doc.get("clientName") or "",
        "clientCompany": doc.get("clientCompany") or "",
        "clientEmail": doc.get("clientEmail") or "",
        "csmName": doc.get("csmName") or "Unassigned",
        "tier": doc.get("tier") or "growth",
        "subscriptionId": str(doc["subscriptionId"]) if doc.get("subscriptionId") else None,
        "mrr": float(doc.get("mrr") or 0),
        "currency": doc.get("currency") or "USD",
        "sentiment": doc.get("sentiment") or "neutral",
        "openEscalations": int(doc.get("openEscalations") or 0),
        "onboardingChecklist": doc.get("onboardingChecklist") or [],
        "checkins": [
            {
                "checkinId": c.get("checkinId"),
                "at": c["at"].isoformat() if isinstance(c.get("at"), datetime) else c.get("at"),
                "actor": c.get("actor"),
                "sentiment": c.get("sentiment") or "neutral",
                "summary": c.get("summary") or "",
            }
            for c in (doc.get("checkins") or [])
        ],
        "health": health,
        "createdAt": doc["createdAt"].isoformat() if isinstance(doc.get("createdAt"), datetime) else doc.get("createdAt"),
        "updatedAt": doc["updatedAt"].isoformat() if isinstance(doc.get("updatedAt"), datetime) else doc.get("updatedAt"),
    }


class CustomerSuccessService:
    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    async def list_accounts(
        self,
        company_id: Any,
        risk: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")

        cursor = self.db[CS_ACCOUNTS_COLLECTION].find({"companyId": cid, "deletedAt": None}).sort([("updatedAt", -1)])
        raw_docs = [d async for d in cursor]

        sub_ids = [d["subscriptionId"] for d in raw_docs if d.get("subscriptionId")]
        sub_map: Dict[str, Dict[str, Any]] = {}
        if sub_ids:
            s_cursor = self.db[SUBSCRIPTIONS_COLLECTION].find({"_id": {"$in": sub_ids}, "deletedAt": None})
            async for s in s_cursor:
                sub_map[str(s["_id"])] = s

        all_items = [
            _serialize_account(d, sub_map.get(str(d["subscriptionId"])) if d.get("subscriptionId") else None)
            for d in raw_docs
        ]

        healthy_count = sum(1 for a in all_items if a["health"]["risk"] == "healthy")
        watch_count = sum(1 for a in all_items if a["health"]["risk"] == "watch")
        at_risk_count = sum(1 for a in all_items if a["health"]["risk"] == "at_risk")
        avg_health = round(sum(a["health"]["score"] for a in all_items) / len(all_items), 1) if all_items else 0.0
        avg_onboarding = round(sum(a["health"]["onboardingPct"] for a in all_items) / len(all_items), 1) if all_items else 0.0
        at_risk_mrr = round(sum(a["mrr"] for a in all_items if a["health"]["risk"] == "at_risk"), 2)

        filtered = list(all_items)
        if risk and risk != "all":
            if risk == "onboarding":
                filtered = [a for a in filtered if a["health"]["onboardingPct"] < 100]
            else:
                filtered = [a for a in filtered if a["health"]["risk"] == risk]
        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                a for a in filtered
                if q in a["clientName"].lower()
                or q in a["clientCompany"].lower()
                or q in a["csmName"].lower()
            ]

        return {
            "accounts": filtered,
            "summary": {
                "totalAccounts": len(all_items),
                "healthyCount": healthy_count,
                "watchCount": watch_count,
                "atRiskCount": at_risk_count,
                "avgHealthScore": avg_health,
                "avgOnboardingPct": avg_onboarding,
                "atRiskMrr": at_risk_mrr,
            },
        }

    async def create_account(self, company_id: Any, payload: Dict[str, Any], actor: Dict[str, Any]) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        tier = payload.get("tier") if payload.get("tier") in VALID_TIERS else "growth"
        sentiment = payload.get("sentiment") if payload.get("sentiment") in VALID_SENTIMENTS else "promoter"
        now = datetime.now(timezone.utc)
        checklist = [
            {"itemId": uuid4().hex[:8], "title": title, "done": False, "completedAt": None}
            for title in DEFAULT_ONBOARDING_STEPS
        ]
        doc = {
            "companyId": cid,
            "clientName": (payload.get("clientName") or "").strip(),
            "clientCompany": (payload.get("clientCompany") or payload.get("clientName") or "").strip(),
            "clientEmail": (payload.get("clientEmail") or "").strip().lower(),
            "csmName": (payload.get("csmName") or _actor_label(actor)).strip(),
            "tier": tier,
            "subscriptionId": _oid(payload.get("subscriptionId")),
            "mrr": float(payload.get("mrr") or 0),
            "currency": (payload.get("currency") or "USD").upper(),
            "sentiment": sentiment,
            "openEscalations": int(payload.get("openEscalations") or 0),
            "onboardingChecklist": checklist,
            "checkins": [],
            "lastTouchpointAt": now,
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[CS_ACCOUNTS_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id
        return _serialize_account(doc)

    async def create_from_subscription(self, company_id: Any, subscription_id: str, actor: Dict[str, Any]) -> Dict[str, Any]:
        cid, sid = _oid(company_id), _oid(subscription_id)
        if not cid or not sid:
            raise AppException(400, "Invalid subscription ID")
        sub = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid, "companyId": cid, "deletedAt": None})
        if not sub:
            raise AppException(404, "Subscription not found")
        from app.services.client_subscription_service import _compute_mrr
        mrr = _compute_mrr(float(sub.get("recurringAmount") or 0), sub.get("billingCycle") or "monthly")
        payload = {
            "clientName": sub.get("clientName") or "Client",
            "clientCompany": sub.get("clientCompany") or sub.get("clientName") or "",
            "clientEmail": sub.get("clientEmail") or "",
            "subscriptionId": str(sid),
            "mrr": mrr,
            "currency": sub.get("currency") or "USD",
            "tier": "enterprise" if mrr >= 1000 else "growth",
            "sentiment": "promoter",
        }
        return await self.create_account(cid, payload, actor)

    async def toggle_checklist_item(
        self, company_id: Any, account_id: str, item_id: str, done: bool
    ) -> Dict[str, Any]:
        cid, aid = _oid(company_id), _oid(account_id)
        if not cid or not aid:
            raise AppException(400, "Invalid account ID")
        doc = await self.db[CS_ACCOUNTS_COLLECTION].find_one({"_id": aid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Account not found")
        checklist = doc.get("onboardingChecklist") or []
        now = datetime.now(timezone.utc)
        found = False
        for item in checklist:
            if item.get("itemId") == item_id:
                item["done"] = bool(done)
                item["completedAt"] = now.isoformat() if done else None
                found = True
                break
        if not found:
            raise AppException(404, "Checklist item not found")
        await self.db[CS_ACCOUNTS_COLLECTION].update_one(
            {"_id": aid},
            {"$set": {"onboardingChecklist": checklist, "updatedAt": now}},
        )
        doc["onboardingChecklist"] = checklist
        return _serialize_account(doc)

    async def add_checklist_item(self, company_id: Any, account_id: str, title: str) -> Dict[str, Any]:
        cid, aid = _oid(company_id), _oid(account_id)
        if not cid or not aid:
            raise AppException(400, "Invalid account ID")
        clean = (title or "").strip()
        if not clean:
            raise AppException(422, "Checklist item title is required")
        item = {"itemId": uuid4().hex[:8], "title": clean, "done": False, "completedAt": None}
        now = datetime.now(timezone.utc)
        res = await self.db[CS_ACCOUNTS_COLLECTION].update_one(
            {"_id": aid, "companyId": cid, "deletedAt": None},
            {"$push": {"onboardingChecklist": item}, "$set": {"updatedAt": now}},
        )
        if not res.matched_count:
            raise AppException(404, "Account not found")
        doc = await self.db[CS_ACCOUNTS_COLLECTION].find_one({"_id": aid})
        return _serialize_account(doc)

    async def log_checkin(
        self, company_id: Any, account_id: str, payload: Dict[str, Any], actor: Dict[str, Any]
    ) -> Dict[str, Any]:
        cid, aid = _oid(company_id), _oid(account_id)
        if not cid or not aid:
            raise AppException(400, "Invalid account ID")
        sentiment = payload.get("sentiment") if payload.get("sentiment") in VALID_SENTIMENTS else "neutral"
        now = datetime.now(timezone.utc)
        checkin = {
            "checkinId": uuid4().hex[:10],
            "at": now,
            "actor": _actor_label(actor),
            "sentiment": sentiment,
            "summary": (payload.get("summary") or "").strip(),
        }
        updates: Dict[str, Any] = {
            "sentiment": sentiment,
            "lastTouchpointAt": now,
            "updatedAt": now,
        }
        if payload.get("openEscalations") is not None:
            updates["openEscalations"] = max(0, int(payload["openEscalations"]))

        res = await self.db[CS_ACCOUNTS_COLLECTION].update_one(
            {"_id": aid, "companyId": cid, "deletedAt": None},
            {"$set": updates, "$push": {"checkins": checkin}},
        )
        if not res.matched_count:
            raise AppException(404, "Account not found")
        doc = await self.db[CS_ACCOUNTS_COLLECTION].find_one({"_id": aid})
        return _serialize_account(doc)

    async def delete_account(self, company_id: Any, account_id: str) -> Dict[str, Any]:
        cid, aid = _oid(company_id), _oid(account_id)
        if not cid or not aid:
            raise AppException(400, "Invalid account ID")
        res = await self.db[CS_ACCOUNTS_COLLECTION].update_one(
            {"_id": aid, "companyId": cid, "deletedAt": None},
            {"$set": {"deletedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Account not found")
        return {"deleted": True}
