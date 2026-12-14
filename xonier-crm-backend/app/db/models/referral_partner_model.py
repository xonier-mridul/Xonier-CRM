from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from beanie import PydanticObjectId, before_event, Insert, Replace, Save
from jose import jwt
from pydantic import BaseModel, Field
from pymongo import IndexModel

from app.core.config import get_setting
from app.core.crypto import encryptor
from app.core.enums import PARTNER_STATUS, PARTNER_TYPE, PAYOUT_METHOD_TYPE
from app.core.security import hash_password, hash_value, verify_password
from app.db.models.base_model import BaseDocument
from app.utils.phone_normalizer import hash_normalized_phone

EnvSettings = get_setting()


class PartnerKycVault(BaseModel):
    """Region-adaptive encrypted KYC & payout vault; admins only see masked tails."""
    country: Optional[str] = None
    taxIdType: Optional[str] = None
    taxIdEncrypted: Optional[str] = None
    taxIdLast4: Optional[str] = None
    secondaryTaxIdType: Optional[str] = None
    secondaryTaxIdEncrypted: Optional[str] = None
    secondaryTaxIdProvided: bool = False

    payoutMethod: PAYOUT_METHOD_TYPE = PAYOUT_METHOD_TYPE.BANK_TRANSFER
    accountHolderName: Optional[str] = None
    bankName: Optional[str] = None
    bankAccountEncrypted: Optional[str] = None
    bankAccountLast4: Optional[str] = None
    routingCodeLabel: Optional[str] = None  # IFSC / SWIFT / Routing / Sort Code / PIX Key
    routingEncrypted: Optional[str] = None
    routingLast4: Optional[str] = None
    verifiedAt: Optional[datetime] = None


class PartnerNotificationPrefs(BaseModel):
    inApp: bool = True
    email: bool = True
    whatsapp: bool = True
    sms: bool = False


class ReferralPartnerModel(BaseDocument):
    """Isolated external partner identity & partnership membership (scoped per company)."""
    fullName: str = Field(..., min_length=2, max_length=120)
    organizationName: Optional[str] = Field(None, max_length=160)
    partnerType: PARTNER_TYPE = PARTNER_TYPE.REFERRAL
    status: PARTNER_STATUS = PARTNER_STATUS.PENDING

    partnerCode: Optional[str] = None  # Assigned on approval; unique per company
    commissionPlanId: Optional[PydanticObjectId] = None

    email: str
    emailHash: Optional[str] = None
    phone: str
    normalizedPhoneHash: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    website: Optional[str] = None

    # Auth fields (strictly isolated from internal CRM UserModel)
    passwordHash: Optional[str] = None
    refreshTokenHash: Optional[str] = None
    activationTokenHash: Optional[str] = None
    activationExpiresAt: Optional[datetime] = None
    isPhoneVerified: bool = False
    isEmailVerified: bool = False
    lastLoginAt: Optional[datetime] = None

    kyc: PartnerKycVault = Field(default_factory=PartnerKycVault)
    notificationPrefs: PartnerNotificationPrefs = Field(default_factory=PartnerNotificationPrefs)
    extraFields: Dict[str, Any] = Field(default_factory=dict)

    agreementAcceptedAt: Optional[datetime] = None
    agreementVersion: Optional[str] = None
    agreementIp: Optional[str] = None

    linkVisitsCount: int = 0
    approvedBy: Optional[PydanticObjectId] = None
    approvedAt: Optional[datetime] = None
    rejectedBy: Optional[PydanticObjectId] = None
    rejectedAt: Optional[datetime] = None
    rejectedReason: Optional[str] = None

    createdBy: Optional[PydanticObjectId] = None
    updatedBy: Optional[PydanticObjectId] = None
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    deletedAt: Optional[datetime] = None

    class Settings:
        name = "referral_partners"
        use_state_management = True
        indexes = [
            IndexModel(
                [("companyId", 1), ("emailHash", 1)],
                unique=True,
                name="unique_company_partner_email",
                partialFilterExpression={"deletedAt": None, "emailHash": {"$type": "string"}},
            ),
            IndexModel(
                [("companyId", 1), ("normalizedPhoneHash", 1)],
                unique=True,
                name="unique_company_partner_phone",
                partialFilterExpression={"deletedAt": None, "normalizedPhoneHash": {"$type": "string"}},
            ),
            IndexModel(
                [("companyId", 1), ("partnerCode", 1)],
                unique=True,
                name="unique_company_partner_code",
                partialFilterExpression={"deletedAt": None, "partnerCode": {"$type": "string"}},
            ),
            IndexModel([("companyId", 1), ("status", 1), ("deletedAt", 1)], name="company_partner_status"),
        ]

    @before_event(Insert, Replace, Save)
    def encrypt_contact_fields(self):
        if self.email and not self.email.startswith("gAAAAA"):
            plain_email = self.email.strip().lower()
            self.emailHash = hash_value(plain_email)
            self.email = encryptor.encrypt_data(plain_email)

        if self.phone and not self.phone.startswith("gAAAAA"):
            plain_phone = self.phone.strip()
            self.normalizedPhoneHash = hash_normalized_phone(plain_phone, default_region=self.country)
            self.phone = encryptor.encrypt_data(plain_phone)

    @before_event(Save, Replace)
    def touch_updated_at(self):
        self.updatedAt = datetime.now(timezone.utc)

    def set_password(self, raw_password: str):
        self.passwordHash = hash_password(raw_password)

    def compare_password(self, raw_password: str) -> bool:
        if not self.passwordHash:
            return False
        return verify_password(raw_password, self.passwordHash)

    def generate_access_token(self) -> str:
        expire = datetime.now(timezone.utc) + timedelta(days=float(EnvSettings.ACCESS_TOKEN_EXPIRY))
        payload = {
            "_id": str(self.id),
            "companyId": str(self.companyId),
            "emailHash": self.emailHash,
            "scope": "partner",
            "type": "access",
            "iat": datetime.now(timezone.utc),
            "exp": expire,
        }
        return jwt.encode(payload, EnvSettings.ACCESS_TOKEN_SECRET, algorithm=EnvSettings.ALGORITHM)

    def generate_refresh_token(self) -> str:
        expire = datetime.now(timezone.utc) + timedelta(days=float(EnvSettings.REFRESH_TOKEN_EXPIRY))
        payload = {
            "_id": str(self.id),
            "companyId": str(self.companyId),
            "emailHash": self.emailHash,
            "scope": "partner",
            "type": "refresh",
            "iat": datetime.now(timezone.utc),
            "exp": expire,
        }
        return jwt.encode(payload, EnvSettings.REFRESH_TOKEN_SECRET, algorithm=EnvSettings.ALGORITHM)
