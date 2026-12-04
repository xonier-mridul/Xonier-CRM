import { useMemo } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/src/store";
import checkRole from "@/src/app/utils/roleCheck.utils";

const LEADERSHIP_ROLE_CODES = new Set([
  "SUPER_ADMIN",
  "COMPANY_ADMIN",
  "ADMIN",
  "MANAGER",
]);

export const usePermissions = () => {
  const roles = useSelector(
    (state: RootState) => state.auth?.user?.userRole || []
  );

  const hasPermission = useMemo(() => {
    return (permission: string) =>
      checkRole(permission, roles);
  }, [roles]);

  const canAccessReports = useMemo(() => {
    if (checkRole("report:read", roles)) return true;
    return roles.some((role: any) => {
      const code = String(role?.code || "").toUpperCase();
      if (!code || role?.status === false || role?.deletedAt) return false;
      if (LEADERSHIP_ROLE_CODES.has(code)) return true;
      if (code !== "USER" && role?.canManageBelow === true) {
        return true;
      }
      return false;
    });
  }, [roles]);

  return { hasPermission, canAccessReports };
};
