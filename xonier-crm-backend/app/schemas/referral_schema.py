from typing import Any, Dict, List, Optional
from pydantic import BaseModel, EmailStr, Field

from app.core.enums import (
    COMMISSION_APPROVAL_TRIGGER,
    COMMISSION_EVENT_TYPE,
    COMMISSION_RATE_TYPE,
    LEAD_ASSIGN_STRATEGY,
    PARTNER_ONBOARDING_MODE,
    PARTNER_STATUS,
    PARTNER_TYPE,
    PAYOUT_METHOD_TYPE,
    POST_RELEASE_COMMISSION_POLICY,
)


# ─── Super Admin Company Add-On Override ──────────────────────────────────────

class CompanyFeatureOverridePayload(BaseModel):
    featureKey: str = Field(..., min_length=2, max_length=80)
    is_enabled: bool = True
    is_unlimited: bool = False
    limit: Optional[int] = Field(None, ge=0)
    limit_override: Optional[int] = Field(None, ge=0)
    capabilities: Dict[str, bool] = Field(default_factory=dict)


# ─── Program Settings ─────────────────────────────────────────────────────────

class PartnerTierInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    minWonDeals: int = Field(0, ge=0)
    minWonRevenue: float = Field(0.0, ge=0)
    bonusPercent: float = Field(0.0, ge=0, le=100)


class NotificationChannelsInput(BaseModel):
    inApp: bool = True
    email: bool = True
    whatsapp: bool = False
    sms: bool = False


class KycConfigInput(BaseModel):
    requireTaxId: bool = True
    taxIdLabel: str = Field("Tax ID / PAN / EIN", min_length=1, max_length=80)
    secondaryTaxIdLabel: Optional[str] = Field("VAT / GSTIN (Optional)", max_length=80)
    requirePayoutDetails: bool = True
    requireMobileOtp: bool = True
    defaultWithholdingTaxPct: float = Field(0.0, ge=0, le=100)


class ReferralSettingsUpdateSchema(BaseModel):
    onboardingMode: Optional[PARTNER_ONBOARDING_MODE] = None
    lockPeriodMonths: Optional[int] = Field(None, ge=1, le=36)
    inactivityWarnDays: Optional[int] = Field(None, ge=7, le=365)
    postReleaseCommissionPolicy: Optional[POST_RELEASE_COMMISSION_POLICY] = None
    softMatchOrganizationName: Optional[bool] = None
    autoAssignStrategy: Optional[LEAD_ASSIGN_STRATEGY] = None
    roundRobinUserIds: Optional[List[str]] = None
    tiers: Optional[List[PartnerTierInput]] = None
    notificationChannels: Optional[NotificationChannelsInput] = None
    kycConfig: Optional[KycConfigInput] = None
    portalHeadline: Optional[str] = Field(None, max_length=200)
    portalSubheadline: Optional[str] = Field(None, max_length=500)
    agreementTitle: Optional[str] = Field(None, max_length=150)
    agreementBody: Optional[str] = Field(None, max_length=10000)
    agreementVersion: Optional[str] = Field(None, max_length=40)


# ─── Commission Plans ─────────────────────────────────────────────────────────

class CommissionRuleInput(BaseModel):
    eventType: COMMISSION_EVENT_TYPE
    rateType: COMMISSION_RATE_TYPE = COMMISSION_RATE_TYPE.PERCENTAGE
    value: float = Field(..., ge=0)
    description: Optional[str] = Field(None, max_length=250)


class CommissionPlanCreateSchema(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=500)
    defaultForType: Optional[PARTNER_TYPE] = None
    rules: List[CommissionRuleInput] = Field(default_factory=list)
    approvalTrigger: COMMISSION_APPROVAL_TRIGGER = COMMISSION_APPROVAL_TRIGGER.FIRST_PAYMENT
    clawbackDays: int = Field(90, ge=0, le=365)
    withholdingTaxPct: float = Field(0.0, ge=0, le=100)
    firstYearCapAmount: Optional[float] = Field(None, ge=0)
    currency: Optional[str] = Field(None, max_length=10)
    isActive: bool = True


class CommissionPlanUpdateSchema(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=500)
    defaultForType: Optional[PARTNER_TYPE] = None
    rules: Optional[List[CommissionRuleInput]] = None
    approvalTrigger: Optional[COMMISSION_APPROVAL_TRIGGER] = None
    clawbackDays: Optional[int] = Field(None, ge=0, le=365)
    withholdingTaxPct: Optional[float] = Field(None, ge=0, le=100)
    firstYearCapAmount: Optional[float] = Field(None, ge=0)
    currency: Optional[str] = Field(None, max_length=10)
    isActive: Optional[bool] = None


# ─── Partner Onboarding & Auth ────────────────────────────────────────────────

