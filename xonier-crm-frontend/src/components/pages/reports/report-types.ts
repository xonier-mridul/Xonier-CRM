export const labels = {
  calls: "Total calls",
  connectedCalls: "Connected calls",
  newLeads: "New leads generated",
  importedLeads: "Imported leads",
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
export type Member = Option & { metrics: Metrics };
export type Reason = { name: string; count: number };
export type ReportRow = {
  id: string;
  kind: "lead" | "deal" | "quotation" | "invoice" | "enquiry";
  title: string;
  member: string;
  at: string | null;
  amount: number | null;
  reason: string | null;
  label: string | null;
  status: string | null;
  currency: string | null;
};
export type ReportDetail = { rows: ReportRow[]; total: number; page: number };
export type ReportScope = {
  departments: Option[];
  memberOptions: Option[];
  start: string | null;
  end: string | null;
  today: string;
  timezone: string;
  currency: string;
  campaignAvailable: boolean;
};
export type Report = ReportScope & {
  totals: Metrics;
  members: Member[];
  trendInterval: "day" | "week" | "month";
  trend: Array<{ date: string; calls?: number; newLeads?: number; wonDeals?: number }>;
  forecast: Array<{ month: string; expectedClosures: number; weightedValue?: number }>;
  reasons: Partial<Record<"lostLeads" | "lostDeals" | "challenges", Reason[]>>;
  detail: ReportDetail | null;
};
export type ReportFilters = { department?: string; member?: string; start?: string; end?: string };

export const moneyMetrics = new Set<Metric>(["bookedRevenue", "legacyWonValue", "openValue", "weightedValue"]);

export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

export function metricValue(value: Metrics[Metric], metric: Metric, currency: string): string {
  if (value === undefined) return "—";
  if (typeof value === "number") return value.toLocaleString();
  const entries = Object.entries(value).sort(([first], [second]) => first.localeCompare(second));
  if (entries.length) return entries.map(([code, amount]) => formatMoney(amount, code)).join(" · ");
  return metric === "bookedRevenue" ? "—" : formatMoney(0, currency);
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
