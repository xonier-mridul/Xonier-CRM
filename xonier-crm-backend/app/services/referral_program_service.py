"""Domain service for Referral Program settings, Commission Plans, and Partner Lifecycle."""
from datetime import datetime, timezone
import re
import secrets
from typing import Any, Dict, List, Optional
from beanie import PydanticObjectId
from pymongo.errors import DuplicateKeyError

from app.core.crypto import encryptor
from app.core.dependencies import Dependencies
from app.core.enums import (
    COMMISSION_APPROVAL_TRIGGER,
    COMMISSION_EVENT_TYPE,
    COMMISSION_RATE_TYPE,
    COMPANY_STATUS,
    FEATURE,
    PARTNER_ONBOARDING_MODE,
    PARTNER_STATUS,
    PARTNER_TYPE,
)
from app.core.security import hash_value
from app.core.tenant import current_company, system_query
from app.db.models.commission_plan_model import CommissionPlanModel, CommissionRuleItem
from app.db.models.company_model import CompanyModel, FeatureOverride
from app.db.models.referral_partner_model import PartnerKycVault, ReferralPartnerModel
from app.db.models.referral_settings_model import (
    PartnerTierConfig,
    ReferralKycConfig,
    ReferralNotificationChannels,
    ReferralSettingsModel,
)
from app.repositories.commission_plan_repository import CommissionPlanRepository
from app.repositories.company_repository import CompanyRepository
from app.repositories.referral_partner_repository import ReferralPartnerRepository
from app.repositories.referral_settings_repository import ReferralSettingsRepository
from app.utils.custom_exception import AppException
from app.utils.phone_normalizer import hash_normalized_phone


REGION_KYC_PRESETS: Dict[str, dict] = {
    "IN": {
        "taxIdLabel": "PAN",
        "secondaryTaxIdLabel": "GSTIN (Optional)",
        "defaultWithholdingTaxPct": 2.0,
    },
    "US": {
        "taxIdLabel": "EIN / W-9 Tax ID",
        "secondaryTaxIdLabel": "State Tax ID (Optional)",
        "defaultWithholdingTaxPct": 0.0,
    },
    "BR": {
        "taxIdLabel": "CPF / CNPJ",
        "secondaryTaxIdLabel": "State Registration (Optional)",
        "defaultWithholdingTaxPct": 0.0,
    },
    "GB": {
        "taxIdLabel": "UTR / Company Number",
        "secondaryTaxIdLabel": "VAT Number (Optional)",
        "defaultWithholdingTaxPct": 0.0,
    },
}


def _decrypt_safe(value: Optional[str]) -> Optional[str]:
    if not value:
        return value
    if isinstance(value, str) and value.startswith("gAAAAA"):
        try:
            return encryptor.decrypt_data(value)
        except Exception:
            return None
    return value


def _mask_tail(raw: Optional[str], tail: int = 4) -> Optional[str]:
    if not raw:
        return None
    cleaned = str(raw).strip()
    if len(cleaned) <= tail:
        return cleaned
    return cleaned[-tail:]


def build_kyc_vault(
    kyc_payload: Optional[dict],
    default_country: Optional[str] = None,
    existing: Optional[PartnerKycVault] = None,
) -> PartnerKycVault:
    base = existing.model_copy(deep=True) if existing else PartnerKycVault(country=default_country)
    if not kyc_payload:
        return base

    if kyc_payload.get("country") is not None:
        base.country = kyc_payload.get("country") or default_country
    if kyc_payload.get("taxIdType") is not None:
        base.taxIdType = kyc_payload.get("taxIdType")
    if kyc_payload.get("secondaryTaxIdType") is not None:
        base.secondaryTaxIdType = kyc_payload.get("secondaryTaxIdType")
    if kyc_payload.get("payoutMethod") is not None:
        base.payoutMethod = kyc_payload.get("payoutMethod") or base.payoutMethod
    if kyc_payload.get("accountHolderName") is not None:
        base.accountHolderName = (kyc_payload.get("accountHolderName") or "").strip() or None
    if kyc_payload.get("bankName") is not None:
        base.bankName = (kyc_payload.get("bankName") or "").strip() or None
    if kyc_payload.get("routingCodeLabel") is not None:
        base.routingCodeLabel = kyc_payload.get("routingCodeLabel")

    tax_id = (kyc_payload.get("taxId") or "").strip().upper()
    if tax_id:
        base.taxIdEncrypted = encryptor.encrypt_data(tax_id)
        base.taxIdLast4 = _mask_tail(tax_id, 4)

    sec_tax = (kyc_payload.get("secondaryTaxId") or "").strip().upper()
    if sec_tax:
        base.secondaryTaxIdEncrypted = encryptor.encrypt_data(sec_tax)
        base.secondaryTaxIdProvided = True

    bank_acct = re.sub(r"\s+", "", kyc_payload.get("bankAccount") or "")
    if bank_acct:
        base.bankAccountEncrypted = encryptor.encrypt_data(bank_acct)
        base.bankAccountLast4 = _mask_tail(bank_acct, 4)

    routing = (kyc_payload.get("routingCode") or "").strip().upper()
    if routing:
        base.routingEncrypted = encryptor.encrypt_data(routing)
        base.routingLast4 = _mask_tail(routing, 4)

    return base


