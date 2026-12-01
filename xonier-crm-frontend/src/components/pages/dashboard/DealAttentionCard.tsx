"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import axios from "axios";
import { AlertTriangle, ArrowUpRight, CalendarClock, CheckCircle2, Clock3, RefreshCw, Search, Settings2, X } from "lucide-react";
import api from "@/src/lib/axios";
import NextActions from "@/src/components/common/NextActions";
import { useCompanyCurrency } from "@/src/components/providers/CompanyCurrencyProvider";
import { formatCurrency } from "@/src/app/utils/currency.utils";

type ReasonKey = "no_action" | "close_passed" | "stuck";
type Deal = {
  id: string; name: string; code: string; amount: number; stageName: string;
  ownerId: string | null; ownerName: string; daysInStage: number | null;
  closeDate: string | null; nextAction: { title: string; dueAt: string } | null;
  reasons: { key: ReasonKey; label: string }[];
};
type Result = {
  data: Deal[];
  summary: {
    total: number; amount: number; counts: Record<ReasonKey, number>; timezone: string;
    canViewTeam: boolean; canConfigure: boolean; canEdit: boolean;
    stages: { key: string; name: string; days: number }[];
    unknownStageAge: number;
  };
};
const filters = [
  { key: "all", label: "All" },
  { key: "no_action", label: "No next action" },
  { key: "close_passed", label: "Close date passed" },
  { key: "stuck", label: "Stuck in stage" },
] as const;
function errorText(error: unknown) {
  if (axios.isAxiosError(error) && typeof error.response?.data?.message === "string") return error.response.data.message;
  return "Could not load deals needing attention. Try again.";
}

