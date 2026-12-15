"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import {
  CrmReferralLeadDTO,
  ReferralConflictDTO,
} from "@/src/types/referral/referralProgram.types";

export default function ReferralAdminLeadsPage() {
  const router = useRouter();
  const { isHigherRole, canManagePartners } = useReferralRole();

  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<CrmReferralLeadDTO[]>([]);
  const [conflicts, setConflicts] = useState<ReferralConflictDTO[]>([]);
  const [filter, setFilter] = useState<"all" | "locked" | "open_pool" | "from_link" | "converted">("all");
  const [search, setSearch] = useState("");
  const [selectedLead, setSelectedLead] = useState<CrmReferralLeadDTO | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [lRes, cRes] = await Promise.all([
        ReferralAdminService.listLeads({ filter, search }),
        ReferralAdminService.listConflicts("open"),
      ]);
      setLeads(lRes.data?.data?.leads ?? []);
      setConflicts(cRes.data?.data ?? []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load referral leads");
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    loadData();
  }, [isHigherRole, router, loadData]);

  const handleExtend = async (leadId: string) => {
    try {
      await ReferralAdminService.extendLock(leadId, 30);
      toast.success("Lock extended by 30 days");
      setSelectedLead(null);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to extend lock");
    }
  };

  const handleRelease = async (leadId: string) => {
    try {
      await ReferralAdminService.releaseEarly(leadId);
      toast.info("Lead released to Open Pool (original partner kept on record)");
      setSelectedLead(null);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to release lead");
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    action: "keep_original" | "approve_as_new"
  ) => {
    try {
      await ReferralAdminService.resolveConflict(conflictId, action);
      toast.success(
        action === "approve_as_new"
          ? "Approved and registered as a new locked referral lead"
          : "Conflict resolved — original partner ownership kept"
      );
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to resolve conflict");
    }
  };

  if (!isHigherRole) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program › Referral Leads
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            Company-Wide Referral Lead Registry
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track immutable partner origin, active lock countdowns, soft-match conflicts, and early-release controls.
          </p>
        </div>
        <Link
          href="/leads"
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
        >
          Open All CRM Leads
        </Link>
      </div>

      {conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Organization Soft-Match Conflicts ({conflicts.length})
          </h2>
          <div className="mt-3 space-y-3">
            {conflicts.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {c.contactName} · {c.companyName}
                  </p>
                  <p className="text-xs text-slate-500">
                    Submitted by <strong>{c.submittedByPartnerName || "Partner"}</strong> · {c.phone}
                    {c.matchedPartnerName ? ` · Matches lead locked to ${c.matchedPartnerName}` : ""}
                  </p>
                </div>
                {canManagePartners && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleResolveConflict(c.id, "keep_original")}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                    >
                      Same Customer (Keep Original)
                    </button>
                    <button
                      onClick={() => handleResolveConflict(c.id, "approve_as_new")}
                      className="rounded-lg bg-[#01728e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#015e75]"
                    >
                      Different Contact (Register New)
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All"],
                ["locked", "Locked"],
                ["open_pool", "Open Pool"],
                ["from_link", "From Link"],
                ["converted", "Converted to Deal"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  filter === k
                    ? "bg-[#01728e] text-white"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search lead, company, partner, phone..."
            className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-700 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Origin Partner</th>
                <th className="px-4 py-3">Sales Owner</th>
                <th className="px-4 py-3">Lock</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading referral leads...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No referral leads match this filter yet.
                  </td>
                </tr>
              ) : (
                leads.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link
                        href={`/leads/view/${l.id}`}
                        className="font-medium text-slate-900 hover:text-[#01728e] dark:text-white"
                      >
                        {l.fullName}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {l.companyName ? `${l.companyName} · ` : ""}
                        {l.phone}
                      </p>
                      <span className="font-mono text-[11px] text-slate-400">{l.leadId}</span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {l.originPartnerName}
                      </p>
                      <p className="text-slate-500">
                        {l.channel.replace("_", " ")}
                        {l.originPartnerCode ? ` · ${l.originPartnerCode}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {l.claimedBy
                        ? `Claimed: ${l.claimedBy.name}`
                        : l.assignedTo.length
                          ? l.assignedTo.map((u) => u.name).join(", ")
                          : "Unassigned"}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {l.lockStatus === "locked" ? (
                        <div>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {l.daysLeft}d left
                          </span>
                          {l.extensionRequestedAt && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Ext requested
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="capitalize text-slate-500">{l.lockStatus}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#01728e]/10 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#01728e] dark:text-[#5aa8ba]">
                        {l.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => setSelectedLead(l)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                        >
                          Details
                        </button>
                        {canManagePartners && l.lockStatus === "locked" && (
                          <>
                            <button
                              onClick={() => handleExtend(l.id)}
                              className="rounded bg-[#01728e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#015e75]"
                            >
                              +30d
                            </button>
                            <button
                              onClick={() => handleRelease(l.id)}
                              className="rounded border border-rose-300 px-2.5 py-1 text-xs text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                            >
                              Release
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <div>
                <h3 className="text-lg font-semibold">{selectedLead.fullName}</h3>
                <p className="text-xs text-slate-500">
                  {selectedLead.leadId} · Origin: {selectedLead.originPartnerName}
                </p>
              </div>
              <button onClick={() => setSelectedLead(null)} className="text-xl text-slate-400">
                ×
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <p className="rounded-lg border border-dashed border-[#01728e]/50 bg-[#01728e]/5 p-3 text-xs">
                <strong>Immutable Origin:</strong> {selectedLead.originPartnerName} (
                {selectedLead.originPartnerCode || "Portal"}) via{" "}
                {selectedLead.channel.replace("_", " ")}.
              </p>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Ownership & Milestone History
                </p>
                <ul className="space-y-2 border-l-2 border-[#01728e]/30 pl-4 text-xs">
                  {selectedLead.timeline.slice().reverse().map((ev, i) => (
                    <li key={i}>
                      <p className="font-medium text-slate-800 dark:text-slate-200">{ev.message}</p>
                      <p className="text-slate-400">{new Date(ev.at).toLocaleString()}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Link
                  href={`/leads/view/${selectedLead.id}`}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Open Full Lead Record →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
