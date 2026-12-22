"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarDays,
  ChevronDown, ChevronLeft, ChevronRight, Clock, Download, Filter, Layers3, LoaderCircle,
  Megaphone, PhoneCall, PhoneMissed, PhoneOutgoing, RefreshCw, Search, Target, UserCheck, UsersRound, X,
} from "lucide-react";
import { Area, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { FEATURES, PERMISSIONS } from "@/src/constants/enum";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useFeatures } from "@/src/hooks/useFeatures";
import CampaignActivity, { type ReportAgent } from "./CampaignActivity";
import SalesKpa from "./SalesKpa";
import {
  DepartmentComparison, DepartmentPulseStrip, SalesConversionFunnel, UnassignedMembersModal,
} from "./DepartmentComparison";
import EmployeeScorecard, { HrDepartmentWorkspace, LeadEngagementPanels } from "./EmployeeScorecard";
import ReportDatePicker, { getQuickDatePresets } from "./ReportDatePicker";
import {
  archetypeLabels, dateLabel, dateRangeLabel, formatDuration, formatMoney, labels, metricValue, moneyMetrics, numericMetricValue,
  type DrillDown, type Metric, type MetricDelta, type Metrics, type Report, type ReportDetail, type ReportFilters, type ReportScope,
} from "./report-types";

export type View = "overview" | "kpa" | "departments" | "team" | "employee" | "pipeline" | "campaign";

const views = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "kpa", label: "Sales KRA", icon: Target },
  { id: "departments", label: "Departments", icon: Building2 },
  { id: "team", label: "Team Performance", icon: UsersRound },
  { id: "employee", label: "Employee Performance", icon: UserCheck },
  { id: "pipeline", label: "Pipeline & Losses", icon: Layers3 },
  { id: "campaign", label: "Campaign Activity", icon: Megaphone },
] as const;

const groups: { title: string; subtitle: string; metrics: Metric[] }[] = [
  {
    title: "Outreach & lead generation",
    subtitle: "Assigned leads, calls recorded, talk time and leads created during the period.",
    metrics: ["leadsAssigned", "calls", "connectedCalls", "talkTimeSeconds", "newLeads", "importedLeads"],
  },
  {
    title: "Meetings, follow-ups & demos",
    subtitle: "Scheduled meetings, follow-up completions, open reminders and HRJEE/product demos.",
    metrics: ["meetingsScheduled", "followUpsCompleted", "followUpsPending", "overdueFollowUps", "demosScheduled", "demosConducted"],
  },
  {
    title: "Proposals, quotations & closures",
    subtitle: "Tracked shares, first-time customers, closed deals and booked revenue.",
    metrics: ["proposalsShared", "quotationsShared", "newCustomers", "wonDeals", "bookedRevenue", "legacyWonValue"],
  },
  {
    title: "Expected closures, pipeline & losses",
    subtitle: "Current open pipeline, expected deals and recorded loss reasons.",
    metrics: ["expectedClosures", "openDeals", "openValue", "weightedValue", "challenges", "lostLeads", "lostDeals"],
  },
];

const tableColumns: Metric[] = [
  "leadsAssigned", "calls", "connectedCalls", "talkTimeSeconds", "newLeads", "importedLeads", "meetingsScheduled",
  "followUpsCompleted", "followUpsPending", "overdueFollowUps", "demosScheduled", "demosConducted",
  "proposalsShared", "quotationsShared", "newCustomers", "wonDeals", "bookedRevenue",
  "legacyWonValue", "expectedClosures", "openDeals", "challenges", "lostLeads", "lostDeals",
];

type ColumnPreset = "key" | "outreach" | "meetings" | "pipeline" | "all";
const columnPresets: Record<ColumnPreset, { label: string; cols: Metric[] }> = {
  key: {
    label: "Key KPIs",
    cols: ["leadsAssigned", "calls", "connectedCalls", "talkTimeSeconds", "followUpsCompleted", "overdueFollowUps", "demosConducted", "wonDeals", "bookedRevenue"],
  },
  outreach: {
    label: "Outreach",
    cols: ["leadsAssigned", "calls", "connectedCalls", "talkTimeSeconds", "newLeads", "importedLeads", "lostLeads"],
  },
  meetings: {
    label: "Follow-ups & Demos",
    cols: ["meetingsScheduled", "followUpsCompleted", "followUpsPending", "overdueFollowUps", "demosScheduled", "demosConducted", "challenges"],
  },
  pipeline: {
    label: "Pipeline & Revenue",
    cols: ["proposalsShared", "quotationsShared", "newCustomers", "wonDeals", "bookedRevenue", "openDeals", "expectedClosures", "lostDeals"],
  },
  all: {
    label: "All Columns",
    cols: tableColumns,
  },
};

const featuredPriority: Metric[] = [
  "calls", "talkTimeSeconds", "leadsAssigned", "followUpsCompleted", "demosConducted",
  "bookedRevenue", "newCustomers", "newLeads", "meetingsScheduled", "connectedCalls", "quotationsShared",
];

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const inputClass = "min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800";

const statusLabels: Record<string, string> = {
  self_created: "Self-created", admin_created: "Admin-created", manager_created: "Manager-created", bulk_imported: "Imported",
  no_show: "No-show", in_person: "In person", whatsapp: "WhatsApp", linkedin: "LinkedIn",
  not_reached: "Not reached", not_connected: "Not connected", connected: "Connected", interested: "Interested",
  not_interested: "Not interested", call_back: "Call back", follow_up: "Follow-up",
  meeting_scheduled: "Meeting scheduled", meeting_completed: "Meeting completed", wrong_number: "Wrong number",
};

function errorMessage(error: unknown) {
  const response = error as { response?: { data?: { message?: unknown; detail?: unknown } } };
  const message = response.response?.data?.message ?? response.response?.data?.detail;
  return typeof message === "string" ? message : "Reports could not be loaded. Try refreshing.";
}

const negativeMetrics = new Set<Metric>(["lostLeads", "lostDeals", "challenges", "overdueFollowUps", "pastCloseDate"]);