export default function DealAttentionCard() {
  const currency = useCompanyCurrency();
  const [result, setResult] = useState<Result>();
  const [scope, setScope] = useState("all");
  const [filter, setFilter] = useState<"all" | ReasonKey>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Deal>();
  const [settings, setSettings] = useState(false);
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const version = ++request.current;
    setLoading(true);
    setError("");
    try {
      const response = await api.get<Result>("/next-action/deal-attention", { params: { scope } });
      if (version === request.current) setResult(response.data);
    } catch (err) {
      if (version === request.current) setError(errorText(err));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }, [scope]);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("xonier:next-actions-updated", refresh);
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      request.current++;
      clearInterval(timer);
      window.removeEventListener("xonier:next-actions-updated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);
  useEffect(() => { if (selected) dialog.current?.showModal(); }, [selected]);
  useEffect(() => { if (settings) settingsDialog.current?.showModal(); }, [settings]);

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setSettingsError("");
    try {
      await api.put("/next-action/deal-attention/settings", { thresholds });
      settingsDialog.current?.close();
      await load();
    } catch (err) { setSettingsError(errorText(err)); }
    finally { setSaving(false); }
  };
  const summary = result?.summary;
  const rows = (result?.data ?? []).filter(deal => (
    (filter === "all" || deal.reasons.some(reason => reason.key === filter))
    && (!search.trim() || [deal.name, deal.code, deal.ownerName, deal.stageName].join(" ").toLowerCase().includes(search.trim().toLowerCase()))
  ));
  return (
    <section className="flex h-full min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-200/70 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"><AlertTriangle size={18} /></span>
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">Deals Needing Attention <span className="ml-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{summary?.total ?? "—"}</span></h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Open deals with a gap to resolve</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {summary?.canViewTeam && <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            {["all", "mine"].map(value => <button key={value} type="button" aria-pressed={scope === value} onClick={() => { setScope(value); setResult(undefined); }} className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${scope === value ? "bg-white text-slate-900 dark:bg-slate-700 dark:text-white" : "text-slate-500 dark:text-slate-400"}`}>{value === "all" ? "Team" : "Mine"}</button>)}
          </div>}
          {summary?.canConfigure && <button type="button" aria-label="Configure stage ageing thresholds" title="Stage ageing thresholds" onClick={() => {
            setThresholds(Object.fromEntries(summary.stages.map(stage => [stage.key, stage.days])));
            setSettingsError(""); setSettings(true);
          }} className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:hover:text-white"><Settings2 size={14} /></button>}
          <button type="button" aria-label="Refresh deals needing attention" disabled={loading} onClick={() => void load()} className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:hover:text-white"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button>
        </div>
      </header>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <p className="text-[11px] text-slate-500 dark:text-slate-400"><span className="mr-1 font-semibold text-slate-900 dark:text-white">{formatCurrency(summary?.amount ?? 0, currency)}</span> across flagged deals</p>
        <label className="relative w-40">
          <Search size={12} className="absolute left-2 top-2 text-slate-400" />
          <input aria-label="Search deals needing attention" placeholder="Search deal or owner…" value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-6 pr-2 text-[11px] outline-none focus:border-cyan-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
        </label>
      </div>
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1">
        {filters.map(tab => <button key={tab.key} type="button" aria-pressed={filter === tab.key} onClick={() => setFilter(tab.key)} className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-semibold ${filter === tab.key ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300" : "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"}`}>
          {tab.label} <span className="ml-1 opacity-70">{tab.key === "all" ? summary?.total ?? 0 : summary?.counts[tab.key] ?? 0}</span>
        </button>)}
      </div>
      {error && <p role="alert" className="mb-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
      <div aria-busy={loading} className="h-[225px] space-y-2 overflow-y-auto pr-1">
        {loading ? [1, 2, 3].map(value => <div key={value} className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />) : !rows.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <CheckCircle2 size={25} className="text-emerald-600" />
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{error ? "Deals could not be loaded" : search || filter !== "all" ? "No deals match this view" : "Your open deals are on track"}</p>
            {!error && <p className="max-w-60 text-[11px] text-slate-400">{search || filter !== "all" ? "Try another filter or search." : "New gaps will appear here as dates and stages change."}</p>}
          </div>
        ) : error ? null : rows.map(deal => <article key={deal.id} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-700/70 dark:bg-slate-800/40">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/deals/view/${deal.id}`} className="flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-cyan-700 dark:text-white"><span className="truncate">{deal.name}</span><ArrowUpRight size={13} className="shrink-0 text-slate-400" /></Link>
              <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">{deal.stageName} · {deal.ownerName}</p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(deal.amount, currency)}</span>
          </div>
          <div className="my-2 space-y-1">{deal.reasons.map(reason => <p key={reason.key} className={`flex items-start gap-1.5 text-[11px] ${reason.key === "close_passed" ? "text-rose-600 dark:text-rose-300" : "text-amber-700 dark:text-amber-300"}`}><Clock3 size={12} className="mt-0.5 shrink-0" />{reason.label}</p>)}</div>
          <div className="flex flex-wrap items-center gap-2">
            {summary?.canEdit && <button type="button" onClick={() => setSelected(deal)} className="inline-flex items-center gap-1 rounded-md border border-cyan-200 bg-white px-2 py-1 text-[10px] font-semibold text-cyan-800 hover:bg-cyan-50 dark:border-cyan-800 dark:bg-slate-900 dark:text-cyan-300"><CalendarClock size={12} />{deal.nextAction ? "Manage next actions" : "Schedule follow-up"}</button>}
            <Link href={`/deals/view/${deal.id}`} className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-cyan-700 dark:text-slate-400">{summary?.canEdit ? "Update deal" : "View deal"}<ArrowUpRight size={12} /></Link>
          </div>
        </article>)}
      </div>
      <footer className="mt-3 border-t border-slate-100 pt-2 text-[10px] text-slate-400 dark:border-slate-800">Showing {rows.length} of {summary?.total ?? 0} deals · {summary?.timezone || "Company timezone"}{Boolean(summary?.unknownStageAge) && <span className="mt-1 block">Stage age is unavailable for {summary?.unknownStageAge} older deals.</span>}</footer>
      {selected && <dialog ref={dialog} aria-label={`Schedule follow-up for ${selected.name}`} onClose={() => { setSelected(undefined); void load(); }} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,44rem)] overflow-y-auto rounded-2xl bg-white p-4 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-white">
        <header className="mb-3 flex items-center justify-between gap-3"><h3 className="truncate text-sm font-semibold">{selected.name}</h3><button type="button" aria-label="Close next actions" onClick={() => dialog.current?.close()}><X size={20} /></button></header>
        <NextActions entityType="deal" entityId={selected.id} canEdit={Boolean(summary?.canEdit)} defaultOwnerId={selected.ownerId ?? undefined} promptOnOpen />
      </dialog>}
      {settings && <dialog ref={settingsDialog} aria-label="Stage ageing thresholds" onClose={() => setSettings(false)} className="fixed inset-0 m-auto max-h-[85dvh] w-[min(94vw,28rem)] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-white">
        <header className="mb-2 flex justify-between gap-3"><h3 className="text-sm font-semibold">Stage ageing thresholds</h3><button type="button" disabled={saving} aria-label="Close threshold settings" onClick={() => settingsDialog.current?.close()}><X size={18} /></button></header>
        <p className="mb-4 text-xs text-slate-500">Flag a deal after this many days in its current stage. These settings apply across your company.</p>
        <form onSubmit={saveSettings} className="space-y-3">
          {summary?.stages.map(stage => <label key={stage.key} className="flex items-center justify-between gap-3 text-xs">{stage.name}<span className="flex items-center gap-2"><input required type="number" min={1} max={365} value={thresholds[stage.key] ?? 14} onChange={event => setThresholds(current => ({ ...current, [stage.key]: Number(event.target.value) }))} className="w-20 rounded-lg border border-slate-200 bg-transparent p-2 dark:border-slate-700" /> days</span></label>)}
          {settingsError && <p role="alert" className="text-xs text-rose-600">{settingsError}</p>}
          <button type="submit" disabled={saving} className="w-full rounded-lg bg-cyan-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save thresholds"}</button>
        </form>
      </dialog>}
    </section>
  );
}
