"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check, CheckCircle2, Clock, Copy, Download, Eye, FileSignature, FileText,
  LoaderCircle, Plus, RefreshCw, Search, Send, Trash2, Upload, X,
} from "lucide-react";
import api from "@/src/lib/axios";
import PageHeader from "@/src/components/common/PageHeader";
import { toast } from "react-toastify";

interface ContractSigner {
  signerId: string;
  name: string;
  email: string;
  role: string;
  status: string;
  signedAt?: string | null;
}

interface ContractItem {
  id: string;
  contractNumber: string;
  title: string;
  category: string;
  status: string;
  counterpartyName: string;
  counterpartyCompany: string;
  counterpartyEmail: string;
  currency: string;
  contractValue: number;
  startDate?: string;
  endDate?: string;
  hasUploadedPdf?: boolean;
  uploadedFileName?: string | null;
  signers: ContractSigner[];
  createdAt: string;
}

interface ContractTemplate {
  id: string;
  name: string;
  category: string;
  bodyHtml: string;
  defaultTermMonths: number;
  defaultAutoRenew: boolean;
}

interface SigningLink {
  signerId: string;
  name: string;
  email: string;
  signUrl: string;
  emailed: boolean;
}

const statusBadges: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  sent: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800",
  partially_signed: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
  signed: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  expiring_soon: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800",
  expired: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
  declined: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
  voided: "bg-slate-100 text-slate-500 border-slate-200 line-through dark:bg-slate-800 dark:text-slate-400",
};

const categoryLabels: Record<string, string> = {
  client_msa: "Client MSA / SOW",
  sow: "Statement of Work",
  nda: "NDA",
  referral_partner: "Referral Partner",
  channel_partner: "Channel Partner",
  renewal: "Renewal",
};

