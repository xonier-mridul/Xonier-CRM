# app/routers/company_router.py
from fastapi import APIRouter, Depends, Request, Query, File, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional
from app.schemas.company_schema import (
    CompanyCreateSchema,
    CompanySelfRegisterSchema,
    CompanyUpdateSchema,
    CompanyFilterSchema,
    VerifyCompanyOtpSchema,
    ResendOtpSchema,
    CompanyUserFilterSchema,
    CompanySettingsUpdateSchema,
    CompanyDataDeleteSchema,
)
from app.core.enums import COMPANY_STATUS, COUNTRY_CODE, NUMBER_OF_EMPLOYEES
from app.core.dependencies import Dependencies
from app.controllers.company_controller import CompanyController
from app.services.company_project_headers_service import ProjectFieldHeadersService
from app.utils.custom_response import successResponse

router = APIRouter()
dependencies = Dependencies()
controller = CompanyController()
project_headers_service = ProjectFieldHeadersService()


class ProjectFieldHeadersSchema(BaseModel):
    projectFieldHeaders: Optional[Dict[str, Dict[str, str]]] = None
    projectFieldConfigs: Optional[Dict[str, Any]] = None
    customProjectTypes: Optional[List[str]] = None

admin_only = [
    Depends(dependencies.authorized),
    Depends(dependencies.onlyForAdmin),
    Depends(dependencies.company_context),
]

authorized = [
    Depends(dependencies.authorized),
    Depends(dependencies.company_active),
    Depends(dependencies.company_context),
]
public = []


@router.post("/register", status_code=201, dependencies=public)
async def self_register(request: Request, payload: CompanySelfRegisterSchema):
    return await controller.self_register(request=request, payload=payload)


@router.post("/verify-otp", dependencies=public)
async def verify_otp(request: Request, payload: VerifyCompanyOtpSchema):
    return await controller.verify_otp(request=request, payload=payload)


@router.post("/resend-otp", dependencies=public)
async def resend_otp(request: Request, payload: ResendOtpSchema):
    return await controller.resend_otp(request=request, payload=payload)


@router.post("/", status_code=201, dependencies=admin_only)
async def create(request: Request, payload: CompanyCreateSchema):
    return await controller.create(request=request, payload=payload)


@router.get("/stats", dependencies=admin_only)
async def get_stats(request: Request):
    return await controller.get_stats(request=request)


@router.get("/me/settings", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def get_current_company_settings(request: Request):
    return await controller.get_current_company(request=request)


@router.patch("/me/settings", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.onlyForCompanyAdmin)])
async def update_current_company_settings(request: Request, payload: CompanySettingsUpdateSchema):
    return await controller.update_current_company_settings(request=request, payload=payload)


@router.get("/me/project-field-headers", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def get_project_field_headers(request: Request):
    company = getattr(request.state, "company", None)
    data = await project_headers_service.get_headers(getattr(company, "id", None))
    return successResponse(200, "Project field headers fetched", data)


@router.put("/me/project-field-headers", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.onlyForCompanyAdmin)])
async def update_project_field_headers(request: Request, payload: ProjectFieldHeadersSchema):
    company = getattr(request.state, "company", None)
    data = await project_headers_service.update_headers(
        getattr(company, "id", None),
        project_field_headers=payload.projectFieldHeaders,
        project_field_configs=payload.projectFieldConfigs,
        custom_project_types=payload.customProjectTypes,
    )
    return successResponse(200, "Project field headers updated", data)


@router.post("/me/logo", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.onlyForCompanyAdmin)])
async def upload_company_logo(request: Request, file: UploadFile = File(...)):
    return await controller.upload_company_logo(request=request, file=file)


