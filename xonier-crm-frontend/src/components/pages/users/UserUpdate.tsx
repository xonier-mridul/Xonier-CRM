import React, { useEffect, useRef, useState } from "react";
import Input from "../../ui/Input";
import { passwordCheck, USER_STATUS, UserUpdatePageProps } from "@/src/types";
import { SUPER_ADMIN_ROLE_CODE } from "@/src/constants/constants";
import { FaXmark } from "react-icons/fa6";
import FormButton from "../../ui/FormButton";
import ErrorComponent from "../../ui/ErrorComponent";
import Skeleton from "react-loading-skeleton";
import Select, { SelectOption } from "../../ui/Select";
import { Company } from "@/src/types/company/company.types";
import { IoCheckmarkCircle } from "react-icons/io5";
import { FaRegCircle } from "react-icons/fa";
import { useTranslation } from "react-i18next";
import UserAvatarUploader from "./UserAvatarUploader";

interface ExtendedUserUpdatePageProps extends UserUpdatePageProps {
  companyData: Company[];
  companyLoading: boolean;
  onCompanyScrollEnd: () => void;
  companyHasMore: boolean;
  isAdmin: boolean;
  isRoleLoading: boolean;
  isCompanyAdmin: boolean | undefined;
  formData: any;
  handleChange: any;
  checks: passwordCheck[];
  departments?: Array<{ id: string; name: string }>;
  teams?: Array<{ id: string; name: string; departmentId?: string }>;
  userId?: string;
  profilePicture?: string | null;
}