function DeltaBadge({ metric, delta }: { metric: Metric; delta?: MetricDelta }) {
  if (!delta || (delta.current === 0 && delta.previous === 0)) return null;
  const isNegativeMetric = negativeMetrics.has(metric);
  const isGood = delta.direction === "flat" ? null : isNegativeMetric ? delta.direction === "down" : delta.direction === "up";
  const color =
    isGood === null
      ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
      : isGood
        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
        : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300";
  const arrow = delta.direction === "up" ? "↑" : delta.direction === "down" ? "↓" : "→";
  const text = delta.direction === "flat" ? "0%" : `${delta.pct > 0 ? "+" : ""}${delta.pct}%`;
  return (
    <span
      title={`Previous period: ${delta.previous.toLocaleString()}`}
      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${color}`}
    >
      {arrow} {text}
    </span>
  );
}

function MetricButton({ metric, totals, currency, onClick, featured = false, caption, delta }: {
  metric: Metric; totals: Metrics; currency: string; onClick: (metric: Metric) => void; featured?: boolean; caption?: string; delta?: MetricDelta;
}) {
  return (
    <button type="button" onClick={() => onClick(metric)} className={`group flex min-w-0 flex-col items-start text-left outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${featured
      ? `${panel} gap-3 p-4 transition-colors hover:border-teal-500/60`
      : "gap-1.5 rounded-lg border border-transparent px-3 py-2 hover:border-teal-500/25 hover:bg-teal-50 dark:hover:bg-teal-950/30"}`}>
      <span className="flex w-full items-start justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {labels[metric]}<ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-teal-600" />
      </span>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className={`break-words font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white ${featured ? "text-2xl lg:text-3xl" : "text-lg"}`}>
          {metricValue(totals[metric], metric, currency)}
        </span>
        <DeltaBadge metric={metric} delta={delta} />
      </div>
      {caption && <span className="text-xs leading-4 text-slate-500 dark:text-slate-400">{caption}</span>}
    </button>
  );
}

function Trend({ report }: { report: Report }) {
  const series = [
    { key: "calls", label: "Calls", color: "#0d9488" },
    { key: "newLeads", label: "New leads", color: "#2563eb" },
    { key: "wonDeals", label: "Won deals", color: "#7c3aed" },
  ] as const;
  const available = series.filter(({ key }) => report.totals[key] !== undefined);
  if (!available.length) return null;
  const tickLabel = report.trendInterval === "month"
    ? (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "numeric", timeZone: "UTC" })
    : dateLabel;
  const hasActivity = report.trend.some((row) => available.some(({ key }) => (row[key] || 0) > 0));
  return (
    <section className={`${panel} p-5 sm:p-6`}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-slate-900 dark:text-white">Activity over time</h2><p className={muted}>Logged calls, new leads and deal wins</p></div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          {available.map(({ key, label, color }) => <span key={key} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />{label}</span>)}
        </div>
      </div>
      {hasActivity ? <div className="h-56 min-w-0" aria-label="Activity trend chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 420, height: 224 }}>
          <ComposedChart data={report.trend} margin={{ left: 0, right: 12, top: 5, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="currentColor" className="text-slate-200 dark:text-slate-800" />
            <XAxis dataKey="date" tickFormatter={tickLabel} minTickGap={24} tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
            <YAxis width={35} allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
            <Tooltip labelFormatter={(value) => tickLabel(String(value))} contentStyle={{ color: "#0f172a", borderRadius: 10 }} />
            {available.map(({ key, label, color }) => <Area key={key} name={label} dataKey={key} type="monotone" strokeWidth={2} stroke={color} fill={color} fillOpacity={0.08} isAnimationActive={false} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div> : <p className={`${muted} grid min-h-32 place-items-center rounded-xl bg-slate-50 text-center dark:bg-slate-950`}>No activity recorded for this selection.</p>}
    </section>
  );
}

function Overview({ report, open, onDrillDown, onSelectEmployee, onSelectDepartment, showDeptStrip }: {
  report: Report;
  open: (metric: Metric) => void;
  onDrillDown: (detail: DrillDown) => void;
  onSelectEmployee: (memberId: string) => void;
  onSelectDepartment: (departmentId: string) => void;
  showDeptStrip: boolean;
}) {
  if (report.activeArchetype === "hr") {
    return <HrDepartmentWorkspace report={report} onOpenMetric={open} onSelectEmployee={onSelectEmployee} />;
  }

  const { totals, currency } = report;
  const attempts = Number(totals.calls || 0);
  const connected = Number(totals.connectedCalls || 0);
  const talkSec = Number(totals.talkTimeSeconds || 0);
  const demosSched = Number(totals.demosScheduled || 0);
  const followPending = Number(totals.followUpsPending || 0);
  const featured = featuredPriority.filter((metric) => totals[metric] !== undefined).slice(0, 6);
  const captions: Partial<Record<Metric, string>> = {
    calls: attempts
      ? `${Math.round(connected / attempts * 100)}% connected${talkSec > 0 ? ` · ${formatDuration(talkSec)} talk` : ""}`
      : "Logged call attempts",
    leadsAssigned: `${Number(totals.newLeads || 0).toLocaleString()} new leads created`,
    newLeads: "New CRM leads created by the team",
    followUpsCompleted: followPending ? `${followPending.toLocaleString()} follow-ups currently pending` : "Completion recorded in the period",
    demosConducted: demosSched ? `Out of ${demosSched.toLocaleString()} scheduled demos` : "Product demo marked conducted",
    meetingsScheduled: "Client & lead meetings scheduled",
    connectedCalls: talkSec > 0 ? `${formatDuration(talkSec)} verified talk time` : "Calls with verified talk time or connection",
    talkTimeSeconds: attempts
      ? `Avg ${formatDuration(Math.round(talkSec / attempts))}/call${connected > 0 ? ` · ${formatDuration(Math.round(talkSec / connected))}/conn` : ""}`
      : "Total verified call duration",
    newCustomers: "First recorded win by customer",
    bookedRevenue: "Deal value captured at close",
    quotationsShared: "Sent or resent quotations in period",
  };
  return <>
    {featured.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {featured.map((metric) =>
        <MetricButton key={metric} metric={metric} totals={totals} currency={currency} caption={captions[metric]} delta={report.deltas?.[metric]} onClick={open} featured />)}
    </div>}
    {showDeptStrip && report.departmentSummary && report.departmentSummary.length > 1 && (
      <DepartmentPulseStrip
        departments={report.departmentSummary}
        currency={currency}
        onSelectDepartment={onSelectDepartment}
      />
    )}
    <SalesConversionFunnel report={report} onOpenMetric={open} />
    <Trend report={report} />
    {totals.leadsAssigned !== undefined && (
      <LeadEngagementPanels
        engagement={report.engagement}
        stages={report.stages}
        totalAssigned={Number(totals.leadsAssigned || 0)}
        onDrillDown={onDrillDown}
      />
    )}
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map(({ title, subtitle, metrics }) => {
        const available = metrics.filter((metric) => totals[metric] !== undefined && !featured.includes(metric));
        return available.length ? <section key={title} className={`${panel} p-4 sm:p-5`}>
          <h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2>
          <p className={`${muted} mt-0.5`}>{subtitle}</p>
          <div className="mt-4 grid grid-cols-2 gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
            {available.map((metric) => <MetricButton key={metric} metric={metric} totals={totals} currency={currency} delta={report.deltas?.[metric]} onClick={open} />)}
          </div>
        </section> : null;
      })}
    </div>
  </>;
}

function TeamPerformance({ report, onDetail, onOpenScorecard }: {
  report: Report;
  onDetail: (detail: DrillDown) => void;
  onOpenScorecard: (memberId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [preset, setPreset] = useState<ColumnPreset>("key");
  const [sort, setSort] = useState<{ metric: Metric | "name"; ascending: boolean }>({
    metric: report.totals.calls !== undefined ? "calls" : "name",
    ascending: report.totals.calls === undefined,
  });
  const [page, setPage] = useState(1);
  const columns = columnPresets[preset].cols.filter((metric) => report.totals[metric] !== undefined);
  const matching = report.members.filter(({ name, departments }) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      name.toLowerCase().includes(q) ||
      (departments ?? []).some((d) => d.name.toLowerCase().includes(q))
    );
  });
  const totalPages = Math.max(1, Math.ceil(matching.length / 15));
  const currentPage = Math.min(page, totalPages);
  function numericMetric(metrics: Metrics, metric: Metric) {
    return numericMetricValue(metrics, metric, report.currency);
  }
  const sorted = [...matching].sort((first, second) => {
    const direction = sort.ascending ? 1 : -1;
    const metric = sort.metric;
    if (metric === "name") return first.name.localeCompare(second.name) * direction;
    return (numericMetric(first.metrics, metric) - numericMetric(second.metrics, metric)) * direction || first.name.localeCompare(second.name);
  });
  const members = sorted.slice((currentPage - 1) * 15, currentPage * 15);

  function sortBy(metric: Metric | "name") {
    setSort((previous) => ({ metric, ascending: previous.metric === metric ? !previous.ascending : metric === "name" }));
    setPage(1);
  }

  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-5">
      <div>
        <h2 className="font-semibold text-slate-900 dark:text-white">Team performance leaderboard</h2>
        <p className={muted}>Click any member name for their 360° Scorecard, or click a metric cell to inspect records.</p>
      </div>
      <label className="relative w-full sm:w-64">
        <span className="sr-only">Search team members or departments</span>
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <input className={`${inputClass} pl-9`} value={search} placeholder="Search member or department" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </label>
    </div>
    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-5 py-2.5 dark:border-slate-800">
      {(Object.keys(columnPresets) as ColumnPreset[]).map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => setPreset(key)}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${preset === key
              ? "bg-teal-600 text-white shadow-xs"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300"
            }`}
        >
          {columnPresets[key].label}
        </button>
      ))}
    </div>
    {members.length ? <div className="overflow-x-auto border-y border-slate-200 dark:border-slate-800" tabIndex={0} aria-label="Scrollable team performance table">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300">
          <tr>
            <th scope="col" aria-sort={sort.metric === "name" ? sort.ascending ? "ascending" : "descending" : undefined} className="sticky left-0 z-[1] min-w-56 bg-slate-50 px-4 py-3 dark:bg-slate-950">
              <button type="button" onClick={() => sortBy("name")} className="inline-flex items-center gap-1">Team member <ChevronDown size={13} /></button>
            </th>
            {columns.map((metric) => <th key={metric} scope="col" aria-sort={sort.metric === metric ? sort.ascending ? "ascending" : "descending" : undefined} className="min-w-28 px-3 py-3 align-bottom">
              <button type="button" onClick={() => sortBy(metric)} title={moneyMetrics.has(metric) ? `Sort by ${report.currency}` : undefined} className="inline-flex items-end gap-1 text-left hover:text-teal-600">{labels[metric]}{sort.metric === metric && <ChevronDown size={13} className={`shrink-0 ${sort.ascending ? "rotate-180" : ""}`} />}</button>
            </th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((member, idx) => {
            const rank = (currentPage - 1) * 15 + idx + 1;
            const showRank = sort.metric !== "name" && !sort.ascending && member.id !== "unassigned" && rank <= 3;
            const calls = numericMetric(member.metrics, "calls");
            const connected = numericMetric(member.metrics, "connectedCalls");
            const memberTalkSec = numericMetric(member.metrics, "talkTimeSeconds");
            const connectPct = calls > 0 ? Math.round((connected / calls) * 100) : null;
            const isLowTalkAlert = calls >= 10 && (memberTalkSec < 1800 || memberTalkSec / calls < 20);
            return <tr key={member.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
              <th scope="row" className="sticky left-0 z-[1] bg-white px-4 py-3 font-semibold dark:bg-slate-900">
                <div className="flex items-start gap-2.5">
                  {showRank && (
                    <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${rank === 1 ? "bg-amber-100 text-amber-700" : rank === 2 ? "bg-slate-200 text-slate-700" : "bg-orange-100 text-orange-700"
                      }`}>
                      {rank}
                    </span>
                  )}
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenScorecard(member.id)}
                      className="group inline-flex items-center gap-1.5 text-left font-semibold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-300"
                    >
                      <span className="truncate">{member.name}</span>
                      <ArrowUpRight size={13} className="shrink-0 text-slate-400 opacity-70 group-hover:text-teal-600 group-hover:opacity-100" />
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {member.departments && member.departments.length > 0 ? (
                        member.departments.slice(0, 2).map((d) => (
                          <span key={d.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {d.name}
                          </span>
                        ))
                      ) : member.id !== "unassigned" ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                          Unassigned dept
                        </span>
                      ) : null}
                      {connectPct !== null && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
                          {connectPct}% conn
                        </span>
                      )}
                      {isLowTalkAlert && (
                        <span
                          title="High call count with very low verified talk time"
                          className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                        >
                          Low talk
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </th>
              {columns.map((metric) => {
                const rawVal = numericMetric(member.metrics, metric);
                const isOverdueAlert = metric === "overdueFollowUps" && rawVal > 0;
                return <td key={metric} className="px-3 py-2 tabular-nums">
                  <button
                    type="button"
                    onClick={() => onDetail({ metric, member: member.id, name: member.name })}
                    className={`whitespace-nowrap rounded-md px-2 py-1 ${isOverdueAlert
                        ? "bg-rose-50 font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
                        : "hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950 dark:hover:text-teal-300"
                      }`}
                    aria-label={`${member.name}, ${labels[metric]}, ${metricValue(member.metrics[metric], metric, report.currency)}`}
                  >
                    {metricValue(member.metrics[metric], metric, report.currency)}
                  </button>
                </td>;
              })}
            </tr>;
          })}
        </tbody>
      </table>
    </div> : <p className={`${muted} px-5 pb-6`}>No team members match this selection.</p>}
    <Pagination total={matching.length} page={currentPage} pages={totalPages} onPage={setPage} unit="members" />
  </section>;
}

function Pipeline({ report, open }: { report: Report; open: (metric: Metric) => void }) {
  const { totals, currency } = report;
  const metrics: Metric[] = ["expectedClosures", "openDeals", "openValue", "weightedValue", "pastCloseDate", "undatedDeals", "unweightedDeals", "overdueFollowUps"];
  const available = metrics.filter((metric) => totals[metric] !== undefined);
  const shownReasons = (["lostLeads", "lostDeals", "challenges"] as const).filter((metric) => report.reasons[metric] !== undefined);
  if (!available.length && !shownReasons.length) return <p className={muted}>Pipeline and loss metrics are unavailable for this department or permission level.</p>;
  return <>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {available.map((metric) => <MetricButton key={metric} metric={metric} totals={totals} currency={currency} onClick={open} featured />)}
    </div>
    {totals.expectedClosures !== undefined && <section className={`${panel} p-5`}>
      <h2 className="font-semibold">Expected close by month</h2>
      <p className={`${muted} mt-0.5`}>Open deals with close dates in the selected period. Weighted values use the recorded deal or stage probability.</p>
      {report.forecast.length ? <table className="mt-4 w-full text-left text-sm">
        <thead className="text-xs text-slate-500"><tr><th className="py-2" scope="col">Month</th><th className="py-2" scope="col">Deals</th><th className="py-2 text-right" scope="col">Weighted value</th></tr></thead>
        <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
          {report.forecast.map((row) => <tr key={row.month}>
            <td className="py-3 font-medium">{new Date(`${row.month}-01T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "long", year: "numeric" })}</td>
            <td>{row.expectedClosures.toLocaleString()}</td>
            <td className="text-right">{row.weightedValue === undefined ? "—" : formatMoney(row.weightedValue, currency)}</td>
          </tr>)}
        </tbody>
      </table> : <p className={`${muted} mt-4`}>No open deals are expected to close in this period.</p>}
    </section>}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {shownReasons.map((metric) => {
        const reasons = report.reasons[metric] ?? [];
        return <section key={metric} className={`${panel} p-5`}>
          <h2 className="flex items-center justify-between gap-2 font-semibold">{labels[metric]}
            <button type="button" onClick={() => open(metric)} className="inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-300">Records <ArrowRight size={13} /></button>
          </h2>
          {reasons.length ? <ul className="mt-4 space-y-3">
            {reasons.slice(0, 6).map((reason) => <li key={reason.name}>
              <div className="mb-1 flex justify-between gap-3 text-sm"><span className="break-words [overflow-wrap:anywhere]">{reason.name}</span><span className="font-semibold tabular-nums">{reason.count}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-teal-500" style={{ width: `${reason.count / Math.max(1, Number(totals[metric])) * 100}%` }} /></div>
            </li>)}
          </ul> : <p className={`${muted} mt-4`}>No records in this period.</p>}
        </section>;
      })}
    </div>
  </>;
}

