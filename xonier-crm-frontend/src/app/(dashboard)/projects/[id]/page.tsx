"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, CheckCircle2, Clock, Flag, LoaderCircle, Plus, Trash2, Users,
} from "lucide-react";
import api from "@/src/lib/axios";
import { toast } from "react-toastify";

interface Milestone {
  milestoneId: string;
  title: string;
  dueDate?: string;
  amount: number;
  status: string;
}

interface Resource {
  resourceId: string;
  name: string;
  email: string;
  role: string;
  weeklyHours: number;
  costRate: number;
  billableRate: number;
}

interface TimesheetEntry {
  id: string;
  memberName: string;
  workDate: string;
  hours: number;
  billable: boolean;
  costAmount: number;
  billableAmount: number;
  description: string;
}

interface ProjectDetail {
  id: string;
  projectCode: string;
  name: string;
  clientName: string;
  clientCompany: string;
  billingModel: string;
  currency: string;
  budget: number;
  plannedHours: number;
  status: string;
  milestones: Milestone[];
  resources: Resource[];
  timesheets: TimesheetEntry[];
  financials: {
    totalHours: number;
    billableHours: number;
    deliveryCost: number;
    revenue: number;
    profit: number;
    marginPct: number;
  };
}

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"timesheets" | "milestones" | "resources">("timesheets");

  // Forms
  const [tsForm, setTsForm] = useState({
    memberName: "",
    workDate: new Date().toISOString().slice(0, 10),
    hours: 4,
    billable: true,
    description: "",
  });
  const [msForm, setMsForm] = useState({ title: "", dueDate: "", amount: 0 });
  const [resForm, setResForm] = useState({ name: "", email: "", role: "Developer", weeklyHours: 40, costRate: 25, billableRate: 65 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/projects/${params.id}`);
      setProject(res.data?.data ?? null);
    } catch {
      toast.error("Project not found");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleLogHours(e: React.FormEvent) {
    e.preventDefault();
    if (!project) return;
    try {
      await api.post(`/projects/${project.id}/timesheets`, {
        ...tsForm,
        hours: Number(tsForm.hours),
      });
      toast.success("Hours logged!");
      setTsForm((p) => ({ ...p, description: "" }));
      await load();
    } catch {
      toast.error("Could not log hours");
    }
  }

  async function handleDeleteTimesheet(entryId: string) {
    if (!project) return;
    await api.delete(`/projects/${project.id}/timesheets/${entryId}`);
    toast.success("Entry removed");
    await load();
  }

  async function handleAddMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !msForm.title.trim()) return;
    await api.post(`/projects/${project.id}/milestones`, {
      title: msForm.title.trim(),
      dueDate: msForm.dueDate || undefined,
      amount: Number(msForm.amount) || 0,
    });
    toast.success("Milestone added");
    setMsForm({ title: "", dueDate: "", amount: 0 });
    await load();
  }

  async function handleMilestoneStatus(milestoneId: string, status: string) {
    if (!project) return;
    await api.patch(`/projects/${project.id}/milestones/${milestoneId}`, { status });
    await load();
  }

  async function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !resForm.name.trim()) return;
    await api.post(`/projects/${project.id}/resources`, {
      ...resForm,
      weeklyHours: Number(resForm.weeklyHours) || 20,
      costRate: Number(resForm.costRate) || 25,
      billableRate: Number(resForm.billableRate) || 65,
    });
    toast.success("Team member assigned");
    setResForm({ name: "", email: "", role: "Developer", weeklyHours: 40, costRate: 25, billableRate: 65 });
    await load();
  }

  async function handleRemoveResource(resourceId: string) {
    if (!project) return;
    await api.delete(`/projects/${project.id}/resources/${resourceId}`);
    await load();
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
        <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading project...
      </div>
    );
  }
  if (!project) return <p className="p-6 text-sm text-slate-500">Project not found.</p>;

  const f = project.financials;

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/projects" className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
            <ArrowLeft size={13} /> Back to Projects
          </Link>
          <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{project.name}</h1>
          <p className="text-xs text-slate-500">
            {project.projectCode} · {project.clientCompany || project.clientName}
          </p>
        </div>
        <select
          value={project.status}
          onChange={async (e) => {
            await api.patch(`/projects/${project.id}/status`, { status: e.target.value });
            toast.success("Status updated");
            await load();
          }}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="planning">Planning</option>
          <option value="active">Active</option>
          <option value="on_hold">On Hold</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {/* Profitability Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Revenue / Budget</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{project.currency} {f.revenue.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Delivery Cost</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{project.currency} {f.deliveryCost.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-emerald-600">Net Profit</p>
          <p className={`mt-1 text-xl font-bold tabular-nums ${f.profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
            {project.currency} {f.profit.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-teal-600">Profit Margin</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-teal-700 dark:text-teal-400">{f.marginPct}%</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Hours Logged</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{f.totalHours}h / {project.plannedHours}h</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {[
          { id: "timesheets", label: `Timesheets (${project.timesheets.length})`, icon: Clock },
          { id: "milestones", label: `Milestones (${project.milestones.length})`, icon: Flag },
          { id: "resources", label: `Developer Pod (${project.resources.length})`, icon: Users },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "timesheets" | "milestones" | "resources")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-teal-600 text-white"
                  : "border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Timesheets Tab */}
      {tab === "timesheets" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleLogHours} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-6 dark:border-slate-800 dark:bg-slate-950">
            <input placeholder="Member name" value={tsForm.memberName} onChange={(e) => setTsForm({ ...tsForm, memberName: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input type="date" value={tsForm.workDate} onChange={(e) => setTsForm({ ...tsForm, workDate: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input type="number" step="0.5" min={0.5} max={24} value={tsForm.hours} onChange={(e) => setTsForm({ ...tsForm, hours: Number(e.target.value) })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" placeholder="Hours" />
            <input placeholder="Work summary..." value={tsForm.description} onChange={(e) => setTsForm({ ...tsForm, description: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-900" />
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs font-semibold">
                <input type="checkbox" checked={tsForm.billable} onChange={(e) => setTsForm({ ...tsForm, billable: e.target.checked })} className="accent-teal-600" />
                Billable
              </label>
              <button type="submit" className="ml-auto inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white">
                <Plus size={13} /> Log
              </button>
            </div>
          </form>

          {project.timesheets.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No hours logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-[11px] font-semibold uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5">Date</th>
                    <th className="py-2.5">Member</th>
                    <th className="py-2.5">Summary</th>
                    <th className="py-2.5">Hours</th>
                    <th className="py-2.5">Cost</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {project.timesheets.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5">{e.workDate}</td>
                      <td className="py-2.5 font-semibold">{e.memberName}</td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-300">{e.description || "—"}</td>
                      <td className="py-2.5 font-semibold tabular-nums">
                        {e.hours}h{" "}
                        <span className={`rounded px-1.5 py-0.5 text-[10px] ${e.billable ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {e.billable ? "Billable" : "Internal"}
                        </span>
                      </td>
                      <td className="py-2.5 tabular-nums">{project.currency} {e.costAmount.toLocaleString()}</td>
                      <td className="py-2.5 text-right">
                        <button type="button" onClick={() => handleDeleteTimesheet(e.id)} className="text-rose-500 hover:text-rose-700">
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Milestones Tab */}
      {tab === "milestones" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleAddMilestone} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950">
            <input required placeholder="Milestone title *" value={msForm.title} onChange={(e) => setMsForm({ ...msForm, title: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-900" />
            <input type="date" value={msForm.dueDate} onChange={(e) => setMsForm({ ...msForm, dueDate: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <div className="flex gap-2">
              <input type="number" min={0} placeholder="Amount" value={msForm.amount} onChange={(e) => setMsForm({ ...msForm, amount: Number(e.target.value) })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
              <button type="submit" className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white">
                <Plus size={13} /> Add
              </button>
            </div>
          </form>

          {project.milestones.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No milestones yet.</p>
          ) : (
            <div className="space-y-2">
              {project.milestones.map((m) => (
                <div key={m.milestoneId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{m.title}</p>
                    <p className="text-slate-500">
                      Due: {m.dueDate || "—"} · {project.currency} {Number(m.amount || 0).toLocaleString()}
                    </p>
                  </div>
                  <select
                    value={m.status}
                    onChange={(e) => handleMilestoneStatus(m.milestoneId, e.target.value)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="pending">Pending</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="billed">Billed</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Resources Tab */}
      {tab === "resources" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleAddResource} className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-6 dark:border-slate-800 dark:bg-slate-950">
            <input required placeholder="Developer name *" value={resForm.name} onChange={(e) => setResForm({ ...resForm, name: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input placeholder="Email" value={resForm.email} onChange={(e) => setResForm({ ...resForm, email: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input placeholder="Role" value={resForm.role} onChange={(e) => setResForm({ ...resForm, role: e.target.value })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input type="number" min={1} max={80} placeholder="Hrs/wk" value={resForm.weeklyHours} onChange={(e) => setResForm({ ...resForm, weeklyHours: Number(e.target.value) })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <input type="number" min={0} placeholder="Cost/hr" value={resForm.costRate} onChange={(e) => setResForm({ ...resForm, costRate: Number(e.target.value) })} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900" />
            <button type="submit" className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white">
              <CheckCircle2 size={13} /> Assign
            </button>
          </form>

          {project.resources.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No developers assigned yet.</p>
          ) : (
            <div className="space-y-2">
              {project.resources.map((r) => (
                <div key={r.resourceId} className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{r.name} · <span className="text-slate-500">{r.role}</span></p>
                    <p className="text-slate-500">{r.weeklyHours}h/week · Cost: {project.currency} {r.costRate}/hr · Bill: {project.currency} {r.billableRate}/hr</p>
                  </div>
                  <button type="button" onClick={() => handleRemoveResource(r.resourceId)} className="text-rose-500 hover:text-rose-700">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
