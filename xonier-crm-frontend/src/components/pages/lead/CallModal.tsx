"use client";
import type { CampaignLeadAssignment } from "@/src/types/campaign/campaign.types";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import LeadEditModal from "./LeadEditModal";
import axios from "axios";
import { toast } from "react-toastify";
import { FaWhatsapp } from "react-icons/fa";
import {
  FiCopy,
  FiEdit2,
  FiMail,
  FiMessageSquare,
  FiMinus,
  FiMoreVertical,
  FiPhone,
  FiUser,
  FiX,
} from "react-icons/fi";
import CallService from "@/src/services/call.service";
import LeadService from "@/src/services/lead.service";
import { Lead } from "@/src/types/leads/leads.types";
import {
  CallDisposeResult,
  CallRequestResult,
  CallSession,
} from "@/src/types/call/call.types";

type Tab = "info" | "dispose" | "other";

export interface AutoDialConfig {
  enabled: boolean;
  delaySec?: number;
  nextLeadName?: string | null;
  queueLabel?: string;
  onToggle?: (enabled: boolean) => void;
  onDialNext: () => void;
  onStop?: () => void;
}

interface CallModalProps {
  lead: Lead;
  onClose: () => void;
  /** Called after the agent answers "Was call connected?" so the table can refresh the row. */
  onDisposed?: (leadId: string, connectStatus: string) => void;
  onLeadUnavailable?: () => void;
  onLeadUpdated?: (leadId: string, lead: Partial<Lead>) => void;
  campaignAssignment?: CampaignLeadAssignment;
  campaignId?: string;
  campaignLeadId?: string;
  /** Automatically send the call request to mobile on open (used by campaign auto-dial). */
  autoCall?: boolean;
  /** Optional campaign auto-dial configuration. */
  autoDial?: AutoDialConfig;
}

const LIVE_STATUSES = ["pending", "delivered", "dialing"];
const DISPOSABLE_STATUSES = ["delivered", "dialing", "ended", "failed"];

const getErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const msg = error.response?.data?.message;
    if (typeof msg === "string" && msg) return msg;
  }
  return "Something went wrong. Please try again.";
};

