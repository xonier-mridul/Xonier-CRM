"use client";

import React, { JSX, useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import axios from "axios";
import { usePermissions } from "@/src/hooks/usePermissions";
import { TaskService } from "@/src/services/tasks.service";
import { CategoryService } from "@/src/services/category.service";
import { StatusService } from "@/src/services/status.service";
import { useDispatch, useSelector } from "react-redux";
import {
  CreateTaskPayload,
  TASK_PRIORITY,
  TASK_ENTITY_TYPE,
  RECURRENCE_TYPE,
  CategoryOption,
  StatusOption,
} from "@/src/types/task/task.types";
import { User } from "@/src/types";
import { AuthService } from "@/src/services/auth.service";
import { RootState } from "@/src/store";
import { PERMISSIONS } from "@/src/constants/enum";
import UserSelect from "@/src/components/common/userselect";
import CrmEntityRecordPicker from "@/src/components/common/CrmEntityRecordPicker";
import { useTranslation } from "react-i18next";

const PRIORITY_CFG: Record<
  TASK_PRIORITY,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  [TASK_PRIORITY.LOW]: {
    label: "low",
    color: "#64748b",
    bg: "bg-slate-50   dark:bg-slate-900/30",
    border: "border-slate-200 dark:border-slate-700",
    dot: "bg-slate-400",
  },
  [TASK_PRIORITY.MEDIUM]: {
    label: "medium",
    color: "#f59e0b",
    bg: "bg-amber-50   dark:bg-amber-900/20",
    border: "border-amber-200 dark:border-amber-700",
    dot: "bg-amber-400",
  },
  [TASK_PRIORITY.HIGH]: {
    label: "high",
    color: "#f97316",
    bg: "bg-orange-50  dark:bg-orange-900/20",
    border: "border-orange-200 dark:border-orange-700",
    dot: "bg-orange-500",
  },
  [TASK_PRIORITY.URGENT]: {
    label: "urgent",
    color: "#ef4444",
    bg: "bg-rose-50    dark:bg-rose-900/20",
    border: "border-rose-200  dark:border-rose-700",
    dot: "bg-rose-500",
  },
};

const PAGE_SIZE =5; // must match your API's default limit

const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/30 focus:border-cyan-400 transition";
const selectCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/30 focus:border-cyan-400 transition";

function SectionCard({
  icon,
  title,
  children,
}: {
  icon: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-gray-50 dark:border-gray-700/80 flex items-center gap-2.5">
        <span className="text-base">{icon}</span>
        <h3 className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-widest">
          {title}
        </h3>
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-1 text-sm font-semibold text-gray-700 dark:text-gray-300">
        {label}
        {required && <span className="text-rose-500 text-xs">*</span>}
      </label>
      {children}
      {hint && (
        <p className="text-[11px] text-gray-400 dark:text-gray-500">{hint}</p>
      )}
    </div>
  );
}

