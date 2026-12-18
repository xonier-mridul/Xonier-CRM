"""Tenant-scoped full data export and full data deletion (LGPD / data ownership)."""
from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import date, datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from bson import DBRef, ObjectId

from app.utils.custom_exception import AppException

CONFIRM_DELETE_PHRASE = "DELETE ALL COMPANY DATA"
AUDIT_COLLECTION = "company_data_audit_logs"

# All tenant-scoped MongoDB collections across CRM, tasks, comms, referrals, and bridges.
TENANT_COLLECTIONS: Tuple[str, ...] = (
    # Core CRM
    "leads",
    "organizations",
    "persons",
    "deals",
    "deal_stage_settings",
    "deal_stage_automation_rules",
    "activities",
    "next_actions",
    "notes",
    "calender_events",
    "enquiries",
    "queries",
    # Quotations, Invoices, Billing
    "quotations",
    "quotation_histories",
    "invoices",
    "payments",
    "subscriptions",
    # Tasks & Teams
    "tasks",
    "sub_tasks",
    "task_activities",
    "task_remarks",
    "task_reports",
    "task_timelogs",
    "task_categories",
    "task_statuses",
    "sales_lead_tasks",
    "sales_lead_task_requests",
    "teams",
    "team_categories",
    # Campaigns & Communications
    "campaigns",
    "campaign_leads",
    "call_sessions",
    "telephone_numbers",
    "sms_history",
    "email_templates",
    "email_history",
    "lead_follow_up_reminders",
    "mobile_push_tokens",
    # Forms & Custom Fields
    "custom_fields",
    "user_form",
    "user_custom_fields",
    # Support & Referrals
    "support_tickets",
    "ticket_comments",
    "ticket_settings",
    "referral_settings",
    "commission_plans",
    "referral_partners",
    "referral_conflicts",
    # Users & Notifications
    "users",
    "notifications",
    # Channel Bridges & OAuth (wiped on delete; auth collections excluded from export)
    "gmail_connections",
    "gmail_oauth_states",
    "whatsapp_connections",
    "whatsapp_auth",
    "whatsapp_chats",
    "whatsapp_contacts",
    "whatsapp_messages",
    "whatsapp_sends",
    "linkedin_auth",
    "linkedin_chats",
    "linkedin_contacts",
    "linkedin_messages",
)

# Never include raw credentials, OAuth tokens, or session keys in exported archives.
NON_EXPORTABLE_COLLECTIONS = frozenset({
    "gmail_connections",
    "gmail_oauth_states",
    "whatsapp_auth",
    "linkedin_auth",
})

REDACTED_FIELDS = frozenset({
    "password",
    "refreshToken",
    "accessToken",
    "otp",
    "secret",
    "token",
    "encryptedRefreshToken",
    "encryptedAccessToken",
    "sessionKey",
    "authState",
    "cookies",
    "li_at",
    "jsessionid",
})


def _get_db():
    from app.core.config import get_setting
    from app.db.db import Client

    return Client[get_setting().DATABASE_NAME]


def _company_filter(company_oid: ObjectId, company_code: Optional[str] = None) -> Dict[str, Any]:
    """Match documents belonging to a tenant regardless of ObjectId/string/DBRef storage."""
    clauses: List[Dict[str, Any]] = [
        {"companyId": company_oid},
        {"companyId": str(company_oid)},
        {"companyId.$id": company_oid},
    ]
    if company_code:
        clauses.append({"companyId": company_code})
    return {"$or": clauses}


def _serialize_value(value: Any) -> Any:
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, DBRef):
        return str(value.id)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    if isinstance(value, list):
        return [_serialize_value(item) for item in value]
    if isinstance(value, dict):
        return {
            str(k): "[REDACTED]" if str(k) in REDACTED_FIELDS else _serialize_value(v)
            for k, v in value.items()
        }
    return value


def _redact_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    return _serialize_value(doc)


def _docs_to_csv(docs: List[Dict[str, Any]]) -> str:
    if not docs:
        return ""
    fieldnames: List[str] = []
    seen = set()
    for doc in docs:
        for key in doc.keys():
            if key not in seen:
                seen.add(key)
                fieldnames.append(key)

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for doc in docs:
        row = {
            k: json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v
            for k, v in doc.items()
        }
        writer.writerow(row)
    return buf.getvalue()


