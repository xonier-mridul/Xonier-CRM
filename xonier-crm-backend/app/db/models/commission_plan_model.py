from datetime import datetime, timezone
from typing import List, Optional
from beanie import PydanticObjectId, before_event, Save, Replace
from pydantic import BaseModel, Field
from pymongo import IndexModel

from app.core.enums import (
    COMMISSION_APPROVAL_TRIGGER,
    COMMISSION_EVENT_TYPE,
    COMMISSION_RATE_TYPE,
    PARTNER_TYPE,
)
from app.db.models.base_model import BaseDocument


class CommissionRuleItem(BaseModel):
    eventType: COMMISSION_EVENT_TYPE
    rateType: COMMISSION_RATE_TYPE = COMMISSION_RATE_TYPE.PERCENTAGE
    value: float = Field(..., ge=0)
    description: Optional[str] = Field(None, max_length=250)


class CommissionPlanModel(BaseDocument):
    """Industry-agnostic, tenant-scoped partner commission plan."""
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=500)
    defaultForType: Optional[PARTNER_TYPE] = None
    rules: List[CommissionRuleItem] = Field(default_factory=list)
    approvalTrigger: COMMISSION_APPROVAL_TRIGGER = COMMISSION_APPROVAL_TRIGGER.FIRST_PAYMENT
    clawbackDays: int = Field(90, ge=0, le=365)
    withholdingTaxPct: float = Field(0.0, ge=0, le=100)
    firstYearCapAmount: Optional[float] = Field(None, ge=0)
    currency: Optional[str] = None  # Defaults to CompanyModel.currency when None
    isActive: bool = True
    version: int = 1

    createdBy: Optional[PydanticObjectId] = None
    updatedBy: Optional[PydanticObjectId] = None
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    deletedAt: Optional[datetime] = None

    class Settings:
        name = "referral_commission_plans"
        use_state_management = True
        indexes = [
            IndexModel(
                [("companyId", 1), ("deletedAt", 1), ("isActive", 1)],
                name="company_active_commission_plans",
            ),
        ]

    @before_event(Save, Replace)
    def touch_updated_at(self):
        self.updatedAt = datetime.now(timezone.utc)
