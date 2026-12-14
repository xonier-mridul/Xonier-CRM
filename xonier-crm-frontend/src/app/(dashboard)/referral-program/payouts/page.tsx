"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import { ReferralSettingsDTO } from "@/src/types/referral/referralProgram.types";

export default function ReferralPayoutsPage() {
  const router = useRouter();
  const { isHigherRole, canManagePayouts } = useReferralRole();
  const [settings, setSettings] = useState<ReferralSettingsDTO | null>(null);

  useEffect(() => {
    if (!isHigherRole || !canManagePayouts) {
      router.replace("/referral-program/my-leads");
      return;
    }
    ReferralAdminService.getSettings()
      .then((res) => setSettings(res.data?.data ?? null))
      .catch(() => {});
  }, [isHigherRole, canManagePayouts, router]);

  if (!isHigherRole || !canManagePayouts) return null;

  const currency = settings?.currency || "USD";

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
          Referral Program › Payouts
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
          Commission Ledger & Payout Runs
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Review earned commissions from won partner deals, approve after customer payment, record payout references, and handle clawbacks.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Earned (Pending Approval)", value: `${currency} 0` },
          { label: "Approved (Ready to Pay)", value: `${currency} 0` },
          { label: "Total Paid Out", value: `${currency} 0` },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
        <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
          Commission ledger is ready
        </p>
        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-500 dark:text-slate-400">
          Immutable commission entries will be auto-generated here when partner-attributed Deals close Won and Invoices are marked paid (Phase 3 commission engine).
        </p>
      </div>
    </div>
  );
}