def serialize_partner_safe(partner: ReferralPartnerModel, plan_name: Optional[str] = None) -> dict:
    """Explicit partner DTO — strips hashes & encrypted blobs, exposes only masked KYC tails."""
    kyc = partner.kyc or PartnerKycVault()
    return {
        "id": str(partner.id),
        "companyId": str(partner.companyId) if partner.companyId else None,
        "fullName": partner.fullName,
        "organizationName": partner.organizationName,
        "partnerType": partner.partnerType.value if hasattr(partner.partnerType, "value") else partner.partnerType,
        "status": partner.status.value if hasattr(partner.status, "value") else partner.status,
        "partnerCode": partner.partnerCode,
        "commissionPlanId": str(partner.commissionPlanId) if partner.commissionPlanId else None,
        "commissionPlanName": plan_name,
        "email": _decrypt_safe(partner.email),
        "phone": _decrypt_safe(partner.phone),
        "city": partner.city,
        "country": partner.country,
        "website": partner.website,
        "isPhoneVerified": partner.isPhoneVerified,
        "isEmailVerified": partner.isEmailVerified,
        "lastLoginAt": partner.lastLoginAt.isoformat() if partner.lastLoginAt else None,
        "kycSummary": {
            "country": kyc.country,
            "taxIdType": kyc.taxIdType,
            "taxIdMasked": f"••••{kyc.taxIdLast4}" if kyc.taxIdLast4 else None,
            "secondaryTaxIdType": kyc.secondaryTaxIdType,
            "secondaryTaxIdProvided": kyc.secondaryTaxIdProvided,
            "payoutMethod": kyc.payoutMethod.value if hasattr(kyc.payoutMethod, "value") else kyc.payoutMethod,
            "accountHolderName": kyc.accountHolderName,
            "bankName": kyc.bankName,
            "bankAccountMasked": f"••••{kyc.bankAccountLast4}" if kyc.bankAccountLast4 else None,
            "routingCodeLabel": kyc.routingCodeLabel,
            "routingMasked": f"••••{kyc.routingLast4}" if kyc.routingLast4 else None,
            "verifiedAt": kyc.verifiedAt.isoformat() if kyc.verifiedAt else None,
        },
        "notificationPrefs": partner.notificationPrefs.model_dump() if partner.notificationPrefs else {},
        "agreementAcceptedAt": partner.agreementAcceptedAt.isoformat() if partner.agreementAcceptedAt else None,
        "agreementVersion": partner.agreementVersion,
        "linkVisitsCount": partner.linkVisitsCount,
        "approvedAt": partner.approvedAt.isoformat() if partner.approvedAt else None,
        "rejectedReason": partner.rejectedReason,
        "createdAt": partner.createdAt.isoformat() if partner.createdAt else None,
        "updatedAt": partner.updatedAt.isoformat() if partner.updatedAt else None,
    }


def serialize_plan(plan: CommissionPlanModel, active_partner_count: int = 0) -> dict:
    return {
        "id": str(plan.id),
        "name": plan.name,
        "description": plan.description,
        "defaultForType": plan.defaultForType.value if plan.defaultForType else None,
        "rules": [r.model_dump(mode="json") for r in (plan.rules or [])],
        "approvalTrigger": plan.approvalTrigger.value if hasattr(plan.approvalTrigger, "value") else plan.approvalTrigger,
        "clawbackDays": plan.clawbackDays,
        "withholdingTaxPct": plan.withholdingTaxPct,
        "firstYearCapAmount": plan.firstYearCapAmount,
        "currency": plan.currency,
        "isActive": plan.isActive,
        "version": plan.version,
        "activePartnerCount": active_partner_count,
        "createdAt": plan.createdAt.isoformat() if plan.createdAt else None,
        "updatedAt": plan.updatedAt.isoformat() if plan.updatedAt else None,
    }


