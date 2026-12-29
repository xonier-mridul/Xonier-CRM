"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, HeartPulse,
  ListChecks, LoaderCircle, MessageSquarePlus, Plus, Repeat, Search, ShieldAlert, X,
} from "lucide-react";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { toast } from "react-toastify";

interface ChecklistItem {
  itemId: string;
  title: string;
  done: boolean;
  completedAt?: string | null;
}

interface CSAccount {
  id: string;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  csmName: string;
  tier: string;
  mrr: number;
  currency: string;
  sentiment: string;
  openEscalations: number;
  onboardingChecklist: ChecklistItem[];
  checkins: Array<{ checkinId: string; at: string; actor: string; sentiment: string; summary: string }>;
  health: {
    score: number;
    risk: "healthy" | "watch" | "at_risk";
    onboardingPct: number;
    onboardingDone: number;
    onboardingTotal: number;
    daysSinceTouchpoint: number;
    daysToRenewal: number | null;
    warnings: string[];
  };
}

interface CSSummary {
  totalAccounts: number;
  healthyCount: number;
  watchCount: number;
  atRiskCount: number;
  avgHealthScore: number;
  avgOnboardingPct: number;
  atRiskMrr: number;
}

interface SubOption {
  id: string;
  subscriptionNumber: string;
  clientCompany: string;
  planName: string;
  mrr: number;
  currency: string;
}

