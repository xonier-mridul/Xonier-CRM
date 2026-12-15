"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { CrmReferralLeadDTO } from "@/src/types/referral/referralProgram.types";

export default function MyReferralLeadsPage() {
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<CrmReferralLeadDTO[]>([]);

  useEffect(() => {
    ReferralAdminService.listMyLeads()
      .then((res) => setLeads(res.data?.data?.leads ?? []))
      .catch((err: any) =>
        toast.error(err?.response?.data?.message || "Failed to load your referral leads")
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program › My Referral Leads
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            My Assigned Partner Leads
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Work partner-sourced leads assigned to you or claimed from the Open Pool.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/referral-program/open-pool"
            className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75]"
          >
            Browse Open Pool
          </Link>
          <Link
            href="/pipeline"
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Sales Pipeline
          </Link>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-700 dark:bg-slate-800/50">
            <tr>
              <th className="px-4 py-3">Lead</th>
              <th className="px-4 py-3">Origin Partner</th>
              <th className="px-4 py-3">Lock</th>
              <th className="px-4 py-3">Stage</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  Loading your referral leads...
                </td>
              </tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No partner leads assigned to you yet. Check the Open Pool to claim available leads.
                </td>
              </tr>
            ) : (
              leads.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900 dark:text-white">{l.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {l.companyName ? `${l.companyName} · ` : ""}
                      {l.phone}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="rounded bg-[#01728e]/10 px-2 py-0.5 font-medium text-[#01728e] dark:text-[#5aa8ba]">
                      {l.originPartnerName}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {l.lockStatus === "locked" ? `${l.daysLeft} days left` : l.lockStatus}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {l.status.replace(/_/g, " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/leads/view/${l.id}`}
                      className="rounded-lg bg-[#01728e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#015e75]"
                    >
                      Work Lead →
                    </Link>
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
