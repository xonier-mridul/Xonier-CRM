"use client";
import extractErrorMessages from "@/src/app/utils/error.utils";
import { AuthService } from "@/src/services/auth.service";
import {
  passwordCheck,
  User,
  UserPasswordUpdatedByAdminPayload,
  UserRole,
  UserStatusPayload,
  UserUpdatePayload,
} from "@/src/types";
import axios from "axios";
import React, { JSX, useState, useEffect, ChangeEvent, FormEvent, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { ParamValue } from "next/dist/server/request/params";
import UserUpdate from "@/src/components/pages/users/UserUpdate";
import { toast } from "react-toastify";
import { RoleService } from "@/src/services/role.service";
import { TeamCategoryService } from "@/src/services/teamCategory.service";
import { TeamService } from "@/src/services/team.service";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "@/src/store";
import { Company } from "@/src/types/company/company.types";
import CompanyService from "@/src/services/company.service";

const COMPANY_PAGE_LIMIT = 10;

const page = (): JSX.Element => {
  const [err, setErr] = useState<string[] | string>("");
  const [statusErr, setStatusErr] = useState<string | string[]>("");
  const [passErr, setPassErr] = useState<string | string[]>("");
  const [userData, setUserData] = useState<User | null>(null);
  const [roleData, setRoleData] = useState<UserRole[]>([]);
  const [isRoleLoading, setIsRoleLoading] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isPassLoading, setIsPassLoading] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [initialForm, setInitialForm] = useState<UserUpdatePayload | null>(null);
  const [initialStatus, setInitialStatus] = useState<string>("");
  const [savingAll, setSavingAll] = useState<boolean>(false);

  const [companyData, setCompanyData] = useState<Company[]>([]);
  const [companyLoading, setCompanyLoading] = useState<boolean>(false);
  const [companyPage, setCompanyPage] = useState<number>(1);
  const [companyHasMore, setCompanyHasMore] = useState<boolean>(true);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [teams, setTeams] = useState<Array<{ id: string; name: string; departmentId?: string }>>([]);



  const [statusData, setStatusData] = useState<UserStatusPayload>({
    status: "",
  });

  const [passwordData, setPasswordData] =
    useState<UserPasswordUpdatedByAdminPayload>({
      password: "",
      confirmPassword: "",
    });
  const [formData, setFormData] = useState<UserUpdatePayload>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    userRole: [],
    companyId: "",
    departmentId: "",
    teamId: "",
  });

  const params: ParamValue = useParams().id;
  const router = useRouter();
  const auth = useSelector((state: RootState) => state.auth);

  const getCompanyData = useCallback(
    async (page: number) => {
      if (companyLoading || !companyHasMore) return;
      setCompanyLoading(true);
      try {
        const result = await CompanyService.getAll({
          page,
          limit: COMPANY_PAGE_LIMIT,
        });
        if (result.status === 200) {
          const incoming: Company[] = result.data.data.data;
          const totalPages: number = result.data.data.totalPages;
          setCompanyData((prev) =>
            page === 1 ? incoming : [...prev, ...incoming]
          );
          setCompanyHasMore(page < totalPages);
        }
      } catch (error) {
        process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
        if (axios.isAxiosError(error)) {
          setErr(extractErrorMessages(error));
        } else {
          setErr(["Something went wrong"]);
        }
      } finally {
        setCompanyLoading(false);
      }
    },
    [companyLoading, companyHasMore]
  );

  const handleCompanyScrollEnd = useCallback(() => {
    if (!companyHasMore || companyLoading) return;
    const next = companyPage + 1;
    setCompanyPage(next);
    if (auth.isAdmin) {
      getCompanyData(next);
    }

  }, [companyHasMore, companyLoading, companyPage, getCompanyData]);

  const getRoleData = async () => {
    setIsRoleLoading(true)
    try {
      const result = await RoleService.getRolesWithoutPagination();
      if (result.status === 200) setRoleData(result.data.data);
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      // if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      // else setErr(["Something went wrong"]);
    } finally {
      setIsRoleLoading(false)
    }
  };

  const checks: passwordCheck[] = [
    {
      label: 'At least 8 characters',
      valid: passwordData.password.length >= 8,
    },
    {
      label: 'At least One uppercase letter',
      valid: /[A-Z]/.test(passwordData.password),

    },
    {
      label: 'At least One lowercase letter',
      valid: /[a-z]/.test(passwordData.password),

    },
    {
      label: 'At least One number',
      valid: /[0-9]/.test(passwordData.password),

    },
    {
      label: 'At least One special character',
      valid: /[!@#$%^&*(),.?":{}|<>]/.test(passwordData.password),

    },
  ]

  const user = async (): Promise<void> => {
    setIsLoading(true);
    try {
      const result = await AuthService.getUserById(params);
      if (result.status === 200) {
        const resultData = result.data.data;
        setUserData(resultData);
        const loadedForm: UserUpdatePayload = {
          firstName: resultData?.firstName ?? "",
          lastName: resultData?.lastName ?? "",
          email: resultData?.email ?? "",
          phone: resultData?.phone ?? "",
          userRole: resultData?.userRole?.map((item: any) => item.id) ?? [],
          companyId:
            typeof resultData?.companyId === "object"
              ? (resultData?.companyId?.id ?? resultData?.companyId?._id ?? "")
              : (resultData?.companyId ?? ""),
          departmentId: resultData?.departmentId ?? "",
          teamId: resultData?.teams?.[0]?.id ?? "",
        };
        const loadedStatus = resultData?.status ?? "";
        setFormData(loadedForm);
        setInitialForm(loadedForm);
        setStatusData({ status: loadedStatus });
        setInitialStatus(loadedStatus);
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    } finally {
      setIsLoading(false);
    }
  };

  const getOrgOptions = async () => {
    try {
      const [deptRes, teamRes] = await Promise.allSettled([
        TeamCategoryService.getAllWithoutPagination(),
        TeamService.getAll({ page: 1, limit: 100, search: "" }),
      ]);
      if (deptRes.status === "fulfilled" && deptRes.value?.status === 200) {
        const list = deptRes.value.data?.data ?? [];
        setDepartments(
          list.map((d: any) => ({ id: d.id ?? d._id, name: d.name })).filter((d: any) => d.id)
        );
      }
      if (teamRes.status === "fulfilled" && teamRes.value?.status === 200) {
        const raw = teamRes.value.data?.data;
        const list = Array.isArray(raw) ? raw : raw?.data ?? [];
        setTeams(
          list
            .map((t: any) => ({
              id: t.id ?? t._id,
              name: t.name,
              departmentId:
                typeof t.category === "object"
                  ? (t.category?.id ?? t.category?._id ?? "")
                  : (t.category ?? ""),
            }))
            .filter((t: any) => t.id)
        );
      }
    } catch {
      // Optional metadata
    }
  };

  useEffect(() => {
    user();
    getRoleData();
    getOrgOptions();
    if (auth.isAdmin) {

      getCompanyData(1);
    }
  }, []);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement> | { target: { name: string; value: string } }
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handlePassChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
  };

  const handleStatusChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const { name, value } = e.target;
    setStatusData((prev) => ({ ...prev, [name]: value }));
  };

  const handleUserRoleChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const roleId = e.target.value;
    if (formData.userRole.includes(roleId)) return;
    if (formData.userRole.length >= 1) {
      toast.info("Currently only one user role allowed");
      return;
    }
    setFormData((prev) => ({ ...prev, userRole: [...prev.userRole, roleId] }));
    e.target.value = "";
  };

  const handleRemoveRole = (roleId: string) => {
    setFormData((prev) => ({
      ...prev,
      userRole: prev.userRole.filter((id) => id !== roleId),
    }));
  };

  const isCompanyAdmin = auth.user?.userRole?.some(
    (role) => role.code === "COMPANY_ADMIN"
  );

  const handleSaveAll = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErr("");
    setStatusErr("");
    setPassErr("");

    const infoChanged =
      !initialForm || JSON.stringify(formData) !== JSON.stringify(initialForm);
    const statusChanged =
      Boolean(auth.isAdmin || isCompanyAdmin) &&
      Boolean(statusData.status) &&
      statusData.status !== initialStatus;
    const passwordEntered =
      passwordData.password.trim().length > 0 ||
      passwordData.confirmPassword.trim().length > 0;

    if (!infoChanged && !statusChanged && !passwordEntered) {
      toast.info("No changes to save");
      return;
    }

    if (passwordEntered) {
      if (!checks.every((c) => c.valid)) {
        setPassErr("Please meet all password criteria before saving.");
        return;
      }
      if (passwordData.password.trim() !== passwordData.confirmPassword.trim()) {
        setPassErr("Password and confirm password do not match.");
        return;
      }
    }

    setSavingAll(true);
    const updatedParts: string[] = [];

    try {
      if (infoChanged) {
        try {
          const result = await AuthService.update(params, formData);
          if (result.status === 200) {
            setInitialForm({ ...formData });
            updatedParts.push("profile info");
          }
        } catch (error) {
          if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
          else setErr(["Failed to update user information"]);
          return;
        }
      }

      if (statusChanged) {
        try {
          const result = await AuthService.updateStatus(params, statusData);
          if (result.status === 200) {
            setInitialStatus(statusData.status);
            updatedParts.push("status");
          }
        } catch (error) {
          if (axios.isAxiosError(error)) setStatusErr(extractErrorMessages(error));
          else setStatusErr(["Failed to update user status"]);
          return;
        }
      }

      if (passwordEntered) {
        try {
          const result = await AuthService.changePasswordByAdmin(
            params,
            passwordData
          );
          if (result.status === 200) {
            setPasswordData({ password: "", confirmPassword: "" });
            updatedParts.push("password");
          }
        } catch (error) {
          if (axios.isAxiosError(error)) setPassErr(extractErrorMessages(error));
          else setPassErr(["Failed to update password"]);
          return;
        }
      }

      if (updatedParts.length > 0) {
        toast.success(
          `${formData.firstName} ${formData.lastName} updated (${updatedParts.join(", ")}) successfully`
        );
        if (auth.isAdmin || isCompanyAdmin) {
          setTimeout(() => router.push("/users"), 1500);
        }
      }
    } finally {
      setSavingAll(false);
    }
  };

  return (
    <div>
      <UserUpdate
        formData={formData}
        isLoading={isLoading}
        isRoleLoading={isRoleLoading}
        handleChange={handleChange}
        handleUserRoleChange={handleUserRoleChange}
        handleRemoveRole={handleRemoveRole}
        roleData={roleData}
        handleSubmit={handleSaveAll}
        loading={savingAll}
        err={err}
        handleStatus={handleSaveAll}
        handleStatusChange={handleStatusChange}
        statusData={statusData}
        statusErr={statusErr}
        statusLoading={savingAll}
        passwordData={passwordData}
        handlePassChange={handlePassChange}
        handlePasswordSubmit={handleSaveAll}
        passErr={passErr}
        isPassLoading={savingAll}
        isAdmin={auth.isAdmin}
        isCompanyAdmin={isCompanyAdmin}
        companyData={companyData}
        companyLoading={companyLoading}
        companyHasMore={companyHasMore}
        onCompanyScrollEnd={handleCompanyScrollEnd}
        checks={checks}
        departments={departments}
        teams={teams}
        userId={String(params ?? "")}
        profilePicture={(userData as { profilePicture?: string | null } | null)?.profilePicture}
      />
    </div>
  );
};

export default page;