"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, CalendarDays,
  ChevronDown, ChevronLeft, ChevronRight, Filter, Layers3, LoaderCircle,
  Megaphone, RefreshCw, Search, UsersRound, X,
} from "lucide-react";
import { Area, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { FEATURES, PERMISSIONS } from "@/src/constants/enum";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useFeatures } from "@/src/hooks/useFeatures";
import CampaignActivity, { type ReportAgent } from "./CampaignActivity";
import ReportDatePicker from "./ReportDatePicker";
import {
  dateLabel, dateRangeLabel, formatMoney, labels, metricValue, moneyMetrics, type Metric, type Metrics,
  type Report, type ReportDetail, type ReportFilters, type ReportScope,
} from "./report-types";

type View = "overview" | "team" | "pipeline" | "campaign";
type DrillDown = { metric: Metric; member?: string; name?: string };

const views = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "team", label: "Team Performance", icon: UsersRound },
  { id: "pipeline", label: "Pipeline & Losses", icon: Layers3 },
  { id: "campaign", label: "Campaign Activity", icon: Megaphone },
] as const;

const groups: { title: string; subtitle: string; metrics: Metric[] }[] = [
  { title: "Outreach", subtitle: "Calls recorded and leads created during the period.", metrics: ["calls", "connectedCalls", "newLeads", "importedLeads"] },
  { title: "Follow-ups & demos", subtitle: "Completions by outcome date and open work by due date.", metrics: ["followUpsCompleted", "followUpsPending", "overdueFollowUps", "demosScheduled", "demosConducted"] },
  { title: "Commercial outcomes", subtitle: "Tracked shares, first-time customers and closed deals.", metrics: ["proposalsShared", "quotationsShared", "newCustomers", "wonDeals", "bookedRevenue", "legacyWonValue"] },
  { title: "Pipeline & losses", subtitle: "Current open pipeline and outcomes recorded during the period.", metrics: ["expectedClosures", "openDeals", "challenges", "lostLeads", "lostDeals"] },
];

const tableColumns: Metric[] = [
  "calls", "connectedCalls", "newLeads", "importedLeads", "followUpsCompleted", "followUpsPending",
  "demosScheduled", "demosConducted", "proposalsShared", "quotationsShared", "newCustomers",
  "wonDeals", "bookedRevenue", "legacyWonValue", "expectedClosures", "openDeals", "challenges", "lostLeads", "lostDeals",
];
const topMetrics: Metric[] = ["calls", "newLeads", "followUpsCompleted", "demosConducted", "newCustomers", "bookedRevenue"];

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const inputClass = "min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800";

const statusLabels: Record<string, string> = {
  self_created: "Self-created", admin_created: "Admin-created", manager_created: "Manager-created", bulk_imported: "Imported",
  no_show: "No-show", in_person: "In person", whatsapp: "WhatsApp", linkedin: "LinkedIn",
};

function errorMessage(error: unknown) {
  const response = error as { response?: { data?: { message?: unknown; detail?: unknown } } };
  const message = response.response?.data?.message ?? response.response?.data?.detail;
  return typeof message === "string" ? message : "Reports could not be loaded. Try refreshing.";
}

