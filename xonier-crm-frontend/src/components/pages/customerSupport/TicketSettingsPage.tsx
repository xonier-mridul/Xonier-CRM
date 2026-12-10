"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import PageHeader from "@/src/components/common/PageHeader";
import UserSelect from "@/src/components/common/userselect";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { CustomerSupportService, apiErrorMessage } from "@/src/services/customerSupport.service";
import {
  BusinessHours,
  SlaRule,
  TICKET_PRIORITIES,
  TicketPriority,
  TicketSettings,
} from "@/src/types/customerSupport/customerSupport.types";
import { LuTicket } from "react-icons/lu";
import { PRIORITY_LABEL, cardCls, fieldCls, formatDateTime, ghostBtn, primaryBtn } from "./TicketUi";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const localZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

const humanMinutes = (m: number) => {
  if (!m || m < 1) return "";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${+(m / 60).toFixed(1)} h`;
  return `${+(m / 1440).toFixed(1)} d`;
};

const copy = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error("Copy failed — select and copy manually");
  }
};

export default function TicketSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<TicketSettings | null>(null);

  const [enabled, setEnabled] = useState(true);
  const [sla, setSla] = useState<Record<TicketPriority, SlaRule> | null>(null);
  const [hours, setHours] = useState<BusinessHours | null>(null);
  const [origins, setOrigins] = useState("");
  const [categories, setCategories] = useState("");
  const [defaultCategory, setDefaultCategory] = useState("");
  const [defaultAssignee, setDefaultAssignee] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);

  const hydrate = useCallback((s: TicketSettings) => {
    setSettings(s);
    setEnabled(s.enabled);
    setSla(s.sla);
    setHours({ ...s.businessHours, timezone: s.businessHours.timezone === "UTC" && !s.businessHours.enabled ? localZone() : s.businessHours.timezone });
    setOrigins((s.allowedOrigins ?? []).join("\n"));
    setCategories((s.categories ?? []).join(", "));
    setDefaultCategory(s.defaultCategory ?? "");
    setDefaultAssignee(s.defaultAssigneeId ?? "");
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await CustomerSupportService.getSettings();
        hydrate(res.data.data);
      } catch (err) {
        toast.error(apiErrorMessage(err, "Failed to load settings"));
      } finally {
        setLoading(false);
      }
    })();
  }, [hydrate]);

  const endpoint = `${process.env.NEXT_PUBLIC_BASE_URL ?? ""}/public/tickets`;

  const snippet = useMemo(
    () => `// Call this from your website's support form submit handler
fetch("${endpoint}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "${newKey ?? "YOUR_API_KEY"}",
  },
  body: JSON.stringify({
    name: "Customer name",
    email: "customer@example.com",
    phone: "+911234567890",          // optional
    subject: "Short summary",
    description: "Describe the issue",
    category: "Technical",           // optional, must match a category below
    pageUrl: window.location.href,   // optional
    hp: "",                          // keep empty (spam trap, hide this field with CSS)
  }),
})
  .then((r) => r.json())
  .then((res) => console.log(res.data.ticketNumber)); // e.g. TKT-1001`,
    [endpoint, newKey],
  );

  const setRule = (priority: TicketPriority, key: keyof SlaRule, value: string) => {
    setSla((prev) => (prev ? { ...prev, [priority]: { ...prev[priority], [key]: Math.max(0, Number(value) || 0) } } : prev));
  };

  const save = async () => {
    if (!sla || !hours || saving) return;
    for (const p of TICKET_PRIORITIES) {
      const r = sla[p];
      if (r.firstResponseMinutes < 1 || r.resolutionMinutes < 1) return void toast.error(`${PRIORITY_LABEL[p]}: SLA times must be at least 1 minute`);
      if (r.resolutionMinutes < r.firstResponseMinutes) return void toast.error(`${PRIORITY_LABEL[p]}: resolution time must be ≥ first response time`);
    }
    if (hours.enabled && (hours.days.length === 0 || hours.end <= hours.start)) {
      return void toast.error("Business hours: select at least one day and make end time after start time");
    }
    setSaving(true);
    try {
      const res = await CustomerSupportService.updateSettings({
        enabled,
        sla,
        businessHours: hours,
        allowedOrigins: origins.split("\n").map((o) => o.trim()).filter(Boolean),
        categories: categories.split(",").map((c) => c.trim()).filter(Boolean),
        defaultCategory: defaultCategory.trim() || null,
        defaultAssigneeId: defaultAssignee || null,
      });
      hydrate(res.data.data);
      toast.success("Settings saved");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to save settings"));
    } finally {
      setSaving(false);
    }
  };

  const generateKey = async () => {
    if (keyBusy) return;
    if (settings?.hasApiKey) {
      const { isConfirmed } = await ConfirmPopup({
        title: "Regenerate API key",
        text: "The current key stops working immediately. Your website must be updated with the new key. Continue?",
        btnTxt: "Yes, regenerate",
      });
      if (!isConfirmed) return;
    }
    setKeyBusy(true);
    try {
      const res = await CustomerSupportService.regenerateKey();
      setNewKey(res.data.data.apiKey);
      setSettings((prev) => (prev ? { ...prev, hasApiKey: true, apiKeyPrefix: res.data.data.apiKeyPrefix, apiKeyCreatedAt: new Date().toISOString() } : prev));
      toast.success("New API key generated — copy it now");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to generate key"));
    } finally {
      setKeyBusy(false);
    }
  };

  if (loading) return <p className="py-16 text-center text-slate-400">Loading settings…</p>;
  if (!settings || !sla || !hours) return <p className="py-16 text-center text-slate-500">Unable to load settings.</p>;

  const label = "mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Customer Support"
        title="Ticket Settings"
        description="SLA rules, website integration and defaults."
        icon={<LuTicket size={20} />}
        actions={
          <>
            <Link href="/customer-support" className={ghostBtn}>
              ← Tickets
            </Link>
            <button onClick={save} disabled={saving} className={primaryBtn}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      />

      <section className={cardCls}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Accept tickets from website</h2>
            <p className="text-xs text-slate-500">When off, the public API rejects new tickets. Existing tickets are unaffected.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4" />
            {enabled ? "Enabled" : "Disabled"}
          </label>
        </div>
      </section>

      <section className={`${cardCls} flex flex-col gap-4`}>
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Website integration</h2>
          <p className="text-xs text-slate-500">
            Your website submits tickets in the background — customers never visit the CRM.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-500">API key</p>
              <p className="font-mono text-sm text-slate-800 dark:text-slate-100">
                {newKey ?? (settings.hasApiKey ? `${settings.apiKeyPrefix}••••••••••••••••` : "No key generated yet")}
              </p>
              {settings.apiKeyCreatedAt && <p className="text-[11px] text-slate-400">Generated {formatDateTime(settings.apiKeyCreatedAt)}</p>}
            </div>
            <div className="flex gap-2">
              {newKey && (
                <button onClick={() => void copy(newKey, "API key")} className={ghostBtn}>
                  Copy key
                </button>
              )}
              <button onClick={generateKey} disabled={keyBusy} className={primaryBtn}>
                {settings.hasApiKey ? "Regenerate key" : "Generate key"}
              </button>
            </div>
          </div>
          {newKey && (
            <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
              Copy this key now — it is shown only once and cannot be retrieved later.
            </p>
          )}
        </div>

        <div>
          <label className={label}>Allowed website origins (one per line)</label>
          <textarea
            rows={3}
            value={origins}
            onChange={(e) => setOrigins(e.target.value)}
            placeholder={"https://www.clientsite.com\nhttps://clientsite.com"}
            className={`${fieldCls} font-mono`}
          />
          <p className="mt-1 text-[11px] text-slate-400">
            Browser submissions from other websites are rejected. Leave empty to allow any website (only the API key protects you).
          </p>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className={`${label} !mb-0`}>Code for your website developer</label>
            <button onClick={() => void copy(snippet, "Snippet")} className="text-xs font-medium text-[#01728e] hover:underline dark:text-cyan-400">
              Copy
            </button>
          </div>
          <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{snippet}</pre>
        </div>
      </section>

      <section className={`${cardCls} flex flex-col gap-3`}>
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">SLA targets</h2>
          <p className="text-xs text-slate-500">Times are in minutes. New tickets start as Medium until a manager sets the priority.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-3">Priority</th>
                <th className="py-2 pr-3">First response (min)</th>
                <th className="py-2">Resolution (min)</th>
              </tr>
            </thead>
            <tbody>
              {TICKET_PRIORITIES.slice()
                .reverse()
                .map((p) => (
                  <tr key={p} className="border-t border-slate-100 dark:border-slate-700">
                    <td className="py-2 pr-3 font-medium text-slate-700 dark:text-slate-200">{PRIORITY_LABEL[p]}</td>
                    {(["firstResponseMinutes", "resolutionMinutes"] as const).map((key) => (
                      <td key={key} className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            value={sla[p][key] || ""}
                            onChange={(e) => setRule(p, key, e.target.value)}
                            className={`${fieldCls} max-w-[130px]`}
                          />
                          <span className="text-xs text-slate-400">{humanMinutes(sla[p][key])}</span>
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={`${cardCls} flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Business hours</h2>
            <p className="text-xs text-slate-500">When on, SLA time only counts inside working hours. When off, SLA runs 24×7.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hours.enabled} onChange={(e) => setHours({ ...hours, enabled: e.target.checked })} className="h-4 w-4" />
            {hours.enabled ? "On" : "Off"}
          </label>
        </div>
        {hours.enabled && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={label}>Timezone</label>
              <input value={hours.timezone} onChange={(e) => setHours({ ...hours, timezone: e.target.value })} className={fieldCls} placeholder="Asia/Kolkata" />
            </div>
            <div>
              <label className={label}>Start</label>
              <input type="time" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} className={fieldCls} />
            </div>
            <div>
              <label className={label}>End</label>
              <input type="time" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} className={fieldCls} />
            </div>
            <div className="sm:col-span-3">
              <label className={label}>Working days</label>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d, i) => {
                  const on = hours.days.includes(i);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setHours({ ...hours, days: on ? hours.days.filter((x) => x !== i) : [...hours.days, i].sort() })}
                      className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                        on ? "border-[#01728e] bg-cyan-50 text-[#01728e] dark:bg-cyan-900/20 dark:text-cyan-300" : "border-slate-200 text-slate-500 dark:border-slate-600"
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className={`${cardCls} grid gap-4 sm:grid-cols-2`}>
        <div className="sm:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Defaults</h2>
        </div>
        <div>
          <label className={label}>Categories (comma separated)</label>
          <input value={categories} onChange={(e) => setCategories(e.target.value)} className={fieldCls} />
        </div>
        <div>
          <label className={label}>Default category</label>
          <input value={defaultCategory} onChange={(e) => setDefaultCategory(e.target.value)} className={fieldCls} placeholder="Used when the website sends an unknown category" />
        </div>
        <div className="sm:col-span-2">
          <label className={label}>Auto-assign new website tickets to</label>
          <UserSelect mode="single" value={defaultAssignee} onChange={setDefaultAssignee} placeholder="Nobody — managers assign manually" />
          {defaultAssignee && (
            <button type="button" onClick={() => setDefaultAssignee("")} className="mt-1 text-xs text-rose-600 hover:underline">
              Clear
            </button>
          )}
        </div>
      </section>

      <div className="flex justify-end">
        <button onClick={save} disabled={saving} className={primaryBtn}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
