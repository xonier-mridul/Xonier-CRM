"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Building2, Check, CheckCircle2,
  Clock, LoaderCircle, PhoneCall, Trophy, UsersRound, X,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AuthService } from "@/src/services/auth.service";
import {
  archetypeLabels, formatDuration, metricValue, numericMetricValue,
  type DepartmentSummary, type Metric, type Option, type Report, type TeamOption,
} from "./report-types";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const selectClass = "min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

function pct(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0;
  return Math.min(100, Math.round((part / whole) * 100));
}

export function DepartmentPulseStrip({
  departments,
  currency,
  onSelectDepartment,
}: {
  departments: DepartmentSummary[];
  currency: string;
  onSelectDepartment: (departmentId: string) => void;
}) {
  const visible = departments.filter((d) => d.memberCount > 0 || d.activeMemberCount > 0);
  if (visible.length <= 1) return null;

  return (
    <section className={`${panel} p-4 sm:p-5`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-white">Department pulse</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select any department to drill into its tailored metrics and roster.
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((dept) => {
          const calls = numericMetricValue(dept.metrics, "calls", currency);
          const connected = numericMetricValue(dept.metrics, "connectedCalls", currency);
          const assigned = numericMetricValue(dept.metrics, "leadsAssigned", currency);
          const won = numericMetricValue(dept.metrics, "wonDeals", currency);
          const overdue = numericMetricValue(dept.metrics, "overdueFollowUps", currency);
          const lens = archetypeLabels[dept.departmentType] ?? archetypeLabels.other;
          return (
            <button
              key={dept.id}
              type="button"
              onClick={() => onSelectDepartment(dept.id)}
              className="group flex flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 text-left transition hover:border-teal-500/60 hover:bg-teal-50/30 focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-teal-600/50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900 group-hover:text-teal-700 dark:text-white dark:group-hover:text-teal-300">
                    {dept.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {dept.activeMemberCount}/{dept.memberCount} active members
                  </p>
                </div>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${lens.badge}`}>
                  {dept.id === "unassigned" ? "Unlinked" : dept.departmentType}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-2.5 text-xs dark:border-slate-800">
                <div>
                  <span className="block text-[10px] text-slate-400">Leads</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">{assigned.toLocaleString()}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Calls</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                    {calls.toLocaleString()}
                    {calls > 0 && <span className="ml-1 text-[10px] font-medium text-teal-600">({pct(connected, calls)}%)</span>}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Won</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">{won.toLocaleString()}</span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                {overdue > 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                    <AlertTriangle size={12} /> {overdue} overdue
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={12} /> Follow-ups on track
                  </span>
                )}
                <span className="inline-flex items-center gap-0.5 font-semibold text-teal-700 opacity-80 group-hover:opacity-100 dark:text-teal-300">
                  View <ArrowUpRight size={12} />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function SalesConversionFunnel({
  report,
  onOpenMetric,
}: {
  report: Report;
  onOpenMetric: (metric: Metric) => void;
}) {
  const { totals, currency } = report;
  const num = (key: Metric) => numericMetricValue(totals, key, currency);
  const has = (key: Metric) => totals[key] !== undefined;

  const steps = [
    has("leadsAssigned") ? { key: "leadsAssigned" as Metric, label: "Leads Assigned", value: num("leadsAssigned"), color: "bg-slate-600" } : null,
    has("connectedCalls") ? { key: "connectedCalls" as Metric, label: "Connected Calls", value: num("connectedCalls"), color: "bg-blue-600" } : null,
    has("meetingsScheduled") ? { key: "meetingsScheduled" as Metric, label: "Meetings Scheduled", value: num("meetingsScheduled"), color: "bg-indigo-600" } : null,
    has("demosConducted") ? { key: "demosConducted" as Metric, label: "Demos Conducted", value: num("demosConducted"), color: "bg-cyan-600" } : null,
    has("quotationsShared") || has("proposalsShared")
      ? {
          key: (has("quotationsShared") ? "quotationsShared" : "proposalsShared") as Metric,
          label: "Proposals & Quotes",
          value: num("quotationsShared") + num("proposalsShared"),
          color: "bg-violet-600",
        }
      : null,
    has("wonDeals") ? { key: "wonDeals" as Metric, label: "Deals Won", value: num("wonDeals"), color: "bg-emerald-600" } : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  if (steps.length < 3) return null;
  const maxVal = Math.max(1, ...steps.map((s) => s.value));

  return (
    <section className={`${panel} p-5`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-white">Commercial conversion funnel</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stage-by-stage progression from lead assignment to closed revenue. Click any stage to inspect records.
          </p>
        </div>
        {has("leadsAssigned") && has("wonDeals") && num("leadsAssigned") > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Trophy size={13} /> {pct(num("wonDeals"), num("leadsAssigned"))}% Lead-to-Win
          </span>
        )}
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        {steps.map((step, idx) => {
          const prev = idx > 0 ? steps[idx - 1].value : null;
          const stepConv = prev && prev > 0 ? pct(step.value, prev) : null;
          const barWidth = step.value > 0 ? Math.max(8, Math.round((step.value / maxVal) * 100)) : 0;
          return (
            <button
              key={step.key}
              type="button"
              onClick={() => onOpenMetric(step.key)}
              className="group flex flex-col justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-left transition hover:border-teal-500/50 hover:bg-teal-50/30 dark:border-slate-800 dark:bg-slate-950/50"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="truncate">{step.label}</span>
                <ArrowUpRight size={12} className="shrink-0 text-slate-400 group-hover:text-teal-600" />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {step.value.toLocaleString()}
                  </span>
                  {stepConv !== null && (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {stepConv}%
                    </span>
                  )}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                  <div className={`h-full rounded-full ${step.color}`} style={{ width: `${barWidth}%` }} />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function DepartmentComparison({
  report,
  onSelectDepartment,
}: {
  report: Report;
  onSelectDepartment: (departmentId: string) => void;
}) {
  const summaries = report.departmentSummary ?? [];
  const { currency } = report;

  if (!summaries.length) {
    return (
      <section className={`${panel} p-8 text-center`}>
        <Building2 className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">No departments configured yet</h2>
        <p className={`${muted} mt-1`}>Create departments under Team Management → Team Categories to compare team output side-by-side.</p>
      </section>
    );
  }

  const chartData = summaries.map((dept) => ({
    name: dept.name.length > 16 ? `${dept.name.slice(0, 15)}…` : dept.name,
    Leads: numericMetricValue(dept.metrics, "leadsAssigned", currency),
    Calls: numericMetricValue(dept.metrics, "calls", currency),
    Demos: numericMetricValue(dept.metrics, "demosConducted", currency),
    Won: numericMetricValue(dept.metrics, "wonDeals", currency),
  }));

  return (
    <div className="space-y-5">
      {/* Side-by-side Department Cards */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {summaries.map((dept) => {
          const calls = numericMetricValue(dept.metrics, "calls", currency);
          const connected = numericMetricValue(dept.metrics, "connectedCalls", currency);
          const talkSec = numericMetricValue(dept.metrics, "talkTimeSeconds", currency);
          const assigned = numericMetricValue(dept.metrics, "leadsAssigned", currency);
          const demos = numericMetricValue(dept.metrics, "demosConducted", currency);
          const won = numericMetricValue(dept.metrics, "wonDeals", currency);
          const overdue = numericMetricValue(dept.metrics, "overdueFollowUps", currency);
          const lens = archetypeLabels[dept.departmentType] ?? archetypeLabels.other;

          return (
            <section key={dept.id} className={`${panel} flex flex-col justify-between p-5`}>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{dept.name}</h3>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <UsersRound size={12} /> {dept.activeMemberCount} active / {dept.memberCount} total members
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${lens.badge}`}>
                    {dept.id === "unassigned" ? "Unlinked" : dept.departmentType}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="rounded-xl bg-slate-50/80 p-3 dark:bg-slate-950/50">
                    <span className="text-[11px] font-medium text-slate-500">Leads Assigned</span>
                    <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">{assigned.toLocaleString()}</p>
                    {dept.rates && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {dept.rates.conversionRatePct}% lead-to-win
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50/80 p-3 dark:bg-slate-950/50">
                    <span className="text-[11px] font-medium text-slate-500">Booked Revenue</span>
                    <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {metricValue(dept.metrics.bookedRevenue, "bookedRevenue", currency)}
                    </p>
                    {dept.rates && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {dept.rates.avgCallsPerActiveMember} calls / active rep
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50/80 p-3 dark:bg-slate-950/50">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <PhoneCall size={11} /> Calls & Connect
                    </span>
                    <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {calls.toLocaleString()}
                      <span className="ml-1.5 text-xs font-semibold text-teal-600 dark:text-teal-400">
                        {calls > 0 ? `${pct(connected, calls)}%` : "0%"}
                      </span>
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock size={10} /> {formatDuration(talkSec)} talk time
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50/80 p-3 dark:bg-slate-950/50">
                    <span className="text-[11px] font-medium text-slate-500">Demos / Deals Won</span>
                    <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {demos.toLocaleString()} <span className="text-slate-400 font-normal">/</span> {won.toLocaleString()}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {overdue > 0 ? (
                        <span className="text-amber-600 dark:text-amber-400 font-medium">{overdue} overdue follow-ups</span>
                      ) : (
                        "0 overdue follow-ups"
                      )}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectDepartment(dept.id)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-600 dark:hover:bg-teal-950/30"
              >
                Drill into {dept.name} <ArrowRight size={13} />
              </button>
            </section>
          );
        })}
      </div>

      {/* Visual Comparison Bar Chart */}
      <section className={`${panel} p-5 sm:p-6`}>
        <h2 className="font-semibold text-slate-900 dark:text-white">Cross-department output comparison</h2>
        <p className={`${muted} mt-0.5`}>Assigned leads, logged calls, demos conducted, and won deals by department.</p>
        <div className="mt-5 h-64 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke="currentColor" className="text-slate-200 dark:text-slate-800" />
              <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
              <YAxis width={36} allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
              <Tooltip contentStyle={{ borderRadius: 10, color: "#0f172a" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Leads" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={32} />
              <Bar dataKey="Calls" fill="#0d9488" radius={[6, 6, 0, 0]} maxBarSize={32} />
              <Bar dataKey="Demos" fill="#0891b2" radius={[6, 6, 0, 0]} maxBarSize={32} />
              <Bar dataKey="Won" fill="#7c3aed" radius={[6, 6, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}

export function UnassignedMembersModal({
  members,
  departments,
  teams,
  onClose,
  onSaved,
}: {
  members: Option[];
  departments: Option[];
  teams: TeamOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const selectableDepts = departments.filter((d) => d.id !== "unassigned");
  const [drafts, setDrafts] = useState<Record<string, { departmentId: string; teamId: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  async function saveMember(memberId: string) {
    const draft = drafts[memberId];
    if (!draft?.departmentId && !draft?.teamId) return;
    setSavingId(memberId);
    setError(null);
    try {
      await AuthService.assignDepartment(memberId, {
        departmentId: draft.departmentId || null,
        teamId: draft.teamId || null,
      });
      setSavedIds((prev) => ({ ...prev, [memberId]: true }));
      onSaved();
    } catch {
      setError("Could not assign department. Check user:update permissions and try again.");
    } finally {
      setSavingId(null);
    }
  }

  const linkedCount = Object.values(savedIds).filter(Boolean).length;
  const remainingCount = Math.max(0, members.length - linkedCount);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const main = document.querySelector<HTMLElement>(".crm-dashboard-main");
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    const prevMain = main?.style.overflow ?? "";
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (main) main.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
      if (main) main.style.overflow = prevMain;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-slate-950/55 p-4 backdrop-blur-[2px]"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[84vh] w-full max-w-[740px] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl ring-1 ring-slate-950/5 dark:border-slate-800 dark:bg-slate-900 dark:ring-white/10">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
                Assign Unlinked Members
              </h2>
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-700 ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60">
                {remainingCount} pending
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Map each user to a department (and optional team) so their activity rolls into Department Reports immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X size={15} />
          </button>
        </header>

        {error && (
          <div className="mx-5 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {selectableDepts.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No departments found yet. Please create at least one department in Team Management → Departments first.
            </p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50/90 text-[10px] font-semibold uppercase tracking-wider text-slate-400 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-950/90">
                <tr>
                  <th className="py-2 pl-5 pr-3">Member</th>
                  <th className="py-2 px-2">Department</th>
                  <th className="py-2 px-2">Team (Optional)</th>
                  <th className="py-2 pl-2 pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100/90 dark:divide-slate-800/80">
                {members.map((member) => {
                  const draft = drafts[member.id] ?? { departmentId: "", teamId: "" };
                  const filteredTeams = teams.filter(
                    (tm) => !draft.departmentId || tm.departmentId === draft.departmentId,
                  );
                  const isSaving = savingId === member.id;
                  const isSaved = savedIds[member.id];
                  const initials = member.name
                    .split(" ")
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() ?? "")
                    .join("") || "?";

                  return (
                    <tr key={member.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pl-5 pr-3 align-middle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-slate-900 dark:text-white">{member.name}</p>
                            <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                              {isSaved ? "Assigned" : "Unassigned"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-middle">
                        <select
                          className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          value={draft.departmentId}
                          disabled={isSaving || isSaved}
                          onChange={(e) => {
                            const departmentId = e.target.value;
                            const currTeam = teams.find((t) => t.id === draft.teamId);
                            const keepTeam = !departmentId || !currTeam || currTeam.departmentId === departmentId;
                            setDrafts((prev) => ({
                              ...prev,
                              [member.id]: { departmentId, teamId: keepTeam ? draft.teamId : "" },
                            }));
                          }}
                        >
                          <option value="">Select department…</option>
                          {selectableDepts.map((d) => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-2 align-middle">
                        <select
                          className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          value={draft.teamId}
                          disabled={isSaving || isSaved}
                          onChange={(e) => {
                            const teamId = e.target.value;
                            const picked = teams.find((t) => t.id === teamId);
                            setDrafts((prev) => ({
                              ...prev,
                              [member.id]: {
                                teamId,
                                departmentId: picked?.departmentId || draft.departmentId,
                              },
                            }));
                          }}
                        >
                          <option value="">No team</option>
                          {filteredTeams.map((tm) => (
                            <option key={tm.id} value={tm.id}>{tm.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 pl-2 pr-5 text-right align-middle">
                        {isSaved ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/70 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <Check size={12} /> Linked
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isSaving || (!draft.departmentId && !draft.teamId)}
                            onClick={() => saveMember(member.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-40"
                          >
                            {isSaving ? <LoaderCircle size={12} className="animate-spin" /> : "Assign"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span>
            {linkedCount > 0 ? `${linkedCount} linked · ${remainingCount} remaining` : `${members.length} unlinked member${members.length === 1 ? "" : "s"}`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
