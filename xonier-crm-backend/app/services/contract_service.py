"""Native Contracts & E-Signature Service (zero 3rd-party cost)."""
from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Any, Dict, List, Optional, Tuple
from uuid import uuid4

import aiosmtplib
from bson import ObjectId

from app.core.config import get_setting
from app.services.contract_pdf_service import build_contract_pdf
from app.utils.custom_exception import AppException

logger = logging.getLogger(__name__)

TEMPLATES_COLLECTION = "contract_templates"
CONTRACTS_COLLECTION = "contracts"
CONTRACT_FILES_COLLECTION = "contract_files"
MAX_UPLOADED_PDF_BYTES = 10 * 1024 * 1024  # 10 MB

VALID_CATEGORIES = {
    "client_msa",
    "sow",
    "nda",
    "referral_partner",
    "channel_partner",
    "renewal",
}

STARTER_TEMPLATES: List[Dict[str, Any]] = [
    {
        "name": "Client Master Services Agreement (MSA / SOW)",
        "category": "client_msa",
        "defaultTermMonths": 12,
        "defaultAutoRenew": True,
        "defaultRenewalNoticeDays": 30,
        "bodyHtml": (
            "<h2>Master Services Agreement</h2>"
            "<p>This Agreement ({{contract_number}}) is entered into on {{today}} between "
            "<b>{{company_name}}</b> (&quot;Provider&quot;) and <b>{{client_company}}</b> "
            "(represented by {{client_name}}, &quot;Client&quot;).</p>"
            "<h3>1. Scope &amp; Commercial Terms</h3>"
            "<p>Provider agrees to deliver the services agreed under this engagement for a total value of "
            "<b>{{currency}} {{contract_value}}</b>, effective from <b>{{start_date}}</b> through <b>{{end_date}}</b>.</p>"
            "<h3>2. Confidentiality &amp; Data Protection</h3>"
            "<p>Both parties agree to keep all commercial, technical, and customer data strictly confidential "
            "and handle personal data in compliance with applicable data protection laws.</p>"
            "<h3>3. Payment &amp; Renewal</h3>"
            "<p>Invoices are payable within 15 days of issue. Unless terminated in writing at least 30 days "
            "before the end date, this Agreement may be renewed for a subsequent term.</p>"
            "<h3>4. Electronic Signature</h3>"
            "<p>By signing electronically below, both parties confirm this Agreement is legally binding.</p>"
        ),
    },
    {
        "name": "Referral Partner Agreement",
        "category": "referral_partner",
        "defaultTermMonths": 12,
        "defaultAutoRenew": True,
        "defaultRenewalNoticeDays": 30,
        "bodyHtml": (
            "<h2>Referral Partner Agreement</h2>"
            "<p>This Referral Partner Agreement ({{contract_number}}) is entered into on {{today}} between "
            "<b>{{company_name}}</b> and <b>{{partner_name}}</b> (Partner Code: <b>{{partner_code}}</b>).</p>"
            "<h3>1. Referral Attribution &amp; Lock Period</h3>"
            "<p>Qualified leads submitted by Partner through the Partner Portal or assigned referral link "
            "will be attributed to Partner according to the active Program Settings.</p>"
            "<h3>2. Commissions &amp; Payouts</h3>"
            "<p>Partner earns commissions on closed-won deals generated from attributed leads according to the "
            "assigned Commission Plan. Payouts are processed after client payment realization.</p>"
            "<h3>3. Compliance &amp; Consent</h3>"
            "<p>Partner confirms all referred contacts have consented to be contacted and agrees not to engage "
            "in spam or misleading representation of {{company_name}}.</p>"
        ),
    },
    {
        "name": "Channel Partner / Reseller Agreement",
        "category": "channel_partner",
        "defaultTermMonths": 12,
        "defaultAutoRenew": True,
        "defaultRenewalNoticeDays": 30,
        "bodyHtml": (
            "<h2>Channel Partner Agreement</h2>"
            "<p>This Channel Partner Agreement ({{contract_number}}) is made on {{today}} between "
            "<b>{{company_name}}</b> and <b>{{partner_name}}</b> ({{client_company}}, Partner Code: <b>{{partner_code}}</b>).</p>"
            "<h3>1. Authorized Reseller Rights</h3>"
            "<p>{{company_name}} grants Partner a non-exclusive right to market and resell subscriptions "
            "from {{start_date}} to {{end_date}}.</p>"
            "<h3>2. Deal Registration &amp; Margin</h3>"
            "<p>Partner must register opportunities via the Partner Portal to lock deal attribution and "
            "qualify for Channel Partner commission tiers.</p>"
            "<h3>3. Brand &amp; Confidentiality</h3>"
            "<p>Partner shall uphold {{company_name}} brand standards and protect all proprietary pricing and customer records.</p>"
        ),
    },
    {
        "name": "Mutual Non-Disclosure Agreement (NDA)",
        "category": "nda",
        "defaultTermMonths": 24,
        "defaultAutoRenew": False,
        "defaultRenewalNoticeDays": 30,
        "bodyHtml": (
            "<h2>Mutual Non-Disclosure Agreement</h2>"
            "<p>Effective {{today}}, <b>{{company_name}}</b> and <b>{{client_company}}</b> ({{client_name}}) "
            "agree to protect all Confidential Information disclosed during business discussions.</p>"
            "<h3>1. Obligations</h3>"
            "<p>Neither party shall disclose Confidential Information to any third party without prior written consent, "
            "for a period covering {{start_date}} to {{end_date}}.</p>"
        ),
    },
]


def _get_db():
    from app.db.db import Client

    return Client[get_setting().DATABASE_NAME]


