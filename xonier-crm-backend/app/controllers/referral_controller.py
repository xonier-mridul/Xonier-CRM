from typing import Optional
from fastapi import Request, Response

from app.services.partner_auth_service import PARTNER_REFRESH_COOKIE, PartnerAuthService
from app.services.referral_program_service import ReferralProgramService
from app.utils.custom_response import successResponse


def _actor_id(request: Request) -> Optional[str]:
    user = getattr(request.state, "user", None)
    if isinstance(user, dict):
        return str(user.get("id") or user.get("_id") or "") or None
    return None


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


class ReferralController:
    def __init__(self):
        self.program_service = ReferralProgramService()
        self.partner_auth_service = PartnerAuthService()

    # ─── Company Admin: Settings ──────────────────────────────────────────────

    async def get_settings(self, request: Request):
        data = await self.program_service.get_settings_payload(getattr(request.state, "company", None))
        return successResponse(200, "Referral program settings fetched", data)

    async def update_settings(self, request: Request, payload: dict):
        data = await self.program_service.update_settings(payload, _actor_id(request))
        return successResponse(200, "Referral program settings updated", data)

    # ─── Company Admin: Commission Plans ──────────────────────────────────────

    async def list_commission_plans(self, request: Request):
        data = await self.program_service.list_commission_plans()
        return successResponse(200, "Commission plans fetched", data)

    async def create_commission_plan(self, request: Request, payload: dict):
        data = await self.program_service.create_commission_plan(payload, _actor_id(request))
        return successResponse(201, "Commission plan created", data)

    async def update_commission_plan(self, request: Request, plan_id: str, payload: dict):
        data = await self.program_service.update_commission_plan(plan_id, payload, _actor_id(request))
        return successResponse(200, "Commission plan updated", data)

    # ─── Company Admin: Partners ──────────────────────────────────────────────

    async def list_partners(self, request: Request, status: Optional[str] = None, search: Optional[str] = None):
        data = await self.program_service.list_partners(status_filter=status, search=search)
        return successResponse(200, "Partners fetched", data)

    async def create_partner(self, request: Request, payload: dict):
        data = await self.program_service.create_partner_by_admin(payload, _actor_id(request))
        return successResponse(201, "Partner created", data)

    async def approve_partner(self, request: Request, partner_id: str, payload: dict):
        data = await self.program_service.approve_partner(partner_id, payload, _actor_id(request))
        return successResponse(200, "Partner approved", data)

    async def reject_partner(self, request: Request, partner_id: str, payload: dict):
        data = await self.program_service.reject_partner(partner_id, payload.get("reason"), _actor_id(request))
        return successResponse(200, "Partner application rejected", data)

    async def update_partner(self, request: Request, partner_id: str, payload: dict):
        data = await self.program_service.update_partner_by_admin(partner_id, payload, _actor_id(request))
        return successResponse(200, "Partner updated", data)

    # ─── Super Admin: Company Add-On Override ─────────────────────────────────

    async def set_company_feature_override(self, request: Request, company_id: str, payload: dict):
        data = await self.program_service.set_company_feature_override(company_id, payload)
        return successResponse(200, "Company feature entitlement override updated", data)

    # ─── Public: Partner Onboarding ───────────────────────────────────────────

    async def public_join_config(self, request: Request, company_slug: str):
        data = await self.program_service.get_public_join_config(company_slug)
        return successResponse(200, "Partner program configuration fetched", data)

    async def public_apply_partner(self, request: Request, company_slug: str, payload: dict):
        data = await self.program_service.apply_public_partner(company_slug, payload, _client_ip(request))
        return successResponse(201, "Partner application submitted", data)

    # ─── Partner Portal: Isolated Auth & Profile ──────────────────────────────

    async def partner_login(self, request: Request, response: Response, payload: dict):
        data = await self.partner_auth_service.login(payload, response)
        return successResponse(200, "Partner login successful", data, include_session_tokens=True)

    async def partner_refresh(self, request: Request, response: Response):
        token = request.cookies.get(PARTNER_REFRESH_COOKIE)
        if not token:
            try:
                body = await request.json()
                token = body.get("refreshToken")
            except Exception:
                token = None
        data = await self.partner_auth_service.refresh(token, response)
        return successResponse(200, "Partner session refreshed", data, include_session_tokens=True)

    async def partner_logout(self, request: Request, response: Response):
        data = await self.partner_auth_service.logout(request.state.partner, response)
        return successResponse(200, "Partner logged out", data)

    async def partner_me(self, request: Request):
        data = await self.partner_auth_service.get_me(request.state.partner, request.state.company)
        return successResponse(200, "Partner profile fetched", data)

    async def partner_update_profile(self, request: Request, payload: dict):
        data = await self.partner_auth_service.update_profile(request.state.partner, request.state.company, payload)
        return successResponse(200, "Partner profile updated", data)