const UserUpdate = ({
  isCompanyAdmin,
  isRoleLoading,
  formData,
  isLoading,
  handleChange,
  handleRemoveRole,
  handleUserRoleChange,
  roleData,
  loading,
  handleSubmit,
  err,
  handleStatus,
  handleStatusChange,
  statusData,
  statusErr,
  statusLoading,
  passwordData,
  handlePassChange,
  handlePasswordSubmit,
  passErr,
  isPassLoading,
  isAdmin,
  companyData,
  companyLoading,
  onCompanyScrollEnd,
  companyHasMore,
  checks,
  departments = [],
  teams = [],
  userId = "",
  profilePicture = null,
}: ExtendedUserUpdatePageProps) => {
  const { t } = useTranslation();
  const companyDropdownRef = useRef<HTMLDivElement>(null);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [companySearch, setCompanySearch] = useState("");
  const listRef = useRef<HTMLUListElement>(null);

  const selectedCompany = companyData.find(
    (c) => c.id === formData.companyId || c.companyId === formData.companyId
  );

  const filteredCompanies = companyData.filter((c) =>
    c.companyName.toLowerCase().includes(companySearch.toLowerCase())
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        companyDropdownRef.current &&
        !companyDropdownRef.current.contains(e.target as Node)
      ) {
        setCompanyOpen(false);
        setCompanySearch("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (nearBottom && companyHasMore && !companyLoading) {
      onCompanyScrollEnd();
    }
  };

  const handleCompanySelect = (companyId: string) => {
    handleChange({
      target: { name: "companyId", value: companyId },
    } as React.ChangeEvent<HTMLInputElement>);
    setCompanyOpen(false);
    setCompanySearch("");
  };

  const handleClearCompany = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleChange({
      target: { name: "companyId", value: "" },
    } as React.ChangeEvent<HTMLInputElement>);
  };

  const isPasswordValid = checks.every((check) => check.valid);
  const hasPasswordInput =
    passwordData.password.trim().length > 0 ||
    passwordData.confirmPassword.trim().length > 0;
  const isPasswordBlocked =
    hasPasswordInput &&
    (!isPasswordValid ||
      passwordData.confirmPassword.trim() !== passwordData.password.trim());

  return (
    <>
      <form onSubmit={handleSubmit} className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <h2 className="text-slate-900 dark:text-white font-medium text-2xl capitalize">
            {t("update_user_information")}
          </h2>

          {err && <ErrorComponent error={err} />}

          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-5 flex flex-col gap-4 w-full">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {!isLoading && userId && (
                <UserAvatarUploader
                  userId={userId}
                  initialAvatar={profilePicture}
                  firstName={formData.firstName}
                  lastName={formData.lastName}
                  variant="form-row"
                />
              )}
              {!isLoading ? (
                <Input
                  label={t("first_name")}
                  type="text"
                  name="firstName"
                  value={formData.firstName}
                  onChange={handleChange}
                  placeholder={t("first_name")}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <Skeleton height={14} width={80} />
                  <Skeleton height={34} width={500} />
                </div>
              )}

              {!isLoading ? (
                <Input
                  label={t("last_name")}
                  type="text"
                  name="lastName"
                  value={formData.lastName}
                  onChange={handleChange}
                  placeholder={t("last_name")}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <Skeleton height={14} width={80} />
                  <Skeleton height={34} width={500} />
                </div>
              )}

              {!isLoading ? (
                <Input
                  label={t("email")}
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder={t("email")}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <Skeleton height={14} width={80} />
                  <Skeleton height={34} width={500} />
                </div>
              )}

              {!isLoading ? (
                <Input
                  label={t("phone")}
                  type="text"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder={t("phone")}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <Skeleton height={14} width={80} />
                  <Skeleton height={34} width={500} />
                </div>
              )}

              {(isAdmin || isCompanyAdmin) &&
                (!isRoleLoading ? (
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      {t("user_role")}
                    </label>
                    <select
                      onChange={handleUserRoleChange}
                      className="w-full px-3 py-2 rounded-md border bg-white dark:bg-gray-700 text-black dark:text-white border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    >
                      <option value="">{t("select_user_role")}</option>
                      {roleData.map((role: any) => (
                        <option
                          key={role.id}
                          value={role.id}
                          hidden={role.code === SUPER_ADMIN_ROLE_CODE}
                          disabled={role.code === SUPER_ADMIN_ROLE_CODE}
                        >
                          {role.name}
                        </option>
                      ))}
                    </select>
                    {formData.userRole.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {formData.userRole.map((roleId: string) => {
                          const role = roleData.find(
                            (r: any) => r.id === roleId
                          );
                          if (!role) return null;
                          return (
                            <span
                              key={roleId}
                              className="flex items-center gap-2 px-3 py-1 bg-cyan-100 text-cyan-700 rounded-full text-sm"
                            >
                              {role.name}
                              <button
                                type="button"
                                onClick={() => handleRemoveRole(roleId)}
                                className="hover:text-red-500 transition"
                              >
                                <FaXmark size={12} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      {t("user_role")}
                    </label>

                    <div className="px-3 py-2 border border-slate-200 rounded-md flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse"></span>
                      <span className="text-sm text-gray-500 dark:text-gray-400">
                        Loading...
                      </span>

                    </div>
                  </div>

                ))}




              {!isAdmin && !isLoading && (departments.length > 0 || teams.length > 0) && (
                <>
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      Department
                    </label>
                    <select
                      name="departmentId"
                      value={formData.departmentId || ""}
                      onChange={(e) => {
                        const deptId = e.target.value;
                        handleChange({ target: { name: "departmentId", value: deptId } });
                        const currentTeam = teams.find((tm) => tm.id === formData.teamId);
                        if (deptId && currentTeam && currentTeam.departmentId !== deptId) {
                          handleChange({ target: { name: "teamId", value: "" } });
                        }
                      }}
                      className="w-full px-3 py-2 rounded-md border bg-white dark:bg-gray-700 text-black dark:text-white border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    >
                      <option value="">Unassigned</option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      Team <span className="text-xs text-gray-400 font-normal">(Optional)</span>
                    </label>
                    <select
                      name="teamId"
                      value={formData.teamId || ""}
                      onChange={(e) => {
                        const teamId = e.target.value;
                        handleChange({ target: { name: "teamId", value: teamId } });
                        const picked = teams.find((tm) => tm.id === teamId);
                        if (picked?.departmentId && !formData.departmentId) {
                          handleChange({ target: { name: "departmentId", value: picked.departmentId } });
                        }
                      }}
                      className="w-full px-3 py-2 rounded-md border bg-white dark:bg-gray-700 text-black dark:text-white border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    >
                      <option value="">No team selected</option>
                      {teams
                        .filter((tm) => !formData.departmentId || tm.departmentId === formData.departmentId)
                        .map((tm) => (
                          <option key={tm.id} value={tm.id}>
                            {tm.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </>
              )}

              {isAdmin && (!isLoading ? (
                <div className="flex flex-col gap-1 w-full" ref={companyDropdownRef}>
                  <label className="text-sm font-medium text-gray-700 dark:text-gray-200 capitalize">
                    {t("company")}
                  </label>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setCompanyOpen((p) => !p)}
                      className="w-full px-3 py-2 rounded-md border bg-white dark:bg-gray-700 text-left text-sm border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500 flex items-center justify-between"
                    >
                      <span
                        className={
                          selectedCompany
                            ? "text-black dark:text-white"
                            : "text-gray-400"
                        }
                      >
                        {selectedCompany
                          ? selectedCompany.companyName
                          : "Select company"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {selectedCompany && (
                          <span
                            onClick={handleClearCompany}
                            className="text-gray-400 hover:text-red-500 transition-colors p-0.5 rounded"
                          >
                            <FaXmark size={11} />
                          </span>
                        )}
                        <svg
                          className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${companyOpen ? "rotate-180" : ""}`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M19 9l-7 7-7-7"
                          />
                        </svg>
                      </div>
                    </button>

                    {companyOpen && (
                      <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl shadow-xl overflow-hidden">
                        <div className="p-2 border-b border-gray-100 dark:border-gray-700">
                          <input
                            autoFocus
                            type="text"
                            value={companySearch}
                            onChange={(e) => setCompanySearch(e.target.value)}
                            placeholder={t("search_company")}
                            className="w-full px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                          />
                        </div>

                        <ul
                          ref={listRef}
                          onScroll={handleListScroll}
                          className="max-h-52 overflow-y-auto divide-y divide-gray-50 dark:divide-gray-700/50"
                        >
                          <li>
                            <button
                              type="button"
                              onClick={() => handleCompanySelect("")}
                              className="w-full text-left px-4 py-2.5 text-sm text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                            >
                              {t("no_company")}
                            </button>
                          </li>

                          {filteredCompanies.length > 0 ? (
                            filteredCompanies.map((company) => {
                              const id = company.id ?? company.companyId;
                              const isSelected = formData.companyId === id;
                              return (
                                <li key={id}>
                                  <button
                                    type="button"
                                    onClick={() => handleCompanySelect(id)}
                                    className={`w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center justify-between ${isSelected
                                        ? "bg-cyan-50 dark:bg-cyan-900/20 text-cyan-700 dark:text-cyan-300"
                                        : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                                      }`}
                                  >
                                    <div className="flex flex-col min-w-0">
                                      <span className="font-medium truncate">
                                        {company.companyName}
                                      </span>
                                      <span className="text-xs text-gray-400 dark:text-gray-500 truncate">
                                        {company.companyId}
                                      </span>
                                    </div>
                                    {isSelected && (
                                      <svg
                                        className="w-4 h-4 text-cyan-500 flex-shrink-0 ml-2"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          strokeWidth={2}
                                          d="M5 13l4 4L19 7"
                                        />
                                      </svg>
                                    )}
                                  </button>
                                </li>
                              );
                            })
                          ) : (
                            <li className="px-4 py-6 text-center text-sm text-gray-400">
                              {t("no_companies_found")}
                            </li>
                          )}

                          {companyLoading && (
                            <li className="px-4 py-3 flex items-center justify-center gap-2 text-xs text-gray-400">
                              <svg
                                className="animate-spin w-4 h-4"
                                viewBox="0 0 24 24"
                                fill="none"
                              >
                                <circle
                                  cx="12"
                                  cy="12"
                                  r="10"
                                  stroke="currentColor"
                                  strokeWidth="4"
                                  className="opacity-25"
                                />
                                <path
                                  fill="currentColor"
                                  className="opacity-75"
                                  d="M4 12a8 8 0 018-8v8z"
                                />
                              </svg>
                              {t("loading_more")}
                            </li>
                          )}

                          {!companyHasMore && companyData.length > 0 && (
                            <li className="px-4 py-2 text-center text-xs text-gray-400 dark:text-gray-500 border-t border-gray-100 dark:border-gray-700">
                              {t("all_companies_loaded")}
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <Skeleton height={14} width={80} />
                  <Skeleton height={34} width={500} />
                </div>
              ))}

              {err && (
                <div className="flex items-end col-span-1 md:col-span-2">
                  <p className="text-red-500 text-sm">{err}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {(isAdmin || isCompanyAdmin) && (
          <div className="flex flex-col gap-4">
            <h2 className="text-slate-900 dark:text-white font-medium text-2xl capitalize">
              {t("update_user_status")}
            </h2>
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-5 flex flex-col gap-4 w-full">
              <div className="grid grid-cols-1 gap-4">
                {isLoading ? (
                  <div className="flex flex-col gap-1">
                    <Skeleton height={14} width={80} />
                    <Skeleton height={34} width={1100} />
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-200">
                      {t("user_status")}
                    </label>
                    <select
                      onChange={handleStatusChange}
                      name="status"
                      value={statusData.status}
                      className="w-full px-3 py-2 rounded-md border capitalize bg-white dark:bg-gray-700 text-black dark:text-white border-gray-300 dark:border-gray-300/30 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    >
                      <option value="" hidden>
                        {t("select_user_status")}
                      </option>
                      <option value={USER_STATUS.ACTIVE}>
                        {USER_STATUS.ACTIVE}
                      </option>
                      <option value={USER_STATUS.INACTIVE}>
                        {USER_STATUS.INACTIVE}
                      </option>
                      <option value={USER_STATUS.DELETED}>
                        {USER_STATUS.DELETED}
                      </option>
                      <option value={USER_STATUS.SUSPENDED}>
                        {USER_STATUS.SUSPENDED}
                      </option>
                    </select>
                  </div>
                )}
                {statusErr && (
                  <div className="flex items-center justify-end w-full">
                    <p className="text-red-500 text-sm">{statusErr}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-4">
          <div className="flex items-baseline gap-2">
            <h2 className="text-slate-900 dark:text-white font-medium text-2xl capitalize">
              {t("update_user_password")}
            </h2>
            <span className="text-xs text-slate-400">(Optional — leave blank to keep current password)</span>
          </div>
          <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-5 flex flex-col gap-4 w-full">
            <div className="grid grid-cols-1 gap-4">
              <Input
                name="password"
                type="password"
                label={t("new_password")}
                onChange={handlePassChange}
                value={passwordData.password}
                placeholder={t("password_2")}
              />
              <Input
                name="confirmPassword"
                type="password"
                label={t("confirm_password")}
                onChange={handlePassChange}
                value={passwordData.confirmPassword}
                placeholder={t("confirm_password")}
              />
              {hasPasswordInput && (
                <div className="space-y-2">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-200 capitalize">{t("password_criteria")}</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {checks.map((check, index) => (
                      <div
                        key={index}
                        className={`flex items-center gap-2 text-sm ${check.valid ? "text-green-600" : "text-gray-400"}`}
                      >
                        {check.valid ? (
                          <IoCheckmarkCircle className="text-lg shrink-0" />
                        ) : (
                          <FaRegCircle className="text-sm shrink-0" />
                        )}
                        <span>{check.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {passErr && (
                <div className="flex w-full items-center justify-end">
                  <p className="text-red-500 text-sm">{passErr}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Single unified Save Changes button at the bottom */}
        <div className="flex justify-end pt-2">
          <FormButton
            className="w-full sm:w-auto sm:min-w-[220px]"
            isLoading={loading}
            disabled={
              isLoading ||
              formData.firstName === "" ||
              formData.lastName === "" ||
              formData.email === "" ||
              formData.phone === "" ||
              formData.userRole.length <= 0 ||
              isPasswordBlocked
            }
          >
            Save Changes
          </FormButton>
        </div>
      </form>
    </>
  );
};

export default UserUpdate;