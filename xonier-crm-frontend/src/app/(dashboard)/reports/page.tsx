"use client";

import React, { JSX, useState, useEffect, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import { TaskReportService } from "@/src/services/taskReport.service";
import type { TaskReport } from "@/src/types/task/taskReport";
import { MdDelete } from "react-icons/md";
import Link from "next/link";
import { toast } from "react-toastify";
import DateFilterButton from "@/src/components/common/dateFilter";
import { DateFilter } from "@/src/types/components/ui/dateFilter.types";
import { usePermissions } from "@/src/hooks/usePermissions";
import { PERMISSIONS, TASK_REPORT_STATUS } from "@/src/constants/enum";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { User, UserRole } from "@/src/types";
import axios from "axios";
import extractErrorMessages from "../../utils/error.utils";
import { AuthService } from "@/src/services/auth.service";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { IoIosSearch } from "react-icons/io";
import { MdClose } from "react-icons/md";
import { RoleService } from "@/src/services/role.service";
import { IoChevronDown } from "react-icons/io5";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Clock,
  FileBarChart,
  FileText,
  Inbox,
  Info,
  MessageSquare,
  Moon,
  RefreshCw,
  Search,
  Send,
  Star,
  Sun,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { FormatDate, FormatWeekday } from "@/src/components/common/FormateDate";

const STATUS_META: Record<
  string,
  { label: string; dot: string; bg: string; text: string; border: string }
> = {
  morning_pending: {
    label: "Morning Pending",
    dot: "bg-amber-500",
    bg: "bg-amber-50/90 dark:bg-amber-950/40",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-200/80 dark:border-amber-800/60",
  },
  morning_submitted: {
    label: "Morning Done",
    dot: "bg-sky-500",
    bg: "bg-sky-50/90 dark:bg-sky-950/40",
    text: "text-sky-700 dark:text-sky-300",
    border: "border-sky-200/80 dark:border-sky-800/60",
  },
  evening_pending: {
    label: "Evening Pending",
    dot: "bg-amber-500",
    bg: "bg-amber-50/90 dark:bg-amber-950/40",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-200/80 dark:border-amber-800/60",
  },
  evening_submitted: {
    label: "Evening Done",
    dot: "bg-emerald-500",
    bg: "bg-emerald-50/90 dark:bg-emerald-950/40",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200/80 dark:border-emerald-800/60",
  },
  submitted: {
    label: "Submitted",
    dot: "bg-emerald-500",
    bg: "bg-emerald-50/90 dark:bg-emerald-950/40",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200/80 dark:border-emerald-800/60",
  },
  reviewed: {
    label: "Reviewed",
    dot: "bg-violet-500",
    bg: "bg-violet-50/90 dark:bg-violet-950/40",
    text: "text-violet-700 dark:text-violet-300",
    border: "border-violet-200/80 dark:border-violet-800/60",
  },
};

const AVATAR_TONES = [
  "bg-cyan-100 text-cyan-800 ring-cyan-200/70 dark:bg-cyan-950/70 dark:text-cyan-300 dark:ring-cyan-800/60",
  "bg-emerald-100 text-emerald-800 ring-emerald-200/70 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-800/60",
  "bg-violet-100 text-violet-800 ring-violet-200/70 dark:bg-violet-950/70 dark:text-violet-300 dark:ring-violet-800/60",
  "bg-amber-100 text-amber-800 ring-amber-200/70 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-800/60",
  "bg-rose-100 text-rose-800 ring-rose-200/70 dark:bg-rose-950/70 dark:text-rose-300 dark:ring-rose-800/60",
  "bg-sky-100 text-sky-800 ring-sky-200/70 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-800/60",
];

const stripLeadingEmoji = (value: string) =>
  value.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\s]+/u, "").trim();

const getAvatarTone = (seed: string) => {
  const hash = Array.from(seed).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return AVATAR_TONES[hash % AVATAR_TONES.length];
};

const MOOD_EMOJI: Record<string, string> = {
  excellent: "🚀",
  good: "😊",
  neutral: "😐",
  tired: "😴",
  stressed: "😰",
};

const PRIORITY_BADGE: Record<string, string> = {
  critical: "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400",
  high: "bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400",
  medium: "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400",
  low: "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400",
};

function StatusBadge({ status }: { status: string }) {
  const m = STATUS_META[status] ?? {
    label: status,
    dot: "bg-slate-400",
    bg: "bg-slate-50 dark:bg-slate-800",
    text: "text-slate-600 dark:text-slate-400",
    border: "border-slate-200 dark:border-slate-700",
  };
  const {t} = useTranslation()
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${m.bg} ${m.text} border ${m.border || "border-current/15"}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
      {t(m.label.toLowerCase())}
    </span>
  );
}

function ProgressRing({ pct }: { pct: number }) {
  const r = 16;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  const color = pct === 100 ? "#10b981" : pct >= 50 ? "#3b82f6" : "#f59e0b";
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0">
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        className="text-gray-100 dark:text-gray-700"
      />
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform="rotate(-90 20 20)"
        style={{ transition: "stroke-dashoffset 0.6s ease" }}
      />
      <text
        x="20"
        y="24"
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        fill={color}
      >
        {pct}%
      </text>
    </svg>
  );
}

function MiniSparkline({
  values,
  color,
  id,
}: {
  values: number[];
  color: string;
  id: string;
}) {
  const width = 68;
  const height = 26;
  const pad = 2;

  if (!values.length) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 opacity-40">
        <line
          x1={pad}
          y1={height / 2}
          x2={width - pad}
          y2={height / 2}
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const pts = values.length === 1 ? [values[0], values[0]] : values;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const range = max - min;

  const coords = pts.map((v, idx) => {
    const x = pad + (idx / (pts.length - 1)) * (width - pad * 2);
    const y =
      range === 0
        ? height / 2
        : height - pad - ((v - min) / range) * (height - pad * 2);
    return { x, y };
  });

  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${coords[0].x.toFixed(1)},${height} L ${coords
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" L ")} L ${coords[coords.length - 1].x.toFixed(1)},${height} Z`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#spark-${id})`} />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
      />
      <circle
        cx={coords[coords.length - 1].x}
        cy={coords[coords.length - 1].y}
        r="2.2"
        fill={color}
      />
    </svg>
  );
}

function computeTrendDelta(series: number[]): {
  direction: "up" | "down" | "flat";
  pct: number;
} {
  if (series.length < 2) return { direction: "flat", pct: 0 };
  const mid = Math.floor(series.length / 2);
  const earlier = series.slice(0, mid);
  const recent = series.slice(mid);
  const avg = (arr: number[]) =>
    arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;
  const prevAvg = avg(earlier);
  const currAvg = avg(recent);
  if (prevAvg === 0 && currAvg === 0) return { direction: "flat", pct: 0 };
  if (prevAvg === 0) return { direction: "up", pct: 100 };
  const diff = Math.round(((currAvg - prevAvg) / prevAvg) * 100);
  if (diff > 0) return { direction: "up", pct: diff };
  if (diff < 0) return { direction: "down", pct: Math.abs(diff) };
  return { direction: "flat", pct: 0 };
}

