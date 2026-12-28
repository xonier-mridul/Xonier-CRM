import io
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field

from app.core.config import get_setting
from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.core.rate_limiter import limiter
from app.services.contract_service import ContractService
from app.utils.custom_response import successResponse

deps = Dependencies()
service = ContractService()

router = APIRouter(
    dependencies=[
        Depends(deps.authorized),
        Depends(deps.company_active),
        Depends(deps.company_context),
        Depends(deps.feature_access(FEATURE.CRM)),
    ]
)

public_router = APIRouter()


class TemplateCreateSchema(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    category: str = Field("client_msa")
    bodyHtml: str = Field(..., min_length=5)
    defaultTermMonths: int = Field(12, ge=1, le=120)
    defaultAutoRenew: bool = True
    defaultRenewalNoticeDays: int = Field(30, ge=1, le=180)


class TemplateUpdateSchema(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    category: Optional[str] = None
    bodyHtml: Optional[str] = None
    defaultTermMonths: Optional[int] = Field(None, ge=1, le=120)
    defaultAutoRenew: Optional[bool] = None
    defaultRenewalNoticeDays: Optional[int] = Field(None, ge=1, le=180)
    isActive: Optional[bool] = None


class SignerInputSchema(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: EmailStr
    role: str = Field("client", max_length=40)


class ContractCreateSchema(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    category: str = Field("client_msa")
    templateId: Optional[str] = None
    dealId: Optional[str] = None
    quotationId: Optional[str] = None
    partnerId: Optional[str] = None
    partnerCode: Optional[str] = None
    counterpartyName: str = Field(..., min_length=1, max_length=150)
    counterpartyCompany: Optional[str] = Field(None, max_length=150)
    counterpartyEmail: Optional[EmailStr] = None
    currency: str = Field("USD", max_length=10)
    contractValue: float = Field(0, ge=0)
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    autoRenew: bool = False
    renewalNoticeDays: int = Field(30, ge=1, le=180)
    bodyHtml: Optional[str] = None
    signers: Optional[List[SignerInputSchema]] = None


class SubmitSignatureSchema(BaseModel):
    signatureType: str = Field(..., pattern="^(drawn|typed)$")
    signatureImage: Optional[str] = None
    typedName: Optional[str] = Field(None, max_length=120)
    consentAccepted: bool = False


class DeclineSignatureSchema(BaseModel):
    reason: str = Field("", max_length=500)


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


def _company_meta(request: Request):
    company = getattr(request.state, "company", None)
    return getattr(company, "id", None), getattr(company, "companyName", None) or "Company"


# ─── Templates ────────────────────────────────────────────────────────────────

@router.get("/templates")
async def list_templates(request: Request):
    cid, _ = _company_meta(request)
    return successResponse(200, "Contract templates fetched", await service.list_templates(cid))


@router.post("/templates", status_code=201)
async def create_template(request: Request, payload: TemplateCreateSchema):
    cid, _ = _company_meta(request)
    actor_id = str(request.state.user.get("_id") or request.state.user.get("id") or "")
    data = await service.create_template(cid, payload.model_dump(), actor_id=actor_id)
    return successResponse(201, "Contract template created", data)


@router.put("/templates/{template_id}")
async def update_template(request: Request, template_id: str, payload: TemplateUpdateSchema):
    cid, _ = _company_meta(request)
    data = await service.update_template(cid, template_id, payload.model_dump(exclude_none=True))
    return successResponse(200, "Contract template updated", data)


@router.delete("/templates/{template_id}")
async def delete_template(request: Request, template_id: str):
    cid, _ = _company_meta(request)
    return successResponse(200, "Contract template deleted", await service.delete_template(cid, template_id))


# ─── Contracts ────────────────────────────────────────────────────────────────

@router.get("")
async def list_contracts(
    request: Request,
    status: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    cid, _ = _company_meta(request)
    return successResponse(200, "Contracts fetched", await service.list_contracts(cid, status=status, category=category, search=search))


@router.post("", status_code=201)
async def create_contract(request: Request, payload: ContractCreateSchema):
    cid, cname = _company_meta(request)
    data = await service.create_contract(cid, cname, payload.model_dump(mode="json"), request.state.user, ip=_client_ip(request))
    return successResponse(201, "Contract created", data)


@router.post("/upload-pdf", status_code=201)
async def upload_pdf_contract(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form("client_msa"),
    counterpartyName: str = Form(...),
    counterpartyCompany: Optional[str] = Form(None),
    counterpartyEmail: str = Form(...),
    currency: str = Form("USD"),
    contractValue: float = Form(0),
    startDate: Optional[str] = Form(None),
    endDate: Optional[str] = Form(None),
    autoRenew: bool = Form(False),
):
    cid, cname = _company_meta(request)
    pdf_bytes = await file.read()
    payload = {
        "title": title,
        "category": category,
        "counterpartyName": counterpartyName,
        "counterpartyCompany": counterpartyCompany,
        "counterpartyEmail": counterpartyEmail,
        "currency": currency,
        "contractValue": contractValue,
        "startDate": startDate,
        "endDate": endDate,
        "autoRenew": autoRenew,
    }
    data = await service.create_uploaded_pdf_contract(
        cid,
        cname,
        payload,
        pdf_bytes=pdf_bytes,
        filename=file.filename or "contract.pdf",
        actor=request.state.user,
        ip=_client_ip(request),
    )
    return successResponse(201, "PDF contract uploaded", data)


@router.post("/from-quotation/{quotation_id}", status_code=201)
async def create_from_quotation(request: Request, quotation_id: str):
    cid, cname = _company_meta(request)
    data = await service.create_from_quotation(cid, cname, quotation_id, request.state.user, ip=_client_ip(request))
    return successResponse(201, "Contract created from quotation", data)


@router.post("/for-partner/{partner_id}", status_code=201)
async def create_for_partner(request: Request, partner_id: str):
    cid, cname = _company_meta(request)
    data = await service.create_for_partner(cid, cname, partner_id, request.state.user, ip=_client_ip(request))
    return successResponse(201, "Partner agreement created", data)


@router.get("/{contract_id}")
async def get_contract(request: Request, contract_id: str):
    cid, _ = _company_meta(request)
    return successResponse(200, "Contract fetched", await service.get_contract(cid, contract_id))


@router.post("/{contract_id}/send")
async def send_contract(request: Request, contract_id: str):
    cid, cname = _company_meta(request)
    origin = request.headers.get("origin") or get_setting().CLIENT_URL or "http://localhost:3000"
    data = await service.send_contract(cid, cname, contract_id, request.state.user, client_base_url=origin, ip=_client_ip(request))
    return successResponse(200, "Contract sent for e-signature", data)


@router.post("/{contract_id}/void")
async def void_contract(request: Request, contract_id: str):
    cid, _ = _company_meta(request)
    data = await service.void_contract(cid, contract_id, request.state.user, ip=_client_ip(request))
    return successResponse(200, "Contract voided", data)


@router.post("/{contract_id}/renew", status_code=201)
async def renew_contract(request: Request, contract_id: str):
    cid, cname = _company_meta(request)
    data = await service.renew_contract(cid, cname, contract_id, request.state.user, ip=_client_ip(request))
    return successResponse(201, "Renewal draft created", data)


@router.get("/{contract_id}/source-pdf")
async def preview_source_pdf(request: Request, contract_id: str):
    cid, _ = _company_meta(request)
    pdf_bytes, filename = await service.get_source_pdf_bytes(cid, contract_id)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/{contract_id}/pdf")
async def download_contract_pdf(request: Request, contract_id: str):
    cid, cname = _company_meta(request)
    pdf_bytes, filename = await service.get_pdf_bytes(cid, cname, contract_id)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ─── Public Zero-Login E-Signature Endpoints (/api/public/sign/*) ─────────────

@public_router.get("/{token}")
@limiter.limit("30/minute")
async def get_signing_session(request: Request, token: str):
    data = await service.get_public_signing_session(
        token, ip=_client_ip(request), ua=request.headers.get("user-agent")
    )
    return successResponse(200, "Signing session loaded", data)


@public_router.post("/{token}/submit")
@limiter.limit("15/minute")
async def submit_signature(request: Request, token: str, payload: SubmitSignatureSchema):
    data = await service.submit_public_signature(
        token,
        signature_type=payload.signatureType,
        signature_image=payload.signatureImage,
        typed_name=payload.typedName,
        consent_accepted=payload.consentAccepted,
        ip=_client_ip(request),
        ua=request.headers.get("user-agent"),
    )
    return successResponse(200, "Document signed electronically", data)


@public_router.post("/{token}/decline")
@limiter.limit("15/minute")
async def decline_signature(request: Request, token: str, payload: DeclineSignatureSchema):
    data = await service.decline_public_signature(token, reason=payload.reason, ip=_client_ip(request))
    return successResponse(200, "Document declined", data)


@public_router.get("/{token}/source-pdf")
@limiter.limit("30/minute")
async def preview_public_source_pdf(request: Request, token: str):
    pdf_bytes, filename = await service.get_public_source_pdf_bytes(token)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@public_router.get("/{token}/pdf")
@limiter.limit("20/minute")
async def download_public_pdf(request: Request, token: str):
    pdf_bytes, filename = await service.get_public_pdf_bytes(token)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