function MetricButton({ metric, totals, currency, onClick, featured = false, caption }: {
  metric: Metric; totals: Metrics; currency: string; onClick: (metric: Metric) => void; featured?: boolean; caption?: string;
}) {
  return (
    <button type="button" onClick={() => onClick(metric)} className={`group flex min-w-0 flex-col items-start text-left outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${featured
      ? `${panel} gap-3 p-4 transition-colors hover:border-teal-500/60`
      : "gap-1.5 rounded-lg border border-transparent px-3 py-2 hover:border-teal-500/25 hover:bg-teal-50 dark:hover:bg-teal-950/30"}`}>
      <span className="flex w-full items-start justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {labels[metric]}<ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-teal-600" />
      </span>
      <span className={`break-words font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white ${featured ? "text-2xl lg:text-3xl" : "text-lg"}`}>
        {metricValue(totals[metric], metric, currency)}
      </span>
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

function Overview({ report, open }: { report: Report; open: (metric: Metric) => void }) {
  const { totals, currency } = report;
  const attempts = Number(totals.calls || 0);
  const connected = Number(totals.connectedCalls || 0);
  const featured = topMetrics.filter((metric) => totals[metric] !== undefined);
  const captions: Partial<Record<Metric, string>> = {
    calls: attempts ? `${Math.round(connected / attempts * 100)}% connection rate across logged calls` : "Logged call attempts",
    newLeads: "New CRM leads created by the team",
    followUpsCompleted: "Completion recorded in the period",
    demosConducted: "Demo marked conducted",
    newCustomers: "First recorded win by customer",
    bookedRevenue: "Deal value captured at close",
  };
  return <>
    {featured.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {featured.map((metric) =>
        <MetricButton key={metric} metric={metric} totals={totals} currency={currency} caption={captions[metric]} onClick={open} featured />)}
    </div>}
    <Trend report={report} />
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map(({ title, subtitle, metrics }) => {
        const available = metrics.filter((metric) => totals[metric] !== undefined && !featured.includes(metric));
        return available.length ? <section key={title} className={`${panel} p-4 sm:p-5`}>
          <h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2>
          <p className={`${muted} mt-0.5`}>{subtitle}</p>
          <div className="mt-4 grid grid-cols-2 gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
            {available.map((metric) => <MetricButton key={metric} metric={metric} totals={totals} currency={currency} onClick={open} />)}
          </div>
        </section> : null;
      })}
    </div>
  </>;
}

function TeamPerformance({ report, onDetail }: { report: Report; onDetail: (detail: DrillDown) => void }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ metric: Metric | "name"; ascending: boolean }>({ metric: "name", ascending: true });
  const [page, setPage] = useState(1);
  const columns = tableColumns.filter((metric) => report.totals[metric] !== undefined);
  const matching = report.members.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
  const totalPages = Math.max(1, Math.ceil(matching.length / 15));
  const currentPage = Math.min(page, totalPages);
  function numericMetric(metrics: Metrics, metric: Metric) {
    const value = metrics[metric];
    return typeof value === "number" ? value : value?.[report.currency] ?? 0;
  }
  const members = matching.sort((first, second) => {
    const direction = sort.ascending ? 1 : -1;
    const metric = sort.metric;
    if (metric === "name") return first.name.localeCompare(second.name) * direction;
    return (numericMetric(first.metrics, metric) - numericMetric(second.metrics, metric)) * direction || first.name.localeCompare(second.name);
  }).slice((currentPage - 1) * 15, currentPage * 15);

  function sortBy(metric: Metric | "name") {
    setSort((previous) => ({ metric, ascending: previous.metric === metric ? !previous.ascending : metric === "name" }));
    setPage(1);
  }

  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-5">
      <div><h2 className="font-semibold">Team performance</h2><p className={muted}>Select a metric to see a member’s underlying CRM records.</p></div>
      <label className="relative w-full sm:w-64">
        <span className="sr-only">Search team members</span>
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <input className={`${inputClass} pl-9`} value={search} placeholder="Search team members" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </label>
    </div>
    {members.length ? <div className="overflow-x-auto border-y border-slate-200 dark:border-slate-800" tabIndex={0} aria-label="Scrollable team performance table">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300">
          <tr>
            <th scope="col" aria-sort={sort.metric === "name" ? sort.ascending ? "ascending" : "descending" : undefined} className="sticky left-0 z-[1] min-w-36 bg-slate-50 px-4 py-3 dark:bg-slate-950">
              <button type="button" onClick={() => sortBy("name")} className="inline-flex items-center gap-1">Team member <ChevronDown size={13} /></button>
            </th>
            {columns.map((metric) => <th key={metric} scope="col" aria-sort={sort.metric === metric ? sort.ascending ? "ascending" : "descending" : undefined} className="min-w-29 px-3 py-3 align-bottom">
              <button type="button" onClick={() => sortBy(metric)} title={moneyMetrics.has(metric) ? `Sort by ${report.currency}` : undefined} className="inline-flex items-end gap-1 text-left hover:text-teal-600">{labels[metric]}{sort.metric === metric && <ChevronDown size={13} className={`shrink-0 ${sort.ascending ? "rotate-180" : ""}`} />}</button>
            </th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((member) => <tr key={member.id}>
            <th scope="row" className="sticky left-0 z-[1] bg-white px-4 py-3 font-semibold dark:bg-slate-900">{member.name}</th>
            {columns.map((metric) => <td key={metric} className="px-3 py-2 tabular-nums">
              <button type="button" onClick={() => onDetail({ metric, member: member.id, name: member.name })} className="whitespace-nowrap rounded-md px-2 py-1 hover:bg-teal-50 hover:text-teal-700 dark:hover:bg-teal-950 dark:hover:text-teal-300" aria-label={`${member.name}, ${labels[metric]}, ${metricValue(member.metrics[metric], metric, report.currency)}`}>
                {metricValue(member.metrics[metric], metric, report.currency)}
              </button>
            </td>)}
          </tr>)}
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
  if (!available.length && !shownReasons.length) return <p className={muted}>Pipeline and loss metrics are unavailable with your CRM permissions.</p>;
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
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-teal-500" style={{ width: `${reason.count / Number(totals[metric]) * 100}%` }} /></div>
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

const recordPaths = { lead: "/leads/view", deal: "/deals/view", quotation: "/quotations/view", invoice: "/invoice/view", enquiry: "/enquiry/view" };

function RecordDetail({ request, filters, close }: { request: DrillDown; filters: ReportFilters; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState(1);
  const [response, setResponse] = useState<{ key: string; result?: ReportDetail | null; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const requestKey = JSON.stringify([filters, request, page, retry]);
  const result = response?.key === requestKey ? response.result : null;
  const error = response?.key === requestKey ? response.error : null;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const params = { ...filters, member: request.member === "unassigned" ? undefined : request.member || filters.member,
      detail: request.metric, page };
    api.get<{ data: Report }>("/crm-reports", { params: { ...params, unassignedOwner: request.member === "unassigned" || undefined }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResponse({ key: requestKey, result: data.data.detail }); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setResponse({ key: requestKey, error: errorMessage(reason) }); });
    return () => controller.abort();
  }, [filters, request, page, requestKey]);
  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); close(); }} className="fixed inset-0 m-auto max-h-[85vh] w-[min(94vw,760px)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-800 dark:bg-slate-900 dark:text-white" aria-labelledby="report-detail-title">
    <header className="sticky top-0 z-10 flex justify-between gap-4 border-b border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div><h2 className="text-lg font-semibold" id="report-detail-title">{labels[request.metric]}</h2>{request.name && <p className={muted}>{request.name}</p>}</div>
      <button type="button" onClick={close} className={buttonClass} aria-label="Close records" autoFocus><X size={17} /></button>
    </header>
    {error ? <div className="p-5"><p role="alert" className="mb-3 text-sm text-rose-600 dark:text-rose-300">{error}</p><button className={buttonClass} onClick={() => setRetry((value) => value + 1)}>Retry</button></div>
      : !result ? <div className={`${muted} flex items-center gap-2 p-5`} role="status"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading records</div>
      : result.rows.length ? <>
        <ul className="divide-y divide-slate-100 px-5 dark:divide-slate-800">
          {result.rows.map((row, index) => <li key={`${row.kind}:${row.id}:${index}`} className="py-3">
            <Link href={`${recordPaths[row.kind]}/${row.id}`} className="inline-flex items-center gap-1 break-words font-semibold text-teal-700 hover:underline dark:text-teal-300">{row.title}<ArrowUpRight size={14} className="shrink-0" /></Link>
            <p className={muted}>{row.member}{row.at && ` · ${dateLabel(row.at.slice(0, 10))}`}{row.amount !== null && row.currency && ` · ${formatMoney(row.amount, row.currency)}`}</p>
            {(row.label || row.reason || row.status) && <p className="mt-1 break-words text-sm text-slate-700 dark:text-slate-300">
              {[row.label, row.reason, row.status && (statusLabels[row.status] ?? row.status.replaceAll("_", " "))].filter(Boolean).join(" · ")}
            </p>}
          </li>)}
        </ul>
        <Pagination total={result.total} page={result.page} pages={Math.ceil(result.total / 25)} onPage={setPage} unit="records" />
      </> : <p className={`${muted} p-5`}>No CRM records match this selection.</p>}
  </dialog>;
}

