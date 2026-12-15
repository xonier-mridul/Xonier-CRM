"""Phase 2 Domain Service: Referral Lead Attribution, Phone Dedup, Locks, Conflicts & Open Pool."""
from datetime import datetime, timedelta, timezone
from dateutil.relativedelta import relativedelta
from typing import Any, Dict, List, Optional
from beanie import PydanticObjectId
from bson import DBRef, ObjectId
from pymongo import ReturnDocument

from app.core.crypto import encryptor
from app.core.dependencies import Dependencies
from app.core.enums import (
    COMMISSION_EVENT_TYPE,
    COMMISSION_RATE_TYPE,
    COMPANY_STATUS,
    FEATURE,
    LEAD_ASSIGN_STRATEGY,
    LEAD_SOURCE_TYPE,
    PARTNER_STATUS,
    REFERRAL_INTAKE_CHANNEL,
    REFERRAL_LOCK_STATUS,
    SOURCE,
)
from app.core.security import hash_value
from app.core.tenant import current_company, system_query
from app.db.models.commission_plan_model import CommissionPlanModel
from app.db.models.company_model import CompanyModel
from app.db.models.deal_model import DealModel
from app.db.models.lead_model import LeadReferralMetadata, LeadsModel, PartnerTimelineEntry
from app.db.models.referral_conflict_model import ReferralConflictModel
from app.db.models.referral_partner_model import ReferralPartnerModel
from app.db.models.user_model import UserModel
from app.services.commercial_relationship_service import CommercialRelationshipService, decrypt_safe
from app.services.deal_stage_service import DealStageService
from app.services.lead_status_service import LeadStatusService
from app.services.referral_program_service import ReferralProgramService
from app.utils.custom_exception import AppException
from app.utils.enquiry_id_generator import generate_lead_id
from app.utils.phone_normalizer import hash_normalized_phone, normalize_phone_e164
from app.utils.record_visibility import DELETED_STATUSES, live_lead_filter


def _norm_company(name: Optional[str]) -> str:
    return " ".join((name or "").strip().lower().split())


def _extract_oid(ref_or_obj) -> Optional[PydanticObjectId]:
    if ref_or_obj is None:
        return None
    if isinstance(ref_or_obj, PydanticObjectId):
        return ref_or_obj
    if isinstance(ref_or_obj, ObjectId):
        return PydanticObjectId(str(ref_or_obj))
    if isinstance(ref_or_obj, DBRef):
        return PydanticObjectId(str(ref_or_obj.id))
    if hasattr(ref_or_obj, "ref") and getattr(ref_or_obj, "ref", None) is not None:
        return PydanticObjectId(str(ref_or_obj.ref.id))
    if hasattr(ref_or_obj, "id") and getattr(ref_or_obj, "id", None) is not None:
        return PydanticObjectId(str(ref_or_obj.id))
    if isinstance(ref_or_obj, dict):
        raw = ref_or_obj.get("id") or ref_or_obj.get("_id") or ref_or_obj.get("$id")
        if raw and ObjectId.is_valid(str(raw)):
            return PydanticObjectId(str(raw))
    if isinstance(ref_or_obj, str) and ObjectId.is_valid(ref_or_obj):
        return PydanticObjectId(ref_or_obj)
    return None


def _is_terminal_status(status: Optional[str]) -> bool:
    s = (status or "").strip().lower()
    return s in {"won", "closed_won", "lost", "closed_lost", "disqualified", "delete", "deleted"}


