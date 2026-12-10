from fastapi import APIRouter, Depends, Request

from app.controllers.support_ticket_controller import SupportTicketController
from app.core.constants import COMPANY_ADMIN_CODE, SUPER_ADMIN_CODE
from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.core.rate_limiter import limiter
from app.schemas.support_ticket_schema import (
    PublicTicketCreateSchema,
    TicketAssignSchema,
    TicketCommentCreateSchema,
    TicketCreateSchema,
    TicketSettingsUpdateSchema,
    TicketUpdateSchema,
)
from app.utils.custom_exception import AppException
from app.utils.custom_response import successResponse

dependencies = Dependencies()
controller = SupportTicketController()

public_router = APIRouter()
router = APIRouter()


def _ticket_permissions(perms: list[str]):
    check = dependencies.permissions(perms)

    async def checking(request: Request):
        user = getattr(request.state, "user", None) or {}
        roles = user.get("userRole") or []
        if any(role.get("code") in {SUPER_ADMIN_CODE, COMPANY_ADMIN_CODE} for role in roles):
            return
        await check(request)

    return checking


def _guards(*permissions: str):
    return [
        Depends(dependencies.authorized),
        Depends(dependencies.company_active),
        Depends(dependencies.company_context),
        Depends(dependencies.feature_access(FEATURE.CRM)),
        Depends(_ticket_permissions(list(permissions))),
    ]


def _public_rate_key(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")
    return f"{(request.headers.get('x-api-key') or '')[:12]}:{ip}"


# ---------------------------------------------------------------- public (client website)
@public_router.post("", status_code=201)
@public_router.post("/", status_code=201, include_in_schema=False)
@limiter.limit("10/minute", key_func=_public_rate_key)
async def create_public_ticket(request: Request, payload: PublicTicketCreateSchema):
    api_key = (request.headers.get("x-api-key") or "").strip()
    if not api_key:
        raise AppException(401, "Missing X-API-Key header")
    if payload.hp:
        # Honeypot filled in: pretend success so bots learn nothing.
        return successResponse(201, "Ticket submitted successfully", {"ticketNumber": "TKT-0000"})
    return await controller.create_public(request, api_key, payload.model_dump(mode="json", exclude={"hp"}))


# ---------------------------------------------------------------- CRM
@router.get("/all", status_code=200, dependencies=_guards("ticket:read"))
async def get_all(request: Request):
    return await controller.get_all(request)


@router.get("/stats", status_code=200, dependencies=_guards("ticket:read"))
async def stats(request: Request):
    return await controller.stats(request)


@router.get("/settings", status_code=200, dependencies=_guards("ticket:settings"))
async def get_settings(request: Request):
    return await controller.get_settings(request)


@router.put("/settings", status_code=200, dependencies=_guards("ticket:settings"))
async def update_settings(request: Request, payload: TicketSettingsUpdateSchema):
    return await controller.update_settings(request, payload.model_dump(mode="json", exclude_unset=True))


@router.post("/settings/regenerate-key", status_code=200, dependencies=_guards("ticket:settings"))
async def regenerate_key(request: Request):
    return await controller.regenerate_key(request)


@router.post("/create", status_code=201, dependencies=_guards("ticket:create"))
async def create(request: Request, payload: TicketCreateSchema):
    return await controller.create(request, payload.model_dump(mode="json"))


@router.get("/get-by-id/{id}", status_code=200, dependencies=_guards("ticket:read"))
async def get_by_id(request: Request, id: str):
    return await controller.get_by_id(request, id)


@router.put("/update/{id}", status_code=200, dependencies=_guards("ticket:update"))
async def update(request: Request, id: str, payload: TicketUpdateSchema):
    return await controller.update(request, id, payload.model_dump(mode="json", exclude_unset=True))


@router.post("/assign/{id}", status_code=200, dependencies=_guards("ticket:assign"))
async def assign(request: Request, id: str, payload: TicketAssignSchema):
    return await controller.assign(request, id, payload.assignedTo)


@router.get("/comments/{id}", status_code=200, dependencies=_guards("ticket:read"))
async def get_comments(request: Request, id: str):
    return await controller.get_comments(request, id)


@router.post("/comments/{id}", status_code=201, dependencies=_guards("ticket:update"))
async def add_comment(request: Request, id: str, payload: TicketCommentCreateSchema):
    return await controller.add_comment(request, id, payload.model_dump(mode="json"))


@router.delete("/delete/{id}", status_code=200, dependencies=_guards("ticket:delete"))
async def delete(request: Request, id: str):
    return await controller.delete(request, id)
