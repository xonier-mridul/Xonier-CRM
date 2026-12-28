"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, Briefcase, CheckCircle2, Clock, DollarSign, FileCheck2,
  FolderKanban, LoaderCircle, Plus, Search, TrendingUp, Users, X,
} from "lucide-react";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { toast } from "react-toastify";

interface ProjectFinancials {
  totalHours: number;
  billableHours: number;
  nonBillableHours: number;
  deliveryCost: number;
  billableValue: number;
  revenue: number;
  profit: number;
  marginPct: number;
  hoursUtilizationPct: number;
}

interface ProjectItem {
  id: string;
  projectCode: string;
  name: string;
  clientName: string;
  clientCompany: string;
  billingModel: string;
  currency: string;
  budget: number;
  plannedHours: number;
  startDate: string;
  endDate: string;
  status: string;
  milestonesTotal: number;
  milestonesCompleted: number;
  resources: Array<{ resourceId: string; name: string; role: string; weeklyHours: number }>;
  financials: ProjectFinancials;
}

interface ResourceAllocation {
  name: string;
  email: string;
  role: string;
  weeklyAllocatedHours: number;
  loggedHours: number;
  activeProjects: Array<{ id: string; name: string; weeklyHours: number }>;
}

interface PortfolioSummary {
  totalProjects: number;
  activeProjects: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  avgMarginPct: number;
  totalHours: number;
  billableHours: number;
  billablePct: number;
  overallocatedMembers: number;
}