const CreateTaskPage = (): JSX.Element => {
  const { t } = useTranslation();
  const router = useRouter();
  const { hasPermission } = usePermissions();

  const [isLoading, setIsLoading] = useState(false);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [userData, setUserData] = useState<User[]>([]);
  const [statuses, setStatuses] = useState<StatusOption[]>([]);
  const [deptContext, setDeptContext] = useState<{
    lockedToDepartment: boolean;
    department: { id: string; name: string } | null;
    categoryId: string | null;
  } | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [searchUser, setSearchUser] = useState<string>("");
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [hasMoreUsers, setHasMoreUsers] = useState(true);

  const pageRef = useRef<number>(1);
  const loadingRef = useRef<boolean>(false);
  const hasMoreRef = useRef<boolean>(true);
  const searchRef = useRef<string>("");
  const debounceTimer = useRef<NodeJS.Timeout | null>(null);

  const [form, setForm] = useState<CreateTaskPayload>({
    title: "",
    description: "",
    category: "",
    status: "",
    priority: TASK_PRIORITY.MEDIUM,
    entityType: undefined,
    entityId: "",
    entityName: "",
    assignedTo: [],
    dueDate: null,
    startDate: null,
    estimatedHours: undefined,
    isRecurring: false,
    recurrenceType: undefined,
    recurrenceEndsAt: null,
    tags: [],
    attachments: [],
    parentTask: null,
    order: 0,
  });

  const auth = useSelector((state: RootState) => state.auth);
  const canAssign = hasPermission(PERMISSIONS.assignTask);

  const set = <K extends keyof CreateTaskPayload>(
    k: K,
    v: CreateTaskPayload[K],
  ) => setForm((p) => ({ ...p, [k]: v }));


  useEffect(() => {
    (async () => {
      try {
        const ctxRes = await TaskService.getMyDepartmentContext();
        if (ctxRes.status === 200 && ctxRes.data?.data) {
          const ctx = ctxRes.data.data;
          setDeptContext({
            lockedToDepartment: Boolean(ctx.lockedToDepartment),
            department: ctx.department ?? null,
            categoryId: ctx.categoryId ?? null,
          });
          if (ctx.lockedToDepartment && ctx.categoryId) {
            setForm((p) => ({ ...p, category: ctx.categoryId }));
            const ctxStatuses: StatusOption[] = ctx.statuses ?? [];
            setStatuses(ctxStatuses);
            const def = ctxStatuses.find((s) => s.isDefault);
            if (def) setForm((p) => ({ ...p, status: def._id || def.id }));
            return;
          }
          if (ctx.categoryId) {
            setForm((p) => (p.category ? p : { ...p, category: ctx.categoryId }));
          }
        }
      } catch (e) {
        process.env.NEXT_PUBLIC_ENV === "development" && console.error(e);
      }

      try {
        const catRes = await CategoryService.getAll({
          currentPage: 1,
          pageLimit: 100,
          search: "",
        });
        if (catRes.status === 200) setCategories(catRes.data.data.data ?? []);
      } catch (e) {
        process.env.NEXT_PUBLIC_ENV === "development" && console.error(e);
      }
    })();
  }, []);


  useEffect(() => {
    if (deptContext?.lockedToDepartment) return;
    if (!form.category) {
      setStatuses([]);
      set("status", "");
      return;
    }
    (async () => {
      try {
        const statusRes = await StatusService.getById(form.category);
        if (statusRes.status === 200) {
          const data = statusRes.data.data ?? [];
          setStatuses(data);
          const defaultStatus = data.find((s: StatusOption) => s.isDefault);
          if (defaultStatus) set("status", defaultStatus._id || defaultStatus.id);
        }
      } catch (e) {
        process.env.NEXT_PUBLIC_ENV === "development" && console.error(e);
      }
    })();
  }, [form.category, deptContext?.lockedToDepartment]);

  // ── Core user fetch — reads from refs, never goes stale ──────────────────────
  const getUserData = useCallback(async () => {
    // Guard: skip if already loading or no more pages
    if (loadingRef.current || !hasMoreRef.current) return;

    loadingRef.current = true;
    setLoadingUsers(true);

    try {
      const result = await AuthService.getAllTeamUsers({
        search: searchRef.current,
        page: pageRef.current,
      });

      if (result.status === 200) {
        const newUsers: User[] = result.data.data ?? [];

        // Append or replace depending on whether this is the first page
        setUserData((prev) =>
          pageRef.current === 1 ? newUsers : [...prev, ...newUsers],
        );

        // If the API returned fewer items than a full page, we've reached the end
        if (newUsers.length < PAGE_SIZE) {
          hasMoreRef.current = false;
          setHasMoreUsers(false);
        } else {
          // Advance the page counter for the next call
          pageRef.current += 1;
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      loadingRef.current = false;
      setLoadingUsers(false);
    }
  }, []);

  // ── Initial load ─────────────────────────────────────────────────────────────
  useEffect(() => {
    getUserData();
  }, [getUserData]);

  // ── Re-fetch when search changes (debounced) ─────────────────────────────────
  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    debounceTimer.current = setTimeout(() => {
      // Reset pagination state before fetching
      searchRef.current = searchUser;
      pageRef.current = 1;
      hasMoreRef.current = true;
      loadingRef.current = false; // release the guard so the new fetch can proceed
      setHasMoreUsers(true);
      setUserData([]);
      getUserData();
    }, 300);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [searchUser, getUserData]);

  // ── Infinite scroll handler ──────────────────────────────────────────────────
  const handleUserScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    const nearBottom = scrollHeight - scrollTop <= clientHeight + 40;

    if (nearBottom && !loadingRef.current && hasMoreRef.current) {
      getUserData();
    }
  };

  // ── Tags ─────────────────────────────────────────────────────────────────────
  const addTag = () => {
    const t = tagInput.trim().toLowerCase().replace(/\s+/g, "-");
    if (t && !form.tags.includes(t)) set("tags", [...form.tags, t]);
    setTagInput("");
  };

  // ── Validation ───────────────────────────────────────────────────────────────
  const validate = (): boolean => {
    if (!form.title.trim()) { setErr("Title is required"); return false; }
    if (!form.category) { setErr("Category is required"); return false; }
    if (form.assignedTo.length === 0) { setErr("Assignee is required"); return false; }
    if (form.isRecurring && !form.recurrenceType) {
      setErr("Recurrence type is required when task is recurring"); return false;
    }
    if (
      form.startDate && form.dueDate &&
      new Date(form.startDate) > new Date(form.dueDate)
    ) {
      setErr("Start date cannot be after due date"); return false;
    }
    return true;
  };

  // ── User map for display ─────────────────────────────────────────────────────
  const userMap = React.useMemo(() => {
    const map: Record<string, { firstName: string; lastName?: string }> = {};
    userData.forEach((u) => {
      if (u.id) map[u.id] = { firstName: u.firstName, lastName: u.lastName };
    });
    return map;
  }, [userData]);

  // ── Submit ───────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    setErr(null);
    if (!validate()) return;
    setIsLoading(true);
    try {
      const payload = {
        ...form,
        dueDate: form.dueDate || undefined,
        startDate: form.startDate || undefined,
        recurrenceEndsAt: form.recurrenceEndsAt || undefined,
        parentTask: form.parentTask || undefined,
        entityId: form.entityId || undefined,
        entityName: form.entityName || undefined,
        entityType: form.entityType || undefined,
        status: form.status || undefined,
      };
      const res = await TaskService.create(payload);
      if (res.status === 200 || res.status === 201) {
        toast.success("Task created successfully");
        router.push("/task");
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const msg = error.response?.data?.message ?? "Something went wrong";
        setErr(typeof msg === "string" ? msg : Array.isArray(msg) ? msg[0] : "Something went wrong");
        toast.error(typeof msg === "string" ? msg : "Something went wrong");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const canCreate = hasPermission(PERMISSIONS.createTask);

  // ────────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen">
      <div className="bg-white dark:bg-gray-700 dark:backdrop-blur-sm p-6 rounded-xl border border-slate-900/10 w-full mb-10">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center shadow-md shadow-cyan-200 dark:shadow-cyan-900/40">
                <span className="text-white text-sm">✏️</span>
              </div>
              <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                {t("create_task")}
              </h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 ml-12">
              {t("fill_in_the_details_to_add")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-6 items-start">

          {/* ── Left column (2/3) ── */}
          <div className="col-span-2 space-y-5">

            <SectionCard icon="📝" title={t("basic_information")}>
              <Field label={t("title")} required>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder={t("enter_a_clear_descriptive_title")}
                  className={inputCls}
                  autoFocus
                />
              </Field>

              <Field label={t("description_2")}>
                <textarea
                  value={form.description ?? ""}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder={t("describe_the_task_acceptance_criteria_context")}
                  rows={4}
                  className={`${inputCls} resize-none`}
                />
              </Field>

              <div className="grid grid-cols-2 gap-4">
                {deptContext?.lockedToDepartment && deptContext.department ? (
                  <Field
                    label="Department"
                    hint="Tasks you create are automatically assigned to your department."
                  >
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-sm font-semibold text-teal-800 dark:text-teal-200">
                      <span className="truncate">{deptContext.department.name}</span>
                      <span className="shrink-0 rounded-full bg-teal-100 dark:bg-teal-900/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                        Auto
                      </span>
                    </div>
                  </Field>
                ) : (
                  <Field label="Department" required>
                    <select
                      value={form.category}
                      onChange={(e) => set("category", e.target.value)}
                      className={selectCls}
                    >
                      <option value="">Select department...</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                <Field label={t("status")} hint={!form.category ? "Select a department first" : undefined}>
                  <select
                    value={form.status ?? ""}
                    onChange={(e) => set("status", e.target.value)}
                    disabled={!form.category || statuses.length === 0}
                    className={`${selectCls} disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    <option value="">{t("auto_default_status")}</option>
                    {statuses.map((s) => (
                      <option key={s._id || s.id} value={s._id || s.id}>
                        {s.icon} {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </SectionCard>

            <SectionCard icon="📅" title={t("scheduling")}>
              <div className="grid grid-cols-2 gap-4">
                <Field label={t("start_date")}>
                  <input
                    type="date"
                    onChange={(e) => set("startDate", new Date(e.target.value))}
                    className={inputCls}
                  />
                </Field>
                <Field label={t("due_date")}>
                  <input
                    type="date"
                    onChange={(e) => set("dueDate", new Date(e.target.value))}
                    className={inputCls}
                  />
                </Field>
              </div>

              <Field label={t("estimated_hours")} hint="Decimal values allowed, e.g. 2.5">
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={form.estimatedHours ?? ""}
                  onChange={(e) =>
                    set("estimatedHours", e.target.value ? Number(e.target.value) : undefined)
                  }
                  placeholder="0.0"
                  className={inputCls}
                />
              </Field>

              <div
                className={`flex items-start gap-3 p-4 rounded-xl border transition-all cursor-pointer select-none ${form.isRecurring ? "bg-cyan-50 dark:bg-cyan-900/20 border-cyan-200 dark:border-cyan-700" : "bg-gray-50 dark:bg-gray-900/50 border-gray-100 dark:border-gray-700"}`}
                onClick={() => {
                  set("isRecurring", !form.isRecurring);
                  if (form.isRecurring) {
                    set("recurrenceType", undefined);
                    set("recurrenceEndsAt", null);
                  }
                }}
              >
                <div
                  className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${form.isRecurring ? "bg-cyan-600 border-cyan-600" : "border-gray-300 dark:border-gray-500"}`}
                >
                  {form.isRecurring && (
                    <span className="text-white text-xs font-bold leading-none">✓</span>
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-white">{t("recurring_task")}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t("this_task_repeats_on_a_schedule")}</p>
                </div>
              </div>

              {form.isRecurring && (
                <div className="grid grid-cols-2 gap-4 pl-4 ml-1 border-l-2 border-cyan-300 dark:border-cyan-600">
                  <Field label={t("recurrence_type")} required>
                    <select
                      value={form.recurrenceType ?? ""}
                      onChange={(e) =>
                        set("recurrenceType", (e.target.value as RECURRENCE_TYPE) || undefined)
                      }
                      className={selectCls}
                    >
                      <option value="">{t("select")}</option>
                      {Object.values(RECURRENCE_TYPE).map((r) => (
                        <option key={r} value={r}>
                          {r.charAt(0).toUpperCase() + r.slice(1)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("ends_at")}>
                    <input
                      type="date"
                      onChange={(e) => set("recurrenceEndsAt", new Date(e.target.value))}
                      className={inputCls}
                    />
                  </Field>
                </div>
              )}
            </SectionCard>

            <SectionCard icon="🔗" title={t("link_to_crm_entity")}>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label={t("entity_type")}>
                  <select
                    value={form.entityType ?? ""}
                    onChange={(e) => {
                      const nextType = (e.target.value as TASK_ENTITY_TYPE) || undefined;
                      setForm((prev) => ({
                        ...prev,
                        entityType: nextType,
                        entityId: "",
                        entityName: "",
                      }));
                    }}
                    className={selectCls}
                  >
                    <option value="">{t("none")}</option>
                    {Object.values(TASK_ENTITY_TYPE).map((et) => (
                      <option key={et} value={et}>
                        {et.charAt(0).toUpperCase() + et.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>
                {form.entityType === TASK_ENTITY_TYPE.LEAD ||
                form.entityType === TASK_ENTITY_TYPE.DEAL ? (
                  <div className="md:col-span-2">
                    <Field
                      label={
                        form.entityType === TASK_ENTITY_TYPE.LEAD
                          ? "Linked Lead"
                          : "Linked Deal"
                      }
                    >
                      <CrmEntityRecordPicker
                        entityType={
                          form.entityType === TASK_ENTITY_TYPE.LEAD ? "lead" : "deal"
                        }
                        value={form.entityId ?? ""}
                        displayName={form.entityName ?? ""}
                        onChange={(entityId, entityName) =>
                          setForm((prev) => ({
                            ...prev,
                            entityId,
                            entityName,
                          }))
                        }
                      />
                    </Field>
                  </div>
                ) : (
                  <>
                    <Field label={t("entity_id")}>
                      <input
                        type="text"
                        value={form.entityId ?? ""}
                        onChange={(e) => set("entityId", e.target.value)}
                        placeholder={t("objectid")}
                        className={inputCls}
                        disabled={!form.entityType}
                      />
                    </Field>
                    <Field label={t("entity_name")}>
                      <input
                        type="text"
                        value={form.entityName ?? ""}
                        onChange={(e) => set("entityName", e.target.value)}
                        placeholder={t("display_name")}
                        className={inputCls}
                        disabled={!form.entityType}
                      />
                    </Field>
                  </>
                )}
              </div>
            </SectionCard>
          </div>

          {/* ── Right column (1/3) ── */}
          <div className="space-y-5">

            <SectionCard icon="🎯" title={t("priority_2")}>
              <div className="grid grid-cols-2 gap-2">
                {Object.values(TASK_PRIORITY).map((p) => {
                  const cfg = PRIORITY_CFG[p];
                  const active = form.priority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => set("priority", p)}
                      className={`flex items-center gap-2 px-3 py-3 rounded-xl border-2 text-xs font-bold transition-all ${active ? `${cfg.bg} ${cfg.border} shadow-sm` : "border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-gray-200 dark:hover:border-gray-600"}`}
                      style={active ? { color: cfg.color } : {}}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${active ? cfg.dot : "bg-gray-300 dark:bg-gray-600"}`} />
                      {t(cfg.label)}
                    </button>
                  );
                })}
              </div>
            </SectionCard>

            <SectionCard icon="🏷️" title={t("tags")}>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); addTag(); }
                  }}
                  placeholder={t("add_tag_and_press_enter")}
                  className={`${inputCls} flex-1`}
                />
                <button
                  type="button"
                  onClick={addTag}
                  className="px-3.5 py-2.5 rounded-xl text-sm font-bold text-cyan-600 bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-900/30 dark:hover:bg-cyan-900/50 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-700 transition whitespace-nowrap"
                >
                  {t("add")}
                </button>
              </div>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {form.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-cyan-50 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-300 border border-cyan-100 dark:border-cyan-800"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => set("tags", form.tags.filter((t) => t !== tag))}
                        className="text-cyan-300 hover:text-cyan-600 dark:hover:text-cyan-200 leading-none transition text-sm"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard icon="👥" title={t("assign_users")}>
              <div className="space-y-3">

                {/* Assign to me */}
                <button
                  type="button"
                  onClick={() => {
                    const myId = auth.user?._id || auth.user?.id;
                    if (!myId) return;
                    if (!form.assignedTo.includes(myId))
                      set("assignedTo", [...form.assignedTo, myId]);
                  }}
                  className="w-full px-3 py-2 text-sm font-semibold rounded-xl border border-cyan-200 bg-cyan-50 text-cyan-600 hover:bg-cyan-100 dark:bg-cyan-900/30 dark:border-cyan-700 dark:text-cyan-400 transition"
                >
                  {t("assign_to_me")}
                </button>

                {/* Selected users */}
                {form.assignedTo.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {form.assignedTo.map((userId) => {
                      const user = userMap[userId];
                      return (
                        <span
                          key={userId}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-cyan-50 text-cyan-600 border border-cyan-200 dark:bg-cyan-900/30 dark:border-cyan-700 dark:text-cyan-300"
                        >
                          👤 {userId === auth.user?._id ? "You" : user?.firstName || "User"}
                          <button
                            type="button"
                            onClick={() =>
                              set("assignedTo", form.assignedTo.filter((id) => id !== userId))
                            }
                            className="text-cyan-400 hover:text-red-500 ml-1"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Paginated user list — only visible to users with assignTask permission */}
                {canAssign && (
                  
                  <UserSelect
                    mode="multiple"
                    value={form.assignedTo}
                    onChange={(ids) => set("assignedTo", ids)}
                    showList={true}
                    currentUserId={auth.user?._id}
                    placeholder={t("search_users")}
                  />
                )}
              </div>
            </SectionCard>

          </div>
        </div>

        {/* Error banner */}
        <div className="mt-2">
          {err && (
            <div className="mb-6 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-100 dark:border-rose-800/50 text-sm text-rose-600 dark:text-rose-400 font-medium">
              <span>⚠️</span> {err}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex justify-end gap-3 mt-8 pt-6 border-t border-gray-100 dark:border-gray-700">
          <button
            type="button"
            onClick={() => router.back()}
            className="px-6 py-3 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition"
          >
            {t("cancel")}
          </button>
          {canCreate ? (
            <button
              type="button"
              disabled={isLoading || !form.title.trim() || !form.category}
              onClick={handleSubmit}
              className="flex items-center gap-2 px-7 py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-cyan-600 to-cyan-600 hover:from-cyan-700 hover:to-cyan-700 active:scale-[0.97] transition-all shadow-lg shadow-cyan-200 dark:shadow-cyan-900/40 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none"
            >
              {isLoading ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                  {t("creating")}
                </>
              ) : (
                <>{t("create_task")}</>
              )}
            </button>
          ) : (
            <div className="px-6 py-3 rounded-xl bg-gray-100 dark:bg-gray-700 text-center text-xs text-gray-400 font-medium">
              {t("no_permission_to_create_tasks")}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

export default CreateTaskPage;
