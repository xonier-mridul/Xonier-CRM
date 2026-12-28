"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, Check, CheckCircle2, Copy, Download, FileSignature,
  LoaderCircle, RefreshCw, Send, ShieldCheck,
} from "lucide-react";
import api from "@/src/lib/axios";
import { toast } from "react-toastify";

interface Signer {
  signerId: string;
  name: string;
  email: string;
  role: string;
  status: string;
  signedAt?: string | null;
  signatureType?: string | null;
  signatureImage?: string | null;
  typedName?: string | null;
  ipAddress?: string | null;
}

interface ContractDetail {
  id: string;
  contractNumber: string;
  title: string;
  category: string;
  status: string;
  counterpartyName: string;
  counterpartyCompany: string;
  currency: string;
  contractValue: number;
  startDate?: string;
  endDate?: string;
  renderedHtml: string;
  hasUploadedPdf?: boolean;
  uploadedFileName?: string | null;
  documentSha256?: string;
  signers: Signer[];
  auditTrail: Array<{ at: string; actor: string; event: string; ip?: string }>;
}

export default function ContractDetailPage() {
  const params = useParams<{ id: string }>();
  const [contract, setContract] = useState<ContractDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [signingLinks, setSigningLinks] = useState<Array<{ name: string; email: string; signUrl: string }>>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/contracts/${params.id}`);
      setContract(res.data?.data ?? null);
    } catch {
      toast.error("Contract not found");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!contract?.hasUploadedPdf) {
      setPdfPreviewUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    api
      .get(`/contracts/${contract.id}/source-pdf`, { responseType: "blob" })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
        setPdfPreviewUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [contract?.id, contract?.hasUploadedPdf]);

  async function handleSend() {
    if (!contract || sending) return;
    setSending(true);
    try {
      const res = await api.post(`/contracts/${contract.id}/send`);
      setSigningLinks(res.data?.data?.signingLinks ?? []);
      toast.success("Signing link generated");
      await load();
    } catch {
      toast.error("Failed to generate signing link");
    } finally {
      setSending(false);
    }
  }

  async function handlePdf() {
    if (!contract) return;
    const res = await api.get(`/contracts/${contract.id}/pdf`, { responseType: "blob" });
    const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${contract.contractNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
        <LoaderCircle size={18} className="animate-spin text-teal-600" /> Loading contract...
      </div>
    );
  }
  if (!contract) return <p className="p-6 text-sm text-slate-500">Contract not found.</p>;

  return (
    <main className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/contracts" className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
            <ArrowLeft size={13} /> Back to Contracts
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
            <FileSignature size={20} className="text-teal-600" /> {contract.title}
          </h1>
          <p className="text-xs text-slate-500">
            {contract.contractNumber} · {contract.counterpartyCompany || contract.counterpartyName} · {contract.startDate} → {contract.endDate}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {["draft", "sent", "partially_signed"].includes(contract.status) && (
            <button
              type="button"
              onClick={handleSend}
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {sending ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}
              {sending ? "Generating..." : contract.status === "draft" ? "Send for E-Signature" : "Regenerate Link"}
            </button>
          )}
          <button type="button" onClick={handlePdf} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <Download size={13} /> Download Signed PDF
          </button>
        </div>
      </div>

      {signingLinks.length > 0 && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-800 dark:bg-teal-950/30">
          <p className="text-xs font-bold text-teal-900 dark:text-teal-200">Shareable E-Signature Link(s)</p>
          <div className="mt-2 space-y-2">
            {signingLinks.map((l) => (
              <div key={l.email} className="flex items-center gap-2">
                <input readOnly value={l.signUrl} className="h-9 flex-1 rounded-lg border border-teal-200 bg-white px-3 font-mono text-xs dark:border-teal-800 dark:bg-slate-900" />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(l.signUrl);
                    setCopied(l.signUrl);
                    toast.success("Copied!");
                  }}
                  className="inline-flex h-9 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white"
                >
                  {copied === l.signUrl ? <Check size={13} /> : <Copy size={13} />} Copy
                </button>
                <a
                  href={l.signUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-teal-300 bg-white px-3 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                >
                  Open
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Document Preview */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          {contract.hasUploadedPdf ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Uploaded PDF: {contract.uploadedFileName || `${contract.contractNumber}.pdf`}
                </span>
                {pdfPreviewUrl && (
                  <a href={pdfPreviewUrl} target="_blank" rel="noreferrer" className="font-semibold text-teal-600 hover:underline">
                    Open in new tab
                  </a>
                )}
              </div>
              {pdfPreviewUrl ? (
                <iframe
                  src={pdfPreviewUrl}
                  title={contract.title}
                  className="h-[680px] w-full rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700"
                />
              ) : (
                <div className="flex h-64 items-center justify-center gap-2 text-xs text-slate-500">
                  <LoaderCircle size={16} className="animate-spin text-teal-600" /> Loading uploaded PDF...
                </div>
              )}
            </div>
          ) : (
            <div className="prose prose-sm max-w-none dark:prose-invert" dangerouslySetInnerHTML={{ __html: contract.renderedHtml }} />
          )}
        </section>

        {/* Signers + Audit Certificate */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <ShieldCheck size={16} className="text-emerald-600" /> Signatories
            </h2>
            <div className="space-y-3">
              {contract.signers.map((s) => (
                <div key={s.signerId} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white">{s.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${s.status === "signed" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {s.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">{s.email}</p>
                  {s.status === "signed" && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                      {s.signatureType === "drawn" && s.signatureImage ? (
                        <img src={s.signatureImage} alt="Signature" className="h-12 object-contain" />
                      ) : (
                        <p className="font-serif text-lg italic text-slate-900 dark:text-white">{s.typedName || s.name}</p>
                      )}
                      <p className="mt-1 text-[10px] text-slate-400">
                        Signed {s.signedAt ? new Date(s.signedAt).toLocaleString() : ""} · IP {s.ipAddress || "—"}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {contract.documentSha256 && (
              <div className="mt-3 rounded-lg bg-slate-100 p-2.5 dark:bg-slate-950">
                <p className="text-[10px] font-bold uppercase text-slate-500">Integrity SHA-256</p>
                <p className="mt-0.5 break-all font-mono text-[10px] text-slate-600 dark:text-slate-400">{contract.documentSha256}</p>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Audit Trail</h2>
            <ul className="space-y-2 text-xs">
              {contract.auditTrail.map((a, i) => (
                <li key={i} className="border-l-2 border-teal-500 pl-3">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">{a.event}</p>
                  <p className="text-[11px] text-slate-400">
                    {a.actor} · {a.at ? new Date(a.at).toLocaleString() : ""} {a.ip ? `· ${a.ip}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
