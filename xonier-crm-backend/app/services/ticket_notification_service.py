"""In-app notifications for the support-ticket module. Never raises into the caller."""
import logging
from typing import Iterable, List, Optional

from beanie import PydanticObjectId

from app.core.constants import COMPANY_ADMIN_CODE
from app.core.notification_enum import (
    NOTIFICATION_ENTITY_TYPE,
    NOTIFICATION_PRIORITY,
    NOTIFICATION_TYPE,
)
from app.core.tenant import bypass_scope
from app.db.models.notification_model import NotificationModel
from app.db.models.user_model import UserModel
from app.db.models.user_roles_model import UserRoleModel

logger = logging.getLogger(__name__)


async def company_admin_ids(company_id) -> List[PydanticObjectId]:
    token = bypass_scope.set(True)
    try:
        roles = await UserRoleModel.get_pymongo_collection().find(
            {"code": COMPANY_ADMIN_CODE}, {"_id": 1}
        ).to_list(length=50)
        role_ids = [r["_id"] for r in roles]
        if not role_ids:
            return []
        users = await UserModel.get_pymongo_collection().find(
            {"companyId": company_id, "userRole.$id": {"$in": role_ids}, "deletedAt": None},
            {"_id": 1},
        ).to_list(length=50)
        return [u["_id"] for u in users]
    except Exception:
        logger.exception("ticket: failed to resolve company admins")
        return []
    finally:
        bypass_scope.reset(token)


async def notify_ticket(
    ticket,
    *,
    notification_type: NOTIFICATION_TYPE,
    title: str,
    body: str,
    priority: NOTIFICATION_PRIORITY = NOTIFICATION_PRIORITY.MEDIUM,
    recipient_ids: Optional[Iterable] = None,
    include_admins: bool = False,
    exclude_user_id=None,
):
    token = bypass_scope.set(True)
    try:
        ids = {str(r): r for r in (recipient_ids or []) if r}
        if ticket.assignedTo and recipient_ids is None:
            ids[str(ticket.assignedTo)] = ticket.assignedTo
        if include_admins or not ids:
            for admin_id in await company_admin_ids(ticket.companyId):
                ids[str(admin_id)] = admin_id
        if exclude_user_id:
            ids.pop(str(exclude_user_id), None)
        if not ids:
            return

        users = await UserModel.find({"_id": {"$in": list(ids.values())}, "deletedAt": None}).to_list()
        for user in users:
            await NotificationModel(
                companyId=ticket.companyId,
                recipientId=user,
                type=notification_type,
                entityType=NOTIFICATION_ENTITY_TYPE.TICKET,
                entityId=ticket.id,
                title=title,
                body=body,
                priority=priority,
                metadata={
                    "ticketId": str(ticket.id),
                    "ticketNumber": ticket.ticketNumber,
                    "event": notification_type.value,
                },
            ).insert()
    except Exception:
        logger.exception("ticket: failed to send notification")
    finally:
        bypass_scope.reset(token)
