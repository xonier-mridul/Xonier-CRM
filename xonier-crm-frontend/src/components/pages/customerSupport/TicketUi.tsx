"use client";

import { useEffect, useState } from "react";
import {
  SlaPhase,
  TicketPriority,
  TicketStatus,
} from "@/src/types/customerSupport/customerSupport.types";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  waiting: "Waiting",
  resolved: "Resolved",
  closed: "Closed",
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const STATUS_CLS: Record<TicketStatus, string> = {
  open: "bg-sky-50 text-sky-600 dark:bg-sky-900/20 dark:text-sky-400",
  in_progress: "bg-violet-50 text-violet-600 dark:bg-violet-900/20 dark:text-violet-400",
  waiting: "bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400",
  resolved: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400",
  closed: "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400",
};

const PRIORITY_CLS: Record<TicketPriority, string> = {
  low: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
  medium: "bg-sky-50 text-sky-600 dark:bg-sky-900/20 dark:text-sky-400",
  high: "bg-orange-50 text-orange-600 dark:bg-orange-900/20 dark:text-orange-400",
  urgent: "bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400",
};

const pill = "inline-flex items-center whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold";

export const TicketStatusBadge = ({ status }: { status: TicketStatus }) => (
  <span className={`${pill} ${STATUS_CLS[status] ?? STATUS_CLS.closed}`}>{STATUS_LABEL[status] ?? status}</span>
);

export const TicketPriorityBadge = ({ priority }: { priority: TicketPriority }) => (
  <span className={`${pill} ${PRIORITY_CLS[priority] ?? PRIORITY_CLS.medium}`}>
    {PRIORITY_LABEL[priority] ?? priority}
  </span>
);

/** Re-renders every `intervalMs` so countdowns stay live. */
export const useNow = (intervalMs = 30000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

export const formatDuration = (ms: number) => {
  const totalMin = Math.max(Math.floor(Math.abs(ms) / 60000), 0);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
};

type Visual = { label: string; cls: string };

const visual = (phase: SlaPhase, now: number): Visual => {
  if (phase.state === "met") return { label: "Met", cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400" };
  if (phase.state === "paused") return { label: "Paused", cls: "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300" };
  if (!phase.dueAt) return { label: "—", cls: "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300" };

  const remaining = new Date(phase.dueAt).getTime() - now;
  if (phase.state === "breached" || remaining <= 0) {
    const over = phase.state === "breached" && remaining <= 0 ? ` +${formatDuration(remaining)}` : "";
    return { label: `Breached${over}`, cls: "bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400" };
  }
  const soon = phase.state === "due_soon";
  return {
    label: `${formatDuration(remaining)} left`,
    cls: soon
      ? "bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400"
      : "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400",
  };
};

export const SlaBadge = ({ phase, caption, now }: { phase: SlaPhase; caption?: string; now: number }) => {
  const v = visual(phase, now);
  return (
    <span className="inline-flex items-center gap-1.5">
      {caption && <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{caption}</span>}
      <span className={`${pill} ${v.cls}`}>{v.label}</span>
    </span>
  );
};

export const parseServerDate = (value: string) =>
  new Date(value.endsWith("Z") || /[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);

export const formatDateTime = (value?: string | null) => {
  if (!value) return "—";
  const date = parseServerDate(value);
  return date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 dark:border-slate-600 dark:bg-slate-800 dark:text-white";

export const cardCls = "rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800";

export const primaryBtn =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-[#01728e] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#015d73] disabled:cursor-not-allowed disabled:opacity-50";

export const ghostBtn =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700";
