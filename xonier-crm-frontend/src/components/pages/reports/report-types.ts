export const labels = {
  leadsAssigned: "Leads assigned",
  calls: "Total calls",
  connectedCalls: "Connected calls",
  talkTimeSeconds: "Talk time",
  newLeads: "New leads generated",
  importedLeads: "Imported leads",
  meetingsScheduled: "Meetings scheduled",
  followUpsCompleted: "Follow-ups completed",
  followUpsPending: "Follow-ups pending",
  overdueFollowUps: "Overdue follow-ups",
  demosScheduled: "Demos scheduled",
  demosConducted: "Demos conducted",
  proposalsShared: "Proposals shared",
  quotationsShared: "Quotations shared",
  newCustomers: "New customers acquired",
  wonDeals: "Won deals",
  bookedRevenue: "Booked revenue",
  unlinkedWins: "Wins missing a customer link",
  legacyWonValue: "Historical won deal value",
  unvaluedWins: "Wins missing a booked value",
  expectedClosures: "Expected closures",
  openDeals: "Open deals",
  openValue: "Open pipeline value",
  weightedValue: "Weighted forecast",
  unweightedDeals: "Expected deals missing probability",
  undatedDeals: "Open deals without close date",
  pastCloseDate: "Deals past expected close",
  lostLeads: "Lost leads",
  lostDeals: "Lost deals",
  challenges: "Logged challenges",
};

export type Metric = keyof typeof labels;
export type Money = Record<string, number>;
export type Metrics = Partial<Record<Metric, number | Money>>;
export type Option = { id: string; name: string };
export type ReportArchetype = "all_commercial" | "sales" | "marketing" | "support" | "hr" | "other";
export type BreakdownItem = { key: string; name: string; count: number; color?: string | null };
export type MemberDepartment = { id: string; name: string; departmentType: string };
export type Reason = { name: string; count: number };

export type RecentActivityItem = {
  id: string;
  kind: "lead" | "deal" | "quotation" | "invoice" | "enquiry" | "calendar";
  metric: Metric;
  title: string;
  at: string;
  label?: string | null;
  status?: string | null;
  reason?: string | null;
  durationSec?: number | null;
  followUpAt?: string | null;
  connected?: boolean | null;
};

export type Member = Option & {
  metrics: Metrics;
  departments?: MemberDepartment[];
  engagement?: BreakdownItem[];
  stages?: BreakdownItem[];
  reasons?: Partial<Record<"lostLeads" | "lostDeals" | "challenges", Reason[]>>;
  recentActivity?: RecentActivityItem[];
};

export type DrillDown = {
  metric: Metric;
  member?: string;
  name?: string;
  engagementStatus?: string;
  leadStage?: string;
  subtitle?: string;
};

export type ReportRow = {
  id: string;
  kind: "lead" | "deal" | "quotation" | "invoice" | "enquiry" | "calendar";
  title: string;
  member: string;
  at: string | null;
  amount: number | null;
  reason: string | null;
  label: string | null;
  status: string | null;
  currency: string | null;
  durationSec?: number | null;
  followUpAt?: string | null;
  connected?: boolean | null;
};
export type ReportDetail = { rows: ReportRow[]; total: number; page: number };
export type TeamOption = { id: string; name: string; departmentId: string };
export type MetricDelta = {
  current: number;
  previous: number;
  diff: number;
  pct: number;
  direction: "up" | "down" | "flat";
};
export type PreviousPeriod = { start: string; end: string; days: number };
export type DepartmentRates = {
  connectRatePct: number;
  conversionRatePct: number;
  demoShowRatePct: number;
  avgCallsPerActiveMember: number;
  overdueRatePct: number;
};
export type DepartmentSummary = {
  id: string;
  name: string;
  departmentType: string;
  memberCount: number;
  activeMemberCount: number;
  rates?: DepartmentRates;
  metrics: Metrics;
};
export type ReportScope = {
  departments: Option[];
  departmentTypes?: Record<string, string>;
  activeArchetype?: ReportArchetype;
  memberOptions: Option[];
  unassignedMembers?: Option[];
  teamOptions?: TeamOption[];
  excludedNonCommercialCount?: number;
  start: string | null;
  end: string | null;
  today: string;
  timezone: string;
  currency: string;
  campaignAvailable: boolean;
};
export type CallWindowStats = {
  calls: number;
  connectedCalls: number;
  talkTimeSeconds: number;
  zeroDurationCalls: number;
  meaningfulCalls: number;
};

export type CallProductivityFlag = "low_talk" | "healthy" | "moderate" | "no_calls";

export type CallSelectedStats = CallWindowStats & {
  verifiedTalkCalls: number;
  shortCalls: number;
  longestCallSec: number;
  avgDurationAllSec: number;
  avgDurationConnectedSec: number;
  productivityFlag: CallProductivityFlag;
};

