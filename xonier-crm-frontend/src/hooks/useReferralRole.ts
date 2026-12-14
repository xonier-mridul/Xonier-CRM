"use client";

import { useSelector } from "react-redux";
import { RootState } from "@/src/store";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useFeatures } from "@/src/hooks/useFeatures";
import { FEATURES, PERMISSIONS } from "@/src/constants/enum";

export function useReferralRole() {
  const auth = useSelector((state: RootState) => state.auth);
  const { hasPermission } = usePermissions();
  const { hasFeature, getLimit, isUnlimited } = useFeatures();

  const isSuperAdmin = !!auth.user?.userRole?.some((r) => r.code === "SUPER_ADMIN");
  const isCompanyAdmin = !!auth.user?.userRole?.some((r) => r.code === "COMPANY_ADMIN");

  const canManagePartners = isCompanyAdmin || hasPermission(PERMISSIONS.manageReferral);
  const canManageSettings = isCompanyAdmin || hasPermission(PERMISSIONS.settingsReferral);
  const canManagePayouts = isCompanyAdmin || hasPermission(PERMISSIONS.payoutReferral);
  const isHigherRole = canManagePartners || canManageSettings || canManagePayouts;
  const hasReferralFeature = hasFeature(FEATURES.REFERRAL);

  return {
    isSuperAdmin,
    isCompanyAdmin,
    isHigherRole,
    canManagePartners,
    canManageSettings,
    canManagePayouts,
    hasReferralFeature,
    partnerLimit: getLimit(FEATURES.REFERRAL),
    partnerUnlimited: isUnlimited(FEATURES.REFERRAL),
  };
}
