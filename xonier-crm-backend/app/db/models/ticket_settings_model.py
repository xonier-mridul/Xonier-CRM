from datetime import datetime, timezone
from typing import Dict, List, Optional

from beanie import before_event, Replace, Save, PydanticObjectId
from pydantic import BaseModel, Field
from pymongo import IndexModel

from app.db.models.base_model import BaseDocument

# priority -> (first response minutes, resolution minutes)
DEFAULT_SLA_MINUTES = {
    "urgent": (30, 240),
    "high": (60, 480),
    "medium": (240, 1440),
    "low": (1440, 4320),
}


def _now():
    return datetime.now(timezone.utc)


class SlaRule(BaseModel):
    firstResponseMinutes: int = Field(ge=1, le=43200)
    resolutionMinutes: int = Field(ge=1, le=129600)


class BusinessHours(BaseModel):
    enabled: bool = False
    timezone: str = "UTC"
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])  # 0 = Monday
    start: str = "09:00"
    end: str = "18:00"


def default_sla() -> Dict[str, SlaRule]:
    return {
        key: SlaRule(firstResponseMinutes=resp, resolutionMinutes=res)
        for key, (resp, res) in DEFAULT_SLA_MINUTES.items()
    }


class TicketSettingsModel(BaseDocument):
    enabled: bool = True
    sla: Dict[str, SlaRule] = Field(default_factory=default_sla)
    businessHours: BusinessHours = Field(default_factory=BusinessHours)
    apiKeyHash: Optional[str] = None
    apiKeyPrefix: Optional[str] = None
    apiKeyCreatedAt: Optional[datetime] = None
    allowedOrigins: List[str] = Field(default_factory=list)
    categories: List[str] = Field(default_factory=lambda: ["General", "Billing", "Technical", "Other"])
    defaultCategory: Optional[str] = None
    defaultAssigneeId: Optional[PydanticObjectId] = None
    createdAt: datetime = Field(default_factory=_now)
    updatedAt: datetime = Field(default_factory=_now)

    class Settings:
        name = "support_ticket_settings"
        use_state_management = True
        indexes = [
            IndexModel([("companyId", 1)], unique=True, name="uniq_ticket_settings_company"),
            IndexModel(
                [("apiKeyHash", 1)],
                unique=True,
                name="uniq_ticket_api_key",
                partialFilterExpression={"apiKeyHash": {"$type": "string"}},
            ),
        ]

    def rule_for(self, priority: str) -> SlaRule:
        rule = self.sla.get(str(priority))
        if rule:
            return rule
        resp, res = DEFAULT_SLA_MINUTES.get(str(priority), DEFAULT_SLA_MINUTES["medium"])
        return SlaRule(firstResponseMinutes=resp, resolutionMinutes=res)

    @before_event(Save, Replace)
    def touch(self):
        self.updatedAt = _now()
