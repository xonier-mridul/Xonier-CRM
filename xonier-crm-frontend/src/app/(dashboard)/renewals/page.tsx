"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, BarChart3, CalendarClock, CheckCircle2, DollarSign, Download, FileCheck2,
  LoaderCircle, PauseCircle, Plus, Receipt, RefreshCw, Repeat, Search,
  TrendingUp, X, XCircle,
} from "lucide-react";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { toast } from "react-toastify";

interface BillingEntry {
  entryId: string;
  billedAt: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  invoiceRef: string;
  status: string;
}

interface ClientSubscription {
  id: string;
  subscriptionNumber: string;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  planName: string;
  contractId?: string | null;
  currency: string;
  billingCycle: string;
  recurringAmount: number;
  mrr: number;
  arr: number;
  tcv: number;
  termMonths: number;
  startDate: string;
  nextBillingDate: string;
  endDate: string;
  daysToRenewal: number | null;
  autoRenew: boolean;
  renewalNoticeDays: number;
  status: string;
  churnReason?: string | null;
  billingHistory: BillingEntry[];
}

interface Metrics {
  totalCount: number;
  activeCount: number;
  churnedCount: number;
  multiYearCount: number;
  mrr: number;
  arr: number;
  tcv: number;
  expansionMrr?: number;
  contractionMrr?: number;
  churnedMrr: number;
  logoChurnRate: number;
  revenueRetentionRate: number;
  nrr?: number;
  renewalsDue30d: number;
  renewalsDue90d: number;
  renewalValue90d: number;
  churnByReason?: Array<{ reason: string; count: number; lostMrr: number }>;
  monthlyForecast?: Array<{ month: string; label: string; projectedMrr: number }>;
}

interface SignedContractOption {
  id: string;
  contractNumber: string;
  title: string;
  counterpartyName: string;
  contractValue: number;
  currency: string;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  active: { label: "Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  renewal_due: { label: "Renewal Due", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  paused: { label: "Paused", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  cancelled: { label: "Churned", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  expired: { label: "Expired", cls: "bg-red-50 text-red-700 border-red-200" },
};

const CYCLE_LABEL: Record<string, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  semi_annual: "Semi-Annual",
  annual: "Annual",
  multi_year: "Multi-Year (Annual Bill)",
};