function Filters({ scope, filters, setFilters, campaign, pending }: {
  scope: ReportScope; filters: ReportFilters; setFilters: (filters: ReportFilters) => void; campaign: boolean; pending: boolean;
}) {
  return <div className={`${panel} relative z-10 grid gap-3 border-t-teal-500 p-4 sm:sticky sm:top-0 lg:grid-cols-3`}>
    <label className="block min-w-0 text-xs font-semibold text-slate-600 dark:text-slate-300">
      <span className="mb-1.5 flex items-center gap-1.5"><Filter size={13} /> Department</span>
      <select className={inputClass} value={filters.department || ""} onChange={(event) => setFilters({ ...filters, department: event.target.value || undefined, member: undefined })}>
        <option value="">All departments</option>{scope.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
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
  </div>;
}

export default function CrmReports({ initialView }: { initialView: View }) {
  const { hasPermission } = usePermissions();
  const { hasFeature } = useFeatures();
  const campaignAllowed = hasPermission(PERMISSIONS.readLead) && hasPermission(PERMISSIONS.readUser);
  const allowed = hasFeature(FEATURES.CRM) && [PERMISSIONS.readLead, PERMISSIONS.readDeal, PERMISSIONS.readQuote].some(hasPermission);
  const [tab, setTab] = useState<View>(initialView);
  const [filters, setFilters] = useState<ReportFilters>({});
  const [report, setReport] = useState<Report | null>(null);
  const [scope, setScope] = useState<ReportScope | null>(null);
  const [agents, setAgents] = useState<ReportAgent[]>([]);
  const [load, setLoad] = useState<{ key: string; error?: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [detail, setDetail] = useState<DrillDown | null>(null);
  const view = tab === "campaign" && !campaignAllowed ? "overview" : tab;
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
    setFilters(next);
  }

  function showMetric(metric: Metric) {
    setDetail({ metric });
  }

  if (!allowed) return <p className="p-6 text-sm text-slate-500">CRM Reports requires permission to read leads, deals or quotations.</p>;

  return <main className="mx-auto max-w-[1600px] space-y-5 text-slate-900 dark:text-slate-100">
    <PageHeader title="Reports" description="Track sales activity, team performance and pipeline health across departments." icon={<BarChart3 size={22} />}
      actions={<button type="button" onClick={() => setRefresh((value) => value + 1)} className={buttonClass} disabled={pending}><RefreshCw size={15} className={pending ? "animate-spin" : ""} /> Refresh</button>} />
    {scope && <Filters scope={scope} filters={filters} setFilters={changeFilters} campaign={campaign} pending={pending} />}
    <nav aria-label="Report views" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
      {views.filter(({ id }) => id !== "campaign" || campaignAllowed).map(({ id, label, icon: Icon }) =>
        <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => setTab(id)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-teal-500 ${view === id
          ? "bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-200"
          : "text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800/60"}`}><Icon size={15} />{label}</button>)}
    </nav>
    {!campaign && scope && !pending && !error && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
      <CalendarDays size={14} /> {dateRangeLabel(scope.start, scope.end)} <span>·</span> {scope.timezone}
    </p>}
    {error ? <div role="alert" className={`${panel} p-5 text-sm text-rose-600 dark:text-rose-300`}>{error} <button className="ml-2 underline" onClick={() => setRefresh((value) => value + 1)}>Try again</button>{Object.keys(filters).length > 0 && <button className="ml-3 underline" onClick={() => changeFilters({})}>Reset filters</button>}</div>
      : pending ? <div role="status" className="space-y-4"><span className="sr-only">Loading report data</span>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <div key={index} className={`${panel} h-28 animate-pulse bg-slate-50`} />)}</div>
        <div className={`${panel} h-64 animate-pulse bg-slate-50`} />
      </div>
      : campaign ? <CampaignActivity agents={agents} />
      : report && <>
        {view === "overview" && <Overview report={report} open={showMetric} />}
        {view === "team" && <TeamPerformance report={report} onDetail={setDetail} />}
        {view === "pipeline" && <Pipeline report={report} open={showMetric} />}
        <section className={`${panel} p-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400`}>
          <h2 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200"><ArrowDownRight size={15} /> Data coverage</h2>
          <p>Departments use current team membership. Pending follow-ups and open deals reflect the current state. Demo outcomes, standalone proposal shares, and challenges appear when recorded in the CRM. Earlier quotations count when a send is recorded. Historical won deal value uses the current stored amount for older deals that lack a closing snapshot.</p>
          {(Number(report.totals.unvaluedWins) > 0 || Number(report.totals.unlinkedWins) > 0) && <div className="mt-2 flex flex-wrap gap-3">
            {(["unvaluedWins", "unlinkedWins"] as const).filter((metric) => Number(report.totals[metric]) > 0).map((metric) =>
              <button key={metric} type="button" onClick={() => showMetric(metric)} className="font-semibold text-teal-700 hover:underline dark:text-teal-300">{report.totals[metric]?.toString()} {labels[metric].toLowerCase()}</button>)}
          </div>}
        </section>
      </>}
    {detail && <RecordDetail request={detail} filters={filters} close={() => setDetail(null)} />}
  </main>;
}