def _oid(val: Any) -> Optional[ObjectId]:
    if isinstance(val, ObjectId):
        return val
    if val and ObjectId.is_valid(str(val)):
        return ObjectId(str(val))
    return None


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _compute_doc_sha256(contract_number: str, rendered_html: str, signers: List[Dict[str, Any]]) -> str:
    sig_fingerprint = "|".join(
        f"{s.get('email')}:{s.get('status')}:{s.get('signedAt') or ''}"
        for s in signers
    )
    payload = f"{contract_number}\n{rendered_html}\n{sig_fingerprint}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def render_template_html(body_html: str, variables: Dict[str, Any]) -> str:
    out = body_html or ""
    for key, val in variables.items():
        out = out.replace(f"{{{{{key}}}}}", str(val if val is not None else "—"))
    return out


def _serialize_template(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "name": doc.get("name", ""),
        "category": doc.get("category", "client_msa"),
        "bodyHtml": doc.get("bodyHtml", ""),
        "defaultTermMonths": int(doc.get("defaultTermMonths") or 12),
        "defaultAutoRenew": bool(doc.get("defaultAutoRenew", True)),
        "defaultRenewalNoticeDays": int(doc.get("defaultRenewalNoticeDays") or 30),
        "isActive": bool(doc.get("isActive", True)),
        "createdAt": doc["createdAt"].isoformat() if isinstance(doc.get("createdAt"), datetime) else doc.get("createdAt"),
        "updatedAt": doc["updatedAt"].isoformat() if isinstance(doc.get("updatedAt"), datetime) else doc.get("updatedAt"),
    }


def _serialize_signer(s: Dict[str, Any], include_signature_image: bool = False) -> Dict[str, Any]:
    out = {
        "signerId": s.get("signerId"),
        "name": s.get("name"),
        "email": s.get("email"),
        "role": s.get("role", "client"),
        "status": s.get("status", "pending"),
        "viewedAt": s["viewedAt"].isoformat() if isinstance(s.get("viewedAt"), datetime) else s.get("viewedAt"),
        "signedAt": s["signedAt"].isoformat() if isinstance(s.get("signedAt"), datetime) else s.get("signedAt"),
        "declinedAt": s["declinedAt"].isoformat() if isinstance(s.get("declinedAt"), datetime) else s.get("declinedAt"),
        "declineReason": s.get("declineReason"),
        "signatureType": s.get("signatureType"),
        "typedName": s.get("typedName"),
        "ipAddress": s.get("ipAddress"),
    }
    if include_signature_image:
        out["signatureImage"] = s.get("signatureImage")
    return out


def _clean_actor_value(val: Any) -> str:
    if not val or not isinstance(val, str):
        return "System"
    if val.startswith("gAAAAA"):
        try:
            from app.services.commercial_relationship_service import decrypt_safe
            dec = decrypt_safe(val)
            if dec and not dec.startswith("gAAAAA"):
                return dec
        except Exception:
            pass
        return "Admin"
    return val


def _actor_label(actor: Dict[str, Any]) -> str:
    raw_email = actor.get("email")
    if raw_email and isinstance(raw_email, str):
        cleaned = _clean_actor_value(raw_email)
        if cleaned and cleaned != "Admin":
            return cleaned
    name = f"{actor.get('firstName') or ''} {actor.get('lastName') or ''}".strip()
    return name or "Admin"


def _serialize_contract(doc: Dict[str, Any], include_signature_images: bool = False) -> Dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "contractNumber": doc.get("contractNumber", ""),
        "title": doc.get("title", ""),
        "category": doc.get("category", "client_msa"),
        "status": doc.get("status", "draft"),
        "templateId": str(doc["templateId"]) if doc.get("templateId") else None,
        "dealId": str(doc["dealId"]) if doc.get("dealId") else None,
        "quotationId": str(doc["quotationId"]) if doc.get("quotationId") else None,
        "partnerId": str(doc["partnerId"]) if doc.get("partnerId") else None,
        "parentContractId": str(doc["parentContractId"]) if doc.get("parentContractId") else None,
        "counterpartyName": doc.get("counterpartyName") or "",
        "counterpartyCompany": doc.get("counterpartyCompany") or "",
        "counterpartyEmail": doc.get("counterpartyEmail") or "",
        "currency": doc.get("currency") or "USD",
        "contractValue": float(doc.get("contractValue") or 0),
        "startDate": doc.get("startDate"),
        "endDate": doc.get("endDate"),
        "autoRenew": bool(doc.get("autoRenew", False)),
        "renewalNoticeDays": int(doc.get("renewalNoticeDays") or 30),
        "renderedHtml": doc.get("renderedHtml") or "",
        "sourceType": doc.get("sourceType") or "template",
        "hasUploadedPdf": (doc.get("sourceType") == "uploaded_pdf"),
        "uploadedFileName": doc.get("uploadedFileName"),
        "uploadedFileSize": doc.get("uploadedFileSize"),
        "documentSha256": doc.get("documentSha256"),
        "signers": [_serialize_signer(s, include_signature_images) for s in (doc.get("signers") or [])],
        "auditTrail": [
            {
                "at": e["at"].isoformat() if isinstance(e.get("at"), datetime) else e.get("at"),
                "actor": _clean_actor_value(e.get("actor")),
                "event": e.get("event"),
                "ip": e.get("ip"),
            }
            for e in (doc.get("auditTrail") or [])
        ],
        "createdAt": doc["createdAt"].isoformat() if isinstance(doc.get("createdAt"), datetime) else doc.get("createdAt"),
        "updatedAt": doc["updatedAt"].isoformat() if isinstance(doc.get("updatedAt"), datetime) else doc.get("updatedAt"),
    }


