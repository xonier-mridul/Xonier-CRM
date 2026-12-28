from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.services.client_subscription_service import ClientSubscriptionService
from app.utils.custom_response import successResponse

deps = Dependencies()
service = ClientSubscriptionService()

router = APIRouter(
    dependencies=[
        Depends(deps.authorized),
        Depends(deps.company_active),
        Depends(deps.company_context),
        Depends(deps.feature_access(FEATURE.CRM)),
    ]
)


class SubscriptionCreateSchema(BaseModel):
    clientName: str = Field(..., min_length=1, max_length=150)
    clientCompany: Optional[str] = Field(None, max_length=150)
    clientEmail: Optional[str] = Field(None, max_length=150)
    planName: str = Field(..., min_length=1, max_length=200)
    contractId: Optional[str] = None
    dealId: Optional[str] = None
    currency: str = Field("USD", max_length=10)
    billingCycle: str = Field("monthly")
    recurringAmount: float = Field(..., ge=0)
    termMonths: int = Field(12, ge=1, le=120)
    startDate: Optional[str] = None
    nextBillingDate: Optional[str] = None
    endDate: Optional[str] = None
    autoRenew: bool = True
    renewalNoticeDays: int = Field(30, ge=1, le=180)
    notes: Optional[str] = Field(None, max_length=1000)


class BillingCycleSchema(BaseModel):
    amount: Optional[float] = Field(None, ge=0)
    invoiceRef: Optional[str] = Field(None, max_length=100)
    status: str = Field("invoiced")


class RenewSchema(BaseModel):
    termMonths: Optional[int] = Field(None, ge=1, le=120)
    recurringAmount: Optional[float] = Field(None, ge=0)


class StatusUpdateSchema(BaseModel):
    status: str
    churnReason: Optional[str] = Field(None, max_length=300)


def _company_id(request: Request):
    company = getattr(request.state, "company", None)
    return getattr(company, "id", None)


@router.get("")
async def list_subscriptions(
    request: Request,
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    renewalWindowDays: Optional[int] = Query(None, ge=1, le=365),
):
    data = await service.list_subscriptions(
        _company_id(request),
        status=status,
        search=search,
        renewal_window_days=renewalWindowDays,
    )
    return successResponse(200, "Subscriptions fetched", data)


@router.post("", status_code=201)
async def create_subscription(request: Request, payload: SubscriptionCreateSchema):
    data = await service.create_subscription(_company_id(request), payload.model_dump(), request.state.user)
    return successResponse(201, "Subscription created", data)


@router.post("/from-contract/{contract_id}", status_code=201)
async def create_from_contract(request: Request, contract_id: str):
    data = await service.create_from_contract(_company_id(request), contract_id, request.state.user)
    return successResponse(201, "Subscription created from contract", data)


@router.post("/{subscription_id}/bill")
async def record_billing(request: Request, subscription_id: str, payload: BillingCycleSchema):
    data = await service.record_billing_cycle(
        _company_id(request), subscription_id, payload.model_dump(exclude_none=True), request.state.user
    )
    return successResponse(200, "Billing cycle recorded", data)


@router.post("/{subscription_id}/renew")
async def renew_subscription(request: Request, subscription_id: str, payload: RenewSchema):
    data = await service.renew_subscription(
        _company_id(request), subscription_id, payload.model_dump(exclude_none=True), request.state.user
    )
    return successResponse(200, "Subscription renewed", data)


@router.patch("/{subscription_id}/status")
async def update_status(request: Request, subscription_id: str, payload: StatusUpdateSchema):
    data = await service.update_status(
        _company_id(request), subscription_id, payload.status, payload.churnReason, request.state.user
    )
    return successResponse(200, "Subscription status updated", data)


@router.delete("/{subscription_id}")
async def delete_subscription(request: Request, subscription_id: str):
    data = await service.delete_subscription(_company_id(request), subscription_id)
    return successResponse(200, "Subscription deleted", data)
