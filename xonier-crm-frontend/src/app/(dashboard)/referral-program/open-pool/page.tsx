"use client";

import React from "react";
import Link from "next/link";
import { useReferralRole } from "@/src/hooks/useReferralRole";

export default function ReferralOpenPoolPage() {
  const { isHigherRole } = useReferralRole();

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
            Partner-sourced leads whose attribution lock window ended without conversion (or were released early by an admin). Any sales team member can claim them while preserving the original partner source.
          </p>
        </div>
        <Link
          href={isHigherRole ? "/referral-program/leads" : "/referral-program/my-leads"}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
        >
          {isHigherRole ? "All Referral Leads" : "My Referral Leads"}
        </Link>
      </div>

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
          The Open Pool is currently empty
        </p>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500 dark:text-slate-400">
          Released partner leads will appear here with one-click atomic claiming so only one sales executive can pick up each lead.
        </p>
      </div>
    </div>
  );
}
