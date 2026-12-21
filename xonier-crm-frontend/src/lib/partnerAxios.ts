import axios from "axios";

const PARTNER_TOKEN_KEY = "partner_access_token";

export const getPartnerAccessToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(PARTNER_TOKEN_KEY);
};

// Browser-local keys written by the removed demo panels. They are shared by every
// partner using the same browser, so they are purged whenever the partner
// session changes.
const LEGACY_PARTNER_CACHE_KEYS = [
  "hrjee_referral_demo_leads",
  "hrjee_referral_lead_draft",
];

export const clearLegacyPartnerCache = () => {
  if (typeof window === "undefined") return;
  LEGACY_PARTNER_CACHE_KEYS.forEach((key) => localStorage.removeItem(key));
};

export const setPartnerAccessToken = (token: string | null) => {
  if (typeof window === "undefined") return;
  // A different partner (or logout) must never inherit the previous session's cache.
  clearLegacyPartnerCache();
  if (token) {
    localStorage.setItem(PARTNER_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(PARTNER_TOKEN_KEY);
  }
};

/**
 * Strictly isolated Axios client for external Partner Portal calls (/api/partner/*).
 * Never shares tokens, interceptors, or redirects with the internal CRM axios client.
 */
const partnerApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_BASE_URL,
  withCredentials: true,
});

partnerApi.interceptors.request.use((config) => {
  const token = getPartnerAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let isPartnerRefreshing = false;
let partnerQueue: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

const flushPartnerQueue = (error: unknown) => {
  partnerQueue.forEach((p) => (error ? p.reject(error) : p.resolve()));
  partnerQueue = [];
};

partnerApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const url: string = originalRequest?.url || "";

    if (url.includes("/partner/auth/login") || url.includes("/partner/auth/refresh")) {
      return Promise.reject(error);
    }

    if (status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      if (isPartnerRefreshing) {
        return new Promise((resolve, reject) => {
          partnerQueue.push({
            resolve: () => resolve(partnerApi(originalRequest)),
            reject,
          });
        });
      }

      isPartnerRefreshing = true;
      try {
        const res = await axios.post(
          `${process.env.NEXT_PUBLIC_BASE_URL}/partner/auth/refresh`,
          {},
          { withCredentials: true }
        );
        const newToken = res.data?.data?.accessToken;
        if (newToken) {
          setPartnerAccessToken(newToken);
          partnerApi.defaults.headers.common["Authorization"] = `Bearer ${newToken}`;
        }
        flushPartnerQueue(null);
        return partnerApi(originalRequest);
      } catch (refreshError) {
        flushPartnerQueue(refreshError);
        setPartnerAccessToken(null);
        if (typeof window !== "undefined" && !window.location.pathname.startsWith("/partner/login")) {
          window.location.replace("/partner/login");
        }
        return Promise.reject(refreshError);
      } finally {
        isPartnerRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default partnerApi;
