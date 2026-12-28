"""Projects, Milestones, Timesheets, Resource Planning & Profit Service (Module 3)."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from bson import ObjectId

from app.core.config import get_setting
from app.utils.custom_exception import AppException

PROJECTS_COLLECTION = "projects"
TIMESHEETS_COLLECTION = "project_timesheets"
CONTRACTS_COLLECTION = "contracts"

VALID_STATUSES = {"planning", "active", "on_hold", "completed", "cancelled"}
VALID_BILLING_MODELS = {"fixed_price", "time_and_material", "retainer_pod"}
VALID_MILESTONE_STATUSES = {"pending", "in_progress", "completed", "billed"}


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


def _compute_financials(doc: Dict[str, Any], entries: List[Dict[str, Any]]) -> Dict[str, Any]:
    billing_model = doc.get("billingModel") or "fixed_price"
    budget = float(doc.get("budget") or 0)
    planned_hours = float(doc.get("plannedHours") or 0)
    default_cost = float(doc.get("defaultCostRate") or 0)
    default_bill = float(doc.get("defaultBillableRate") or 0)

    total_hours = 0.0
    billable_hours = 0.0
    non_billable_hours = 0.0
    delivery_cost = 0.0
    billable_value = 0.0

    for e in entries:
        hrs = float(e.get("hours") or 0)
        c_rate = float(e.get("costRate") if e.get("costRate") is not None else default_cost)
        b_rate = float(e.get("billableRate") if e.get("billableRate") is not None else default_bill)
        total_hours += hrs
        delivery_cost += hrs * c_rate
        if e.get("billable", True):
            billable_hours += hrs
            billable_value += hrs * b_rate
        else:
            non_billable_hours += hrs

    revenue = billable_value if billing_model == "time_and_material" else budget
    profit = round(revenue - delivery_cost, 2)
    margin_pct = round((profit / revenue) * 100, 1) if revenue > 0 else 0.0
    hours_util_pct = round((total_hours / planned_hours) * 100, 1) if planned_hours > 0 else 0.0

    return {
        "totalHours": round(total_hours, 2),
        "billableHours": round(billable_hours, 2),
        "nonBillableHours": round(non_billable_hours, 2),
        "deliveryCost": round(delivery_cost, 2),
        "billableValue": round(billable_value, 2),
        "revenue": round(revenue, 2),
        "profit": profit,
        "marginPct": margin_pct,
        "hoursUtilizationPct": hours_util_pct,
    }


def _serialize_timesheet(e: Dict[str, Any]) -> Dict[str, Any]:
    hrs = float(e.get("hours") or 0)
    c_rate = float(e.get("costRate") or 0)
    b_rate = float(e.get("billableRate") or 0)
    return {
        "id": str(e["_id"]),
        "projectId": str(e["projectId"]),
        "memberName": e.get("memberName") or "Team Member",
        "memberEmail": e.get("memberEmail") or "",
        "workDate": e.get("workDate") or "",
        "hours": hrs,
        "billable": bool(e.get("billable", True)),
        "costRate": c_rate,
        "billableRate": b_rate,
        "costAmount": round(hrs * c_rate, 2),
        "billableAmount": round(hrs * b_rate, 2) if e.get("billable", True) else 0.0,
        "milestoneId": e.get("milestoneId"),
        "description": e.get("description") or "",
        "createdAt": e["createdAt"].isoformat() if isinstance(e.get("createdAt"), datetime) else e.get("createdAt"),
    }


def _serialize_project(doc: Dict[str, Any], entries: List[Dict[str, Any]]) -> Dict[str, Any]:
    fin = _compute_financials(doc, entries)
    milestones = doc.get("milestones") or []
    completed_milestones = sum(1 for m in milestones if m.get("status") in ("completed", "billed"))
    return {
        "id": str(doc["_id"]),
        "projectCode": doc.get("projectCode", ""),
        "name": doc.get("name", ""),
        "clientName": doc.get("clientName", ""),
        "clientCompany": doc.get("clientCompany", ""),
        "contractId": str(doc["contractId"]) if doc.get("contractId") else None,
        "dealId": str(doc["dealId"]) if doc.get("dealId") else None,
        "billingModel": doc.get("billingModel") or "fixed_price",
        "currency": doc.get("currency") or "USD",
        "budget": float(doc.get("budget") or 0),
        "plannedHours": float(doc.get("plannedHours") or 0),
        "defaultCostRate": float(doc.get("defaultCostRate") or 0),
        "defaultBillableRate": float(doc.get("defaultBillableRate") or 0),
        "startDate": doc.get("startDate") or "",
        "endDate": doc.get("endDate") or "",
        "status": doc.get("status") or "active",
        "description": doc.get("description") or "",
        "milestones": milestones,
        "milestonesTotal": len(milestones),
        "milestonesCompleted": completed_milestones,
        "resources": doc.get("resources") or [],
        "financials": fin,
        "createdAt": doc["createdAt"].isoformat() if isinstance(doc.get("createdAt"), datetime) else doc.get("createdAt"),
        "updatedAt": doc["updatedAt"].isoformat() if isinstance(doc.get("updatedAt"), datetime) else doc.get("updatedAt"),
    }


class ProjectService:
    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    async def _next_code(self, company_oid: ObjectId) -> str:
        year = datetime.now(timezone.utc).year
        count = await self.db[PROJECTS_COLLECTION].count_documents({"companyId": company_oid})
        return f"PRJ-{year}-{count + 1:04d}"

    async def list_projects(
        self,
        company_id: Any,
        status: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")

        p_cursor = self.db[PROJECTS_COLLECTION].find({"companyId": cid, "deletedAt": None}).sort([("createdAt", -1)])
        raw_projects = [doc async for doc in p_cursor]

        t_cursor = self.db[TIMESHEETS_COLLECTION].find({"companyId": cid, "deletedAt": None})
        entries_by_project: Dict[str, List[Dict[str, Any]]] = {}
        hours_by_member: Dict[str, float] = {}
        async for entry in t_cursor:
            pid = str(entry["projectId"])
            entries_by_project.setdefault(pid, []).append(entry)
            m_key = (entry.get("memberEmail") or entry.get("memberName") or "Unknown").strip().lower()
            hours_by_member[m_key] = round(hours_by_member.get(m_key, 0.0) + float(entry.get("hours") or 0), 2)

        all_items = [_serialize_project(p, entries_by_project.get(str(p["_id"]), [])) for p in raw_projects]

        # Resource planning aggregation across active/planning projects
        resource_map: Dict[str, Dict[str, Any]] = {}
        for p in all_items:
            if p["status"] not in ("active", "planning"):
                continue
            for r in p["resources"]:
                key = (r.get("email") or r.get("name") or "member").strip().lower()
                rec = resource_map.setdefault(key, {
                    "name": r.get("name") or "Member",
                    "email": r.get("email") or "",
                    "role": r.get("role") or "Developer",
                    "weeklyAllocatedHours": 0.0,
                    "loggedHours": hours_by_member.get(key, 0.0),
                    "activeProjects": [],
                })
                rec["weeklyAllocatedHours"] = round(rec["weeklyAllocatedHours"] + float(r.get("weeklyHours") or 0), 1)
                rec["activeProjects"].append({"id": p["id"], "name": p["name"], "weeklyHours": float(r.get("weeklyHours") or 0)})

        resources_summary = sorted(resource_map.values(), key=lambda x: x["weeklyAllocatedHours"], reverse=True)

        # Portfolio KPIs
        active_items = [p for p in all_items if p["status"] == "active"]
        total_revenue = round(sum(p["financials"]["revenue"] for p in all_items if p["status"] != "cancelled"), 2)
        total_cost = round(sum(p["financials"]["deliveryCost"] for p in all_items if p["status"] != "cancelled"), 2)
        total_profit = round(total_revenue - total_cost, 2)
        avg_margin = round((total_profit / total_revenue) * 100, 1) if total_revenue > 0 else 0.0
        total_hours = round(sum(p["financials"]["totalHours"] for p in all_items), 2)
        billable_hours = round(sum(p["financials"]["billableHours"] for p in all_items), 2)

        filtered = list(all_items)
        if status and status != "all":
            filtered = [p for p in filtered if p["status"] == status]
        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                p for p in filtered
                if q in p["name"].lower()
                or q in p["clientName"].lower()
                or q in p["clientCompany"].lower()
                or q in p["projectCode"].lower()
            ]

        return {
            "projects": filtered,
            "resources": resources_summary,
            "summary": {
                "totalProjects": len(all_items),
                "activeProjects": len(active_items),
                "totalRevenue": total_revenue,
                "totalCost": total_cost,
                "totalProfit": total_profit,
                "avgMarginPct": avg_margin,
                "totalHours": total_hours,
                "billableHours": billable_hours,
                "billablePct": round((billable_hours / total_hours) * 100, 1) if total_hours > 0 else 0.0,
                "overallocatedMembers": sum(1 for r in resources_summary if r["weeklyAllocatedHours"] > 40),
            },
        }

    async def get_project(self, company_id: Any, project_id: str) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        doc = await self.db[PROJECTS_COLLECTION].find_one({"_id": pid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Project not found")
        t_cursor = self.db[TIMESHEETS_COLLECTION].find({"projectId": pid, "companyId": cid, "deletedAt": None}).sort([("workDate", -1), ("createdAt", -1)])
        entries = [e async for e in t_cursor]
        out = _serialize_project(doc, entries)
        out["timesheets"] = [_serialize_timesheet(e) for e in entries]
        return out

    async def create_project(self, company_id: Any, payload: Dict[str, Any], actor: Dict[str, Any]) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        billing_model = payload.get("billingModel") or "fixed_price"
        if billing_model not in VALID_BILLING_MODELS:
            raise AppException(422, "Invalid billing model")
        status = payload.get("status") or "active"
        if status not in VALID_STATUSES:
            status = "active"

        code = await self._next_code(cid)
        now = datetime.now(timezone.utc)
        doc = {
            "companyId": cid,
            "projectCode": code,
            "name": (payload.get("name") or "").strip(),
            "clientName": (payload.get("clientName") or "").strip(),
            "clientCompany": (payload.get("clientCompany") or payload.get("clientName") or "").strip(),
            "contractId": _oid(payload.get("contractId")),
            "dealId": _oid(payload.get("dealId")),
            "billingModel": billing_model,
            "currency": (payload.get("currency") or "USD").upper(),
            "budget": float(payload.get("budget") or 0),
            "plannedHours": float(payload.get("plannedHours") or 160),
            "defaultCostRate": float(payload.get("defaultCostRate") or 25),
            "defaultBillableRate": float(payload.get("defaultBillableRate") or 65),
            "startDate": payload.get("startDate") or date.today().isoformat(),
            "endDate": payload.get("endDate") or "",
            "status": status,
            "description": (payload.get("description") or "").strip(),
            "milestones": [],
            "resources": [],
            "createdBy": _actor_label(actor),
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[PROJECTS_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id
        return _serialize_project(doc, [])

    async def create_from_contract(self, company_id: Any, contract_id: str, actor: Dict[str, Any]) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        contract = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not contract:
            raise AppException(404, "Contract not found")
        payload = {
            "name": contract.get("title") or contract.get("contractNumber"),
            "clientName": contract.get("counterpartyName") or "Client",
            "clientCompany": contract.get("counterpartyCompany") or contract.get("counterpartyName") or "",
            "contractId": str(ctid),
            "dealId": str(contract["dealId"]) if contract.get("dealId") else None,
            "billingModel": "fixed_price",
            "currency": contract.get("currency") or "USD",
            "budget": float(contract.get("contractValue") or 0),
            "plannedHours": 160,
            "defaultCostRate": 25,
            "defaultBillableRate": 65,
            "startDate": contract.get("startDate") or date.today().isoformat(),
            "endDate": contract.get("endDate") or "",
            "status": "active",
        }
        return await self.create_project(cid, payload, actor)

    async def update_status(self, company_id: Any, project_id: str, status: str) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        if status not in VALID_STATUSES:
            raise AppException(422, "Invalid project status")
        res = await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid, "companyId": cid, "deletedAt": None},
            {"$set": {"status": status, "updatedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Project not found")
        return await self.get_project(cid, project_id)

    async def delete_project(self, company_id: Any, project_id: str) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        res = await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid, "companyId": cid, "deletedAt": None},
            {"$set": {"deletedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Project not found")
        return {"deleted": True}

    # ─── Milestones ───────────────────────────────────────────────────────────

    async def add_milestone(self, company_id: Any, project_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        milestone = {
            "milestoneId": uuid4().hex[:10],
            "title": (payload.get("title") or "").strip(),
            "dueDate": payload.get("dueDate") or "",
            "amount": float(payload.get("amount") or 0),
            "status": "pending",
        }
        res = await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid, "companyId": cid, "deletedAt": None},
            {"$push": {"milestones": milestone}, "$set": {"updatedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Project not found")
        return await self.get_project(cid, project_id)

    async def update_milestone_status(
        self, company_id: Any, project_id: str, milestone_id: str, status: str
    ) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        if status not in VALID_MILESTONE_STATUSES:
            raise AppException(422, "Invalid milestone status")
        doc = await self.db[PROJECTS_COLLECTION].find_one({"_id": pid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Project not found")
        milestones = doc.get("milestones") or []
        updated = False
        for m in milestones:
            if m.get("milestoneId") == milestone_id:
                m["status"] = status
                updated = True
                break
        if not updated:
            raise AppException(404, "Milestone not found")
        await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid},
            {"$set": {"milestones": milestones, "updatedAt": datetime.now(timezone.utc)}},
        )
        return await self.get_project(cid, project_id)

    # ─── Resource Pod Assignment ──────────────────────────────────────────────

    async def add_resource(self, company_id: Any, project_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        resource = {
            "resourceId": uuid4().hex[:10],
            "name": (payload.get("name") or "").strip(),
            "email": (payload.get("email") or "").strip().lower(),
            "role": (payload.get("role") or "Developer").strip(),
            "weeklyHours": float(payload.get("weeklyHours") or 20),
            "costRate": float(payload.get("costRate") or 25),
            "billableRate": float(payload.get("billableRate") or 65),
        }
        res = await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid, "companyId": cid, "deletedAt": None},
            {"$push": {"resources": resource}, "$set": {"updatedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Project not found")
        return await self.get_project(cid, project_id)

    async def remove_resource(self, company_id: Any, project_id: str, resource_id: str) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        doc = await self.db[PROJECTS_COLLECTION].find_one({"_id": pid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Project not found")
        resources = [r for r in (doc.get("resources") or []) if r.get("resourceId") != resource_id]
        await self.db[PROJECTS_COLLECTION].update_one(
            {"_id": pid},
            {"$set": {"resources": resources, "updatedAt": datetime.now(timezone.utc)}},
        )
        return await self.get_project(cid, project_id)

    # ─── Timesheets ───────────────────────────────────────────────────────────

    async def log_timesheet(
        self, company_id: Any, project_id: str, payload: Dict[str, Any], actor: Dict[str, Any]
    ) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(project_id)
        if not cid or not pid:
            raise AppException(400, "Invalid project ID")
        project = await self.db[PROJECTS_COLLECTION].find_one({"_id": pid, "companyId": cid, "deletedAt": None})
        if not project:
            raise AppException(404, "Project not found")

        hours = float(payload.get("hours") or 0)
        if hours <= 0 or hours > 24:
            raise AppException(422, "Hours must be between 0.1 and 24")

        member_name = (payload.get("memberName") or _actor_label(actor)).strip()
        member_email = (payload.get("memberEmail") or "").strip().lower()

        # Inherit resource-specific rates if assigned, else project defaults
        cost_rate = payload.get("costRate")
        billable_rate = payload.get("billableRate")
        if cost_rate is None or billable_rate is None:
            matched_res = next(
                (r for r in (project.get("resources") or [])
                 if (member_email and r.get("email") == member_email)
                 or r.get("name", "").lower() == member_name.lower()),
                None,
            )
            if cost_rate is None:
                cost_rate = float(matched_res["costRate"]) if matched_res else float(project.get("defaultCostRate") or 0)
            if billable_rate is None:
                billable_rate = float(matched_res["billableRate"]) if matched_res else float(project.get("defaultBillableRate") or 0)

        now = datetime.now(timezone.utc)
        entry = {
            "companyId": cid,
            "projectId": pid,
            "memberName": member_name,
            "memberEmail": member_email,
            "workDate": payload.get("workDate") or date.today().isoformat(),
            "hours": round(hours, 2),
            "billable": bool(payload.get("billable", True)),
            "costRate": float(cost_rate),
            "billableRate": float(billable_rate),
            "milestoneId": payload.get("milestoneId"),
            "description": (payload.get("description") or "").strip(),
            "deletedAt": None,
            "createdAt": now,
        }
        res = await self.db[TIMESHEETS_COLLECTION].insert_one(entry)
        entry["_id"] = res.inserted_id
        return _serialize_timesheet(entry)

    async def delete_timesheet(self, company_id: Any, project_id: str, entry_id: str) -> Dict[str, Any]:
        cid, pid, eid = _oid(company_id), _oid(project_id), _oid(entry_id)
        if not cid or not pid or not eid:
            raise AppException(400, "Invalid ID")
        res = await self.db[TIMESHEETS_COLLECTION].update_one(
            {"_id": eid, "projectId": pid, "companyId": cid, "deletedAt": None},
            {"$set": {"deletedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Timesheet entry not found")
        return {"deleted": True}