export default function SubscriptionsRenewalsPage() {
  const [items, setItems] = useState<ClientSubscription[]>([]);
  const [metrics, setMetrics] = useState<Metrics>({
    totalCount: 0, activeCount: 0, churnedCount: 0, multiYearCount: 0,
    mrr: 0, arr: 0, tcv: 0, churnedMrr: 0,
    logoChurnRate: 0, revenueRetentionRate: 100,
    renewalsDue30d: 0, renewalsDue90d: 0, renewalValue90d: 0,
  });
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState("all");
  const [search, setSearch] = useState("");

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contracts, setContracts] = useState<SignedContractOption[]>([]);
  const [form, setForm] = useState({
    clientName: "",
    clientCompany: "",
    clientEmail: "",
    planName: "",
    currency: "USD",
    billingCycle: "multi_year",
    recurringAmount: 12000,
    termMonths: 60,
    startDate: new Date().toISOString().slice(0, 10),
    autoRenew: true,
    renewalNoticeDays: 60,
  });

  // Action modals
  const [renewTarget, setRenewTarget] = useState<ClientSubscription | null>(null);
  const [renewForm, setRenewForm] = useState({ termMonths: 12, recurringAmount: 0 });
  const [churnTarget, setChurnTarget] = useState<ClientSubscription | null>(null);
  const [churnReason, setChurnReason] = useState("Budget cut");
  const [historyTarget, setHistoryTarget] = useState<ClientSubscription | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {};
      if (statusTab === "renewals_90") {
        params.renewalWindowDays = 90;
      } else if (!["all", "analytics"].includes(statusTab)) {
        params.status = statusTab;
      }
      if (search.trim()) params.search = search.trim();
      const res = await api.get("/client-subscriptions", { params });
      setItems(res.data?.data?.subscriptions ?? []);
      if (res.data?.data?.metrics) setMetrics(res.data.data.metrics);
    } catch {
      toast.error("Failed to load subscriptions");
    } finally {
      setLoading(false);
    }
  }, [statusTab, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function openCreateModal() {
    setShowCreate(true);
    try {
      const res = await api.get("/contracts", { params: { status: "signed" } });
      setContracts(res.data?.data?.contracts ?? []);
    } catch {
      setContracts([]);
    }
  }

  async function handleImportContract(contractId: string) {
    if (!contractId) return;
    setSaving(true);
    try {
      await api.post(`/client-subscriptions/from-contract/${contractId}`);
      toast.success("Subscription created from signed contract!");
      setShowCreate(false);
      await loadData();
    } catch {
      toast.error("Could not import contract");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post("/client-subscriptions", {
        ...form,
        recurringAmount: Number(form.recurringAmount) || 0,
        termMonths: Number(form.termMonths) || 12,
        renewalNoticeDays: Number(form.renewalNoticeDays) || 30,
      });
      toast.success("Recurring subscription created!");
      setShowCreate(false);
      setForm((p) => ({ ...p, clientName: "", clientCompany: "", clientEmail: "", planName: "" }));
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Failed to create subscription");
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordBilling(sub: ClientSubscription) {
    try {
      await api.post(`/client-subscriptions/${sub.id}/bill`, { status: "invoiced" });
      toast.success(`Billing cycle recorded for ${sub.subscriptionNumber}`);
      await loadData();
    } catch {
      toast.error("Could not record billing cycle");
    }
  }

  async function handleRenew(e: React.FormEvent) {
    e.preventDefault();
    if (!renewTarget) return;
    try {
      await api.post(`/client-subscriptions/${renewTarget.id}/renew`, {
        termMonths: Number(renewForm.termMonths) || 12,
        recurringAmount: Number(renewForm.recurringAmount) || renewTarget.recurringAmount,
      });
      toast.success("Subscription renewed!");
      setRenewTarget(null);
      await loadData();
    } catch {
      toast.error("Renewal failed");
    }
  }

  async function handleChurn(e: React.FormEvent) {
    e.preventDefault();
    if (!churnTarget) return;
    try {
      await api.patch(`/client-subscriptions/${churnTarget.id}/status`, {
        status: "cancelled",
        churnReason,
      });
      toast.success("Subscription marked as churned");
      setChurnTarget(null);
      await loadData();
    } catch {
      toast.error("Could not update status");
    }
  }

  async function handleTogglePause(sub: ClientSubscription) {
    const next = sub.status === "paused" ? "active" : "paused";
    try {
      await api.patch(`/client-subscriptions/${sub.id}/status`, { status: next });
      toast.success(next === "active" ? "Subscription resumed" : "Subscription paused");
      await loadData();
    } catch {
      toast.error("Could not update status");
    }
  }

  async function handleExportCsv() {
    try {
      const res = await api.get("/client-subscriptions/export/csv", { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "subscriptions-renewals.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Could not export CSV");
    }
  }

  return (
    <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Subscriptions & Renewals"
        description="Recurring billing, 1–5 year contract tracking, renewal reminders, and investor MRR / ARR / NRR / churn metrics."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700"
            >
              <Plus size={14} /> New Subscription
            </button>
          </div>
        }
      />

      {/* Investor Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>MRR</span>
            <DollarSign size={14} className="text-teal-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            ${metrics.mrr.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">{metrics.activeCount} active plans</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-teal-600">
            <span>ARR</span>
            <TrendingUp size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
            ${metrics.arr.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Annualized run rate</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-600">
            <span>Multi-Year TCV</span>
            <Repeat size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            ${metrics.tcv.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">{metrics.multiYearCount} multi-year (2–5 yr)</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-600">
            <span>Renewals (90d)</span>
            <CalendarClock size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {metrics.renewalsDue90d}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {metrics.renewalsDue30d} due in 30d · ${metrics.renewalValue90d.toLocaleString()} ARR
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-rose-600">
            <span>NRR / Churn</span>
            <AlertTriangle size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.nrr ?? metrics.revenueRetentionRate}%
          </p>
          <p className="mt-0.5 text-[11px] text-rose-600">
            Logo churn: {metrics.logoChurnRate}% ({metrics.churnedCount} lost)
          </p>
        </div>
      </div>

      {/* Filter Bar + Table */}
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: `All (${metrics.totalCount})` },
              { id: "active", label: "Active" },
              { id: "renewals_90", label: `Upcoming Renewals (${metrics.renewalsDue90d})` },
              { id: "renewal_due", label: "Renewal Due" },
              { id: "cancelled", label: `Churned (${metrics.churnedCount})` },
              { id: "analytics", label: "Investor Analytics" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusTab === t.id
                    ? "bg-teal-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <label className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client or plan..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading subscriptions...
          </div>
        ) : statusTab === "analytics" ? (
          <div className="space-y-6 p-5">
            <div className="grid gap-4 lg:grid-cols-3">
              {/* 12-Month Projected MRR Bar Chart */}
              <div className="rounded-xl border border-slate-200 p-4 lg:col-span-2 dark:border-slate-800">
                <h3 className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  <BarChart3 size={14} className="text-teal-600" /> 12-Month Projected Recurring Revenue (MRR)
                </h3>
                <div className="flex h-44 items-end gap-2">
                  {(metrics.monthlyForecast || []).map((m) => {
                    const maxVal = Math.max(1, ...(metrics.monthlyForecast || []).map((x) => x.projectedMrr));
                    const hPct = Math.max(6, Math.round((m.projectedMrr / maxVal) * 100));
                    return (
                      <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                        <span className="text-[10px] font-semibold tabular-nums text-slate-500">
                          ${Math.round(m.projectedMrr / 1000)}k
                        </span>
                        <div className="w-full rounded-t-md bg-teal-500/85 transition hover:bg-teal-600" style={{ height: `${hPct}%` }} />
                        <span className="text-[10px] text-slate-500">{m.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* MRR Waterfall + Churn Reasons */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                  <h3 className="mb-3 font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">MRR Movement</h3>
                  <div className="space-y-2 tabular-nums">
                    <div className="flex justify-between"><span>Active MRR</span><span className="font-bold">${metrics.mrr.toLocaleString()}</span></div>
                    <div className="flex justify-between text-emerald-600"><span>+ Expansion MRR</span><span className="font-bold">+${(metrics.expansionMrr || 0).toLocaleString()}</span></div>
                    <div className="flex justify-between text-amber-600"><span>− Contraction MRR</span><span className="font-bold">-${(metrics.contractionMrr || 0).toLocaleString()}</span></div>
                    <div className="flex justify-between text-rose-600"><span>− Churned MRR</span><span className="font-bold">-${metrics.churnedMrr.toLocaleString()}</span></div>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                  <h3 className="mb-3 font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">Churn by Reason</h3>
                  {(metrics.churnByReason || []).length === 0 ? (
                    <p className="text-slate-400">No churn recorded.</p>
                  ) : (
                    <div className="space-y-2">
                      {(metrics.churnByReason || []).map((c) => (
                        <div key={c.reason} className="flex items-center justify-between">
                          <span>{c.reason} ({c.count})</span>
                          <span className="font-semibold text-rose-600">-${c.lostMrr.toLocaleString()}/mo</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center">
            <Repeat className="mx-auto mb-2 h-9 w-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No recurring subscriptions yet</p>
            <p className="mt-1 text-xs text-slate-500">Add a monthly, annual, or 5-year contract — or import directly from Signed Contracts.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
                <tr>
                  <th className="px-5 py-3">Client / Plan</th>
                  <th className="px-4 py-3">Term &amp; Cycle</th>
                  <th className="px-4 py-3">MRR / ARR</th>
                  <th className="px-4 py-3">Next Bill &amp; Renewal</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((sub) => {
                  const badge = STATUS_BADGE[sub.status] || STATUS_BADGE.active;
                  const days = sub.daysToRenewal;
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <Link href={`/renewals/${sub.id}`} className="font-semibold text-teal-700 hover:underline dark:text-teal-400">
                          {sub.clientCompany || sub.clientName}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {sub.subscriptionNumber} · {sub.planName}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="font-semibold text-slate-700 dark:text-slate-200">
                          {sub.termMonths >= 12 ? `${(sub.termMonths / 12).toFixed(sub.termMonths % 12 === 0 ? 0 : 1)} yr` : `${sub.termMonths} mo`}
                          {" · "}
                          {CYCLE_LABEL[sub.billingCycle] || sub.billingCycle}
                        </div>
                        <div className="text-slate-500">
                          TCV: {sub.currency} {sub.tcv.toLocaleString()}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {sub.currency} {sub.mrr.toLocaleString()}/mo
                        </div>
                        <div className="text-slate-500">
                          ARR: {sub.currency} {sub.arr.toLocaleString()}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="text-slate-700 dark:text-slate-200">Bill: {sub.nextBillingDate}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-slate-500">
                          <span>Ends: {sub.endDate}</span>
                          {days !== null && sub.status !== "cancelled" && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                days <= 15
                                  ? "bg-rose-100 text-rose-700"
                                  : days <= 30
                                    ? "bg-amber-100 text-amber-700"
                                    : days <= 90
                                      ? "bg-sky-100 text-sky-700"
                                      : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {days < 0 ? `${Math.abs(days)}d overdue` : `${days}d left`}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {sub.churnReason && (
                          <div className="mt-0.5 text-[11px] text-rose-500">{sub.churnReason}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {["active", "renewal_due"].includes(sub.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRecordBilling(sub)}
                                title="Record Billing Cycle"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                <Receipt size={12} /> Bill
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenewTarget(sub);
                                  setRenewForm({ termMonths: sub.termMonths, recurringAmount: sub.recurringAmount });
                                }}
                                title="Renew Contract"
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                              >
                                <RefreshCw size={12} /> Renew
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePause(sub)}
                                title="Pause"
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 dark:border-slate-700"
                              >
                                <PauseCircle size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setChurnTarget(sub)}
                                title="Mark Cancelled / Churned"
                                className="rounded-lg border border-rose-200 p-1.5 text-rose-500 hover:bg-rose-50"
                              >
                                <XCircle size={14} />
                              </button>
                            </>
                          )}
                          {sub.status === "paused" && (
                            <button
                              type="button"
                              onClick={() => handleTogglePause(sub)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                            >
                              <CheckCircle2 size={12} /> Resume
                            </button>
                          )}
                          {sub.billingHistory.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setHistoryTarget(sub)}
                              title="View Billing History"
                              className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                              {sub.billingHistory.length} bills
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* New Subscription Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 px-6 py-4 text-white">
              <div>
                <h3 className="text-sm font-bold">New Client Subscription</h3>
                <p className="text-[11px] text-slate-300">Track monthly, annual, or 5-year recurring contracts &amp; renewals.</p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-1 text-slate-300 hover:bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {contracts.length > 0 && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                    <FileCheck2 size={14} /> Quick Import from Signed Contract
                  </p>
                  <select
                    defaultValue=""
                    onChange={(e) => e.target.value && handleImportContract(e.target.value)}
                    className="h-9 w-full rounded-lg border border-teal-200 bg-white px-3 text-xs dark:border-teal-800 dark:bg-slate-900"
                  >
                    <option value="">Select a signed contract to auto-create...</option>
                    {contracts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.contractNumber} — {c.title} ({c.currency} {c.contractValue.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Client / Contact Name *
                  <input required className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Company Name
                  <input className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientCompany} onChange={(e) => setForm({ ...form, clientCompany: e.target.value })} />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Plan / Service Name *
                  <input required placeholder="e.g. 5-Year Enterprise Pod" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.planName} onChange={(e) => setForm({ ...form, planName: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Billing Email
                  <input type="email" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientEmail} onChange={(e) => setForm({ ...form, clientEmail: e.target.value })} />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Currency
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                    <option value="USD">USD</option>
                    <option value="INR">INR</option>
                    <option value="BRL">BRL</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Billing Cycle
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="semi_annual">Semi-Annual</option>
                    <option value="annual">Annual</option>
                    <option value="multi_year">Multi-Year (Annual Bill)</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Amount / Cycle *
                  <input required type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.recurringAmount} onChange={(e) => setForm({ ...form, recurringAmount: Number(e.target.value) || 0 })} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Term (Months)
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.termMonths} onChange={(e) => setForm({ ...form, termMonths: Number(e.target.value) })}>
                    <option value={1}>1 Month</option>
                    <option value={6}>6 Months</option>
                    <option value={12}>1 Year (12m)</option>
                    <option value={24}>2 Years (24m)</option>
                    <option value={36}>3 Years (36m)</option>
                    <option value={60}>5 Years (60m)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Start Date
                  <input type="date" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Renewal Reminder (Days Before)
                  <input type="number" min={1} max={180} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.renewalNoticeDays} onChange={(e) => setForm({ ...form, renewalNoticeDays: Number(e.target.value) || 30 })} />
                </label>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input type="checkbox" checked={form.autoRenew} onChange={(e) => setForm({ ...form, autoRenew: e.target.checked })} className="accent-teal-600" />
                Auto-renew enabled
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                {saving ? <LoaderCircle size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
                Create Subscription
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Renew Modal */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setRenewTarget(null)}>
          <form onSubmit={handleRenew} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Renew {renewTarget.clientCompany || renewTarget.clientName}</h3>
            <p className="mt-1 text-xs text-slate-500">Extend contract term and optionally update recurring amount (expansion).</p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold">
                Renewal Term (Months)
                <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={renewForm.termMonths} onChange={(e) => setRenewForm({ ...renewForm, termMonths: Number(e.target.value) })}>
                  <option value={12}>1 Year (12m)</option>
                  <option value={24}>2 Years (24m)</option>
                  <option value={36}>3 Years (36m)</option>
                  <option value={60}>5 Years (60m)</option>
                </select>
              </label>
              <label className="block text-xs font-semibold">
                New Recurring Amount ({renewTarget.currency})
                <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={renewForm.recurringAmount} onChange={(e) => setRenewForm({ ...renewForm, recurringAmount: Number(e.target.value) || 0 })} />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRenewTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Cancel</button>
              <button type="submit" className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white">Confirm Renewal</button>
            </div>
          </form>
        </div>
      )}

      {/* Churn Modal */}
      {churnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setChurnTarget(null)}>
          <form onSubmit={handleChurn} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-rose-600">Cancel / Mark Churned</h3>
            <p className="mt-1 text-xs text-slate-500">Record churn reason for investor retention reporting.</p>
            <select className="mt-4 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={churnReason} onChange={(e) => setChurnReason(e.target.value)}>
              <option value="Budget cut">Budget cut</option>
              <option value="Price / ROI">Price / ROI</option>
              <option value="Switched to competitor">Switched to competitor</option>
              <option value="Project completed">Project completed</option>
              <option value="Support / delivery issue">Support / delivery issue</option>
            </select>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setChurnTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Cancel</button>
              <button type="submit" className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white">Confirm Churn</button>
            </div>
          </form>
        </div>
      )}

      {/* Billing History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setHistoryTarget(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Billing History — {historyTarget.subscriptionNumber}</h3>
              <button type="button" onClick={() => setHistoryTarget(null)} className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
            </div>
            <div className="mt-4 space-y-2 max-h-72 overflow-y-auto">
              {historyTarget.billingHistory.map((b) => (
                <div key={b.entryId} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-white">{b.invoiceRef}</p>
                    <p className="text-slate-500">{b.periodStart} → {b.periodEnd}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-slate-900 dark:text-white">{b.currency} {b.amount.toLocaleString()}</p>
                    <span className="text-[10px] font-semibold uppercase text-emerald-600">{b.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
