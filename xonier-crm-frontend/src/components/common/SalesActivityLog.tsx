"use client";

import { useRef, useState, type FormEvent } from "react";
import { FileCheck2, Flag } from "lucide-react";
import { toast } from "react-toastify";
import api from "@/src/lib/axios";

const categories = ["Budget", "Timing", "Decision maker", "Competition", "Requirements", "Other"];
const channels = [
  ["email", "Email"], ["whatsapp", "WhatsApp"], ["linkedin", "LinkedIn"],
  ["in_person", "In person"], ["other", "Other"],
];
const input = "mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

export default function SalesActivityLog({ base }: { base: string }) {
  const [type, setType] = useState<"proposal_shared" | "challenge">("proposal_shared");
  const [notes, setNotes] = useState("");
  const [channel, setChannel] = useState("email");
  const [category, setCategory] = useState("Budget");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ signature: string; id: string } | null>(null);
  const saving = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || notes.trim().length < 2) return;
    const eventData = type === "proposal_shared"
      ? { type, document: notes.trim(), channel }
      : { type, summary: notes.trim(), category };
    const signature = JSON.stringify(eventData);
    if (!request.current || request.current.signature !== signature) {
      request.current = { signature, id: crypto.randomUUID() };
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await api.post(`${base}/report-event`, { ...eventData, requestId: request.current.id });
      request.current = null;
      setNotes("");
      toast.success(type === "proposal_shared" ? "Proposal share logged" : "Sales challenge logged");
    } catch (reason) {
      const response = (reason as { response?: { data?: { message?: string } } }).response;
      setError(response?.data?.message || "Could not save the activity. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <details className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
    <summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-100">Log a proposal share or sales challenge</summary>
    <form onSubmit={submit} className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2" aria-label="Sales activity type">
        <button type="button" disabled={busy} aria-pressed={type === "proposal_shared"} onClick={() => { setType("proposal_shared"); setNotes(""); setError(""); }}
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm aria-pressed:border-cyan-600 aria-pressed:text-cyan-700 dark:aria-pressed:text-cyan-300"><FileCheck2 size={14} /> Proposal shared</button>
        <button type="button" disabled={busy} aria-pressed={type === "challenge"} onClick={() => { setType("challenge"); setNotes(""); setError(""); }}
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm aria-pressed:border-cyan-600 aria-pressed:text-cyan-700 dark:aria-pressed:text-cyan-300"><Flag size={14} /> Sales challenge</button>
      </div>
      {type === "proposal_shared" ? <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Proposal title or reference
          <input className={input} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={200} minLength={2} required disabled={busy} />
        </label>
        <label className="text-sm">Shared via
          <select className={input} value={channel} onChange={(event) => setChannel(event.target.value)} disabled={busy}>{channels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </label>
      </div> : <>
        <label className="block text-sm">Challenge category
          <select className={input} value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy}>{categories.map((item) => <option key={item}>{item}</option>)}</select>
        </label>
        <label className="block text-sm">What is blocking progress?
          <textarea className={input} value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={1000} minLength={2} required disabled={busy} />
        </label>
      </>}
      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{error}</p>}
      <button type="submit" disabled={busy || notes.trim().length < 2} className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save activity"}</button>
    </form>
  </details>;
}
