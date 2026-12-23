"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FileText, LoaderCircle, Plus, Trash2, X } from "lucide-react";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { toast } from "react-toastify";

interface Template {
  id: string;
  name: string;
  category: string;
  bodyHtml: string;
  defaultTermMonths: number;
  defaultAutoRenew: boolean;
}

const MERGE_VARS = [
  "{{company_name}}",
  "{{client_name}}",
  "{{client_company}}",
  "{{contract_number}}",
  "{{currency}}",
  "{{contract_value}}",
  "{{start_date}}",
  "{{end_date}}",
  "{{partner_name}}",
  "{{partner_code}}",
  "{{today}}",
];

export default function ContractTemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Template | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    category: "client_msa",
    bodyHtml: "",
    defaultTermMonths: 12,
    defaultAutoRenew: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/contracts/templates");
      setTemplates(res.data?.data ?? []);
    } catch {
      toast.error("Failed to load templates");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setEditing(null);
    setForm({ name: "", category: "client_msa", bodyHtml: "<h2>Agreement Title</h2>\n<p>Between {{company_name}} and {{client_company}}...</p>", defaultTermMonths: 12, defaultAutoRenew: true });
    setShowModal(true);
  }

  function openEdit(t: Template) {
    setEditing(t);
    setForm({ name: t.name, category: t.category, bodyHtml: t.bodyHtml, defaultTermMonths: t.defaultTermMonths, defaultAutoRenew: t.defaultAutoRenew });
    setShowModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/contracts/templates/${editing.id}`, form);
        toast.success("Template updated");
      } else {
        await api.post("/contracts/templates", form);
        toast.success("Template created");
      }
      setShowModal(false);
      await load();
    } catch {
      toast.error("Failed to save template");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.delete(`/contracts/templates/${id}`);
      toast.info("Template deleted");
      await load();
    } catch {
      toast.error("Failed to delete template");
    }
  }

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Contract Templates"
        description="Reusable templates for Client MSAs, SOWs, NDAs, Referral Partners, and Channel Partners."
        icon={<FileText size={22} />}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/contracts" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <ArrowLeft size={14} /> Back to Contracts
            </Link>
            <button type="button" onClick={openNew} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700">
              <Plus size={14} /> New Template
            </button>
          </div>
        }
      />

      {loading ? (
        <div className="flex justify-center py-12 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin text-teal-600" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.name}</h3>
                  <span className="mt-1 inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    {t.category.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => openEdit(t)} className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:text-slate-200">
                    Edit
                  </button>
                  <button type="button" onClick={() => handleDelete(t.id)} className="rounded-lg border border-slate-200 p-1.5 text-rose-600 hover:border-rose-500 dark:border-slate-700">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              <p className="mt-3 line-clamp-3 text-xs text-slate-500 dark:text-slate-400">
                {t.bodyHtml.replace(/<[^>]+>/g, " ")}
              </p>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setShowModal(false)}>
          <form onSubmit={handleSave} onClick={(e) => e.stopPropagation()} className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between bg-slate-900 px-6 py-4 text-white">
              <h3 className="text-sm font-bold">{editing ? "Edit Template" : "New Contract Template"}</h3>
              <button type="button" onClick={() => setShowModal(false)}><X size={16} /></button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Template Name *
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Category
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
                    <option value="client_msa">Client MSA / SOW</option>
                    <option value="sow">Statement of Work</option>
                    <option value="nda">NDA</option>
                    <option value="referral_partner">Referral Partner Agreement</option>
                    <option value="channel_partner">Channel Partner Agreement</option>
                  </select>
                </label>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">Insert Merge Variable:</p>
                <div className="flex flex-wrap gap-1.5">
                  {MERGE_VARS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, bodyHtml: `${prev.bodyHtml} ${v}` }))}
                      className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-teal-700 hover:bg-teal-50 dark:bg-slate-800 dark:text-teal-300"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Document HTML Body *
                <textarea
                  required
                  rows={10}
                  value={form.bodyHtml}
                  onChange={(e) => setForm({ ...form, bodyHtml: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                <CheckCircle2 size={14} /> {saving ? "Saving..." : "Save Template"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