function ExpandableRow({
  report,
  canDelete,
  handleDelete,
  onReviewed,
}: {
  report: TaskReport;
  canDelete: boolean;
  handleDelete: (id: string, date: string) => Promise<void>;
  onReviewed: (id: string, comment: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reviewComment, setReviewComment] = useState(report.managerComment ?? "");
  const [rating, setRating] = useState<number>(0);
  const [reviewSaving, setReviewSaving] = useState(false);
  const router = useRouter();

  const morningItems = report.morningAgenda?.items ?? [];
  const completedItems = report.eveningReport?.completedItems ?? [];
  const pendingItems = report.eveningReport?.pendingItems ?? [];
  const totalEst = morningItems.reduce(
    (s, i) => s + (i.estimatedHours ?? 0),
    0
  );

  const totalActual =
    Number(completedItems.reduce((s, i) => s + (i.actualHours ?? 0), 0)) +
    Number(pendingItems.reduce((s, i) => s + (i.actualHours ?? 0), 0));
  const user = report.user;
  const initials =
    `${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase() || "?";
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const userAny = user as (typeof user & { role?: { name?: string } | string; department?: { name?: string } | string; designation?: string; userRole?: Array<{ name?: string }> }) | undefined;
  const roleLabel =
    typeof userAny?.role === "string"
      ? userAny.role
      : userAny?.role?.name || userAny?.userRole?.[0]?.name || userAny?.designation || "";
  const deptLabel =
    typeof userAny?.department === "string"
      ? userAny.department
      : userAny?.department?.name || "";
  const subtitle = [roleLabel, deptLabel].filter(Boolean).join(" · ") || user?.email || "";
  const avatarTone = getAvatarTone(user?.id || fullName || report.id);

  const plannedCount = morningItems.length;
  const doneCount = completedItems.length;
  const taskPct = plannedCount > 0 ? Math.min(100, Math.round((doneCount / plannedCount) * 100)) : 0;

  const diffHours = totalActual - totalEst;
  const isEveningPending = !report.eveningReport?.isSubmitted && totalActual === 0 && totalEst > 0;
  const hoursPct = totalEst > 0 ? Math.min(100, Math.round((totalActual / totalEst) * 100)) : totalActual > 0 ? 100 : 0;
  const varianceChip = isEveningPending
    ? { label: "Pending", cls: "bg-slate-100 text-slate-500 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700" }
    : totalEst === 0 && totalActual === 0
    ? { label: "No est.", cls: "bg-slate-100 text-slate-500 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700" }
    : Math.abs(diffHours) < 0.05
    ? { label: "On track", cls: "bg-emerald-50/90 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60" }
    : diffHours > 0
    ? { label: `+${diffHours.toFixed(1)}h over`, cls: "bg-amber-50/90 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60" }
    : { label: `${Math.abs(diffHours).toFixed(1)}h under`, cls: "bg-sky-50/90 text-sky-700 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60" };

  return (
    <>
      <tr
        className="text-nowrap border-b border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-all duration-150 ease-out cursor-pointer group"
        onClick={() => router.push(`/report/detail/${report.id}`)}
      >
        <td className="px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className={`w-8.5 h-8.5 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ring-1 ${avatarTone}`}>
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-900 dark:text-white leading-tight group-hover:text-[#01728e] dark:group-hover:text-cyan-400 transition-colors">
                {fullName || "Unassigned"}
              </p>
              {subtitle && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 truncate max-w-[190px]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
        </td>

        <td className="px-5 py-3.5">
          <div className="flex flex-col">
            <span className="text-xs font-medium text-slate-800 dark:text-white">
              {FormatDate(report.reportDate)}
            </span>
            <span className="text-[10.5px] text-slate-400 font-normal">
              {FormatWeekday(report.reportDate)}
            </span>
          </div>
        </td>

        <td className="px-5 py-3.5">
          <StatusBadge status={report.status} />
        </td>

        <td className="px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-[96px]">
            <div className="h-1.5 w-16 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  taskPct === 100 && plannedCount > 0
                    ? "bg-emerald-500"
                    : taskPct > 0
                    ? "bg-cyan-500"
                    : "bg-slate-300 dark:bg-slate-600"
                }`}
                style={{ width: `${taskPct}%` }}
              />
            </div>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums">
              {doneCount}/{plannedCount}
            </span>
          </div>
        </td>

        <td className="px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-[180px]">
            <div className="flex flex-col gap-1 flex-1 min-w-[80px]">
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="font-medium text-slate-700 dark:text-slate-200">{totalActual.toFixed(1)}h</span>
                <span className="text-slate-400">/ {totalEst.toFixed(1)}h</span>
              </div>
              <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    diffHours > 0.05 ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${hoursPct}%` }}
                />
              </div>
            </div>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 ${varianceChip.cls}`}>
              {varianceChip.label}
            </span>
          </div>
        </td>

        <td className="px-5 py-3.5 text-center">
          {report.eveningReport?.overallMood ? (
            <span
              title={t(report.eveningReport.overallMood)}
              aria-label={t(report.eveningReport.overallMood)}
              className="inline-flex items-center justify-center text-lg leading-none cursor-default select-none"
            >
              {MOOD_EMOJI[report.eveningReport.overallMood] ?? "•"}
            </span>
          ) : (
            <span className="text-slate-400 dark:text-slate-500 text-xs">—</span>
          )}
        </td>

        <td className="px-5 py-3.5">
          {report.isReviewed ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-violet-50/90 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300 border border-violet-200/80 dark:border-violet-800/60">
              <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />
              {t("reviewed")}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100/90 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700/60">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              {t("pending")}
            </span>
          )}
        </td>

        <td className="px-3 py-3.5 text-center">
          <button
            type="button"
            className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 transition cursor-pointer"
            onClick={(e) => {
              setOpen((o) => !o);
              e.stopPropagation();
            }}
            title="Toggle Details"
          >
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            />
          </button>
        </td>

        <td className="px-5 py-3.5 text-center">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(report.id, report.reportDate);
            }}
            disabled={!canDelete}
            title={t("delete") || "Delete Report"}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition disabled:opacity-30 cursor-pointer"
          >
            <MdDelete className="text-base" />
          </button>
        </td>
      </tr>

      {open && (
        <tr className="bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800">
          <td colSpan={9} className="px-5 py-0">
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="overflow-hidden py-5 space-y-4"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Morning Agenda Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center justify-between gap-2 mb-3.5 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/60 flex items-center justify-center">
                        <Sun size={15} />
                      </span>
                      <h4 className="text-sm font-medium text-slate-800 dark:text-white">
                        {t("morning_agenda")}
                      </h4>
                    </div>
                    {report.morningAgenda?.goals && (
                      <span
                        title={report.morningAgenda.goals}
                        className="text-xs text-slate-500 dark:text-slate-400 italic max-w-[220px] truncate"
                      >
                        &ldquo;{report.morningAgenda.goals}&rdquo;
                      </span>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {morningItems.length === 0 ? (
                      <p className="text-xs text-slate-400 italic py-4 text-center">
                        {t("no_items_planned")}
                      </p>
                    ) : (
                      morningItems.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-800"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="w-5 h-5 rounded-md bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-medium text-slate-800 dark:text-white">
                                  {item.title}
                                </span>
                                {item.priority && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${PRIORITY_BADGE[item.priority] ?? PRIORITY_BADGE.low}`}
                                  >
                                    {item.priority}
                                  </span>
                                )}
                                {item.linkedTaskId && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-cyan-50 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400">
                                    {item.linkedTaskId}
                                  </span>
                                )}
                              </div>
                              {item.description && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                                  {item.description}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-sky-50 text-sky-700 border border-sky-200/70 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60">
                              Planned
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              Est {item.estimatedHours ?? 0}h
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Evening Report Card */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center justify-between gap-2 mb-3.5 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-lg bg-cyan-50 dark:bg-cyan-950/50 text-[#01728e] dark:text-cyan-400 border border-cyan-200/70 dark:border-cyan-800/60 flex items-center justify-center">
                        <Moon size={15} />
                      </span>
                      <h4 className="text-sm font-medium text-slate-800 dark:text-white">
                        {t("evening_report")}
                      </h4>
                    </div>
                    {report.eveningReport?.overallMood && (
                      <span
                        title={t(report.eveningReport.overallMood)}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400"
                      >
                        <span className="text-base leading-none">{MOOD_EMOJI[report.eveningReport.overallMood]}</span>
                        <span className="capitalize">{t(report.eveningReport.overallMood)}</span>
                      </span>
                    )}
                  </div>

                  {report.eveningReport?.isSubmitted ? (
                    <div className="space-y-3">
                      {report.eveningReport.completedItems.map((item, index) => {
                        const est = item.estimatedHours ?? 0;
                        const act = item.actualHours ?? 0;
                        return (
                          <div
                            key={index}
                            className="flex items-start justify-between gap-3 p-3 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/15 border border-emerald-200/60 dark:border-emerald-800/40"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="text-xs font-medium text-slate-800 dark:text-white">
                                  {item.title}
                                </span>
                                {item.priority && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${PRIORITY_BADGE[item.priority] ?? PRIORITY_BADGE.low}`}
                                  >
                                    {item.priority}
                                  </span>
                                )}
                              </div>
                              {item.description && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 pl-5">
                                  {item.description}
                                </p>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white dark:bg-slate-800 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                              Est {est}h → Actual {act}h ✓
                            </span>
                          </div>
                        );
                      })}

                      {pendingItems.length > 0 && (
                        <div className="space-y-2">
                          {pendingItems.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-start justify-between gap-3 p-3 rounded-xl bg-amber-50/40 dark:bg-amber-950/15 border border-amber-200/60 dark:border-amber-800/40"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Clock size={13} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                  <span className="text-xs font-medium text-slate-800 dark:text-white">
                                    {item.title}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium capitalize bg-amber-100/80 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                    {String(item.status).replace(/_/g, " ")}
                                  </span>
                                </div>
                                {item.blockerReason && (
                                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1 pl-5">
                                    Blocker: {item.blockerReason}
                                  </p>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                Est {item.estimatedHours ?? 0}h → Actual {item.actualHours ?? 0}h
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Highlighted Evening Notes & Blockers */}
                      {report.eveningReport.blockers && (
                        <div className="p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 flex items-start gap-2.5">
                          <AlertTriangle size={15} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 uppercase tracking-wider mb-0.5">
                              {t("blockers_2")}
                            </p>
                            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">
                              {report.eveningReport.blockers}
                            </p>
                          </div>
                        </div>
                      )}
                      {report.eveningReport.achievements && (
                        <div className="p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/60 flex items-start gap-2.5">
                          <Trophy size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider mb-0.5">
                              {t("achievements")}
                            </p>
                            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">
                              {report.eveningReport.achievements}
                            </p>
                          </div>
                        </div>
                      )}
                      {report.eveningReport.tomorrowPlan && (
                        <div className="p-3 rounded-xl bg-sky-50/80 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-800/60 flex items-start gap-2.5">
                          <Calendar size={15} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 uppercase tracking-wider mb-0.5">
                              {t("tomorrow_s_plan")}
                            </p>
                            <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">
                              {report.eveningReport.tomorrowPlan}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-28 text-slate-400 dark:text-slate-500 gap-2">
                      <Moon size={22} className="opacity-50" />
                      <p className="text-xs font-medium">
                        {t("evening_report_not_submitted_yet")}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Admin Review & Feedback Action Panel */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400 border border-violet-200/70 dark:border-violet-800/60 flex items-center justify-center shrink-0">
                      <MessageSquare size={14} />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-slate-800 dark:text-white">
                        Admin Review &amp; Feedback
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {report.isReviewed
                          ? "Reviewed — update your feedback anytime"
                          : "Leave a rating or comment and mark this report as reviewed"}
                      </p>
                    </div>
                  </div>

                  {/* Star Rating */}
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-slate-400 mr-1.5">Rating:</span>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star === rating ? 0 : star)}
                        aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                        className="p-0.5 transition-transform hover:scale-110 cursor-pointer"
                      >
                        <Star
                          size={15}
                          className={
                            star <= rating
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300 dark:text-slate-600"
                          }
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex flex-col sm:flex-row gap-2.5">
                  <textarea
                    rows={2}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Write feedback or review comment for the employee..."
                    className="flex-1 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 px-3.5 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-violet-500/20 focus:border-violet-400 resize-none"
                  />
                  <button
                    type="button"
                    disabled={reviewSaving}
                    onClick={async () => {
                      setReviewSaving(true);
                      try {
                        const finalComment = [
                          rating > 0 ? `[Rating: ${rating}/5]` : "",
                          reviewComment.trim(),
                        ]
                          .filter(Boolean)
                          .join(" ");
                        await TaskReportService.reviewReport(report.id, finalComment);
                        onReviewed(report.id, finalComment);
                        toast.success("Report marked as reviewed");
                      } catch {
                        toast.error("Could not save review. Please try again.");
                      } finally {
                        setReviewSaving(false);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#01728e] hover:bg-[#015f77] text-white text-xs font-medium transition-colors disabled:opacity-50 shrink-0 cursor-pointer self-end sm:self-stretch"
                  >
                    <Check size={14} />
                    {reviewSaving
                      ? "Saving…"
                      : report.isReviewed
                      ? "Update Review"
                      : "Mark as Reviewed"}
                  </button>
                </div>
              </div>
            </motion.div>
          </td>
        </tr>
      )}
    </>
  );
}

function SkeletonRow() {
  return (
    <tr className="animate-pulse border-b border-slate-100 dark:border-slate-800/80">
      <td className="px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="w-8.5 h-8.5 rounded-full bg-slate-200/80 dark:bg-slate-800 shrink-0" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-24 rounded bg-slate-200/80 dark:bg-slate-800" />
            <div className="h-2.5 w-16 rounded bg-slate-100 dark:bg-slate-800/60" />
          </div>
        </div>
      </td>
      <td className="px-5 py-3.5">
        <div className="space-y-1.5">
          <div className="h-3.5 w-20 rounded bg-slate-200/80 dark:bg-slate-800" />
          <div className="h-2.5 w-14 rounded bg-slate-100 dark:bg-slate-800/60" />
        </div>
      </td>
      <td className="px-5 py-3.5">
        <div className="h-5 w-24 rounded-full bg-slate-200/70 dark:bg-slate-800" />
      </td>
      <td className="px-5 py-3.5">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-16 rounded-full bg-slate-200/80 dark:bg-slate-800" />
          <div className="h-3 w-7 rounded bg-slate-200/70 dark:bg-slate-800" />
        </div>
      </td>
      <td className="px-5 py-3.5">
        <div className="flex items-center gap-2">
          <div className="h-4 w-24 rounded bg-slate-200/70 dark:bg-slate-800" />
          <div className="h-5 w-14 rounded-full bg-slate-100 dark:bg-slate-800/60" />
        </div>
      </td>
      <td className="px-5 py-3.5 text-center">
        <div className="h-5 w-5 rounded-full bg-slate-200/70 dark:bg-slate-800 mx-auto" />
      </td>
      <td className="px-5 py-3.5">
        <div className="h-5 w-20 rounded-full bg-slate-200/70 dark:bg-slate-800" />
      </td>
      <td className="px-3 py-3.5">
        <div className="h-5 w-5 rounded bg-slate-100 dark:bg-slate-800/60 mx-auto" />
      </td>
      <td className="px-5 py-3.5">
        <div className="h-5 w-5 rounded bg-slate-100 dark:bg-slate-800/60 mx-auto" />
      </td>
    </tr>
  );
}

function CustomDropdownFilter({
  placeholder,
  value,
  inputValue,
  onInputChange,
  onSelect,
  onClear,
  items,
  loading,
  showDropdown,
  setShowDropdown,
  renderItem,
  renderSelected,
  emptyText,
  dropdownRef,
}: {
  placeholder: string;
  value: string;
  inputValue: string;
  onInputChange: (val: string) => void;
  onSelect: (item: any) => void;
  onClear: () => void;
  items: any[];
  loading?: boolean;
  showDropdown: boolean;
  setShowDropdown: (v: boolean) => void;
  renderItem: (item: any) => React.ReactNode;
  renderSelected?: () => React.ReactNode;
  emptyText?: string;
  dropdownRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={dropdownRef} className="relative min-w-[200px]">
      <div
        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border bg-white dark:bg-gray-800 transition-all
          ${
            showDropdown || value
              ? "border-cyan-400 ring-2 ring-cyan-500/20"
              : "border-gray-200 dark:border-gray-600"
          }`}
      >
        <IoIosSearch className="text-gray-400 text-base flex-shrink-0" />
        <input
          type="text"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onFocus={() => {
            if (inputValue.length > 0 || items.length > 0)
              setShowDropdown(true);
          }}
          placeholder={placeholder}
          className="flex-1 text-sm bg-transparent outline-none text-gray-900 dark:text-white placeholder-gray-400 min-w-0"
        />

        {(inputValue || value) && (
          <button
            type="button"
            onClick={onClear}
            className="text-gray-400 hover:text-red-500 dark:hover:text-red-400 transition-colors flex-shrink-0"
          >
            <MdClose className="text-sm" />
          </button>
        )}
      </div>

      {value && !showDropdown && renderSelected && (
        <div className="absolute -top-2 -right-2">
          <span className="w-4 h-4 rounded-full bg-cyan-500 text-white text-[9px] font-bold flex items-center justify-center">
            ✓
          </span>
        </div>
      )}

      {showDropdown && (
        <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl shadow-xl z-50 overflow-hidden">
          <div className="max-h-52 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-6 text-gray-400">
                <span className="text-2xl mb-1">🔍</span>
                <p className="text-xs">{emptyText ?? "No results found"}</p>
              </div>
            ) : (
              items.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onSelect(item);
                    setShowDropdown(false);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors group"
                >
                  {renderItem(item)}
                </button>
              ))
            )}
          </div>

          {items.length > 0 && (
            <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
              <p className="text-[10px] text-gray-400 dark:text-gray-500">
                {items.length} result{items.length !== 1 ? "s" : ""} found
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const TaskReportListPage = (): JSX.Element => {
  const { t } = useTranslation();
  const [reports, setReports] = useState<TaskReport[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [filterStatus, setFilterStatus] = useState("");
  const [onlyCompletedFilter, setOnlyCompletedFilter] = useState(false);
  const [search, setSearch] = useState("");
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const [usersData, setUsersData] = useState<User[]>([]);
  const [userId, setUserId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [err, setErr] = useState<string[] | string>("");

  const { hasPermission } = usePermissions();

  const [searchInput, setSearchInput] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [departmentSearchInp, setDepartmentSearchInp] = useState("");
  const [departmentSearch, setDepartmentSearch] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [departmentDropdown, setDepartmentDropdown] = useState(false);
  const [departmentsData, setDepartmentsData] = useState<
    { id: string; name: string }[]
  >([]);
  const [departmentLoading, setDepartmentLoading] = useState(false);
  const departmentRef = useRef<HTMLDivElement>(null);

  const [roleSearchInp, setRoleSearchInp] = useState("");
  const [selectedRole, setSelectedRole] = useState<string>("");
  const [roleDropdown, setRoleDropdown] = useState(false);
  const roleRef = useRef<HTMLDivElement>(null);
  const [roleData, setRoleData] = useState<UserRole[]>([]);
  const [statusDropdown, setStatusDropdown] = useState(false);

const STATUS_OPTIONS = [
  { value: "", label: stripLeadingEmoji(t("all_statuses")), dot: "bg-slate-400" },
  {
    value: TASK_REPORT_STATUS.MORNING_PENDING,
    label: stripLeadingEmoji(t("morning_pending_2")),
    dot: "bg-amber-500",
  },
  {
    value: TASK_REPORT_STATUS.EVENING_PENDING,
    label: stripLeadingEmoji(t("evening_pending_2")),
    dot: "bg-amber-500",
  },
  {
    value: TASK_REPORT_STATUS.COMPLETED_PENDING_REVIEW,
    label: stripLeadingEmoji(t("complete_pending_review")),
    dot: "bg-sky-500",
  },
  {
    value: TASK_REPORT_STATUS.SUBMITTED,
    label: stripLeadingEmoji(t("submitted_3")),
    dot: "bg-emerald-500",
  },
  {
    value: TASK_REPORT_STATUS.REVIEWED,
    label: stripLeadingEmoji(t("reviewed_2")),
    dot: "bg-violet-500",
  },
  {
    value: TASK_REPORT_STATUS.NOT_SUBMIT,
    label: stripLeadingEmoji(t("not_submit")),
    dot: "bg-slate-400",
  },
];

  const [dateFilter, setDateFilter] = useState<DateFilter>({
    fromDate: "",
    toDate: "",
  });

  const canDelete = hasPermission(PERMISSIONS.deleteTaskReport);

  // ── Fetch reports ──
  const fetchReports = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await TaskReportService.getAll({
        page: currentPage,
        limit: 10,
        userId: userId,
        status: (filterStatus as TASK_REPORT_STATUS) || undefined,
        fromDate: dateFilter.fromDate || undefined,
        toDate: dateFilter.toDate || undefined,

        // roleId: selectedRole || undefined,
      });

      if (res.status === 200) {
        const d = res.data.data;
        setReports(d.data || []);
        setTotalPages(d.totalPages || 1);
      }
    } catch {
    } finally {
      setIsLoading(false);
    }
  }, [
    currentPage,
    search,
    filterStatus,
    dateFilter,
    userId,
    selectedRole,
  ]);

  const getRoleData = async () => {
    try {
      const result = await RoleService.getRolesWithoutPagination();
      if (result.status === 200) setRoleData(result.data.data);
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    }
  };

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    getRoleData();
  }, []);

  const handleRoleSearch = (val: string) => {
    setRoleSearchInp(val);
    setRoleDropdown(true);
  };

  const handleSearch = (val: string) => {
    setSearchInput(val);
    setShowDropdown(val.length > 0);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearch(val);
      setCurrentPage(1);
    }, 400);
  };

  const handleDepartment = (val: string) => {
    setDepartmentSearchInp(val);
    setDepartmentDropdown(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDepartmentSearch(val);
      setCurrentPage(1);
    }, 400);
  };

  // const getDepartments = async () => {
  //   setDepartmentLoading(true);
  //   try {
  //     const result = await AuthService.getDepartments({
  //       search: departmentSearch,
  //     });
  //     if (result.status === 200) {
  //       setDepartmentsData(result.data.data ?? []);
  //     }
  //   } catch (error) {
  //     process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
  //   } finally {
  //     setDepartmentLoading(false);
  //   }
  // };

  const getUserData = async () => {
    setLoading(true);
    try {
      const result = await AuthService.getAllTeamUsers({ search: search });
      if (result.status === 200) {
        setUsersData(result.data.data);
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error))
        setErr(String(...extractErrorMessages(error)));
      else setErr("Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
      if (
        departmentRef.current &&
        !departmentRef.current.contains(e.target as Node)
      ) {
        setDepartmentDropdown(false);
      }
       if (
        statusRef.current &&
        !statusRef.current.contains(e.target as Node)
      ) {
        setStatusDropdown(false);
      }
      if (
        roleRef.current &&
        !roleRef.current.contains(e.target as Node)
      ) {
        setRoleDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    getUserData();
  }, [search]);

  // useEffect(() => {
  //   if (departmentDropdown) getDepartments();
  // }, [departmentSearch, departmentDropdown]);

  const handleUserId = (user: User) => {
    setUserId(user.id);
    setSearchInput(`${user.firstName} ${user.lastName}`);
    setShowDropdown(false);
    setSearch("");
    setCurrentPage(1);
  };

  const handleDelete = async (id: string, date: string) => {
    try {
      const {isConfirmed} = await ConfirmPopup({
        title: "Are you sure",
        text: `Are you sure to delete ${FormatDate(date)} task report`,
        btnTxt: "Yes, Delete",
      })
      if (isConfirmed) {
        const res = await TaskReportService.deleteReport(id);
        if (res.status === 200) {
          toast.success("Report deleted");
          const filtered = reports.filter((item) => item.id !== id);
          setReports(filtered);
        }
      }
    } catch {
      toast.error("Failed to delete report");
    }
  };

  // ✅ Robust role filter that checks all possible user role structures
  const roleFilteredReports = selectedRole
    ? reports.filter((r) => {
        const user = r.user as any;
        if (!user) return false;

        const targetRoleObj = roleData.find((rd) => rd.id === selectedRole);
        const targetRoleName = targetRoleObj?.name?.toLowerCase().trim();
        const targetId = String(selectedRole).toLowerCase().trim();

        // 1. Direct properties on user object
        const directProps = [user.roleId, user.role_id, user.role, user.userRole];
        for (const val of directProps) {
          if (!val) continue;
          if (typeof val === "string") {
            const v = val.toLowerCase().trim();
            if (v === targetId || (targetRoleName && v === targetRoleName)) return true;
          } else if (typeof val === "object") {
            const objId = String(val.id || val._id || val.roleId || "").toLowerCase().trim();
            const objName = String(val.name || val.roleName || val.title || "").toLowerCase().trim();
            if (objId && objId === targetId) return true;
            if (targetRoleName && objName && objName === targetRoleName) return true;
          }
        }

        // 2. Array properties on user object (roles, userRoles, etc.)
        const arrayProps = [user.roles, user.userRoles, user.user_roles];
        let hasArrayProps = false;

        for (const arr of arrayProps) {
          if (Array.isArray(arr) && arr.length > 0) {
            hasArrayProps = true;
            const match = arr.some((item: any) => {
              if (!item) return false;
              if (typeof item === "string") {
                const v = item.toLowerCase().trim();
                return v === targetId || (targetRoleName && v === targetRoleName);
              }
              if (typeof item === "object") {
                const itemId = String(item.id || item._id || item.roleId || item.role?.id || item.role?._id || "").toLowerCase().trim();
                const itemName = String(item.name || item.roleName || item.role?.name || "").toLowerCase().trim();
                if (itemId && itemId === targetId) return true;
                if (targetRoleName && itemName && itemName === targetRoleName) return true;
              }
              return false;
            });
            if (match) return true;
          }
        }

        // 3. Fallback: If report.user doesn't have role props populated, trust backend results
        const hasRoleInfoOnUser = directProps.some(Boolean) || hasArrayProps;
        if (!hasRoleInfoOnUser) return true;

        return false;
      })
    : reports;

  const filteredReports = onlyCompletedFilter
    ? roleFilteredReports.filter(
        (r) => (r.eveningReport?.completedItems?.length ?? 0) > 0
      )
    : roleFilteredReports;

  const totalReports = filteredReports.length;
  const reviewed = filteredReports.filter((r) => r.isReviewed).length;
  const eveningDone = filteredReports.filter(
    (r) =>
      r.status === TASK_REPORT_STATUS.SUBMITTED ||
      r.status === TASK_REPORT_STATUS.REVIEWED
  ).length;
  const avgCompletion = filteredReports.length
    ? Math.round(
        filteredReports.reduce((sum, r) => {
          const items = r.eveningReport?.completedItems ?? [];
          if (!items.length) return sum;
          return (
            sum +
            items.reduce((s, i) => s + i.completionPercentage, 0) /
              items.length
          );
        }, 0) / filteredReports.length
      )
    : 0;

  // Chronological series for KPI sparklines & period-over-period trends
  const chronologicalReports = [...filteredReports].sort(
    (a, b) =>
      new Date(a.reportDate).getTime() - new Date(b.reportDate).getTime()
  );

  const dailyCountsMap = new Map<string, number>();
  chronologicalReports.forEach((r) => {
    const key = r.reportDate ? r.reportDate.slice(0, 10) : r.id;
    dailyCountsMap.set(key, (dailyCountsMap.get(key) ?? 0) + 1);
  });
  const totalSpark = Array.from(dailyCountsMap.values());
  const eveningSpark = chronologicalReports.map((r) =>
    r.status === TASK_REPORT_STATUS.SUBMITTED ||
    r.status === TASK_REPORT_STATUS.REVIEWED
      ? 100
      : 0
  );
  const reviewedSpark = chronologicalReports.map((r) =>
    r.isReviewed ? 100 : 0
  );
  const completionSpark = chronologicalReports.map((r) => {
    const items = r.eveningReport?.completedItems ?? [];
    if (!items.length) return 0;
    return Math.round(
      items.reduce((s, i) => s + i.completionPercentage, 0) / items.length
    );
  });

  const totalTrend = computeTrendDelta(totalSpark);
  const eveningTrend = computeTrendDelta(eveningSpark);
  const reviewedTrend = computeTrendDelta(reviewedSpark);
  const completionTrend = computeTrendDelta(completionSpark);

  const eveningRate = totalReports
    ? Math.round((eveningDone / totalReports) * 100)
    : 0;
  const reviewedRate = totalReports
    ? Math.round((reviewed / totalReports) * 100)
    : 0;

  const hasActiveFilter =
    search ||
    filterStatus ||
    onlyCompletedFilter ||
    dateFilter.fromDate ||
    dateFilter.toDate ||
    selectedDepartment ||
    selectedRole;

  const handleClearAll = () => {
    setSearchInput("");
    setSearch("");
    setUserId("");
    setFilterStatus("");
    setOnlyCompletedFilter(false);
    setCurrentPage(1);
    setDateFilter({ fromDate: "", toDate: "" });
    setShowDropdown(false);
    setDepartmentSearchInp("");
    setDepartmentSearch("");
    setSelectedDepartment("");
    setDepartmentDropdown(false);
    setRoleSearchInp("");
    setSelectedRole("");
    setRoleDropdown(false);
  };

  return (
    <div className="">
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] w-full mb-10">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-5 mb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-200/70 dark:border-cyan-800/60 flex items-center justify-center text-[#01728e] dark:text-cyan-400 shrink-0">
              <FileBarChart size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
                {t("task_reports")}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {t("daily_task_reports_morning_agendas_evening_progress")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchReports}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200 text-xs font-semibold transition shadow-2xs cursor-pointer"
            >
              <RefreshCw
                size={13}
                className={isLoading ? "animate-spin text-[#01728e] dark:text-cyan-400" : "text-slate-400"}
              />
              <span>{t("refresh")}</span>
            </button>
          </div>
        </div>

        {/* Top 4 KPI Summary Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* 1. Total Reports */}
          <button
            type="button"
            onClick={() => {
              setFilterStatus("");
              setOnlyCompletedFilter(false);
              setCurrentPage(1);
            }}
            className={`text-left cursor-pointer rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-between gap-3 ${
              !filterStatus && !onlyCompletedFilter
                ? "border-[#01728e]/60 ring-2 ring-[#01728e]/20 dark:border-[#01728e]/70"
                : "border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/60 dark:border-blue-800/60 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                <FileText size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  Total Reports
                </div>
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {totalReports}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium">
                  {totalTrend.direction === "up" ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      ↑ {totalTrend.pct}% vs prior
                    </span>
                  ) : totalTrend.direction === "down" ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      ↓ {totalTrend.pct}% vs prior
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">
                      {totalSpark.length} {totalSpark.length === 1 ? "day" : "days"} in view
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline values={totalSpark} color="#3b82f6" id="total" />
          </button>

          {/* 2. Evening Submitted */}
          <button
            type="button"
            onClick={() => {
              setOnlyCompletedFilter(false);
              setFilterStatus((prev) =>
                prev === TASK_REPORT_STATUS.SUBMITTED
                  ? ""
                  : TASK_REPORT_STATUS.SUBMITTED
              );
              setCurrentPage(1);
            }}
            className={`text-left cursor-pointer rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-between gap-3 ${
              filterStatus === TASK_REPORT_STATUS.SUBMITTED
                ? "border-[#01728e]/60 ring-2 ring-[#01728e]/20 dark:border-[#01728e]/70"
                : "border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/60 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                <CheckCircle2 size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {t("evening_submitted")}
                </div>
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {eveningDone}
                </div>
                <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium">
                  {eveningTrend.direction === "up" ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      ↑ {eveningTrend.pct}% vs prior
                    </span>
                  ) : eveningTrend.direction === "down" ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      ↓ {eveningTrend.pct}% vs prior
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {eveningRate}% submission rate
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline values={eveningSpark} color="#10b981" id="evening" />
          </button>

          {/* 3. Reviewed */}
          <button
            type="button"
            onClick={() => {
              setOnlyCompletedFilter(false);
              setFilterStatus((prev) =>
                prev === TASK_REPORT_STATUS.REVIEWED
                  ? ""
                  : TASK_REPORT_STATUS.REVIEWED
              );
              setCurrentPage(1);
            }}
            className={`text-left cursor-pointer rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-between gap-3 ${
              filterStatus === TASK_REPORT_STATUS.REVIEWED
                ? "border-[#01728e]/60 ring-2 ring-[#01728e]/20 dark:border-[#01728e]/70"
                : "border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200/60 dark:border-purple-800/60 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0 mt-0.5">
                <CheckSquare size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {t("reviewed")}
                </div>
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {reviewed}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium">
                  {reviewedTrend.direction === "up" ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      ↑ {reviewedTrend.pct}% vs prior
                    </span>
                  ) : reviewedTrend.direction === "down" ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      ↓ {reviewedTrend.pct}% vs prior
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {reviewedRate}% reviewed
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline values={reviewedSpark} color="#8b5cf6" id="reviewed" />
          </button>

          {/* 4. Avg Completion */}
          <button
            type="button"
            onClick={() => {
              setFilterStatus("");
              setOnlyCompletedFilter((prev) => !prev);
              setCurrentPage(1);
            }}
            className={`text-left cursor-pointer rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-between gap-3 ${
              onlyCompletedFilter
                ? "border-[#01728e]/60 ring-2 ring-[#01728e]/20 dark:border-[#01728e]/70"
                : "border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/60 dark:border-amber-800/60 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                <TrendingUp size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span className="truncate">{t("avg_completion")}</span>
                  <span
                    onClick={(e) => e.stopPropagation()}
                    title={`Formula: Average of completed task % across all ${totalReports} reports on this page (reports with 0 completed tasks count as 0%). Click card to filter reports with completed tasks.`}
                    className="inline-flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-help shrink-0"
                  >
                    <Info size={12} />
                  </span>
                </div>
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {avgCompletion}%
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium">
                  {completionTrend.direction === "up" ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      ↑ {completionTrend.pct}% vs prior
                    </span>
                  ) : completionTrend.direction === "down" ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      ↓ {completionTrend.pct}% vs prior
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500">
                      {onlyCompletedFilter ? "Completed only" : "Click to filter"}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline values={completionSpark} color="#f59e0b" id="completion" />
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3 mb-5 justify-between rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2.5">
           <div className="flex flex-wrap items-center gap-2.5">
          {/* Employee Search */}
          <div ref={searchRef} className="relative min-w-[240px]">
            <div
              className={`flex items-center gap-2 px-3 h-10 rounded-xl border bg-white dark:bg-slate-900 transition-all
              ${
                showDropdown || userId
                  ? "border-cyan-400 ring-2 ring-cyan-500/20"
                  : "border-slate-200/90 dark:border-slate-700"
              }`}
            >
              <Search className="text-slate-400 w-4 h-4 flex-shrink-0 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => handleSearch(e.target.value)}
                onFocus={() =>
                  searchInput.length > 0 && setShowDropdown(true)
                }
                placeholder={t("search_by_employee_name")}
                className="flex-1 text-sm bg-transparent outline-none text-gray-900 dark:text-white placeholder-gray-400"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setShowDropdown(false);
                    setUserId("");
                    setSearch("");
                    setCurrentPage(1);
                  }}
                  className="text-gray-400 hover:text-red-500 transition-colors"
                >
                  <MdClose className="text-sm" />
                </button>
              )}
            </div>

            {showDropdown && usersData.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl shadow-xl z-50 overflow-hidden">
                <div className="max-h-48 overflow-y-auto">
                  {loading ? (
                    <div className="p-2.5 space-y-2">
                      {Array.from({ length: 3 }).map((_, idx) => (
                        <div key={idx} className="flex items-center gap-3 px-2 py-1.5 animate-pulse">
                          <div className="w-8 h-8 rounded-xl bg-slate-200/80 dark:bg-slate-700 shrink-0" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3 w-28 rounded bg-slate-200/80 dark:bg-slate-700" />
                            <div className="h-2.5 w-20 rounded bg-slate-100 dark:bg-slate-700/60" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    usersData.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => handleUserId(user)}
                        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors text-left group"
                      >
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                          {(user.firstName?.[0] ?? "").toUpperCase()}
                          {(user.lastName?.[0] ?? "").toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                            {user.firstName} {user.lastName}
                          </p>
                          {(user as any).company && (
                            <p className="text-xs text-gray-400 truncate">
                              {(user as any).company}
                            </p>
                          )}
                        </div>
                        {userId === user.id && (
                          <span className="text-cyan-500 flex-shrink-0 text-xs font-bold">
                            {t("selected_3")}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
                {usersData.length > 0 && (
                  <div className="px-4 py-2 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
                    <p className="text-[10px] text-gray-400 dark:text-gray-500">
                      {usersData.length} {t("user_2")}
                      {usersData.length !== 1 ? "s" : ""} {t("found")}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

        <div 
        ref={statusRef}
         className="relative min-w-[230px]">
  {/* Trigger */}
  <button
    type="button"
    onClick={() => setStatusDropdown(!statusDropdown)}
    className={`w-full h-10 flex items-center justify-between gap-2 px-3.5 rounded-xl border bg-white dark:bg-slate-900 transition-all duration-150 cursor-pointer
      ${
        statusDropdown
          ? "border-cyan-400 ring-2 ring-cyan-500/20"
          : "border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
      }`}
  >
    <span className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-100 truncate">
      <span
        className={`w-2 h-2 rounded-full shrink-0 ${
          STATUS_OPTIONS.find((s) => s.value === filterStatus)?.dot ?? "bg-slate-400"
        }`}
      />
      <span className="truncate">
        {STATUS_OPTIONS.find((s) => s.value === filterStatus)?.label ??
          stripLeadingEmoji(t("all_statuses"))}
      </span>
    </span>

  <IoChevronDown
  className={`text-slate-400 shrink-0 transition-transform duration-200 ${
    statusDropdown ? "rotate-180" : ""
  }`}
/>
  </button>

  {statusDropdown && (
    <div className="absolute max-h-64 overflow-y-auto top-full left-0 right-0 mt-1.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 rounded-xl shadow-lg z-50">
      {STATUS_OPTIONS.map((item) => (
        <button
          key={item.value}
          type="button"
          onClick={() => {
            setFilterStatus(item.value);
            setCurrentPage(1);
            setStatusDropdown(false);
          }}
          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer ${
            filterStatus === item.value
              ? "bg-cyan-50/70 dark:bg-cyan-950/30"
              : ""
          }`}
        >
          <span className="flex items-center gap-2.5 text-[13px] text-slate-700 dark:text-slate-200">
            <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
            <span>{item.label}</span>
          </span>

          {filterStatus === item.value && (
            <Check size={14} className="text-[#01728e] dark:text-cyan-400 shrink-0" />
          )}
        </button>
      ))}
    </div>
  )}
</div>

         


          {/* <CustomDropdownFilter
            placeholder={t("search_department")}
            value={selectedDepartment}
            inputValue={departmentSearchInp}
            onInputChange={handleDepartment}
            onSelect={(item) => {
              setSelectedDepartment(item.name);
              setDepartmentSearchInp(item.name);
              setCurrentPage(1);
            }}
            onClear={() => {
              setDepartmentSearchInp("");
              setDepartmentSearch("");
              setSelectedDepartment("");
              setDepartmentDropdown(false);
              setCurrentPage(1);
            }}
            items={departmentsData}
            loading={departmentLoading}
            showDropdown={departmentDropdown}
            setShowDropdown={setDepartmentDropdown}
            dropdownRef={departmentRef}
            emptyText="No departments found"
            renderItem={(item) => (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                  {item.name?.[0]?.toUpperCase() ?? "D"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white truncate group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                    {item.name}
                  </p>
                </div>
                {selectedDepartment === item.name && (
                  <span className="text-cyan-500 text-xs font-bold flex-shrink-0">
                    ✓
                  </span>
                )}
              </div>
            )}
          /> */}

        
<div ref={roleRef} className="relative min-w-[200px]">
  <button
    type="button"
    onClick={() => {
      setRoleDropdown(!roleDropdown);
      setRoleSearchInp(""); 
    }}
    className={`w-full h-10 flex items-center justify-between gap-2 px-3.5 outline-none rounded-xl border bg-white dark:bg-slate-900 transition-all cursor-pointer
      ${
        roleDropdown || selectedRole
          ? "border-cyan-400 ring-2 ring-cyan-500/20"
          : "border-slate-200/90 dark:border-slate-700"
      }`}
  >
    <div className="flex items-center gap-2 flex-1 min-w-0">
      {selectedRole ? (
        <>
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0">
            {roleData
              .find((r) => r.id === selectedRole)
              ?.name?.[0]?.toUpperCase() ?? "R"}
          </div>
          <span className="text-sm font-medium text-gray-900 dark:text-white truncate capitalize">
            {roleData.find((r) => r.id === selectedRole)?.name}
          </span>
        </>
      ) : (
        <>
          <span className="text-sm text-gray-400 truncate">
            {t("search_role")}
          </span>
        </>
      )}
    </div>

    <div className="flex items-center gap-1 flex-shrink-0">
      {selectedRole && (
        <span
          role="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedRole("");
            setRoleSearchInp("");
            setRoleDropdown(false);
            setCurrentPage(1);
          }}
          className="text-gray-400 hover:text-red-500 dark:hover:text-red-400 transition-colors"
        >
          <MdClose className="text-sm" />
        </span>
      )}
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        className="text-gray-400"
        style={{
          transform: roleDropdown ? "rotate(180deg)" : "",
          transition: "transform 0.2s",
        }}
      >
        <path
          d="M2 4l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  </button>

  {/* ✅ Dropdown with search inside */}
  {roleDropdown && (
    <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl z-50 overflow-hidden">
      
      <div className="p-2 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50">
        <div className="relative">
          <IoIosSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-base pointer-events-none" />
          <input
            type="text"
            value={roleSearchInp}
            onChange={(e) => setRoleSearchInp(e.target.value)}
            placeholder={t("search_role")}
            autoFocus
            className="w-full pl-8 pr-8 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/30 focus:border-cyan-400 transition"
          />
          {roleSearchInp && (
            <button
              type="button"
              onClick={() => setRoleSearchInp("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 transition-colors"
            >
              <MdClose className="text-sm" />
            </button>
          )}
        </div>
      </div>

      <div className="max-h-52 overflow-y-auto">
        {roleData.filter((role) =>
          role.name.toLowerCase().includes(roleSearchInp.toLowerCase())
        ).length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-slate-400 gap-1.5">
            <Search size={18} className="text-slate-300 dark:text-slate-600" />
            <p className="text-xs">No roles found</p>
          </div>
        ) : (
          roleData
            .filter((role) =>
              role.name.toLowerCase().includes(roleSearchInp.toLowerCase())
            )
            .map((role) => {
              const isSelected = selectedRole === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => {
                    setSelectedRole(role.id);
                    setRoleSearchInp(""); 
                    setRoleDropdown(false);
                    setCurrentPage(1);
                  }}
                  className={`w-full text-left px-3 py-2.5 transition-colors group
                    ${
                      isSelected
                        ? "bg-cyan-50 dark:bg-cyan-900/20"
                        : "hover:bg-cyan-50 dark:hover:bg-cyan-900/20"
                    }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold flex-shrink-0
                      ${
                        isSelected
                          ? "bg-gradient-to-br from-cyan-500 to-cyan-600"
                          : "bg-gradient-to-br from-gray-400 to-gray-500 group-hover:from-cyan-500 group-hover:to-cyan-600"
                      }`}
                    >
                      {role.name?.[0]?.toUpperCase() ?? "R"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-sm font-semibold truncate capitalize transition-colors
                          ${
                            isSelected
                              ? "text-cyan-600 dark:text-cyan-400"
                              : "text-gray-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-400"
                          }`}
                      >
                        {role.name}
                      </p>
                    </div>

                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-cyan-500 flex items-center justify-center flex-shrink-0">
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 10 10"
                          fill="none"
                        >
                          <path
                            d="M2 5l2 2 4-4"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    )}
                  </div>
                </button>
              );
            })
        )}
      </div>

    </div>
  )}
</div>

 <DateFilterButton dateFilter={dateFilter} onChange={setDateFilter} />

</div>
<div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleClearAll}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 transition flex items-center gap-1.5"
            >
              <MdClose className="text-sm" /> {t("clear")}
            </button>
          )}
          </div>
        </div>


        {/* Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800">
                  {[
                    "employee",
                    "date",
                    "status",
                    "tasks",
                    "hours",
                    "mood",
                    "reviewed",
                    "",
                    "action",
                  ].map((col) => (
                    <th
                      key={col}
                      className="px-5 py-3 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider text-left"
                    >
                      {col ? t(col) : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <SkeletonRow key={i} />
                  ))
                ) : filteredReports.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-center py-16 px-4">
                      <div className="mx-auto max-w-sm flex flex-col items-center">
                        <div className="w-14 h-14 rounded-2xl bg-cyan-50/80 dark:bg-cyan-950/40 border border-cyan-200/70 dark:border-cyan-800/50 flex items-center justify-center text-[#01728e] dark:text-cyan-400 mb-3.5">
                          <FileBarChart size={26} strokeWidth={1.6} />
                        </div>
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                          {hasActiveFilter
                            ? "No reports for this range"
                            : t("no_task_reports_found")}
                        </p>
                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 leading-relaxed">
                          {hasActiveFilter
                            ? "Try adjusting your date range, status, or employee filter to see matching task reports."
                            : "Daily morning agendas and evening progress reports submitted by your team will appear here."}
                        </p>
                        <div className="mt-4 flex items-center gap-2">
                          {hasActiveFilter ? (
                            <button
                              type="button"
                              onClick={handleClearAll}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#01728e] hover:bg-[#015f77] text-white text-xs font-medium transition-colors cursor-pointer"
                            >
                              <MdClose className="text-sm" />
                              Clear Filters
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={fetchReports}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              <RefreshCw size={13} />
                              {t("refresh")}
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredReports.map((r) => (
                    <ExpandableRow
                      key={r.id}
                      report={r}
                      canDelete={canDelete}
                      handleDelete={handleDelete}
                      onReviewed={(id, comment) =>
                        setReports((prev) =>
                          prev.map((item) =>
                            item.id === id
                              ? { ...item, isReviewed: true, managerComment: comment }
                              : item
                          )
                        )
                      }
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {t("page")}{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {currentPage}
              </span>{" "}
              {t("of")}{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {totalPages}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1 || isLoading}
                onClick={() => setCurrentPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs cursor-pointer"
              >
                {t("prev")}
              </button>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 px-1 tabular-nums">
                {currentPage}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages || isLoading}
                onClick={() => setCurrentPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs cursor-pointer"
              >
                {t("next")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaskReportListPage;