"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, BellRing, CalendarClock, CheckCircle2,
  Clock, LoaderCircle, MessageSquarePlus, Receipt, RefreshCw, TrendingUp,
} from "lucide-react";
import api from "@/src/lib/axios";
import { toast } from "react-toastify";

interface ScheduleItem {
  cycleNumber: number;
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  status: string;
  invoiceRef: string;
  invoiceId?: string | null;
}

interface PlanChange {
  changeId: string;
  at: string;
  actor: string;
  previousPlan: string;
  newPlan: string;
  previousMrr: number;
  newMrr: number;
  mrrDelta: number;
  note: string;
}

interface SubscriptionDetail {
  id: string;
  subscriptionNumber: string;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  planName: string;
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
  status: string;
  expansionMrr: number;
  contractionMrr: number;
  billingSchedule: ScheduleItem[];
  planChanges: PlanChange[];
  events: Array<{ at: string; actor: string; event: string }>;
}

const CYCLE_STATUS_STYLE: Record<string, string> = {
  paid: "bg-emerald-100 text-emerald-700",
  invoiced: "bg-blue-100 text-blue-700",
  overdue: "bg-rose-100 text-rose-700",
  upcoming: "bg-slate-100 text-slate-600",
};

export default function SubscriptionDetailPage() {
  const params = useParams<{ id: string }>();
  const [sub, setSub] = useState<SubscriptionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"schedule" | "changes" | "timeline">("schedule");

  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planForm, setPlanForm] = useState({ planName: "", billingCycle: "monthly", recurringAmount: 0, note: "" });
  const [noteText, setNoteText] = useState("");
  const [reminding, setReminding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/client-subscriptions/${params.id}`);
      const data: SubscriptionDetail = res.data?.data;
      setSub(data);
      setPlanForm({
        planName: data.planName,
        billingCycle: data.billingCycle,
        recurringAmount: data.recurringAmount,
        note: "",
      });
    } catch {
      toast.error("Subscription not found");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRecordBill(status: "invoiced" | "paid") {
    if (!sub) return;
    try {
      await api.post(`/client-subscriptions/${sub.id}/bill`, { status, createInvoice: true });
      toast.success(`Billing cycle recorded (${status}) & CRM invoice created!`);
      await load();
    } catch {
      toast.error("Could not record billing cycle");
    }
  }

  async function handleSendReminder() {
    if (!sub || reminding) return;
    setReminding(true);
    try {
      const res = await api.post(`/client-subscriptions/${sub.id}/send-reminder`);
      toast.success(res.data?.data?.emailed ? "Renewal reminder email sent!" : "Reminder logged (configure SMTP for email)");
      await load();
    } catch {
      toast.error("Failed to send reminder");
    } finally {
      setReminding(false);
    }
  }

  async function handleChangePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!sub) return;
    try {
      await api.post(`/client-subscriptions/${sub.id}/change-plan`, {
        ...planForm,
        recurringAmount: Number(planForm.recurringAmount) || 0,
      });
      toast.success("Plan updated & MRR expansion/contraction recorded!");
      setShowPlanModal(false);
      await load();
    } catch {
      toast.error("Failed to update plan");
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!sub || !noteText.trim()) return;
    try {
      await api.post(`/client-subscriptions/${sub.id}/notes`, { note: noteText.trim() });
      setNoteText("");
      toast.success("Note added to timeline");
      await load();
    } catch {
      toast.error("Could not add note");
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
        <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading subscription...
      </div>
    );
  }
  if (!sub) return <p className="p-6 text-sm text-slate-500">Subscription not found.</p>;

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/renewals" className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
            <ArrowLeft size={13} /> Back to Subscriptions &amp; Renewals
          </Link>
          <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
            {sub.clientCompany || sub.clientName} — {sub.planName}
          </h1>
          <p className="text-xs text-slate-500">
            {sub.subscriptionNumber} · {sub.clientEmail || "No billing email"} · {sub.startDate} → {sub.endDate}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={reminding}
            onClick={handleSendReminder}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
          >
            <BellRing size={13} /> {reminding ? "Sending..." : "Send Renewal Reminder"}
          </button>
          <button
            type="button"
            onClick={() => setShowPlanModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowUpRight size={13} /> Upgrade / Downgrade
          </button>
          <button
            type="button"
            onClick={() => handleRecordBill("paid")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Receipt size={13} /> Record Next Bill &amp; Invoice
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">MRR / ARR</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{sub.currency} {sub.mrr.toLocaleString()}/mo</p>
          <p className="text-[11px] text-slate-500">ARR: {sub.currency} {sub.arr.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-indigo-600">Total Contract Value</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            {sub.currency} {sub.tcv.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500">{sub.termMonths} months term</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-emerald-600">Expansion / Contraction</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-600">
            +{sub.currency} {sub.expansionMrr.toLocaleString()}
          </p>
          <p className="text-[11px] text-rose-500">Contraction: -{sub.currency} {sub.contractionMrr.toLocaleString()}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-amber-600">Renewal Countdown</p>
          <p className="mt-1 text-xl font-bold tabular-nums">
            {sub.daysToRenewal !== null ? (sub.daysToRenewal < 0 ? `${Math.abs(sub.daysToRenewal)}d overdue` : `${sub.daysToRenewal} days`) : "—"}
          </p>
          <p className="text-[11px] text-slate-500">Next bill: {sub.nextBillingDate}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {[
          { id: "schedule", label: `Billing Schedule (${sub.billingSchedule.length})`, icon: CalendarClock },
          { id: "changes", label: `Plan Changes (${sub.planChanges.length})`, icon: TrendingUp },
          { id: "timeline", label: `Renewal Timeline (${sub.events.length})`, icon: Clock },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "schedule" | "changes" | "timeline")}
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

      {/* Billing Schedule Tab */}
      {tab === "schedule" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-[11px] font-semibold uppercase text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2.5">Cycle</th>
                  <th className="py-2.5">Billing Period</th>
                  <th className="py-2.5">Amount</th>
                  <th className="py-2.5">Invoice Ref</th>
                  <th className="py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sub.billingSchedule.map((c) => (
                  <tr key={c.cycleNumber}>
                    <td className="py-2.5 font-semibold">Cycle #{c.cycleNumber}</td>
                    <td className="py-2.5">{c.periodStart} → {c.periodEnd}</td>
                    <td className="py-2.5 font-semibold tabular-nums">{c.currency} {c.amount.toLocaleString()}</td>
                    <td className="py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">{c.invoiceRef || "—"}</td>
                    <td className="py-2.5 text-right">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${CYCLE_STATUS_STYLE[c.status] || "bg-slate-100 text-slate-600"}`}>
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Plan Changes Tab */}
      {tab === "changes" && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          {sub.planChanges.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No upgrades or downgrades recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {sub.planChanges.map((c) => (
                <div key={c.changeId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {c.previousPlan} → {c.newPlan}
                    </p>
                    <p className="text-slate-500">
                      {c.actor} · {new Date(c.at).toLocaleString()} {c.note ? `· ${c.note}` : ""}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 font-bold tabular-nums ${c.mrrDelta >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                    {c.mrrDelta >= 0 ? "+" : ""}{sub.currency} {c.mrrDelta.toLocaleString()}/mo
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Timeline & Notes Tab */}
      {tab === "timeline" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleAddNote} className="flex gap-2">
            <input
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Log renewal call, client feedback, or follow-up note..."
              className="h-9 flex-1 rounded-lg border border-slate-200 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button type="submit" className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3.5 text-xs font-semibold text-white">
              <MessageSquarePlus size={13} /> Add Note
            </button>
          </form>
          <ol className="space-y-3 border-l-2 border-teal-500 pl-4 text-xs">
            {[...sub.events].reverse().map((ev, i) => (
              <li key={i}>
                <p className="font-semibold text-slate-800 dark:text-slate-100">{ev.event}</p>
                <p className="text-[11px] text-slate-500">{ev.actor} · {new Date(ev.at).toLocaleString()}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Upgrade / Downgrade Modal */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setShowPlanModal(false)}>
          <form onSubmit={handleChangePlan} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Upgrade / Downgrade Plan</h3>
            <p className="mt-1 text-xs text-slate-500">Automatically tracks Expansion or Contraction MRR for investor NRR.</p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold">
                New Plan Name
                <input required className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={planForm.planName} onChange={(e) => setPlanForm({ ...planForm, planName: e.target.value })} />
              </label>
              <label className="block text-xs font-semibold">
                New Recurring Amount ({sub.currency})
                <input required type="number" min={0} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={planForm.recurringAmount} onChange={(e) => setPlanForm({ ...planForm, recurringAmount: Number(e.target.value) || 0 })} />
              </label>
              <label className="block text-xs font-semibold">
                Reason / Note
                <input placeholder="e.g. Added 2 senior developers" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" value={planForm.note} onChange={(e) => setPlanForm({ ...planForm, note: e.target.value })} />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowPlanModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Cancel</button>
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white">
                <CheckCircle2 size={13} /> Save Change
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
