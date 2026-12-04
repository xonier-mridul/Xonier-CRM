"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity, AlertTriangle, ArrowRight, ArrowUpRight, Award, Briefcase, Building2,
  CalendarCheck2, CheckCircle2, Clock, FileCheck2, Flame, ShieldCheck,
  PhoneCall, PhoneMissed, PhoneOutgoing, Sparkles, Target, TrendingUp, UserCheck, UsersRound,
} from "lucide-react";
import {
  engagementDotColors, formatDuration, formatReportDate, labels, metricValue, numericMetricValue,
  type BreakdownItem, type DrillDown, type Member, type Metric, type Reason, type RecentActivityItem, type Report,
} from "./report-types";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const selectClass = "min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

function pct(part: number, whole: number): string {
  if (!whole || whole <= 0) return "0%";
  return `${Math.min(100, Math.round((part / whole) * 100))}%`;
}

export function LeadEngagementPanels({
  engagement = [],
  stages = [],
  totalAssigned,
  memberId,
  memberName,
  onDrillDown,
}: {
  engagement?: BreakdownItem[];
  stages?: BreakdownItem[];
  totalAssigned: number;
  memberId?: string;
  memberName?: string;
  onDrillDown: (detail: DrillDown) => void;
}) {
  if (!engagement.length && !stages.length) return null;
  const engBase = Math.max(1, engagement.reduce((sum, item) => sum + item.count, 0) || totalAssigned);
  const stageBase = Math.max(1, stages.reduce((sum, item) => sum + item.count, 0) || totalAssigned);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className={`${panel} p-5 lg:col-span-2`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-white">Lead engagement status breakdown</h2>
            <p className={`${muted} mt-0.5`}>
              Current disposition across {totalAssigned.toLocaleString()} assigned {totalAssigned === 1 ? "lead" : "leads"}. Select any status to inspect records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onDrillDown({ metric: "leadsAssigned", member: memberId, name: memberName })}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/40"
          >
            All assigned leads <ArrowRight size={13} />
          </button>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {engagement.map((item) => {
            const share = item.count > 0 ? Math.max(4, Math.round((item.count / engBase) * 100)) : 0;
            const dot = engagementDotColors[item.key] ?? "bg-teal-500";
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  onDrillDown({
                    metric: "leadsAssigned",
                    member: memberId,
                    name: memberName,
                    engagementStatus: item.key,
                    subtitle: `Engagement: ${item.name}`,
                  })
                }
                className="group flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-left transition hover:border-teal-500/40 hover:bg-teal-50/40 focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-teal-600/40 dark:hover:bg-teal-950/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
                    {item.name}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {item.count.toLocaleString()}
                    <span className="text-[11px] font-normal text-slate-400">
                      ({pct(item.count, totalAssigned)})
                    </span>
                    <ArrowUpRight size={13} className="text-slate-400 opacity-0 transition group-hover:opacity-100 group-hover:text-teal-600" />
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                  <div className={`h-full rounded-full ${dot}`} style={{ width: `${share}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className={`${panel} p-5`}>
        <h2 className="font-semibold text-slate-900 dark:text-white">Lead pipeline stages</h2>
        <p className={`${muted} mt-0.5`}>Assigned leads grouped by current CRM stage.</p>
        <div className="mt-4 space-y-2.5">
          {stages.map((stage) => {
            const share = stage.count > 0 ? Math.max(4, Math.round((stage.count / stageBase) * 100)) : 0;
            return (
              <button
                key={stage.key}
                type="button"
                onClick={() =>
                  onDrillDown({
                    metric: "leadsAssigned",
                    member: memberId,
                    name: memberName,
                    leadStage: stage.key,
                    subtitle: `Stage: ${stage.name}`,
                  })
                }
                className="group block w-full rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-left transition hover:border-teal-500/40 hover:bg-teal-50/40 focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:bg-teal-950/20"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: stage.color || "#0d9488" }}
                    />
                    {stage.name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {stage.count.toLocaleString()}
                    <ArrowUpRight size={13} className="text-slate-400 opacity-0 transition group-hover:opacity-100 group-hover:text-teal-600" />
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${share}%`, backgroundColor: stage.color || "#0d9488" }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function HrDepartmentWorkspace({
  report,
  onOpenMetric,
  onSelectEmployee,
}: {
  report: Report;
  onOpenMetric: (metric: Metric) => void;
  onSelectEmployee: (memberId: string) => void;
}) {
  const hrMetrics = (["calls", "connectedCalls", "meetingsScheduled", "followUpsCompleted", "followUpsPending", "overdueFollowUps"] as Metric[])
    .filter((metric) => report.totals[metric] !== undefined);
  const realMembers = report.members.filter((item) => item.id !== "unassigned");

  return (
    <div className="space-y-5">
      <section className={`${panel} border-violet-200/80 bg-gradient-to-br from-violet-50/70 via-white to-cyan-50/40 p-5 sm:p-6 dark:border-violet-900/50 dark:from-violet-950/30 dark:via-slate-900 dark:to-slate-900`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-100/80 px-3 py-1 text-xs font-semibold text-violet-700 dark:border-violet-800 dark:bg-violet-900/40 dark:text-violet-300">
              <Sparkles size={13} /> Dedicated HR & Recruitment Scope
            </span>
            <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
              Zero-Clash People & Talent Analytics
            </h2>
            <p className={`${muted} mt-1`}>
              Sales deals, quotations, and commercial pipeline metrics are hidden for HR departments so hiring and people operations never clash with revenue numbers.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-violet-200/70 bg-white/90 p-4 dark:border-violet-800/40 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <UserCheck size={17} className="text-violet-600 dark:text-violet-400" /> Recnex ATS — Talent Acquisition
              </span>
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                Bridge Ready
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Connect your Recnex ATS workspace to pull Resumes Sourced, AI Screenings, L1/L2 Interviews Scheduled & Conducted, Candidate Feedbacks, Offers Released, and Joined vs Drop Reasons per recruiter.
            </p>
          </div>

          <div className="rounded-xl border border-cyan-200/70 bg-white/90 p-4 dark:border-cyan-800/40 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Building2 size={17} className="text-cyan-600 dark:text-cyan-400" /> HRJEE HRMS — People Operations
              </span>
              <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300">
                Bridge Ready
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Connect HRJEE HRMS to surface Active Headcount, Attendance & Leave Summary, Onboarding Documentation, Helpdesk SLA, and PMS/KPI Reviews alongside recruiter output.
            </p>
          </div>
        </div>
      </section>

      {hrMetrics.length > 0 && (
        <section className={`${panel} p-5`}>
          <h3 className="font-semibold text-slate-900 dark:text-white">CRM-logged HR interactions</h3>
          <p className={`${muted} mt-0.5`}>Calls, meetings, and follow-ups logged inside CRM by this HR team during the period.</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {hrMetrics.map((metric) => (
              <button
                key={metric}
                type="button"
                onClick={() => onOpenMetric(metric)}
                className="group flex flex-col items-start gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 text-left transition hover:border-violet-400 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {labels[metric]}
                  <ArrowUpRight size={13} className="text-slate-400 group-hover:text-violet-600" />
                </span>
                <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {metricValue(report.totals[metric], metric, report.currency)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className={`${panel} p-5`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">HR team roster ({realMembers.length})</h3>
            <p className={`${muted} mt-0.5`}>Members mapped to this HR department.</p>
          </div>
        </div>
        {realMembers.length > 0 ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {realMembers.map((member) => (
              <div key={member.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-sm font-bold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                    {member.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900 dark:text-white">{member.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {numericMetricValue(member.metrics, "calls", report.currency)} calls · {numericMetricValue(member.metrics, "meetingsScheduled", report.currency)} meetings
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectEmployee(member.id)}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Scorecard
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className={`${muted} mt-3`}>No team members are currently assigned to this HR department.</p>
        )}
      </section>
    </div>
  );
}

export default function EmployeeScorecard({
  report,
  selectedMemberId,
  onSelectMember,
  onDetail,
}: {
  report: Report;
  selectedMemberId?: string;
  onSelectMember: (memberId?: string) => void;
  onDetail: (detail: DrillDown) => void;
}) {
  const candidates = useMemo(() => {
    const named = report.members.filter((m) => m.id !== "unassigned");
    return named.length > 0 ? named : report.members;
  }, [report.members]);

  const [localId, setLocalId] = useState<string>("");
  const activeId = selectedMemberId || (candidates.some((c) => c.id === localId) ? localId : candidates[0]?.id);
  const member: Member | undefined = useMemo(
    () => report.members.find((m) => m.id === activeId) ?? candidates[0],
    [report.members, activeId, candidates],
  );

  if (!member) {
    return (
      <section className={`${panel} p-8 text-center`}>
        <UsersRound className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">No employee available for this selection</h2>
        <p className={`${muted} mt-1`}>Try choosing another department or resetting filters.</p>
      </section>
    );
  }

  const m = member.metrics;
  const currency = report.currency;
  const num = (key: Metric) => numericMetricValue(m, key, currency);
  const has = (key: Metric) => m[key] !== undefined || report.totals[key] !== undefined;

  const assigned = num("leadsAssigned");
  const newLeads = num("newLeads");
  const importedLeads = num("importedLeads");
  const calls = num("calls");
  const connected = num("connectedCalls");
  const talkSec = num("talkTimeSeconds");
  const avgTalkSec = connected > 0 ? Math.round(talkSec / connected) : 0;
  const followDone = num("followUpsCompleted");
  const followPending = num("followUpsPending");
  const followOverdue = num("overdueFollowUps");
  const meetings = num("meetingsScheduled");
  const demosSched = num("demosScheduled");
  const demosDone = num("demosConducted");
  const proposals = num("proposalsShared");
  const quotes = num("quotationsShared");
  const newCust = num("newCustomers");
  const wonDeals = num("wonDeals");
  const expectedClosures = num("expectedClosures");
  const openDeals = num("openDeals");
  const pastClose = num("pastCloseDate");
  const lostLeads = num("lostLeads");
  const lostDeals = num("lostDeals");
  const challenges = num("challenges");

  const openMetric = (metric: Metric) => {
    if (!has(metric)) return;
    onDetail({ metric, member: member.id, name: member.name });
  };

  const funnelSteps = [
    has("leadsAssigned") ? { key: "leadsAssigned" as Metric, label: "Leads Assigned", count: assigned, color: "bg-slate-600" } : null,
    has("connectedCalls") ? { key: "connectedCalls" as Metric, label: "Connected Calls", count: connected, color: "bg-blue-600" } : null,
    has("meetingsScheduled") ? { key: "meetingsScheduled" as Metric, label: "Meetings Scheduled", count: meetings, color: "bg-indigo-600" } : null,
    has("demosConducted") ? { key: "demosConducted" as Metric, label: "Demos Conducted", count: demosDone, color: "bg-cyan-600" } : null,
    has("proposalsShared") || has("quotationsShared")
      ? {
          key: (has("quotationsShared") ? "quotationsShared" : "proposalsShared") as Metric,
          label: "Proposals & Quotes",
          count: proposals + quotes,
          color: "bg-violet-600",
        }
      : null,
    has("wonDeals") ? { key: "wonDeals" as Metric, label: "Deals Won", count: wonDeals, color: "bg-emerald-600" } : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  const funnelMax = Math.max(1, ...funnelSteps.map((step) => step.count));

  const reasonKeys = (["lostLeads", "lostDeals", "challenges"] as const).filter((key) => has(key));

  // Actionable Coaching Flags & Strengths computed from real member performance
  const notReachedCount = (member.engagement ?? []).find((e) => e.key === "not_reached")?.count ?? 0;
  const connectRate = calls > 0 ? Math.round((connected / calls) * 100) : 0;
  const demoShowRate = demosSched > 0 ? Math.round((demosDone / demosSched) * 100) : 0;
  const notReachedRate = assigned > 0 ? Math.round((notReachedCount / assigned) * 100) : 0;

  type CoachingFlag = {
    id: string;
    tone: "danger" | "warning" | "positive";
    title: string;
    detail: string;
    actionLabel?: string;
    onAction?: () => void;
  };
  const coachingFlags: CoachingFlag[] = [];
  if (followOverdue > 0) {
    coachingFlags.push({
      id: "overdue-followups",
      tone: "danger",
      title: `${followOverdue} overdue follow-up${followOverdue === 1 ? "" : "s"}`,
      detail: "Pending follow-ups have passed their due date — review and clear backlog.",
      actionLabel: "Inspect overdue",
      onAction: () => openMetric("overdueFollowUps"),
    });
  }
  if (pastClose > 0) {
    coachingFlags.push({
      id: "past-close",
      tone: "warning",
      title: `${pastClose} deal${pastClose === 1 ? "" : "s"} past expected close`,
      detail: "Update close dates or log blockers to keep revenue forecast accurate.",
      actionLabel: "Review deals",
      onAction: () => openMetric("pastCloseDate"),
    });
  }
  if (calls >= 5 && connectRate < 25) {
    coachingFlags.push({
      id: "low-connect",
      tone: "warning",
      title: `Low call connect rate (${connectRate}%)`,
      detail: `${connected} of ${calls} calls connected — consider coaching on calling windows or lead quality.`,
      actionLabel: "Inspect calls",
      onAction: () => openMetric("calls"),
    });
  }
  if (assigned >= 5 && notReachedRate >= 55) {
    coachingFlags.push({
      id: "high-unreached",
      tone: "warning",
      title: `${notReachedRate}% assigned leads untouched / not reached`,
      detail: `${notReachedCount} of ${assigned} assigned leads are still in Not Reached status.`,
      actionLabel: "Open leads",
      onAction: () =>
        onDetail({
          metric: "leadsAssigned",
          member: member.id,
          name: member.name,
          engagementStatus: "not_reached",
          subtitle: "Engagement: Not reached",
        }),
    });
  }
  if (demosSched >= 2 && demoShowRate < 50) {
    coachingFlags.push({
      id: "demo-dropoff",
      tone: "warning",
      title: `Demo attendance at ${demoShowRate}%`,
      detail: `${demosDone} conducted out of ${demosSched} scheduled demos — tighten pre-demo reminders.`,
      actionLabel: "View demos",
      onAction: () => openMetric("demosScheduled"),
    });
  }
  if (calls >= 5 && connectRate >= 50) {
    coachingFlags.push({
      id: "strong-connect",
      tone: "positive",
      title: `Strong connect rate (${connectRate}%)`,
      detail: `${connected} connected calls${talkSec > 0 ? ` with ${formatDuration(talkSec)} total talk time` : ""}.`,
    });
  }
  if (followDone > 0 && followOverdue === 0) {
    coachingFlags.push({
      id: "clean-sla",
      tone: "positive",
      title: "100% follow-up SLA on track",
      detail: `${followDone} follow-up${followDone === 1 ? "" : "s"} completed with zero overdue reminders.`,
    });
  }
  if (wonDeals > 0) {
    coachingFlags.push({
      id: "closer",
      tone: "positive",
      title: `${wonDeals} deal${wonDeals === 1 ? "" : "s"} closed won`,
      detail: `${newCust > 0 ? `${newCust} new customer${newCust === 1 ? "" : "s"} · ` : ""}${metricValue(m.bookedRevenue, "bookedRevenue", currency)} booked.`,
      actionLabel: "View wins",
      onAction: () => openMetric("wonDeals"),
    });
  }

  const recentActivity: RecentActivityItem[] = member.recentActivity ?? [];
  const activityPaths: Record<RecentActivityItem["kind"], string> = {
    lead: "/leads/view",
    deal: "/deals/view",
    quotation: "/quotations/view",
    invoice: "/invoice/view",
    enquiry: "/enquiry/view",
    calendar: "/calender",
  };
  const metricPillTone: Partial<Record<Metric, string>> = {
    wonDeals: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    lostDeals: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
    lostLeads: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
    demosConducted: "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300",
    calls: "bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300",
    meetingsScheduled: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
    followUpsCompleted: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    challenges: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  };

  return (
    <div className="space-y-5">
      {/* Employee Header & Switcher */}
      <section className={`${panel} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-lg font-bold text-white shadow-sm">
              {member.name
                .split(" ")
                .map((part) => part[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-bold text-slate-900 dark:text-white">{member.name}</h2>
                {member.id !== "unassigned" && (
                  <Link
                    href={`/users/${member.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    Profile <ArrowUpRight size={12} />
                  </Link>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {member.departments && member.departments.length > 0 ? (
                  member.departments.map((dept) => (
                    <span
                      key={dept.id}
                      className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                    >
                      {dept.name}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-400">Individual Performance Report</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {candidates.length > 1 && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Employee:</span>
                <select
                  className={selectClass}
                  value={member.id}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLocalId(next);
                    if (selectedMemberId) onSelectMember(next);
                  }}
                >
                  {candidates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {/* HRJEE Attendance & Capacity Slot (Milestone 2 Plug-in Bar) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span className="inline-flex items-center gap-2 font-medium">
            <Building2 size={14} className="text-teal-600 dark:text-teal-400" />
            <span>
              <strong className="text-slate-800 dark:text-slate-200">HRJEE Capacity & Attendance Context:</strong> Connect HRJEE HRMS to enrich this scorecard with Present Days, Approved Leaves, Calls/Present Day & PMS KPI Sync.
            </span>
          </span>
          <span className="rounded-full bg-slate-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Standalone CRM Mode
          </span>
        </div>
      </section>

      {/* Primary Individual KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {has("calls") && (
          <button type="button" onClick={() => openMetric("calls")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><PhoneCall size={14} className="text-teal-600" /> Total Calls Made</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{calls.toLocaleString()}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {connected.toLocaleString()} connected ({pct(connected, calls)})
              {talkSec > 0 ? ` · ${formatDuration(talkSec)} talk${avgTalkSec > 0 ? ` (avg ${formatDuration(avgTalkSec)})` : ""}` : ""}
            </span>
          </button>
        )}

        {has("leadsAssigned") && (
          <button type="button" onClick={() => openMetric("leadsAssigned")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><Target size={14} className="text-blue-600" /> Leads Assigned & Created</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{assigned.toLocaleString()}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {newLeads.toLocaleString()} self/new · {importedLeads.toLocaleString()} imported
            </span>
          </button>
        )}

        {has("followUpsCompleted") && (
          <button type="button" onClick={() => openMetric(followPending > 0 && followDone === 0 ? "followUpsPending" : "followUpsCompleted")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><Clock size={14} className="text-amber-600" /> Follow-ups (Done vs Pending)</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{followDone.toLocaleString()}</span>
              <span className="text-xs font-medium text-slate-500">completed</span>
            </div>
            <span className={`text-xs ${followOverdue > 0 ? "font-semibold text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"}`}>
              {followPending.toLocaleString()} pending {followOverdue > 0 ? `(${followOverdue.toLocaleString()} overdue)` : ""}
            </span>
          </button>
        )}

        {(has("demosConducted") || has("meetingsScheduled")) && (
          <button type="button" onClick={() => openMetric(has("demosConducted") ? "demosConducted" : "meetingsScheduled")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><CalendarCheck2 size={14} className="text-violet-600" /> Demos & Meetings</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {has("demosConducted") ? `${demosDone} / ${demosSched}` : meetings.toLocaleString()}
              </span>
              {has("demosConducted") && <span className="text-xs text-slate-500">demos conducted</span>}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {meetings.toLocaleString()} meetings scheduled {demosSched > 0 ? `· ${pct(demosDone, demosSched)} demo attendance` : ""}
            </span>
          </button>
        )}

        {(has("proposalsShared") || has("quotationsShared")) && (
          <button type="button" onClick={() => openMetric(quotes >= proposals && has("quotationsShared") ? "quotationsShared" : "proposalsShared")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><FileCheck2 size={14} className="text-indigo-600" /> Proposals & Quotations</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{(proposals + quotes).toLocaleString()}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {proposals.toLocaleString()} proposals · {quotes.toLocaleString()} quotations shared
            </span>
          </button>
        )}

        {has("wonDeals") && (
          <button type="button" onClick={() => openMetric("wonDeals")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><Award size={14} className="text-emerald-600" /> Customers & Closed Wins</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{wonDeals.toLocaleString()} won</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {newCust.toLocaleString()} new customers · {lostDeals.toLocaleString()} lost deals
            </span>
          </button>
        )}

        {has("bookedRevenue") && (
          <button type="button" onClick={() => openMetric("bookedRevenue")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><TrendingUp size={14} className="text-emerald-600" /> Revenue Generated</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metricValue(m.bookedRevenue, "bookedRevenue", currency)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Booked value on closed-won deals
            </span>
          </button>
        )}

        {has("expectedClosures") && (
          <button type="button" onClick={() => openMetric("openDeals")} className={`${panel} group flex flex-col items-start gap-2 p-4 text-left transition hover:border-teal-500/60`}>
            <span className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><Briefcase size={14} className="text-cyan-600" /> Expected & Pending Deals</span>
              <ArrowUpRight size={14} className="text-slate-400 group-hover:text-teal-600" />
            </span>
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {expectedClosures.toLocaleString()} <span className="text-sm font-medium text-slate-500">/ {openDeals.toLocaleString()} open</span>
            </span>
            <span className={`text-xs ${pastClose > 0 ? "font-semibold text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}>
              Pipeline: {metricValue(m.openValue, "openValue", currency)} {pastClose > 0 ? `· ${pastClose} past close` : ""}
            </span>
          </button>
        )}
      </div>

      {/* Coaching Flags & Performance Signals */}
      {coachingFlags.length > 0 && (
        <section className={`${panel} p-5`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                <ShieldCheck size={16} className="text-teal-600 dark:text-teal-400" />
                Coaching signals & highlights
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automated performance flags based on {member.name}&apos;s live CRM activity in this period.
              </p>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {coachingFlags.map((flag) => {
              const cardStyle =
                flag.tone === "danger"
                  ? "border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/25"
                  : flag.tone === "warning"
                    ? "border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/25"
                    : "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25";
              const iconColor =
                flag.tone === "danger"
                  ? "text-rose-600 dark:text-rose-400"
                  : flag.tone === "warning"
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400";
              return (
                <div key={flag.id} className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 ${cardStyle}`}>
                  <div className="flex items-start gap-2.5">
                    {flag.tone === "positive" ? (
                      <CheckCircle2 size={16} className={`mt-0.5 shrink-0 ${iconColor}`} />
                    ) : (
                      <AlertTriangle size={16} className={`mt-0.5 shrink-0 ${iconColor}`} />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{flag.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{flag.detail}</p>
                    </div>
                  </div>
                  {flag.actionLabel && flag.onAction && (
                    <button
                      type="button"
                      onClick={flag.onAction}
                      className="inline-flex items-center gap-1 self-start text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                    >
                      {flag.actionLabel} <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Individual Conversion Funnel + Actionable Follow-up Strip */}
      {funnelSteps.length > 1 && (
        <section className={`${panel} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Individual conversion funnel</h3>
              <p className={`${muted} mt-0.5`}>Progression from assigned leads through calls, demos, proposals, and closed deals.</p>
            </div>
            {wonDeals > 0 && assigned > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 size={13} /> Lead-to-Win: {pct(wonDeals, assigned)}
              </span>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {funnelSteps.map((step, idx) => {
              const prev = idx > 0 ? funnelSteps[idx - 1].count : step.count;
              const width = step.count > 0 ? Math.max(8, Math.round((step.count / funnelMax) * 100)) : 0;
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => openMetric(step.key)}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-left transition hover:border-teal-400 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span className="truncate">{step.label}</span>
                    {idx > 0 && prev > 0 && (
                      <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {pct(step.count, prev)}
                      </span>
                    )}
                  </div>
                  <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {step.count.toLocaleString()}
                  </span>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div className={`h-full rounded-full ${step.color}`} style={{ width: `${width}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Employee's Lead Engagement & Pipeline Stages */}
      {has("leadsAssigned") && (
        <LeadEngagementPanels
          engagement={member.engagement}
          stages={member.stages}
          totalAssigned={assigned}
          memberId={member.id}
          memberName={member.name}
          onDrillDown={onDetail}
        />
      )}

      {/* Employee's Challenges, Lost Leads & Lost Deals Reasons */}
      {reasonKeys.length > 0 && (
        <div className="grid gap-4 md:grid-cols-3">
          {reasonKeys.map((metric) => {
            const count = metric === "lostLeads" ? lostLeads : metric === "lostDeals" ? lostDeals : challenges;
            const reasons: Reason[] = member.reasons?.[metric] ?? [];
            return (
              <section key={metric} className={`${panel} p-5`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    {metric === "challenges" ? <AlertTriangle size={15} className="text-amber-500" /> : <Flame size={15} className="text-rose-500" />}
                    {labels[metric]} ({count.toLocaleString()})
                  </h3>
                  <button
                    type="button"
                    onClick={() => openMetric(metric)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                  >
                    Records <ArrowRight size={12} />
                  </button>
                </div>
                {reasons.length > 0 ? (
                  <ul className="mt-4 space-y-2.5">
                    {reasons.map((reason) => (
                      <li key={reason.name}>
                        <div className="mb-1 flex justify-between gap-2 text-xs">
                          <span className="break-words font-medium text-slate-700 dark:text-slate-200">{reason.name}</span>
                          <span className="font-bold tabular-nums text-slate-900 dark:text-white">{reason.count}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-rose-500"
                            style={{ width: `${Math.min(100, Math.round((reason.count / Math.max(1, count)) * 100))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={`${muted} mt-4 text-xs`}>No {labels[metric].toLowerCase()} recorded for {member.name} in this period.</p>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Recent Activity Timeline */}
      <section className={`${panel} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
              <Activity size={16} className="text-teal-600 dark:text-teal-400" />
              Recent CRM activity timeline
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Latest recorded calls, meetings, demos, follow-ups, quotes, and deal outcomes for {member.name}.
            </p>
          </div>
          {recentActivity.length > 0 && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Latest {recentActivity.length}
            </span>
          )}
        </div>
        {recentActivity.length > 0 ? (
          <ol className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {recentActivity.map((item, idx) => {
              const href = item.kind === "calendar" ? activityPaths.calendar : `${activityPaths[item.kind]}/${item.id}`;
              const pill = metricPillTone[item.metric] ?? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
              const dateText = formatReportDate(item.at.slice(0, 10), { timeZone: "UTC" });
              const timeText = new Date(item.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
              const isCall = item.metric === "calls";
              const isConn = Boolean(item.connected || (item.durationSec ?? 0) > 0);
              const callDurText =
                isCall && item.durationSec !== undefined && item.durationSec !== null
                  ? item.durationSec >= 60
                    ? `${Math.floor(item.durationSec / 60)}m ${String(item.durationSec % 60).padStart(2, "0")}s`
                    : `${item.durationSec}s`
                  : null;
              const fuDate = item.followUpAt
                ? `${formatReportDate(item.followUpAt.slice(0, 10), { timeZone: "UTC" })}, ${new Date(item.followUpAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
                : null;
              return (
                <li key={`${item.metric}:${item.id}:${idx}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {isCall && (
                      <span
                        className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ring-1 ring-inset ${
                          isConn
                            ? "bg-emerald-50 text-emerald-600 ring-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60"
                            : "bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"
                        }`}
                      >
                        {isConn ? <PhoneOutgoing size={13} /> : <PhoneMissed size={13} />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${pill}`}>
                          {isCall && <PhoneCall size={10} />}
                          {isCall ? (isConn ? "Call connected" : "Call attempted") : labels[item.metric]}
                        </span>
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 truncate text-[13px] font-semibold text-slate-900 hover:text-teal-700 hover:underline dark:text-white dark:hover:text-teal-300"
                        >
                          <span className="truncate">{item.title}</span>
                          <ArrowUpRight size={13} className="shrink-0 text-slate-400" />
                        </Link>
                        {callDurText && (
                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                            (item.durationSec ?? 0) > 0
                              ? "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200/70 dark:bg-teal-950/50 dark:text-teal-300"
                              : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                          }`}>
                            <Clock size={10} /> {callDurText}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {(item.label || item.reason || item.status) && (
                          <span className="truncate">
                            {[item.label, item.reason, item.status?.replaceAll("_", " ")].filter(Boolean).join(" · ")}
                          </span>
                        )}
                        {fuDate && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200/70 dark:bg-amber-950/40 dark:text-amber-300">
                            <Clock size={10} /> Follow-up: {fuDate}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <time className="shrink-0 text-xs tabular-nums text-slate-400">
                    {dateText} · {timeText}
                  </time>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={`${muted} mt-4 text-xs`}>
            No timestamped CRM activity recorded for {member.name} in this period.
          </p>
        )}
      </section>
    </div>
  );
}
