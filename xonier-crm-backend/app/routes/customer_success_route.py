from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.services.customer_success_service import CustomerSuccessService
from app.utils.custom_response import successResponse

deps = Dependencies()
service = CustomerSuccessService()

router = APIRouter(
    dependencies=[
        Depends(deps.authorized),
        Depends(deps.company_active),
        Depends(deps.company_context),
        Depends(deps.feature_access(FEATURE.CRM)),
    ]
)


class AccountCreateSchema(BaseModel):
    clientName: str = Field(..., min_length=1, max_length=150)
    clientCompany: Optional[str] = Field(None, max_length=150)
    clientEmail: Optional[str] = Field(None, max_length=150)
    csmName: Optional[str] = Field(None, max_length=120)
    tier: str = Field("growth")
    subscriptionId: Optional[str] = None
    mrr: float = Field(0, ge=0)
    currency: str = Field("USD", max_length=10)
    sentiment: str = Field("promoter")
    openEscalations: int = Field(0, ge=0)


class ChecklistToggleSchema(BaseModel):
    done: bool


class ChecklistAddSchema(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)


class CheckinSchema(BaseModel):
    sentiment: str = Field("neutral")
    summary: str = Field(..., min_length=2, max_length=1000)
    openEscalations: Optional[int] = Field(None, ge=0)


def _company_id(request: Request):
    company = getattr(request.state, "company", None)
    return getattr(company, "id", None)


@router.get("")
async def list_accounts(
    request: Request,
    risk: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    data = await service.list_accounts(_company_id(request), risk=risk, search=search)
    return successResponse(200, "Customer success accounts fetched", data)


@router.post("", status_code=201)
async def create_account(request: Request, payload: AccountCreateSchema):
    data = await service.create_account(_company_id(request), payload.model_dump(), request.state.user)
    return successResponse(201, "Customer success account created", data)


@router.post("/from-subscription/{subscription_id}", status_code=201)
async def create_from_subscription(request: Request, subscription_id: str):
    data = await service.create_from_subscription(_company_id(request), subscription_id, request.state.user)
    return successResponse(201, "Account imported from subscription", data)


@router.patch("/{account_id}/checklist/{item_id}")
async def toggle_checklist(request: Request, account_id: str, item_id: str, payload: ChecklistToggleSchema):
    data = await service.toggle_checklist_item(_company_id(request), account_id, item_id, payload.done)
    return successResponse(200, "Checklist updated", data)


@router.post("/{account_id}/checklist", status_code=201)
async def add_checklist(request: Request, account_id: str, payload: ChecklistAddSchema):
    data = await service.add_checklist_item(_company_id(request), account_id, payload.title)
    return successResponse(201, "Checklist item added", data)


@router.post("/{account_id}/checkins", status_code=201)
async def log_checkin(request: Request, account_id: str, payload: CheckinSchema):
    data = await service.log_checkin(_company_id(request), account_id, payload.model_dump(exclude_none=True), request.state.user)
    return successResponse(201, "Check-in logged", data)


@router.delete("/{account_id}")
async def delete_account(request: Request, account_id: str):
    return successResponse(200, "Account deleted", await service.delete_account(_company_id(request), account_id))