export default function ContractsPage() {
  const [contracts, setContracts] = useState<ContractItem[]>([]);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [summary, setSummary] = useState({ total: 0, draft: 0, sent: 0, signed: 0, expiringSoon: 0 });
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState("all");
  const [search, setSearch] = useState("");

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [createMode, setCreateMode] = useState<"template" | "upload_pdf">("template");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    title: "",
    category: "client_msa",
    templateId: "",
    counterpartyName: "",
    counterpartyCompany: "",
    counterpartyEmail: "",
    currency: "USD",
    contractValue: 0,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    autoRenew: true,
    sendImmediately: true,
  });

  // Signing links modal
  const [sentLinks, setSentLinks] = useState<SigningLink[] | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tRes] = await Promise.all([
        api.get("/contracts", { params: { status: statusTab === "all" ? undefined : statusTab, search: search || undefined } }),
        api.get("/contracts/templates"),
      ]);
      setContracts(cRes.data?.data?.contracts ?? []);
      setSummary(cRes.data?.data?.summary ?? { total: 0, draft: 0, sent: 0, signed: 0, expiringSoon: 0 });
      const tpls: ContractTemplate[] = tRes.data?.data ?? [];
      setTemplates(tpls);
      if (tpls.length && !form.templateId) {
        setForm((prev) => ({ ...prev, templateId: tpls[0].id, category: tpls[0].category }));
      }
    } catch {
      toast.error("Failed to load contracts");
    } finally {
      setLoading(false);
    }
  }, [statusTab, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.counterpartyName.trim() || !form.counterpartyEmail.trim()) {
      toast.error("Please fill in title, signer name, and signer email");
      return;
    }
    if (createMode === "upload_pdf" && !pdfFile) {
      toast.error("Please select a PDF file to upload");
      return;
    }
    setCreating(true);
    try {
      let created: ContractItem;
      if (createMode === "upload_pdf" && pdfFile) {
        const fd = new FormData();
        fd.append("file", pdfFile);
        fd.append("title", form.title.trim());
        fd.append("category", form.category);
        fd.append("counterpartyName", form.counterpartyName.trim());
        fd.append("counterpartyCompany", form.counterpartyCompany.trim() || form.counterpartyName.trim());
        fd.append("counterpartyEmail", form.counterpartyEmail.trim());
        fd.append("currency", form.currency);
        fd.append("contractValue", String(Number(form.contractValue) || 0));
        fd.append("startDate", form.startDate);
        fd.append("endDate", form.endDate);
        fd.append("autoRenew", String(form.autoRenew));
        const res = await api.post("/contracts/upload-pdf", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        created = res.data.data;
      } else {
        const res = await api.post("/contracts", {
          title: form.title.trim(),
          category: form.category,
          templateId: form.templateId || undefined,
          counterpartyName: form.counterpartyName.trim(),
          counterpartyCompany: form.counterpartyCompany.trim() || form.counterpartyName.trim(),
          counterpartyEmail: form.counterpartyEmail.trim(),
          currency: form.currency,
          contractValue: Number(form.contractValue) || 0,
          startDate: form.startDate,
          endDate: form.endDate,
          autoRenew: form.autoRenew,
        });
        created = res.data.data;
      }
      setShowCreate(false);
      setPdfFile(null);
      if (form.sendImmediately) {
        const sendRes = await api.post(`/contracts/${created.id}/send`);
        setSentLinks(sendRes.data?.data?.signingLinks ?? []);
        toast.success("Contract created & signing link generated!");
      } else {
        toast.success("Contract draft created");
      }
      setForm((prev) => ({ ...prev, title: "", counterpartyName: "", counterpartyCompany: "", counterpartyEmail: "", contractValue: 0 }));
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Failed to create contract");
    } finally {
      setCreating(false);
    }
  }

  async function handleSend(contractId: string) {
    if (sendingId) return;
    setSendingId(contractId);
    try {
      const res = await api.post(`/contracts/${contractId}/send`);
      setSentLinks(res.data?.data?.signingLinks ?? []);
      toast.success("Signing link generated");
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Could not send contract");
    } finally {
      setSendingId(null);
    }
  }

  async function handleDownloadPdf(contract: ContractItem) {
    try {
      const res = await api.get(`/contracts/${contract.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${contract.contractNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to download PDF");
    }
  }

  async function handleRenew(contractId: string) {
    try {
      await api.post(`/contracts/${contractId}/renew`);
      toast.success("Renewal draft created");
      await loadData();
    } catch {
      toast.error("Could not renew contract");
    }
  }

  async function handleVoid(contractId: string) {
    try {
      await api.post(`/contracts/${contractId}/void`);
      toast.info("Contract voided");
      await loadData();
    } catch {
      toast.error("Could not void contract");
    }
  }

  function copyLink(url: string) {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    toast.success("Signing link copied");
    setTimeout(() => setCopiedUrl(null), 2000);
  }

  return (
    <main className="mx-auto max-w-[1500px] space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Contracts & E-Signature"
        description="Send legally verifiable agreements with built-in draw/type e-signature, SHA-256 audit PDFs, and renewal tracking."
        icon={<FileSignature size={22} />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/contracts/templates"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileText size={14} /> Templates ({templates.length})
            </Link>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700"
            >
              <Plus size={14} /> New Contract
            </button>
          </div>
        }
      />

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Total Contracts</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{summary.total}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-blue-600">Awaiting Signature</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-400">{summary.sent}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-emerald-600">Signed &amp; Active</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{summary.signed}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-orange-600">Expiring Soon</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-orange-700 dark:text-orange-400">{summary.expiringSoon}</p>
        </div>
      </div>

      {/* Filters + Table */}
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "draft", label: "Drafts" },
                { id: "sent", label: "Sent" },
                { id: "signed", label: "Signed" },
                { id: "expiring_soon", label: "Expiring Soon" },
              ] as const
            ).map((t) => (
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
              placeholder="Search contract or counterparty..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading contracts...
          </div>
        ) : contracts.length === 0 ? (
          <div className="py-14 text-center">
            <FileSignature className="mx-auto mb-2 h-9 w-9 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No contracts yet</p>
            <p className="mt-1 text-xs text-slate-500">Create your first Client MSA or Partner Agreement and send it for e-signature.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Contract</th>
                  <th className="px-3 py-3">Counterparty</th>
                  <th className="px-3 py-3">Value</th>
                  <th className="px-3 py-3">Term</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {contracts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5">
                      <Link href={`/contracts/${c.id}`} className="font-semibold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-300">
                        {c.title}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono">{c.contractNumber}</span>
                        <span>·</span>
                        <span>{categoryLabels[c.category] || c.category}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{c.counterpartyName}</div>
                      <div className="text-[11px] text-slate-400">{c.counterpartyCompany || c.counterpartyEmail}</div>
                    </td>
                    <td className="px-3 py-3.5 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                      {c.contractValue > 0 ? `${c.currency} ${c.contractValue.toLocaleString()}` : "—"}
                    </td>
                    <td className="px-3 py-3.5 text-xs tabular-nums text-slate-500">
                      {c.startDate || "—"} → {c.endDate || "—"}
                    </td>
                    <td className="px-3 py-3.5">
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadges[c.status] || statusBadges.draft}`}>
                        {c.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          href={`/contracts/${c.id}`}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:text-slate-300"
                          title="View Contract & Audit Trail"
                        >
                          <Eye size={14} />
                        </Link>
                        {["draft", "sent", "partially_signed", "declined"].includes(c.status) && (
                          <button
                            type="button"
                            onClick={() => handleSend(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                            title="Send / Generate E-Sign Link"
                          >
                            <Send size={12} /> {c.status === "draft" ? "Send" : "Link"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(c)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:text-slate-300"
                          title="Download PDF"
                        >
                          <Download size={14} />
                        </button>
                        {["signed", "active", "expiring_soon", "expired"].includes(c.status) && (
                          <button
                            type="button"
                            onClick={() => handleRenew(c.id)}
                            className="rounded-lg border border-slate-200 p-1.5 text-indigo-600 hover:border-indigo-500 dark:border-slate-700"
                            title="Create Renewal Draft"
                          >
                            <RefreshCw size={14} />
                          </button>
                        )}
                        {c.status !== "voided" && c.status !== "signed" && (
                          <button
                            type="button"
                            onClick={() => handleVoid(c.id)}
                            className="rounded-lg border border-slate-200 p-1.5 text-rose-600 hover:border-rose-500 dark:border-slate-700"
                            title="Void Contract"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* New Contract Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 px-6 py-4 text-white">
              <div className="flex items-center gap-3">
                <div className="grid size-9 place-items-center rounded-xl bg-white/15">
                  <FileSignature size={18} className="text-teal-300" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">New Contract for E-Signature</h3>
                  <p className="text-[11px] text-slate-300">Pick a template and generate a zero-cost signing link instantly.</p>
                </div>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-1 text-slate-300 hover:bg-white/10">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {/* Source mode toggle: Template vs Upload PDF */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setCreateMode("template")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    createMode === "template"
                      ? "bg-white text-teal-700 shadow-xs dark:bg-slate-900 dark:text-teal-300"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <FileText size={14} /> From Template
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode("upload_pdf")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    createMode === "upload_pdf"
                      ? "bg-white text-teal-700 shadow-xs dark:bg-slate-900 dark:text-teal-300"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Upload size={14} /> Upload PDF
                </button>
              </div>

              {createMode === "upload_pdf" ? (
                <div className="space-y-3">
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 px-4 py-5 text-center transition hover:bg-teal-50 dark:border-teal-800 dark:bg-teal-950/20">
                    <Upload size={20} className="mb-1.5 text-teal-600" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {pdfFile ? pdfFile.name : "Click to select your PDF contract (max 10 MB)"}
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">
                      {pdfFile
                        ? `${(pdfFile.size / 1024).toFixed(1)} KB · Ready to upload`
                        : "Signer will view this exact PDF & receive a merged signed PDF with Audit Certificate"}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        if (f && f.size > 10 * 1024 * 1024) {
                          toast.error("PDF must be 10 MB or smaller");
                          return;
                        }
                        setPdfFile(f);
                        if (f && !form.title.trim()) {
                          setForm((prev) => ({ ...prev, title: f.name.replace(/\.pdf$/i, "") }));
                        }
                      }}
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Contract Title *
                      <input
                        required
                        className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                        placeholder="e.g. Client NDA — Acme"
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Category
                      <select
                        className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                        value={form.category}
                        onChange={(e) => setForm({ ...form, category: e.target.value })}
                      >
                        <option value="client_msa">Client MSA / SOW</option>
                        <option value="nda">NDA</option>
                        <option value="referral_partner">Referral Partner Agreement</option>
                        <option value="channel_partner">Channel Partner Agreement</option>
                        <option value="renewal">Renewal</option>
                      </select>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Template
                    <select
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                      value={form.templateId}
                      onChange={(e) => {
                        const tpl = templates.find((t) => t.id === e.target.value);
                        setForm((prev) => ({
                          ...prev,
                          templateId: e.target.value,
                          category: tpl?.category || prev.category,
                          title: prev.title || (tpl ? tpl.name : ""),
                        }));
                      }}
                    >
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Contract Title *
                    <input
                      required
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                      placeholder="e.g. Annual SaaS MSA — Acme"
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Signer Name *
                  <input
                    required
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={form.counterpartyName}
                    onChange={(e) => setForm({ ...form, counterpartyName: e.target.value })}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Signer Email *
                  <input
                    required
                    type="email"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={form.counterpartyEmail}
                    onChange={(e) => setForm({ ...form, counterpartyEmail: e.target.value })}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Company Name
                  <input
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={form.counterpartyCompany}
                    onChange={(e) => setForm({ ...form, counterpartyCompany: e.target.value })}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Currency
                  <select
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  >
                    <option value="USD">USD</option>
                    <option value="INR">INR</option>
                    <option value="BRL">BRL</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Value
                  <input
                    type="number"
                    min={0}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={form.contractValue}
                    onChange={(e) => setForm({ ...form, contractValue: Number(e.target.value) || 0 })}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Start Date
                  <input
                    type="date"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  End Date
                  <input
                    type="date"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/50 px-3.5 py-2.5 text-xs font-semibold text-teal-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-200">
                <input
                  type="checkbox"
                  checked={form.sendImmediately}
                  onChange={(e) => setForm({ ...form, sendImmediately: e.target.checked })}
                  className="accent-teal-600"
                />
                Generate e-signature link &amp; send invite immediately
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                Cancel
              </button>
              <button type="submit" disabled={creating} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
                {creating ? <LoaderCircle size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
                {form.sendImmediately ? "Create & Send" : "Save Draft"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shareable Signing Links Modal */}
      {sentLinks && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs" onClick={() => setSentLinks(null)}>
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <CheckCircle2 size={18} className="text-emerald-600" /> E-Signature Link Ready
              </h3>
              <button type="button" onClick={() => setSentLinks(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X size={16} />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Share this secure link directly via Email or WhatsApp. No login required for the signer.
            </p>
            <div className="mt-4 space-y-3">
              {sentLinks.map((item) => (
                <div key={item.signerId} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-white">{item.name} ({item.email})</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.emailed ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {item.emailed ? "Email sent" : "Copy & share link"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      readOnly
                      value={item.signUrl}
                      className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => copyLink(item.signUrl)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      {copiedUrl === item.signUrl ? <Check size={13} /> : <Copy size={13} />}
                      Copy
                    </button>
                    <a
                      href={item.signUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-teal-300 bg-white px-3 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                    >
                      Open
                    </a>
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
