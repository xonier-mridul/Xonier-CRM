"""Client Subscriptions, Recurring Billing & Renewals Service (Module 2)."""
from __future__ import annotations

import calendar
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from bson import ObjectId

from app.core.config import get_setting
from app.utils.custom_exception import AppException

logger = logging.getLogger(__name__)

SUBSCRIPTIONS_COLLECTION = "client_subscriptions"
CONTRACTS_COLLECTION = "contracts"

BILLING_CYCLE_MONTHS: Dict[str, int] = {
    "monthly": 1,
    "quarterly": 3,
    "semi_annual": 6,
    "annual": 12,
    "multi_year": 12,  # billed annually by default for multi-year (e.g., 5-year) contracts
}

VALID_STATUSES = {"active", "renewal_due", "paused", "cancelled", "expired"}


def _get_db():
    from app.db.db import Client

    return Client[get_setting().DATABASE_NAME]


def _oid(val: Any) -> Optional[ObjectId]:
    if isinstance(val, ObjectId):
        return val
    if val and ObjectId.is_valid(str(val)):
        return ObjectId(str(val))
    return None


def _add_months(base: date, months: int) -> date:
    total = (base.month - 1) + months
    year = base.year + total // 12
    month = (total % 12) + 1
    day = min(base.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _compute_mrr(recurring_amount: float, billing_cycle: str) -> float:
    months = BILLING_CYCLE_MONTHS.get(billing_cycle, 1)
    return round(float(recurring_amount or 0) / max(1, months), 2)


def _compute_tcv(recurring_amount: float, billing_cycle: str, term_months: int) -> float:
    mrr = _compute_mrr(recurring_amount, billing_cycle)
    return round(mrr * max(1, int(term_months or 12)), 2)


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


def _days_until(iso_date: Optional[str]) -> Optional[int]:
    if not iso_date:
        return None
    try:
        target = date.fromisoformat(str(iso_date)[:10])
        return (target - date.today()).days
    except ValueError:
        return None


def _serialize_subscription(doc: Dict[str, Any]) -> Dict[str, Any]:
    billing_cycle = doc.get("billingCycle") or "monthly"
    recurring_amount = float(doc.get("recurringAmount") or 0)
    term_months = int(doc.get("termMonths") or 12)
    mrr = _compute_mrr(recurring_amount, billing_cycle)
    arr = round(mrr * 12, 2)
    tcv = _compute_tcv(recurring_amount, billing_cycle, term_months)
    days_to_renewal = _days_until(doc.get("endDate"))

    return {
        "id": str(doc["_id"]),
        "subscriptionNumber": doc.get("subscriptionNumber", ""),
        "clientName": doc.get("clientName", ""),
        "clientCompany": doc.get("clientCompany", ""),
        "clientEmail": doc.get("clientEmail", ""),
        "planName": doc.get("planName", ""),
        "contractId": str(doc["contractId"]) if doc.get("contractId") else None,
        "dealId": str(doc["dealId"]) if doc.get("dealId") else None,
        "currency": doc.get("currency") or "USD",
        "billingCycle": billing_cycle,
        "recurringAmount": recurring_amount,
        "mrr": mrr,
        "arr": arr,
        "tcv": tcv,
        "termMonths": term_months,
        "startDate": doc.get("startDate"),
        "nextBillingDate": doc.get("nextBillingDate"),
        "endDate": doc.get("endDate"),
        "daysToRenewal": days_to_renewal,
        "autoRenew": bool(doc.get("autoRenew", True)),
        "renewalNoticeDays": int(doc.get("renewalNoticeDays") or 30),
        "status": doc.get("status", "active"),
        "churnReason": doc.get("churnReason"),
        "churnedAt": doc["churnedAt"].isoformat() if isinstance(doc.get("churnedAt"), datetime) else doc.get("churnedAt"),
        "notes": doc.get("notes") or "",
        "billingHistory": [
            {
                "entryId": b.get("entryId"),
                "billedAt": b["billedAt"].isoformat() if isinstance(b.get("billedAt"), datetime) else b.get("billedAt"),
                "periodStart": b.get("periodStart"),
                "periodEnd": b.get("periodEnd"),
                "amount": float(b.get("amount") or 0),
                "currency": b.get("currency") or doc.get("currency") or "USD",
                "invoiceRef": b.get("invoiceRef") or "",
                "status": b.get("status") or "invoiced",
            }
            for b in (doc.get("billingHistory") or [])
        ],
        "events": [
            {
                "at": e["at"].isoformat() if isinstance(e.get("at"), datetime) else e.get("at"),
                "actor": e.get("actor"),
                "event": e.get("event"),
            }
            for e in (doc.get("events") or [])
        ],
        "createdAt": doc["createdAt"].isoformat() if isinstance(doc.get("createdAt"), datetime) else doc.get("createdAt"),
        "updatedAt": doc["updatedAt"].isoformat() if isinstance(doc.get("updatedAt"), datetime) else doc.get("updatedAt"),
    }


class ClientSubscriptionService:
    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    async def _next_number(self, company_oid: ObjectId) -> str:
        year = datetime.now(timezone.utc).year
        count = await self.db[SUBSCRIPTIONS_COLLECTION].count_documents({"companyId": company_oid})
        return f"SUB-{year}-{count + 1:04d}"

    async def list_subscriptions(
        self,
        company_id: Any,
        status: Optional[str] = None,
        search: Optional[str] = None,
        renewal_window_days: Optional[int] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")

        all_cursor = self.db[SUBSCRIPTIONS_COLLECTION].find({"companyId": cid, "deletedAt": None}).sort([("endDate", 1)])
        all_items = [_serialize_subscription(doc) async for doc in all_cursor]

        # Investor Metrics computed across ALL company subscriptions
        active_items = [s for s in all_items if s["status"] in ("active", "renewal_due")]
        churned_items = [s for s in all_items if s["status"] in ("cancelled", "expired")]

        total_mrr = round(sum(s["mrr"] for s in active_items), 2)
        total_arr = round(total_mrr * 12, 2)
        total_tcv = round(sum(s["tcv"] for s in active_items), 2)
        churned_mrr = round(sum(s["mrr"] for s in churned_items), 2)

        denom_logos = len(active_items) + len(churned_items)
        logo_churn_rate = round((len(churned_items) / denom_logos) * 100, 1) if denom_logos > 0 else 0.0
        denom_mrr = total_mrr + churned_mrr
        revenue_retention = round((total_mrr / denom_mrr) * 100, 1) if denom_mrr > 0 else 100.0

        renewals_30d = [s for s in active_items if s["daysToRenewal"] is not None and 0 <= s["daysToRenewal"] <= 30]
        renewals_90d = [s for s in active_items if s["daysToRenewal"] is not None and 0 <= s["daysToRenewal"] <= 90]
        multi_year_count = sum(1 for s in active_items if s["termMonths"] >= 24)

        # Filtered list for table
        filtered = list(all_items)
        if status and status != "all":
            filtered = [s for s in filtered if s["status"] == status]
        if renewal_window_days is not None and renewal_window_days > 0:
            filtered = [
                s for s in filtered
                if s["status"] in ("active", "renewal_due")
                and s["daysToRenewal"] is not None
                and s["daysToRenewal"] <= renewal_window_days
            ]
        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                s for s in filtered
                if q in s["clientName"].lower()
                or q in s["clientCompany"].lower()
                or q in s["planName"].lower()
                or q in s["subscriptionNumber"].lower()
            ]

        return {
            "subscriptions": filtered,
            "metrics": {
                "totalCount": len(all_items),
                "activeCount": len(active_items),
                "churnedCount": len(churned_items),
                "multiYearCount": multi_year_count,
                "mrr": total_mrr,
                "arr": total_arr,
                "tcv": total_tcv,
                "churnedMrr": churned_mrr,
                "logoChurnRate": logo_churn_rate,
                "revenueRetentionRate": revenue_retention,
                "renewalsDue30d": len(renewals_30d),
                "renewalsDue90d": len(renewals_90d),
                "renewalValue90d": round(sum(s["arr"] for s in renewals_90d), 2),
            },
        }

    async def create_subscription(
        self,
        company_id: Any,
        payload: Dict[str, Any],
        actor: Dict[str, Any],
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")

        billing_cycle = payload.get("billingCycle") or "monthly"
        if billing_cycle not in BILLING_CYCLE_MONTHS:
            raise AppException(422, "Invalid billing cycle")

        term_months = max(1, min(120, int(payload.get("termMonths") or 12)))
        start_str = payload.get("startDate") or date.today().isoformat()
        try:
            start_dt = date.fromisoformat(str(start_str)[:10])
        except ValueError:
            start_dt = date.today()

        end_str = payload.get("endDate") or _add_months(start_dt, term_months).isoformat()
        cycle_months = BILLING_CYCLE_MONTHS[billing_cycle]
        next_billing_str = payload.get("nextBillingDate") or _add_months(start_dt, cycle_months).isoformat()

        sub_number = await self._next_number(cid)
        now = datetime.now(timezone.utc)
        actor_label = _actor_label(actor)

        doc = {
            "companyId": cid,
            "subscriptionNumber": sub_number,
            "clientName": (payload.get("clientName") or "").strip(),
            "clientCompany": (payload.get("clientCompany") or payload.get("clientName") or "").strip(),
            "clientEmail": (payload.get("clientEmail") or "").strip().lower(),
            "planName": (payload.get("planName") or "Recurring Retainer").strip(),
            "contractId": _oid(payload.get("contractId")),
            "dealId": _oid(payload.get("dealId")),
            "currency": (payload.get("currency") or "USD").upper(),
            "billingCycle": billing_cycle,
            "recurringAmount": float(payload.get("recurringAmount") or 0),
            "termMonths": term_months,
            "startDate": start_dt.isoformat(),
            "nextBillingDate": next_billing_str,
            "endDate": end_str,
            "autoRenew": bool(payload.get("autoRenew", True)),
            "renewalNoticeDays": int(payload.get("renewalNoticeDays") or 30),
            "status": "active",
            "churnReason": None,
            "churnedAt": None,
            "notes": (payload.get("notes") or "").strip(),
            "billingHistory": [],
            "events": [
                {"at": now, "actor": actor_label, "event": f"Subscription created ({term_months}m term, {billing_cycle})"}
            ],
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[SUBSCRIPTIONS_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id
        return _serialize_subscription(doc)

    async def create_from_contract(
        self,
        company_id: Any,
        contract_id: str,
        actor: Dict[str, Any],
    ) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        contract = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not contract:
            raise AppException(404, "Contract not found")

        start_str = contract.get("startDate") or date.today().isoformat()
        end_str = contract.get("endDate") or _add_months(date.today(), 12).isoformat()
        try:
            s_dt = date.fromisoformat(str(start_str)[:10])
            e_dt = date.fromisoformat(str(end_str)[:10])
            term_months = max(1, round((e_dt - s_dt).days / 30.4375))
        except ValueError:
            term_months = 12

        payload = {
            "clientName": contract.get("counterpartyName") or "Client",
            "clientCompany": contract.get("counterpartyCompany") or contract.get("counterpartyName") or "",
            "clientEmail": contract.get("counterpartyEmail") or "",
            "planName": contract.get("title") or contract.get("contractNumber"),
            "contractId": str(ctid),
            "dealId": str(contract["dealId"]) if contract.get("dealId") else None,
            "currency": contract.get("currency") or "USD",
            "billingCycle": "multi_year" if term_months >= 24 else "annual",
            "recurringAmount": float(contract.get("contractValue") or 0),
            "termMonths": term_months,
            "startDate": start_str,
            "endDate": end_str,
            "autoRenew": bool(contract.get("autoRenew", True)),
            "renewalNoticeDays": int(contract.get("renewalNoticeDays") or 30),
        }
        return await self.create_subscription(cid, payload, actor)

    async def record_billing_cycle(
        self,
        company_id: Any,
        subscription_id: str,
        payload: Dict[str, Any],
        actor: Dict[str, Any],
    ) -> Dict[str, Any]:
        cid, sid = _oid(company_id), _oid(subscription_id)
        if not cid or not sid:
            raise AppException(400, "Invalid subscription ID")
        doc = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Subscription not found")

        cycle_months = BILLING_CYCLE_MONTHS.get(doc.get("billingCycle") or "monthly", 1)
        try:
            period_start = date.fromisoformat(str(doc.get("nextBillingDate") or date.today().isoformat())[:10])
        except ValueError:
            period_start = date.today()
        period_end = _add_months(period_start, cycle_months)

        amount = float(payload.get("amount") if payload.get("amount") is not None else doc.get("recurringAmount") or 0)
        status = payload.get("status") if payload.get("status") in ("invoiced", "paid") else "invoiced"
        invoice_ref = (payload.get("invoiceRef") or f"INV-{doc['subscriptionNumber']}-{len(doc.get('billingHistory') or []) + 1:02d}").strip()
        now = datetime.now(timezone.utc)

        entry = {
            "entryId": uuid4().hex[:10],
            "billedAt": now,
            "periodStart": period_start.isoformat(),
            "periodEnd": period_end.isoformat(),
            "amount": amount,
            "currency": doc.get("currency") or "USD",
            "invoiceRef": invoice_ref,
            "status": status,
        }
        await self.db[SUBSCRIPTIONS_COLLECTION].update_one(
            {"_id": sid},
            {
                "$set": {"nextBillingDate": period_end.isoformat(), "updatedAt": now},
                "$push": {
                    "billingHistory": entry,
                    "events": {
                        "at": now,
                        "actor": _actor_label(actor),
                        "event": f"Recorded billing cycle {invoice_ref} ({doc.get('currency', 'USD')} {amount:,.2f} — {status})",
                    },
                },
            },
        )
        updated = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid})
        return _serialize_subscription(updated)

    async def renew_subscription(
        self,
        company_id: Any,
        subscription_id: str,
        payload: Dict[str, Any],
        actor: Dict[str, Any],
    ) -> Dict[str, Any]:
        cid, sid = _oid(company_id), _oid(subscription_id)
        if not cid or not sid:
            raise AppException(400, "Invalid subscription ID")
        doc = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Subscription not found")

        extend_months = max(1, min(120, int(payload.get("termMonths") or doc.get("termMonths") or 12)))
        new_amount = float(payload.get("recurringAmount") if payload.get("recurringAmount") is not None else doc.get("recurringAmount") or 0)
        try:
            base_end = date.fromisoformat(str(doc.get("endDate") or date.today().isoformat())[:10])
            if base_end < date.today():
                base_end = date.today()
        except ValueError:
            base_end = date.today()

        new_end = _add_months(base_end, extend_months)
        now = datetime.now(timezone.utc)
        await self.db[SUBSCRIPTIONS_COLLECTION].update_one(
            {"_id": sid},
            {
                "$set": {
                    "status": "active",
                    "termMonths": extend_months,
                    "recurringAmount": new_amount,
                    "endDate": new_end.isoformat(),
                    "churnReason": None,
                    "churnedAt": None,
                    "updatedAt": now,
                },
                "$push": {
                    "events": {
                        "at": now,
                        "actor": _actor_label(actor),
                        "event": f"Renewed for {extend_months} months until {new_end.isoformat()} ({doc.get('currency', 'USD')} {new_amount:,.2f})",
                    }
                },
            },
        )
        updated = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid})
        return _serialize_subscription(updated)

    async def update_status(
        self,
        company_id: Any,
        subscription_id: str,
        status: str,
        churn_reason: Optional[str],
        actor: Dict[str, Any],
    ) -> Dict[str, Any]:
        cid, sid = _oid(company_id), _oid(subscription_id)
        if not cid or not sid:
            raise AppException(400, "Invalid subscription ID")
        if status not in VALID_STATUSES:
            raise AppException(422, "Invalid subscription status")

        now = datetime.now(timezone.utc)
        updates: Dict[str, Any] = {"status": status, "updatedAt": now}
        if status == "cancelled":
            updates["churnedAt"] = now
            updates["churnReason"] = (churn_reason or "Cancelled by client").strip()[:300]
        elif status == "active":
            updates["churnedAt"] = None
            updates["churnReason"] = None

        res = await self.db[SUBSCRIPTIONS_COLLECTION].update_one(
            {"_id": sid, "companyId": cid, "deletedAt": None},
            {
                "$set": updates,
                "$push": {
                    "events": {
                        "at": now,
                        "actor": _actor_label(actor),
                        "event": f"Status changed to {status}" + (f" ({updates['churnReason']})" if status == "cancelled" else ""),
                    }
                },
            },
        )
        if not res.matched_count:
            raise AppException(404, "Subscription not found")
        updated = await self.db[SUBSCRIPTIONS_COLLECTION].find_one({"_id": sid})
        return _serialize_subscription(updated)

    async def delete_subscription(self, company_id: Any, subscription_id: str) -> Dict[str, Any]:
        cid, sid = _oid(company_id), _oid(subscription_id)
        if not cid or not sid:
            raise AppException(400, "Invalid subscription ID")
        res = await self.db[SUBSCRIPTIONS_COLLECTION].update_one(
            {"_id": sid, "companyId": cid, "deletedAt": None},
            {"$set": {"deletedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Subscription not found")
        return {"deleted": True}


async def check_subscription_renewals() -> None:
    """Scheduled job: flag subscriptions entering renewal window or expired."""
    try:
        db = _get_db()
        today = date.today()
        now = datetime.now(timezone.utc)
        cursor = db[SUBSCRIPTIONS_COLLECTION].find({
            "deletedAt": None,
            "status": {"$in": ["active", "renewal_due"]},
        })
        async for doc in cursor:
            end_str = doc.get("endDate")
            if not end_str:
                continue
            try:
                end_dt = date.fromisoformat(str(end_str)[:10])
            except ValueError:
                continue
            notice_days = int(doc.get("renewalNoticeDays") or 30)
            if end_dt < today and not doc.get("autoRenew"):
                await db[SUBSCRIPTIONS_COLLECTION].update_one(
                    {"_id": doc["_id"]},
                    {
                        "$set": {"status": "expired", "churnedAt": now, "updatedAt": now},
                        "$push": {"events": {"at": now, "actor": "system", "event": "Subscription expired without renewal"}},
                    },
                )
            elif today <= end_dt <= today + timedelta(days=notice_days) and doc.get("status") != "renewal_due":
                await db[SUBSCRIPTIONS_COLLECTION].update_one(
                    {"_id": doc["_id"]},
                    {
                        "$set": {"status": "renewal_due", "updatedAt": now},
                        "$push": {"events": {"at": now, "actor": "system", "event": f"Entered {notice_days}-day renewal reminder window"}},
                    },
                )
    except Exception as exc:
        logger.warning("Subscription renewal job error: %s", exc)