class PartnerKycInput(BaseModel):
    country: Optional[str] = Field(None, max_length=10)
    taxIdType: Optional[str] = Field(None, max_length=60)
    taxId: Optional[str] = Field(None, max_length=60)
    secondaryTaxIdType: Optional[str] = Field(None, max_length=60)
    secondaryTaxId: Optional[str] = Field(None, max_length=60)
    payoutMethod: PAYOUT_METHOD_TYPE = PAYOUT_METHOD_TYPE.BANK_TRANSFER
    accountHolderName: Optional[str] = Field(None, max_length=140)
    bankName: Optional[str] = Field(None, max_length=140)
    bankAccount: Optional[str] = Field(None, max_length=64)
    routingCodeLabel: Optional[str] = Field(None, max_length=40)
    routingCode: Optional[str] = Field(None, max_length=64)


class PublicPartnerApplySchema(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(..., min_length=6, max_length=24)
    password: str = Field(..., min_length=8, max_length=128)
    organizationName: Optional[str] = Field(None, max_length=160)
    partnerType: PARTNER_TYPE = PARTNER_TYPE.REFERRAL
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=10)
    website: Optional[str] = Field(None, max_length=200)
    kyc: Optional[PartnerKycInput] = None
    agreementAccepted: bool = True
    consentConfirmed: bool = True
    extraFields: Dict[str, Any] = Field(default_factory=dict)
    hp: Optional[str] = None  # Honeypot anti-spam field


class PartnerCreateByAdminSchema(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(..., min_length=6, max_length=24)
    password: str = Field(..., min_length=8, max_length=128)
    organizationName: Optional[str] = Field(None, max_length=160)
    partnerType: PARTNER_TYPE = PARTNER_TYPE.REFERRAL
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=10)
    commissionPlanId: Optional[str] = None
    partnerCode: Optional[str] = Field(None, min_length=3, max_length=24)
    autoApprove: bool = True


class PartnerApproveSchema(BaseModel):
    commissionPlanId: Optional[str] = None
    customPartnerCode: Optional[str] = Field(None, min_length=3, max_length=24)


class PartnerRejectSchema(BaseModel):
    reason: Optional[str] = Field(None, max_length=500)


class PartnerAdminUpdateSchema(BaseModel):
    status: Optional[PARTNER_STATUS] = None
    commissionPlanId: Optional[str] = None
    partnerType: Optional[PARTNER_TYPE] = None
    fullName: Optional[str] = Field(None, min_length=2, max_length=120)
    organizationName: Optional[str] = Field(None, max_length=160)
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=10)
    website: Optional[str] = Field(None, max_length=200)
    kyc: Optional[PartnerKycInput] = None


class PartnerLoginSchema(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1)
    companySlug: Optional[str] = Field(None, max_length=100)


class PartnerProfileUpdateSchema(BaseModel):
    fullName: Optional[str] = Field(None, min_length=2, max_length=120)
    organizationName: Optional[str] = Field(None, max_length=160)
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=10)
    website: Optional[str] = Field(None, max_length=200)
    notificationPrefs: Optional[NotificationChannelsInput] = None
    kyc: Optional[PartnerKycInput] = None


class PartnerChangePasswordSchema(BaseModel):
    currentPassword: str = Field(..., min_length=1, max_length=128)
    newPassword: str = Field(..., min_length=8, max_length=128)
    confirmNewPassword: str = Field(..., min_length=8, max_length=128)


# ─── Phase 2: Lead Attribution, Dedup, Locks & Conflicts ─────────────────────

class PhoneCheckSchema(BaseModel):
    phone: str = Field(..., min_length=4, max_length=24)


class PartnerLeadCreateSchema(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=160)
    phone: str = Field(..., min_length=6, max_length=24)
    email: Optional[EmailStr] = None
    companyName: Optional[str] = Field(None, max_length=160)
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=10)
    projectType: Optional[str] = Field(None, max_length=80)
    expectedUsers: Optional[int] = Field(None, ge=1)
    expectedAnnualValue: Optional[float] = Field(None, ge=0)
    notes: Optional[str] = Field(None, max_length=2000)
    consentConfirmed: bool = True


class PublicReferralLeadCreateSchema(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=160)
    phone: str = Field(..., min_length=6, max_length=24)
    email: Optional[EmailStr] = None
    companyName: Optional[str] = Field(None, max_length=160)
    city: Optional[str] = Field(None, max_length=100)
    expectedUsers: Optional[int] = Field(None, ge=1)
    expectedAnnualValue: Optional[float] = Field(None, ge=0)
    notes: Optional[str] = Field(None, max_length=2000)
    consentConfirmed: bool = True
    hp: Optional[str] = None


class ExtendLockSchema(BaseModel):
    days: int = Field(30, ge=1, le=365)


class ResolveConflictSchema(BaseModel):
    action: str = Field(..., pattern=r"^(keep_original|approve_as_new)$")