async def _send_signing_email(to_email: str, signer_name: str, contract_title: str, company_name: str, sign_url: str) -> bool:
    """Best-effort SMTP invite email; never blocks contract sending if SMTP isn't configured."""
    try:
        settings = get_setting()
        if not settings.EMAIL_HOST or not settings.EMAIL_USER or not settings.EMAIL_PASS:
            return False
        msg = EmailMessage()
        msg["Subject"] = f"Signature Requested: {contract_title} ({company_name})"
        msg["From"] = settings.FROM_EMAIL or settings.EMAIL_USER
        msg["To"] = to_email
        msg.set_content(
            f"Hi {signer_name},\n\n"
            f"{company_name} has sent you '{contract_title}' for electronic signature.\n\n"
            f"Review and sign here: {sign_url}\n\n"
            f"This link expires in 14 days."
        )
        msg.add_alternative(
            f"""
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;">
              <h2 style="margin:0 0 8px;">Signature Requested</h2>
              <p style="color:#475569;font-size:14px;">Hi <b>{signer_name}</b>, <b>{company_name}</b> has sent you <b>{contract_title}</b> to review and sign electronically.</p>
              <p style="margin:24px 0;">
                <a href="{sign_url}" style="display:inline-block;background:#0d9488;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:14px;">
                  Review &amp; Sign Document
                </a>
              </p>
              <p style="color:#64748b;font-size:12px;">Or copy this link into your browser:<br/>{sign_url}</p>
            </div>
            """,
            subtype="html",
        )
        port = int(settings.EMAIL_PORT or 465)
        await aiosmtplib.send(
            msg,
            hostname=settings.EMAIL_HOST,
            port=port,
            username=settings.EMAIL_USER,
            password=settings.EMAIL_PASS,
            use_tls=(port == 465),
            start_tls=(port == 587),
            timeout=10,
        )
        return True
    except Exception as exc:
        logger.warning("Signing email skipped/failed for %s: %s", to_email, exc)
        return False


