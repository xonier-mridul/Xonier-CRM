"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import { CrmReferralLeadDTO } from "@/src/types/referral/referralProgram.types";

export default function ReferralOpenPoolPage() {
  const { isHigherRole } = useReferralRole();
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<CrmReferralLeadDTO[]>([]);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ReferralAdminService.listOpenPool();
      setLeads(res.data?.data?.leads ?? []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load Open Pool");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPool();
  }, [loadPool]);

  const handleClaim = async (leadId: string) => {
    setClaimingId(leadId);
    try {
      await ReferralAdminService.claimOpenPoolLead(leadId);
      toast.success("Lead claimed into your pipeline!");
      loadPool();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not claim lead");
      loadPool();
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program › Open Pool
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            Released Referral Leads — Open Pool
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Partner-sourced leads whose attribution lock window ended without conversion (or were released early). Claim a lead with one click — the original partner stays recorded.
          </p>
        </div>
        <Link
          href={isHigherRole ? "/referral-program/leads" : "/referral-program/my-leads"}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
        >
          {isHigherRole ? "All Referral Leads" : "My Referral Leads"}
        </Link>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-700 dark:bg-slate-800/50">
            <tr>
              <th className="px-4 py-3">Lead</th>
              <th className="px-4 py-3">Original Partner</th>
              <th className="px-4 py-3">Release Reason</th>
              <th className="px-4 py-3">Stage</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Loading Open Pool...
                </td>
              </tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  The Open Pool is currently empty. Expired or early-released partner leads appear here.
                </td>
              </tr>
            ) : (
              leads.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900 dark:text-white">{l.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {l.companyName ? `${l.companyName} · ` : ""}
                      {l.city || l.phone}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {l.originPartnerName}
                    </p>
                    <p className="text-slate-500">{l.channel.replace("_", " ")}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {l.releaseReason === "admin_early_release" ? "Released early by admin" : "Lock expired"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {l.status.replace(/_/g, " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      disabled={claimingId === l.id}
                      onClick={() => handleClaim(l.id)}
                      className="rounded-lg bg-[#01728e] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#015e75] disabled:opacity-50"
                    >
                      {claimingId === l.id ? "Claiming..." : "Claim Lead"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