def _validate_strong_password(password: str):
    if len(password) < 8:
        raise AppException(422, "Password must be at least 8 characters long")
    if not (any(c.islower() for c in password) and any(c.isupper() for c in password) and any(c.isdigit() for c in password)):
        raise AppException(422, "Password must contain uppercase, lowercase, and at least one digit")


class ReferralProgramService:
    def __init__(self):
        self.settings_repo = ReferralSettingsRepository()
        self.plan_repo = CommissionPlanRepository()
        self.partner_repo = ReferralPartnerRepository()
        self.company_repo = CompanyRepository()
        self.dependencies = Dependencies()

    def _require_company_oid(self) -> PydanticObjectId:
        cid = current_company.get()
        if not cid or not PydanticObjectId.is_valid(str(cid)):
            raise AppException(403, "Company context missing")
        return PydanticObjectId(str(cid))

    async def _load_company(self, company_id: PydanticObjectId) -> CompanyModel:
        with system_query():
            company = await self.company_repo.find_by_id(company_id)
        if not company:
            raise AppException(404, "Company not found")
        return company

    # ─── Settings (Auto-Bootstrapped Per Tenant) ─────────────────────────────

    async def get_or_create_settings(self, company: Optional[CompanyModel] = None) -> ReferralSettingsModel:
        cid = self._require_company_oid()
        existing = await ReferralSettingsModel.find_one({"companyId": cid})
        if existing:
            return existing

        company = company or await self._load_company(cid)
        country_code = company.country.value if company.country else None
        preset = REGION_KYC_PRESETS.get(country_code or "", {})
        kyc_cfg = ReferralKycConfig(
            taxIdLabel=preset.get("taxIdLabel", "Tax ID / Business Registration"),
            secondaryTaxIdLabel=preset.get("secondaryTaxIdLabel", "VAT / Tax Registration (Optional)"),
            defaultWithholdingTaxPct=preset.get("defaultWithholdingTaxPct", 0.0),
        )
        doc = ReferralSettingsModel(companyId=cid, kycConfig=kyc_cfg)
        try:
            await doc.insert()
            return doc
        except DuplicateKeyError:
            found = await ReferralSettingsModel.find_one({"companyId": cid})
            if found:
                return found
            raise

    async def get_settings_payload(self, company: Optional[CompanyModel] = None) -> dict:
        cid = self._require_company_oid()
        company = company or await self._load_company(cid)
        settings = await self.get_or_create_settings(company)
        return {
            "id": str(settings.id),
            "companyId": str(cid),
            "companySlug": company.slug,
            "companyName": company.companyName,
            "currency": company.currency or "USD",
            "country": company.country.value if company.country else None,
            "onboardingMode": settings.onboardingMode.value,
            "lockPeriodMonths": settings.lockPeriodMonths,
            "inactivityWarnDays": settings.inactivityWarnDays,
            "postReleaseCommissionPolicy": settings.postReleaseCommissionPolicy.value,
            "softMatchOrganizationName": settings.softMatchOrganizationName,
            "autoAssignStrategy": settings.autoAssignStrategy.value,
            "roundRobinUserIds": [str(uid) for uid in (settings.roundRobinUserIds or [])],
            "tiers": [t.model_dump(mode="json") for t in (settings.tiers or [])],
            "notificationChannels": settings.notificationChannels.model_dump(mode="json"),
            "kycConfig": settings.kycConfig.model_dump(mode="json"),
            "portalHeadline": settings.portalHeadline,
            "portalSubheadline": settings.portalSubheadline,
            "agreementTitle": settings.agreementTitle,
            "agreementBody": settings.agreementBody,
            "agreementVersion": settings.agreementVersion,
            "updatedAt": settings.updatedAt.isoformat() if settings.updatedAt else None,
        }

    async def update_settings(self, payload: dict, actor_id: Optional[str]) -> dict:
        settings = await self.get_or_create_settings()
        simple_fields = [
            "onboardingMode",
            "lockPeriodMonths",
            "inactivityWarnDays",
            "postReleaseCommissionPolicy",
            "softMatchOrganizationName",
            "autoAssignStrategy",
            "portalHeadline",
            "portalSubheadline",
            "agreementTitle",
            "agreementBody",
            "agreementVersion",
        ]
        for field in simple_fields:
            if field in payload and payload[field] is not None:
                setattr(settings, field, payload[field])

        if "roundRobinUserIds" in payload and payload["roundRobinUserIds"] is not None:
            valid_ids = [PydanticObjectId(uid) for uid in payload["roundRobinUserIds"] if PydanticObjectId.is_valid(uid)]
            settings.roundRobinUserIds = valid_ids

        if "tiers" in payload and payload["tiers"] is not None:
            tiers = [PartnerTierConfig(**t) for t in payload["tiers"]]
            tiers.sort(key=lambda t: (t.minWonDeals, t.minWonRevenue))
            settings.tiers = tiers

        if "notificationChannels" in payload and payload["notificationChannels"] is not None:
            settings.notificationChannels = ReferralNotificationChannels(**payload["notificationChannels"])

        if "kycConfig" in payload and payload["kycConfig"] is not None:
            settings.kycConfig = ReferralKycConfig(**payload["kycConfig"])

        if actor_id and PydanticObjectId.is_valid(actor_id):
            settings.updatedBy = PydanticObjectId(actor_id)
        settings.updatedAt = datetime.now(timezone.utc)
        await settings.save()
        return await self.get_settings_payload()

    # ─── Commission Plans (Auto-Seeded Starter Plans Per Tenant) ─────────────

    async def ensure_default_plans(self, company: Optional[CompanyModel] = None) -> List[CommissionPlanModel]:
        cid = self._require_company_oid()
        plans = await CommissionPlanModel.find({"companyId": cid, "deletedAt": None}).to_list()
        if plans:
            return plans

        company = company or await self._load_company(cid)
        settings = await self.get_or_create_settings(company)
        tax_pct = settings.kycConfig.defaultWithholdingTaxPct
        currency = company.currency or "USD"

        defaults = [
            CommissionPlanModel(
                companyId=cid,
                name="Referral Partner Standard",
                description="Default commission structure for individual referral partners.",
                defaultForType=PARTNER_TYPE.REFERRAL,
                rules=[
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.NEW_BUSINESS, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=20.0),
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.RENEWAL, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=10.0),
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.UPSELL, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=15.0),
                ],
                approvalTrigger=COMMISSION_APPROVAL_TRIGGER.FIRST_PAYMENT,
                clawbackDays=90,
                withholdingTaxPct=tax_pct,
                currency=currency,
            ),
            CommissionPlanModel(
                companyId=cid,
                name="Channel & Reseller Partner",
                description="Higher tier commission plan for consulting agencies and channel resellers.",
                defaultForType=PARTNER_TYPE.CHANNEL,
                rules=[
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.NEW_BUSINESS, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=30.0),
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.RENEWAL, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=15.0),
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.EXPANSION_LICENCES, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=15.0),
                    CommissionRuleItem(eventType=COMMISSION_EVENT_TYPE.SERVICES_IMPLEMENTATION, rateType=COMMISSION_RATE_TYPE.PERCENTAGE, value=10.0),
                ],
                approvalTrigger=COMMISSION_APPROVAL_TRIGGER.FIRST_PAYMENT,
                clawbackDays=90,
                withholdingTaxPct=tax_pct,
                currency=currency,
            ),
        ]
        for plan in defaults:
            await plan.insert()
        return defaults

    async def list_commission_plans(self) -> List[dict]:
        cid = self._require_company_oid()
        plans = await self.ensure_default_plans()
        counts_raw = await ReferralPartnerModel.get_pymongo_collection().aggregate([
            {"$match": {"companyId": cid, "deletedAt": None, "status": PARTNER_STATUS.ACTIVE.value}},
            {"$group": {"_id": "$commissionPlanId", "count": {"$sum": 1}}},
        ]).to_list(length=None)
        counts = {str(row["_id"]): row["count"] for row in counts_raw if row.get("_id")}
        return [serialize_plan(p, counts.get(str(p.id), 0)) for p in plans]

    async def create_commission_plan(self, payload: dict, actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        company = await self._load_company(cid)
        plan = CommissionPlanModel(
            companyId=cid,
            name=payload["name"].strip(),
            description=payload.get("description"),
            defaultForType=payload.get("defaultForType"),
            rules=[CommissionRuleItem(**r) for r in (payload.get("rules") or [])],
            approvalTrigger=payload.get("approvalTrigger") or COMMISSION_APPROVAL_TRIGGER.FIRST_PAYMENT,
            clawbackDays=payload.get("clawbackDays", 90),
            withholdingTaxPct=payload.get("withholdingTaxPct", 0.0),
            firstYearCapAmount=payload.get("firstYearCapAmount"),
            currency=payload.get("currency") or company.currency or "USD",
            isActive=payload.get("isActive", True),
            createdBy=PydanticObjectId(actor_id) if actor_id and PydanticObjectId.is_valid(actor_id) else None,
        )
        await plan.insert()
        return serialize_plan(plan, 0)

    async def update_commission_plan(self, plan_id: str, payload: dict, actor_id: Optional[str]) -> dict:
        if not PydanticObjectId.is_valid(plan_id):
            raise AppException(400, "Invalid commission plan ID")
        plan = await CommissionPlanModel.find_one({"_id": PydanticObjectId(plan_id), "deletedAt": None})
        if not plan:
            raise AppException(404, "Commission plan not found")

        for field in (
            "name",
            "description",
            "defaultForType",
            "approvalTrigger",
            "clawbackDays",
            "withholdingTaxPct",
            "firstYearCapAmount",
            "currency",
            "isActive",
        ):
            if field in payload:
                setattr(plan, field, payload[field])
        if "rules" in payload and payload["rules"] is not None:
            plan.rules = [CommissionRuleItem(**r) for r in payload["rules"]]

        plan.version += 1
        if actor_id and PydanticObjectId.is_valid(actor_id):
            plan.updatedBy = PydanticObjectId(actor_id)
        await plan.save()
        return serialize_plan(plan)

    async def _resolve_default_plan(self, partner_type: PARTNER_TYPE) -> Optional[CommissionPlanModel]:
        plans = await self.ensure_default_plans()
        matched = next((p for p in plans if p.isActive and p.defaultForType == partner_type), None)
        return matched or next((p for p in plans if p.isActive), plans[0] if plans else None)

    # ─── Partner Code Generation & Quota Enforcement ──────────────────────────

    async def _generate_unique_code(self, company_id: PydanticObjectId, full_name: str, custom_code: Optional[str] = None) -> str:
        if custom_code:
            cleaned = re.sub(r"[^A-Z0-9]", "", custom_code.upper())[:24]
            if len(cleaned) < 3:
                raise AppException(422, "Partner code must contain at least 3 alphanumeric characters")
            exists = await ReferralPartnerModel.find_one({
                "companyId": company_id,
                "partnerCode": cleaned,
                "deletedAt": None,
            })
            if exists:
                raise AppException(409, f"Partner code '{cleaned}' is already in use")
            return cleaned

        base = re.sub(r"[^A-Z]", "", (full_name or "PARTNER").split()[0].upper())[:8] or "PARTNER"
        for _ in range(12):
            suffix = str(secrets.randbelow(900) + 100)
            candidate = f"{base}{suffix}"
            exists = await ReferralPartnerModel.find_one({
                "companyId": company_id,
                "partnerCode": candidate,
                "deletedAt": None,
            })
            if not exists:
                return candidate
        return f"{base}{secrets.token_hex(3).upper()}"

    async def _enforce_partner_quota(self, company_id: PydanticObjectId):
        feature = await self.dependencies.resolve_company_feature(company_id, FEATURE.REFERRAL.value)
        if getattr(feature, "is_unlimited", False):
            return
        effective_limit = getattr(feature, "limit_override", None)
        if effective_limit is None:
            effective_limit = getattr(feature, "limit", None)
        if effective_limit is None:
            return
        active_count = await ReferralPartnerModel.find({
            "companyId": company_id,
            "status": PARTNER_STATUS.ACTIVE.value,
            "deletedAt": None,
        }).count()
        if active_count >= effective_limit:
            raise AppException(
                403,
                f"Active partner limit ({effective_limit}) reached for your current plan. Please upgrade or adjust company limits.",
            )

    # ─── Admin Partner Management ─────────────────────────────────────────────

    async def list_partners(self, status_filter: Optional[str] = None, search: Optional[str] = None) -> dict:
        cid = self._require_company_oid()
        query: Dict[str, Any] = {"companyId": cid, "deletedAt": None}
        if status_filter and status_filter != "all":
            query["status"] = status_filter

        partners = await ReferralPartnerModel.find(query).sort([("createdAt", -1)]).to_list()
        plans = await self.ensure_default_plans()
        plan_map = {str(p.id): p.name for p in plans}

        serialized = [serialize_partner_safe(p, plan_map.get(str(p.commissionPlanId))) for p in partners]
        if search and search.strip():
            term = search.strip().lower()
            serialized = [
                p for p in serialized
                if term in (p.get("fullName") or "").lower()
                or term in (p.get("organizationName") or "").lower()
                or term in (p.get("email") or "").lower()
                or term in (p.get("partnerCode") or "").lower()
            ]

        counts = {
            "total": len(partners),
            "active": sum(1 for p in partners if p.status == PARTNER_STATUS.ACTIVE),
            "pending": sum(1 for p in partners if p.status == PARTNER_STATUS.PENDING),
            "suspended": sum(1 for p in partners if p.status == PARTNER_STATUS.SUSPENDED),
        }
        return {"partners": serialized, "counts": counts}

    async def create_partner_by_admin(self, payload: dict, actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        company = await self._load_company(cid)
        _validate_strong_password(payload["password"])

        country = payload.get("country") or (company.country.value if company.country else None)
        email_hash = hash_value(payload["email"].strip().lower())
        phone_hash = hash_normalized_phone(payload["phone"], default_region=country)

        dup = await ReferralPartnerModel.find_one({
            "companyId": cid,
            "deletedAt": None,
            "$or": [{"emailHash": email_hash}, {"normalizedPhoneHash": phone_hash}],
        })
        if dup:
            raise AppException(409, "A partner with this email or phone number already exists in your company")

        auto_approve = bool(payload.get("autoApprove", True))
        if auto_approve:
            await self._enforce_partner_quota(cid)

        plan_id = None
        if payload.get("commissionPlanId") and PydanticObjectId.is_valid(payload["commissionPlanId"]):
            plan_id = PydanticObjectId(payload["commissionPlanId"])
        else:
            default_plan = await self._resolve_default_plan(payload.get("partnerType") or PARTNER_TYPE.REFERRAL)
            plan_id = default_plan.id if default_plan else None

        code = await self._generate_unique_code(cid, payload["fullName"], payload.get("partnerCode")) if auto_approve else None
        now = datetime.now(timezone.utc)

        partner = ReferralPartnerModel(
            companyId=cid,
            fullName=payload["fullName"].strip(),
            organizationName=(payload.get("organizationName") or "").strip() or None,
            partnerType=payload.get("partnerType") or PARTNER_TYPE.REFERRAL,
            status=PARTNER_STATUS.ACTIVE if auto_approve else PARTNER_STATUS.PENDING,
            partnerCode=code,
            commissionPlanId=plan_id,
            email=payload["email"].strip().lower(),
            phone=payload["phone"].strip(),
            city=payload.get("city"),
            country=country,
            isEmailVerified=True,
            isPhoneVerified=True,
            approvedBy=PydanticObjectId(actor_id) if auto_approve and actor_id and PydanticObjectId.is_valid(actor_id) else None,
            approvedAt=now if auto_approve else None,
            createdBy=PydanticObjectId(actor_id) if actor_id and PydanticObjectId.is_valid(actor_id) else None,
        )
        partner.set_password(payload["password"])
        await partner.insert()

        plan_name = None
        if plan_id:
            plan_doc = await CommissionPlanModel.find_one({"_id": plan_id})
            plan_name = plan_doc.name if plan_doc else None
        return serialize_partner_safe(partner, plan_name)

    async def approve_partner(self, partner_id: str, payload: dict, actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(partner_id):
            raise AppException(400, "Invalid partner ID")

        partner = await ReferralPartnerModel.find_one({"_id": PydanticObjectId(partner_id), "companyId": cid, "deletedAt": None})
        if not partner:
            raise AppException(404, "Partner application not found")

        if partner.status != PARTNER_STATUS.ACTIVE:
            await self._enforce_partner_quota(cid)

        if payload.get("commissionPlanId") and PydanticObjectId.is_valid(payload["commissionPlanId"]):
            plan = await CommissionPlanModel.find_one({"_id": PydanticObjectId(payload["commissionPlanId"]), "deletedAt": None})
            if not plan:
                raise AppException(404, "Selected commission plan not found")
            partner.commissionPlanId = plan.id
        elif not partner.commissionPlanId:
            default_plan = await self._resolve_default_plan(partner.partnerType)
            partner.commissionPlanId = default_plan.id if default_plan else None

        if not partner.partnerCode or payload.get("customPartnerCode"):
            partner.partnerCode = await self._generate_unique_code(
                cid,
                partner.organizationName or partner.fullName,
                payload.get("customPartnerCode"),
            )

        partner.status = PARTNER_STATUS.ACTIVE
        partner.approvedAt = datetime.now(timezone.utc)
        partner.rejectedReason = None
        if actor_id and PydanticObjectId.is_valid(actor_id):
            partner.approvedBy = PydanticObjectId(actor_id)
            partner.updatedBy = PydanticObjectId(actor_id)
        await partner.save()

        plan_name = None
        if partner.commissionPlanId:
            plan_doc = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId})
            plan_name = plan_doc.name if plan_doc else None
        return serialize_partner_safe(partner, plan_name)

    async def reject_partner(self, partner_id: str, reason: Optional[str], actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(partner_id):
            raise AppException(400, "Invalid partner ID")
        partner = await ReferralPartnerModel.find_one({"_id": PydanticObjectId(partner_id), "companyId": cid, "deletedAt": None})
        if not partner:
            raise AppException(404, "Partner not found")

        partner.status = PARTNER_STATUS.REJECTED
        partner.rejectedReason = (reason or "").strip() or None
        partner.rejectedAt = datetime.now(timezone.utc)
        if actor_id and PydanticObjectId.is_valid(actor_id):
            partner.rejectedBy = PydanticObjectId(actor_id)
            partner.updatedBy = PydanticObjectId(actor_id)
        await partner.save()
        return serialize_partner_safe(partner)

    async def update_partner_by_admin(self, partner_id: str, payload: dict, actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(partner_id):
            raise AppException(400, "Invalid partner ID")
        partner = await ReferralPartnerModel.find_one({"_id": PydanticObjectId(partner_id), "companyId": cid, "deletedAt": None})
        if not partner:
            raise AppException(404, "Partner not found")

        if payload.get("status") is not None:
            new_status = PARTNER_STATUS(payload["status"])
            if new_status == PARTNER_STATUS.ACTIVE and partner.status != PARTNER_STATUS.ACTIVE:
                await self._enforce_partner_quota(cid)
                if not partner.partnerCode:
                    partner.partnerCode = await self._generate_unique_code(cid, partner.organizationName or partner.fullName)
            partner.status = new_status

        if payload.get("commissionPlanId") and PydanticObjectId.is_valid(payload["commissionPlanId"]):
            plan = await CommissionPlanModel.find_one({"_id": PydanticObjectId(payload["commissionPlanId"]), "deletedAt": None})
            if not plan:
                raise AppException(404, "Commission plan not found")
            partner.commissionPlanId = plan.id

        if payload.get("partnerType") is not None:
            partner.partnerType = PARTNER_TYPE(payload["partnerType"])

        for field in ("fullName", "organizationName", "city", "country", "website"):
            if field in payload and payload[field] is not None:
                setattr(partner, field, payload[field].strip() if isinstance(payload[field], str) else payload[field])

        if payload.get("kyc") is not None:
            partner.kyc = build_kyc_vault(
                payload["kyc"],
                default_country=partner.country,
                existing=partner.kyc,
            )

        if actor_id and PydanticObjectId.is_valid(actor_id):
            partner.updatedBy = PydanticObjectId(actor_id)
        await partner.save()

        plan_name = None
        if partner.commissionPlanId:
            plan_doc = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId})
            plan_name = plan_doc.name if plan_doc else None
        return serialize_partner_safe(partner, plan_name)

    # ─── Public Tenant Resolution & Partner Application ──────────────────────

    async def _resolve_public_company(self, company_slug: str) -> CompanyModel:
        slug = (company_slug or "").strip().lower()
        if not slug:
            raise AppException(404, "Partner program not found")
        with system_query():
            company = await CompanyModel.find_one({
                "slug": slug,
                "deletedAt": None,
                "status": COMPANY_STATUS.ACTIVE.value,
            })
        if not company:
            raise AppException(404, "Partner program not found")
        await self.dependencies.resolve_company_feature(company.id, FEATURE.REFERRAL.value)
        return company

    async def get_public_join_config(self, company_slug: str) -> dict:
        company = await self._resolve_public_company(company_slug)
        token = current_company.set(str(company.id))
        try:
            settings = await self.get_or_create_settings(company)
            plans = await self.ensure_default_plans(company)
        finally:
            current_company.reset(token)

        if settings.onboardingMode == PARTNER_ONBOARDING_MODE.INVITE_ONLY:
            raise AppException(403, "This partner program is currently invite-only")

        public_plans = [
            {
                "partnerType": p.defaultForType.value if p.defaultForType else None,
                "name": p.name,
                "rules": [r.model_dump(mode="json") for r in p.rules],
                "approvalTrigger": p.approvalTrigger.value,
                "clawbackDays": p.clawbackDays,
                "withholdingTaxPct": p.withholdingTaxPct,
                "currency": p.currency or company.currency or "USD",
            }
            for p in plans if p.isActive and p.defaultForType is not None
        ]

        return {
            "companyName": company.companyName,
            "companySlug": company.slug,
            "country": company.country.value if company.country else None,
            "currency": company.currency or "USD",
            "onboardingMode": settings.onboardingMode.value,
            "lockPeriodMonths": settings.lockPeriodMonths,
            "portalHeadline": settings.portalHeadline,
            "portalSubheadline": settings.portalSubheadline,
            "kycConfig": settings.kycConfig.model_dump(mode="json"),
            "agreementTitle": settings.agreementTitle,
            "agreementBody": settings.agreementBody,
            "agreementVersion": settings.agreementVersion,
            "defaultPlans": public_plans,
        }

    async def apply_public_partner(self, company_slug: str, payload: dict, client_ip: Optional[str]) -> dict:
        company = await self._resolve_public_company(company_slug)
        token = current_company.set(str(company.id))
        try:
            settings = await self.get_or_create_settings(company)
            if settings.onboardingMode == PARTNER_ONBOARDING_MODE.INVITE_ONLY:
                raise AppException(403, "This partner program is currently invite-only")
            if not payload.get("agreementAccepted") or not payload.get("consentConfirmed"):
                raise AppException(422, "You must accept the partner agreement and contact consent policy")

            _validate_strong_password(payload["password"])

            country = payload.get("country") or (company.country.value if company.country else None)
            email_clean = payload["email"].strip().lower()
            email_hash = hash_value(email_clean)
            phone_hash = hash_normalized_phone(payload["phone"], default_region=country)

            existing = await ReferralPartnerModel.find_one({
                "companyId": company.id,
                "deletedAt": None,
                "$or": [{"emailHash": email_hash}, {"normalizedPhoneHash": phone_hash}],
            })
            if existing:
                raise AppException(409, "An application or partner account with this email or phone already exists")

            partner_type = PARTNER_TYPE(payload.get("partnerType") or PARTNER_TYPE.REFERRAL)
            default_plan = await self._resolve_default_plan(partner_type)
            auto_approve = settings.onboardingMode == PARTNER_ONBOARDING_MODE.AUTO_APPROVE
            if auto_approve:
                await self._enforce_partner_quota(company.id)

            code = (
                await self._generate_unique_code(company.id, payload.get("organizationName") or payload["fullName"])
                if auto_approve
                else None
            )
            now = datetime.now(timezone.utc)

            partner = ReferralPartnerModel(
                companyId=company.id,
                fullName=payload["fullName"].strip(),
                organizationName=(payload.get("organizationName") or "").strip() or None,
                partnerType=partner_type,
                status=PARTNER_STATUS.ACTIVE if auto_approve else PARTNER_STATUS.PENDING,
                partnerCode=code,
                commissionPlanId=default_plan.id if default_plan else None,
                email=email_clean,
                phone=payload["phone"].strip(),
                city=payload.get("city"),
                country=country,
                website=payload.get("website"),
                kyc=build_kyc_vault(payload.get("kyc"), default_country=country),
                extraFields=payload.get("extraFields") or {},
                agreementAcceptedAt=now,
                agreementVersion=settings.agreementVersion,
                agreementIp=client_ip,
                approvedAt=now if auto_approve else None,
            )
            partner.set_password(payload["password"])
            await partner.insert()

            return {
                "id": str(partner.id),
                "status": partner.status.value,
                "partnerCode": partner.partnerCode,
                "companyName": company.companyName,
                "companySlug": company.slug,
                "autoApproved": auto_approve,
            }
        finally:
            current_company.reset(token)

    # ─── Super Admin Company Add-On Override ─────────────────────────────────

    async def set_company_feature_override(self, company_id: str, payload: dict) -> dict:
        if not PydanticObjectId.is_valid(company_id):
            raise AppException(400, "Invalid company ID")
        with system_query():
            company = await CompanyModel.find_one({"_id": PydanticObjectId(company_id), "deletedAt": None})
            if not company:
                raise AppException(404, "Company not found")

            feature_key = payload["featureKey"].strip()
            overrides = dict(company.featureOverrides or {})
            overrides[feature_key] = FeatureOverride(
                is_enabled=payload.get("is_enabled", True),
                is_unlimited=payload.get("is_unlimited", False),
                limit=payload.get("limit"),
                limit_override=payload.get("limit_override"),
                capabilities=payload.get("capabilities") or {},
            )
            company.featureOverrides = overrides
            company.updatedAt = datetime.now(timezone.utc)
            await company.save()

        return {
            "companyId": str(company.id),
            "companyName": company.companyName,
            "featureKey": feature_key,
            "override": overrides[feature_key].model_dump(mode="json"),
        }
