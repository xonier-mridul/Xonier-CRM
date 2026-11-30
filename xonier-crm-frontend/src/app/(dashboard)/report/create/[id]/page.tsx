"use client";

import React, { JSX, useState, useEffect, useCallback, WheelEvent } from "react";
import { motion } from "framer-motion";
import { ClipboardCheck, ClipboardList, Sun, Moon, LockKeyhole, PencilLine, Target, Lightbulb, Hourglass, CircleCheck, RotateCw, ArrowRight, TriangleAlert, Timer, Sparkles, Plus, X, Check, Clock } from "lucide-react";
import { toast } from "react-toastify";
import { TaskReportService } from "@/src/services/taskReport.service";

import {
  TaskReport,
  TaskReportItem,
  WorkMood,
  TaskItemStatus,
} from "@/src/types/task/taskReport";
import axios, { AxiosError } from "axios";
import extractErrorMessages from "@/src/app/utils/error.utils";
import { useParams, useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import { RootState } from "@/src/store";
import { useTranslation } from "react-i18next";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import AchievementCelebration from "@/src/components/ui/AchievementCelebration";

const PRIORITIES = ["low", "medium", "high", "critical"] as const;

const PRIORITY_STYLES: Record<string, string> = {
  low: "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-700/60 dark:text-slate-400 dark:border-slate-600",
  medium: "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  high: "bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800",
  critical: "bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-800",
};

const PRIORITY_DOT: Record<string, string> = {
  low: "bg-slate-400",
  medium: "bg-blue-500",
  high: "bg-orange-500",
  critical: "bg-rose-500",
};

const EMPTY_MORNING_ITEM = (): Omit<TaskReportItem, "status"> & { status?: string } => ({
  title: "",
  description: "",
  estimatedHours: undefined,
  priority: "medium",
  linkedTaskId: "",
  completionPercentage: 0,
});

const toEveningItem = (
  src: TaskReportItem | ReturnType<typeof EMPTY_MORNING_ITEM>,
  overrides?: Partial<TaskReportItem>
): TaskReportItem => ({
  title: src.title ?? "",
  description: src.description ?? "",
  estimatedHours: src.estimatedHours,
  actualHours: undefined,
  status: "pending" as TaskItemStatus,
  priority: src.priority ?? "medium",
  linkedTaskId: src.linkedTaskId ?? "",
  blockerReason: "",
  completionPercentage: 0,
  ...overrides,
});

const PENDING_STATUSES: TaskItemStatus[] = [
  TaskItemStatus.PENDING,
  TaskItemStatus.IN_PROGRESS,
  TaskItemStatus.CARRIED_FORWARD,
  TaskItemStatus.BLOCKED,
];

const COMPLETED_STATUSES: TaskItemStatus[] = [
  TaskItemStatus.COMPLETED,
];

const DAILY_TASK_HEADINGS = [
  (name: string) => `What's today's task, ${name}?`,
  (name: string) => `What's the plan for today, ${name}?`,
  (name: string) => `What's your focus today, ${name}?`,
  (name: string) => `Let's make today count, ${name}.`,
  (name: string) => `Here's Your Agenda, ${name}.`,
  (name: string) => `Let's Get Started, ${name}`,
  (name: string) => `What's on your plate today, ${name}?`,
];

const EVENING_REPORT_HEADINGS = [
  (name: string) => `End-of-Day Report, ${name}`,
  (name: string) => `Your Daily Wrap-Up, ${name}`,
  (name: string) => `Today's Progress Report, ${name}`,
  (name: string) => `Closing Out Your Day, ${name}`,
  (name: string) => `Good evening, ${name}. Time to wrap up.`,
  (name: string) => `Wrapping up the day, ${name}?`,
];

// ── Reusable UI ───────────────────────────────────────────────────────────────

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-wide mb-2">
      {children}
      {required && <span className="text-rose-400 ml-0.5">*</span>}
    </label>
  );
}