class CompanyDataService:
    """Service for full tenant data export and full tenant data deletion."""

    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    def _resolve_company(self, company: Any) -> Tuple[ObjectId, Optional[str], str]:
        if company is None:
            raise AppException(403, "Company context missing")
        raw_id = getattr(company, "id", None) or (company.get("id") if isinstance(company, dict) else None)
        if not raw_id or not ObjectId.is_valid(str(raw_id)):
            raise AppException(403, "Invalid company context")
        company_oid = ObjectId(str(raw_id))
        company_code = getattr(company, "companyId", None) or (
            company.get("companyId") if isinstance(company, dict) else None
        )
        company_name = getattr(company, "companyName", None) or (
            company.get("companyName") if isinstance(company, dict) else None
        ) or str(company_oid)
        return company_oid, company_code, company_name

    async def _record_audit(
        self,
        company_oid: ObjectId,
        actor: Dict[str, Any],
        action: str,
        counts: Dict[str, int],
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        actor_id = actor.get("id") or actor.get("_id")
        await self.db[AUDIT_COLLECTION].insert_one({
            "companyId": company_oid,
            "actorId": str(actor_id) if actor_id else None,
            "actorEmail": actor.get("email"),
            "action": action,
            "collectionsCount": len(counts),
            "recordsCount": sum(counts.values()),
            "counts": counts,
            "ipAddress": ip_address,
            "userAgent": user_agent,
            "extra": extra or {},
            "createdAt": datetime.now(timezone.utc),
        })

    async def export_company_data(
        self,
        company: Any,
        actor: Dict[str, Any],
        export_format: str = "json",
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Tuple[io.BytesIO, str, Dict[str, Any]]:
        """Export all tenant-scoped CRM data as a ZIP archive of JSON or CSV files."""
        fmt = (export_format or "json").lower()
        if fmt not in ("json", "csv"):
            raise AppException(422, "Export format must be 'json' or 'csv'")

        company_oid, company_code, company_name = self._resolve_company(company)
        tenant_filter = _company_filter(company_oid, company_code)

        existing_names = set(await self.db.list_collection_names())
        counts: Dict[str, int] = {}

        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            # Export company profile & settings
            if "companies" in existing_names:
                company_doc = await self.db["companies"].find_one({"_id": company_oid})
                if company_doc:
                    sanitized = [_redact_doc(company_doc)]
                    counts["companies"] = 1
                    content = (
                        json.dumps(sanitized, indent=2, ensure_ascii=False)
                        if fmt == "json"
                        else _docs_to_csv(sanitized)
                    )
                    zf.writestr(f"companies.{fmt}", content)

            # Export all non-secret tenant collections
            for name in TENANT_COLLECTIONS:
                if name in NON_EXPORTABLE_COLLECTIONS or name not in existing_names:
                    continue
                cursor = self.db[name].find(tenant_filter)
                docs = [_redact_doc(doc) async for doc in cursor]
                if not docs:
                    continue
                counts[name] = len(docs)
                content = (
                    json.dumps(docs, indent=2, ensure_ascii=False)
                    if fmt == "json"
                    else _docs_to_csv(docs)
                )
                zf.writestr(f"{name}.{fmt}", content)

            manifest = {
                "exportedAt": datetime.now(timezone.utc).isoformat(),
                "companyId": str(company_oid),
                "companyCode": company_code,
                "companyName": company_name,
                "format": fmt,
                "totalRecords": sum(counts.values()),
                "collections": counts,
            }
            zf.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))

        await self._record_audit(
            company_oid=company_oid,
            actor=actor,
            action="export",
            counts=counts,
            ip_address=ip_address,
            user_agent=user_agent,
            extra={"format": fmt},
        )

        zip_buffer.seek(0)
        date_stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        filename = f"company-export-{company_oid}-{date_stamp}.zip"
        return zip_buffer, filename, manifest

    async def delete_company_data(
        self,
        company: Any,
        actor: Dict[str, Any],
        confirm: bool,
        confirm_phrase: str,
        dry_run: bool = False,
        delete_company_record: bool = True,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Permanently delete all tenant-scoped data (with dry-run and confirmation guard)."""
        if not confirm or confirm_phrase.strip() != CONFIRM_DELETE_PHRASE:
            raise AppException(
                400,
                f"Confirmation required: set confirm=true and confirmPhrase='{CONFIRM_DELETE_PHRASE}'",
            )

        company_oid, company_code, company_name = self._resolve_company(company)
        tenant_filter = _company_filter(company_oid, company_code)

        existing_names = set(await self.db.list_collection_names())
        counts: Dict[str, int] = {}

        for name in TENANT_COLLECTIONS:
            if name not in existing_names:
                continue
            if dry_run:
                count = await self.db[name].count_documents(tenant_filter)
            else:
                res = await self.db[name].delete_many(tenant_filter)
                count = res.deleted_count
            if count > 0:
                counts[name] = count

        if delete_company_record and "companies" in existing_names:
            if dry_run:
                comp_count = await self.db["companies"].count_documents({"_id": company_oid})
            else:
                res = await self.db["companies"].delete_one({"_id": company_oid})
                comp_count = res.deleted_count
            if comp_count > 0:
                counts["companies"] = comp_count

        if not dry_run:
            await self._record_audit(
                company_oid=company_oid,
                actor=actor,
                action="delete",
                counts=counts,
                ip_address=ip_address,
                user_agent=user_agent,
                extra={"deleteCompanyRecord": delete_company_record},
            )

        return {
            "companyId": str(company_oid),
            "companyName": company_name,
            "dryRun": dry_run,
            "totalDeleted": sum(counts.values()),
            "collections": counts,
        }