interface SignedContractOption {
  id: string;
  contractNumber: string;
  title: string;
  contractValue: number;
  currency: string;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  planning: { label: "Planning", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  active: { label: "Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  on_hold: { label: "On Hold", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  completed: { label: "Completed", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  cancelled: { label: "Cancelled", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const MODEL_LABEL: Record<string, string> = {
  fixed_price: "Fixed Price",
  time_and_material: "Time & Material",
  retainer_pod: "Developer Pod",
};

export default function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [resources, setResources] = useState<ResourceAllocation[]>([]);
  const [summary, setSummary] = useState<PortfolioSummary>({
    totalProjects: 0, activeProjects: 0, totalRevenue: 0, totalCost: 0,
    totalProfit: 0, avgMarginPct: 0, totalHours: 0, billableHours: 0,
    billablePct: 0, overallocatedMembers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contracts, setContracts] = useState<SignedContractOption[]>([]);
  const [form, setForm] = useState({
    name: "",
    clientName: "",
    clientCompany: "",
    billingModel: "retainer_pod",
    currency: "USD",
    budget: 15000,
    plannedHours: 160,
    defaultCostRate: 25,
    defaultBillableRate: 65,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: "",
    status: "active",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (!["all", "resources"].includes(tab)) params.status = tab;
      if (search.trim()) params.search = search.trim();
      const res = await api.get("/projects", { params });
      setProjects(res.data?.data?.projects ?? []);
      setResources(res.data?.data?.resources ?? []);
      if (res.data?.data?.summary) setSummary(res.data.data.summary);
    } catch {
      toast.error("Failed to load projects");
    } finally {
      setLoading(false);
    }
  }, [tab, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function openCreate() {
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
      await api.post(`/projects/from-contract/${contractId}`);
      toast.success("Project created from signed contract!");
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
      await api.post("/projects", {
        ...form,
        budget: Number(form.budget) || 0,
        plannedHours: Number(form.plannedHours) || 0,
        defaultCostRate: Number(form.defaultCostRate) || 0,
        defaultBillableRate: Number(form.defaultBillableRate) || 0,
      });
      toast.success("Project created!");
      setShowCreate(false);
      setForm((p) => ({ ...p, name: "", clientName: "", clientCompany: "" }));
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Failed to create project");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-[1600px] space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Projects & Timesheets"
        description="Track client projects, milestones, developer-pod hours, resource allocation, and live profit per project."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700"
          >
            <Plus size={14} /> New Project
          </button>
        }
      />

      {/* 5 Portfolio KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Active Projects</span>
            <Briefcase size={14} className="text-teal-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{summary.activeProjects}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{summary.totalProjects} total projects</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-600">
            <span>Portfolio Revenue</span>
            <DollarSign size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            ${summary.totalRevenue.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Cost: ${summary.totalCost.toLocaleString()}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-600">
            <span>Net Profit &amp; Margin</span>
            <TrendingUp size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            ${summary.totalProfit.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-600">{summary.avgMarginPct}% avg margin</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-600">
            <span>Hours Logged</span>
            <Clock size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{summary.totalHours}h</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{summary.billableHours}h billable ({summary.billablePct}%)</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-600">
            <span>Resource Load</span>
            <Users size={14} />
          </div>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{resources.length}</p>
          <p className="mt-0.5 text-[11px] text-amber-600">
            {summary.overallocatedMembers > 0 ? `${summary.overallocatedMembers} over 40h/wk` : "All balanced"}
          </p>
        </div>
      </div>

      {/* Tabs + Content */}
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: `All Projects (${summary.totalProjects})` },
              { id: "active", label: "Active" },
              { id: "planning", label: "Planning" },
              { id: "completed", label: "Completed" },
              { id: "resources", label: `Resource Planning (${resources.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === t.id
                    ? "bg-teal-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab !== "resources" && (
            <label className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search project or client..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading projects...
          </div>
        ) : tab === "resources" ? (
          resources.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-500">
              No resources assigned yet. Open any project to assign developers to its pod.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {resources.map((r) => {
                const over = r.weeklyAllocatedHours > 40;
                const pct = Math.min(100, Math.round((r.weeklyAllocatedHours / 40) * 100));
                return (
                  <div key={r.email || r.name} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{r.role}</span>
                        {over && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                            <AlertTriangle size={10} /> Overallocated
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {r.activeProjects.map((ap) => `${ap.name} (${ap.weeklyHours}h/wk)`).join(" · ")}
                      </p>
                    </div>
                    <div className="w-56">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className={over ? "text-rose-600" : "text-slate-700 dark:text-slate-200"}>
                          {r.weeklyAllocatedHours}h / 40h wk
                        </span>
                        <span className="text-slate-500">{r.loggedHours}h logged</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className={`h-full rounded-full ${over ? "bg-rose-500" : "bg-teal-500"}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : projects.length === 0 ? (
          <div className="py-14 text-center">
            <FolderKanban className="mx-auto mb-2 h-9 w-9 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No projects yet</p>
            <p className="mt-1 text-xs text-slate-500">Create a project or import directly from a signed contract to track hours and profit.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
                <tr>
                  <th className="px-5 py-3">Project / Client</th>
                  <th className="px-4 py-3">Model &amp; Milestones</th>
                  <th className="px-4 py-3">Hours Logged</th>
                  <th className="px-4 py-3">Revenue vs Cost</th>
                  <th className="px-4 py-3">Profit &amp; Margin</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {projects.map((p) => {
                  const badge = STATUS_BADGE[p.status] || STATUS_BADGE.active;
                  const f = p.financials;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <Link href={`/projects/${p.id}`} className="font-semibold text-teal-700 hover:underline dark:text-teal-400">
                          {p.name}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {p.projectCode} · {p.clientCompany || p.clientName}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="font-semibold text-slate-700 dark:text-slate-200">{MODEL_LABEL[p.billingModel] || p.billingModel}</div>
                        <div className="text-slate-500">
                          {p.milestonesCompleted}/{p.milestonesTotal} milestones · {p.resources.length} devs
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        <div className="font-semibold text-slate-800 dark:text-white">
                          {f.totalHours}h / {p.plannedHours}h
                        </div>
                        <div className="text-slate-500">{f.billableHours}h billable</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        <div className="font-semibold text-slate-800 dark:text-white">
                          {p.currency} {f.revenue.toLocaleString()}
                        </div>
                        <div className="text-slate-500">Cost: {p.currency} {f.deliveryCost.toLocaleString()}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        <div className={`font-bold ${f.profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                          {p.currency} {f.profit.toLocaleString()}
                        </div>
                        <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          f.marginPct >= 40 ? "bg-emerald-100 text-emerald-700" : f.marginPct >= 15 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"
                        }`}>
                          {f.marginPct}% margin
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* New Project Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 px-6 py-4 text-white">
              <div>
                <h3 className="text-sm font-bold">New Client Project</h3>
                <p className="text-[11px] text-slate-300">Set up milestones, developer pod, and live profit tracking.</p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-1 text-slate-300 hover:bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {contracts.length > 0 && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                    <FileCheck2 size={14} /> 1-Click Create from Signed Contract
                  </p>
                  <select
                    defaultValue=""
                    onChange={(e) => e.target.value && handleImportContract(e.target.value)}
                    className="h-9 w-full rounded-lg border border-teal-200 bg-white px-3 text-xs dark:border-teal-800 dark:bg-slate-900"
                  >
                    <option value="">Select a signed contract...</option>
                    {contracts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.contractNumber} — {c.title} ({c.currency} {c.contractValue.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold">
                  Project Name *
                  <input required placeholder="e.g. Acme Mobile App Pod" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold">
                  Billing Model
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.billingModel} onChange={(e) => setForm({ ...form, billingModel: e.target.value })}>
                    <option value="retainer_pod">Developer Pod (Retainer)</option>
                    <option value="fixed_price">Fixed Price</option>
                    <option value="time_and_material">Time &amp; Material</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold">
                  Client Name *
                  <input required className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold">
                  Client Company
                  <input className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.clientCompany} onChange={(e) => setForm({ ...form, clientCompany: e.target.value })} />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block text-xs font-semibold">
                  Currency
                  <select className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                    <option value="USD">USD</option>
                    <option value="INR">INR</option>
                    <option value="BRL">BRL</option>
                    <option value="EUR">EUR</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold">
                  Budget / Value
                  <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.budget} onChange={(e) => setForm({ ...form, budget: Number(e.target.value) || 0 })} />
                </label>
                <label className="block text-xs font-semibold">
                  Cost Rate/hr
                  <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.defaultCostRate} onChange={(e) => setForm({ ...form, defaultCostRate: Number(e.target.value) || 0 })} />
                </label>
                <label className="block text-xs font-semibold">
                  Bill Rate/hr
                  <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.defaultBillableRate} onChange={(e) => setForm({ ...form, defaultBillableRate: Number(e.target.value) || 0 })} />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="block text-xs font-semibold">
                  Planned Hours
                  <input type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={form.plannedHours} onChange={(e) => setForm({ ...form, plannedHours: Number(e.target.value) || 0 })} />
                </label>
                <label className="block text-xs font-semibold">
                  Start Date
                  <input type="date" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
                </label>
                <label className="block text-xs font-semibold">
                  End Date
                  <input type="date" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                {saving ? <LoaderCircle size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
