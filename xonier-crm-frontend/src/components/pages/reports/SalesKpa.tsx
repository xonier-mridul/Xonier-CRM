"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowUpRight, Award, BadgeDollarSign, Briefcase, Building2,
  CalendarCheck2, Check, CheckCircle2, ChevronDown, Clock, Download, FileCheck2,
  LoaderCircle, PhoneCall, PhoneIncoming, PhoneMissed, RefreshCw, RotateCcw,
  Search, Settings2, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles,
  Target, Timer, Trophy, UsersRound, X,
} from "lucide-react";
import api from "@/src/lib/axios";
import {
  dateRangeLabel, formatDuration, formatExactDuration, formatMoney,
  type AgentCallProductivity, type DrillDown, type Report,
} from "./report-types";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const inputClass =
  "min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

type KpaPeriod = "daily" | "weekly" | "monthly";
type KpaStatus = "achieved" | "on_track" | "needs_push" | "lagging";
type SettingsTab = "kra" | "kpa" | "departments";

interface DailyTargets {
  calls: number;
  connectedCalls: number;
  talkTimeMinutes: number;
  meaningfulCalls: number;
  followUps: number;
}

interface KpaWeights {
  talkTime: number;
  connectedCalls: number;
  calls: number;
  meaningfulCalls: number;
  followUps: number;
}

interface MonthlyKraTargets {
  revenue: number;
  wonDeals: number;
  demosConducted: number;
  proposalsShared: number;
}

interface KraWeights {
  revenue: number;
  wonDeals: number;
  demosConducted: number;
  proposalsShared: number;
}

interface KpaSettings {
  dailyTargets: DailyTargets;
  weights: KpaWeights;
  monthlyKraTargets: MonthlyKraTargets;
  kraWeights: KraWeights;
  workingDaysPerWeek: number;
  enabledDepartmentIds: string[];
  agentOverrides: Record<string, Partial<DailyTargets>>;
  agentKraOverrides: Record<string, Partial<MonthlyKraTargets>>;
}

interface PillarStat {
  label: string;
  actual: number;
  target: number;
  unit: "duration" | "count" | "money";
  pct: number;
  cappedPct: number;
  remaining: number;
  weight: number;
  achieved: boolean;
}

interface KpaAgent {
  id: string;
  name: string;
  departments: Array<{ id: string; name: string; departmentType: string }>;
  hasCustomTarget: boolean;
  hasCustomKraTarget: boolean;
  dailyTarget: DailyTargets;
  periodTarget: DailyTargets;
  actuals: {
    calls: number;
    connectedCalls: number;
    talkTimeSeconds: number;
    meaningfulCalls: number;
    zeroDurationCalls: number;
    followUps: number;
  };
  kpaScore: number;
  status: KpaStatus;
  pillars: Record<"talkTime" | "connectedCalls" | "calls" | "meaningfulCalls" | "followUps", PillarStat>;
  gaps: string[];
  kra: {
    monthlyTarget: MonthlyKraTargets;
    actuals: {
      revenue: number;
      wonDeals: number;
      demosConducted: number;
      proposalsShared: number;
    };
    kraScore: number;
    status: KpaStatus;
    pillars: Record<"revenue" | "wonDeals" | "demosConducted" | "proposalsShared", PillarStat>;
    gaps: string[];
  };
}

interface KpaDashboardData {
  period: KpaPeriod;
  start: string;
  end: string;
  monthStart: string;
  monthEnd: string;
  workingDaysMultiplier: number;
  timezone: string;
  currency: string;
  settings: KpaSettings;
  allDepartments: Array<{ id: string; name: string; departmentType: string }>;
  eligibleDepartments: Array<{ id: string; name: string; departmentType: string }>;
  summary: {
    totalAgents: number;
    avgKpaScore: number;
    achievedCount: number;
    onTrackCount: number;
    needsPushCount: number;
    laggingCount: number;
    totalTalkTimeSeconds: number;
    totalTargetTalkTimeSeconds: number;
    avgKraScore: number;
    kraAchievedCount: number;
    kraLaggingCount: number;
    totalRevenue: number;
    totalTargetRevenue: number;
  };
  agents: KpaAgent[];
}

const DEFAULT_KPA_WEIGHTS: KpaWeights = {
  talkTime: 35, connectedCalls: 20, calls: 15, meaningfulCalls: 15, followUps: 15,
};
const DEFAULT_KRA_WEIGHTS: KraWeights = {
  revenue: 50, wonDeals: 25, demosConducted: 15, proposalsShared: 10,
};

function getUnifiedStatus(score: number): { label: string; badge: string; bar: string; key: KpaStatus } {
  if (score >= 100) {
    return {
      key: "achieved",
      label: "Achieved",
      badge: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
      bar: "bg-emerald-500",
    };
  }
  if (score >= 75) {
    return {
      key: "on_track",
      label: "On Track",
      badge: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800",
      bar: "bg-teal-500",
    };
  }
  if (score >= 50) {
    return {
      key: "needs_push",
      label: "Needs Push",
      badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
      bar: "bg-amber-500",
    };
  }
  return {
    key: "lagging",
    label: "Behind",
    badge: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    bar: "bg-rose-500",
  };
}