const formatClock = (totalSec: number): string => {
  const m = Math.floor(totalSec / 60).toString().padStart(2, "0");
  const s = Math.floor(totalSec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
};

const formatDateTime = (iso?: string | null): string =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

const DetailRow = ({ label, value }: { label: string; value?: string | null }) => (
  <div className="flex items-start py-2 text-[13px]">
    <span className="w-44 shrink-0 text-slate-500 dark:text-slate-400">{label}:</span>
    <span className="text-slate-800 dark:text-slate-100 break-all">{value || "-"}</span>
  </div>
);

const CallModal = ({
  lead: initialLead,
  onClose,
  onDisposed,
  onLeadUnavailable,
  onLeadUpdated,
  campaignAssignment,
  campaignId,
  campaignLeadId,
  autoCall = false,
  autoDial,
}: CallModalProps) => {
  const [lead, setLead] = useState(initialLead);
  const [editingLead, setEditingLead] = useState(false);
  const [tab, setTab] = useState<Tab>("info");
  const [minimized, setMinimized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [session, setSession] = useState<CallSession | null>(null);
  const [mobileOnline, setMobileOnline] = useState<boolean | null>(null);
  // Opening lead details must be safe: a mobile call is requested only after
  // the agent explicitly presses the Call button in this modal (or autoCall is explicitly active).
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState("");
  const [disposing, setDisposing] = useState<boolean | null>(null);
  const [dialStartedAtMs, setDialStartedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [followUpSaved, setFollowUpSaved] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);

  const autoSwitchedRef = useRef(false);
  const autoCalledRef = useRef(false);
  const requestPendingRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const leadBaselineRef = useRef<{
    connectStatus?: string | null;
    followUpAt?: string | null;
    updatedAt?: string | null;
  }>({
    connectStatus: initialLead.connectStatus ?? null,
    followUpAt: initialLead.followUpAt ?? null,
    updatedAt: initialLead.updatedAt ?? null,
  });

  const sessionId = session?.id;
  const status = session?.status;
  const disposed = Boolean(session?.disposition);
  const autoDialEnabled = Boolean(autoDial?.enabled);
  const autoDialDelay = autoDial?.delaySec ?? 3;
  const hasNextLead = Boolean(autoDial?.nextLeadName);

  // ── send the call request to the mobile app ────────────────────────────────
  const runRequest = useCallback(async () => {
    if (requestPendingRef.current) return;
    requestPendingRef.current = true;
    try {
      const res = await CallService.request(lead.id, campaignId, campaignLeadId);
      const data: CallRequestResult = res.data.data;
      setSession(data.session);
      setMobileOnline(data.mobileOnline);
      if (data.campaignAssignedTo) campaignAssignment?.onAssigned(data.campaignAssignedTo);
    } catch (err) {
      setSession(null);
      const message = getErrorMessage(err);
      if (onLeadUnavailable && axios.isAxiosError(err) && err.response?.status === 404) {
        toast.error(message);
        onLeadUnavailable();
      } else {
        setError(message);
      }
    } finally {
      requestPendingRef.current = false;
      setRequesting(false);
    }
  }, [lead.id, campaignId, campaignLeadId, campaignAssignment, onLeadUnavailable]);

  const handleRetry = () => {
    if (requestPendingRef.current) return;
    setMenuOpen(false);
    setError("");
    setSession(null);
    setDialStartedAtMs(null);
    setRequesting(true);
    autoSwitchedRef.current = false;
    setTab("info");
    runRequest();
  };

  const handleRequestCall = () => {
    if (requestPendingRef.current) return;
    // A completed/failed/cancelled session can be requested again from the
    // same explicit action without closing and reopening the lead details.
    if (session) {
      handleRetry();
      return;
    }

    setError("");
    setRequesting(true);
    runRequest();
  };

  // Auto-dial trigger on mount when advancing to the next campaign lead
  useEffect(() => {
    if (!autoCall || autoCalledRef.current) return;
    autoCalledRef.current = true;
    setError("");
    setRequesting(true);
    void runRequest();
  }, [autoCall, runRequest]);

  const triggerFollowUpComplete = useCallback(
    (connectStatus?: string | null, followUpAt?: string | null) => {
      setFollowUpSaved((already) => {
        if (already) return true;
        if (connectStatus) {
          setLead((prev) => ({
            ...prev,
            connectStatus,
            ...(followUpAt !== undefined ? { followUpAt } : {}),
          }));
          onDisposed?.(lead.id, connectStatus);
        }
        if (autoDialEnabled && hasNextLead) {
          setCountdownSec(autoDialDelay);
        }
        return true;
      });
    },
    [autoDialDelay, autoDialEnabled, hasNextLead, lead.id, onDisposed]
  );

  // ── follow the call + mobile follow-up via WebSocket ──────────────────────
  const monitoringFollowUp =
    autoDialEnabled &&
    Boolean(sessionId) &&
    !followUpSaved &&
    Boolean(status) &&
    ["pending", "delivered", "dialing", "ended", "expired"].includes(status!);
  const waitingForMobileFollowUp = autoDialEnabled && status === "ended" && !followUpSaved;

  useEffect(() => {
    const shouldStayConnected =
      Boolean(sessionId) &&
      !disposed &&
      Boolean(status) &&
      (LIVE_STATUSES.includes(status!) || monitoringFollowUp);
    if (!shouldStayConnected) return;

    // Close any previous socket before opening a new one
    wsRef.current?.close();

    const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
    if (!token) return;

    const baseUrl = (process.env.NEXT_PUBLIC_BASE_URL ?? "").replace(/^http/, "ws");
    const ws = new WebSocket(`${baseUrl}/mobile/ws?token=${token}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string);

        // Backend pushes session_update when mobile reports call_status
        if (msg.event === "session_update" && msg.session?.id === sessionId) {
          const next: CallSession = msg.session;
          setSession(next);
          setMobileOnline(msg.mobileOnline ?? null);

          if (next.status === "dialing") {
            setDialStartedAtMs((prev) => prev ?? Date.now());
          }
          // Jump to dispose tab as soon as call starts / ends
          if (
            !autoSwitchedRef.current &&
            ["dialing", "ended", "failed"].includes(next.status)
          ) {
            autoSwitchedRef.current = true;
            setTab("dispose");
          }
          // Keep socket open on "ended" when auto-dial is waiting for mobile follow-up save
          if (["failed", "cancelled"].includes(next.status) || (next.status === "ended" && !autoDialEnabled)) {
            ws.close();
          }
        }

        // Backend pushes lead_followup_saved when agent saves follow-up on mobile
        if (msg.event === "lead_followup_saved" && msg.leadId === lead.id) {
          triggerFollowUpComplete(msg.connectStatus, msg.followUpAt);
          ws.close();
        }

        // Backend pushes call_cancelled when someone cancels from another tab
        if (msg.event === "call_cancelled" && msg.sessionId === sessionId) {
          setSession((prev) => prev ? { ...prev, status: "cancelled" } : prev);
          ws.close();
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // Silently ignore — socket will be cleaned up in onclose
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [sessionId, status, disposed, autoDialEnabled, monitoringFollowUp, lead.id, triggerFollowUpComplete]);

  // Reliable fallback: capture real lead baseline when call starts, then poll every 2s
  // across ALL call states (even if mobile didn't report "ended" or hit a different worker).
  useEffect(() => {
    if (!monitoringFollowUp || !lead.id) return;
    let stopped = false;
    let baselineReady = Boolean(leadBaselineRef.current.updatedAt);

    const checkLead = async () => {
      try {
        const res = await LeadService.getById(lead.id);
        const latest = res.data?.data;
        if (stopped || !latest) return;

        if (!baselineReady) {
          leadBaselineRef.current = {
            connectStatus: latest.connectStatus ?? null,
            followUpAt: latest.followUpAt ?? null,
            updatedAt: latest.updatedAt ?? null,
          };
          baselineReady = true;
          return;
        }

        const base = leadBaselineRef.current;
        const changed =
          (latest.updatedAt && base.updatedAt && latest.updatedAt !== base.updatedAt) ||
          (latest.connectStatus && latest.connectStatus !== base.connectStatus) ||
          (latest.followUpAt && latest.followUpAt !== base.followUpAt);
        if (changed) {
          triggerFollowUpComplete(latest.connectStatus, latest.followUpAt);
        }
      } catch {
        // retry on next tick
      }
    };

    void checkLead();
    const interval = setInterval(checkLead, 2000);
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [monitoringFollowUp, lead.id, triggerFollowUpComplete]);

  // Cancel countdown if user turns off auto-dial mid-countdown
  useEffect(() => {
    if (!autoDialEnabled && countdownSec !== null) {
      setCountdownSec(null);
    }
  }, [autoDialEnabled, countdownSec]);

  // 3-second auto-dial countdown to next campaign lead
  useEffect(() => {
    if (countdownSec === null) return;
    if (countdownSec <= 0) {
      setCountdownSec(null);
      autoDial?.onDialNext();
      return;
    }
    const timer = setTimeout(() => {
      setCountdownSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdownSec, autoDial]);

  // Recover socket updates missed during reconnects or across server workers.
  useEffect(() => {
    if (!sessionId || disposed || !status || !LIVE_STATUSES.includes(status)) return;
    let stopped = false;
    let fetching = false;
    const refresh = async () => {
      if (fetching) return;
      fetching = true;
      try {
        const res = await CallService.getSession(sessionId);
        const next: CallSession = res.data.data;
        if (stopped || next.id !== sessionId) return;
        setSession((current) => {
          if (current?.id !== sessionId || !LIVE_STATUSES.includes(current.status)) return current;
          if (LIVE_STATUSES.includes(next.status) &&
              LIVE_STATUSES.indexOf(next.status) < LIVE_STATUSES.indexOf(current.status)) return current;
          return next;
        });
        setMobileOnline(next.mobileOnline ?? null);
        if (next.dialedAt) setDialStartedAtMs(Date.parse(next.dialedAt));
        if (!autoSwitchedRef.current && ["dialing", "ended", "failed"].includes(next.status)) {
          autoSwitchedRef.current = true;
          setTab("dispose");
        }
      } catch {
        // Retry temporary network failures on the next interval.
      } finally {
        fetching = false;
      }
    };
    void refresh();
    const interval = setInterval(refresh, 3000);
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [sessionId, status, disposed]);

  // ── live timer ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (status !== "dialing") return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [status]);

  let elapsedSec = 0;
  if (status === "ended" && session?.durationSec != null) {
    elapsedSec = session.durationSec;
  } else if (status === "dialing" && dialStartedAtMs) {
    elapsedSec = Math.max(0, Math.floor((nowMs - dialStartedAtMs) / 1000));
  }

  // ── actions ───────────────────────────────────────────────────────────────
  const handleClose = () => {
    if (session && !session.disposition && ["pending", "delivered"].includes(session.status)) {
      CallService.cancel(session.id).catch(() => undefined);
    }
    onClose();
  };

  const handleCancelRequest = async () => {
    setMenuOpen(false);
    if (!session) return;
    try {
      const res = await CallService.cancel(session.id);
      setSession(res.data.data);
      toast.info("Call request cancelled");
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleDispose = async (connected: boolean) => {
    if (!session) return;
    setDisposing(connected);
    try {
      const res = await CallService.dispose(session.id, connected);
      const data: CallDisposeResult = res.data.data;
      if (data.warning) toast.warning(data.warning);
      else toast.success(connected ? "Marked as connected" : "Marked as not connected");
      onDisposed?.(lead.id, data.connectStatus);
      if (autoDialEnabled && hasNextLead) {
        setFollowUpSaved(true);
        setCountdownSec(autoDialDelay);
      } else {
        onClose();
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDisposing(null);
    }
  };

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(lead.phone);
      toast.success("Number copied");
    } catch {
      toast.error("Could not copy the number");
    }
  };

  // ── status banner text ────────────────────────────────────────────────────
  let banner: { text: string; tone: "info" | "warn" | "ok" | "bad" } = {
    text: "Ready to call. Press the Call button to send the request to your mobile app.",
    tone: "info",
  };
  if (error) banner = { text: error, tone: "bad" };
  else if (requesting) banner = { text: "Sending the call request to your mobile app…", tone: "info" };
  else if (status === "pending")
    banner =
      mobileOnline === false
        ? {
            text: "Your mobile app is not connected. Open the Trakeroo app and keep it logged in, then retry.",
            tone: "warn",
          }
        : { text: "Request sent. Waiting for your mobile app…", tone: "info" };
  else if (status === "delivered") banner = { text: "Mobile app received the request. Opening the dialer…", tone: "info" };
  else if (status === "dialing") banner = { text: "Call in progress on your mobile phone", tone: "ok" };
  else if (status === "ended") banner = { text: `Call ended · ${formatClock(elapsedSec)}`, tone: "ok" };
  else if (status === "failed")
    banner = { text: session?.failureReason || "The call could not be placed from your mobile", tone: "bad" };
  else if (status === "cancelled") banner = { text: "Call request cancelled", tone: "warn" };
  else if (status === "expired")
    banner = { text: "Your mobile app did not respond in time. Please retry.", tone: "warn" };

  const toneClass = {
    info: "bg-[#BAF7FE]/30 text-[#01728e] border-[#BAF7FE] dark:bg-[#01728e]/20 dark:text-[#BAF7FE] dark:border-[#01728e]/60",
    warn: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-800",
    ok: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-200 dark:border-emerald-800",
    bad: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-200 dark:border-red-800",
  }[banner.tone];

  const canRetry = Boolean(error) || (status && ["failed", "cancelled", "expired"].includes(status)) || (status === "pending" && mobileOnline === false);
  const canDispose = Boolean(status && DISPOSABLE_STATUSES.includes(status)) && !disposed;
  const callCardLabel = requesting ? "Sending call request…"
    : status === "pending" ? "Waiting for your mobile app…"
    : status === "delivered" ? "Request received by your mobile app"
    : status === "dialing" ? "Mobile reported call in progress"
    : status === "ended" ? "Call ended"
    : status === "failed" ? "Call failed"
    : status === "cancelled" ? "Call request cancelled"
    : status === "expired" ? "Call request expired"
    : "Ready to call this number";

  const tabs: { key: Tab; label: string }[] = [
    { key: "info", label: "LEAD INFORMATION" },
    { key: "dispose", label: "DISPOSE LEAD" },
    { key: "other", label: "OTHER" },
  ];

  const pillBtn =
    "h-8 min-w-[56px] px-3 rounded-full border border-slate-200 dark:border-slate-600 flex items-center justify-center text-[#01728e] dark:text-[#BAF7FE] hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors";

  // ── minimized floating bar ────────────────────────────────────────────────
  if (minimized) {
    return createPortal(
      <div onClick={(event) => event.stopPropagation()} className="fixed bottom-4 right-4 z-[1000] flex items-center gap-3 rounded-full bg-[#01728e] text-white shadow-2xl pl-3 pr-2 py-2">
        <span className="h-8 w-8 rounded-full bg-white/15 flex items-center justify-center">
          <FiPhone size={15} />
        </span>
        <div className="leading-tight">
          <p className="text-[12px] font-semibold capitalize max-w-[140px] truncate">{lead.fullName}</p>
          <p className="text-[11px] opacity-80">
            {status === "dialing" || status === "ended" ? formatClock(elapsedSec) : banner.text.slice(0, 28)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="text-[12px] font-medium rounded-full bg-white/20 hover:bg-white/30 px-3 py-1.5 transition-colors"
        >
          Maximize
        </button>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div onClick={(event) => event.stopPropagation()} className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Call lead"
        className="relative w-full max-w-[1100px] h-[90vh] bg-white dark:bg-slate-900 rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* header */}
        <div className="relative flex items-center justify-center border-b border-slate-100 dark:border-slate-700 px-4 shrink-0">
          <div className="flex items-center gap-8">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`py-4 text-[12px] font-medium tracking-wide border-b-2 transition-colors ${
                  tab === t.key
                    ? "border-[#01728e] text-[#01728e] dark:text-[#BAF7FE]"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="absolute right-4 flex items-center gap-2">
            <button type="button" onClick={() => setMinimized(true)} className={pillBtn} title="Minimize">
              <FiMinus size={15} />
            </button>
            <button type="button" onClick={handleClose} className={pillBtn} title="Close">
              <FiX size={15} />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="h-8 w-8 rounded-full border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                title="More"
              >
                <FiMoreVertical size={15} />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-10 w-44 rounded-lg border border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg py-1 text-[13px] z-10">
                  <button
                    type="button"
                    onClick={handleRetry}
                    disabled={requesting}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700"
                  >
                    Call again
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRequest}
                    disabled={!status || !["pending", "delivered", "dialing"].includes(status)}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Cancel request
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* live status */}
          <div className={`mb-4 rounded-lg border px-4 py-2.5 text-[13px] flex items-center justify-between gap-3 ${toneClass}`}>
            <span>
              {status === "ended" && waitingForMobileFollowUp
                ? `Call ended · ${formatClock(elapsedSec)} — Waiting for follow-up to be saved on mobile…`
                : banner.text}
            </span>
            {canRetry && (
              <button
                type="button"
                onClick={handleRetry}
                disabled={requesting}
                className="shrink-0 rounded-full border border-current px-3 py-1 text-[12px] font-medium hover:bg-white/50"
              >
                Retry
              </button>
            )}
          </div>

          {/* Campaign Auto-Dial bar */}
          {autoDial && (
            <div className="mb-5 rounded-xl border border-[#01728e]/25 bg-[#01728e]/5 dark:bg-cyan-950/30 dark:border-cyan-800/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`inline-flex h-2.5 w-2.5 rounded-full shrink-0 ${
                    countdownSec !== null
                      ? "bg-emerald-500 animate-ping"
                      : autoDialEnabled
                        ? "bg-[#01728e]"
                        : "bg-slate-400"
                  }`}
                />
                <div className="text-[13px] min-w-0">
                  {countdownSec !== null && hasNextLead ? (
                    <p className="font-semibold text-[#01728e] dark:text-cyan-300">
                      Follow-up saved — dialing{" "}
                      <span className="capitalize">{autoDial.nextLeadName}</span> in{" "}
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-[#01728e] text-white text-xs font-bold">
                        {countdownSec}s
                      </span>
                    </p>
                  ) : autoDialEnabled ? (
                    <p className="text-slate-700 dark:text-slate-200">
                      <span className="font-semibold text-[#01728e] dark:text-cyan-300">Auto-Dial Active</span>
                      {autoDial.queueLabel ? ` · ${autoDial.queueLabel}` : ""}
                      {hasNextLead
                        ? ` · Next: ${autoDial.nextLeadName} (${autoDialDelay}s after follow-up)`
                        : " · Last lead in queue"}
                    </p>
                  ) : (
                    <p className="text-slate-500 dark:text-slate-400">
                      Auto-Dial paused{autoDial.queueLabel ? ` · ${autoDial.queueLabel}` : ""}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {countdownSec !== null && hasNextLead && (
                  <button
                    type="button"
                    onClick={() => {
                      setCountdownSec(null);
                      autoDial.onDialNext();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#01728e] hover:bg-[#015d73] text-white text-xs font-semibold transition-colors"
                  >
                    Dial Now
                  </button>
                )}
                {autoDial.onToggle && (
                  <button
                    type="button"
                    onClick={() => {
                      if (autoDialEnabled) setCountdownSec(null);
                      autoDial.onToggle?.(!autoDialEnabled);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      autoDialEnabled
                        ? "bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                        : "bg-[#01728e] hover:bg-[#015d73] text-white"
                    }`}
                  >
                    {autoDialEnabled ? "Pause Auto-Dial" : "Resume Auto-Dial"}
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === "info" && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* contact name */}
                <div className="rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm px-5 py-4 flex flex-col items-center gap-2 bg-white dark:bg-slate-800">
                  <p className="text-[11px] font-semibold text-[#01728e] dark:text-[#BAF7FE]">Contact Name:</p>
                  <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
                    <FiUser size={16} className="text-slate-400" />
                    <span className="text-[15px] font-semibold capitalize">{lead.fullName || "-"}</span>
                  </div>
                  {lead.companyName && (
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">{lead.companyName}</p>
                  )}
                </div>

                {/* call card — an explicit click is required before any mobile call request */}
                <div className="rounded-xl bg-[#01728e] text-white shadow-md px-5 py-4 flex flex-col items-center gap-2">
                  <p className="text-[11px] font-medium opacity-90">
                    {callCardLabel}
                  </p>
                  <div className="flex items-center justify-between w-full">
                    <button
                      type="button"
                      onClick={copyNumber}
                      className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-white/15 transition-colors"
                      title="Copy number"
                    >
                      <FiCopy size={16} />
                    </button>
                    <span className="flex items-center gap-2 text-[20px] font-semibold tracking-wide">
                      <FiPhone size={17} />
                      {lead.phone}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingLead(true)}
                      className="h-8 w-8 rounded-md flex items-center justify-center hover:bg-white/15 transition-colors"
                      title="Edit lead"
                    >
                      <FiEdit2 size={16} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleRequestCall}
                    disabled={requesting}
                    className="mt-1 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#01728e] shadow-sm transition-colors hover:bg-[#BAF7FE] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <FiPhone size={15} />
                    {requesting ? "Requesting call…" : session ? "Call again" : "Call"}
                  </button>
                </div>

                {/* send message */}
                <div className="rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm px-5 py-4 flex flex-col items-center gap-3 bg-white dark:bg-slate-800">
                  <p className="text-[11px] font-semibold text-[#01728e] dark:text-[#BAF7FE]">Send Message:</p>
                  <div className="flex items-center gap-3">
                    <a
                      href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="h-10 w-10 rounded-lg border border-slate-100 dark:border-slate-600 shadow-sm flex items-center justify-center text-emerald-500 hover:bg-emerald-50 dark:hover:bg-slate-700"
                      title="WhatsApp"
                    >
                      <FaWhatsapp size={20} />
                    </a>
                    <a
                      href={lead.email ? `/emailManagement/mail?to=${encodeURIComponent(lead.email)}&leadId=${encodeURIComponent(lead.id)}` : undefined}
                      className={`h-10 w-10 rounded-lg border border-slate-100 dark:border-slate-600 shadow-sm flex items-center justify-center text-sky-500 hover:bg-sky-50 dark:hover:bg-slate-700 ${
                        lead.email ? "" : "opacity-40 pointer-events-none"
                      }`}
                      title="Send email from CRM"
                    >
                      <FiMail size={19} />
                    </a>
                    <a
                      href={`sms:${lead.phone}`}
                      className="h-10 w-10 rounded-lg border border-slate-100 dark:border-slate-600 shadow-sm flex items-center justify-center text-teal-600 hover:bg-teal-50 dark:hover:bg-slate-700"
                      title="SMS"
                    >
                      <FiMessageSquare size={19} />
                    </a>
                  </div>
                </div>
              </div>

              {/* lead details */}
              <div className="mt-6 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm bg-white dark:bg-slate-800">
                <div className="px-6 pt-3 border-b border-slate-100 dark:border-slate-700">
                  <span className="inline-block pb-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 border-b-2 border-[#01728e]">
                    Lead Details
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-6">
                  <div className="rounded-xl border border-slate-100 dark:border-slate-700 p-5">
                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-700">
                      About
                    </h3>
                    <p className="pt-3 text-[13px] font-semibold text-slate-800 dark:text-slate-100">Basic Details</p>
                    <DetailRow label="Lead Name" value={lead.fullName} />
                    <DetailRow label="Email Address" value={lead.email} />
                    <DetailRow label="Mobile Number" value={lead.phone} />
                    <DetailRow label="Company" value={lead.companyName} />
                    <DetailRow label="Creation Time" value={formatDateTime(lead.createdAt)} />

                    <p className="pt-4 text-[13px] font-semibold text-slate-800 dark:text-slate-100 border-t border-slate-100 dark:border-slate-700 mt-2">
                      Lead Progress
                    </p>
                    <DetailRow label="Status" value={lead.status} />
                    <DetailRow label="Call Status" value={(lead.connectStatus || "not_reached").replace(/_/g, " ")} />
                    <DetailRow label="Source" value={(lead.source || "").replace(/_/g, " ")} />
                    <DetailRow label="Tag" value={lead.dataTag} />
                  </div>

                  <div className="rounded-xl border border-slate-100 dark:border-slate-700 p-5">
                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-700">
                      Timeline
                    </h3>
                    <p className="pt-3 pb-2 text-[13px] font-semibold text-slate-800 dark:text-slate-100">Contact History</p>
                    <ul className="space-y-3 text-[13px] text-slate-700 dark:text-slate-200">
                      {session?.disposedAt && (
                        <li>
                          <span className="text-slate-400 mr-2">{formatDateTime(session.disposedAt)}</span>
                          Marked {session.disposition === "connected" ? "connected" : "not connected"}
                        </li>
                      )}
                      {session?.endedAt && (
                        <li>
                          <span className="text-slate-400 mr-2">{formatDateTime(session.endedAt)}</span>
                          Call ended{session.durationSec != null ? ` · ${formatClock(session.durationSec)}` : ""}
                        </li>
                      )}
                      {session?.dialedAt && (
                        <li>
                          <span className="text-slate-400 mr-2">{formatDateTime(session.dialedAt)}</span>
                          Call started on mobile
                        </li>
                      )}
                      {session?.requestedAt && (
                        <li>
                          <span className="text-slate-400 mr-2">{formatDateTime(session.requestedAt)}</span>
                          Call requested from web
                        </li>
                      )}
                      <li>
                        <span className="text-slate-400 mr-2">{formatDateTime(lead.createdAt)}</span>
                        Lead Created | Source: {(lead.source || "N/A").replace(/_/g, " ")}
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "dispose" && (
            <div className="flex flex-col items-center pt-2">
              <span className="rounded bg-red-100 text-red-800 px-3 py-1 text-[13px] font-medium">
                Time elapsed {formatClock(elapsedSec)}
              </span>

              <div className="mt-6 w-full max-w-[700px] rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm bg-white dark:bg-slate-800 px-8 py-6 text-center">
                <h2 className="text-[17px] font-semibold text-slate-900 dark:text-slate-100">Was call connected?</h2>
                <div className="mt-5 flex items-center justify-center gap-4">
                  <button
                    type="button"
                    disabled={!canDispose || disposing !== null}
                    onClick={() => handleDispose(false)}
                    className="rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-semibold px-7 py-2.5 transition-colors"
                  >
                    {disposing === false ? "Saving…" : "Not Connected"}
                  </button>
                  <button
                    type="button"
                    disabled={!canDispose || disposing !== null}
                    onClick={() => handleDispose(true)}
                    className="rounded-full bg-green-700 hover:bg-green-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-semibold px-7 py-2.5 transition-colors"
                  >
                    {disposing === true ? "Saving…" : "Yes Connected"}
                  </button>
                </div>
                {!canDispose && !disposed && (
                  <p className="mt-4 text-[12px] text-slate-400">
                    You can answer once the call starts on your mobile.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === "other" && (
            <div className="max-w-[640px] mx-auto rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm bg-white dark:bg-slate-800 p-6">
              <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-700">
                Call Details
              </h3>
              <DetailRow label="Call status" value={status} />
              <DetailRow label="Mobile app" value={mobileOnline === null ? "-" : mobileOnline ? "Connected" : "Not connected"} />
              <DetailRow label="Requested at" value={formatDateTime(session?.requestedAt)} />
              <DetailRow label="Call started" value={formatDateTime(session?.dialedAt)} />
              <DetailRow label="Call ended" value={formatDateTime(session?.endedAt)} />
              <DetailRow label="Duration" value={session?.durationSec != null ? formatClock(session.durationSec) : "-"} />
              <DetailRow label="Answer" value={session?.disposition ? session.disposition.replace(/_/g, " ") : "-"} />
              <div className="pt-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={requesting}
                  className="rounded-full border border-[#01728e] text-[#01728e] dark:text-[#BAF7FE] text-[13px] font-medium px-5 py-2 hover:bg-[#BAF7FE]/20 dark:hover:bg-slate-700"
                >
                  Call again
                </button>
                <button
                  type="button"
                  onClick={handleCancelRequest}
                  disabled={!status || !LIVE_STATUSES.includes(status)}
                  className="rounded-full border border-slate-300 text-slate-600 dark:text-slate-300 text-[13px] font-medium px-5 py-2 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Cancel request
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {editingLead && (
        <LeadEditModal
          campaignAssignment={campaignAssignment}
          leadId={lead.id}
          onClose={() => setEditingLead(false)}
          onSaved={(updatedLead) => {
            setLead((current) => ({ ...current, ...updatedLead }));
            onLeadUpdated?.(lead.id, updatedLead);
            setEditingLead(false);
          }}
        />
      )}
    </div>,
    document.body
  );
};

export default CallModal;