function TextInput({
  value, onChange, placeholder, disabled,
}: {
  value: string; onChange?: (v: string) => void; placeholder?: string; disabled?: boolean;
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={e => onChange?.(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      className="w-full px-4 py-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/50 text-[13.5px] font-normal text-slate-700 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-cyan-500/10 focus:border-cyan-500/70 dark:focus:border-cyan-400/70 transition-all duration-200 ease-out disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-50 dark:disabled:bg-slate-800/30"
    />
  );
}

function TextArea({
  value, onChange, placeholder, rows = 2, disabled,
}: {
  value: string; onChange?: (v: string) => void; placeholder?: string; rows?: number; disabled?: boolean;
}) {
  const textStyle = "w-full min-w-0 rounded-xl border px-4 py-3 text-[13.5px] font-normal leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] transition-all duration-200 ease-out";
  if (disabled) {
    return (
      <div className={`${textStyle} border-slate-200/90 bg-slate-50/70 text-slate-700 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200`}>
        {value || <span className="text-slate-400">{placeholder}</span>}
      </div>
    );
  }

  return (
    <div className="relative grid min-w-0">
      <div aria-hidden="true" className={`${textStyle} invisible border-transparent [grid-area:1/1]`}
        style={{ minHeight: `calc(${rows * 1.5}rem + 1.5rem + 2px)` }}>
        {value || placeholder}{"\u200b"}
      </div>
      <textarea
        value={value}
        onChange={e => onChange?.(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className={`${textStyle} absolute inset-0 h-full resize-none overflow-hidden border-slate-200/90 bg-slate-50/40 text-slate-700 placeholder-slate-400 focus:bg-white focus:border-cyan-500/70 focus:outline-none focus:ring-4 focus:ring-cyan-500/10 dark:border-slate-700/80 dark:bg-slate-800/50 dark:text-slate-100 dark:focus:bg-slate-900 dark:focus:border-cyan-400/70`}
      />
    </div>
  );
}

function NumberInput({
  value, onChange, placeholder, min, max, step = 0.5, disabled,
}: {
  value?: number; onChange?: (v?: number) => void; placeholder?: string;
  min?: number; max?: number; step?: number; disabled?: boolean;
}) {
  return (
    <input
      type="number"
      value={value ?? ""}
      onChange={e => onChange?.(e.target.value === "" ? undefined : Number(e.target.value))}
      placeholder={placeholder}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onWheel={(e: WheelEvent<HTMLInputElement>) => e.currentTarget.blur()}
      className="w-full px-4 py-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/50 text-[13.5px] font-normal text-slate-700 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-cyan-500/10 focus:border-cyan-500/70 dark:focus:border-cyan-400/70 transition-all duration-200 ease-out disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-50 dark:disabled:bg-slate-800/30"
    />
  );
}

function PriorityBadge({ value }: { value: string }) {
  const { t } = useTranslation();
  const style = PRIORITY_STYLES[value] ?? PRIORITY_STYLES.low;
  const dot = PRIORITY_DOT[value] ?? "bg-gray-400";
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium border capitalize ${style}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {t(`${value}`)}
    </span>
  );
}

function PrioritySelector({
  value, onChange, disabled,
}: {
  value: string; onChange: (v: string) => void; disabled?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex gap-1.5 flex-wrap">
      {PRIORITIES.map(p => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          disabled={disabled}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-medium border capitalize transition-all duration-150 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed
            ${value === p
              ? PRIORITY_STYLES[p] + " shadow-2xs"
              : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
        >
          {t(`${p}`)}
        </button>
      ))}
    </div>
  );
}

function MorningReadonlyCard({ item, index }: {
  item: TaskReportItem | ReturnType<typeof EMPTY_MORNING_ITEM>; index: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="group relative bg-white dark:bg-slate-800/70 rounded-2xl border border-slate-200/90 dark:border-slate-700/70 p-4 hover:border-cyan-200 dark:hover:border-cyan-800/60 transition-all duration-200 shadow-2xs">
      <div className="absolute left-0 top-4 bottom-4 w-0.5 bg-cyan-500 rounded-r-full" />
      <div className="flex items-start gap-3 pl-3">
        <div className="w-7 h-7 rounded-lg bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200/80 dark:bg-cyan-950/60 dark:text-cyan-300 dark:ring-cyan-800/60 flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5 tabular-nums">
          {index + 1}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{item.title}</span>
            {item.priority && <PriorityBadge value={item.priority} />}
            {item.linkedTaskId && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-medium bg-slate-100 text-slate-700 dark:bg-slate-700/70 dark:text-slate-200 border border-slate-200/80 dark:border-slate-600">
                {item.linkedTaskId}
              </span>
            )}
          </div>
          {item.description && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 whitespace-pre-wrap break-words leading-relaxed">{item.description}</p>
          )}
          {item.estimatedHours && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium bg-slate-100/80 dark:bg-slate-700/50 px-2.5 py-1 rounded-lg">
              <Timer size={13} className="inline-block shrink-0 text-cyan-600 dark:text-cyan-400 transition-transform duration-200 group-hover:scale-110" aria-hidden="true" /> {t("estimated")} <b className="text-slate-700 dark:text-slate-200 tabular-nums">{item.estimatedHours}h</b>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function MorningEditCard({ item, index, onChange, onRemove }: {
  item: ReturnType<typeof EMPTY_MORNING_ITEM>;
  index: number;
  onChange: (field: string, value: unknown) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="relative bg-white dark:bg-slate-900/50 rounded-2xl border border-slate-200/80 dark:border-slate-700/70 p-5 sm:p-6 hover:border-slate-300/90 dark:hover:border-slate-600 transition-all duration-200 ease-out group"
    >
      <div className="absolute left-0 top-5 bottom-5 w-[2px] bg-cyan-500/60 rounded-r-full" />

      <div className="flex items-center justify-between mb-4 pl-3">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-slate-100/90 text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 flex items-center justify-center text-[11px] font-medium tabular-nums">
            {index + 1}
          </div>
          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tracking-wide">{t("task")}</span>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove task"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 active:scale-95 transition-all duration-150 cursor-pointer"
        >
          <X size={14} className="transition-transform duration-150 hover:scale-110" />
        </button>
      </div>
      <div className="space-y-4 pl-3">
        <div>
          <FieldLabel required>{t("task_title")}</FieldLabel>
          <TextInput value={item.title} onChange={v => onChange("title", v)} placeholder={t("what_are_you_working_on")} />
        </div>
        <div>
          <FieldLabel>{t("description")}</FieldLabel>
          <TextArea value={item.description ?? ""} onChange={v => onChange("description", v)} placeholder={t("brief_details")} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FieldLabel>{t("estimated_hours")}</FieldLabel>
            <NumberInput value={item.estimatedHours} onChange={v => onChange("estimatedHours", v)} placeholder={t("eg_hours")} min={0.5} max={24} />
          </div>
          <div>
            <FieldLabel>{t("linked_task_id")}</FieldLabel>
            <TextInput value={item.linkedTaskId ?? ""} onChange={v => onChange("linkedTaskId", v)} placeholder={t("task_id")} />
          </div>
        </div>
        <div>
          <FieldLabel>{t("priority_2")}</FieldLabel>
          <PrioritySelector value={item.priority ?? "medium"} onChange={v => onChange("priority", v)} />
        </div>
      </div>
    </motion.div>
  );
}

function EveningTaskCard({ item, index, onChange, onRemove, bucket, readOnly }: {
  item: TaskReportItem;
  index: number;
  onChange: (field: string, value: unknown) => void;
  onRemove: () => void;
  bucket: "completed" | "pending";
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const isCompleted = bucket === "completed";

  const STATUS_OPTIONS: { value: TaskItemStatus; label: string; icon: React.ReactNode; activeClass: string }[] = [
    { value: "completed" as TaskItemStatus, label: t("completed"), icon: <CircleCheck size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />, activeClass: "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-700" },
    { value: "in_progress" as TaskItemStatus, label: t("in_progress"), icon: <RotateCw size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />, activeClass: "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-700" },
    { value: "carried_forward" as TaskItemStatus, label: t("carried_forward"), icon: <ArrowRight size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />, activeClass: "bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-900/30 dark:text-violet-400 dark:border-violet-700" },
    { value: "blocked" as TaskItemStatus, label: t("blocked"), icon: <TriangleAlert size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />, activeClass: "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-700" },
    { value: "pending" as TaskItemStatus, label: t("pending"), icon: <Hourglass size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />, activeClass: "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-700" },
  ];

  return (
    <div
      className={`relative bg-white dark:bg-slate-900/50 rounded-2xl border p-5 transition-all duration-300 group
        ${isCompleted
          ? "border-emerald-200/80 dark:border-emerald-800/50 hover:border-emerald-300 dark:hover:border-emerald-700/70"
          : "border-amber-200/80 dark:border-amber-800/50 hover:border-amber-300 dark:hover:border-amber-700/70"
        }`}
    >
      <div className={`absolute left-0 top-4 bottom-4 w-0.5 rounded-r-full ${isCompleted ? "bg-emerald-500" : "bg-amber-500"}`} />

      <div className="flex items-center justify-between mb-4 pl-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-semibold tabular-nums
              ${isCompleted
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                : "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800"
              }`}
          >
            {index + 1}
          </div>
          <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider ${isCompleted ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
            {isCompleted ? <><CircleCheck size={14} className="inline-block shrink-0" aria-hidden="true" /> {t("completed")}</> : <><Hourglass size={14} className="inline-block shrink-0" aria-hidden="true" /> {t("pending")}</>}
          </span>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove task"
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 active:scale-95 transition-all duration-150"
          >
            <X size={14} className="transition-transform duration-150 hover:scale-110" />
          </button>
        )}
      </div>

      <div className="space-y-3.5 pl-3">
        <div>
          <FieldLabel required>{t("task_title")}</FieldLabel>
          <TextInput
            value={item.title}
            onChange={v => onChange("title", v)}
            placeholder={isCompleted ? t("what_completed") : t("what_pending")}
            disabled={readOnly}
          />
        </div>
        <div>
          <FieldLabel>{t("description")}</FieldLabel>
          <TextArea
            value={item.description ?? ""}
            onChange={v => onChange("description", v)}
            placeholder={t("details_done")}
            disabled={readOnly}
          />
        </div>

        {!readOnly ? (
          <div>
            <FieldLabel>
              {t("status")}{" "}
              <span className="normal-case text-indigo-500 dark:text-indigo-400 font-semibold text-[9px] ml-1">
                {t("status_help_text")}
              </span>
            </FieldLabel>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {STATUS_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange("status", opt.value)}
                  className={`group/status flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all duration-150 active:scale-95
                    ${item.status === opt.value
                      ? opt.activeClass + " shadow-2xs"
                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-700 dark:hover:text-slate-300"
                    }`}
                >
                  <span className="transition-transform duration-150 group-hover/status:scale-110">{opt.icon}</span> {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <FieldLabel>{t("status")}</FieldLabel>
            <div className="mt-1">
              {(() => {
                const opt = STATUS_OPTIONS.find(o => o.value === item.status);
                return opt ? (
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border ${opt.activeClass}`}
                  >
                    <span>{opt.icon}</span> {opt.label}
                  </span>
                ) : null;
              })()}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <FieldLabel>{t("est_hours")}</FieldLabel>
            <NumberInput
              value={item.estimatedHours}
              onChange={v => onChange("estimatedHours", v)}
              placeholder={t("eg_hours")}
              min={0.5}
              max={24}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>{t("actual_hours")}</FieldLabel>
            <NumberInput
              value={item.actualHours}
              onChange={v => onChange("actualHours", v)}
              placeholder={t("eg_hours")}
              min={0.5}
              max={24}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>{t("linked_task_id")}</FieldLabel>
            <TextInput
              value={item.linkedTaskId ?? ""}
              onChange={v => onChange("linkedTaskId", v)}
              placeholder={t("task_id")}
              disabled={readOnly}
            />
          </div>
        </div>

        <div>
          <FieldLabel>
            {t("completion")}{" "}
            <span className={`font-semibold normal-case text-xs ml-1 ${isCompleted ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
              {item.completionPercentage}%
            </span>
          </FieldLabel>
          <div className="mt-2">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden mb-1.5">
              <div
                className={`h-full rounded-full transition-all duration-500 ${isCompleted ? "bg-emerald-500" : "bg-cyan-600"}`}
                style={{ width: `${item.completionPercentage}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={item.completionPercentage}
              onChange={e => onChange("completionPercentage", Number(e.target.value))}
              disabled={readOnly}
              className={`w-full ${readOnly ? "opacity-50 cursor-not-allowed" : "cursor-pointer"} ${isCompleted ? "accent-emerald-500" : "accent-amber-500"}`}
            />
            <div className="flex justify-between text-[10px] text-slate-400 -mt-0.5">
              <span>0%</span><span>50%</span><span>100%</span>
            </div>
          </div>
        </div>

        {item.status === "blocked" && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800">
            <FieldLabel>{t("blocker_reason")}</FieldLabel>
            <TextArea
              value={item.blockerReason ?? ""}
              onChange={v => onChange("blockerReason", v)}
              placeholder={t("blocker_reason_2")}
              disabled={readOnly}
            />
          </div>
        )}

        <div>
          <FieldLabel>{t("priority_2")}</FieldLabel>
          <PrioritySelector
            value={item.priority ?? "medium"}
            onChange={v => onChange("priority", v)}
            disabled={readOnly}
          />
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

const TaskReportCreatePage = (): JSX.Element => {
  const { t, i18n } = useTranslation();

  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });

  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const isNew = id === "new";

  const [activeTab, setActiveTab] = useState<"morning" | "evening">("morning");
  const [existingReport, setExistingReport] = useState<TaskReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [morningItems, setMorningItems] = useState<ReturnType<typeof EMPTY_MORNING_ITEM>[]>([EMPTY_MORNING_ITEM()]);
  const [morningGoals, setMorningGoals] = useState("");

  const [eveningItems, setEveningItems] = useState<TaskReportItem[]>([]);
  const [achievements, setAchievements] = useState("");
  const [blockers, setBlockers] = useState("");
  const [tomorrowPlan, setTomorrowPlan] = useState("");
  const [overallMood, setOverallMood] = useState<WorkMood | "">("");
  const [isFinalSubmitted, setIsFinalSubmitted] = useState(false);
  const [celebrationStats, setCelebrationStats] = useState<{ completed: number; hours: number } | null>(null);
  const [isEditingMorning, setIsEditingMorning] = useState(false);
  const [err, setErr] = useState<string | string[]>("");

  const completedItems = eveningItems.filter(i => COMPLETED_STATUSES.includes(i.status as TaskItemStatus));
  const pendingItems = eveningItems.filter(i => PENDING_STATUSES.includes(i.status as TaskItemStatus));

  const user = useSelector((state: RootState) => state.auth.user);
  const [headingIndex, setHeadingIndex] = useState(0);
  const [eveningHeadingIndex, setEveningHeadingIndex] = useState(0);

  useEffect(() => {
    setHeadingIndex(Math.floor(Math.random() * DAILY_TASK_HEADINGS.length));
    setEveningHeadingIndex(Math.floor(Math.random() * EVENING_REPORT_HEADINGS.length));
  }, []);

  const rawFirstName = user?.firstName?.trim();
  const displayName = rawFirstName
    ? rawFirstName.charAt(0).toUpperCase() + rawFirstName.slice(1)
    : "there";
  const dynamicHeading = activeTab === "evening"
    ? EVENING_REPORT_HEADINGS[eveningHeadingIndex](displayName)
    : DAILY_TASK_HEADINGS[headingIndex](displayName);

  const MOODS: {
    value: WorkMood;
    emoji: React.ReactNode;
    label: string;
    color: string;
    iconBg: string;
  }[] = [
      {
        value: "excellent" as WorkMood,
        label: t("excellent"),
        color: "border-emerald-400 bg-emerald-50/90 ring-2 ring-emerald-500/20 dark:bg-emerald-950/40 dark:border-emerald-500 text-emerald-700 dark:text-emerald-300",
        iconBg: "bg-emerald-100/80 dark:bg-emerald-900/50",
        emoji: (
          <motion.svg
            viewBox="0 0 32 32"
            className="w-8 h-8 overflow-visible"
            fill="none"
            aria-hidden="true"
            animate={overallMood === "excellent" ? { y: [0, -2, 0] } : undefined}
            transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
          >
            {/* Twinkling stars */}
            <motion.circle
              cx="6.5"
              cy="8"
              r="1.3"
              fill="#FBBF24"
              animate={{ scale: [0.8, 1.3, 0.8], opacity: [0.6, 1, 0.6] }}
              transition={{ duration: 1.6, repeat: Infinity }}
            />
            <motion.circle
              cx="25.5"
              cy="21"
              r="1.1"
              fill="#34D399"
              animate={{ scale: [1, 1.4, 1], opacity: [0.5, 1, 0.5] }}
              transition={{ duration: 1.8, repeat: Infinity, delay: 0.4 }}
            />
            {/* Rocket flame */}
            <motion.path
              d="M9.5 22.5c-1.8 0.5-3.2 1.8-3.5 3.5 1.7-0.3 3-1.7 3.5-3.5z"
              fill="#F97316"
              animate={{ scale: [0.9, 1.25, 0.9], opacity: [0.85, 1, 0.85] }}
              transition={{ duration: 0.55, repeat: Infinity, ease: "easeInOut" }}
              style={{ originX: "9.5px", originY: "22.5px" }}
            />
            <motion.path
              d="M10.2 21.8c-1.1 0.3-1.9 1.1-2.1 2.1 1-0.2 1.8-1 2.1-2.1z"
              fill="#FACC15"
              animate={{ scale: [0.85, 1.2, 0.85] }}
              transition={{ duration: 0.45, repeat: Infinity }}
              style={{ originX: "10.2px", originY: "21.8px" }}
            />
            {/* Rocket fins */}
            <path d="M11 16.5L7.5 17.8L10 21L12.5 19Z" fill="#EF4444" />
            <path d="M15.5 21L14.2 24.5L11 22L13 19.5Z" fill="#DC2626" />
            {/* Rocket body */}
            <path
              d="M24.8 7.2c-4.5.2-8.8 2.4-12.1 5.7l-2.6 2.6 5.4 5.4 2.6-2.6c3.3-3.3 5.5-7.6 5.7-11.1z"
              fill="#F8FAFC"
              stroke="#0F172A"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Rocket nose cone */}
            <path
              d="M24.8 7.2c-2 .1-4 .8-5.8 1.9l3.9 3.9c1.1-1.8 1.8-3.8 1.9-5.8z"
              fill="#01728e"
            />
            {/* Porthole */}
            <circle cx="17.2" cy="14.8" r="2.2" fill="#38BDF8" stroke="#0284C7" strokeWidth="1.1" />
            <circle cx="16.6" cy="14.2" r="0.6" fill="#FFFFFF" />
          </motion.svg>
        ),
      },
      {
        value: "good" as WorkMood,
        label: t("good"),
        color: "border-cyan-400 bg-cyan-50/90 ring-2 ring-cyan-500/20 dark:bg-cyan-950/40 dark:border-cyan-500 text-cyan-700 dark:text-cyan-300",
        iconBg: "bg-cyan-100/80 dark:bg-cyan-900/50",
        emoji: (
          <motion.svg
            viewBox="0 0 32 32"
            className="w-8 h-8 overflow-visible"
            fill="none"
            aria-hidden="true"
            whileHover={{ rotate: [0, -8, 8, 0] }}
            transition={{ duration: 0.5 }}
          >
            {/* Centered rotating sun rays */}
            <motion.g
              animate={{ rotate: 360 }}
              transition={{ duration: 14, repeat: Infinity, ease: "linear" }}
              style={{ transformOrigin: "50% 50%" }}
            >
              <circle cx="16" cy="16" r="14.5" fill="none" />
              <path
                d="M16 2.5v2.2M16 27.3v2.2M2.5 16h2.2M27.3 16h2.2M6.45 6.45l1.6 1.6M23.95 23.95l1.6 1.6M25.55 6.45l-1.6 1.6M8.05 23.95l-1.6 1.6"
                stroke="#FBBF24"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </motion.g>
            {/* Warm smiling face */}
            <circle cx="16" cy="16" r="8.6" fill="#FDE047" stroke="#EAB308" strokeWidth="1.4" />
            {/* Rosy cheeks */}
            <circle cx="11.6" cy="17.2" r="1.3" fill="#FB7185" fillOpacity="0.45" />
            <circle cx="20.4" cy="17.2" r="1.3" fill="#FB7185" fillOpacity="0.45" />
            {/* Happy eyes */}
            <path d="M12.1 14.4c.4-.8 1.3-.8 1.7 0" stroke="#78350F" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M18.2 14.4c.4-.8 1.3-.8 1.7 0" stroke="#78350F" strokeWidth="1.6" strokeLinecap="round" />
            {/* Bright smile */}
            <path d="M12.4 18c.9 1.6 2.2 2.3 3.6 2.3s2.7-.7 3.6-2.3" stroke="#78350F" strokeWidth="1.7" strokeLinecap="round" />
          </motion.svg>
        ),
      },
      {
        value: "neutral" as WorkMood,
        label: t("neutral"),
        color: "border-sky-400 bg-sky-50/90 ring-2 ring-sky-500/20 dark:bg-sky-950/40 dark:border-sky-500 text-sky-700 dark:text-sky-300",
        iconBg: "bg-sky-100/80 dark:bg-sky-900/50",
        emoji: (
          <motion.svg
            viewBox="0 0 32 32"
            className="w-8 h-8 overflow-visible"
            fill="none"
            aria-hidden="true"
            animate={{ y: [0, -1, 0] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
          >
            {/* Calm human face */}
            <circle cx="16" cy="16" r="10.5" fill="#E0F2FE" stroke="#0EA5E9" strokeWidth="1.5" />
            {/* Subtle animated blink on eyes */}
            <motion.ellipse
              cx="12.2"
              cy="14.2"
              rx="1.25"
              ry="1.25"
              fill="#0369A1"
              animate={{ scaleY: [1, 1, 0.15, 1, 1] }}
              transition={{ duration: 3.4, repeat: Infinity, times: [0, 0.45, 0.5, 0.55, 1] }}
              style={{ transformOrigin: "12.2px 14.2px" }}
            />
            <motion.ellipse
              cx="19.8"
              cy="14.2"
              rx="1.25"
              ry="1.25"
              fill="#0369A1"
              animate={{ scaleY: [1, 1, 0.15, 1, 1] }}
              transition={{ duration: 3.4, repeat: Infinity, times: [0, 0.45, 0.5, 0.55, 1] }}
              style={{ transformOrigin: "19.8px 14.2px" }}
            />
            {/* Balanced neutral mouth */}
            <path d="M12.2 19.6h7.6" stroke="#0369A1" strokeWidth="1.75" strokeLinecap="round" />
          </motion.svg>
        ),
      },
      {
        value: "tired" as WorkMood,
        label: t("tired"),
        color: "border-amber-400 bg-amber-50/90 ring-2 ring-amber-500/20 dark:bg-amber-950/40 dark:border-amber-500 text-amber-700 dark:text-amber-300",
        iconBg: "bg-amber-100/80 dark:bg-amber-900/50",
        emoji: (
          <motion.svg
            viewBox="0 0 32 32"
            className="w-8 h-8 overflow-visible"
            fill="none"
            aria-hidden="true"
          >
            {/* Sleepy crescent moon */}
            <path
              d="M21.5 19.8A8.5 8.5 0 0 1 12.2 7.5a8.5 8.5 0 1 0 11.3 11.3c-.6.4-1.3.7-2 1Z"
              fill="#FBBF24"
              stroke="#D97706"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Floating Zzz */}
            <motion.path
              d="M19 8.5h4l-3.5 3.5h4"
              stroke="#6366F1"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              animate={{ y: [1, -2, 1], opacity: [0.55, 1, 0.55] }}
              transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
            />
            <motion.path
              d="M24 5.5h2.5l-2.2 2.2h2.5"
              stroke="#818CF8"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              animate={{ y: [0, -2.5, 0], opacity: [0.4, 1, 0.4] }}
              transition={{ duration: 2, repeat: Infinity, ease: "easeInOut", delay: 0.5 }}
            />
          </motion.svg>
        ),
      },
      {
        value: "stressed" as WorkMood,
        label: t("stressed"),
        color: "border-rose-400 bg-rose-50/90 ring-2 ring-rose-500/20 dark:bg-rose-950/40 dark:border-rose-500 text-rose-700 dark:text-rose-300",
        iconBg: "bg-rose-100/80 dark:bg-rose-900/50",
        emoji: (
          <motion.svg
            viewBox="0 0 32 32"
            className="w-8 h-8 overflow-visible"
            fill="none"
            aria-hidden="true"
            whileHover={{ x: [-1, 1.5, -1.5, 1, 0] }}
            transition={{ duration: 0.4 }}
          >
            {/* Storm cloud */}
            <path
              d="M9.5 19.5h13a4 4 0 0 0 .5-7.9A5.8 5.8 0 0 0 11.7 9.5a4.5 4.5 0 0 0-2.2 10Z"
              fill="#C7D2FE"
              stroke="#6366F1"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Animated lightning bolt */}
            <motion.path
              d="M16.8 16.5L13.5 22h3.2l-1.5 5 5.3-6.5h-3.3l1.6-4h-2z"
              fill="#F59E0B"
              stroke="#EA580C"
              strokeWidth="1.1"
              strokeLinejoin="round"
              animate={{ scale: [0.95, 1.12, 0.95], opacity: [0.85, 1, 0.85] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
              style={{ originX: "16px", originY: "21px" }}
            />
          </motion.svg>
        ),
      },
    ];

  const loadReportData = useCallback((report: TaskReport) => {
    setExistingReport(report);

    if (report.morningAgenda?.items?.length) {
      setMorningItems(report.morningAgenda.items.map(i => ({ ...i })));
    }
    if (report.morningAgenda?.goals) {
      setMorningGoals(report.morningAgenda.goals);
    }

    const existingCompleted: TaskReportItem[] = report.eveningReport?.completedItems ?? [];
    const existingPending: TaskReportItem[] = report.eveningReport?.pendingItems ?? [];
    const allEvening = [...existingCompleted, ...existingPending];

    if (allEvening.length > 0) {
      const eveningTitles = new Set(
        allEvening.map(i => i.title.toLowerCase().trim())
      );
      const missingFromMorning = (report.morningAgenda?.items ?? [])
        .filter(i => !eveningTitles.has(i.title.toLowerCase().trim()))
        .map(i => toEveningItem(i, { status: "pending" as TaskItemStatus }));
      setEveningItems([...allEvening, ...missingFromMorning]);
    } else if (report.morningAgenda?.isSubmitted) {
      setEveningItems(
        (report.morningAgenda.items ?? []).map(i =>
          toEveningItem(i, { status: "pending" as TaskItemStatus })
        )
      );
    }

    if (report.eveningReport?.achievements) setAchievements(report.eveningReport.achievements);
    if (report.eveningReport?.blockers) setBlockers(report.eveningReport.blockers);
    if (report.eveningReport?.tomorrowPlan) setTomorrowPlan(report.eveningReport.tomorrowPlan);
    if (report.eveningReport?.overallMood) setOverallMood(report.eveningReport.overallMood);

    setActiveTab(report.morningAgenda?.isSubmitted ? "evening" : "morning");
    setIsFinalSubmitted(report.eveningReport?.isSubmitted ?? false);

    setIsLoading(false);
  }, []);



  const loadReport = useCallback(async () => {
    setIsLoading(true);

    try {
      if (isNew) {
        if (!user?.id) {
          setActiveTab("morning");
          return;
        }

        const res = await TaskReportService.getById(user.id);

        if (res.status === 200) {
          const reportsData = res.data?.data?.data;
          const userReports = reportsData?.[0]?.reports ?? [];

          const todayReport: TaskReport | undefined = userReports.find(
            (r: TaskReport) => r.reportDate === today
          );

          if (todayReport) {
            loadReportData(todayReport);
            return;
          }
        }

        setActiveTab("morning");
        return;
      }

      const res = await TaskReportService.getReportById(id);

      if (res.status === 200) {
        const report: TaskReport | undefined =
          res.data?.data || res.data;

        if (report) {
          loadReportData(report);
        }
      }
    } catch (error) {
      console.error("🔴 Load report error:", error);
    } finally {
      setIsLoading(false);
    }
  }, [id, isNew, today, user, loadReportData]);


  useEffect(() => { loadReport(); }, [loadReport]);


  const updateEveningItem = (globalIdx: number, field: string, value: unknown) => {
    const isC = value === "completed";
    const isP = value === "in_progress";
    const isCF = value === "carried_forward";
    const isB = value === "blocked";

    if (isC) {
      setEveningItems(items =>
        items.map((item, i) => i === globalIdx ? { ...item, [field]: value, completionPercentage: 100, actualHours: item.estimatedHours } : item)
      );
    } else if (isP) {
      setEveningItems(items =>
        items.map((item, i) => i === globalIdx ? { ...item, [field]: value, completionPercentage: 50 } : item)
      );
    } else if (isCF) {
      setEveningItems(items =>
        items.map((item, i) => i === globalIdx ? { ...item, [field]: value, completionPercentage: 50 } : item)
      );
    } else if (isB) {
      setEveningItems(items =>
        items.map((item, i) => i === globalIdx ? { ...item, [field]: value, completionPercentage: 0 } : item)
      );
    } else {
      setEveningItems(items =>
        items.map((item, i) => i === globalIdx ? { ...item, [field]: value } : item)
      );
    }
  };

  const removeEveningItem = (globalIdx: number) => {
    setEveningItems(items => items.filter((_, i) => i !== globalIdx));
  };

  const addEveningItem = (defaultStatus: TaskItemStatus) => {
    setEveningItems(items => [
      ...items,
      toEveningItem(EMPTY_MORNING_ITEM(), {
        status: defaultStatus,
        completionPercentage: defaultStatus === "completed" ? 100 : 0,
      }),
    ]);
  };

  const submitMorning = async () => {
    if (morningItems.some(i => !i.title.trim())) {
      toast.error(t("toast.fill_all_titles"));
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        reportDate: today,
        morningAgenda: {
          items: morningItems.map(i => ({
            title: i.title.trim(),
            description: i.description || undefined,
            estimatedHours: i.estimatedHours,
            priority: i.priority,
            linkedTaskId: i.linkedTaskId || undefined,
            completionPercentage: 0,
          })),
          goals: morningGoals.trim() || undefined,
        },
      };

      const fn = existingReport?.id
        ? TaskReportService.updateMorningAgenda(existingReport.id, payload)
        : TaskReportService.createMorningAgenda(payload);

      const res = await fn;

      if (res.status === 200 || res.status === 201) {
        toast.success(t("toast.morning_submitted"));

        const reportId =
          res.data?.data?.id ||
          res.data?.data?._id ||
          res.data?.id ||
          res.data?._id;

        if (reportId) {
          router.replace(`/report/create/${reportId}`);
        } else {
          toast.error(t("toast.no_report_id"));
        }
      }
    } catch (error) {
      const err = error as AxiosError<{ message?: string }>;
      toast.error(err.response?.data?.message || t("toast.morning_failed"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateMorning = async () => {
    if (morningItems.some(i => !i.title.trim())) {
      toast.error(t("toast.fill_all_titles"));
      return;
    }
    if (!existingReport?.id) {
      toast.error(t("toast.report_not_found"));
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        reportDate: today,
        morningAgenda: {
          items: morningItems.map(i => ({
            title: i.title.trim(),
            description: i.description || undefined,
            estimatedHours: i.estimatedHours,
            priority: i.priority,
            linkedTaskId: i.linkedTaskId || undefined,
            completionPercentage: 0,
          })),
          goals: morningGoals.trim() || undefined,
        },
      };
      const res = await TaskReportService.updateMorningAgenda(existingReport.id, payload);
      if (res.status === 200 || res.status === 201) {
        toast.success(t("toast.morning_updated"));
        setIsEditingMorning(false);
        await loadReport();
      }
    } catch (error) {
      const err = error as AxiosError<{ message?: string }>;
      toast.error(err.response?.data?.message || t("toast.morning_update_failed"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEveningSubmit = async () => {
    try {
      const { isConfirmed, isChecked } = await ConfirmPopup({
        title: t("save_evening_title"),
        text: t("save_evening_text"),
        btnTxt: "yes_save",
        checkedBtnTxt: "yes_submit",
        checkedTitle: t("submit_evening_title"),
        checkedText: t("submit_evening_text"),
        showCheckbox: true,
        checkboxLabel: t("final_submission_help"),
        checkboxDefaultChecked: isFinalSubmitted,
      });

      if (isConfirmed) {
        setIsFinalSubmitted(isChecked);
        await submitEvening(isChecked);
      }
    } catch (error) {
      console.error(error);
      toast.error(t("toast.something_wrong"));
    }
  };

  const submitEvening = async (finalSubmit: boolean) => {
    setErr("");
    if (!existingReport?.id) {
      toast.error(t("toast.submit_morning_first"));
      return;
    }
    const valid = eveningItems.filter(i => i.title.trim());
    if (valid.length === 0) {
      toast.error(t("toast.add_one_task"));
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        eveningReport: {
          completedItems: valid.filter(i => COMPLETED_STATUSES.includes(i.status as TaskItemStatus)),
          pendingItems: valid.filter(i => PENDING_STATUSES.includes(i.status as TaskItemStatus)),
          achievements: achievements.trim() || undefined,
          blockers: blockers.trim() || undefined,
          tomorrowPlan: tomorrowPlan.trim() || undefined,
          overallMood: overallMood as WorkMood || undefined,
          isSubmitted: finalSubmit,
        },
      };
      let res = null;
      if (!finalSubmit) {
        res = await TaskReportService.updateEveningReport(existingReport.id, payload);
      } else {
        res = await TaskReportService.submitEveningReport(existingReport.id, payload);
      }
      if (res?.status === 200) {
        toast.success(t("toast.evening_submitted"));
        if (finalSubmit) {
          const loggedHours = Number(
            valid.reduce((sum, item) => sum + (item.actualHours ?? 0), 0).toFixed(1)
          );
          setCelebrationStats({
            completed: payload.eveningReport.completedItems.length,
            hours: loggedHours,
          });
        }
        await loadReport();
      }
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const errM = extractErrorMessages(error);
        toast.error(errM[0]);
        setErr(errM);
      } else {
        toast.error(t("toast.something_wrong"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };



  const morningSubmitted = existingReport?.morningAgenda?.isSubmitted ?? false;
  const eveningSubmitted = existingReport?.eveningReport?.isSubmitted ?? false;
  const morningReadOnly = morningSubmitted && !isEditingMorning;

  const actualHour =
    Number(completedItems.reduce((s, i) => s + (i.actualHours ?? 0), 0).toFixed(1)) +
    Number(pendingItems.reduce((s, i) => s + (i.actualHours ?? 0), 0).toFixed(1));

  const totalMorningEstHours = Number(morningItems.reduce((s, i) => s + (i.estimatedHours ?? 0), 0).toFixed(1));

  const morningPriorityCounts = morningItems.reduce((acc, item) => {
    const p = item.priority || "medium";
    acc[p] = (acc[p] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const totalEveningTasks = eveningItems.length;
  const eveningCompletedCount = completedItems.length;
  const eveningPendingCount = pendingItems.length;
  const eveningCompletionRate = totalEveningTasks > 0 ? Math.round((eveningCompletedCount / totalEveningTasks) * 100) : 0;

  if (isLoading) {
    return (
      <div className="min-h-screen pb-10 w-full animate-pulse" aria-busy="true" aria-label={t("loading_report")}>
        {/* Header Shimmer */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6 pb-5 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-4">
            <div className="w-11 h-11 rounded-2xl bg-slate-200/70 dark:bg-slate-800 shrink-0" />
            <div className="space-y-2">
              <div className="h-6 w-64 rounded-lg bg-slate-200/80 dark:bg-slate-800" />
              <div className="h-3.5 w-40 rounded-md bg-slate-200/60 dark:bg-slate-800/70" />
            </div>
          </div>
          <div className="h-11 w-72 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
        </div>

        {/* Two-Column Shimmer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {/* Goal Card Shimmer */}
            <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-36 rounded bg-slate-200/80 dark:bg-slate-800" />
                  <div className="h-3 w-56 rounded bg-slate-200/60 dark:bg-slate-800/70" />
                </div>
              </div>
              <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/60" />
            </div>

            {/* Agenda Card Shimmer */}
            <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
                  <div className="space-y-1.5">
                    <div className="h-4 w-44 rounded bg-slate-200/80 dark:bg-slate-800" />
                    <div className="h-3 w-52 rounded bg-slate-200/60 dark:bg-slate-800/70" />
                  </div>
                </div>
                <div className="h-9 w-24 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
              </div>

              <div className="rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 space-y-4">
                <div className="h-4 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
                <div className="h-10 w-full rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                  <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-5">
            {/* Overview Shimmer */}
            <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-20 rounded bg-slate-200/80 dark:bg-slate-800" />
                <div className="h-5 w-14 rounded-full bg-slate-200/70 dark:bg-slate-800" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60" />
                <div className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/60" />
              </div>
              <div className="h-11 w-full rounded-xl bg-slate-200/70 dark:bg-slate-800" />
            </div>

            {/* Tips Shimmer */}
            <div className="bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl border border-slate-200/70 dark:border-slate-800 p-6 space-y-3">
              <div className="h-3.5 w-32 rounded bg-slate-200/80 dark:bg-slate-800" />
              <div className="h-3 w-full rounded bg-slate-200/60 dark:bg-slate-800/70" />
              <div className="h-3 w-5/6 rounded bg-slate-200/60 dark:bg-slate-800/70" />
              <div className="h-3 w-4/6 rounded bg-slate-200/60 dark:bg-slate-800/70" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-10">
      <div className="w-full">

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6 pb-5 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-4 group">
            <div className="w-11 h-11 rounded-2xl bg-cyan-50/80 text-[#01728e] ring-1 ring-cyan-200/70 dark:bg-cyan-950/60 dark:text-cyan-400 dark:ring-cyan-800/60 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
              <ClipboardCheck size={20} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
            </div>
            <div>
              <h1 className="!text-xl sm:!text-[22px] !font-medium text-slate-800 dark:text-slate-100 tracking-[-0.02em]">
                {dynamicHeading}
              </h1>
              <div className="flex items-center gap-2.5 flex-wrap mt-1">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-normal">
                  {new Date().toLocaleDateString(
                    i18n.language === "hi"
                      ? "hi-IN"
                      : i18n.language === "pt" || i18n.language === "po"
                        ? "pt-BR"
                        : "en-GB",
                    {
                      weekday: "long",
                      day: "2-digit",
                      month: "long",
                      year: "numeric",
                    }
                  )}
                </p>

                {!isNew && existingReport && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${morningSubmitted
                      ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                      : "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                      }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${morningSubmitted ? "bg-emerald-500" : "bg-amber-400 animate-pulse"}`} />
                      {t("morning")} {morningSubmitted ? t("status_badge.done") : t("status_badge.pending")}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${eveningSubmitted
                      ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                      : morningSubmitted
                        ? "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700"
                      }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${eveningSubmitted ? "bg-emerald-500" : morningSubmitted ? "bg-amber-400 animate-pulse" : "bg-slate-300 dark:bg-slate-600"}`} />
                      {t("evening")} {eveningSubmitted ? t("status_badge.done") : morningSubmitted ? t("status_badge.pending") : <LockKeyhole size={14} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" />}
                    </span>
                    {existingReport.isReviewed && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                        ✓ {t("manager_reviewed")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-800/90 rounded-xl border border-slate-200/80 dark:border-slate-700/70 shrink-0">
            {(["morning", "evening"] as const).map(tab => {
              const isActive = activeTab === tab;
              const isDone = tab === "morning" ? morningSubmitted : eveningSubmitted;
              const isLocked = tab === "evening" && !morningSubmitted;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  disabled={isLocked}
                  className={`group flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all duration-200 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed
                    ${isActive
                      ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80 dark:bg-slate-700 dark:text-white dark:ring-slate-600"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/40"
                    }`}
                >
                  {tab === "morning" ? (
                    <Sun
                      size={16}
                      className={`shrink-0 transition-transform duration-300 group-hover:rotate-45 ${isActive ? "text-amber-500" : "text-slate-400 group-hover:text-amber-500"
                        }`}
                      aria-hidden="true"
                    />
                  ) : (
                    <Moon
                      size={16}
                      className={`shrink-0 transition-transform duration-300 group-hover:-rotate-12 ${isActive ? "text-cyan-600 dark:text-cyan-400" : "text-slate-400 group-hover:text-cyan-600"
                        }`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{tab === "morning" ? t("morning_agenda") : t("evening_report")}</span>
                  {isDone && (
                    <span className="w-4 h-4 rounded-full flex items-center justify-center bg-emerald-500 text-white">
                      <Check size={10} strokeWidth={2.5} />
                    </span>
                  )}
                  {isLocked && !isDone && <LockKeyhole size={14} className="shrink-0 text-slate-400" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

          {activeTab === "morning" && (
            <>
              <div className="lg:col-span-8 space-y-6">

                {morningSubmitted && !isEditingMorning && (
                  <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-800/60">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm shrink-0">
                        <Check size={16} strokeWidth={2.5} />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{t("morning_submitted")}</p>
                        <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/70 mt-0.5">
                          {existingReport?.morningAgenda?.submittedAt
                            ? `${t("submitted_at")} ${new Date(existingReport.morningAgenda.submittedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`
                            : t("already_submitted")
                          }
                        </p>
                      </div>
                    </div>
                    {!eveningSubmitted && (
                      <button
                        type="button"
                        onClick={() => setIsEditingMorning(true)}
                        className="group flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-300 hover:text-cyan-700 dark:hover:border-cyan-700 text-xs font-medium transition-all active:scale-95 shrink-0"
                      >
                        <PencilLine size={14} className="transition-transform duration-200 group-hover:scale-110" />
                        {t("edit_plan")}
                      </button>
                    )}
                  </div>
                )}

                {morningSubmitted && isEditingMorning && (
                  <div className="flex items-center gap-3 p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-800/60">
                    <div className="w-8 h-8 rounded-xl bg-amber-500 flex items-center justify-center text-white text-sm shrink-0"><PencilLine size={16} aria-hidden="true" /></div>
                    <div>
                      <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{t("editing_morning")}</p>
                      <p className="text-[11px] text-amber-700/80 dark:text-amber-400/70 mt-0.5">{t("editing_help")}</p>
                    </div>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 transition-all duration-200">
                  <div className="flex items-center gap-3 mb-4 group">
                    <span className="w-8 h-8 rounded-xl bg-cyan-50/80 text-[#01728e] ring-1 ring-cyan-200/70 dark:bg-cyan-950/60 dark:text-cyan-400 dark:ring-cyan-800/60 flex items-center justify-center shrink-0">
                      <Target size={16} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-xs font-medium text-slate-700 dark:text-slate-200 tracking-wide">{t("todays_goal")}</h2>
                      <p className="text-[11.5px] text-slate-400 dark:text-slate-500 mt-0.5">{t("goal_help")}</p>
                    </div>
                  </div>
                  {morningReadOnly ? (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/30 border border-slate-100 dark:border-slate-700/40">
                      <p className="text-sm text-slate-700 dark:text-slate-300 font-normal italic leading-relaxed">
                        {morningGoals || <span className="text-gray-400 not-italic">{t("no_goal_set")}</span>}
                      </p>
                    </div>
                  ) : (
                    <TextArea
                      value={morningGoals}
                      onChange={setMorningGoals}
                      placeholder={t("main_focus")}
                      rows={2}
                    />
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 transition-all duration-200">
                  <div className="flex items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap">
                    <div className="flex items-center gap-3 group">
                      <div className="w-9 h-9 rounded-xl bg-amber-50/90 text-amber-600 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-400 dark:ring-amber-800/60 flex items-center justify-center shrink-0">
                        <Sun size={18} className="transition-transform duration-300 group-hover:rotate-45" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-[15px] font-medium text-slate-800 dark:text-slate-100 tracking-tight">{t("morning_agenda")}</h2>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-normal bg-cyan-50/80 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300 border border-cyan-200/60 dark:border-cyan-800/60">
                            {morningItems.length} {morningItems.length === 1 ? t("task") : t("tasks")}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-normal bg-slate-100/80 dark:bg-slate-800 text-slate-500 dark:text-slate-300 tabular-nums">
                            {totalMorningEstHours}h {t("est")}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-slate-400 dark:text-slate-500 mt-0.5">
                          {morningReadOnly
                            ? t("plan_readonly")
                            : isEditingMorning
                              ? t("plan_editing")
                              : t("plan_help")}
                        </p>
                      </div>
                    </div>

                    {!morningReadOnly && (
                      <button
                        type="button"
                        onClick={() => setMorningItems(items => [...items, EMPTY_MORNING_ITEM()])}
                        className="group flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-white text-xs font-medium shadow-2xs active:scale-[0.98] transition-all duration-200 cursor-pointer"
                      >
                        <Plus size={14} className="transition-transform duration-200 group-hover:rotate-90" />
                        {t("add_task")}
                      </button>
                    )}
                  </div>

                  {morningItems.length === 0 ? (
                    <div className="py-12 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-center mb-4">
                      <span className="text-3xl mb-2 block"><ClipboardList size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" /></span>
                      <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">{t("no_tasks_planned")}</p>
                      <p className="text-xs text-slate-400 mt-1 mb-4">{t("no_tasks_help")}</p>
                      {!morningReadOnly && (
                        <button
                          type="button"
                          onClick={() => setMorningItems(items => [...items, EMPTY_MORNING_ITEM()])}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 text-xs font-medium"
                        >
                          + {t("add_task")}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4 mb-5">
                      {morningItems.map((item, idx) =>
                        morningReadOnly
                          ? <MorningReadonlyCard key={idx} item={item as TaskReportItem} index={idx} />
                          : (
                            <MorningEditCard
                              key={idx}
                              item={item}
                              index={idx}
                              onChange={(f, v) =>
                                setMorningItems(items => items.map((it, i) => i === idx ? { ...it, [f]: v } : it))
                              }
                              onRemove={() => setMorningItems(items => items.filter((_, i) => i !== idx))}
                            />
                          )
                      )}
                    </div>
                  )}

                  {!morningReadOnly && (
                    <button
                      type="button"
                      onClick={() => setMorningItems(items => [...items, EMPTY_MORNING_ITEM()])}
                      className="group w-full py-3.5 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700/80 hover:border-cyan-400 dark:hover:border-cyan-500 text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 hover:bg-cyan-50/40 dark:hover:bg-cyan-950/20 text-sm font-medium active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                    >
                      <Plus size={15} className="transition-transform duration-200 group-hover:rotate-90" />
                      {t("add_another_task")}
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">

                <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6 transition-all duration-200">
                  <div className="flex items-center justify-between mb-5">
                    <h3 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                      {t("overview")}
                    </h3>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium ${morningSubmitted
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                      : "bg-slate-100/80 text-slate-500 dark:bg-slate-800 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700"
                      }`}>
                      {morningSubmitted ? `✓ ${t("submitted")}` : t("draft")}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-5">
                    <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/50 text-center transition-colors">
                      <div className="text-2xl font-medium text-slate-700 dark:text-slate-100 tabular-nums">{morningItems.length}</div>
                      <div className="text-[10px] text-slate-400 font-normal uppercase tracking-wider mt-1">{t("tasks_planned")}</div>
                    </div>
                    <div className="p-4 rounded-xl bg-cyan-50/50 dark:bg-cyan-950/30 border border-cyan-100/80 dark:border-cyan-900/50 text-center transition-colors">
                      <div className="text-2xl font-medium text-[#01728e] dark:text-cyan-300 tabular-nums flex items-center justify-center gap-1.5">
                        <Clock size={16} className="text-[#01728e]/80 dark:text-cyan-400" aria-hidden="true" />
                        {totalMorningEstHours}h
                      </div>
                      <div className="text-[10px] text-[#01728e]/75 dark:text-cyan-400/80 font-normal uppercase tracking-wider mt-1">{t("est_hours")}</div>
                    </div>
                  </div>

                  {morningItems.length > 0 && (
                    <div className="mb-5 pb-5 border-b border-slate-100 dark:border-slate-700/60">
                      <div className="text-[10px] font-medium text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2">{t("priority_breakdown")}</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {PRIORITIES.map(p => {
                          const count = morningPriorityCounts[p] || 0;
                          if (count === 0) return null;
                          return (
                            <span key={p} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-medium border capitalize ${PRIORITY_STYLES[p]}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${PRIORITY_DOT[p]}`} />
                              {count} {t(`${p}`)}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {morningReadOnly ? (
                      <>
                        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-800/50 flex items-center gap-2.5 mb-2">
                          <Check size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">{t("morning_submitted")}</span>
                        </div>
                        {!eveningSubmitted && (
                          <button
                            type="button"
                            onClick={() => setIsEditingMorning(true)}
                            className="group w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium active:scale-[0.99] transition-all"
                          >
                            <PencilLine size={15} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" /> {t("edit_plan")}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab("evening")}
                          className="group w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-medium text-xs shadow-xs active:scale-[0.99] transition-all"
                        >
                          <Moon size={15} className="transition-transform duration-300 group-hover:-rotate-12" aria-hidden="true" />
                          {t("goto_evening")}
                          <ArrowRight size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                        </button>
                      </>
                    ) : isEditingMorning ? (
                      <>
                        <button
                          type="button"
                          onClick={updateMorning}
                          disabled={isSubmitting || morningItems.every(i => !i.title.trim())}
                          className="group w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm shadow-xs active:scale-[0.99] transition-all"
                        >
                          {isSubmitting ? (
                            <><div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" /> {t("updating")}</>
                          ) : (
                            <><PencilLine size={15} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" /> {t("update_morning")}</>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setIsEditingMorning(false); loadReport(); }}
                          disabled={isSubmitting}
                          className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium active:scale-[0.99] transition-all"
                        >
                          {t("cancel")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={submitMorning}
                          disabled={isSubmitting || morningItems.every(i => !i.title.trim())}
                          className="group w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm shadow-xs active:scale-[0.99] transition-all"
                        >
                          {isSubmitting ? (
                            <><div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" /> {t("submitting")}</>
                          ) : (
                            <>
                              <Sun size={16} className="transition-transform duration-300 group-hover:rotate-45" aria-hidden="true" />
                              {t("submit_morning")}
                            </>
                          )}
                        </button>
                        <p className="text-[11px] text-slate-400 text-center leading-normal mt-1">
                          {t("submit_help")}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl border border-slate-200/70 dark:border-slate-800 p-6 group transition-all duration-200">
                  <div className="flex items-center gap-2.5 mb-3.5">
                    <span className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 text-[#01728e] dark:text-cyan-400 ring-1 ring-slate-200/80 dark:ring-slate-700 flex items-center justify-center">
                      <Lightbulb size={14} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
                    </span>
                    <h4 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-widest">{t("productivity_tips")}</h4>
                  </div>
                  <ul className="space-y-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    <li className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-cyan-500/80 shrink-0" />
                      <span><span className="font-medium text-slate-700 dark:text-slate-200">{t("tip1_title")}</span> {t("tip1_text")}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500/80 shrink-0" />
                      <span><span className="font-medium text-slate-700 dark:text-slate-200">{t("tip2_title")}</span> {t("tip2_text")}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/80 shrink-0" />
                      <span><span className="font-medium text-slate-700 dark:text-slate-200">{t("tip3_title")}</span> {t("tip3_text")}</span>
                    </li>
                  </ul>
                </div>
              </div>
            </>
          )}

          {activeTab === "evening" && (
            <>
              <div className="lg:col-span-8 space-y-6">

                {eveningSubmitted && (
                  <div className="flex items-center gap-3 p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-800/60">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm shrink-0"><LockKeyhole size={15} aria-hidden="true" /></div>
                    <div>
                      <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{t("evening_locked")}</p>
                      <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/70 mt-0.5">
                        {existingReport?.eveningReport?.submittedAt
                          ? `${t("submitted_at")} ${new Date(existingReport.eveningReport.submittedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} ${t("evening_readonly")}`
                          : `${t("already_submitted")} ${t("evening_readonly")}`
                        }
                      </p>
                    </div>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6">
                  <div className="flex items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap">
                    <div className="flex items-center gap-2.5 group">
                      <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200/80 dark:bg-amber-950/60 dark:text-amber-400 dark:ring-amber-800/60 flex items-center justify-center">
                        <Hourglass size={15} className="transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-[15px] font-medium text-slate-800 dark:text-slate-100">Tasks to Update</h3>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-normal bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/60 tabular-nums">
                            {pendingItems.length}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-slate-400">Update status, actual hours, or mark tasks as completed</p>
                      </div>
                    </div>

                    {!eveningSubmitted && (
                      <button
                        type="button"
                        onClick={() => addEveningItem("carried_forward" as TaskItemStatus)}
                        className="group flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-700 hover:bg-amber-100 text-xs font-medium active:scale-95 transition-all cursor-pointer"
                      >
                        <Plus size={14} className="transition-transform duration-200 group-hover:rotate-90" /> {t("add_task")}
                      </button>
                    )}
                  </div>

                  {pendingItems.length === 0 ? (
                    <div className="py-8 rounded-2xl border border-dashed border-amber-200/80 dark:border-amber-900/40 text-center bg-amber-50/20 dark:bg-amber-900/5">
                      <p className="text-sm text-amber-700 dark:text-amber-400 font-medium">{t("all_completed")}</p>
                      <p className="text-xs text-slate-400 mt-1">{t("all_completed_help")}</p>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-4 mb-4">
                        {eveningItems.map((item, globalIdx) =>
                          PENDING_STATUSES.includes(item.status as TaskItemStatus) ? (
                            <EveningTaskCard
                              key={globalIdx}
                              item={item}
                              index={pendingItems.findIndex((_, i) => eveningItems.indexOf(pendingItems[i]) === globalIdx)}
                              bucket="pending"
                              onChange={(f, v) => updateEveningItem(globalIdx, f, v)}
                              onRemove={() => removeEveningItem(globalIdx)}
                              readOnly={eveningSubmitted}
                            />
                          ) : null
                        )}
                      </div>

                      {!eveningSubmitted && (
                        <button
                          type="button"
                          onClick={() => addEveningItem("carried_forward" as TaskItemStatus)}
                          className="w-full py-3 rounded-2xl border border-dashed border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 hover:border-amber-400 hover:text-amber-700 hover:bg-amber-50/40 text-xs font-medium transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {t("add_pending_task")}
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-6">
                  <div className="flex items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex-wrap">
                    <div className="flex items-center gap-2.5 group">
                      <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-800/60 flex items-center justify-center">
                        <Check size={16} strokeWidth={2.5} className="transition-transform duration-200 group-hover:scale-110" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-[15px] font-medium text-slate-800 dark:text-slate-100">{t("completed_tasks")}</h3>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-normal bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60 tabular-nums">
                            {completedItems.length}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-slate-400">Tasks marked as completed appear here</p>
                      </div>
                    </div>

                    {!eveningSubmitted && (
                      <button
                        type="button"
                        onClick={() => addEveningItem("completed" as TaskItemStatus)}
                        className="group flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-700 hover:bg-emerald-100 text-xs font-medium active:scale-95 transition-all cursor-pointer"
                      >
                        <Plus size={14} className="transition-transform duration-200 group-hover:rotate-90" /> {t("add_task")}
                      </button>
                    )}
                  </div>

                  {completedItems.length === 0 ? (
                    <div className="py-8 rounded-2xl border border-dashed border-emerald-200/80 dark:border-emerald-900/40 text-center bg-emerald-50/20 dark:bg-emerald-900/5">
                      <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">{t("no_completed")}</p>
                      <p className="text-xs text-slate-400 mt-1">Mark a task above as Completed to move it here</p>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-4 mb-4">
                        {eveningItems.map((item, globalIdx) =>
                          COMPLETED_STATUSES.includes(item.status as TaskItemStatus) ? (
                            <EveningTaskCard
                              key={globalIdx}
                              item={item}
                              index={completedItems.findIndex((_, i) => eveningItems.indexOf(completedItems[i]) === globalIdx)}
                              bucket="completed"
                              onChange={(f, v) => updateEveningItem(globalIdx, f, v)}
                              onRemove={() => removeEveningItem(globalIdx)}
                              readOnly={eveningSubmitted}
                            />
                          ) : null
                        )}
                      </div>

                      {!eveningSubmitted && (
                        <button
                          type="button"
                          onClick={() => addEveningItem("completed" as TaskItemStatus)}
                          className="w-full py-3 rounded-2xl border border-dashed border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50/40 text-xs font-medium transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {t("add_completed_task")}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="lg:col-span-4 lg:sticky top-6 right-4 self-start space-y-5">

                <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-slate-200/90 dark:border-slate-700/70 shadow-2xs p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                      {t("summary")}
                    </h3>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium ${eveningSubmitted
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                      : "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800"
                      }`}>
                      {eveningSubmitted ? `✓ ${t("submitted")}` : t("in_progress")}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/50 mb-4">
                    <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                      <span className="text-slate-600 dark:text-slate-300">{t("completion_rate")}</span>
                      <span className="text-cyan-700 dark:text-cyan-300 font-semibold tabular-nums">{eveningCompletionRate}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-cyan-600 transition-all duration-500"
                        style={{ width: `${eveningCompletionRate}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mb-5">
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 text-center">
                      <div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">{completedItems.length}</div>
                      <div className="text-[9px] text-emerald-700/80 dark:text-emerald-400/80 font-medium uppercase tracking-wide mt-0.5">{t("completed")}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40 text-center">
                      <div className="text-xl font-semibold text-amber-600 dark:text-amber-400 tabular-nums">{pendingItems.length}</div>
                      <div className="text-[9px] text-amber-700/80 dark:text-amber-400/80 font-medium uppercase tracking-wide mt-0.5">{t("pending")}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-100 dark:border-cyan-900/50 text-center">
                      <div className="text-xl font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">{actualHour}h</div>
                      <div className="text-[9px] text-cyan-700/80 dark:text-cyan-400/80 font-medium uppercase tracking-wide mt-0.5">{t("actual_hours")}</div>
                    </div>
                  </div>

                  <div className="mb-5 pb-5 border-b border-slate-100 dark:border-slate-700/60">
                    <FieldLabel>{t("overall_mood")}</FieldLabel>
                    <div className="grid grid-cols-5 gap-2 mt-2">
                      {MOODS.map(m => {
                        const selected = overallMood === m.value;
                        return (
                          <button
                            key={m.value}
                            type="button"
                            onClick={() => !eveningSubmitted && setOverallMood(m.value)}
                            disabled={eveningSubmitted}
                            title={m.label}
                            className={`group/mood relative flex flex-col items-center py-2.5 px-1 rounded-xl border transition-all duration-200 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed
                              ${selected
                                ? `${m.color} shadow-xs -translate-y-0.5`
                                : "border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-slate-900/40 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/80 hover:-translate-y-0.5 hover:shadow-2xs"
                              }`}
                          >
                            <motion.span
                              key={selected ? `${m.value}-selected` : m.value}
                              initial={selected ? { scale: 0.7, rotate: -12 } : false}
                              animate={
                                selected
                                  ? m.value === "excellent"
                                    ? { scale: [0.7, 1.22, 1], y: [3, -4, 0], rotate: [-12, 6, 0] }
                                    : m.value === "stressed"
                                      ? { scale: [0.75, 1.18, 1], x: [0, -3, 3, -2, 0] }
                                      : { scale: [0.72, 1.2, 1], rotate: [-10, 8, 0] }
                                  : { scale: 1, rotate: 0 }
                              }
                              whileTap={{ scale: 0.85 }}
                              transition={{ duration: 0.45, ease: "easeOut" }}
                              className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors duration-200 ${selected ? m.iconBg : "bg-slate-50 dark:bg-slate-800/80 group-hover/mood:bg-white dark:group-hover/mood:bg-slate-700"}`}
                            >
                              {m.emoji}
                            </motion.span>
                            <span className="text-[10px] font-medium mt-1.5 truncate max-w-full">{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">

                    {err && <p className="text-rose-500 text-xs font-medium">{err}</p>}
                    {!eveningSubmitted && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/30 border border-slate-200 dark:border-slate-700/60 flex items-start gap-2.5 mb-4">
                        <input
                          type="checkbox"
                          id="finalSubmitCheck"
                          name="isFinalSubmitted"
                          checked={isFinalSubmitted}
                          onChange={(e) => setIsFinalSubmitted(e.target.checked)}
                          className="w-4 h-4 mt-0.5 rounded accent-cyan-600 cursor-pointer shrink-0"
                        />
                        <div>
                          <FieldLabel>{t("final_submission")}</FieldLabel>
                          <label htmlFor="finalSubmitCheck" className="text-[11px] text-slate-500 dark:text-slate-400 font-medium cursor-pointer leading-tight block mt-0.5">
                            {t("final_submission_help")}
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {err && <p className="text-rose-500 text-xs font-medium">{err}</p>}
                    {!eveningSubmitted ? (
                      <button
                        type="button"
                        onClick={handleEveningSubmit}
                        disabled={isSubmitting || eveningItems.filter(i => i.title.trim()).length === 0}
                        className="group w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm shadow-xs active:scale-[0.99] transition-all duration-150"
                      >
                        {isSubmitting ? (
                          <>
                            <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                            {t("submitting")}
                          </>
                        ) : (
                          <>
                            <Moon size={16} className="transition-transform duration-300 group-hover:-rotate-12" aria-hidden="true" />
                            {!isFinalSubmitted
                              ? t("save_evening")
                              : t("submit_evening")
                            }
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex items-center justify-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
                        <span className="text-emerald-600 dark:text-emerald-400 text-base"><LockKeyhole size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" /></span>
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          {t("report_locked")}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 p-5 space-y-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-base"><ClipboardList size={16} className="inline-block shrink-0 align-text-bottom" aria-hidden="true" /></span>
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                      {t("retrospective")}
                    </h3>
                  </div>

                  <div className="p-3.5 rounded-xl bg-emerald-50/40 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-900/30">
                    <FieldLabel><Sparkles size={14} className="mr-1.5 inline-block align-text-bottom text-emerald-600" aria-hidden="true" />{t("achievements").replace(/^🏆\s*/u, "")}</FieldLabel>
                    <TextArea
                      value={achievements}
                      onChange={setAchievements}
                      placeholder={t("achievements_2")}
                      rows={2}
                      disabled={eveningSubmitted}
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-rose-50/40 dark:bg-rose-900/10 border border-rose-100 dark:border-rose-900/30">
                    <FieldLabel><TriangleAlert size={14} className="mr-1.5 inline-block align-text-bottom text-rose-600" aria-hidden="true" />{t("blockers_challenges").replace(/^🚧\s*/u, "")}</FieldLabel>
                    <TextArea
                      value={blockers}
                      onChange={setBlockers}
                      placeholder={t("blockers_3")}
                      rows={2}
                      disabled={eveningSubmitted}
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-blue-50/40 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30">
                    <FieldLabel>{t("tomorrows_plan")}</FieldLabel>
                    <TextArea
                      value={tomorrowPlan}
                      onChange={setTomorrowPlan}
                      placeholder={t("tomorrow")}
                      rows={2}
                      disabled={eveningSubmitted}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

        </div>
      </div>

      <AchievementCelebration
        open={celebrationStats !== null}
        onClose={() => setCelebrationStats(null)}
        badge="Day Wrapped · Report Locked"
        title="Evening Report Submitted!"
        subtitle="Great work today. Your progress has been finalized and recorded."
        stats={
          celebrationStats
            ? [
              {
                label: "Completed",
                value: celebrationStats.completed,
                icon: "completed",
              },
              {
                label: "Logged",
                value: `${celebrationStats.hours}h`,
                icon: "hours",
              },
            ]
            : []
        }
      />
    </div>
  );
};

export default TaskReportCreatePage;