function formatPillarValue(val: number, unit: "duration" | "count" | "money", currency: string): string {
  if (unit === "duration") return formatExactDuration(val);
  if (unit === "money") return formatMoney(val, currency);
  return val.toLocaleString();
}

function WeightBar({ segments, total }: { segments: Array<{ label: string; value: number; color: string }>; total: number }) {
  return (
    <div className="space-y-1.5">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {segments.map((seg) =>
          seg.value > 0 ? (
            <div
              key={seg.label}
              title={`${seg.label}: ${seg.value}%`}
              className={`${seg.color} transition-all duration-200`}
              style={{ width: `${Math.min(100, (seg.value / Math.max(100, total)) * 100)}%` }}
            />
          ) : null,
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${seg.color}`} />
            {seg.label} <strong className="text-slate-700 dark:text-slate-200">{seg.value}%</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function SalesKpa({
  report,
  departmentFilter,
  onDetail,
  onOpenScorecard,
}: {
  report: Report;
  departmentFilter?: string;
  onDetail: (detail: DrillDown) => void;
  onOpenScorecard: (memberId: string) => void;
}) {
  const [period, setPeriod] = useState<KpaPeriod>("daily");
  const [data, setData] = useState<KpaDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "behind" | "low_talk" | "on_target">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Settings Modal state
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("kra");
  const [savingSettings, setSavingSettings] = useState(false);
  const [draftTargets, setDraftTargets] = useState<DailyTargets>({
    calls: 60, connectedCalls: 20, talkTimeMinutes: 90, meaningfulCalls: 6, followUps: 10,
  });
  const [draftWeights, setDraftWeights] = useState<KpaWeights>(DEFAULT_KPA_WEIGHTS);
  const [draftKraTargets, setDraftKraTargets] = useState<MonthlyKraTargets>({
    revenue: 500000, wonDeals: 5, demosConducted: 12, proposalsShared: 15,
  });
  const [draftKraWeights, setDraftKraWeights] = useState<KraWeights>(DEFAULT_KRA_WEIGHTS);
  const [draftWorkDays, setDraftWorkDays] = useState(5);
  const [draftDeptIds, setDraftDeptIds] = useState<string[]>([]);

  // Per-agent override modal state
  const [overrideAgent, setOverrideAgent] = useState<KpaAgent | null>(null);
  const [agentModalTab, setAgentModalTab] = useState<"kra" | "kpa">("kra");
  const [agentDraft, setAgentDraft] = useState<DailyTargets>({
    calls: 60, connectedCalls: 20, talkTimeMinutes: 90, meaningfulCalls: 6, followUps: 10,
  });
  const [agentKraDraft, setAgentKraDraft] = useState<MonthlyKraTargets>({
    revenue: 500000, wonDeals: 5, demosConducted: 12, proposalsShared: 15,
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: KpaDashboardData }>("/sales-kpa/dashboard", {
        params: { period, department: departmentFilter || undefined },
      });
      const payload = res.data.data;
      setData(payload);
      setDraftTargets(payload.settings.dailyTargets);
      setDraftWeights(payload.settings.weights);
      setDraftKraTargets(payload.settings.monthlyKraTargets);
      setDraftKraWeights(payload.settings.kraWeights);
      setDraftWorkDays(payload.settings.workingDaysPerWeek);
      setDraftDeptIds(payload.settings.enabledDepartmentIds);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || "Could not load Sales KRA dashboard.");
    } finally {
      setLoading(false);
    }
  }, [period, departmentFilter]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Map callProductivity (Today/Week/Month talk-time + low_talk flag) by agent ID
  const callProdById = useMemo(() => {
    const map: Record<string, AgentCallProductivity> = {};
    for (const a of report.callProductivity?.agents ?? []) {
      map[a.id] = a;
    }
    return map;
  }, [report.callProductivity]);

  const enrichedAgents = useMemo(() => {
    return (data?.agents ?? []).map((agent) => {
      const cp = callProdById[agent.id];
      // Unified score: 50% Calling Activity + 50% Monthly Revenue/Outcomes (so Admin has ONE clear number!)
      const overallScore = Math.round((agent.kpaScore + agent.kra.kraScore) / 2);
      const isLowTalk =
        cp?.selected.productivityFlag === "low_talk" ||
        (agent.actuals.calls >= 10 && (agent.actuals.talkTimeSeconds < 1800 || agent.actuals.talkTimeSeconds / agent.actuals.calls < 20));
      return { agent, cp, overallScore, isLowTalk, status: getUnifiedStatus(overallScore) };
    });
  }, [data, callProdById]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedAgents.filter(({ agent, overallScore, isLowTalk }) => {
      if (filterMode === "behind" && overallScore >= 75) return false;
      if (filterMode === "low_talk" && !isLowTalk) return false;
      if (filterMode === "on_target" && overallScore < 75) return false;
      if (!q) return true;
      return agent.name.toLowerCase().includes(q) || agent.departments.some((d) => d.name.toLowerCase().includes(q));
    });
  }, [enrichedAgents, search, filterMode]);

  const behindCount = enrichedAgents.filter((r) => r.overallScore < 75).length;
  const onTargetCount = enrichedAgents.filter((r) => r.overallScore >= 75).length;
  const lowTalkCount = enrichedAgents.filter((r) => r.isLowTalk).length;

  async function handleSaveSettings() {
    setSavingSettings(true);
    try {
      await api.put("/sales-kpa/settings", {
        dailyTargets: draftTargets,
        weights: draftWeights,
        monthlyKraTargets: draftKraTargets,
        kraWeights: draftKraWeights,
        workingDaysPerWeek: draftWorkDays,
        enabledDepartmentIds: draftDeptIds,
      });
      setShowSettings(false);
      await loadDashboard();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || "Failed to save KRA targets.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveAgentOverride(reset = false) {
    if (!overrideAgent) return;
    setSavingSettings(true);
    try {
      await api.put("/sales-kpa/settings", {
        agentOverrides: { [overrideAgent.id]: reset ? null : agentDraft },
        agentKraOverrides: { [overrideAgent.id]: reset ? null : agentKraDraft },
      });
      setOverrideAgent(null);
      await loadDashboard();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || "Failed to save agent target.");
    } finally {
      setSavingSettings(false);
    }
  }

  function exportCsv() {
    if (!data || !filteredRows.length) return;
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = [
      "Agent", "Departments", "Overall Score %", "Calling Score %", "Monthly KRA Score %",
      "Period Talk Time", "Period Talk Target", "Today Talk Time", "Week Talk Time", "Month Talk Time",
      "Period Calls", "Connected Calls", "0s Unverified Calls",
      "Monthly Revenue", "Monthly Revenue Target", "Won Deals", "Demos", "Proposals",
    ];
    const rows = filteredRows.map(({ agent, cp, overallScore }) => [
      agent.name,
      agent.departments.map((d) => d.name).join(" / ") || "Unassigned",
      `${overallScore}%`,
      `${agent.kpaScore}%`,
      `${agent.kra.kraScore}%`,
      formatExactDuration(agent.actuals.talkTimeSeconds),
      formatExactDuration(agent.periodTarget.talkTimeMinutes * 60),
      formatExactDuration(cp?.daily.talkTimeSeconds ?? 0),
      formatExactDuration(cp?.weekly.talkTimeSeconds ?? 0),
      formatExactDuration(cp?.monthly.talkTimeSeconds ?? 0),
      String(agent.actuals.calls),
      String(agent.actuals.connectedCalls),
      String(agent.actuals.zeroDurationCalls),
      String(agent.kra.actuals.revenue),
      String(agent.kra.monthlyTarget.revenue),
      String(agent.kra.actuals.wonDeals),
      String(agent.kra.actuals.demosConducted),
      String(agent.kra.actuals.proposalsShared),
    ]);
    const csv = [header, ...rows].map((line) => line.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sales-kra-${period}-${data.start}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const kpaWeightTotal =
    draftWeights.talkTime + draftWeights.connectedCalls + draftWeights.calls + draftWeights.meaningfulCalls + draftWeights.followUps;
  const kraWeightTotal =
    draftKraWeights.revenue + draftKraWeights.wonDeals + draftKraWeights.demosConducted + draftKraWeights.proposalsShared;

  if (loading && !data) {
    return (
      <div className={`${panel} flex min-h-52 items-center justify-center gap-2 text-sm text-slate-500`}>
        <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading Sales KRA...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className={`${panel} p-6 text-sm text-rose-600 dark:text-rose-300`}>
        {error}{" "}
        <button type="button" onClick={loadDashboard} className="ml-2 font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;
  const { summary, eligibleDepartments, allDepartments, currency } = data;
  const nonExcludedDepts = allDepartments.filter((d) => d.departmentType !== "development" && d.departmentType !== "hr");
  const excludedDepts = allDepartments.filter((d) => d.departmentType === "development" || d.departmentType === "hr");
  const revPct = summary.totalTargetRevenue > 0 ? Math.round((summary.totalRevenue / summary.totalTargetRevenue) * 100) : 0;
  const talkPct = summary.totalTargetTalkTimeSeconds > 0
    ? Math.round((summary.totalTalkTimeSeconds / summary.totalTargetTalkTimeSeconds) * 100)
    : 0;
  const periodLabel = period === "daily" ? "Today" : period === "weekly" ? "This Week" : "This Month";

  return (
    <div className="space-y-4">
      {/* Low-Talk Alert Banner (only shown when someone is gaming dials with low talk time) */}
      {lowTalkCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          <span className="inline-flex items-center gap-2 font-medium">
            <ShieldAlert size={16} className="shrink-0 text-rose-600 dark:text-rose-400" />
            <span>
              <strong>{lowTalkCount} {lowTalkCount === 1 ? "agent" : "agents"}</strong> logged high calls (10+) with very low verified talk time.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === "low_talk" ? "all" : "low_talk")}
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {filterMode === "low_talk" ? "Show all" : "Inspect flagged"}
          </button>
        </div>
      )}

      {/* Single Clean Control Bar */}
      <div className={`${panel} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                { id: "daily", label: "Today" },
                { id: "weekly", label: "This Week" },
                { id: "monthly", label: "This Month" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  period === opt.id
                    ? "bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-200"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {dateRangeLabel(data.start, data.end)}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 dark:bg-teal-950/40 dark:text-teal-300"
            title="Only Sales departments are tracked here. Developers & HR are automatically excluded."
          >
            <ShieldCheck size={12} /> Sales Only ({eligibleDepartments.length})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!filteredRows.length}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download size={14} /> Export
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsTab("kra");
              setShowSettings(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700"
          >
            <Settings2 size={14} /> Configure Targets
          </button>
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            aria-label="Refresh Sales KRA"
            className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* 3 Clean Executive KPI Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className={`${panel} p-4`}>
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Monthly Revenue Target</span>
            <BadgeDollarSign size={15} className="text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatMoney(summary.totalRevenue, currency)}
            </p>
            <span className="text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{revPct}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, revPct)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Goal: {formatMoney(summary.totalTargetRevenue, currency)} ({dateRangeLabel(data.monthStart, data.monthEnd)})
          </p>
        </div>

        <div className={`${panel} p-4`}>
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>{periodLabel} Verified Talk Time</span>
            <Clock size={15} className="text-teal-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatExactDuration(summary.totalTalkTimeSeconds)}
            </p>
            <span className="text-xs font-bold tabular-nums text-teal-700 dark:text-teal-400">{talkPct}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.min(100, talkPct)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Target: {formatExactDuration(summary.totalTargetTalkTimeSeconds)}
            {report.callProductivity && (
              <> · Today {formatDuration(report.callProductivity.totals.daily.talkTimeSeconds)} · Month {formatDuration(report.callProductivity.totals.monthly.talkTimeSeconds)}</>
            )}
          </p>
        </div>

        <div className={`${panel} p-4`}>
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Sales Team Status</span>
            {behindCount > 0 ? <AlertTriangle size={15} className="text-rose-500" /> : <CheckCircle2 size={15} className="text-emerald-600" />}
          </div>
          <div className="mt-2 flex items-baseline gap-4">
            <div>
              <span className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{onTargetCount}</span>
              <span className="ml-1 text-xs font-medium text-slate-500">on target</span>
            </div>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
            <div>
              <span className="text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">{behindCount}</span>
              <span className="ml-1 text-xs font-medium text-slate-500">behind</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Click any agent row below to inspect full daily/monthly breakdown.
          </p>
        </div>
      </div>

      {/* Clean Scannable Agent Table (1 Row Per Agent, Click to Expand) */}
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `All Sales (${enrichedAgents.length})` },
                { id: "behind", label: `Behind (${behindCount})` },
                { id: "on_target", label: `On Target (${onTargetCount})` },
                ...(lowTalkCount > 0 ? [{ id: "low_talk" as const, label: `Low Talk Alert (${lowTalkCount})` }] : []),
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterMode(pill.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  filterMode === pill.id
                    ? pill.id === "behind" || pill.id === "low_talk"
                      ? "bg-rose-600 text-white"
                      : "bg-teal-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <label className="relative w-full sm:w-60">
            <span className="sr-only">Search agent</span>
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              value={search}
              placeholder="Search sales agent..."
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>

        {filteredRows.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <UsersRound className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {enrichedAgents.length === 0 ? "No agents linked to Sales departments yet." : "No sales agents match this filter."}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {enrichedAgents.length === 0
                ? "Configure sales departments under Configure Targets. Developers & HR are automatically excluded."
                : "Try selecting All Sales."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Sales Agent</th>
                  <th className="px-3 py-3">KRA Score</th>
                  <th className="px-3 py-3">{periodLabel} Talk Time</th>
                  <th className="px-3 py-3">Calls &amp; Quality</th>
                  <th className="px-3 py-3">Monthly Revenue</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map(({ agent, cp, overallScore, isLowTalk, status }) => {
                  const isOpen = expandedId === agent.id;
                  const talkTargetSec = agent.periodTarget.talkTimeMinutes * 60;
                  const talkPctAgent = talkTargetSec > 0 ? Math.min(100, Math.round((agent.actuals.talkTimeSeconds / talkTargetSec) * 100)) : 0;
                  const revPctAgent = agent.kra.monthlyTarget.revenue > 0
                    ? Math.min(100, Math.round((agent.kra.actuals.revenue / agent.kra.monthlyTarget.revenue) * 100))
                    : 0;
                  const kpaOrder = ["talkTime", "connectedCalls", "calls", "meaningfulCalls", "followUps"] as const;
                  const kraOrder = ["revenue", "wonDeals", "demosConducted", "proposalsShared"] as const;

                  return (
                    <Fragment key={agent.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : agent.id)}
                        className={`cursor-pointer transition ${
                          isOpen
                            ? "bg-teal-50/40 dark:bg-teal-950/20"
                            : "hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                        }`}
                      >
                        {/* 1. Agent */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <ChevronDown
                              size={15}
                              className={`shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180 text-teal-600" : ""}`}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenScorecard(agent.id);
                                  }}
                                  className="group inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-300"
                                >
                                  {agent.name}
                                  <ArrowUpRight size={12} className="text-slate-400 opacity-0 transition group-hover:opacity-100" />
                                </button>
                                {isLowTalk && (
                                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                                    Low Talk
                                  </span>
                                )}
                                {(agent.hasCustomTarget || agent.hasCustomKraTarget) && (
                                  <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                    Custom
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                                {agent.departments.slice(0, 2).map((d) => d.name).join(" · ") || "Sales"}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Unified Score */}
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="w-10 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                              {overallScore}%
                            </span>
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${status.badge}`}>
                              {status.label}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div className={`h-full rounded-full ${status.bar}`} style={{ width: `${Math.min(100, overallScore)}%` }} />
                          </div>
                        </td>

                        {/* 3. Verified Talk Time */}
                        <td className="px-3 py-3.5 tabular-nums">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDetail({ metric: "talkTimeSeconds", member: agent.id, name: agent.name });
                            }}
                            className="text-left hover:text-teal-700 dark:hover:text-teal-300"
                            title="Click to inspect lead-by-lead call durations"
                          >
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {formatExactDuration(agent.actuals.talkTimeSeconds)}{" "}
                              <span className="text-xs font-normal text-slate-400">
                                / {formatDuration(talkTargetSec)}
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div className="h-full rounded-full bg-teal-500" style={{ width: `${talkPctAgent}%` }} />
                            </div>
                          </button>
                        </td>

                        {/* 4. Calls & Quality */}
                        <td className="px-3 py-3.5 tabular-nums">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDetail({ metric: "calls", member: agent.id, name: agent.name });
                            }}
                            className="text-left hover:text-teal-700 dark:hover:text-teal-300"
                            title="Click to open lead call log"
                          >
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {agent.actuals.calls} calls · <span className="text-emerald-700 dark:text-emerald-400">{agent.actuals.connectedCalls} conn</span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                              <span>≥2m: {agent.actuals.meaningfulCalls}</span>
                              {agent.actuals.zeroDurationCalls > 0 && (
                                <span className="font-semibold text-rose-600 dark:text-rose-400">
                                  · 0s: {agent.actuals.zeroDurationCalls}
                                </span>
                              )}
                            </div>
                          </button>
                        </td>

                        {/* 5. Monthly Revenue */}
                        <td className="px-3 py-3.5 tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatMoney(agent.kra.actuals.revenue, currency)}{" "}
                            <span className="text-xs font-normal text-slate-400">
                              / {formatMoney(agent.kra.monthlyTarget.revenue, currency)}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2">
                            <div className="h-1 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${revPctAgent}%` }} />
                            </div>
                            <span className="text-[11px] text-slate-400">
                              {agent.kra.actuals.wonDeals}/{agent.kra.monthlyTarget.wonDeals} won
                            </span>
                          </div>
                        </td>

                        {/* 6. Actions */}
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOverrideAgent(agent);
                              setAgentModalTab("kra");
                              setAgentDraft(agent.dailyTarget);
                              setAgentKraDraft(agent.kra.monthlyTarget);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            <SlidersHorizontal size={12} /> Target
                          </button>
                        </td>
                      </tr>

                      {/* Expandable Clean Detail Drawer (On Demand!) */}
                      {isOpen && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/50">
                          <td colSpan={6} className="px-6 py-4">
                            <div className="space-y-4">
                              {/* Quick Daily / Weekly / Monthly Talk Time Strip */}
                              {cp && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                                    <span>
                                      <span className="text-slate-400">Today:</span>{" "}
                                      <strong className="tabular-nums text-slate-900 dark:text-white">{formatExactDuration(cp.daily.talkTimeSeconds)}</strong>{" "}
                                      <span className="text-slate-400">({cp.daily.calls} calls)</span>
                                    </span>
                                    <span>
                                      <span className="text-slate-400">This Week:</span>{" "}
                                      <strong className="tabular-nums text-slate-900 dark:text-white">{formatDuration(cp.weekly.talkTimeSeconds)}</strong>{" "}
                                      <span className="text-slate-400">({cp.weekly.calls} calls)</span>
                                    </span>
                                    <span>
                                      <span className="text-slate-400">This Month:</span>{" "}
                                      <strong className="tabular-nums text-slate-900 dark:text-white">{formatDuration(cp.monthly.talkTimeSeconds)}</strong>{" "}
                                      <span className="text-slate-400">({cp.monthly.calls} calls)</span>
                                    </span>
                                    <span>
                                      <span className="text-slate-400">Avg/Conn:</span>{" "}
                                      <strong className="tabular-nums text-slate-900 dark:text-white">{formatExactDuration(cp.selected.avgDurationConnectedSec)}</strong>
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onDetail({ metric: "calls", member: agent.id, name: agent.name })}
                                    className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-teal-300"
                                  >
                                    <PhoneCall size={12} /> Audit Lead Calls
                                  </button>
                                </div>
                              )}

                              {/* Side-by-Side Monthly Outcomes & Calling Effort */}
                              <div className="grid gap-4 lg:grid-cols-2">
                                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                                  <div className="mb-2.5 flex items-center justify-between">
                                    <span className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                      <Trophy size={13} /> Monthly Results (KRA)
                                    </span>
                                    <span className="text-xs font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                                      {agent.kra.kraScore}%
                                    </span>
                                  </div>
                                  <div className="space-y-2">
                                    {kraOrder.map((k) => {
                                      const p = agent.kra.pillars[k];
                                      return (
                                        <div key={k} className="grid grid-cols-[130px_1fr_auto] items-center gap-2 text-xs">
                                          <span className="truncate text-slate-600 dark:text-slate-300">{p.label}</span>
                                          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, p.cappedPct)}%` }} />
                                          </div>
                                          <span className="tabular-nums text-slate-700 dark:text-slate-200">
                                            <strong>{formatPillarValue(p.actual, p.unit, currency)}</strong> / {formatPillarValue(p.target, p.unit, currency)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                                  <div className="mb-2.5 flex items-center justify-between">
                                    <span className="flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300">
                                      <PhoneCall size={13} /> {periodLabel} Calling Activity (KPA)
                                    </span>
                                    <span className="text-xs font-bold tabular-nums text-teal-700 dark:text-teal-300">
                                      {agent.kpaScore}%
                                    </span>
                                  </div>
                                  <div className="space-y-2">
                                    {kpaOrder.map((k) => {
                                      const p = agent.pillars[k];
                                      return (
                                        <div key={k} className="grid grid-cols-[135px_1fr_auto] items-center gap-2 text-xs">
                                          <span className="truncate text-slate-600 dark:text-slate-300">{p.label}</span>
                                          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                            <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.min(100, p.cappedPct)}%` }} />
                                          </div>
                                          <span className="tabular-nums text-slate-700 dark:text-slate-200">
                                            <strong>{formatPillarValue(p.actual, p.unit, currency)}</strong> / {formatPillarValue(p.target, p.unit, currency)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ════════════ EXECUTIVE CONFIGURE TARGETS MODAL ════════════ */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl ring-1 ring-slate-900/10 dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 px-6 py-4 text-white">
              <div className="flex items-center gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-white/20">
                  <Target size={20} className="text-teal-300" />
                </div>
                <div>
                  <h3 className="text-base font-bold tracking-tight">Configure Sales KRA Targets</h3>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Set monthly revenue goals, daily calling benchmarks, and eligible Sales departments.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex gap-1 border-b border-slate-200 bg-slate-50/80 px-6 pt-3 dark:border-slate-800 dark:bg-slate-950/60">
              {(
                [
                  { id: "kra", label: "Monthly Revenue & Results", icon: Trophy },
                  { id: "kpa", label: "Daily Calling Targets", icon: PhoneCall },
                  { id: "departments", label: "Sales Departments", icon: Building2 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSettingsTab(id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                    settingsTab === id
                      ? "border-teal-600 text-teal-700 dark:border-teal-400 dark:text-teal-300"
                      : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {settingsTab === "kra" && (
                <>
                  <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/40 p-4 dark:border-indigo-900/60 dark:from-indigo-950/30 dark:via-slate-900 dark:to-teal-950/20">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="kra-revenue" className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                        <BadgeDollarSign size={17} className="text-indigo-600 dark:text-indigo-400" />
                        Monthly Sales Revenue Target
                      </label>
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        Monthly · {currency}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Booked revenue each sales agent must bring in per month (tracked from Won Deals).
                    </p>
                    <div className="relative mt-3">
                      <span className="pointer-events-none absolute left-3 top-2.5 text-xs font-bold text-slate-400">
                        {currency}
                      </span>
                      <input
                        id="kra-revenue"
                        type="number"
                        min={0}
                        step={1000}
                        className="w-full rounded-xl border border-indigo-200 bg-white py-2 pl-12 pr-3 text-base font-bold tabular-nums text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-indigo-800 dark:bg-slate-950 dark:text-white"
                        value={draftKraTargets.revenue}
                        onChange={(e) =>
                          setDraftKraTargets((prev) => ({ ...prev, revenue: Math.max(0, Number(e.target.value) || 0) }))
                        }
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(
                      [
                        { key: "wonDeals", label: "Deals Closed (Won)", hint: "Closed-won/month", unit: "deals/mo", icon: Award },
                        { key: "demosConducted", label: "Demos Conducted", hint: "Completed demos", unit: "demos/mo", icon: Sparkles },
                        { key: "proposalsShared", label: "Proposals Shared", hint: "Sent proposals", unit: "sent/mo", icon: FileCheck2 },
                      ] as const
                    ).map(({ key, label, hint, unit, icon: Icon }) => (
                      <div key={key} className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                        <label htmlFor={`kra-${key}`} className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                          <Icon size={13} className="text-indigo-600 dark:text-indigo-400" />
                          {label}
                        </label>
                        <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>
                        <div className="relative mt-2">
                          <input
                            id={`kra-${key}`}
                            type="number"
                            min={0}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            value={draftKraTargets[key]}
                            onChange={(e) =>
                              setDraftKraTargets((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))
                            }
                          />
                          <span className="pointer-events-none absolute right-2.5 top-2 text-[10px] text-slate-400">{unit}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">Monthly Result Weights</h4>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${kraWeightTotal === 100 ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                          Total: {kraWeightTotal}%
                        </span>
                        <button type="button" onClick={() => setDraftKraWeights(DEFAULT_KRA_WEIGHTS)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-600">
                          <RotateCcw size={11} /> Reset
                        </button>
                      </div>
                    </div>
                    <WeightBar
                      total={kraWeightTotal}
                      segments={[
                        { label: "Revenue", value: draftKraWeights.revenue, color: "bg-indigo-500" },
                        { label: "Won Deals", value: draftKraWeights.wonDeals, color: "bg-emerald-500" },
                        { label: "Demos", value: draftKraWeights.demosConducted, color: "bg-teal-500" },
                        { label: "Proposals", value: draftKraWeights.proposalsShared, color: "bg-amber-500" },
                      ]}
                    />
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {(
                        [
                          { key: "revenue", label: "Revenue %" },
                          { key: "wonDeals", label: "Won Deals %" },
                          { key: "demosConducted", label: "Demos %" },
                          { key: "proposalsShared", label: "Proposals %" },
                        ] as const
                      ).map((w) => (
                        <label key={w.key} className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {w.label}
                          <input
                            type="number"
                            min={0}
                            max={100}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            value={draftKraWeights[w.key]}
                            onChange={(e) =>
                              setDraftKraWeights((prev) => ({ ...prev, [w.key]: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))
                            }
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {settingsTab === "kpa" && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(
                      [
                        { key: "talkTimeMinutes", label: "Verified Talk Time", hint: "Actual spoken minutes/day", unit: "min/day", icon: Clock },
                        { key: "connectedCalls", label: "Connected Calls", hint: "Calls picked up by prospects", unit: "calls/day", icon: PhoneIncoming },
                        { key: "calls", label: "Total Call Attempts", hint: "Total daily dials logged", unit: "calls/day", icon: PhoneCall },
                        { key: "meaningfulCalls", label: "Meaningful Calls (≥2m)", hint: "Real discovery conversations", unit: "calls/day", icon: Timer },
                        { key: "followUps", label: "Follow-ups & Meetings", hint: "Completed actions + meetings", unit: "items/day", icon: CalendarCheck2 },
                      ] as const
                    ).map(({ key, label, hint, unit, icon: Icon }) => (
                      <div key={key} className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`kpa-${key}`} className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <Icon size={13} className="text-teal-600 dark:text-teal-400" />
                            {label}
                          </label>
                          <span className="text-[10px] font-medium text-slate-400">{unit}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>
                        <input
                          id={`kpa-${key}`}
                          type="number"
                          min={0}
                          className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          value={draftTargets[key]}
                          onChange={(e) =>
                            setDraftTargets((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))
                          }
                        />
                      </div>
                    ))}

                    <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <Briefcase size={13} className="text-teal-600 dark:text-teal-400" />
                        Working Days / Week
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-400">Auto-scales Weekly &amp; Monthly targets</p>
                      <div className="mt-2 flex gap-1.5">
                        {[5, 6, 7].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDraftWorkDays(d)}
                            className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition ${
                              draftWorkDays === d
                                ? "border-teal-600 bg-teal-600 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            }`}
                          >
                            {d} days
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">Calling Activity Weights</h4>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${kpaWeightTotal === 100 ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                          Total: {kpaWeightTotal}%
                        </span>
                        <button type="button" onClick={() => setDraftWeights(DEFAULT_KPA_WEIGHTS)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-teal-600">
                          <RotateCcw size={11} /> Reset
                        </button>
                      </div>
                    </div>
                    <WeightBar
                      total={kpaWeightTotal}
                      segments={[
                        { label: "Talk", value: draftWeights.talkTime, color: "bg-teal-500" },
                        { label: "Conn", value: draftWeights.connectedCalls, color: "bg-blue-500" },
                        { label: "Calls", value: draftWeights.calls, color: "bg-sky-400" },
                        { label: "≥2m", value: draftWeights.meaningfulCalls, color: "bg-emerald-500" },
                        { label: "F/U", value: draftWeights.followUps, color: "bg-violet-500" },
                      ]}
                    />
                    <div className="mt-3 grid grid-cols-5 gap-2">
                      {(
                        [
                          { key: "talkTime", label: "Talk %" },
                          { key: "connectedCalls", label: "Conn %" },
                          { key: "calls", label: "Calls %" },
                          { key: "meaningfulCalls", label: "≥2m %" },
                          { key: "followUps", label: "F/U %" },
                        ] as const
                      ).map((w) => (
                        <label key={w.key} className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {w.label}
                          <input
                            type="number"
                            min={0}
                            max={100}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            value={draftWeights[w.key]}
                            onChange={(e) =>
                              setDraftWeights((prev) => ({ ...prev, [w.key]: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))
                            }
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {settingsTab === "departments" && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-teal-200/70 bg-teal-50/50 p-3.5 text-xs text-teal-900 dark:border-teal-900/50 dark:bg-teal-950/30 dark:text-teal-200">
                    <strong>Auto-Sales Mode:</strong> Leave all unchecked to auto-include all <strong>Sales</strong> departments. Development &amp; HR are always excluded.
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {nonExcludedDepts.map((dept) => {
                      const checked = draftDeptIds.includes(dept.id);
                      return (
                        <button
                          key={dept.id}
                          type="button"
                          onClick={() =>
                            setDraftDeptIds((prev) =>
                              checked ? prev.filter((id) => id !== dept.id) : [...prev, dept.id],
                            )
                          }
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                            checked
                              ? "border-teal-600 bg-teal-50/80 ring-1 ring-teal-500/30 dark:border-teal-500 dark:bg-teal-950/40"
                              : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{dept.name}</p>
                            <span className="mt-0.5 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {dept.departmentType}
                            </span>
                          </div>
                          <span className={`grid size-5 shrink-0 place-items-center rounded-md border ${checked ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"}`}>
                            {checked && <Check size={13} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {excludedDepts.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Automatically Excluded (Non-Sales)</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {excludedDepts.map((d) => (
                          <span key={d.id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                            {d.name} <span className="text-[10px] opacity-60">({d.departmentType})</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/70">
              <span className="text-[11px] text-slate-500">Applies immediately to all Sales KRA views.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={handleSaveSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                >
                  {savingSettings ? <><LoaderCircle size={13} className="animate-spin" /> Saving...</> : <><CheckCircle2 size={14} /> Save Targets</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════ PER-AGENT CUSTOM TARGET MODAL ════════════ */}
      {overrideAgent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setOverrideAgent(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-4 text-white dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="grid size-9 place-items-center rounded-full bg-teal-500/20 text-sm font-bold text-teal-300 ring-1 ring-teal-400/30">
                  {overrideAgent.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3 className="text-sm font-bold">{overrideAgent.name}</h3>
                  <p className="text-[11px] text-slate-300">Customize Monthly Revenue &amp; Daily Calling targets</p>
                </div>
              </div>
              <button type="button" onClick={() => setOverrideAgent(null)} className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-1 border-b border-slate-200 bg-slate-50 px-5 pt-2.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setAgentModalTab("kra")}
                className={`border-b-2 px-3 py-2 text-xs font-semibold ${agentModalTab === "kra" ? "border-indigo-600 text-indigo-700 dark:text-indigo-300" : "border-transparent text-slate-500"}`}
              >
                Monthly Revenue &amp; Outcomes
              </button>
              <button
                type="button"
                onClick={() => setAgentModalTab("kpa")}
                className={`border-b-2 px-3 py-2 text-xs font-semibold ${agentModalTab === "kpa" ? "border-teal-600 text-teal-700 dark:text-teal-300" : "border-transparent text-slate-500"}`}
              >
                Daily Calling Targets
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {agentModalTab === "kra" ? (
                <div className="space-y-3">
                  <label className="block rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 text-xs font-bold text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/20 dark:text-indigo-200">
                    Monthly Sales Revenue Target ({currency})
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      className={`${inputClass} mt-1.5 text-base font-bold tabular-nums`}
                      value={agentKraDraft.revenue}
                      onChange={(e) => setAgentKraDraft((prev) => ({ ...prev, revenue: Math.max(0, Number(e.target.value) || 0) }))}
                    />
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { key: "wonDeals", label: "Won Deals/mo" },
                        { key: "demosConducted", label: "Demos/mo" },
                        { key: "proposalsShared", label: "Proposals/mo" },
                      ] as const
                    ).map((f) => (
                      <label key={f.key} className="block rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                        {f.label}
                        <input
                          type="number"
                          min={0}
                          className={`${inputClass} mt-1.5 font-semibold tabular-nums`}
                          value={agentKraDraft[f.key]}
                          onChange={(e) => setAgentKraDraft((prev) => ({ ...prev, [f.key]: Math.max(0, Number(e.target.value) || 0) }))}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      { key: "talkTimeMinutes", label: "Talk Time (mins/day)" },
                      { key: "connectedCalls", label: "Connected Calls/day" },
                      { key: "calls", label: "Total Calls/day" },
                      { key: "meaningfulCalls", label: "Meaningful (≥2m)/day" },
                      { key: "followUps", label: "Follow-ups & Meetings" },
                    ] as const
                  ).map((f) => (
                    <label key={f.key} className="block rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                      {f.label}
                      <input
                        type="number"
                        min={0}
                        className={`${inputClass} mt-1.5 font-semibold tabular-nums`}
                        value={agentDraft[f.key]}
                        onChange={(e) => setAgentDraft((prev) => ({ ...prev, [f.key]: Math.max(0, Number(e.target.value) || 0) }))}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/70">
              {overrideAgent.hasCustomTarget || overrideAgent.hasCustomKraTarget ? (
                <button type="button" disabled={savingSettings} onClick={() => handleSaveAgentOverride(true)} className="text-xs font-semibold text-rose-600 hover:underline">
                  Reset to defaults
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => setOverrideAgent(null)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  Cancel
                </button>
                <button type="button" disabled={savingSettings} onClick={() => handleSaveAgentOverride(false)} className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                  {savingSettings ? "Saving..." : "Save Targets"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
