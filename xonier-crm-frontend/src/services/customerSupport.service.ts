import api from "../lib/axios";
import {
  CreateTicketPayload,
  TicketListParams,
  UpdateTicketPayload,
  UpdateTicketSettingsPayload,
} from "../types/customerSupport/customerSupport.types";

const clean = (params: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));

export const CustomerSupportService = {
  getAll: (params: TicketListParams) => api.get("/support-ticket/all", { params: clean({ ...params }) }),
  stats: () => api.get("/support-ticket/stats"),
  getById: (id: string) => api.get(`/support-ticket/get-by-id/${id}`),
  create: (payload: CreateTicketPayload) => api.post("/support-ticket/create", payload),
  update: (id: string, payload: UpdateTicketPayload) => api.put(`/support-ticket/update/${id}`, payload),
  assign: (id: string, assignedTo: string | null) => api.post(`/support-ticket/assign/${id}`, { assignedTo }),
  getComments: (id: string) => api.get(`/support-ticket/comments/${id}`),
  addComment: (id: string, message: string, isInternal: boolean) =>
    api.post(`/support-ticket/comments/${id}`, { message, isInternal }),
  delete: (id: string) => api.delete(`/support-ticket/delete/${id}`),
  getSettings: () => api.get("/support-ticket/settings"),
  updateSettings: (payload: UpdateTicketSettingsPayload) => api.put("/support-ticket/settings", payload),
  regenerateKey: () => api.post("/support-ticket/settings/regenerate-key"),
};

export const apiErrorMessage = (err: unknown, fallback = "Something went wrong"): string => {
  const anyErr = err as { response?: { data?: { message?: string; detail?: unknown } } };
  const data = anyErr?.response?.data;
  if (typeof data?.message === "string" && data.message) return data.message;
  if (typeof data?.detail === "string") return data.detail;
  if (Array.isArray(data?.detail) && data.detail[0]?.msg) return String(data.detail[0].msg);
  return fallback;
};
