import io
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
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
    createInvoice: bool = True


class PlanChangeSchema(BaseModel):
    planName: Optional[str] = Field(None, max_length=200)
    billingCycle: Optional[str] = None
    recurringAmount: float = Field(..., ge=0)
    note: Optional[str] = Field(None, max_length=500)


class NoteSchema(BaseModel):
    note: str = Field(..., min_length=1, max_length=1000)


class RenewSchema(BaseModel):
    termMonths: Optional[int] = Field(None, ge=1, le=120)
    recurringAmount: Optional[float] = Field(None, ge=0)


class StatusUpdateSchema(BaseModel):
    status: str
    churnReason: Optional[str] = Field(None, max_length=300)


def _company_meta(request: Request):
    company = getattr(request.state, "company", None)
    return getattr(company, "id", None), getattr(company, "companyName", None) or "Company"


@router.get("")
async def list_subscriptions(
    request: Request,
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    renewalWindowDays: Optional[int] = Query(None, ge=1, le=365),
):
    cid, _ = _company_meta(request)
    data = await service.list_subscriptions(
        cid,
        status=status,
        search=search,
        renewal_window_days=renewalWindowDays,
    )
    return successResponse(200, "Subscriptions fetched", data)


@router.get("/export/csv")
async def export_subscriptions_csv(request: Request):
    cid, _ = _company_meta(request)
    csv_text = await service.export_csv(cid)
    return StreamingResponse(
        io.BytesIO(csv_text.encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="subscriptions-renewals.csv"'},
    )


@router.post("", status_code=201)
async def create_subscription(request: Request, payload: SubscriptionCreateSchema):
    cid, _ = _company_meta(request)
    data = await service.create_subscription(cid, payload.model_dump(), request.state.user)
    return successResponse(201, "Subscription created", data)


@router.post("/from-contract/{contract_id}", status_code=201)
async def create_from_contract(request: Request, contract_id: str):
    cid, _ = _company_meta(request)
    data = await service.create_from_contract(cid, contract_id, request.state.user)
    return successResponse(201, "Subscription created from contract", data)


@router.get("/{subscription_id}")
async def get_subscription(request: Request, subscription_id: str):
    cid, _ = _company_meta(request)
    data = await service.get_subscription(cid, subscription_id)
    return successResponse(200, "Subscription fetched", data)


@router.post("/{subscription_id}/bill")
async def record_billing(request: Request, subscription_id: str, payload: BillingCycleSchema):
    cid, _ = _company_meta(request)
    data = await service.record_billing_cycle(
        cid, subscription_id, payload.model_dump(exclude_none=True), request.state.user
    )
    return successResponse(200, "Billing cycle recorded", data)


@router.post("/{subscription_id}/change-plan")
async def change_plan(request: Request, subscription_id: str, payload: PlanChangeSchema):
    cid, _ = _company_meta(request)
    data = await service.change_plan(
        cid, subscription_id, payload.model_dump(exclude_none=True), request.state.user
    )
    return successResponse(200, "Subscription plan updated", data)


@router.post("/{subscription_id}/notes")
async def add_note(request: Request, subscription_id: str, payload: NoteSchema):
    cid, _ = _company_meta(request)
    data = await service.add_note(cid, subscription_id, payload.note, request.state.user)
    return successResponse(200, "Renewal note added", data)


@router.post("/{subscription_id}/send-reminder")
async def send_reminder(request: Request, subscription_id: str):
    cid, cname = _company_meta(request)
    data = await service.send_renewal_reminder(cid, cname, subscription_id, request.state.user)
    return successResponse(200, "Renewal reminder processed", data)


@router.post("/{subscription_id}/renew")
async def renew_subscription(request: Request, subscription_id: str, payload: RenewSchema):
    cid, _ = _company_meta(request)
    data = await service.renew_subscription(
        cid, subscription_id, payload.model_dump(exclude_none=True), request.state.user
    )
    return successResponse(200, "Subscription renewed", data)


@router.patch("/{subscription_id}/status")
async def update_status(request: Request, subscription_id: str, payload: StatusUpdateSchema):
    cid, _ = _company_meta(request)
    data = await service.update_status(
        cid, subscription_id, payload.status, payload.churnReason, request.state.user
    )
    return successResponse(200, "Subscription status updated", data)


@router.delete("/{subscription_id}")
async def delete_subscription(request: Request, subscription_id: str):
    cid, _ = _company_meta(request)
    data = await service.delete_subscription(cid, subscription_id)
    return successResponse(200, "Subscription deleted", data)
