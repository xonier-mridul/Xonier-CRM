from datetime import datetime, timezone
from typing import Dict, List, Optional

from beanie import before_event, Replace, Save, PydanticObjectId
from pydantic import BaseModel, Field
from pymongo import IndexModel

from app.core.enums import TICKET_PRIORITY, TICKET_SOURCE, TICKET_STATUS
from app.db.models.base_model import BaseDocument


def _now():
    return datetime.now(timezone.utc)


class TicketCustomer(BaseModel):
    name: str
    email: str
    phone: Optional[str] = None


class TicketSlaState(BaseModel):
    firstResponseMinutes: int
    resolutionMinutes: int
    firstResponseDueAt: datetime
    resolutionDueAt: datetime
    firstRespondedAt: Optional[datetime] = None
    resolvedAt: Optional[datetime] = None
    responseBreached: bool = False
    resolutionBreached: bool = False
    responseWarnedAt: Optional[datetime] = None
    resolutionWarnedAt: Optional[datetime] = None
    pausedAt: Optional[datetime] = None
    pausedTotalMs: int = 0


class TicketMeta(BaseModel):
    pageUrl: Optional[str] = None
    origin: Optional[str] = None
    userAgent: Optional[str] = None


class SupportTicketModel(BaseDocument):
    ticketNumber: str
    source: TICKET_SOURCE = TICKET_SOURCE.WEBSITE
    customer: TicketCustomer
    subject: str
    description: str
    category: Optional[str] = None
    priority: TICKET_PRIORITY = TICKET_PRIORITY.MEDIUM
    status: TICKET_STATUS = TICKET_STATUS.OPEN
    assignedTo: Optional[PydanticObjectId] = None
    assignedBy: Optional[PydanticObjectId] = None
    assignedAt: Optional[datetime] = None
    createdBy: Optional[PydanticObjectId] = None
    sla: TicketSlaState
    meta: Optional[TicketMeta] = None
    closedAt: Optional[datetime] = None
    createdAt: datetime = Field(default_factory=_now)
    updatedAt: datetime = Field(default_factory=_now)
    deletedAt: Optional[datetime] = None

    class Settings:
        name = "support_tickets"
        use_state_management = True
        indexes = [
            IndexModel([("companyId", 1), ("ticketNumber", 1)], unique=True, name="uniq_company_ticket_number"),
            IndexModel([("companyId", 1), ("status", 1), ("createdAt", -1)], name="idx_ticket_company_status"),
            IndexModel([("companyId", 1), ("assignedTo", 1), ("status", 1)], name="idx_ticket_company_assignee"),
            IndexModel([("status", 1), ("sla.pausedAt", 1)], name="idx_ticket_sla_job"),
        ]

    @before_event(Save, Replace)
    def touch(self):
        self.updatedAt = _now()
