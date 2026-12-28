"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import axios from "axios";
import {
  AlertTriangle, CheckCircle2, Download, Eraser, FileSignature,
  LoaderCircle, PenTool, ShieldCheck, Type, XCircle,
} from "lucide-react";

interface PublicSession {
  companyName: string;
  contract: {
    contractNumber: string;
    title: string;
    category: string;
    status: string;
    counterpartyName?: string;
    counterpartyCompany?: string;
    currency?: string;
    contractValue: number;
    startDate?: string;
    endDate?: string;
    renderedHtml: string;
    hasUploadedPdf?: boolean;
    uploadedFileName?: string | null;
    documentSha256?: string;
  };
  signer: {
    name: string;
    email: string;
    role: string;
    status: string;
    signedAt?: string | null;
  };
}

const API_BASE = (process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:8000/api").replace(/\/$/, "");

export default function PublicSignPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [session, setSession] = useState<PublicSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<"drawn" | "typed">("drawn");
  const [typedName, setTypedName] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signedDone, setSignedDone] = useState(false);
  const [declinedDone, setDeclinedDone] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [showDecline, setShowDecline] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    if (!token) return;
    axios
      .get(`${API_BASE}/public/sign/${token}`)
      .then((res) => {
        const data: PublicSession = res.data.data;
        setSession(data);
        setTypedName(data.signer.name || "");
        if (data.signer.status === "signed") setSignedDone(true);
        if (data.signer.status === "declined") setDeclinedDone(true);
      })
      .catch((err) => {
        setError(err?.response?.data?.message || "This signing link is invalid or has expired.");
      })
      .finally(() => setLoading(false));
  }, [token]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  }

  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const p = getPoint(e);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    drawingRef.current = true;
    setHasStroke(true);
  }

  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    const p = getPoint(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function endDraw() {
    drawingRef.current = false;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }

  async function handleSubmit() {
    if (!consent) {
      setError("Please check the electronic signature consent box.");
      return;
    }
    let signatureImage: string | undefined;
    if (mode === "drawn") {
      if (!hasStroke || !canvasRef.current) {
        setError("Please draw your signature in the box.");
        return;
      }
      signatureImage = canvasRef.current.toDataURL("image/png");
    } else if (!typedName.trim()) {
      setError("Please type your full legal name.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await axios.post(`${API_BASE}/public/sign/${token}/submit`, {
        signatureType: mode,
        signatureImage,
        typedName: typedName.trim(),
        consentAccepted: true,
      });
      setSignedDone(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || "Could not submit signature.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecline() {
    setSubmitting(true);
    try {
      await axios.post(`${API_BASE}/public/sign/${token}/decline`, { reason: declineReason });
      setDeclinedDone(true);
      setShowDecline(false);
    } catch {
      setError("Could not decline document.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <LoaderCircle size={20} className="mr-2 animate-spin text-teal-600" /> Loading secure document...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertTriangle size={36} className="mx-auto text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">Signing Link Unavailable</h1>
          <p className="mt-1.5 text-sm text-slate-500">{error || "This link may have expired or been voided."}</p>
        </div>
      </div>
    );
  }

  const pdfUrl = `${API_BASE}/public/sign/${token}/pdf`;

  return (
    <div className="min-h-screen bg-slate-100 py-8 px-4">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Top Trust Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 px-6 py-4 text-white shadow-md">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-teal-500/20 ring-1 ring-teal-400/30">
              <FileSignature size={20} className="text-teal-300" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">{session.companyName}</p>
              <h1 className="text-base font-bold">{session.contract.title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <ShieldCheck size={15} className="text-emerald-400" />
            <span>{session.contract.contractNumber}</span>
          </div>
        </header>

        {signedDone && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={24} className="text-emerald-600" />
              <div>
                <h2 className="text-sm font-bold">Document Signed Electronically</h2>
                <p className="text-xs text-emerald-700">Your signature and tamper-evident audit certificate have been recorded.</p>
              </div>
            </div>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Download size={14} /> Download Signed PDF
            </a>
          </div>
        )}

        {declinedDone && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-800">
            You have declined this document. The sender has been notified.
          </div>
        )}

        {/* Document Body */}
        <article className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
          <div className="mb-5 flex flex-wrap gap-4 border-b border-slate-100 pb-4 text-xs text-slate-500">
            <span><strong>Signer:</strong> {session.signer.name} ({session.signer.email})</span>
            {session.contract.contractValue > 0 && (
              <span><strong>Value:</strong> {session.contract.currency} {session.contract.contractValue.toLocaleString()}</span>
            )}
            <span><strong>Term:</strong> {session.contract.startDate} → {session.contract.endDate}</span>
          </div>
          {session.contract.hasUploadedPdf ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">
                  Document: {session.contract.uploadedFileName || `${session.contract.contractNumber}.pdf`}
                </span>
                <a
                  href={`${API_BASE}/public/sign/${token}/source-pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                >
                  <Download size={13} /> Open PDF in new tab
                </a>
              </div>
              <iframe
                src={`${API_BASE}/public/sign/${token}/source-pdf`}
                title={session.contract.title}
                className="h-[620px] w-full rounded-xl border border-slate-200 bg-slate-50"
              />
            </div>
          ) : (
            <div className="prose prose-sm max-w-none text-slate-800" dangerouslySetInnerHTML={{ __html: session.contract.renderedHtml }} />
          )}
        </article>

        {/* E-Signature Pad */}
        {!signedDone && !declinedDone && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Apply Your Electronic Signature</h2>
                <p className="text-xs text-slate-500">Draw your signature or type your legal name below.</p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setMode("drawn")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === "drawn" ? "bg-white text-teal-800 shadow-xs" : "text-slate-600"}`}
                >
                  <PenTool size={13} /> Draw
                </button>
                <button
                  type="button"
                  onClick={() => setMode("typed")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === "typed" ? "bg-white text-teal-800 shadow-xs" : "text-slate-600"}`}
                >
                  <Type size={13} /> Type
                </button>
              </div>
            </div>

            {mode === "drawn" ? (
              <div className="mt-4">
                <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50">
                  <canvas
                    ref={canvasRef}
                    width={720}
                    height={180}
                    onPointerDown={startDraw}
                    onPointerMove={moveDraw}
                    onPointerUp={endDraw}
                    onPointerLeave={endDraw}
                    className="h-44 w-full touch-none cursor-crosshair"
                  />
                  {!hasStroke && (
                    <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-400">
                      Sign here with mouse or touch
                    </span>
                  )}
                </div>
                <div className="mt-2 flex justify-end">
                  <button type="button" onClick={clearCanvas} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600">
                    <Eraser size={13} /> Clear pad
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <input
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  placeholder="Type your full legal name"
                  className="h-11 w-full rounded-xl border border-slate-200 px-4 text-sm text-slate-900 outline-none focus:border-teal-500"
                />
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
                  <p className="font-serif text-3xl italic text-slate-900">{typedName || "Your Signature Preview"}</p>
                </div>
              </div>
            )}

            <label className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-teal-600"
              />
              <span>
                I agree to be legally bound by this agreement and consent to execute it electronically. My timestamp, IP address, and document hash will be recorded on the Certificate of Completion.
              </span>
            </label>

            {error && <p className="mt-3 text-xs font-semibold text-rose-600">{error}</p>}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowDecline(!showDecline)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
              >
                <XCircle size={14} /> Decline to sign
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
              >
                {submitting ? <LoaderCircle size={15} className="animate-spin" /> : <CheckCircle2 size={16} />}
                Sign &amp; Complete Document
              </button>
            </div>

            {showDecline && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
                <input
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder="Optional reason for declining..."
                  className="h-9 w-full rounded-lg border border-rose-200 bg-white px-3 text-xs"
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDecline}
                  className="mt-2 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Confirm Decline
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
