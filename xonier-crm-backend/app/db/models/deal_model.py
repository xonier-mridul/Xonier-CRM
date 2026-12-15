from beanie import Document, Link, before_event, Save, Replace, PydanticObjectId
from pymongo import IndexModel
from typing import Optional, Dict, Any
from pydantic import Field, field_validator
from app.db.models.lead_model import LeadsModel
from app.db.models.user_model import UserModel
from datetime import datetime, timezone
from app.core.enums import DEAL_TYPE, FORECAST_CATEGORY, DEAL_STATUS
from app.db.models.base_model import BaseDocument

class DealModel(BaseDocument):
    deal_id : str
    lead_id : Optional[Link[LeadsModel]] = None
    organizationId: Optional[PydanticObjectId] = None
    personId: Optional[PydanticObjectId] = None
    dealName : str 
    dealPipeline: str
    stageEnteredAt: Optional[datetime] = None
    dealStage: str
    dealOwner: Optional[str]
    dealType: DEAL_TYPE
    createDate: datetime
    closeDate: Optional[datetime] = None
    amount: int = Field(..., gt=0)
    dealCollaborator: Optional[str] = None
    dealDescription: Optional[str] = None
    extraFields: Dict[str, Any] = Field(default_factory=dict)
    followUpAt: Optional[datetime] = None
    followUpOwnerId: Optional[PydanticObjectId] = None
    dealProbability: Optional[int] = Field(None, ge=0, le=100)
    forecastProbability: Optional[int] = Field(None, ge=0, le=100)
    nextStep: Optional[str] = None
    forecastCategory: Optional[FORECAST_CATEGORY] = None
    closedWonReason: Optional[str] = None
    closedLostReason: Optional[str] = None
    originalTrafficSource: Optional[str] = None
    originPartnerId: Optional[PydanticObjectId] = None
    referralLeadId: Optional[PydanticObjectId] = None
    inQuotation: bool = False
    status: DEAL_STATUS = DEAL_STATUS.ACTIVE
    createdBy : Link[UserModel]
    updatedBy: Optional[Link[UserModel]] = None
    assignedTo: Optional[Link[UserModel]] = None
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    deletedAt: Optional[datetime] = None

    

    class Settings:
        name = "deals"
        # indexes = [
        #     IndexModel(
        #         [("deal_id", 1)],
        #         unique=True,
        #         name="unique_deal_id"
        #     ),
        #     IndexModel(
        #         [("lead_id.$id", 1)],
        #         unique=True,
        #         name="idx_lead_id"
        #     )
        # ]

    @before_event(Save, Replace)
    def update_timestamp_update(self):
        self.updatedAt = datetime.now(timezone.utc)

    @field_validator("dealProbability", mode="before")
    @classmethod
    def define_percentage(cls, v):
        if v is None:
           return v
        if v < 0 or v > 100:
           raise ValueError("Deal probability must be between 0 and 100")
        return v
    
    @field_validator("forecastProbability", mode="before")
    @classmethod
    def define_forecast_percentage(cls, v):
        if v is None:
            return v
        if v<0 or v>100:
            raise ValueError("Forecast Probability should be between 0 and 100")
        return v
    
    @field_validator("amount", mode="before")
    @classmethod
    def manage_amount_field(cls, v):
        if v is None:
            raise ValueError("Amount field is required")
            
        if v<0:
            raise ValueError("Amount must be greater then 0")
        
        return v 
    
    

    @field_validator("closeDate", mode="before")
    @classmethod
    def validate_close_date(cls, v, info):
        if not v:
            return v
        create_date = info.data.get("createDate")
        if create_date:
            def _to_date(val):
                if isinstance(val, datetime):
                    return val.date()
                if isinstance(val, str):
                    try:
                        return datetime.fromisoformat(val.replace("Z", "+00:00")).date()
                    except ValueError:
                        return None
                return None

            close_d = _to_date(v)
            create_d = _to_date(create_date)
            if close_d and create_d and close_d < create_d:
                raise ValueError("Close date cannot be before create date")
        return v
    

    @field_validator("dealName", mode="before")
    @classmethod
    def validate_deal_name(cls, value):
        if not isinstance(value, str):
            raise ValueError("Deal name must be a string")

        value = value.strip()

        if not value:
            raise ValueError("Deal name cannot be empty")

        if len(value) < 4:
            raise ValueError("Deal name must be at least 4 characters long")

        return value
