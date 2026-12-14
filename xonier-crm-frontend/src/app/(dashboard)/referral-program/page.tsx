"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import {
  CommissionPlanDTO,
  ReferralPartnerDTO,
  ReferralSettingsDTO,
} from "@/src/types/referral/referralProgram.types";

export default function ReferralOverviewPage() {
  const router = useRouter();
  const { isHigherRole, partnerLimit, partnerUnlimited } = useReferralRole();

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<ReferralSettingsDTO | null>(null);
  const [partners, setPartners] = useState<ReferralPartnerDTO[]>([]);
  const [counts, setCounts] = useState({ total: 0, active: 0, pending: 0, suspended: 0 });
  const [plans, setPlans] = useState<CommissionPlanDTO[]>([]);

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    const load = async () => {
      try {
        const [sRes, pRes, cRes] = await Promise.all([
          ReferralAdminService.getSettings(),
          ReferralAdminService.listPartners(),
          ReferralAdminService.listCommissionPlans(),
        ]);
        setSettings(sRes.data?.data ?? null);
        setPartners(pRes.data?.data?.partners ?? []);
        setCounts(pRes.data?.data?.counts ?? { total: 0, active: 0, pending: 0, suspended: 0 });
        setPlans(cRes.data?.data ?? []);
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to load referral overview");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [isHigherRole, router]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const joinUrl = settings?.companySlug ? `${origin}/partners/${settings.companySlug}/join` : "";
  const portalLoginUrl = settings?.companySlug ? `${origin}/partner/login?company=${settings.companySlug}` : "";

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Unable to copy to clipboard");
    }
  };

  if (!isHigherRole) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program · Admin Overview
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            {settings?.companyName || "Partner Program"}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage external partners, attribution lock rules ({settings?.lockPeriodMonths ?? 6} months), and commission plans.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/referral-program/partners"
            className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75]"
          >
            Manage Partners
          </Link>
          <Link
            href="/referral-program/settings"
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Program Settings
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 border-t-4 border-t-emerald-500 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Active Partners</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">{counts.active}</p>
              <p className="mt-1 text-xs text-slate-500">
                {partnerUnlimited
                  ? "Unlimited plan quota"
                  : partnerLimit !== null
                    ? `Limit: ${partnerLimit} active partners`
                    : "Active on portal"}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 border-t-4 border-t-amber-500 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Pending Applications</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">{counts.pending}</p>
              <Link
                href="/referral-program/partners"
                className="mt-1 inline-block text-xs font-medium text-[#01728e] hover:underline dark:text-[#5aa8ba]"
              >
                Review applications →
              </Link>
            </div>

            <div className="rounded-xl border border-slate-200 border-t-4 border-t-sky-500 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Commission Plans</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">{plans.length}</p>
              <p className="mt-1 text-xs text-slate-500">Currency: {settings?.currency || "USD"}</p>
            </div>

            <div className="rounded-xl border border-slate-200 border-t-4 border-t-violet-500 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Lead Lock Window</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">
                {settings?.lockPeriodMonths ?? 6}m
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Inactivity warn: {settings?.inactivityWarnDays ?? 60} days
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Branded Partner Portal Links
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Share these tenant-scoped URLs so prospective partners can apply and approved partners can sign in.
              </p>
              <div className="mt-4 space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Public Partner Sign-Up Page
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => copyText(joinUrl, "Sign-up link")}
                        className="rounded bg-[#01728e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#015e75]"
                      >
                        Copy
                      </button>
                      {joinUrl && (
                        <a
                          href={joinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                    {joinUrl || "Configure company slug to enable public sign-up"}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      External Partner Portal Login
                    </span>
                    <button
                      onClick={() => copyText(portalLoginUrl, "Portal login URL")}
                      className="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 dark:bg-slate-700"
                    >
                      Copy
                    </button>
                  </div>
                  <p className="mt-1.5 break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                    {portalLoginUrl}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Recent Partners
                </h2>
                <Link
                  href="/referral-program/partners"
                  className="text-xs font-medium text-[#01728e] hover:underline dark:text-[#5aa8ba]"
                >
                  View all
                </Link>
              </div>
              {partners.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">
                  No partners onboarded yet. Invite a partner or share your public sign-up page.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                  {partners.slice(0, 5).map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">{p.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {p.organizationName ? `${p.organizationName} · ` : ""}
                          {p.partnerCode || "Pending approval"}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                          p.status === "active"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : p.status === "pending"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
