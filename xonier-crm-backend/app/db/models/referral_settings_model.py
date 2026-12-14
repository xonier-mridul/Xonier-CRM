from datetime import datetime, timezone
from typing import List, Optional
from beanie import PydanticObjectId
from pydantic import BaseModel, Field
from pymongo import IndexModel

from app.core.enums import (
    LEAD_ASSIGN_STRATEGY,
    PARTNER_ONBOARDING_MODE,
    POST_RELEASE_COMMISSION_POLICY,
)
from app.db.models.base_model import BaseDocument


class PartnerTierConfig(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    minWonDeals: int = Field(0, ge=0)
    minWonRevenue: float = Field(0.0, ge=0)
    bonusPercent: float = Field(0.0, ge=0, le=100)


class ReferralNotificationChannels(BaseModel):
    inApp: bool = True
    email: bool = True
    whatsapp: bool = False
    sms: bool = False


class ReferralKycConfig(BaseModel):
    """Region-adaptive KYC & payout collection config (never hardcoded to one country)."""
    requireTaxId: bool = True
    taxIdLabel: str = "Tax ID / PAN / EIN"
    secondaryTaxIdLabel: Optional[str] = "VAT / GSTIN (Optional)"
    requirePayoutDetails: bool = True
    requireMobileOtp: bool = True
    defaultWithholdingTaxPct: float = Field(0.0, ge=0, le=100)


DEFAULT_TIERS: List[dict] = [
    {"name": "Silver", "minWonDeals": 0, "minWonRevenue": 0.0, "bonusPercent": 0.0},
    {"name": "Gold", "minWonDeals": 3, "minWonRevenue": 0.0, "bonusPercent": 2.0},
    {"name": "Platinum", "minWonDeals": 8, "minWonRevenue": 0.0, "bonusPercent": 5.0},
]

DEFAULT_AGREEMENT_BODY = (
    "By joining this Partner Program, you confirm that you will only submit contacts "
    "who have consented to be contacted, abide by the attribution lock window and "
    "commission plan terms configured by the organization, and provide accurate payout "
    "and tax documentation."
)


class ReferralSettingsModel(BaseDocument):
    """One document per tenant configuring the company's Referral & Partner Program."""
    onboardingMode: PARTNER_ONBOARDING_MODE = PARTNER_ONBOARDING_MODE.SELF_SIGNUP_APPROVAL
    lockPeriodMonths: int = Field(6, ge=1, le=36)
    inactivityWarnDays: int = Field(60, ge=7, le=365)
    postReleaseCommissionPolicy: POST_RELEASE_COMMISSION_POLICY = POST_RELEASE_COMMISSION_POLICY.NONE
    softMatchOrganizationName: bool = True
    autoAssignStrategy: LEAD_ASSIGN_STRATEGY = LEAD_ASSIGN_STRATEGY.ROUND_ROBIN
    roundRobinUserIds: List[PydanticObjectId] = Field(default_factory=list)
    roundRobinCursor: int = 0

    tiers: List[PartnerTierConfig] = Field(
        default_factory=lambda: [PartnerTierConfig(**t) for t in DEFAULT_TIERS]
    )
    notificationChannels: ReferralNotificationChannels = Field(
        default_factory=ReferralNotificationChannels
    )
    kycConfig: ReferralKycConfig = Field(default_factory=ReferralKycConfig)

    portalHeadline: str = "Partner with us and earn on every qualified referral"
    portalSubheadline: str = (
        "Register leads, share your personal referral link, track pipeline progress, "
        "and monitor earned commissions in real time."
    )
    agreementTitle: str = "Partner Program Agreement"
    agreementBody: str = DEFAULT_AGREEMENT_BODY
    agreementVersion: str = "1.0"

    updatedBy: Optional[PydanticObjectId] = None
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    class Settings:
        name = "referral_settings"
        use_state_management = True
        indexes = [
            IndexModel([("companyId", 1)], unique=True, name="unique_company_referral_settings"),
        ]
