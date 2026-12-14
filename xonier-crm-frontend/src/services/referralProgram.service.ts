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
};
