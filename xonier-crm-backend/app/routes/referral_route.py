from typing import Optional
from fastapi import APIRouter, Depends, Query, Request, Response

from app.controllers.referral_controller import ReferralController
from app.core.constants import COMPANY_ADMIN_CODE, SUPER_ADMIN_CODE
from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.core.rate_limiter import limiter
from app.schemas.referral_schema import (
    CommissionPlanCreateSchema,
    CommissionPlanUpdateSchema,
    CompanyFeatureOverridePayload,
    PartnerApproveSchema,
    PartnerCreateByAdminSchema,
    PartnerLoginSchema,
    PartnerProfileUpdateSchema,
    PartnerRejectSchema,
    PartnerAdminUpdateSchema,
    PublicPartnerApplySchema,
    ReferralSettingsUpdateSchema,
)
from app.utils.custom_response import successResponse

dependencies = Dependencies()
controller = ReferralController()

admin_router = APIRouter()
partner_router = APIRouter()
public_router = APIRouter()


def _referral_permissions(perms: list[str]):
    check = dependencies.permissions(perms)

    async def checking(request: Request):
        user = getattr(request.state, "user", None) or {}
        roles = user.get("userRole") or []
        if any(role.get("code") in {SUPER_ADMIN_CODE, COMPANY_ADMIN_CODE} for role in roles):
            return
        await check(request)

    return checking


def _crm_guards(*perms: str):
    return [
        Depends(dependencies.authorized),
        Depends(dependencies.company_active),
        Depends(dependencies.company_context),
        Depends(dependencies.feature_access(FEATURE.REFERRAL.value)),
        Depends(_referral_permissions(list(perms))),
    ]


def _public_rate_key(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")
    slug = request.path_params.get("company_slug", "global")
    return f"ref:{slug}:{ip}"


# ─── Super Admin: Company Add-On Entitlement Override ────────────────────────

@admin_router.patch(
    "/companies/{company_id}/feature-override",
    status_code=200,
    dependencies=[
        Depends(dependencies.authorized),
        Depends(dependencies.onlyForAdmin),
        Depends(dependencies.company_context),
    ],
)
async def set_company_feature_override(
    request: Request,
    company_id: str,
    payload: CompanyFeatureOverridePayload,
):
    return await controller.set_company_feature_override(
        request,
        company_id,
        payload.model_dump(mode="json"),
    )


# ─── Company Admin: Program Settings ─────────────────────────────────────────

@admin_router.get("/settings", status_code=200, dependencies=_crm_guards("referral:read"))
async def get_settings(request: Request):
    return await controller.get_settings(request)


@admin_router.put("/settings", status_code=200, dependencies=_crm_guards("referral:settings"))
async def update_settings(request: Request, payload: ReferralSettingsUpdateSchema):
    return await controller.update_settings(request, payload.model_dump(mode="json", exclude_unset=True))


# ─── Company Admin: Commission Plans ─────────────────────────────────────────

@admin_router.get("/commission-plans", status_code=200, dependencies=_crm_guards("referral:read"))
async def list_commission_plans(request: Request):
    return await controller.list_commission_plans(request)


@admin_router.post("/commission-plans", status_code=201, dependencies=_crm_guards("referral:settings"))
async def create_commission_plan(request: Request, payload: CommissionPlanCreateSchema):
    return await controller.create_commission_plan(request, payload.model_dump(mode="json"))


@admin_router.put("/commission-plans/{plan_id}", status_code=200, dependencies=_crm_guards("referral:settings"))
async def update_commission_plan(request: Request, plan_id: str, payload: CommissionPlanUpdateSchema):
    return await controller.update_commission_plan(request, plan_id, payload.model_dump(mode="json", exclude_unset=True))


# ─── Company Admin: Partner Directory & Approval ─────────────────────────────

@admin_router.get("/partners", status_code=200, dependencies=_crm_guards("referral:read"))
async def list_partners(
    request: Request,
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    return await controller.list_partners(request, status=status, search=search)


@admin_router.post("/partners", status_code=201, dependencies=_crm_guards("referral:manage"))
async def create_partner(request: Request, payload: PartnerCreateByAdminSchema):
    return await controller.create_partner(request, payload.model_dump(mode="json"))


@admin_router.post("/partners/{partner_id}/approve", status_code=200, dependencies=_crm_guards("referral:manage"))
async def approve_partner(request: Request, partner_id: str, payload: PartnerApproveSchema):
    return await controller.approve_partner(request, partner_id, payload.model_dump(mode="json", exclude_unset=True))


@admin_router.post("/partners/{partner_id}/reject", status_code=200, dependencies=_crm_guards("referral:manage"))
async def reject_partner(request: Request, partner_id: str, payload: PartnerRejectSchema):
    return await controller.reject_partner(request, partner_id, payload.model_dump(mode="json"))


@admin_router.patch("/partners/{partner_id}", status_code=200, dependencies=_crm_guards("referral:manage"))
async def update_partner(request: Request, partner_id: str, payload: PartnerAdminUpdateSchema):
    return await controller.update_partner(request, partner_id, payload.model_dump(mode="json", exclude_unset=True))


# ─── Public: Branded Partner Onboarding (/api/public/referral/*) ─────────────

@public_router.get("/join/{company_slug}/config", status_code=200)
@limiter.limit("30/minute", key_func=_public_rate_key)
async def public_join_config(request: Request, company_slug: str):
    return await controller.public_join_config(request, company_slug)


@public_router.post("/join/{company_slug}/apply", status_code=201)
@limiter.limit("10/minute", key_func=_public_rate_key)
async def public_apply_partner(request: Request, company_slug: str, payload: PublicPartnerApplySchema):
    if payload.hp:
        return successResponse(201, "Partner application submitted", {"status": "pending"})
    return await controller.public_apply_partner(
        request,
        company_slug,
        payload.model_dump(mode="json", exclude={"hp"}),
    )


# ─── Isolated External Partner Portal (/api/partner/*) ───────────────────────

@partner_router.post("/auth/login", status_code=200)
@limiter.limit("15/minute")
async def partner_login(request: Request, response: Response, payload: PartnerLoginSchema):
    return await controller.partner_login(request, response, payload.model_dump(mode="json"))


@partner_router.post("/auth/refresh", status_code=200)
async def partner_refresh(request: Request, response: Response):
    return await controller.partner_refresh(request, response)


@partner_router.post("/auth/logout", status_code=200, dependencies=[Depends(dependencies.partner_authorized)])
async def partner_logout(request: Request, response: Response):
    return await controller.partner_logout(request, response)


@partner_router.get("/me", status_code=200, dependencies=[Depends(dependencies.partner_authorized)])
async def partner_me(request: Request):
    return await controller.partner_me(request)


@partner_router.patch("/profile", status_code=200, dependencies=[Depends(dependencies.partner_authorized)])
async def partner_update_profile(request: Request, payload: PartnerProfileUpdateSchema):
    return await controller.partner_update_profile(request, payload.model_dump(mode="json", exclude_unset=True))
