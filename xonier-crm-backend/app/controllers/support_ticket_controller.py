from fastapi import Request

from app.core.constants import COMPANY_ADMIN_CODE, SUPER_ADMIN_CODE
from app.core.dependencies import Dependencies
from app.services.support_ticket_service import SupportTicketService
from app.utils.custom_exception import AppException
from app.utils.custom_response import successResponse

dependencies = Dependencies()


class SupportTicketController:
    def __init__(self):
        self.service = SupportTicketService()

    async def _see_all(self, request: Request) -> bool:
        """Managers (ticket:assign) and admins see every ticket; agents only their assigned ones."""
        user = getattr(request.state, "user", None) or {}
        roles = user.get("userRole") or []
        if any(role.get("code") in {SUPER_ADMIN_CODE, COMPANY_ADMIN_CODE} for role in roles):
            return True
        try:
            await dependencies.permissions(["ticket:assign"])(request)
            return True
        except AppException:
            return False

    async def create_public(self, request: Request, api_key: str, payload: dict):
        result = await self.service.create_public(
            api_key=api_key,
            origin=request.headers.get("origin"),
            user_agent=request.headers.get("user-agent"),
            payload=payload,
        )
        return successResponse(201, "Ticket submitted successfully", result)

    async def get_all(self, request: Request):
        result = await self.service.get_all(
            request.state.user, dict(request.query_params), await self._see_all(request)
        )
        return successResponse(200, "Tickets fetched successfully", result)

    async def stats(self, request: Request):
        result = await self.service.stats(request.state.user, await self._see_all(request))
        return successResponse(200, "Ticket stats fetched successfully", result)

    async def get_by_id(self, request: Request, id: str):
        result = await self.service.get_by_id(request.state.user, id, await self._see_all(request))
        return successResponse(200, "Ticket fetched successfully", result)

    async def create(self, request: Request, payload: dict):
        result = await self.service.create_manual(request.state.user, payload)
        return successResponse(201, "Ticket created successfully", result)

    async def update(self, request: Request, id: str, payload: dict):
        result = await self.service.update(request.state.user, id, payload, await self._see_all(request))
        return successResponse(200, "Ticket updated successfully", result)

    async def assign(self, request: Request, id: str, assigned_to):
        result = await self.service.assign(request.state.user, id, assigned_to, await self._see_all(request))
        return successResponse(200, "Ticket assignment updated", result)

    async def get_comments(self, request: Request, id: str):
        result = await self.service.get_comments(request.state.user, id, await self._see_all(request))
        return successResponse(200, "Comments fetched successfully", result)

    async def add_comment(self, request: Request, id: str, payload: dict):
        result = await self.service.add_comment(request.state.user, id, payload, await self._see_all(request))
        return successResponse(201, "Comment added successfully", result)

    async def delete(self, request: Request, id: str):
        await self.service.delete(request.state.user, id, await self._see_all(request))
        return successResponse(200, "Ticket deleted successfully")

    async def get_settings(self, request: Request):
        return successResponse(200, "Ticket settings fetched successfully", await self.service.get_settings())

    async def update_settings(self, request: Request, payload: dict):
        return successResponse(200, "Ticket settings updated", await self.service.update_settings(payload))

    async def regenerate_key(self, request: Request):
        return successResponse(200, "API key generated. Copy it now — it will not be shown again.", await self.service.regenerate_api_key())
