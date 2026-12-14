"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import { ReferralSettingsDTO } from "@/src/types/referral/referralProgram.types";

export default function ReferralAdminLeadsPage() {
  const router = useRouter();
  const { isHigherRole } = useReferralRole();
  const [settings, setSettings] = useState<ReferralSettingsDTO | null>(null);

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    ReferralAdminService.getSettings()
      .then((res) => setSettings(res.data?.data ?? null))
      .catch(() => {});
  }, [isHigherRole, router]);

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
            Track immutable partner origin, active {settings?.lockPeriodMonths ?? 6}-month lock countdowns, soft-match conflicts, and early-release controls.
          </p>
        </div>
        <Link
          href="/leads"
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
        >
          Open All CRM Leads
        </Link>
      </div>

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
          No partner-attributed leads registered yet
        </p>
        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-500 dark:text-slate-400">
          As approved partners submit leads via the Partner Portal or their personal tracking links (Phase 2 attribution engine), every lead will appear here with immutable origin history, lock extensions, and organization soft-match conflict review.
        </p>
      </div>
    </div>
  );
}
