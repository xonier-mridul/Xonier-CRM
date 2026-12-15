"""Isolated authentication and portal profile service for external Referral Partners."""
from datetime import datetime, timezone
from typing import Optional
from beanie import PydanticObjectId
from fastapi import Response

from app.core.constants import JWT_OPTIONS
from app.core.dependencies import Dependencies
from app.core.enums import COMPANY_STATUS, FEATURE, PARTNER_STATUS
from app.core.security import hash_value
from app.core.tenant import current_company, system_query
from app.db.models.commission_plan_model import CommissionPlanModel
from app.db.models.company_model import CompanyModel
from app.db.models.referral_partner_model import PartnerNotificationPrefs, ReferralPartnerModel
from app.services.referral_program_service import (
    ReferralProgramService,
    _validate_strong_password,
    build_kyc_vault,
    serialize_partner_safe,
    serialize_plan,
)
from app.utils.custom_exception import AppException
from app.utils.manage_tokens import verify_refresh_token


PARTNER_ACCESS_COOKIE = "partnerAccessToken"
PARTNER_REFRESH_COOKIE = "partnerRefreshToken"


class PartnerAuthService:
    def __init__(self):
        self.dependencies = Dependencies()
        self.program_service = ReferralProgramService()

    async def login(self, payload: dict, response: Response) -> dict:
        email_hash = hash_value(payload["email"].strip().lower())
        company_slug = (payload.get("companySlug") or "").strip().lower() or None

        with system_query():
            if company_slug:
                company = await CompanyModel.find_one({
                    "slug": company_slug,
                    "deletedAt": None,
                })
                if not company:
                    raise AppException(401, "Invalid workspace or credentials")
                partners = await ReferralPartnerModel.find({
                    "companyId": company.id,
                    "emailHash": email_hash,
                    "deletedAt": None,
                }).to_list()
            else:
                partners = await ReferralPartnerModel.find({
                    "emailHash": email_hash,
                    "deletedAt": None,
                }).to_list()

            if not partners:
                raise AppException(401, "Invalid email or password")

            if len(partners) > 1 and not company_slug:
                raise AppException(
                    400,
                    "This email belongs to multiple partner portals. Please specify the company workspace slug.",
                )

            partner = partners[0]
            if not partner.compare_password(payload["password"]):
                raise AppException(401, "Invalid email or password")

            if partner.status == PARTNER_STATUS.PENDING:
                raise AppException(403, "Your partner application is pending admin approval")
            if partner.status != PARTNER_STATUS.ACTIVE:
                raise AppException(403, f"Your partner account is currently '{partner.status.value}'")

            company = await CompanyModel.find_one({"_id": partner.companyId, "deletedAt": None})
            if not company or company.status != COMPANY_STATUS.ACTIVE:
                raise AppException(403, "This company's partner portal is currently unavailable")

            # Verify tenant still has referral:feature enabled
            await self.dependencies.resolve_company_feature(company.id, FEATURE.REFERRAL.value)

            access_token = partner.generate_access_token()
            refresh_token = partner.generate_refresh_token()
            partner.refreshTokenHash = hash_value(refresh_token)
            partner.lastLoginAt = datetime.now(timezone.utc)
            await partner.save()

            plan_doc = None
            if partner.commissionPlanId:
                plan_doc = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId, "deletedAt": None})

        response.set_cookie(key=PARTNER_ACCESS_COOKIE, value=access_token, **JWT_OPTIONS)
        response.set_cookie(key=PARTNER_REFRESH_COOKIE, value=refresh_token, **JWT_OPTIONS)

        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "partner": serialize_partner_safe(partner, plan_doc.name if plan_doc else None),
            "company": {
                "id": str(company.id),
                "companyName": company.companyName,
                "slug": company.slug,
                "currency": company.currency or "USD",
                "country": company.country.value if company.country else None,
            },
        }

    async def refresh(self, raw_refresh_token: Optional[str], response: Response) -> dict:
        if not raw_refresh_token:
            raise AppException(401, "Partner refresh token missing")

        payload = verify_refresh_token(raw_refresh_token)
        if not payload or payload.get("scope") != "partner":
            raise AppException(401, "Invalid partner refresh token")

        partner_id = payload.get("_id")
        company_id = payload.get("companyId")
        if not partner_id or not company_id:
            raise AppException(401, "Malformed partner refresh token")

        with system_query():
            partner = await ReferralPartnerModel.find_one({
                "_id": PydanticObjectId(partner_id),
                "companyId": PydanticObjectId(company_id),
                "deletedAt": None,
            })
            if not partner or partner.status != PARTNER_STATUS.ACTIVE:
                raise AppException(401, "Partner session is no longer valid")
            if not partner.refreshTokenHash or partner.refreshTokenHash != hash_value(raw_refresh_token):
                raise AppException(401, "Partner refresh token has been revoked")

            await self.dependencies.resolve_company_feature(PydanticObjectId(company_id), FEATURE.REFERRAL.value)

            access_token = partner.generate_access_token()
            new_refresh = partner.generate_refresh_token()
            partner.refreshTokenHash = hash_value(new_refresh)
            await partner.save()

        response.set_cookie(key=PARTNER_ACCESS_COOKIE, value=access_token, **JWT_OPTIONS)
        response.set_cookie(key=PARTNER_REFRESH_COOKIE, value=new_refresh, **JWT_OPTIONS)

        return {
            "accessToken": access_token,
            "refreshToken": new_refresh,
        }

    async def logout(self, partner: ReferralPartnerModel, response: Response) -> dict:
        partner.refreshTokenHash = None
        await partner.save()
        response.delete_cookie(key=PARTNER_ACCESS_COOKIE, **JWT_OPTIONS)
        response.delete_cookie(key=PARTNER_REFRESH_COOKIE, **JWT_OPTIONS)
        return {"loggedOut": True}

    async def get_me(self, partner: ReferralPartnerModel, company: CompanyModel) -> dict:
        plan_doc = None
        if partner.commissionPlanId:
            plan_doc = await CommissionPlanModel.find_one({"_id": partner.commissionPlanId, "deletedAt": None})
        settings = await self.program_service.get_or_create_settings(company)
        return {
            "partner": serialize_partner_safe(partner, plan_doc.name if plan_doc else None),
            "commissionPlan": serialize_plan(plan_doc) if plan_doc else None,
            "company": {
                "id": str(company.id),
                "companyName": company.companyName,
                "slug": company.slug,
                "currency": company.currency or "USD",
                "country": company.country.value if company.country else None,
            },
            "program": {
                "lockPeriodMonths": settings.lockPeriodMonths,
                "tiers": [t.model_dump(mode="json") for t in (settings.tiers or [])],
                "kycConfig": settings.kycConfig.model_dump(mode="json"),
            },
        }

    async def update_profile(self, partner: ReferralPartnerModel, company: CompanyModel, payload: dict) -> dict:
        for field in ("fullName", "organizationName", "city", "country", "website"):
            if field in payload and payload[field] is not None:
                setattr(partner, field, payload[field])

        if payload.get("notificationPrefs") is not None:
            partner.notificationPrefs = PartnerNotificationPrefs(**payload["notificationPrefs"])

        if payload.get("kyc") is not None:
            partner.kyc = build_kyc_vault(
                payload["kyc"],
                default_country=partner.country or (company.country.value if company.country else None),
                existing=partner.kyc,
            )

        await partner.save()
        return await self.get_me(partner, company)

    async def change_password(self, partner: ReferralPartnerModel, payload: dict) -> dict:
        current_pw = payload.get("currentPassword") or ""
        new_pw = payload.get("newPassword") or ""
        confirm_pw = payload.get("confirmNewPassword") or ""

        if not partner.compare_password(current_pw):
            raise AppException(400, "Current password is incorrect")
        if new_pw != confirm_pw:
            raise AppException(422, "New password and confirm password do not match")
        if current_pw == new_pw:
            raise AppException(422, "New password must be different from your current password")

        _validate_strong_password(new_pw)
        partner.set_password(new_pw)
        await partner.save()
        return {"passwordUpdated": True}
