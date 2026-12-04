from datetime import date

from fastapi import APIRouter, Depends, Query, Request

from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.services.crm_reports_service import METRICS, crm_report
from app.utils.custom_exception import AppException

deps = Dependencies()
router = APIRouter(dependencies=[
    Depends(deps.authorized), Depends(deps.company_active), Depends(deps.company_context),
    Depends(deps.feature_access(FEATURE.CRM)),
    Depends(deps.permissions(["lead:read", "deal:read", "quote:read"])),
])


@router.get("")
async def report(
    request: Request,
    start: date | None = None,
    end: date | None = None,
    department: str | None = Query(None, max_length=24),
    member: str | None = Query(None, max_length=24),
    detail: str | None = Query(None, max_length=30),
    engagementStatus: str | None = Query(None, max_length=40),
    leadStage: str | None = Query(None, max_length=60),
    page: int = Query(1, ge=1),
    campaign: bool = False,
    unassignedOwner: bool = False,
):
    if detail and detail not in METRICS:
        raise AppException(422, "Select an available metric")
    access = {}
    for resource in ("lead", "deal", "quote", "user", "invoice", "enquiry"):
        try:
            await deps.permissions([f"{resource}:read"])(request)
        except AppException as exc:
            if exc.status_code != 403:
                raise
            access[resource] = False
        else:
            access[resource] = True
    company = getattr(request.state, "company", None)
    return {"data": await crm_report(
        request.state.user, access, getattr(company, "timezone", None),
        getattr(company, "currency", None) or "USD", start, end, department, member, detail, page, campaign, unassignedOwner,
        engagement_status=engagementStatus, lead_stage=leadStage,
    )}
