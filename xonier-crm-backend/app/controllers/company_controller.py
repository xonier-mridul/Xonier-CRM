# app/controllers/company_controller.py
from fastapi import Request, UploadFile
from app.utils.custom_exception import AppException
from app.services.company_service import CompanyService
from app.services.company_data_service import CompanyDataService
from app.utils.custom_response import successResponse
from app.schemas.company_schema import (
    CompanyCreateSchema,
    CompanySelfRegisterSchema,
    CompanyUpdateSchema,
    CompanyFilterSchema,
    VerifyCompanyOtpSchema,
    ResendOtpSchema,
    CompanyDataDeleteSchema,
)
from app.core.enums import COMPANY_STATUS


def _extract_meta(request: Request) -> tuple[str, str]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return ip, ua


class CompanyController:
    def __init__(self):
        self.service = CompanyService()
        self.data_service = CompanyDataService()

    async def create(self, request: Request, payload: CompanyCreateSchema):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.create(
                payload=payload, actor=request.state.user, ip_address=ip, user_agent=ua
            )
            return successResponse(201, "Company registered — verification OTP sent", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def self_register(self, request: Request, payload: CompanySelfRegisterSchema):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.self_register(
                payload=payload, ip_address=ip, user_agent=ua
            )
            return successResponse(201, "Registration successful — check your email for OTP", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def verify_otp(self, request: Request, payload: VerifyCompanyOtpSchema):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.verify_otp(
                payload=payload, ip_address=ip, user_agent=ua
            )
            return successResponse(200, "Email verified successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def resend_otp(self, request: Request, payload: ResendOtpSchema):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.resend_otp(
                payload=payload, ip_address=ip, user_agent=ua
            )
            return successResponse(200, "OTP resent successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def get_all(self, request: Request, filters: CompanyFilterSchema):
        try:
            result = await self.service.get_all(filters=filters, actor=request.state.user)
            return successResponse(200, "Companies fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")
        
    async def get_all_companies_users(self, request: Request, companyId:str, filters: CompanyFilterSchema):
        try:
            result = await self.service.get_all_companies_users(filters=filters, company_id=companyId, actor=request.state.user)
            return successResponse(200, "Companies Users fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")
        
    async def get_all_deleted(self, request: Request, filters: CompanyFilterSchema):
        try:
            result = await self.service.get_all_deleted(filters=filters, actor=request.state.user)
            return successResponse(200, "Deleted companies fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def get_by_id(self, request: Request, company_id: str):
        try:
            result = await self.service.get_by_id(company_id=company_id, actor=request.state.user)
            return successResponse(200, "Company fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def get_by_id_deleted(self, request: Request, company_id: str):
        try:
            result = await self.service.get_by_id_deleted(company_id=company_id, actor=request.state.user)
            return successResponse(200, "Company fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def suggest_code(self, request: Request, company_id: str):
        result = await self.service.suggest_code(company_id, request.state.user)
        return successResponse(200, "Company ID suggestion generated", result)

    async def get_current_company(self, request: Request):
        try:
            result = await self.service.get_current_company(actor=request.state.user)
            return successResponse(200, "Company fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def update_current_company_settings(self, request: Request, payload):
        try:
            result = await self.service.update_current_company_settings(
                payload=payload, actor=request.state.user
            )
            return successResponse(200, "Company settings updated successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def upload_company_logo(self, request: Request, file: UploadFile):
        try:
            result = await self.service.upload_company_logo(file=file, actor=request.state.user)
            return successResponse(200, "Company logo uploaded successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Company logo upload failed: {e}")

    async def get_company_logo(self, request: Request):
        try:
            return await self.service.get_company_logo(actor=request.state.user)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Company logo fetch failed: {e}")

    async def update(self, request: Request, company_id: str, payload: CompanyUpdateSchema):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.update(
                company_id=company_id, payload=payload,
                actor=request.state.user, ip_address=ip, user_agent=ua,
            )
            return successResponse(200, "Company updated successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def update_status(self, request: Request, company_id: str, status: COMPANY_STATUS):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.update_status(
                company_id=company_id, status=status,
                actor=request.state.user, ip_address=ip, user_agent=ua,
            )
            return successResponse(200, "Company status updated", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def soft_delete(self, request: Request, company_id: str):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.soft_delete(
                company_id=company_id, actor=request.state.user,
                ip_address=ip, user_agent=ua,
            )
            return successResponse(200, f"{result.get("message", "Company deleted successfully")}", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def restore(self, request: Request, company_id: str):
        try:
            ip, ua = _extract_meta(request)
            result = await self.service.restore(
                company_id=company_id, actor=request.state.user,
                ip_address=ip, user_agent=ua,
            )
            return successResponse(200, "Company restored successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def get_stats(self, request: Request):
        try:
            result = await self.service.get_stats(actor=request.state.user)
            return successResponse(200, "Stats fetched successfully", result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def export_company_data(self, request: Request, export_format: str = "json"):
        try:
            ip, ua = _extract_meta(request)
            company = getattr(request.state, "company", None)
            return await self.data_service.export_company_data(
                company=company,
                actor=request.state.user,
                export_format=export_format,
                ip_address=ip,
                user_agent=ua,
            )
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def delete_company_data(self, request: Request, payload: CompanyDataDeleteSchema):
        try:
            ip, ua = _extract_meta(request)
            company = getattr(request.state, "company", None)
            result = await self.data_service.delete_company_data(
                company=company,
                actor=request.state.user,
                confirm=payload.confirm,
                confirm_phrase=payload.confirmPhrase,
                dry_run=payload.dryRun,
                delete_company_record=payload.deleteCompanyRecord,
                ip_address=ip,
                user_agent=ua,
            )
            msg = "Dry-run completed" if payload.dryRun else "Company data permanently deleted"
            return successResponse(200, msg, result)
        except AppException:
            raise
        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")
