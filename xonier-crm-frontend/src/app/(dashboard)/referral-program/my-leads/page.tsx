"use client";

import React from "react";
import Link from "next/link";

export default function MyReferralLeadsPage() {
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
            Work partner-sourced leads assigned to you. Stage updates automatically notify the referring partner without exposing internal CRM notes.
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

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
          No partner leads assigned to you yet
        </p>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500 dark:text-slate-400">
          When partner-referred leads are routed to you or claimed from the Open Pool, you can progress them across your company&apos;s configured sales stages right here.
        </p>
      </div>
    </div>
  );
}