def _days_left(lock_expires_at: Optional[datetime]) -> int:
    if not lock_expires_at:
        return 0
    exp = lock_expires_at if lock_expires_at.tzinfo else lock_expires_at.replace(tzinfo=timezone.utc)
    delta = exp - datetime.now(timezone.utc)
    return int(delta.total_seconds() // 86400)


def _estimate_commission(plan: Optional[CommissionPlanModel], deal_value: float, tier_bonus_pct: float = 0.0) -> float:
    if not plan or deal_value <= 0:
        return 0.0
    total = 0.0
    for rule in plan.rules or []:
        if rule.eventType == COMMISSION_EVENT_TYPE.NEW_BUSINESS:
            if rule.rateType == COMMISSION_RATE_TYPE.PERCENTAGE:
                total += deal_value * (rule.value + tier_bonus_pct) / 100.0
            else:
                total += rule.value
        elif rule.eventType == COMMISSION_EVENT_TYPE.FLAT_WON_BONUS:
            if rule.rateType == COMMISSION_RATE_TYPE.PERCENTAGE:
                total += deal_value * rule.value / 100.0
            else:
                total += rule.value
    if plan.firstYearCapAmount and plan.firstYearCapAmount > 0:
        total = min(total, plan.firstYearCapAmount)
    return round(max(0.0, total), 2)


class ReferralLeadService:
    def __init__(self):
        self.program_service = ReferralProgramService()
        self.dependencies = Dependencies()

    def _require_company_oid(self) -> PydanticObjectId:
        cid = current_company.get()
        if not cid or not PydanticObjectId.is_valid(str(cid)):
            raise AppException(403, "Company context missing")
        return PydanticObjectId(str(cid))

    async def _resolve_creator_user(self, company: CompanyModel, preferred_user_id: Optional[PydanticObjectId] = None) -> UserModel:
        with system_query():
            if preferred_user_id:
                u = await UserModel.find_one({"_id": preferred_user_id, "deletedAt": None})
                if u:
                    return u
            admin_oid = _extract_oid(company.primary_admin)
            if admin_oid:
                u = await UserModel.find_one({"_id": admin_oid, "deletedAt": None})
                if u:
                    return u
            fallback = await UserModel.find_one({"companyId": company.id, "deletedAt": None})
            if fallback:
                return fallback
        raise AppException(500, "No active CRM user found in company to own incoming referral lead")

    async def _pick_round_robin_assignee(self, settings, company_id: PydanticObjectId) -> Optional[UserModel]:
        if settings.autoAssignStrategy != LEAD_ASSIGN_STRATEGY.ROUND_ROBIN:
            return None
        pool = list(settings.roundRobinUserIds or [])
        if not pool:
            return None
        idx = (settings.roundRobinCursor or 0) % len(pool)
        chosen_id = pool[idx]
        settings.roundRobinCursor = (idx + 1) % len(pool)
        await settings.save()
        with system_query():
            return await UserModel.find_one({"_id": chosen_id, "companyId": company_id, "deletedAt": None})

    # ─── Zero-Leakage Phone Deduplication ────────────────────────────────────

    async def check_phone_availability(
        self,
        company: CompanyModel,
        raw_phone: str,
        partner: Optional[ReferralPartnerModel] = None,
    ) -> dict:
        country = company.country.value if company.country else None
        normalized = normalize_phone_e164(raw_phone, default_region=country)
        if not normalized or len("".join(ch for ch in normalized if ch.isdigit())) < 7:
            return {
                "available": False,
                "status": "invalid",
                "message": "Enter a valid phone number.",
            }

        norm_hash = hash_normalized_phone(raw_phone, default_region=country)
        raw_hash = hash_value(raw_phone.strip())

        existing = await LeadsModel.find_one(
            live_lead_filter({
                "companyId": company.id,
                "$or": [
                    {"normalizedPhoneHash": norm_hash},
                    {"hashedPhone": raw_hash},
                    {"hashedPhone": hash_value(normalized)},
                ],
            })
        )

        if existing:
            ref = getattr(existing, "referral", None)
            if partner and ref and str(ref.originPartnerId) == str(partner.id):
                return {
                    "available": False,
                    "status": "already_yours",
                    "message": "You have already registered this contact.",
                }
            return {
                "available": False,
                "status": "already_registered",
                "message": "This contact is already registered in the CRM and cannot be submitted again.",
            }

        settings = await self.program_service.get_or_create_settings(company)
        return {
            "available": True,
            "status": "available",
            "message": f"Available. Once registered, this lead will be locked to you for {settings.lockPeriodMonths} months.",
            "normalizedPhone": normalized,
        }

    # ─── Soft-Match Organization Conflict Check ──────────────────────────────

    async def _find_soft_match_lead(
        self,
        company_id: PydanticObjectId,
        company_name: Optional[str],
        submitting_partner_id: PydanticObjectId,
    ) -> Optional[LeadsModel]:
        target_norm = _norm_company(company_name)
        if not target_norm:
            return None

        locked_leads = await LeadsModel.find(
            live_lead_filter({
                "companyId": company_id,
                "referral.lockStatus": REFERRAL_LOCK_STATUS.LOCKED.value,
                "companyName": {"$type": "string", "$ne": ""},
            })
        ).to_list()

        for lead in locked_leads:
            if _norm_company(lead.companyName) == target_norm:
                ref = getattr(lead, "referral", None)
                if ref and str(ref.originPartnerId) != str(submitting_partner_id):
                    return lead
        return None

    # ─── Core Lead Creation with Immutable Partner Origin ────────────────────

    async def _create_attributed_lead(
        self,
        company: CompanyModel,
        partner: ReferralPartnerModel,
        channel: REFERRAL_INTAKE_CHANNEL,
        payload: dict,
        assignee_override: Optional[UserModel] = None,
    ) -> LeadsModel:
        settings = await self.program_service.get_or_create_settings(company)
        now = datetime.now(timezone.utc)
        lock_expires = now + relativedelta(months=settings.lockPeriodMonths)

        assignee = assignee_override or await self._pick_round_robin_assignee(settings, company.id)
        creator = await self._resolve_creator_user(company, preferred_user_id=assignee.id if assignee else None)

        initial_status = await LeadStatusService().resolve(None)
        lead_code = await generate_lead_id()

        channel_label = (
            f"Created from referral link ({partner.partnerCode})"
            if channel == REFERRAL_INTAKE_CHANNEL.REFERRAL_LINK
            else f"Registered by {partner.fullName} via Partner Portal"
        )
        timeline = [PartnerTimelineEntry(at=now, message=channel_label)]
        if assignee:
            assignee_name = f"{assignee.firstName} {assignee.lastName or ''}".strip()
            timeline.append(PartnerTimelineEntry(at=now, message=f"Assigned to sales rep {assignee_name}"))

        country = payload.get("country") or (company.country.value if company.country else None)
        lead = LeadsModel(
            companyId=company.id,
            lead_id=lead_code,
            fullName=payload["fullName"].strip(),
            email=(payload.get("email") or "").strip().lower() or None,
            phone=payload["phone"].strip(),
            companyName=(payload.get("companyName") or "").strip() or None,
            city=(payload.get("city") or "").strip() or None,
            country=country,
            projectType=(payload.get("projectType") or "").strip() or None,
            message=(payload.get("notes") or "").strip() or None,
            source=SOURCE.REFERRAL.value if channel == REFERRAL_INTAKE_CHANNEL.REFERRAL_LINK else SOURCE.PARTNER.value,
            leadSource=LEAD_SOURCE_TYPE.PARTNER_REFERRED,
            status=initial_status,
            createdBy=creator,
            assignedTo=[assignee] if assignee else [],
            isAssigned=bool(assignee),
            assignedAt=now if assignee else None,
            expectedUsers=payload.get("expectedUsers"),
            expectedAnnualValue=payload.get("expectedAnnualValue"),
            referral=LeadReferralMetadata(
                originPartnerId=partner.id,
                originPartnerCode=partner.partnerCode,
                channel=channel,
                registeredAt=now,
                lockExpiresAt=lock_expires,
                lockStatus=REFERRAL_LOCK_STATUS.LOCKED,
                partnerTimeline=timeline,
            ),
        )
        await lead.insert()

        try:
            org, person = await CommercialRelationshipService().ensure_for_lead(lead, str(creator.id))
            if org or person:
                lead.organizationId = org.id if org else None
                lead.personId = person.id if person else None
                await lead.save()
        except Exception:
            pass

        return lead

    # ─── Partner Portal: Submit & List Own Leads ─────────────────────────────

    async def submit_partner_lead(
        self,
        partner: ReferralPartnerModel,
        company: CompanyModel,
        payload: dict,
    ) -> dict:
        dup = await self.check_phone_availability(company, payload["phone"], partner=partner)
        if not dup["available"]:
            raise AppException(409, dup["message"])

        settings = await self.program_service.get_or_create_settings(company)
        if settings.softMatchOrganizationName and payload.get("companyName"):
            matched = await self._find_soft_match_lead(company.id, payload.get("companyName"), partner.id)
            if matched:
                matched_partner_name = None
                matched_partner_id = matched.referral.originPartnerId if matched.referral else None
                if matched_partner_id:
                    mp = await ReferralPartnerModel.find_one({"_id": matched_partner_id})
                    matched_partner_name = mp.fullName if mp else None

                country = payload.get("country") or (company.country.value if company.country else None)
                conflict = ReferralConflictModel(
                    companyId=company.id,
                    submittedByPartnerId=partner.id,
                    submittedByPartnerName=partner.fullName,
                    matchedLeadId=matched.id,
                    matchedPartnerId=matched_partner_id,
                    matchedPartnerName=matched_partner_name,
                    contactName=payload["fullName"].strip(),
                    companyName=payload["companyName"].strip(),
                    normalizedCompanyName=_norm_company(payload["companyName"]),
                    phoneEncrypted=encryptor.encrypt_data(payload["phone"].strip()),
                    normalizedPhoneHash=hash_normalized_phone(payload["phone"], default_region=country) or "",
                    emailEncrypted=encryptor.encrypt_data(payload["email"].strip().lower()) if payload.get("email") else None,
                    city=payload.get("city"),
                    projectType=payload.get("projectType"),
                    expectedUsers=payload.get("expectedUsers"),
                    expectedAnnualValue=payload.get("expectedAnnualValue"),
                    notes=payload.get("notes"),
                    reason="Organization name matches an active locked referral lead",
                )
                await conflict.insert()
                return {
                    "queuedForReview": True,
                    "conflictId": str(conflict.id),
                    "message": "Submitted for admin review: this organization may already be registered under another contact.",
                }

        lead = await self._create_attributed_lead(
            company=company,
            partner=partner,
            channel=REFERRAL_INTAKE_CHANNEL.PARTNER_PORTAL,
            payload=payload,
        )
        return {
            "queuedForReview": False,
            "lead": await self._serialize_lead_for_partner(lead, partner, company),
        }

    async def _serialize_lead_for_partner(
        self,
        lead: LeadsModel,
        partner: ReferralPartnerModel,
        company: CompanyModel,
        plan: Optional[CommissionPlanModel] = None,
        stage_prob_map: Optional[Dict[str, float]] = None,
        tier_bonus: float = 0.0,
    ) -> dict:
        if plan is None and partner.commissionPlanId:
            plan = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId, "deletedAt": None})
        if stage_prob_map is None:
            stage_prob_map = await self._stage_probability_lookup()

        ref = lead.referral
        status_key = (lead.status or "new").lower()
        value = float(lead.expectedAnnualValue or 0.0)
        est_comm = _estimate_commission(plan, value, tier_bonus)
        prob = stage_prob_map.get(status_key, 0.1)
        is_open = not _is_terminal_status(status_key)
        is_locked = bool(ref and ref.lockStatus == REFERRAL_LOCK_STATUS.LOCKED and is_open)
        forecast = round(est_comm * prob, 2) if is_locked else 0.0

        return {
            "id": str(lead.id),
            "leadId": lead.lead_id,
            "fullName": lead.fullName,
            "companyName": lead.companyName,
            "city": lead.city,
            "projectType": lead.projectType,
            "status": lead.status,
            "expectedUsers": lead.expectedUsers,
            "expectedAnnualValue": value,
            "currency": company.currency or "USD",
            "estimatedCommission": est_comm,
            "forecastCommission": forecast,
            "channel": ref.channel.value if ref else "partner_portal",
            "lockStatus": ref.lockStatus.value if ref else "locked",
            "registeredAt": ref.registeredAt.isoformat() if ref and ref.registeredAt else lead.createdAt.isoformat(),
            "lockExpiresAt": ref.lockExpiresAt.isoformat() if ref and ref.lockExpiresAt else None,
            "daysLeft": _days_left(ref.lockExpiresAt) if ref and is_locked else 0,
            "extensionRequested": bool(ref and ref.extensionRequestedAt),
            "timeline": [
                {"at": e.at.isoformat(), "message": e.message}
                for e in (ref.partnerTimeline if ref else [])
            ],
        }

    async def _stage_probability_lookup(self) -> Dict[str, float]:
        probs: Dict[str, float] = {
            "new": 0.05,
            "prospecting": 0.05,
            "contacted": 0.15,
            "qualified": 0.25,
            "proposal": 0.50,
            "negotiation": 0.75,
            "won": 1.0,
            "closed_won": 1.0,
            "lost": 0.0,
            "closed_lost": 0.0,
        }
        try:
            deal_probs = await DealStageService().probability_map()
            for k, v in deal_probs.items():
                probs[str(k).lower()] = float(v) / 100.0
        except Exception:
            pass
        return probs

    async def list_partner_leads(self, partner: ReferralPartnerModel, company: CompanyModel) -> dict:
        leads = await LeadsModel.find(
            live_lead_filter({
                "companyId": company.id,
                "referral.originPartnerId": partner.id,
            })
        ).sort([("createdAt", -1)]).to_list()

        plan = None
        if partner.commissionPlanId:
            plan = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId, "deletedAt": None})
        stage_probs = await self._stage_probability_lookup()
        statuses = await LeadStatusService().statuses()

        won_count = sum(1 for l in leads if (l.status or "").lower() in {"won", "closed_won"})
        settings = await self.program_service.get_or_create_settings(company)
        matching_tiers = [t for t in (settings.tiers or []) if won_count >= t.minWonDeals]
        current_tier = max(matching_tiers, key=lambda t: t.minWonDeals) if matching_tiers else None
        tier_bonus = current_tier.bonusPercent if current_tier else 0.0

        items = [
            await self._serialize_lead_for_partner(l, partner, company, plan, stage_probs, tier_bonus)
            for l in leads
        ]
        open_locked = [i for i in items if i["lockStatus"] == "locked" and not _is_terminal_status(i["status"])]
        summary = {
            "totalLeads": len(items),
            "openLockedCount": len(open_locked),
            "expiringSoonCount": sum(1 for i in open_locked if 0 <= i["daysLeft"] <= 30),
            "fromLinkCount": sum(1 for i in items if i["channel"] == "referral_link"),
            "wonCount": won_count,
            "forecastCommission": round(sum(i["forecastCommission"] for i in open_locked), 2),
            "potentialCommission": round(sum(i["estimatedCommission"] for i in open_locked), 2),
            "currentTier": current_tier.name if current_tier else "Silver",
            "tierBonusPct": tier_bonus,
        }
        return {"leads": items, "summary": summary, "stages": statuses}

    async def request_lock_extension(self, partner: ReferralPartnerModel, lead_id: str) -> dict:
        if not PydanticObjectId.is_valid(lead_id):
            raise AppException(400, "Invalid lead ID")
        lead = await LeadsModel.find_one(
            live_lead_filter({
                "_id": PydanticObjectId(lead_id),
                "referral.originPartnerId": partner.id,
            })
        )
        if not lead or not lead.referral:
            raise AppException(404, "Referral lead not found")
        if lead.referral.lockStatus != REFERRAL_LOCK_STATUS.LOCKED:
            raise AppException(400, "Only active locked leads can request an extension")

        now = datetime.now(timezone.utc)
        lead.referral.extensionRequestedAt = now
        lead.referral.partnerTimeline.append(
            PartnerTimelineEntry(at=now, message="Partner requested a lock extension")
        )
        await lead.save()
        return {"requested": True, "leadId": str(lead.id)}

    # ─── Public Customer Referral Link (/r/{companySlug}/{code}) ─────────────

    async def _resolve_public_partner_link(self, company_slug: str, code: str):
        slug = (company_slug or "").strip().lower()
        clean_code = (code or "").strip().upper()
        with system_query():
            company = await CompanyModel.find_one({
                "slug": slug,
                "deletedAt": None,
                "status": COMPANY_STATUS.ACTIVE.value,
            })
            if not company:
                raise AppException(404, "Referral link not found")
            await self.dependencies.resolve_company_feature(company.id, FEATURE.REFERRAL.value)
            partner = await ReferralPartnerModel.find_one({
                "companyId": company.id,
                "partnerCode": clean_code,
                "status": PARTNER_STATUS.ACTIVE.value,
                "deletedAt": None,
            })
            if not partner:
                raise AppException(404, "Referral code is invalid or inactive")
        return company, partner

    async def get_public_referral_link(self, company_slug: str, code: str) -> dict:
        company, partner = await self._resolve_public_partner_link(company_slug, code)
        with system_query():
            await ReferralPartnerModel.get_pymongo_collection().update_one(
                {"_id": partner.id},
                {"$inc": {"linkVisitsCount": 1}},
            )
        token = current_company.set(str(company.id))
        try:
            settings = await self.program_service.get_or_create_settings(company)
        finally:
            current_company.reset(token)

        return {
            "companyName": company.companyName,
            "companySlug": company.slug,
            "currency": company.currency or "USD",
            "partnerName": partner.organizationName or partner.fullName,
            "partnerCode": partner.partnerCode,
            "headline": settings.portalHeadline,
            "subheadline": settings.portalSubheadline,
        }

    async def submit_public_referral_lead(self, company_slug: str, code: str, payload: dict) -> dict:
        company, partner = await self._resolve_public_partner_link(company_slug, code)
        token = current_company.set(str(company.id))
        try:
            dup = await self.check_phone_availability(company, payload["phone"], partner=partner)
            if not dup["available"]:
                # Silently protect existing owner; customer still gets normal thank-you.
                return {
                    "accepted": True,
                    "duplicateProtected": True,
                    "companyName": company.companyName,
                    "partnerName": partner.organizationName or partner.fullName,
                }
            lead = await self._create_attributed_lead(
                company=company,
                partner=partner,
                channel=REFERRAL_INTAKE_CHANNEL.REFERRAL_LINK,
                payload=payload,
            )
            return {
                "accepted": True,
                "duplicateProtected": False,
                "leadId": lead.lead_id,
                "companyName": company.companyName,
                "partnerName": partner.organizationName or partner.fullName,
            }
        finally:
            current_company.reset(token)

    # ─── CRM Admin & Sales Views ─────────────────────────────────────────────

    async def _serialize_lead_for_crm(self, lead: LeadsModel, partner_map: Dict[str, ReferralPartnerModel], user_map: Dict[str, UserModel]) -> dict:
        ref = lead.referral
        partner = partner_map.get(str(ref.originPartnerId)) if ref else None
        claimed_user = user_map.get(str(ref.claimedByUserId)) if ref and ref.claimedByUserId else None

        assignees = []
        for a in lead.assignedTo or []:
            oid = _extract_oid(a)
            u = user_map.get(str(oid)) if oid else None
            if u:
                assignees.append({"id": str(u.id), "name": f"{u.firstName} {u.lastName or ''}".strip()})

        is_open = not _is_terminal_status(lead.status)
        is_locked = bool(ref and ref.lockStatus == REFERRAL_LOCK_STATUS.LOCKED and is_open)

        return {
            "id": str(lead.id),
            "leadId": lead.lead_id,
            "fullName": lead.fullName,
            "companyName": lead.companyName,
            "phone": decrypt_safe(lead.phone),
            "email": decrypt_safe(lead.email),
            "city": lead.city,
            "status": lead.status,
            "inDeal": lead.inDeal,
            "expectedUsers": lead.expectedUsers,
            "expectedAnnualValue": float(lead.expectedAnnualValue or 0.0),
            "assignedTo": assignees,
            "originPartnerId": str(ref.originPartnerId) if ref else None,
            "originPartnerName": partner.fullName if partner else "Unknown Partner",
            "originPartnerCode": ref.originPartnerCode if ref else None,
            "channel": ref.channel.value if ref else "partner_portal",
            "lockStatus": ref.lockStatus.value if ref else "locked",
            "registeredAt": ref.registeredAt.isoformat() if ref and ref.registeredAt else lead.createdAt.isoformat(),
            "lockExpiresAt": ref.lockExpiresAt.isoformat() if ref and ref.lockExpiresAt else None,
            "daysLeft": _days_left(ref.lockExpiresAt) if ref and is_locked else 0,
            "extensionDaysTotal": ref.extensionDaysTotal if ref else 0,
            "extensionRequestedAt": ref.extensionRequestedAt.isoformat() if ref and ref.extensionRequestedAt else None,
            "releasedAt": ref.releasedAt.isoformat() if ref and ref.releasedAt else None,
            "releaseReason": ref.releaseReason if ref else None,
            "claimedBy": (
                {"id": str(claimed_user.id), "name": f"{claimed_user.firstName} {claimed_user.lastName or ''}".strip()}
                if claimed_user
                else None
            ),
            "timeline": [
                {"at": e.at.isoformat(), "message": e.message}
                for e in (ref.partnerTimeline if ref else [])
            ],
        }

    async def _load_maps(self, cid: PydanticObjectId, leads: List[LeadsModel]):
        partner_ids = {l.referral.originPartnerId for l in leads if l.referral and l.referral.originPartnerId}
        user_ids = set()
        for l in leads:
            if l.referral and l.referral.claimedByUserId:
                user_ids.add(l.referral.claimedByUserId)
            for a in l.assignedTo or []:
                oid = _extract_oid(a)
                if oid:
                    user_ids.add(oid)

        partners = (
            await ReferralPartnerModel.find({"_id": {"$in": list(partner_ids)}}).to_list()
            if partner_ids
            else []
        )
        with system_query():
            users = (
                await UserModel.find({"_id": {"$in": list(user_ids)}}).to_list()
                if user_ids
                else []
            )
        return {str(p.id): p for p in partners}, {str(u.id): u for u in users}

    async def list_company_referral_leads(self, filter_mode: Optional[str] = None, search: Optional[str] = None) -> dict:
        cid = self._require_company_oid()
        query = live_lead_filter({"companyId": cid, "referral": {"$ne": None}})
        if filter_mode == "locked":
            query["referral.lockStatus"] = REFERRAL_LOCK_STATUS.LOCKED.value
        elif filter_mode == "open_pool":
            query["referral.lockStatus"] = REFERRAL_LOCK_STATUS.RELEASED.value
        elif filter_mode == "from_link":
            query["referral.channel"] = REFERRAL_INTAKE_CHANNEL.REFERRAL_LINK.value
        elif filter_mode == "converted":
            query["inDeal"] = True

        leads = await LeadsModel.find(query).sort([("createdAt", -1)]).to_list()
        partner_map, user_map = await self._load_maps(cid, leads)
        items = [await self._serialize_lead_for_crm(l, partner_map, user_map) for l in leads]

        if search and search.strip():
            term = search.strip().lower()
            items = [
                i for i in items
                if term in (i.get("fullName") or "").lower()
                or term in (i.get("companyName") or "").lower()
                or term in (i.get("originPartnerName") or "").lower()
                or term in (i.get("phone") or "").lower()
                or term in (i.get("leadId") or "").lower()
            ]
        return {"leads": items, "total": len(items)}

    async def list_my_referral_leads(self, user_id: str) -> dict:
        cid = self._require_company_oid()
        u_oid = PydanticObjectId(user_id)
        leads = await LeadsModel.find(
            live_lead_filter({
                "companyId": cid,
                "referral": {"$ne": None},
                "$or": [
                    {"assignedTo.$id": u_oid},
                    {"assignedTo": u_oid},
                    {"referral.claimedByUserId": u_oid},
                ],
            })
        ).sort([("createdAt", -1)]).to_list()
        partner_map, user_map = await self._load_maps(cid, leads)
        items = [await self._serialize_lead_for_crm(l, partner_map, user_map) for l in leads]
        return {"leads": items, "total": len(items)}

    async def list_open_pool(self) -> dict:
        cid = self._require_company_oid()
        leads = await LeadsModel.find(
            live_lead_filter({
                "companyId": cid,
                "referral.lockStatus": REFERRAL_LOCK_STATUS.RELEASED.value,
                "referral.claimedByUserId": None,
            })
        ).sort([("referral.releasedAt", -1)]).to_list()
        partner_map, user_map = await self._load_maps(cid, leads)
        items = [await self._serialize_lead_for_crm(l, partner_map, user_map) for l in leads]
        return {"leads": items, "total": len(items)}

    async def claim_open_pool_lead(self, lead_id: str, user_id: str, user_name: str) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(lead_id):
            raise AppException(400, "Invalid lead ID")
        lead_oid = PydanticObjectId(lead_id)
        user_oid = PydanticObjectId(user_id)
        now = datetime.now(timezone.utc)

        # Atomic claim prevents two sales reps from double-claiming the same Open Pool lead.
        updated = await LeadsModel.get_pymongo_collection().find_one_and_update(
            {
                "_id": lead_oid,
                "companyId": cid,
                "deletedAt": None,
                "referral.lockStatus": REFERRAL_LOCK_STATUS.RELEASED.value,
                "referral.claimedByUserId": None,
            },
            {
                "$set": {
                    "referral.claimedByUserId": user_oid,
                    "referral.claimedAt": now,
                    "assignedTo": [DBRef("users", user_oid)],
                    "isAssigned": True,
                    "assignedAt": now,
                    "updatedAt": now,
                },
                "$push": {
                    "referral.partnerTimeline": {
                        "at": now,
                        "message": f"Claimed from Open Pool by {user_name}",
                    }
                },
            },
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            raise AppException(409, "This lead has already been claimed by another sales executive or is no longer in the Open Pool")
        return {"claimed": True, "leadId": str(lead_oid)}

    async def extend_lead_lock(self, lead_id: str, days: int, actor_name: str) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(lead_id):
            raise AppException(400, "Invalid lead ID")
        lead = await LeadsModel.find_one(live_lead_filter({"_id": PydanticObjectId(lead_id), "companyId": cid}))
        if not lead or not lead.referral:
            raise AppException(404, "Referral lead not found")
        if lead.referral.lockStatus != REFERRAL_LOCK_STATUS.LOCKED:
            raise AppException(400, "Only locked leads can be extended")

        now = datetime.now(timezone.utc)
        base = lead.referral.lockExpiresAt
        if base.tzinfo is None:
            base = base.replace(tzinfo=timezone.utc)
        lead.referral.lockExpiresAt = base + timedelta(days=days)
        lead.referral.extensionDaysTotal += days
        lead.referral.extensionRequestedAt = None
        lead.referral.partnerTimeline.append(
            PartnerTimelineEntry(at=now, message=f"Lock extended by {days} days by {actor_name}")
        )
        await lead.save()
        return {
            "leadId": str(lead.id),
            "lockExpiresAt": lead.referral.lockExpiresAt.isoformat(),
            "daysLeft": _days_left(lead.referral.lockExpiresAt),
        }

    async def release_lead_early(self, lead_id: str, actor_name: str) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(lead_id):
            raise AppException(400, "Invalid lead ID")
        lead = await LeadsModel.find_one(live_lead_filter({"_id": PydanticObjectId(lead_id), "companyId": cid}))
        if not lead or not lead.referral:
            raise AppException(404, "Referral lead not found")
        if lead.referral.lockStatus != REFERRAL_LOCK_STATUS.LOCKED:
            raise AppException(400, "Lead is not currently locked")

        now = datetime.now(timezone.utc)
        lead.referral.lockStatus = REFERRAL_LOCK_STATUS.RELEASED
        lead.referral.releasedAt = now
        lead.referral.releaseReason = "admin_early_release"
        lead.referral.claimedByUserId = None
        lead.referral.claimedAt = None
        lead.referral.partnerTimeline.append(
            PartnerTimelineEntry(at=now, message=f"Released early to Open Pool by {actor_name}; original partner remains on record")
        )
        await lead.save()
        return {"released": True, "leadId": str(lead.id)}

    # ─── Soft-Match Conflict Queue ───────────────────────────────────────────

    async def list_conflicts(self, status_filter: str = "open") -> List[dict]:
        cid = self._require_company_oid()
        query: Dict[str, Any] = {"companyId": cid}
        if status_filter != "all":
            query["status"] = status_filter
        docs = await ReferralConflictModel.find(query).sort([("createdAt", -1)]).to_list()
        return [
            {
                "id": str(c.id),
                "submittedByPartnerId": str(c.submittedByPartnerId),
                "submittedByPartnerName": c.submittedByPartnerName,
                "matchedLeadId": str(c.matchedLeadId),
                "matchedPartnerName": c.matchedPartnerName,
                "contactName": c.contactName,
                "companyName": c.companyName,
                "phone": decrypt_safe(c.phoneEncrypted),
                "city": c.city,
                "expectedUsers": c.expectedUsers,
                "expectedAnnualValue": c.expectedAnnualValue,
                "reason": c.reason,
                "status": c.status,
                "createdAt": c.createdAt.isoformat() if c.createdAt else None,
            }
            for c in docs
        ]

    async def resolve_conflict(self, conflict_id: str, action: str, actor_id: Optional[str]) -> dict:
        cid = self._require_company_oid()
        if not PydanticObjectId.is_valid(conflict_id):
            raise AppException(400, "Invalid conflict ID")
        conflict = await ReferralConflictModel.find_one({"_id": PydanticObjectId(conflict_id), "companyId": cid})
        if not conflict or conflict.status != "open":
            raise AppException(404, "Open conflict not found")

        now = datetime.now(timezone.utc)
        if action == "keep_original":
            conflict.status = "kept_original"
            conflict.resolvedBy = PydanticObjectId(actor_id) if actor_id and PydanticObjectId.is_valid(actor_id) else None
            conflict.resolvedAt = now
            await conflict.save()
            return {"status": conflict.status}

        if action == "approve_as_new":
            with system_query():
                company = await CompanyModel.find_one({"_id": cid})
            partner = await ReferralPartnerModel.find_one({"_id": conflict.submittedByPartnerId, "deletedAt": None})
            if not company or not partner:
                raise AppException(404, "Company or submitting partner no longer exists")
            lead = await self._create_attributed_lead(
                company=company,
                partner=partner,
                channel=REFERRAL_INTAKE_CHANNEL.PARTNER_PORTAL,
                payload={
                    "fullName": conflict.contactName,
                    "companyName": conflict.companyName,
                    "phone": decrypt_safe(conflict.phoneEncrypted) or "",
                    "email": decrypt_safe(conflict.emailEncrypted),
                    "city": conflict.city,
                    "projectType": conflict.projectType,
                    "expectedUsers": conflict.expectedUsers,
                    "expectedAnnualValue": conflict.expectedAnnualValue,
                    "notes": conflict.notes,
                },
            )
            conflict.status = "approved_as_new"
            conflict.resolvedLeadId = lead.id
            conflict.resolvedBy = PydanticObjectId(actor_id) if actor_id and PydanticObjectId.is_valid(actor_id) else None
            conflict.resolvedAt = now
            await conflict.save()
            return {"status": conflict.status, "leadId": str(lead.id)}

        raise AppException(422, "Action must be 'keep_original' or 'approve_as_new'")

    # ─── Background Job: Auto-Release Expired Locks ──────────────────────────

    async def release_expired_locks_sweep(self) -> int:
        """Auto-releases expired open referral leads into each company's Open Pool."""
        now = datetime.now(timezone.utc)
        with system_query():
            expired = await LeadsModel.find({
                "deletedAt": None,
                "status": {"$nin": ["won", "closed_won", "lost", "closed_lost", "disqualified", *DELETED_STATUSES]},
                "referral.lockStatus": REFERRAL_LOCK_STATUS.LOCKED.value,
                "referral.lockExpiresAt": {"$lte": now},
            }).to_list()

            released_count = 0
            for lead in expired:
                if not lead.referral:
                    continue
                lead.referral.lockStatus = REFERRAL_LOCK_STATUS.RELEASED
                lead.referral.releasedAt = now
                lead.referral.releaseReason = "expired"
                lead.referral.claimedByUserId = None
                lead.referral.claimedAt = None
                lead.referral.partnerTimeline.append(
                    PartnerTimelineEntry(
                        at=now,
                        message="Lock window expired; lead moved to Open Pool (original partner remains recorded)",
                    )
                )
                await lead.save()
                released_count += 1
            return released_count
