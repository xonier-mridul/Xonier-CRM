from datetime import datetime, timezone
from typing import Any, Dict, Optional
from beanie import PydanticObjectId
from pydantic import Field
from pymongo import IndexModel

from app.db.models.base_model import BaseDocument


class ReferralConflictModel(BaseDocument):
    """Queued when a partner submits a new phone whose organization soft-matches an active locked lead."""
    submittedByPartnerId: PydanticObjectId
    submittedByPartnerName: Optional[str] = None
    matchedLeadId: PydanticObjectId
    matchedPartnerId: Optional[PydanticObjectId] = None
    matchedPartnerName: Optional[str] = None

    contactName: str
    companyName: str
    normalizedCompanyName: str
    phoneEncrypted: str
    normalizedPhoneHash: str
    emailEncrypted: Optional[str] = None
    city: Optional[str] = None
    projectType: Optional[str] = None
    expectedUsers: Optional[int] = None
    expectedAnnualValue: Optional[float] = None
    notes: Optional[str] = None
    extraPayload: Dict[str, Any] = Field(default_factory=dict)

    reason: str
    status: str = "open"  # "open" | "kept_original" | "approved_as_new"
    resolvedLeadId: Optional[PydanticObjectId] = None
    resolvedBy: Optional[PydanticObjectId] = None
    resolvedAt: Optional[datetime] = None

    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    class Settings:
        name = "referral_conflicts"
        use_state_management = True
        indexes = [
            IndexModel([("companyId", 1), ("status", 1), ("createdAt", -1)], name="company_referral_conflicts"),
        ]