const RISK_STYLE: Record<string, { label: string; cls: string }> = {
  healthy: { label: "Healthy", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  watch: { label: "Watch", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  at_risk: { label: "At Risk", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

export default function CustomerSuccessPage() {
  const [accounts, setAccounts] = useState<CSAccount[]>([]);
  const [summary, setSummary] = useState<CSSummary>({
    totalAccounts: 0, healthyCount: 0, watchCount: 0, atRiskCount: 0,
    avgHealthScore: 0, avgOnboardingPct: 0, atRiskMrr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [riskTab, setRiskTab] = useState("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [subs, setSubs] = useState<SubOption[]>([]);
  const [form, setForm] = useState({
    clientName: "", clientCompany: "", clientEmail: "", csmName: "",
    tier: "growth", mrr: 1000, currency: "USD", sentiment: "promoter",
  });

  // Inline checklist & checkin inputs per expanded account
  const [newStepTitle, setNewStepTitle] = useState("");
  const [checkinForm, setCheckinForm] = useState({ sentiment: "promoter", summary: "", openEscalations: 0 });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (riskTab !== "all") params.risk = riskTab;
      if (search.trim()) params.search = search.trim();
      const res = await api.get("/customer-success", { params });
      setAccounts(res.data?.data?.accounts ?? []);
      if (res.data?.data?.summary) setSummary(res.data.data.summary);
    } catch {
      toast.error("Failed to load Customer Success accounts");
    } finally {
      setLoading(false);
    }
  }, [riskTab, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function openCreate() {
    setShowCreate(true);
    try {
      const res = await api.get("/client-subscriptions", { params: { status: "active" } });
      setSubs(res.data?.data?.subscriptions ?? []);
    } catch {
      setSubs([]);
    }
  }

  async function handleImportSub(subId: string) {
    if (!subId) return;
    setSaving(true);
    try {
      await api.post(`/customer-success/from-subscription/${subId}`);
      toast.success("Account imported with 6-step onboarding checklist!");
      setShowCreate(false);
      await loadData();
    } catch {
      toast.error("Could not import subscription");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post("/customer-success", { ...form, mrr: Number(form.mrr) || 0 });
      toast.success("Account added to Customer Success!");
      setShowCreate(false);
      setForm((p) => ({ ...p, clientName: "", clientCompany: "", clientEmail: "" }));
      await loadData();
    } catch {
      toast.error("Failed to create account");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStep(accountId: string, item: ChecklistItem) {
    try {
      const res = await api.patch(`/customer-success/${accountId}/checklist/${item.itemId}`, { done: !item.done });
      const updated: CSAccount = res.data.data;
      setAccounts((prev) => prev.map((a) => (a.id === accountId ? updated : a)));
    } catch {
      toast.error("Could not update checklist");
    }
  }

  async function handleAddStep(accountId: string) {
    if (!newStepTitle.trim()) return;
    try {
      const res = await api.post(`/customer-success/${accountId}/checklist`, { title: newStepTitle.trim() });
      const updated: CSAccount = res.data.data;
      setAccounts((prev) => prev.map((a) => (a.id === accountId ? updated : a)));
      setNewStepTitle("");
    } catch {
      toast.error("Could not add step");
    }
  }

  async function handleLogCheckin(e: React.FormEvent, accountId: string) {
    e.preventDefault();
    if (!checkinForm.summary.trim()) return;
    try {
      await api.post(`/customer-success/${accountId}/checkins`, {
        sentiment: checkinForm.sentiment,
        summary: checkinForm.summary.trim(),
        openEscalations: Number(checkinForm.openEscalations) || 0,
      });
      toast.success("Check-in logged & health score recalculated!");
      setCheckinForm({ sentiment: "promoter", summary: "", openEscalations: 0 });
      await loadData();
    } catch {
      toast.error("Could not log check-in");
    }
  }

  return (
    <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Customer Success"
        description="Onboarding checklists, live account health scores (0–100), and proactive churn warnings to protect recurring revenue."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700"
          >
            <Plus size={14} /> Add Account
          </button>
        }
      />

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Managed Accounts</span>
            <Activity size={14} className="text-teal-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums">{summary.totalAccounts}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{summary.healthyCount} healthy · {summary.watchCount} watch</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-600">
            <span>Avg Health Score</span>
            <HeartPulse size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {summary.avgHealthScore} / 100
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Portfolio pulse</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-rose-600">
            <span>At-Risk Accounts</span>
            <ShieldAlert size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-rose-600">{summary.atRiskCount}</p>
          <p className="mt-0.5 text-[11px] text-rose-500">MRR at risk: ${summary.atRiskMrr.toLocaleString()}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-600">
            <span>Avg Onboarding</span>
            <ListChecks size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            {summary.avgOnboardingPct}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Checklist completion</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-600">
            <span>Watch List</span>
            <AlertTriangle size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">{summary.watchCount}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Needs proactive QBR</p>
        </div>
      </div>

      {/* Filter Bar + Accounts */}
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: `All (${summary.totalAccounts})` },
              { id: "at_risk", label: `Churn Warnings (${summary.atRiskCount})` },
              { id: "watch", label: `Watch (${summary.watchCount})` },
              { id: "healthy", label: `Healthy (${summary.healthyCount})` },
              { id: "onboarding", label: "Onboarding In Progress" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRiskTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  riskTab === t.id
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
              placeholder="Search client or CSM..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading accounts...
          </div>
        ) : accounts.length === 0 ? (
          <div className="py-14 text-center">
            <HeartPulse className="mx-auto mb-2 h-9 w-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No Customer Success accounts yet</p>
            <p className="mt-1 text-xs text-slate-500">Add a client account or import from Subscriptions &amp; Renewals to track onboarding and churn risk.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {accounts.map((acc) => {
              const h = acc.health;
              const badge = RISK_STYLE[h.risk] || RISK_STYLE.healthy;
              const isOpen = expandedId === acc.id;
              return (
                <div key={acc.id} className="p-5">
                  <div
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-4"
                    onClick={() => setExpandedId(isOpen ? null : acc.id)}
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className={`grid size-12 place-items-center rounded-xl border text-base font-extrabold tabular-nums ${
                          h.score >= 75
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : h.score >= 50
                              ? "border-amber-200 bg-amber-50 text-amber-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {h.score}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{acc.clientCompany || acc.clientName}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>{badge.label}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">{acc.tier}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          CSM: {acc.csmName} · MRR: {acc.currency} {acc.mrr.toLocaleString()} · Onboarding: {h.onboardingDone}/{h.onboardingTotal} ({h.onboardingPct}%)
                        </p>
                        {h.warnings.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {h.warnings.map((w, i) => (
                              <span key={i} className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                <AlertTriangle size={11} /> {w}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="hidden w-36 sm:block">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                          <span>Onboarding</span>
                          <span>{h.onboardingPct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div className="h-full rounded-full bg-teal-500" style={{ width: `${h.onboardingPct}%` }} />
                        </div>
                      </div>
                      {isOpen ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-5 grid gap-5 border-t border-slate-100 pt-5 lg:grid-cols-2 dark:border-slate-800">
                      {/* Onboarding Checklist */}
                      <div className="space-y-2.5">
                        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                          Onboarding Checklist ({h.onboardingDone}/{h.onboardingTotal})
                        </h4>
                        <div className="space-y-1.5">
                          {acc.onboardingChecklist.map((item) => (
                            <label
                              key={item.itemId}
                              className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-100 px-3 py-2 text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
                            >
                              <input
                                type="checkbox"
                                checked={item.done}
                                onChange={() => handleToggleStep(acc.id, item)}
                                className="accent-teal-600"
                              />
                              <span className={item.done ? "text-slate-400 line-through" : "font-medium text-slate-800 dark:text-slate-100"}>
                                {item.title}
                              </span>
                            </label>
                          ))}
                        </div>
                        <div className="flex gap-2 pt-1">
                          <input
                            value={newStepTitle}
                            onChange={(e) => setNewStepTitle(e.target.value)}
                            placeholder="Add custom onboarding step..."
                            className="h-8 flex-1 rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddStep(acc.id)}
                            className="rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white dark:bg-teal-600"
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      {/* Log Check-in / QBR */}
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                          Log Check-in / Health Pulse
                        </h4>
                        <form onSubmit={(e) => handleLogCheckin(e, acc.id)} className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={checkinForm.sentiment}
                              onChange={(e) => setCheckinForm({ ...checkinForm, sentiment: e.target.value })}
                              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              <option value="promoter">Sentiment: Promoter</option>
                              <option value="neutral">Sentiment: Neutral</option>
                              <option value="detractor">Sentiment: Detractor (Risk)</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              value={checkinForm.openEscalations}
                              onChange={(e) => setCheckinForm({ ...checkinForm, openEscalations: Number(e.target.value) || 0 })}
                              placeholder="Open escalations"
                              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                          </div>
                          <div className="flex gap-2">
                            <input
                              required
                              value={checkinForm.summary}
                              onChange={(e) => setCheckinForm({ ...checkinForm, summary: e.target.value })}
                              placeholder="QBR / check-in notes..."
                              className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                            <button type="submit" className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white">
                              <MessageSquarePlus size={13} /> Log
                            </button>
                          </div>
                        </form>
                        {acc.checkins.length > 0 && (
                          <div className="space-y-1.5 text-xs">
                            {[...acc.checkins].reverse().slice(0, 4).map((c) => (
                              <div key={c.checkinId} className="rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800">
                                <p className="font-medium text-slate-800 dark:text-slate-100">{c.summary}</p>
                                <p className="text-[11px] text-slate-500">{c.actor} · {c.sentiment} · {new Date(c.at).toLocaleDateString()}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Account Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 px-6 py-4 text-white rounded-t-2xl">
              <div>
                <h3 className="text-sm font-bold">Add Customer Success Account</h3>
                <p className="text-[11px] text-slate-300">Auto-seeds 6-step onboarding checklist &amp; live health score.</p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)}><X size={16} /></button>
            </div>
            <div className="space-y-4 p-6">
              {subs.length > 0 && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                    <Repeat size={13} /> 1-Click Import from Active Subscription
                  </p>
                  <select
                    defaultValue=""
                    onChange={(e) => e.target.value && handleImportSub(e.target.value)}
                    className="h-9 w-full rounded-lg border border-teal-200 bg-white px-3 text-xs dark:border-teal-800 dark:bg-slate-900"
                  >
                    <option value="">Select an active subscription...</option>
                    {subs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.subscriptionNumber} — {s.clientCompany} ({s.currency} {s.mrr}/mo)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-semibold">
                  Client Name *
                  <input required className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold">
                  Company
                  <input className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientCompany} onChange={(e) => setForm({ ...form, clientCompany: e.target.value })} />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="block text-xs font-semibold">
                  Tier
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })}>
                    <option value="enterprise">Enterprise</option>
                    <option value="growth">Growth</option>
                    <option value="starter">Starter</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold">
                  MRR
                  <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.mrr} onChange={(e) => setForm({ ...form, mrr: Number(e.target.value) || 0 })} />
                </label>
                <label className="block text-xs font-semibold">
                  CSM Name
                  <input className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.csmName} onChange={(e) => setForm({ ...form, csmName: e.target.value })} />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 rounded-b-2xl dark:border-slate-800 dark:bg-slate-950">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white">
                <CheckCircle2 size={13} /> Save Account
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
