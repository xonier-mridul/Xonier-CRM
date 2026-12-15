import axios from "axios";
import api from "../lib/axios";
import partnerApi, { setPartnerAccessToken } from "../lib/partnerAxios";
import {
  CommissionPlanDTO,
  PartnerStatusValue,
  PartnerTypeValue,
  PayoutMethodType,
  ReferralSettingsDTO,
} from "../types/referral/referralProgram.types";

const publicApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_BASE_URL,
});

export const ReferralAdminService = {
  getSettings: () => api.get("/referral/settings"),
  updateSettings: (payload: Partial<ReferralSettingsDTO>) =>
    api.put("/referral/settings", payload),

  listCommissionPlans: () => api.get("/referral/commission-plans"),
  createCommissionPlan: (payload: Partial<CommissionPlanDTO>) =>
    api.post("/referral/commission-plans", payload),
  updateCommissionPlan: (planId: string, payload: Partial<CommissionPlanDTO>) =>
    api.put(`/referral/commission-plans/${planId}`, payload),

  listPartners: (params?: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== "all") qs.append("status", params.status);
    if (params?.search) qs.append("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return api.get(`/referral/partners${suffix}`);
  },
  createPartner: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    organizationName?: string;
    partnerType: PartnerTypeValue;
    city?: string;
    country?: string;
    commissionPlanId?: string;
    partnerCode?: string;
    autoApprove?: boolean;
  }) => api.post("/referral/partners", payload),
  approvePartner: (
    partnerId: string,
    payload: { commissionPlanId?: string; customPartnerCode?: string }
  ) => api.post(`/referral/partners/${partnerId}/approve`, payload),
  rejectPartner: (partnerId: string, payload: { reason?: string }) =>
    api.post(`/referral/partners/${partnerId}/reject`, payload),
  updatePartner: (
    partnerId: string,
    payload: {
      status?: PartnerStatusValue;
      commissionPlanId?: string;
      partnerType?: PartnerTypeValue;
      fullName?: string;
      organizationName?: string;
      city?: string;
      country?: string;
      website?: string;
      kyc?: {
        country?: string;
        taxIdType?: string;
        taxId?: string;
        secondaryTaxIdType?: string;
        secondaryTaxId?: string;
        payoutMethod?: PayoutMethodType;
        accountHolderName?: string;
        bankName?: string;
        bankAccount?: string;
        routingCodeLabel?: string;
        routingCode?: string;
      };
    }
  ) => api.patch(`/referral/partners/${partnerId}`, payload),

  setCompanyFeatureOverride: (
    companyId: string,
    payload: {
      featureKey: string;
      is_enabled: boolean;
      is_unlimited?: boolean;
      limit?: number | null;
      limit_override?: number | null;
      capabilities?: Record<string, boolean>;
    }
  ) => api.patch(`/referral/companies/${companyId}/feature-override`, payload),

  // Phase 2: Admin Leads, Locks, Conflicts & Sales Pool
  listLeads: (params?: { filter?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.filter && params.filter !== "all") qs.append("filter", params.filter);
    if (params?.search) qs.append("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return api.get(`/referral/leads${suffix}`);
  },
  extendLock: (leadId: string, days = 30) =>
    api.post(`/referral/leads/${leadId}/extend-lock`, { days }),
  releaseEarly: (leadId: string) =>
    api.post(`/referral/leads/${leadId}/release-early`, {}),
  listConflicts: (status = "open") =>
    api.get(`/referral/conflicts?status=${encodeURIComponent(status)}`),
  resolveConflict: (conflictId: string, action: "keep_original" | "approve_as_new") =>
    api.post(`/referral/conflicts/${conflictId}/resolve`, { action }),

  listMyLeads: () => api.get("/referral/sales/my-leads"),
  listOpenPool: () => api.get("/referral/sales/open-pool"),
  claimOpenPoolLead: (leadId: string) =>
    api.post(`/referral/sales/open-pool/${leadId}/claim`, {}),
};

export const PartnerPortalService = {
  login: async (payload: { email: string; password: string; companySlug?: string }) => {
    const res = await partnerApi.post("/partner/auth/login", payload);
    const token = res.data?.data?.accessToken;
    if (token) setPartnerAccessToken(token);
    return res;
  },
  logout: async () => {
    try {
      await partnerApi.post("/partner/auth/logout", {});
    } finally {
      setPartnerAccessToken(null);
    }
  },
  me: () => partnerApi.get("/partner/me"),
  updateProfile: (payload: {
    fullName?: string;
    organizationName?: string;
    city?: string;
    country?: string;
    website?: string;
    notificationPrefs?: { inApp: boolean; email: boolean; whatsapp: boolean; sms: boolean };
    kyc?: {
      country?: string;
      taxIdType?: string;
      taxId?: string;
      secondaryTaxIdType?: string;
      secondaryTaxId?: string;
      payoutMethod?: PayoutMethodType;
      accountHolderName?: string;
      bankName?: string;
      bankAccount?: string;
      routingCodeLabel?: string;
      routingCode?: string;
    };
  }) => partnerApi.patch("/partner/profile", payload),
  changePassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmNewPassword: string;
  }) => partnerApi.patch("/partner/change-password", payload),

  // Phase 2: Partner Lead Submission & Tracking
  checkPhone: (phone: string) => partnerApi.post("/partner/leads/check-phone", { phone }),
  submitLead: (payload: {
    fullName: string;
    phone: string;
    email?: string;
    companyName?: string;
    city?: string;
    projectType?: string;
    expectedUsers?: number;
    expectedAnnualValue?: number;
    notes?: string;
    consentConfirmed: boolean;
  }) => partnerApi.post("/partner/leads", payload),
  listLeads: () => partnerApi.get("/partner/leads"),
  requestLockExtension: (leadId: string) =>
    partnerApi.post(`/partner/leads/${leadId}/request-extension`, {}),
};

export const ReferralPublicService = {
  getJoinConfig: (companySlug: string) =>
    publicApi.get(`/public/referral/join/${encodeURIComponent(companySlug)}/config`),
  applyPartner: (
    companySlug: string,
    payload: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
      organizationName?: string;
      partnerType: PartnerTypeValue;
      city?: string;
      country?: string;
      website?: string;
      kyc?: {
        country?: string;
        taxIdType?: string;
        taxId?: string;
        secondaryTaxIdType?: string;
        secondaryTaxId?: string;
        payoutMethod?: PayoutMethodType;
        accountHolderName?: string;
        bankName?: string;
        bankAccount?: string;
        routingCodeLabel?: string;
        routingCode?: string;
      };
      agreementAccepted: boolean;
      consentConfirmed: boolean;
      hp?: string;
    }
  ) => publicApi.post(`/public/referral/join/${encodeURIComponent(companySlug)}/apply`, payload),

  // Phase 2: Public Customer Referral Link
  getReferralLink: (companySlug: string, code: string) =>
    publicApi.get(
      `/public/referral/link/${encodeURIComponent(companySlug)}/${encodeURIComponent(code)}`
    ),
  submitReferralLead: (
    companySlug: string,
    code: string,
    payload: {
      fullName: string;
      phone: string;
      email?: string;
      companyName?: string;
      city?: string;
      expectedUsers?: number;
      expectedAnnualValue?: number;
      notes?: string;
      consentConfirmed: boolean;
      hp?: string;
    }
  ) =>
    publicApi.post(
      `/public/referral/link/${encodeURIComponent(companySlug)}/${encodeURIComponent(code)}/lead`,
      payload
    ),
};
