from datetime import date
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.services.crm_reports_service import can_access_reports
from app.services.sales_kpa_service import (
    get_kpa_dashboard,
    get_kpa_settings,
    get_my_kpa,
    save_kpa_settings,
)
from app.utils.custom_exception import AppException
from app.utils.custom_response import successResponse

deps = Dependencies()
router = APIRouter(
    dependencies=[
        Depends(deps.authorized),
        Depends(deps.company_active),
        Depends(deps.company_context),
        Depends(deps.feature_access(FEATURE.CRM)),
    ]
)


class DailyTargetsSchema(BaseModel):
    calls: int = Field(60, ge=0, le=2000)
    connectedCalls: int = Field(20, ge=0, le=1000)
    talkTimeMinutes: int = Field(90, ge=0, le=1440)
    meaningfulCalls: int = Field(6, ge=0, le=500)
    followUps: int = Field(10, ge=0, le=500)


class KpaWeightsSchema(BaseModel):
    talkTime: int = Field(35, ge=0, le=100)
    connectedCalls: int = Field(20, ge=0, le=100)
    calls: int = Field(15, ge=0, le=100)
    meaningfulCalls: int = Field(15, ge=0, le=100)
    followUps: int = Field(15, ge=0, le=100)


class MonthlyKraTargetsSchema(BaseModel):
    revenue: float = Field(500000, ge=0)
    wonDeals: int = Field(5, ge=0, le=1000)
    demosConducted: int = Field(12, ge=0, le=1000)
    proposalsShared: int = Field(15, ge=0, le=1000)


class KraWeightsSchema(BaseModel):
    revenue: int = Field(50, ge=0, le=100)
    wonDeals: int = Field(25, ge=0, le=100)
    demosConducted: int = Field(15, ge=0, le=100)
    proposalsShared: int = Field(10, ge=0, le=100)


class SaveSalesKpaSettingsSchema(BaseModel):
    dailyTargets: Optional[DailyTargetsSchema] = None
    weights: Optional[KpaWeightsSchema] = None
    monthlyKraTargets: Optional[MonthlyKraTargetsSchema] = None
    kraWeights: Optional[KraWeightsSchema] = None
    workingDaysPerWeek: Optional[int] = Field(None, ge=1, le=7)
    enabledDepartmentIds: Optional[List[str]] = None
    agentOverrides: Optional[Dict[str, Optional[Dict[str, int]]]] = None
    agentKraOverrides: Optional[Dict[str, Optional[Dict[str, float]]]] = None


def _require_report_authority(request: Request):
    user = request.state.user
    if not can_access_reports(user.get("userRole") or []):
        raise AppException(403, "Only Admins and Sales Managers can access team KPA controls")


@router.get("/settings")
async def read_kpa_settings(request: Request):
    _require_report_authority(request)
    company = getattr(request.state, "company", None)
    data = await get_kpa_settings(getattr(company, "id", None))
    return successResponse(200, "Sales KPA settings fetched", data)


@router.put("/settings")
async def update_kpa_settings(request: Request, payload: SaveSalesKpaSettingsSchema):
    _require_report_authority(request)
    company = getattr(request.state, "company", None)
    actor = request.state.user
    data = await save_kpa_settings(
        getattr(company, "id", None),
        payload.model_dump(exclude_none=True),
        actor_id=str(actor.get("_id") or actor.get("id") or ""),
    )
    return successResponse(200, "Sales KPA settings updated", data)


@router.get("/dashboard")
async def kpa_dashboard(
    request: Request,
    period: str = Query("daily", pattern="^(daily|weekly|monthly)$"),
    targetDate: Optional[date] = None,
    department: Optional[str] = Query(None, max_length=24),
):
    _require_report_authority(request)
    company = getattr(request.state, "company", None)
    data = await get_kpa_dashboard(
        getattr(company, "id", None),
        getattr(company, "timezone", None),
        period=period,
        ref_date=targetDate,
        department_id=department,
        currency=getattr(company, "currency", None) or "USD",
    )
    return successResponse(200, "Sales KPA dashboard fetched", data)


@router.get("/me")
async def my_kpa(
    request: Request,
    period: str = Query("daily", pattern="^(daily|weekly|monthly)$"),
):
    company = getattr(request.state, "company", None)
    data = await get_my_kpa(
        getattr(company, "id", None),
        request.state.user,
        getattr(company, "timezone", None),
        period=period,
    )
    return successResponse(200, "Agent KPA fetched", data)