export type AgentCallProductivity = {
  id: string;
  name: string;
  departments: MemberDepartment[];
  daily: CallWindowStats;
  weekly: CallWindowStats;
  monthly: CallWindowStats;
  selected: CallSelectedStats;
};

export type CallProductivityReport = {
  windows: {
    daily: { start: string; end: string };
    weekly: { start: string; end: string };
    monthly: { start: string; end: string };
  };
  totals: {
    daily: CallWindowStats;
    weekly: CallWindowStats;
    monthly: CallWindowStats;
    selected: CallSelectedStats;
  };
  lowTalkAgentCount: number;
  agents: AgentCallProductivity[];
};

export type Report = ReportScope & {
  totals: Metrics;
  engagement?: BreakdownItem[];
  stages?: BreakdownItem[];
  members: Member[];
  departmentSummary?: DepartmentSummary[];
  callProductivity?: CallProductivityReport | null;
  previousPeriod?: PreviousPeriod | null;
  previousTotals?: Metrics | null;
  deltas?: Partial<Record<Metric, MetricDelta>> | null;
  trendInterval: "day" | "week" | "month";
  trend: Array<{ date: string; calls?: number; talkTimeSeconds?: number; newLeads?: number; wonDeals?: number }>;
  forecast: Array<{ month: string; expectedClosures: number; weightedValue?: number }>;
  reasons: Partial<Record<"lostLeads" | "lostDeals" | "challenges", Reason[]>>;
  detail: ReportDetail | null;
};
export type ReportFilters = { department?: string; member?: string; start?: string; end?: string };

export const moneyMetrics = new Set<Metric>(["bookedRevenue", "legacyWonValue", "openValue", "weightedValue"]);

export const archetypeLabels: Record<string, { title: string; badge: string; description: string }> = {
  all_commercial: {
    title: "All Commercial Departments",
    badge: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
    description: "Aggregates Sales, Marketing & Support teams. Development & HR are kept separate to prevent metric clashes.",
  },
  sales: {
    title: "Sales & Revenue Lens",
    badge: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
    description: "End-to-end commercial funnel: outreach, lead engagement, HRJEE/product demos, proposals, deals & booked revenue.",
  },
  marketing: {
    title: "Marketing & Pre-Sales Lens",
    badge: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
    description: "Focused on lead generation, assignments, calls, engagement outcomes & demo scheduling without closing-deal clutter.",
  },
  support: {
    title: "Support & Account Lens",
    badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
    description: "Customer calls, scheduled meetings, follow-up SLA health, quotations & logged challenges.",
  },
  hr: {
    title: "HR & Recruitment Lens",
    badge: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
    description: "Dedicated People & Talent workspace isolated from Sales deals — ready for Recnex ATS & HRJEE HRMS sync.",
  },
  other: {
    title: "General Department Lens",
    badge: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    description: "Standard CRM activity & pipeline tracking.",
  },
};

export const engagementDotColors: Record<string, string> = {
  interested: "bg-emerald-500",
  meeting_scheduled: "bg-violet-500",
  meeting_completed: "bg-teal-500",
  connected: "bg-blue-500",
  follow_up: "bg-cyan-500",
  call_back: "bg-amber-500",
  not_reached: "bg-slate-400",
  not_connected: "bg-slate-300",
  not_interested: "bg-rose-500",
  wrong_number: "bg-orange-500",
};

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total === 0) return "0m";
  if (total < 60) return `${total}s`;
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  return `${mins}m`;
}

export function formatExactDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total === 0) return "0s";
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

export function metricValue(value: Metrics[Metric], metric: Metric, currency: string): string {
  if (value === undefined) return "—";
  if (metric === "talkTimeSeconds" && typeof value === "number") return formatDuration(value);
  if (typeof value === "number") return value.toLocaleString();
  const entries = Object.entries(value).sort(([first], [second]) => first.localeCompare(second));
  if (entries.length) return entries.map(([code, amount]) => formatMoney(amount, code)).join(" · ");
  return metric === "bookedRevenue" ? "—" : formatMoney(0, currency);
}

export function numericMetricValue(metrics: Metrics, metric: Metric, currency: string): number {
  const value = metrics[metric];
  if (typeof value === "number") return value;
  if (value && typeof value === "object") {
    if (typeof value[currency] === "number") return value[currency];
    return Object.values(value).reduce((sum, amount) => sum + (typeof amount === "number" ? amount : 0), 0);
  }
  return 0;
}

export function formatReportDate(value: string, options?: Intl.DateTimeFormatOptions) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...options });
}

export function dateLabel(value: string) {
  return formatReportDate(value, { timeZone: "UTC" });
}

export function dateRangeLabel(start?: string | null, end?: string | null) {
  if (!start || !end) return "All time";
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  return `${dateLabel(start)}${startYear !== endYear ? `, ${startYear}` : ""} – ${dateLabel(end)}, ${endYear}`;
}