@router.get("/me/logo", dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def get_company_logo(request: Request):
    stream, content_type = await controller.get_company_logo(request=request)
    return StreamingResponse(stream, media_type=content_type, headers={"Cache-Control": "private, max-age=300"})


@router.get(
    "/me/export",
    dependencies=[
        Depends(dependencies.authorized),
        Depends(dependencies.company_active),
        Depends(dependencies.company_context),
        Depends(dependencies.onlyForCompanyAdmin),
    ],
)
async def export_company_data(request: Request, format: str = Query("json", pattern="^(json|csv)$")):
    zip_buffer, filename, _ = await controller.export_company_data(request=request, export_format=format)
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete(
    "/me/data",
    dependencies=[
        Depends(dependencies.authorized),
        Depends(dependencies.company_active),
        Depends(dependencies.company_context),
        Depends(dependencies.onlyForCompanyAdmin),
    ],
)
async def delete_company_data(request: Request, payload: CompanyDataDeleteSchema):
    return await controller.delete_company_data(request=request, payload=payload)


@router.get("/", dependencies=admin_only)
async def get_all(
    request: Request,
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    search: Optional[str] = Query(None),
    status: Optional[COMPANY_STATUS] = Query(None),
    country: Optional[COUNTRY_CODE] = Query(None),
    companySize: Optional[NUMBER_OF_EMPLOYEES] = Query(None),
):
    filters = CompanyFilterSchema(
        page=page,
        limit=limit,
        search=search,
        status=status,
        country=country,
        companySize=companySize,
    )
    return await controller.get_all(request=request, filters=filters)


@router.get(
    "/{company_id}/users",
    dependencies=[
        Depends(dependencies.authorized),
        Depends(dependencies.permissions(["company_user:read"])),
        Depends( dependencies.company_active),
        Depends(dependencies.company_context),
    ],
)
async def get_all_companies_users(
    request: Request,
    company_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    search: Optional[str] = Query(None),
    status: Optional[COMPANY_STATUS] = Query(None),
):
    filters = CompanyUserFilterSchema(
        page=page, limit=limit, search=search, status=status
    )

    return await controller.get_all_companies_users(
        request=request, companyId=company_id, filters=filters
    )


@router.get("/deleted", dependencies=admin_only)
async def get_all_deleted(
    request: Request,
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    search: Optional[str] = Query(None),
    status: Optional[COMPANY_STATUS] = Query(None),
    country: Optional[COUNTRY_CODE] = Query(None),
    companySize: Optional[NUMBER_OF_EMPLOYEES] = Query(None),
):
    filters = CompanyFilterSchema(
        page=page,
        limit=limit,
        search=search,
        status=status,
        country=country,
        companySize=companySize,
    )
    return await controller.get_all_deleted(request=request, filters=filters)


@router.get("/{company_id}", dependencies=authorized)
async def get_by_id(request: Request, company_id: str):
    return await controller.get_by_id(request=request, company_id=company_id)


@router.get("/{company_id}/deleted", dependencies=admin_only)
async def get_by_id(request: Request, company_id: str):
    return await controller.get_by_id_deleted(request=request, company_id=company_id)


@router.patch("/{company_id}", dependencies=admin_only)
async def update(request: Request, company_id: str, payload: CompanyUpdateSchema):
    return await controller.update(
        request=request, company_id=company_id, payload=payload
    )


@router.get("/{company_id}/code-suggestion", dependencies=authorized)
async def suggest_code(request: Request, company_id: str):
    return await controller.suggest_code(request=request, company_id=company_id)


@router.patch("/{company_id}/status", dependencies=admin_only)
async def update_status(
    request: Request,
    company_id: str,
    status: COMPANY_STATUS = Query(...),
):
    return await controller.update_status(
        request=request, company_id=company_id, status=status
    )


@router.delete("/{company_id}", dependencies=admin_only)
async def soft_delete(request: Request, company_id: str):
    return await controller.soft_delete(request=request, company_id=company_id)


@router.patch("/{company_id}/restore", dependencies=admin_only)
async def restore(request: Request, company_id: str):
    return await controller.restore(request=request, company_id=company_id)
