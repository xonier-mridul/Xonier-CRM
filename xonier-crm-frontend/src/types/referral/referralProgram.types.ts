export type PartnerTypeValue =
  | "referral_partner"
  | "channel_partner"
  | "reseller"
  | "affiliate"
  | "strategic";

export type PartnerStatusValue =
  | "pending"
  | "active"
  | "suspended"
  | "rejected"
  | "terminated";

export type PartnerOnboardingMode =
  | "self_signup_approval"
  | "invite_only"
  | "auto_approve";

export type CommissionEventType =
  | "new_business"
  | "renewal"
  | "expansion_licences"
  | "upsell"
  | "services_implementation"
  | "flat_won_bonus";

export type CommissionRateType = "percentage" | "fixed";

export type CommissionApprovalTrigger =
  | "deal_won"
  | "first_payment"
  | "full_invoice_paid"
  | "manual_review";

export type PostReleasePolicy = "none" | "half" | "full";
export type LeadAssignStrategy = "round_robin" | "manual" | "team_pool";

export type PayoutMethodType =
  | "bank_transfer"
  | "wire_swift"
  | "ach"
  | "upi"
  | "pix"
  | "paypal"
  | "other";

export interface PartnerTierConfigDTO {
  name: string;
  minWonDeals: number;
  minWonRevenue: number;
  bonusPercent: number;
}

export interface ReferralKycConfigDTO {
  requireTaxId: boolean;
  taxIdLabel: string;
  secondaryTaxIdLabel?: string | null;
  requirePayoutDetails: boolean;
  requireMobileOtp: boolean;
  defaultWithholdingTaxPct: number;
}

export interface ReferralNotificationChannelsDTO {
  inApp: boolean;
  email: boolean;
  whatsapp: boolean;
  sms: boolean;
}

export interface ReferralSettingsDTO {
  id: string;
  companyId: string;
  companySlug: string;
  companyName: string;
  currency: string;
  country?: string | null;
  onboardingMode: PartnerOnboardingMode;
  lockPeriodMonths: number;
  inactivityWarnDays: number;
  postReleaseCommissionPolicy: PostReleasePolicy;
  softMatchOrganizationName: boolean;
  autoAssignStrategy: LeadAssignStrategy;
  roundRobinUserIds: string[];
  tiers: PartnerTierConfigDTO[];
  notificationChannels: ReferralNotificationChannelsDTO;
  kycConfig: ReferralKycConfigDTO;
  portalHeadline: string;
  portalSubheadline: string;
  agreementTitle: string;
  agreementBody: string;
  agreementVersion: string;
  updatedAt?: string | null;
}

export interface CommissionRuleDTO {
  eventType: CommissionEventType;
  rateType: CommissionRateType;
  value: number;
  description?: string | null;
}

export interface CommissionPlanDTO {
  id: string;
  name: string;
  description?: string | null;
  defaultForType?: PartnerTypeValue | null;
  rules: CommissionRuleDTO[];
  approvalTrigger: CommissionApprovalTrigger;
  clawbackDays: number;
  withholdingTaxPct: number;
  firstYearCapAmount?: number | null;
  currency?: string | null;
  isActive: boolean;
  version: number;
  activePartnerCount?: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PartnerKycSummaryDTO {
  country?: string | null;
  taxIdType?: string | null;
  taxIdMasked?: string | null;
  secondaryTaxIdType?: string | null;
  secondaryTaxIdProvided: boolean;
  payoutMethod: PayoutMethodType;
  accountHolderName?: string | null;
  bankName?: string | null;
  bankAccountMasked?: string | null;
  routingCodeLabel?: string | null;
  routingMasked?: string | null;
  verifiedAt?: string | null;
}

export interface ReferralPartnerDTO {
  id: string;
  companyId?: string | null;
  fullName: string;
  organizationName?: string | null;
  partnerType: PartnerTypeValue;
  status: PartnerStatusValue;
  partnerCode?: string | null;
  commissionPlanId?: string | null;
  commissionPlanName?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  website?: string | null;
  isPhoneVerified: boolean;
  isEmailVerified: boolean;
  lastLoginAt?: string | null;
  kycSummary: PartnerKycSummaryDTO;
  notificationPrefs: ReferralNotificationChannelsDTO;
  agreementAcceptedAt?: string | null;
  agreementVersion?: string | null;
  linkVisitsCount: number;
  approvedAt?: string | null;
  rejectedReason?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PublicJoinConfigDTO {
  companyName: string;
  companySlug: string;
  country?: string | null;
  currency: string;
  onboardingMode: PartnerOnboardingMode;
  lockPeriodMonths: number;
  portalHeadline: string;
  portalSubheadline: string;
  kycConfig: ReferralKycConfigDTO;
  agreementTitle: string;
  agreementBody: string;
  agreementVersion: string;
  defaultPlans: Array<{
    partnerType?: PartnerTypeValue | null;
    name: string;
    rules: CommissionRuleDTO[];
    approvalTrigger: CommissionApprovalTrigger;
    clawbackDays: number;
    withholdingTaxPct: number;
    currency: string;
  }>;
}

export interface PartnerSessionDTO {
  partner: ReferralPartnerDTO;
  commissionPlan: CommissionPlanDTO | null;
  company: {
    id: string;
    companyName: string;
    slug: string;
    currency: string;
    country?: string | null;
  };
  program: {
    lockPeriodMonths: number;
    tiers: PartnerTierConfigDTO[];
    kycConfig: ReferralKycConfigDTO;
  };
}
