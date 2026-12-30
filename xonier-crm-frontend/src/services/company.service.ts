import api from "../lib/axios";
import {
  ApiResponse,
  SelfRegisterResponse,
  CompanySelfRegisterPayload,
  VerifyOtpPayload,
  VerifyOtpResponse,
  ResendOtpPayload,
  ResendOtpResponse,
  CompanyCreatePayload,
  CreateCompanyResponse,
  CompanyFilterParams,
  CompanyStats,
  Company,
  CompanyUpdatePayload,
  MessageResponse,
  CompanyDeletedFilterParams,
} from "../types/company/company.types";

import { COMPANY_STATUS } from "../constants/enum";
import { CompanySetting, CompanySettingUpdatePayload } from "../types/companySetting/company.types";

const CompanyService = {
  selfRegister: (
    payload: CompanySelfRegisterPayload,
  ): Promise<ApiResponse<SelfRegisterResponse>> =>
    api.post("/companies/register", payload),

  verifyOtp: (
    payload: VerifyOtpPayload,
  ): Promise<ApiResponse<VerifyOtpResponse>> =>
    api.post("/companies/verify-otp", payload),

  resendOtp: (
    payload: ResendOtpPayload,
  ): Promise<ApiResponse<ResendOtpResponse>> =>
    api.post("/companies/resend-otp", payload),

  create: (
    payload: CompanyCreatePayload,
  ): Promise<ApiResponse<CreateCompanyResponse>> =>
    api.post("/companies/", payload),

  getAll: (
    params?: CompanyFilterParams,
  ) =>
    api.get("/companies/", { params }),
  
 getAllByCompanyId: (
  companyId: string,
  params?: CompanyFilterParams
) => api.get(`/companies/${companyId}/users`, { params }),


  getAllDeleted: (
    params?: CompanyDeletedFilterParams,
  ) =>
    api.get("/companies/deleted", { params }),

  getStats: (): Promise<ApiResponse<CompanyStats>> =>
    api.get("/companies/stats"),

  getById: (companyId: string) =>
    api.get(`/companies/${companyId}`),

  getDeletedCompanyById: (companyId: string) =>
    api.get(`/companies/${companyId}/deleted`),

  update: (
    companyId: string,
    payload: CompanyUpdatePayload,
  ): Promise<ApiResponse<Company>> =>
    api.patch(`/companies/${companyId}`, payload),

  suggestCode: (companyObjectId: string) =>
    api.get(`/companies/${companyObjectId}/code-suggestion`),

  updateCode: (companyObjectId: string, companyId: string) =>
    api.patch(`/companies/${companyObjectId}`, { companyId }),

  updateStatus: (
    companyId: string,
    status: COMPANY_STATUS,
  ): Promise<ApiResponse<MessageResponse>> =>
    api.patch(`/companies/${companyId}/status`, null, { params: { status } }),

  softDelete: (companyId: string): Promise<ApiResponse<MessageResponse>> =>
    api.delete(`/companies/${companyId}`),


  restore: (companyId: string): Promise<ApiResponse<MessageResponse>> =>
    api.patch(`/companies/${companyId}/restore`),

   getCompanyDetails: async (): Promise<CompanySetting> => {
    const response = await api.get("/companies/me/settings");
    return response.data.data;
  },

  updateCompanySettings: async (data: CompanySettingUpdatePayload): Promise<CompanySetting> => {
    const response = await api.patch("/companies/me/settings", data);
    return response.data.data;
  },

  uploadCompanyLogo: async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append("file", file);
    const response = await api.post("/companies/me/logo", formData);
    return response.data.data.logoFileId;
  },

  getCompanyLogo: async (): Promise<Blob> => {
    const response = await api.get("/companies/me/logo", { responseType: "blob" });
    return response.data;
  },

  getProjectFieldHeaders: async (): Promise<Record<string, Record<string, string>>> => {
    const response = await api.get("/companies/me/project-field-headers");
    return response.data?.data?.projectFieldHeaders ?? {};
  },

  getProjectFieldSettings: async (): Promise<{
    projectFieldConfigs: Record<
      string,
      {
        labels: Record<string, string>;
        hiddenFields: string[];
        extraFields: Array<{ key: string; label: string; type: string }>;
      }
    >;
    customProjectTypes: string[];
  }> => {
    const response = await api.get("/companies/me/project-field-headers");
    return {
      projectFieldConfigs: response.data?.data?.projectFieldConfigs ?? {},
      customProjectTypes: response.data?.data?.customProjectTypes ?? [],
    };
  },

  getProjectFieldConfigs: async (): Promise<
    Record<
      string,
      {
        labels: Record<string, string>;
        hiddenFields: string[];
        extraFields: Array<{ key: string; label: string; type: string }>;
      }
    >
  > => {
    const response = await api.get("/companies/me/project-field-headers");
    return response.data?.data?.projectFieldConfigs ?? {};
  },

  updateProjectFieldConfigs: async (
    projectFieldConfigs: Record<
      string,
      {
        labels: Record<string, string>;
        hiddenFields: string[];
        extraFields: Array<{ key: string; label: string; type: string }>;
      }
    >,
    customProjectTypes?: string[],
  ) => {
    const response = await api.put("/companies/me/project-field-headers", {
      projectFieldConfigs,
      customProjectTypes,
    });
    return {
      projectFieldConfigs: response.data?.data?.projectFieldConfigs ?? {},
      customProjectTypes: response.data?.data?.customProjectTypes ?? [],
    };
  },
  
};

export default CompanyService;