class ContractService:
    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    # ─── Templates ────────────────────────────────────────────────────────────

    async def ensure_starter_templates(self, company_id: Any) -> None:
        cid = _oid(company_id)
        if not cid:
            return
        count = await self.db[TEMPLATES_COLLECTION].count_documents({"companyId": cid, "deletedAt": None})
        if count > 0:
            return
        now = datetime.now(timezone.utc)
        docs = [
            {
                "companyId": cid,
                **tpl,
                "isActive": True,
                "deletedAt": None,
                "createdAt": now,
                "updatedAt": now,
            }
            for tpl in STARTER_TEMPLATES
        ]
        await self.db[TEMPLATES_COLLECTION].insert_many(docs)

    async def list_templates(self, company_id: Any) -> List[Dict[str, Any]]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        await self.ensure_starter_templates(cid)
        cursor = self.db[TEMPLATES_COLLECTION].find({"companyId": cid, "deletedAt": None}).sort([("createdAt", 1)])
        return [_serialize_template(doc) async for doc in cursor]

    async def create_template(self, company_id: Any, payload: Dict[str, Any], actor_id: Optional[str] = None) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        category = payload.get("category") or "client_msa"
        if category not in VALID_CATEGORIES:
            raise AppException(422, f"Invalid template category: {category}")
        now = datetime.now(timezone.utc)
        doc = {
            "companyId": cid,
            "name": payload["name"].strip(),
            "category": category,
            "bodyHtml": payload["bodyHtml"],
            "defaultTermMonths": int(payload.get("defaultTermMonths") or 12),
            "defaultAutoRenew": bool(payload.get("defaultAutoRenew", True)),
            "defaultRenewalNoticeDays": int(payload.get("defaultRenewalNoticeDays") or 30),
            "isActive": True,
            "createdBy": actor_id,
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[TEMPLATES_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id
        return _serialize_template(doc)

    async def update_template(self, company_id: Any, template_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cid, tid = _oid(company_id), _oid(template_id)
        if not cid or not tid:
            raise AppException(400, "Invalid template ID")
        updates = {k: v for k, v in payload.items() if k in ("name", "category", "bodyHtml", "defaultTermMonths", "defaultAutoRenew", "defaultRenewalNoticeDays", "isActive") and v is not None}
        if "category" in updates and updates["category"] not in VALID_CATEGORIES:
            raise AppException(422, "Invalid template category")
        updates["updatedAt"] = datetime.now(timezone.utc)
        res = await self.db[TEMPLATES_COLLECTION].update_one({"_id": tid, "companyId": cid, "deletedAt": None}, {"$set": updates})
        if not res.matched_count:
            raise AppException(404, "Template not found")
        doc = await self.db[TEMPLATES_COLLECTION].find_one({"_id": tid})
        return _serialize_template(doc)

    async def delete_template(self, company_id: Any, template_id: str) -> Dict[str, Any]:
        cid, tid = _oid(company_id), _oid(template_id)
        if not cid or not tid:
            raise AppException(400, "Invalid template ID")
        res = await self.db[TEMPLATES_COLLECTION].update_one(
            {"_id": tid, "companyId": cid, "deletedAt": None},
            {"$set": {"deletedAt": datetime.now(timezone.utc)}},
        )
        if not res.matched_count:
            raise AppException(404, "Template not found")
        return {"deleted": True}

    # ─── Contracts CRUD & Generators ──────────────────────────────────────────

    async def _next_contract_number(self, company_oid: ObjectId) -> str:
        year = datetime.now(timezone.utc).year
        count = await self.db[CONTRACTS_COLLECTION].count_documents({"companyId": company_oid})
        return f"CTR-{year}-{count + 1:04d}"

    async def list_contracts(
        self,
        company_id: Any,
        status: Optional[str] = None,
        category: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        query: Dict[str, Any] = {"companyId": cid, "deletedAt": None}
        if status and status != "all":
            query["status"] = status
        if category and category != "all":
            query["category"] = category
        cursor = self.db[CONTRACTS_COLLECTION].find(query).sort([("createdAt", -1)])
        items = [_serialize_contract(doc) async for doc in cursor]

        if search and search.strip():
            q = search.strip().lower()
            items = [
                c for c in items
                if q in c["title"].lower()
                or q in c["contractNumber"].lower()
                or q in c["counterpartyName"].lower()
                or q in c["counterpartyCompany"].lower()
            ]

        counts = {
            "total": len(items),
            "draft": sum(1 for c in items if c["status"] == "draft"),
            "sent": sum(1 for c in items if c["status"] in ("sent", "partially_signed")),
            "signed": sum(1 for c in items if c["status"] in ("signed", "active")),
            "expiringSoon": sum(1 for c in items if c["status"] == "expiring_soon"),
        }
        return {"contracts": items, "summary": counts}

    async def get_contract(self, company_id: Any, contract_id: str) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        doc = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Contract not found")
        return _serialize_contract(doc, include_signature_images=True)

    async def create_contract(
        self,
        company_id: Any,
        company_name: str,
        payload: Dict[str, Any],
        actor: Dict[str, Any],
        ip: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")

        category = payload.get("category") or "client_msa"
        if category not in VALID_CATEGORIES:
            raise AppException(422, "Invalid contract category")

        contract_number = await self._next_contract_number(cid)
        today_str = date.today().isoformat()
        start_date = payload.get("startDate") or today_str
        end_date = payload.get("endDate") or (date.today() + timedelta(days=365)).isoformat()

        body_html = payload.get("bodyHtml") or ""
        template_oid = _oid(payload.get("templateId"))
        if not body_html and template_oid:
            tpl = await self.db[TEMPLATES_COLLECTION].find_one({"_id": template_oid, "companyId": cid, "deletedAt": None})
            if tpl:
                body_html = tpl.get("bodyHtml") or ""
        if not body_html:
            body_html = f"<h2>{payload['title']}</h2><p>Agreement between {company_name} and {payload.get('counterpartyName', '')}.</p>"

        currency = payload.get("currency") or "USD"
        val = float(payload.get("contractValue") or 0)
        rendered = render_template_html(body_html, {
            "contract_number": contract_number,
            "today": today_str,
            "company_name": company_name,
            "client_name": payload.get("counterpartyName") or "",
            "client_company": payload.get("counterpartyCompany") or payload.get("counterpartyName") or "",
            "partner_name": payload.get("counterpartyName") or "",
            "partner_code": payload.get("partnerCode") or "—",
            "currency": currency,
            "contract_value": f"{val:,.2f}",
            "start_date": start_date,
            "end_date": end_date,
        })

        raw_signers = payload.get("signers") or []
        if not raw_signers and payload.get("counterpartyEmail"):
            raw_signers = [{
                "name": payload.get("counterpartyName") or "Signer",
                "email": payload["counterpartyEmail"],
                "role": "partner" if category in ("referral_partner", "channel_partner") else "client",
            }]

        signers = [
            {
                "signerId": uuid4().hex[:12],
                "name": s["name"].strip(),
                "email": s["email"].strip().lower(),
                "role": s.get("role") or "client",
                "status": "pending",
                "tokenHash": None,
                "tokenExpiresAt": None,
                "viewedAt": None,
                "signedAt": None,
                "declinedAt": None,
                "declineReason": None,
                "signatureType": None,
                "signatureImage": None,
                "typedName": None,
                "ipAddress": None,
                "userAgent": None,
                "consentAccepted": False,
            }
            for s in raw_signers
        ]

        now = datetime.now(timezone.utc)
        actor_label = _actor_label(actor)
        doc = {
            "companyId": cid,
            "contractNumber": contract_number,
            "title": payload["title"].strip(),
            "category": category,
            "status": "draft",
            "templateId": template_oid,
            "dealId": _oid(payload.get("dealId")),
            "quotationId": _oid(payload.get("quotationId")),
            "partnerId": _oid(payload.get("partnerId")),
            "parentContractId": _oid(payload.get("parentContractId")),
            "counterpartyName": (payload.get("counterpartyName") or "").strip(),
            "counterpartyCompany": (payload.get("counterpartyCompany") or "").strip(),
            "counterpartyEmail": (payload.get("counterpartyEmail") or "").strip().lower(),
            "currency": currency,
            "contractValue": val,
            "startDate": start_date,
            "endDate": end_date,
            "autoRenew": bool(payload.get("autoRenew", False)),
            "renewalNoticeDays": int(payload.get("renewalNoticeDays") or 30),
            "renderedHtml": rendered,
            "documentSha256": _compute_doc_sha256(contract_number, rendered, signers),
            "signers": signers,
            "auditTrail": [
                {"at": now, "actor": actor_label, "event": "Contract draft created", "ip": ip}
            ],
            "createdBy": str(actor.get("_id") or actor.get("id") or ""),
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[CONTRACTS_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id
        return _serialize_contract(doc)

    async def create_uploaded_pdf_contract(
        self,
        company_id: Any,
        company_name: str,
        payload: Dict[str, Any],
        pdf_bytes: bytes,
        filename: str,
        actor: Dict[str, Any],
        ip: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        if not pdf_bytes:
            raise AppException(422, "Uploaded PDF file is empty")
        if len(pdf_bytes) > MAX_UPLOADED_PDF_BYTES:
            raise AppException(413, "PDF file exceeds the 10 MB size limit")
        if not pdf_bytes.startswith(b"%PDF-"):
            raise AppException(422, "Only valid PDF files (.pdf) are supported")

        # Validate PDF structure using pypdf
        try:
            import io as _io
            from pypdf import PdfReader
            reader = PdfReader(_io.BytesIO(pdf_bytes))
            if len(reader.pages) == 0:
                raise AppException(422, "Uploaded PDF has no pages")
        except AppException:
            raise
        except Exception:
            raise AppException(422, "Could not read PDF file — ensure it is not corrupted or password-locked")

        category = payload.get("category") or "client_msa"
        if category not in VALID_CATEGORIES:
            category = "client_msa"

        contract_number = await self._next_contract_number(cid)
        today_str = date.today().isoformat()
        start_date = payload.get("startDate") or today_str
        end_date = payload.get("endDate") or (date.today() + timedelta(days=365)).isoformat()
        currency = payload.get("currency") or "USD"
        val = float(payload.get("contractValue") or 0)

        counterparty_email = (payload.get("counterpartyEmail") or "").strip().lower()
        counterparty_name = (payload.get("counterpartyName") or "Signer").strip()
        if not counterparty_email:
            raise AppException(422, "Signer email is required")

        signers = [{
            "signerId": uuid4().hex[:12],
            "name": counterparty_name,
            "email": counterparty_email,
            "role": "partner" if category in ("referral_partner", "channel_partner") else "client",
            "status": "pending",
            "tokenHash": None,
            "tokenHashes": [],
            "tokenExpiresAt": None,
            "viewedAt": None,
            "signedAt": None,
            "declinedAt": None,
            "declineReason": None,
            "signatureType": None,
            "signatureImage": None,
            "typedName": None,
            "ipAddress": None,
            "userAgent": None,
            "consentAccepted": False,
        }]

        safe_filename = (filename or "contract.pdf").strip()
        if not safe_filename.lower().endswith(".pdf"):
            safe_filename += ".pdf"

        pdf_sha = hashlib.sha256(pdf_bytes).hexdigest()
        now = datetime.now(timezone.utc)
        actor_label = _actor_label(actor)

        doc = {
            "companyId": cid,
            "contractNumber": contract_number,
            "title": (payload.get("title") or safe_filename.rsplit(".", 1)[0]).strip(),
            "category": category,
            "status": "draft",
            "sourceType": "uploaded_pdf",
            "uploadedFileName": safe_filename,
            "uploadedFileSize": len(pdf_bytes),
            "uploadedFileSha256": pdf_sha,
            "templateId": None,
            "dealId": _oid(payload.get("dealId")),
            "quotationId": _oid(payload.get("quotationId")),
            "partnerId": _oid(payload.get("partnerId")),
            "parentContractId": None,
            "counterpartyName": counterparty_name,
            "counterpartyCompany": (payload.get("counterpartyCompany") or counterparty_name).strip(),
            "counterpartyEmail": counterparty_email,
            "currency": currency,
            "contractValue": val,
            "startDate": start_date,
            "endDate": end_date,
            "autoRenew": bool(payload.get("autoRenew", False)),
            "renewalNoticeDays": int(payload.get("renewalNoticeDays") or 30),
            "renderedHtml": "",
            "documentSha256": _compute_doc_sha256(contract_number, pdf_sha, signers),
            "signers": signers,
            "auditTrail": [
                {"at": now, "actor": actor_label, "event": f"Uploaded PDF contract ({safe_filename})", "ip": ip}
            ],
            "createdBy": str(actor.get("_id") or actor.get("id") or ""),
            "deletedAt": None,
            "createdAt": now,
            "updatedAt": now,
        }
        res = await self.db[CONTRACTS_COLLECTION].insert_one(doc)
        doc["_id"] = res.inserted_id

        await self.db[CONTRACT_FILES_COLLECTION].insert_one({
            "companyId": cid,
            "contractId": res.inserted_id,
            "filename": safe_filename,
            "contentType": "application/pdf",
            "sizeBytes": len(pdf_bytes),
            "sha256": pdf_sha,
            "data": pdf_bytes,
            "createdAt": now,
        })
        return _serialize_contract(doc)

    async def create_from_quotation(
        self,
        company_id: Any,
        company_name: str,
        quotation_id: str,
        actor: Dict[str, Any],
        ip: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid, qid = _oid(company_id), _oid(quotation_id)
        if not cid or not qid:
            raise AppException(400, "Invalid quotation ID")
        q = await self.db["quotations"].find_one({"_id": qid, "companyId": cid, "deletedAt": None})
        if not q:
            raise AppException(404, "Quotation not found")

        await self.ensure_starter_templates(cid)
        tpl = await self.db[TEMPLATES_COLLECTION].find_one({"companyId": cid, "category": "client_msa", "deletedAt": None})
        customer_name = q.get("customerName") or "Client"
        customer_email = q.get("customerEmail") or ""
        try:
            from app.services.commercial_relationship_service import decrypt_safe
            if customer_email:
                customer_email = decrypt_safe(customer_email)
        except Exception:
            pass

        deal_ref = q.get("deal")
        deal_id = str(getattr(deal_ref, "id", deal_ref)) if deal_ref else None
        payload = {
            "title": f"Service Agreement — {q.get('title') or customer_name}",
            "category": "client_msa",
            "templateId": str(tpl["_id"]) if tpl else None,
            "dealId": deal_id,
            "quotationId": str(qid),
            "counterpartyName": customer_name,
            "counterpartyCompany": q.get("companyName") or customer_name,
            "counterpartyEmail": customer_email,
            "currency": str(q.get("currency") or "USD"),
            "contractValue": float(q.get("total") or q.get("subTotal") or 0),
            "autoRenew": True,
        }
        return await self.create_contract(cid, company_name, payload, actor, ip=ip)

    async def create_for_partner(
        self,
        company_id: Any,
        company_name: str,
        partner_id: str,
        actor: Dict[str, Any],
        ip: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid, pid = _oid(company_id), _oid(partner_id)
        if not cid or not pid:
            raise AppException(400, "Invalid partner ID")
        partner = await self.db["referral_partners"].find_one({"_id": pid, "companyId": cid, "deletedAt": None})
        if not partner:
            raise AppException(404, "Partner not found")

        ptype = str(partner.get("partnerType") or "referral_partner")
        category = "channel_partner" if "channel" in ptype.lower() else "referral_partner"
        await self.ensure_starter_templates(cid)
        tpl = await self.db[TEMPLATES_COLLECTION].find_one({"companyId": cid, "category": category, "deletedAt": None})

        email = partner.get("email") or ""
        try:
            from app.services.commercial_relationship_service import decrypt_safe
            if email:
                email = decrypt_safe(email)
        except Exception:
            pass

        full_name = partner.get("fullName") or "Partner"
        org_name = partner.get("organizationName") or full_name
        payload = {
            "title": f"{'Channel' if category == 'channel_partner' else 'Referral'} Partner Agreement — {full_name}",
            "category": category,
            "templateId": str(tpl["_id"]) if tpl else None,
            "partnerId": str(pid),
            "partnerCode": partner.get("partnerCode") or "",
            "counterpartyName": full_name,
            "counterpartyCompany": org_name,
            "counterpartyEmail": email,
            "currency": "USD",
            "contractValue": 0,
            "autoRenew": True,
        }
        return await self.create_contract(cid, company_name, payload, actor, ip=ip)

    async def send_contract(
        self,
        company_id: Any,
        company_name: str,
        contract_id: str,
        actor: Dict[str, Any],
        client_base_url: str,
        ip: Optional[str] = None,
    ) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        doc = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not doc:
            raise AppException(404, "Contract not found")
        if doc.get("status") in ("signed", "active", "voided"):
            raise AppException(400, f"Cannot send a contract in '{doc['status']}' state")

        signers = doc.get("signers") or []
        if not signers:
            raise AppException(422, "Add at least one signer before sending")

        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(days=14)
        base_url = client_base_url.rstrip("/")
        signing_links: List[Dict[str, Any]] = []
        pending_emails: List[Tuple[int, str, str, str]] = []

        set_fields: Dict[str, Any] = {
            "status": "sent",
            "updatedAt": now,
        }
        push_fields: Dict[str, Any] = {}

        for idx, s in enumerate(signers):
            if s.get("status") == "signed":
                continue
            raw_token = secrets.token_urlsafe(32)
            th = _hash_token(raw_token)
            s["tokenHash"] = th
            s["tokenExpiresAt"] = expires_at
            set_fields[f"signers.{idx}.tokenHash"] = th
            set_fields[f"signers.{idx}.tokenExpiresAt"] = expires_at
            push_fields[f"signers.{idx}.tokenHashes"] = th
            if s.get("status") == "declined":
                s["status"] = "pending"
                s["declineReason"] = None
                set_fields[f"signers.{idx}.status"] = "pending"
                set_fields[f"signers.{idx}.declineReason"] = None
            sign_url = f"{base_url}/sign/{raw_token}"
            pending_emails.append((len(signing_links), s["email"], s["name"], sign_url))
            signing_links.append({
                "signerId": s["signerId"],
                "name": s["name"],
                "email": s["email"],
                "signUrl": sign_url,
                "emailed": False,
                "expiresAt": expires_at.isoformat(),
            })

        actor_label = _actor_label(actor)
        doc_sha = _compute_doc_sha256(doc["contractNumber"], doc.get("renderedHtml") or "", signers)
        set_fields["documentSha256"] = doc_sha
        push_fields["auditTrail"] = {
            "at": now,
            "actor": actor_label,
            "event": f"Sent for e-signature to {len(signing_links)} signer(s)",
            "ip": ip,
        }
        # Persist tokens atomically BEFORE sending emails so concurrent clicks
        # never overwrite each other's tokenHashes.
        await self.db[CONTRACTS_COLLECTION].update_one(
            {"_id": ctid},
            {
                "$set": set_fields,
                "$push": push_fields,
            },
        )

        for link_idx, email_addr, signer_name, sign_url in pending_emails:
            emailed = await _send_signing_email(
                email_addr, signer_name, doc.get("title") or "Agreement", company_name, sign_url
            )
            signing_links[link_idx]["emailed"] = emailed

        updated = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid})
        return {"contract": _serialize_contract(updated), "signingLinks": signing_links}

    async def void_contract(self, company_id: Any, contract_id: str, actor: Dict[str, Any], ip: Optional[str] = None) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        now = datetime.now(timezone.utc)
        res = await self.db[CONTRACTS_COLLECTION].update_one(
            {"_id": ctid, "companyId": cid, "deletedAt": None},
            {
                "$set": {"status": "voided", "updatedAt": now},
                "$push": {"auditTrail": {"at": now, "actor": _actor_label(actor), "event": "Contract voided", "ip": ip}},
            },
        )
        if not res.matched_count:
            raise AppException(404, "Contract not found")
        doc = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid})
        return _serialize_contract(doc)

    async def renew_contract(
        self, company_id: Any, company_name: str, contract_id: str, actor: Dict[str, Any], ip: Optional[str] = None
    ) -> Dict[str, Any]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        prev = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not prev:
            raise AppException(404, "Contract not found")

        prev_end = prev.get("endDate")
        try:
            new_start_dt = date.fromisoformat(prev_end) + timedelta(days=1) if prev_end else date.today()
        except ValueError:
            new_start_dt = date.today()
        new_end_dt = new_start_dt + timedelta(days=365)

        payload = {
            "title": f"{prev.get('title')} (Renewal)",
            "category": prev.get("category") or "renewal",
            "templateId": str(prev["templateId"]) if prev.get("templateId") else None,
            "dealId": str(prev["dealId"]) if prev.get("dealId") else None,
            "partnerId": str(prev["partnerId"]) if prev.get("partnerId") else None,
            "parentContractId": str(ctid),
            "counterpartyName": prev.get("counterpartyName"),
            "counterpartyCompany": prev.get("counterpartyCompany"),
            "counterpartyEmail": prev.get("counterpartyEmail"),
            "currency": prev.get("currency") or "USD",
            "contractValue": float(prev.get("contractValue") or 0),
            "startDate": new_start_dt.isoformat(),
            "endDate": new_end_dt.isoformat(),
            "autoRenew": bool(prev.get("autoRenew", True)),
            "renewalNoticeDays": int(prev.get("renewalNoticeDays") or 30),
            "bodyHtml": prev.get("renderedHtml") or "",
            "signers": [{"name": s["name"], "email": s["email"], "role": s.get("role", "client")} for s in (prev.get("signers") or [])],
        }
        return await self.create_contract(cid, company_name, payload, actor, ip=ip)

    # ─── Public Zero-Login Signing Flow ───────────────────────────────────────

    async def _find_by_signing_token(self, raw_token: str) -> Tuple[Dict[str, Any], int]:
        clean_token = (raw_token or "").strip()
        if len(clean_token) < 16:
            raise AppException(404, "Invalid signing link")
        th = _hash_token(clean_token)
        doc = await self.db[CONTRACTS_COLLECTION].find_one({
            "$or": [
                {"signers.tokenHash": th},
                {"signers.tokenHashes": th},
            ],
            "deletedAt": None,
        })
        if not doc:
            raise AppException(404, "Signing link not found or expired")
        if doc.get("status") == "voided":
            raise AppException(410, "This contract has been voided by the sender")

        now = datetime.now(timezone.utc)
        for idx, s in enumerate(doc.get("signers") or []):
            if s.get("tokenHash") == th or th in (s.get("tokenHashes") or []):
                exp = s.get("tokenExpiresAt")
                if isinstance(exp, datetime):
                    exp_utc = exp if exp.tzinfo else exp.replace(tzinfo=timezone.utc)
                    if exp_utc < now and s.get("status") != "signed":
                        raise AppException(410, "This signing link has expired. Ask the sender for a fresh link.")
                return doc, idx
        raise AppException(404, "Signer not found")

    async def get_public_signing_session(self, raw_token: str, ip: Optional[str] = None, ua: Optional[str] = None) -> Dict[str, Any]:
        doc, idx = await self._find_by_signing_token(raw_token)
        signer = doc["signers"][idx]
        now = datetime.now(timezone.utc)
        if signer.get("status") == "pending":
            signer["status"] = "viewed"
            signer["viewedAt"] = now
            await self.db[CONTRACTS_COLLECTION].update_one(
                {"_id": doc["_id"]},
                {
                    "$set": {f"signers.{idx}": signer, "updatedAt": now},
                    "$push": {"auditTrail": {"at": now, "actor": signer["email"], "event": "Document viewed by signer", "ip": ip}},
                },
            )

        company = await self.db["companies"].find_one({"_id": doc["companyId"]}, {"companyName": 1})
        company_name = (company or {}).get("companyName") or "Company"

        return {
            "companyName": company_name,
            "contract": {
                "contractNumber": doc["contractNumber"],
                "title": doc["title"],
                "category": doc["category"],
                "status": doc["status"],
                "counterpartyName": doc.get("counterpartyName"),
                "counterpartyCompany": doc.get("counterpartyCompany"),
                "currency": doc.get("currency"),
                "contractValue": float(doc.get("contractValue") or 0),
                "startDate": doc.get("startDate"),
                "endDate": doc.get("endDate"),
                "renderedHtml": doc.get("renderedHtml") or "",
                "sourceType": doc.get("sourceType") or "template",
                "hasUploadedPdf": (doc.get("sourceType") == "uploaded_pdf"),
                "uploadedFileName": doc.get("uploadedFileName"),
                "documentSha256": doc.get("documentSha256"),
            },
            "signer": _serialize_signer(signer),
        }

    async def submit_public_signature(
        self,
        raw_token: str,
        signature_type: str,
        signature_image: Optional[str],
        typed_name: Optional[str],
        consent_accepted: bool,
        ip: Optional[str] = None,
        ua: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not consent_accepted:
            raise AppException(422, "You must accept electronic signature consent before signing")
        if signature_type not in ("drawn", "typed"):
            raise AppException(422, "signatureType must be 'drawn' or 'typed'")
        if signature_type == "drawn" and not (signature_image and signature_image.startswith("data:image/")):
            raise AppException(422, "Please draw your signature before submitting")
        if signature_type == "typed" and not (typed_name and typed_name.strip()):
            raise AppException(422, "Please type your full legal name before submitting")

        doc, idx = await self._find_by_signing_token(raw_token)
        signers = doc["signers"]
        signer = signers[idx]
        if signer.get("status") == "signed":
            raise AppException(409, "You have already signed this document")

        now = datetime.now(timezone.utc)
        signer["status"] = "signed"
        signer["signedAt"] = now
        signer["signatureType"] = signature_type
        signer["signatureImage"] = signature_image if signature_type == "drawn" else None
        signer["typedName"] = (typed_name or signer["name"]).strip()
        signer["ipAddress"] = ip
        signer["userAgent"] = (ua or "")[:300]
        signer["consentAccepted"] = True
        signers[idx] = signer

        all_signed = all(s.get("status") == "signed" for s in signers)
        new_status = "signed" if all_signed else "partially_signed"
        content_seed = doc.get("uploadedFileSha256") or doc.get("renderedHtml") or ""
        new_sha = _compute_doc_sha256(doc["contractNumber"], content_seed, signers)

        audit_events = [
            {"at": now, "actor": signer["email"], "event": f"Signed electronically ({signature_type})", "ip": ip}
        ]
        if all_signed:
            audit_events.append(
                {"at": now, "actor": "system", "event": "All parties signed — Contract finalized", "ip": ip}
            )

        await self.db[CONTRACTS_COLLECTION].update_one(
            {"_id": doc["_id"]},
            {
                "$set": {
                    "signers": signers,
                    "status": new_status,
                    "documentSha256": new_sha,
                    "updatedAt": now,
                },
                "$push": {"auditTrail": {"$each": audit_events}},
            },
        )
        return {
            "signed": True,
            "contractStatus": new_status,
            "signedAt": now.isoformat(),
            "documentSha256": new_sha,
        }

    async def decline_public_signature(
        self, raw_token: str, reason: str, ip: Optional[str] = None
    ) -> Dict[str, Any]:
        doc, idx = await self._find_by_signing_token(raw_token)
        signers = doc["signers"]
        signer = signers[idx]
        if signer.get("status") == "signed":
            raise AppException(409, "Cannot decline a document you have already signed")
        now = datetime.now(timezone.utc)
        signer["status"] = "declined"
        signer["declinedAt"] = now
        signer["declineReason"] = (reason or "").strip()[:500]
        signer["ipAddress"] = ip
        signers[idx] = signer

        await self.db[CONTRACTS_COLLECTION].update_one(
            {"_id": doc["_id"]},
            {
                "$set": {"signers": signers, "status": "declined", "updatedAt": now},
                "$push": {"auditTrail": {"at": now, "actor": signer["email"], "event": f"Declined: {signer['declineReason'] or 'No reason given'}", "ip": ip}},
            },
        )
        return {"declined": True, "contractStatus": "declined"}

    async def _load_source_pdf(self, contract_oid: ObjectId) -> Optional[bytes]:
        file_doc = await self.db[CONTRACT_FILES_COLLECTION].find_one({"contractId": contract_oid})
        if not file_doc:
            return None
        data = file_doc.get("data")
        return bytes(data) if data else None

    async def get_source_pdf_bytes(self, company_id: Any, contract_id: str) -> Tuple[bytes, str]:
        cid, ctid = _oid(company_id), _oid(contract_id)
        if not cid or not ctid:
            raise AppException(400, "Invalid contract ID")
        doc = await self.db[CONTRACTS_COLLECTION].find_one({"_id": ctid, "companyId": cid, "deletedAt": None})
        if not doc or doc.get("sourceType") != "uploaded_pdf":
            raise AppException(404, "Uploaded PDF not found for this contract")
        raw = await self._load_source_pdf(ctid)
        if not raw:
            raise AppException(404, "Uploaded PDF file not found")
        return raw, doc.get("uploadedFileName") or f"{doc['contractNumber']}.pdf"

    async def get_public_source_pdf_bytes(self, raw_token: str) -> Tuple[bytes, str]:
        doc, _ = await self._find_by_signing_token(raw_token)
        if doc.get("sourceType") != "uploaded_pdf":
            raise AppException(404, "Uploaded PDF not found for this contract")
        raw = await self._load_source_pdf(doc["_id"])
        if not raw:
            raise AppException(404, "Uploaded PDF file not found")
        return raw, doc.get("uploadedFileName") or f"{doc['contractNumber']}.pdf"

    async def get_pdf_bytes(self, company_id: Any, company_name: str, contract_id: str) -> Tuple[bytes, str]:
        doc = await self.get_contract(company_id, contract_id)
        source_pdf = await self._load_source_pdf(_oid(contract_id)) if doc.get("hasUploadedPdf") else None
        pdf_bytes = build_contract_pdf(doc, company_name=company_name, source_pdf_bytes=source_pdf)
        filename = f"{doc['contractNumber']}.pdf"
        return pdf_bytes, filename

    async def get_public_pdf_bytes(self, raw_token: str) -> Tuple[bytes, str]:
        doc, _ = await self._find_by_signing_token(raw_token)
        company = await self.db["companies"].find_one({"_id": doc["companyId"]}, {"companyName": 1})
        company_name = (company or {}).get("companyName") or "Company"
        serialized = _serialize_contract(doc, include_signature_images=True)
        source_pdf = await self._load_source_pdf(doc["_id"]) if serialized.get("hasUploadedPdf") else None
        pdf_bytes = build_contract_pdf(serialized, company_name=company_name, source_pdf_bytes=source_pdf)
        return pdf_bytes, f"{serialized['contractNumber']}.pdf"


async def check_contract_renewals() -> None:
    """Scheduled job: mark active/signed contracts approaching endDate as expiring_soon, or expired."""
    try:
        db = _get_db()
        today = date.today()
        now = datetime.now(timezone.utc)
        cursor = db[CONTRACTS_COLLECTION].find({
            "deletedAt": None,
            "status": {"$in": ["signed", "active", "expiring_soon"]},
            "endDate": {"$type": "string", "$ne": ""},
        })
        async for doc in cursor:
            try:
                end_dt = date.fromisoformat(str(doc["endDate"])[:10])
            except ValueError:
                continue
            notice_days = int(doc.get("renewalNoticeDays") or 30)
            if end_dt < today and doc["status"] != "expired":
                await db[CONTRACTS_COLLECTION].update_one(
                    {"_id": doc["_id"]},
                    {
                        "$set": {"status": "expired", "updatedAt": now},
                        "$push": {"auditTrail": {"at": now, "actor": "system", "event": "Contract term expired", "ip": None}},
                    },
                )
            elif today <= end_dt <= today + timedelta(days=notice_days) and doc["status"] != "expiring_soon":
                await db[CONTRACTS_COLLECTION].update_one(
                    {"_id": doc["_id"]},
                    {
                        "$set": {"status": "expiring_soon", "updatedAt": now},
                        "$push": {"auditTrail": {"at": now, "actor": "system", "event": f"Renewal notice window entered ({notice_days}d)", "ip": None}},
                    },
                )
    except Exception as exc:
        logger.warning("Contract renewal job error: %s", exc)