function Pagination({ total, page, pages, onPage, unit }: { total: number; page: number; pages: number; onPage: (page: number) => void; unit: string }) {
  return <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm text-slate-500 dark:text-slate-400">
    <span>{total.toLocaleString()} {unit} · Page {page} of {pages}</span>
    {pages > 1 && <div className="flex gap-2">
      <button type="button" className={buttonClass} disabled={page <= 1} aria-label="Previous page" onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
      <button type="button" className={buttonClass} disabled={page >= pages} aria-label="Next page" onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
    </div>}
  </div>;
}

const recordPaths = { lead: "/leads/view", deal: "/deals/view", quotation: "/quotations/view", invoice: "/invoice/view", enquiry: "/enquiry/view", calendar: "/calender" };

const entityMeta: Record<keyof typeof recordPaths, { label: string; cls: string }> = {
  lead: { label: "Lead", cls: "bg-blue-50 text-blue-700 ring-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/60" },
  deal: { label: "Deal", cls: "bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800/60" },
  quotation: { label: "Quote", cls: "bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60" },
  invoice: { label: "Invoice", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60" },
  enquiry: { label: "Enquiry", cls: "bg-slate-100 text-slate-700 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700" },
  calendar: { label: "Event", cls: "bg-cyan-50 text-cyan-700 ring-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60" },
};

function statusTone(raw?: string | null): { pill: string; dot: string } {
  const s = (raw || "").toLowerCase();
  if (["interested", "connected", "conducted", "completed", "closed won", "meeting_completed"].includes(s)) {
    return { pill: "bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800/50", dot: "bg-emerald-500" };
  }
  if (["meeting_scheduled", "scheduled", "follow_up", "call_back", "initial send", "recorded send", "resent"].includes(s)) {
    return { pill: "bg-violet-50 text-violet-700 ring-violet-200/70 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-800/50", dot: "bg-violet-500" };
  }
  if (["overdue", "not_interested", "disqualified", "lost", "closed lost", "no_show", "wrong_number"].includes(s)) {
    return { pill: "bg-rose-50 text-rose-700 ring-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800/50", dot: "bg-rose-500" };
  }
  if (["pending", "legacy close date"].includes(s)) {
    return { pill: "bg-amber-50 text-amber-700 ring-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800/50", dot: "bg-amber-500" };
  }
  return { pill: "bg-slate-100 text-slate-600 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700", dot: "bg-slate-400" };
}

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

function formatCompactTimestamp(isoStr: string): { day: string; time: string | null } {
  const day = dateLabel(isoStr.slice(0, 10));
  if (isoStr.length <= 10) return { day, time: null };
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return { day, time: null };
  const time = parsed.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return { day, time };
}

function formatCallDuration(seconds?: number | null): string {
  if (seconds === null || seconds === undefined || seconds <= 0) return "0s";
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

function RecordDetail({ request, filters, close }: { request: DrillDown; filters: ReportFilters; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<{ key: string; result?: ReportDetail | null; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const requestKey = JSON.stringify([filters, request, page, retry]);
  const result = response?.key === requestKey ? response.result : null;
  const error = response?.key === requestKey ? response.error : null;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const html = document.documentElement;
    const body = document.body;
    const main = document.querySelector<HTMLElement>(".crm-dashboard-main");
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    const prevMain = main?.style.overflow ?? "";
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (main) main.style.overflow = "hidden";
    return () => {
      element?.close();
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
      if (main) main.style.overflow = prevMain;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = {
      ...filters,
      member: request.member === "unassigned" ? undefined : request.member || filters.member,
      detail: request.metric,
      engagementStatus: request.engagementStatus,
      leadStage: request.leadStage,
      page,
    };
    api.get<{ data: Report }>("/crm-reports", { params: { ...params, unassignedOwner: request.member === "unassigned" || undefined }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResponse({ key: requestKey, result: data.data.detail }); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setResponse({ key: requestKey, error: errorMessage(reason) }); });
    return () => controller.abort();
  }, [filters, request, page, requestKey]);

  const rows = result?.rows ?? [];
  const filteredRows = query.trim()
    ? rows.filter((row) => {
        const q = query.trim().toLowerCase();
        return (
          row.title.toLowerCase().includes(q) ||
          row.member.toLowerCase().includes(q) ||
          (row.status || "").toLowerCase().includes(q) ||
          (row.label || "").toLowerCase().includes(q) ||
          (row.reason || "").toLowerCase().includes(q)
        );
      })
    : rows;

  const isCallLog =
    request.metric === "calls" ||
    request.metric === "connectedCalls" ||
    request.metric === "talkTimeSeconds";
  const hasAmountCol = !isCallLog && filteredRows.some((row) => row.amount !== null && row.currency);
  const pageConnectedCount = isCallLog
    ? filteredRows.filter((row) => row.connected || (row.durationSec ?? 0) > 0).length
    : 0;
  const pageTalkSec = isCallLog
    ? filteredRows.reduce((sum, row) => sum + Math.max(0, row.durationSec ?? 0), 0)
    : 0;
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / 25));
  const rangeStart = result && result.total > 0 ? (result.page - 1) * 25 + 1 : 0;
  const rangeEnd = result ? Math.min(result.page * 25, result.total) : 0;

  function exportModalCsv() {
    if (!filteredRows.length) return;
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = isCallLog
      ? ["Contact", "Agent", "Outcome", "Connected", "Duration", "Follow-up", "Notes", "Call Date & Time"]
      : ["Record", "Type", "Owner", "Status", "Label", "Reason", "Date", "Amount"];
    const body = filteredRows.map((r) =>
      isCallLog
        ? [
            r.title,
            r.member,
            r.status ? (statusLabels[r.status] ?? r.status.replaceAll("_", " ")) : "Attempted",
            r.connected ? "Yes" : "No",
            formatCallDuration(r.durationSec),
            r.followUpAt ? `${dateLabel(r.followUpAt.slice(0, 10))} ${formatCompactTimestamp(r.followUpAt).time ?? ""}`.trim() : "",
            r.label ?? "",
            r.at ?? "",
          ]
        : [
            r.title,
            entityMeta[r.kind]?.label ?? r.kind,
            r.member,
            r.status ? (statusLabels[r.status] ?? r.status.replaceAll("_", " ")) : "",
            r.label ?? "",
            r.reason ?? "",
            r.at ? r.at.slice(0, 10) : "",
            r.amount !== null && r.currency ? `${r.currency} ${r.amount}` : "",
          ],
    );
    const csv = [header, ...body].map((line) => line.map((c) => esc(String(c))).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${request.metric}-records-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="fixed inset-0 m-auto flex max-h-[84vh] w-[min(94vw,860px)] flex-col overflow-hidden overscroll-contain rounded-2xl border border-slate-200/90 bg-white p-0 text-slate-900 shadow-2xl ring-1 ring-slate-950/5 backdrop:bg-slate-950/55 backdrop:backdrop-blur-[2px] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
      aria-labelledby="report-detail-title"
    >
      {/* Compact Executive Header */}
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-start gap-3 min-w-0">
          {isCallLog && (
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-600 ring-1 ring-inset ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/60">
              <PhoneCall size={15} />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white" id="report-detail-title">
                {isCallLog && request.metric === "calls" ? "Call log" : labels[request.metric]}
              </h2>
              {result && (
                <span className="inline-flex items-center rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-teal-700 ring-1 ring-inset ring-teal-200/70 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-800/60">
                  {result.total.toLocaleString()} {isCallLog ? (result.total === 1 ? "call" : "calls") : (result.total === 1 ? "record" : "records")}
                </span>
              )}
              {isCallLog && filteredRows.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium tabular-nums text-emerald-700 ring-1 ring-inset ring-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800/50">
                  {pageConnectedCount}/{filteredRows.length} connected
                  {pageTalkSec > 0 && ` · ${formatCallDuration(pageTalkSec)}`}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              {request.name && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                  {request.name}
                </span>
              )}
              {request.subtitle && (
                <span className="inline-flex items-center rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                  {request.subtitle}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-slate-500 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700">
                <CalendarDays size={11} /> {dateRangeLabel(filters.start, filters.end)}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {filteredRows.length > 0 && (
            <button
              type="button"
              onClick={exportModalCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Download size={13} /> CSV
            </button>
          )}
          <button
            type="button"
            onClick={close}
            className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close records"
            autoFocus
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* Search & Quick Filter Toolbar */}
      {result && result.rows.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Filter records on this page</span>
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name, owner, stage or status..."
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear filter"
              >
                <X size={12} />
              </button>
            )}
          </label>
          {query && (
            <span className="text-[11px] text-slate-400">
              {filteredRows.length} of {rows.length} shown on this page
            </span>
          )}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {error ? (
          <div className="p-6 text-center">
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-300">{error}</p>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : !result ? (
          <div className="divide-y divide-slate-100 px-5 py-2 dark:divide-slate-800" role="status">
            <span className="sr-only">Loading records</span>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3 animate-pulse">
                <div className="flex items-center gap-2.5 flex-1">
                  <div className="h-5 w-11 rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3.5 w-44 rounded bg-slate-200/80 dark:bg-slate-800" />
                    <div className="h-2.5 w-28 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>
                <div className="h-5 w-20 rounded-full bg-slate-100 dark:bg-slate-800" />
                <div className="h-3.5 w-16 rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filteredRows.length ? (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50/90 text-[10px] font-semibold uppercase tracking-wider text-slate-400 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-950/90">
              <tr>
                <th scope="col" className="py-2 pl-5 pr-3">{isCallLog ? "Call / Contact" : "Record"}</th>
                <th scope="col" className="hidden py-2 px-3 sm:table-cell">{isCallLog ? "Agent" : "Owner"}</th>
                <th scope="col" className="py-2 px-3">{isCallLog ? "Outcome & Follow-up" : "Stage & Status"}</th>
                <th scope="col" className="py-2 pl-3 pr-5 text-right">
                  {isCallLog ? "Duration & Time" : hasAmountCol ? "Value / Date" : "Date"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/90 dark:divide-slate-800/80">
              {filteredRows.map((row, index) => {
                const href = row.kind === "calendar" ? recordPaths.calendar : `${recordPaths[row.kind]}/${row.id}`;
                const badge = entityMeta[row.kind] ?? entityMeta.lead;
                const rawLabel = (row.label || "").trim();
                const isStageLabel = rawLabel.toLowerCase().startsWith("stage:");
                const stageText = isStageLabel ? rawLabel.slice(6).trim() : null;
                const extraNote =
                  !isStageLabel && rawLabel && rawLabel.toLowerCase() !== row.title.trim().toLowerCase()
                    ? rawLabel
                    : null;
                const statusText = row.status
                  ? (statusLabels[row.status] ?? row.status.replaceAll("_", " "))
                  : isCallLog
                    ? (row.connected ? "Connected" : "Attempted")
                    : null;
                const tone = statusTone(row.status ?? (isCallLog && row.connected ? "connected" : null));
                const stamp = row.at ? formatCompactTimestamp(row.at) : null;
                const followUpStamp = row.followUpAt ? formatCompactTimestamp(row.followUpAt) : null;
                const callConnected = Boolean(row.connected || (row.durationSec ?? 0) > 0);
                const callMissed =
                  !callConnected &&
                  ["not_connected", "not_reached", "wrong_number"].includes((row.status || "").toLowerCase());

                return (
                  <tr
                    key={`${row.kind}:${row.id}:${index}`}
                    className="group transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                  >
                    <td className="py-2.5 pl-5 pr-3 align-middle">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {isCallLog ? (
                          <span
                            title={callConnected ? "Connected call" : "Unanswered / attempted call"}
                            className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ring-1 ring-inset ${
                              callConnected
                                ? "bg-emerald-50 text-emerald-600 ring-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60"
                                : callMissed
                                  ? "bg-rose-50 text-rose-500 ring-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800/50"
                                  : "bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"
                            }`}
                          >
                            {callConnected ? <PhoneOutgoing size={13} /> : <PhoneMissed size={13} />}
                          </span>
                        ) : (
                          <span className={`mt-0.5 inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${badge.cls}`}>
                            {badge.label}
                          </span>
                        )}
                        <div className="min-w-0">
                          <Link
                            href={href}
                            className="inline-flex items-center gap-1 text-[13px] font-medium text-slate-900 transition-colors hover:text-teal-700 group-hover:text-teal-700 dark:text-slate-100 dark:hover:text-teal-300 dark:group-hover:text-teal-300"
                          >
                            <span className="truncate max-w-[240px] sm:max-w-[280px]">{row.title}</span>
                            <ArrowUpRight size={12} className="shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-teal-600 dark:text-slate-600" />
                          </Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="sm:hidden">{row.member}</span>
                            {extraNote && <span className="truncate max-w-[260px]">{extraNote}</span>}
                            {row.reason && (
                              <span className="truncate max-w-[260px] text-rose-600/90 dark:text-rose-400">
                                Reason: {row.reason}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="hidden py-2.5 px-3 align-middle sm:table-cell">
                      <div className="inline-flex items-center gap-2 min-w-0">
                        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                          {initials(row.member)}
                        </span>
                        <span className="truncate max-w-[130px] text-xs text-slate-600 dark:text-slate-300">
                          {row.member}
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 align-middle">
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {stageText && (
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
                              {stageText}
                            </span>
                          )}
                          {statusText && (
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset ${tone.pill}`}>
                              <span className={`size-1.5 shrink-0 rounded-full ${tone.dot}`} />
                              {statusText}
                            </span>
                          )}
                          {!stageText && !statusText && (
                            <span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>
                          )}
                        </div>
                        {isCallLog && followUpStamp && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800/50">
                            <Clock size={10} className="shrink-0" />
                            Follow-up: {followUpStamp.day}{followUpStamp.time ? `, ${followUpStamp.time}` : ""}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 pl-3 pr-5 text-right align-middle whitespace-nowrap tabular-nums">
                      {isCallLog ? (
                        <div className="flex flex-col items-end gap-0.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                              (row.durationSec ?? 0) > 0
                                ? "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200/70 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-800/50"
                                : "text-slate-400 dark:text-slate-500"
                            }`}
                          >
                            <Clock size={10} className="shrink-0" />
                            {formatCallDuration(row.durationSec)}
                          </span>
                          {stamp && (
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              <span className="font-medium text-slate-600 dark:text-slate-300">{stamp.day}</span>
                              {stamp.time && <span className="ml-1">{stamp.time}</span>}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          {row.amount !== null && row.currency && (
                            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              {formatMoney(row.amount, row.currency)}
                            </div>
                          )}
                          {stamp ? (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-medium text-slate-600 dark:text-slate-300">{stamp.day}</span>
                              {stamp.time && <span className="ml-1 text-slate-400 dark:text-slate-500">{stamp.time}</span>}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {query ? `No records matching "${query}" on this page.` : "No CRM records match this selection."}
            </p>
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-2 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
              >
                Clear search
              </button>
            )}
          </div>
        )}
      </div>

      {/* Compact Sticky Footer */}
      {result && result.total > 0 && (
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span className="tabular-nums">
            Showing <strong className="font-semibold text-slate-700 dark:text-slate-200">{rangeStart}–{rangeEnd}</strong> of{" "}
            <strong className="font-semibold text-slate-700 dark:text-slate-200">{result.total.toLocaleString()}</strong>
          </span>
          {totalPages > 1 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                aria-label="Previous page"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <ChevronLeft size={13} /> Prev
              </button>
              <span className="px-1.5 text-[11px] font-medium tabular-nums text-slate-500">
                {result.page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                aria-label="Next page"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-slate-400">Esc to close</span>
          )}
        </footer>
      )}
    </dialog>
  );
}

function Filters({ scope, filters, setFilters, campaign, pending }: {
  scope: ReportScope; filters: ReportFilters; setFilters: (filters: ReportFilters) => void; campaign: boolean; pending: boolean;
}) {
  const deptTypes = scope.departmentTypes ?? {};
  const commercialDepts = scope.departments.filter((item) => deptTypes[item.id] !== "hr");
  const hrDepts = scope.departments.filter((item) => deptTypes[item.id] === "hr");

  const quickPresets = getQuickDatePresets(scope.today);

  return <div className={`${panel} relative z-10 space-y-3 border-t-teal-500 p-4 sm:sticky sm:top-0`}>
    <div className="grid gap-3 lg:grid-cols-3">
      <label className="block min-w-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <span className="mb-1.5 flex items-center gap-1.5"><Filter size={13} /> Department</span>
        <select className={inputClass} value={filters.department || ""} onChange={(event) => setFilters({ ...filters, department: event.target.value || undefined, member: undefined })}>
          <option value="">All commercial departments</option>
          {hrDepts.length > 0 ? (
            <>
              {commercialDepts.length > 0 && (
                <optgroup label="Commercial Departments">
                  {commercialDepts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              )}
              <optgroup label="HR & Recruitment">
                {hrDepts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </optgroup>
            </>
          ) : (
            commercialDepts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)
          )}
        </select>
      </label>
      <label className="block min-w-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <span className="mb-1.5 flex items-center gap-1.5"><UsersRound size={13} /> Team member</span>
        <select className={inputClass} disabled={pending} value={filters.member || ""} onChange={(event) => setFilters({ ...filters, member: event.target.value || undefined })}>
          <option value="">All team members</option>{scope.memberOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {!campaign && <ReportDatePicker value={filters} today={scope.today}
        onChange={({ start, end }) => setFilters({ ...filters, start, end })} />}
      {campaign && <p className={`${muted} flex items-center`}>Showing the current campaign snapshot</p>}
    </div>
    {!campaign && (
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800" aria-label="Quick date presets">
        <span className="mr-1 text-[11px] font-semibold text-slate-400">Quick range:</span>
        {quickPresets.map(({ label, shortLabel, range }) => {
          const active = filters.start === range.start && filters.end === range.end;
          return (
            <button
              key={label}
              type="button"
              disabled={pending}
              onClick={() => setFilters({ ...filters, start: range.start, end: range.end })}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-50 ${
                active
                  ? "bg-teal-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {shortLabel}
            </button>
          );
        })}
      </div>
    )}
  </div>;
}

export default function CrmReports({ initialView }: { initialView: View }) {
  const { hasPermission, canAccessReports } = usePermissions();
  const { hasFeature } = useFeatures();
  const campaignAllowed = hasPermission(PERMISSIONS.readLead) && hasPermission(PERMISSIONS.readUser);
  const allowed = canAccessReports && hasFeature(FEATURES.CRM) && [PERMISSIONS.readLead, PERMISSIONS.readDeal, PERMISSIONS.readQuote].some(hasPermission);
  const [tab, setTab] = useState<View>(initialView);
  const [filters, setFilters] = useState<ReportFilters>({});
  const [scorecardMemberId, setScorecardMemberId] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<Report | null>(null);
  const [scope, setScope] = useState<ReportScope | null>(null);
  const [agents, setAgents] = useState<ReportAgent[]>([]);
  const [load, setLoad] = useState<{ key: string; error?: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [detail, setDetail] = useState<DrillDown | null>(null);
  const [showAssignModal, setShowAssignModal] = useState(false);

  const isHr = scope?.activeArchetype === "hr";
  const kpaTabAvailable = !isHr && scope?.activeArchetype !== "support";
  const campaignTabAvailable = campaignAllowed && !isHr;
  const pipelineTabAvailable = !isHr;
  const departmentsTabAvailable = (report?.departmentSummary?.length ?? scope?.departments?.length ?? 0) > 0;
  const view: View =
    (tab === "campaign" && !campaignTabAvailable) ||
      (tab === "kpa" && !kpaTabAvailable) ||
      (tab === "pipeline" && !pipelineTabAvailable) ||
      (tab === "departments" && !departmentsTabAvailable)
      ? "overview"
      : tab;
  const campaign = view === "campaign";
  const requestKey = JSON.stringify([filters, campaign, refresh]);
  const pending = load?.key !== requestKey;
  const error = pending ? null : load.error;

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const params = { ...filters, campaign };
    api.get<{ data: Report & { agents?: ReportAgent[] } }>("/crm-reports", { params, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setScope(data.data);
        if (campaign) setAgents(data.data.agents ?? []);
        else setReport(data.data);
        setLoad({ key: requestKey });
      })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setLoad({ key: requestKey, error: errorMessage(reason) }); });
    return () => controller.abort();
  }, [allowed, campaign, filters, requestKey]);

  function changeFilters(next: ReportFilters) {
    setDetail(null);
    if (next.member !== filters.member) {
      setScorecardMemberId(next.member);
    }
    setFilters(next);
  }

  function showMetric(metric: Metric) {
    setDetail({ metric });
  }

  function openEmployeeScorecard(memberId: string) {
    setScorecardMemberId(memberId);
    setTab("employee");
  }

  function selectDepartmentFromView(departmentId: string) {
    changeFilters({ ...filters, department: departmentId, member: undefined });
    setTab("overview");
  }

  function exportCsv() {
    if (!report) return;
    const cols = tableColumns.filter((m) => report.totals[m] !== undefined);
    const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const isDeptExport = view === "departments" && (report.departmentSummary?.length ?? 0) > 0;
    const header = [
      isDeptExport ? "Department" : "Member",
      isDeptExport ? "Type" : "Departments",
      ...cols.map((c) => labels[c]),
    ];
    const rows = isDeptExport
      ? (report.departmentSummary ?? []).map((d) => [
        d.name,
        d.departmentType,
        ...cols.map((c) => metricValue(d.metrics[c], c, report.currency)),
      ])
      : report.members.map((m) => [
        m.name,
        (m.departments ?? []).map((d) => d.name).join(" / ") || "Unassigned",
        ...cols.map((c) => metricValue(m.metrics[c], c, report.currency)),
      ]);
    const csv = [header, ...rows].map((row) => row.map((cell) => escape(String(cell))).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `crm-report-${view}-${report.start || "all-time"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!canAccessReports) {
    return (
      <main className="mx-auto max-w-xl py-16 text-center">
        <section className={`${panel} p-8`}>
          <h1 className="text-base font-semibold text-slate-900 dark:text-white">Restricted access</h1>
          <p className={`${muted} mt-1.5 text-xs`}>
            Reports are available only to Admins, Managers, and higher-authority roles.
          </p>
        </section>
      </main>
    );
  }
  if (!allowed) return <p className="p-6 text-sm text-slate-500">CRM Reports requires permission to read leads, deals or quotations.</p>;

  const activeLens = archetypeLabels[scope?.activeArchetype ?? "all_commercial"] ?? archetypeLabels.all_commercial;
  const unassignedMembers = scope?.unassignedMembers ?? [];

  return <main className="mx-auto max-w-[1600px] space-y-5 text-slate-900 dark:text-slate-100">
    <PageHeader title="Reports" description="Track department activity, lead engagement, employee performance and pipeline health without cross-team clashes." icon={<BarChart3 size={22} />}
      actions={<div className="flex flex-wrap items-center gap-2">
        {!campaign && report && (
          <button type="button" onClick={exportCsv} className={buttonClass} disabled={pending}>
            <Download size={15} /> Export CSV
          </button>
        )}
        <button type="button" onClick={() => setRefresh((value) => value + 1)} className={buttonClass} disabled={pending}><RefreshCw size={15} className={pending ? "animate-spin" : ""} /> Refresh</button>
      </div>} />
    {unassignedMembers.length > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
        <span className="inline-flex items-center gap-2 font-medium">
          <AlertTriangle size={15} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <strong>{unassignedMembers.length} active {unassignedMembers.length === 1 ? "member is" : "members are"}</strong> not linked to any department yet. Assign them so department reports stay 100% accurate.
          </span>
        </span>
        <button
          type="button"
          onClick={() => setShowAssignModal(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
        >
          Assign now <ArrowRight size={13} />
        </button>
      </div>
    )}
    {scope && <Filters scope={scope} filters={filters} setFilters={changeFilters} campaign={campaign} pending={pending} />}
    <nav aria-label="Report views" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
      {views
        .filter(({ id }) => (id !== "campaign" || campaignTabAvailable) && (id !== "kpa" || kpaTabAvailable) && (id !== "pipeline" || pipelineTabAvailable) && (id !== "departments" || departmentsTabAvailable))
        .map(({ id, label, icon: Icon }) =>
          <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => setTab(id)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-teal-500 ${view === id
            ? "bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-200"
            : "text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800/60"}`}><Icon size={15} />{label}</button>)}
    </nav>
    {!campaign && scope && !pending && !error && (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <CalendarDays size={14} /> {dateRangeLabel(scope.start, scope.end)}
          {report?.previousPeriod && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              vs prev {report.previousPeriod.days}d ({dateRangeLabel(report.previousPeriod.start, report.previousPeriod.end)})
            </span>
          )}
          <span>·</span> {scope.timezone}
          <span>·</span>
          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${activeLens.badge}`} title={activeLens.description}>
            {activeLens.title}
          </span>
          {!filters.department && (scope.excludedNonCommercialCount ?? 0) > 0 && (
            <span className="text-[11px] text-slate-400">
              · {scope.excludedNonCommercialCount} Dev/HR member{scope.excludedNonCommercialCount === 1 ? "" : "s"} isolated
            </span>
          )}
        </p>
        {filters.member && view !== "employee" && (
          <button
            type="button"
            onClick={() => openEmployeeScorecard(filters.member!)}
            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-teal-300"
          >
            Open Employee Scorecard <ArrowRight size={13} />
          </button>
        )}
      </div>
    )}
    {error ? <div role="alert" className={`${panel} p-5 text-sm text-rose-600 dark:text-rose-300`}>{error} <button className="ml-2 underline" onClick={() => setRefresh((value) => value + 1)}>Try again</button>{Object.keys(filters).length > 0 && <button className="ml-3 underline" onClick={() => changeFilters({})}>Reset filters</button>}</div>
      : pending ? <div role="status" className="space-y-4"><span className="sr-only">Loading report data</span>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <div key={index} className={`${panel} h-28 animate-pulse bg-slate-50`} />)}</div>
        <div className={`${panel} h-64 animate-pulse bg-slate-50`} />
      </div>
        : campaign ? <CampaignActivity agents={agents} />
          : report && <>
            {view === "overview" && (
              <Overview
                report={report}
                open={showMetric}
                onDrillDown={setDetail}
                onSelectEmployee={openEmployeeScorecard}
                onSelectDepartment={selectDepartmentFromView}
                showDeptStrip={!filters.department}
              />
            )}
            {view === "kpa" && (
              <SalesKpa
                report={report}
                departmentFilter={filters.department}
                onDetail={setDetail}
                onOpenScorecard={openEmployeeScorecard}
              />
            )}
            {view === "departments" && (
              <DepartmentComparison
                report={report}
                onSelectDepartment={selectDepartmentFromView}
              />
            )}
            {view === "team" && <TeamPerformance report={report} onDetail={setDetail} onOpenScorecard={openEmployeeScorecard} />}
            {view === "employee" && (
              <EmployeeScorecard
                report={report}
                selectedMemberId={filters.member || scorecardMemberId}
                onSelectMember={(memberId) => {
                  setScorecardMemberId(memberId);
                  if (filters.member) changeFilters({ ...filters, member: memberId });
                }}
                onDetail={setDetail}
              />
            )}
            {view === "pipeline" && <Pipeline report={report} open={showMetric} />}
            <section className={`${panel} p-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400`}>
              <h2 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200"><ArrowDownRight size={15} /> Department scope & data coverage</h2>
              <p>
                Departments adapt metrics to their configured Department Function (Sales, Marketing, Support, or HR). Click-to-call sessions and logged call activities are unified automatically. Development & delivery teams are excluded here and tracked via Task & EOD Reports.
              </p>
              {(Number(report.totals.unvaluedWins) > 0 || Number(report.totals.unlinkedWins) > 0) && <div className="mt-2 flex flex-wrap gap-3">
                {(["unvaluedWins", "unlinkedWins"] as const).filter((metric) => Number(report.totals[metric]) > 0).map((metric) =>
                  <button key={metric} type="button" onClick={() => showMetric(metric)} className="font-semibold text-teal-700 hover:underline dark:text-teal-300">{report.totals[metric]?.toString()} {labels[metric].toLowerCase()}</button>)}
              </div>}
            </section>
          </>}
    {detail && <RecordDetail request={detail} filters={filters} close={() => setDetail(null)} />}
    {showAssignModal && scope && (
      <UnassignedMembersModal
        members={unassignedMembers}
        departments={scope.departments}
        teams={scope.teamOptions ?? []}
        onClose={() => setShowAssignModal(false)}
        onSaved={() => setRefresh((value) => value + 1)}
      />
    )}
  </main>;
}
