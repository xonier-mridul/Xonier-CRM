"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Clock, PhoneCall, PhoneMissed } from "lucide-react";
import api from "@/src/lib/axios";

export interface CallSummary {
  totalCalls: number;
  connectedCalls: number;
  totalTalkTimeSec: number;
  avgDurationSec: number;
  longestCallSec: number;
  zeroDurationCalls: number;
  lastCallAt?: string | null;
  lastCallDurationSec?: number | null;
}

export function formatTalkTime(seconds?: number | null): string {
  const total = Math.max(0, Math.round(seconds || 0));
  if (total === 0) return "0s";
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

export function CallSummaryBadge({
  summary,
  compact = false,
  hideEmpty = false,
}: {
  summary?: CallSummary | null;
  compact?: boolean;
  hideEmpty?: boolean;
}) {
  const calls = summary?.totalCalls ?? 0;
  const talkSec = summary?.totalTalkTimeSec ?? 0;
  const connected = summary?.connectedCalls ?? 0;
  const zeroDur = summary?.zeroDurationCalls ?? 0;

  if (calls === 0) {
    if (hideEmpty) return null;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400 ${
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
        } font-medium`}
        title="No calls logged yet"
      >
        <PhoneCall size={compact ? 10 : 11} />
        No calls
      </span>
    );
  }

  const isZeroTalk = talkSec === 0;
  const isLowAvg = !isZeroTalk && calls >= 3 && talkSec / calls < 20;

  const tone = isZeroTalk
    ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
    : isLowAvg
      ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
      : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";

  const tooltip = [
    `Total calls: ${calls}`,
    `Connected: ${connected}`,
    `Total talk time: ${formatTalkTime(talkSec)}`,
    summary?.avgDurationSec ? `Avg duration: ${formatTalkTime(summary.avgDurationSec)}` : null,
    summary?.longestCallSec ? `Longest call: ${formatTalkTime(summary.longestCallSec)}` : null,
    zeroDur > 0 ? `0s unverified calls: ${zeroDur}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 rounded-full border font-semibold tabular-nums ${tone} ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
      }`}
    >
      {isZeroTalk ? (
        <AlertTriangle size={compact ? 10 : 11} className="shrink-0" />
      ) : (
        <Clock size={compact ? 10 : 11} className="shrink-0" />
      )}
      <span>
        {calls} {calls === 1 ? "call" : "calls"} · {formatTalkTime(talkSec)}
      </span>
    </span>
  );
}

export function CallSummaryStrip({
  summary,
  title = "Call Duration Summary",
}: {
  summary?: CallSummary | null;
  title?: string;
}) {
  const calls = summary?.totalCalls ?? 0;
  const connected = summary?.connectedCalls ?? 0;
  const talkSec = summary?.totalTalkTimeSec ?? 0;
  const avgSec = summary?.avgDurationSec ?? 0;
  const longestSec = summary?.longestCallSec ?? 0;
  const zeroDur = summary?.zeroDurationCalls ?? 0;

  return (
    <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-gray-600 dark:bg-gray-800/70">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          <Clock size={14} className="text-teal-600 dark:text-teal-400" />
          {title}
        </span>
        {calls > 0 && talkSec === 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            <AlertTriangle size={12} /> {calls} calls marked with 0s talk time
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Calls</p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">{calls}</p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Connected</p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{connected}</p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Talk Time</p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-teal-700 dark:text-teal-300">{formatTalkTime(talkSec)}</p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg Duration</p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">{formatTalkTime(avgSec)}</p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Longest Call</p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">{formatTalkTime(longestSec)}</p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900/60">
          <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <PhoneMissed size={11} className="text-rose-500" /> 0s Unverified
          </p>
          <p className={`mt-0.5 text-base font-bold tabular-nums ${zeroDur > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"}`}>
            {zeroDur}
          </p>
        </div>
      </div>
    </div>
  );
}

interface LinkedCallItem {
  id: string;
  agentName?: string | null;
  status: string;
  disposition?: string | null;
  connectStatus?: string | null;
  durationSec?: number | null;
  feedback?: string | null;
  endedAt?: string | null;
  dialedAt?: string | null;
  requestedAt?: string | null;
}

export function LinkedLeadCallHistory({ leadId }: { leadId?: string | null }) {
  const [calls, setCalls] = useState<LinkedCallItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!leadId) return;
    let active = true;
    setLoading(true);
    api
      .get(`/call/lead/${leadId}/history`)
      .then((res) => {
        if (!active) return;
        const list = res.data?.data?.calls ?? res.data?.data ?? [];
        setCalls(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (active) setCalls([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [leadId]);

  if (!leadId) return null;

  return (
    <div className="mt-6 border-t border-slate-200 pt-5 dark:border-gray-600">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
        <PhoneCall size={15} className="text-teal-600 dark:text-teal-400" />
        Linked Lead Call History ({calls.length})
      </h4>
      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">Loading call history...</p>
      ) : calls.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">No calls recorded on the linked lead yet.</p>
      ) : (
        <div className="space-y-2">
          {calls.slice(0, 15).map((call) => {
            const at = call.endedAt || call.dialedAt || call.requestedAt;
            const dur = call.durationSec ?? 0;
            const connected = call.disposition === "connected" || dur > 0;
            return (
              <div
                key={call.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-gray-600 dark:bg-gray-800/60"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {call.agentName || "Agent"}
                    </span>
                    <span className="capitalize text-slate-500 dark:text-slate-400">
                      {(call.connectStatus || call.disposition || call.status || "called").replace(/_/g, " ")}
                    </span>
                    {at && (
                      <span className="text-[11px] text-slate-400">
                        · {new Date(at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {call.feedback && (
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{call.feedback}</p>
                  )}
                </div>
                {dur > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <Clock size={11} /> {formatTalkTime(dur)}
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      connected
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                        : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                    }`}
                  >
                    0s unverified
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
