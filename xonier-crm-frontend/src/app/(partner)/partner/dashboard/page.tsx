"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { PartnerPortalService } from "@/src/services/referralProgram.service";
import { PartnerSessionDTO, PayoutMethodType } from "@/src/types/referral/referralProgram.types";

export default function PartnerDashboardPage() {
  const router = useRouter();
  const [session, setSession] = useState<PartnerSessionDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "plan" | "profile">("overview");
  const [savingKyc, setSavingKyc] = useState(false);

  const [kycForm, setKycForm] = useState({
    taxId: "",
    secondaryTaxId: "",
    payoutMethod: "bank_transfer" as PayoutMethodType,
    accountHolderName: "",
    bankName: "",
    bankAccount: "",
    routingCodeLabel: "IFSC / SWIFT / Routing",
    routingCode: "",
  });

  useEffect(() => {
    const load = async () => {
      try {
        const res = await PartnerPortalService.me();
        const data: PartnerSessionDTO = res.data?.data;
        setSession(data);
        setKycForm((prev) => ({
          ...prev,
          payoutMethod: data.partner.kycSummary?.payoutMethod || "bank_transfer",
          accountHolderName: data.partner.kycSummary?.accountHolderName || "",
          bankName: data.partner.kycSummary?.bankName || "",
          routingCodeLabel: data.partner.kycSummary?.routingCodeLabel || "IFSC / SWIFT / Routing",
        }));
      } catch {
        router.replace("/partner/login");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [router]);

  const handleLogout = async () => {
    await PartnerPortalService.logout();
    toast.info("Signed out of Partner Portal");
    router.replace("/partner/login");
  };

  const handleSaveKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKyc(true);
    try {
      const res = await PartnerPortalService.updateProfile({
        kyc: {
          taxId: kycForm.taxId || undefined,
          secondaryTaxId: kycForm.secondaryTaxId || undefined,
          payoutMethod: kycForm.payoutMethod,
          accountHolderName: kycForm.accountHolderName || undefined,
          bankName: kycForm.bankName || undefined,
          bankAccount: kycForm.bankAccount || undefined,
          routingCodeLabel: kycForm.routingCodeLabel || undefined,
          routingCode: kycForm.routingCode || undefined,
        },
      });
      setSession(res.data?.data ?? session);
      setKycForm((p) => ({ ...p, taxId: "", secondaryTaxId: "", bankAccount: "", routingCode: "" }));
      toast.success("Payout & KYC vault updated securely");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update KYC");
    } finally {
      setSavingKyc(false);
    }
  };

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading Partner Portal...
      </div>
    );
  }

  const { partner, company, commissionPlan, program } = session;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const referralUrl =
    company.slug && partner.partnerCode
      ? `${origin}/r/${company.slug}/${partner.partnerCode}`
      : "";

  const copyLink = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      toast.success("Referral link copied");
    } catch {
      toast.error("Copy failed");
    }
  };

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="w-full border-b border-slate-200 bg-white p-5 md:w-64 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6">
          <p className="text-lg font-bold text-[#01728e] dark:text-[#5aa8ba]">
            {company.companyName}
          </p>
          <p className="text-xs font-medium text-slate-500">Partner Portal · Isolated Workspace</p>
        </div>

        <nav className="flex flex-row gap-1 overflow-x-auto md:flex-col">
          {[
            { id: "overview", label: "Dashboard & Link" },
            { id: "plan", label: "Commission Plan & Tiers" },
            { id: "profile", label: "KYC & Payout Vault" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id as any)}
              className={`rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                activeTab === item.id
                  ? "bg-[#01728e]/10 text-[#01728e] dark:bg-[#01728e]/25 dark:text-[#5aa8ba]"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {partner.fullName}
          </p>
          <p className="text-xs text-slate-500">{partner.partnerCode || "Active"}</p>
          <button
            onClick={handleLogout}
            className="mt-3 w-full rounded-lg border border-slate-300 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
          >
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          {activeTab === "overview" && (
            <>
              <div className="rounded-2xl bg-gradient-to-r from-[#015b72] to-[#01728e] p-6 text-white shadow-lg">
                <p className="text-xs uppercase tracking-wider text-cyan-100">
                  Your Personal Referral Code
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-mono text-3xl font-bold tracking-widest">
                      {partner.partnerCode || "PENDING"}
                    </p>
                    <p className="mt-1 break-all text-xs text-cyan-100">{referralUrl}</p>
                  </div>
                  <button
                    onClick={copyLink}
                    className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#01728e] hover:bg-cyan-50"
                  >
                    Copy Referral Link
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Attribution Lock Window</p>
                  <p className="mt-1 text-2xl font-bold">{program.lockPeriodMonths} Months</p>
                  <p className="mt-1 text-xs text-slate-500">Protected by canonical mobile hash</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Active Commission Plan</p>
                  <p className="mt-1 text-lg font-bold">{commissionPlan?.name || "Standard"}</p>
                  <p className="mt-1 text-xs text-slate-500">Currency: {company.currency}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Link Visits</p>
                  <p className="mt-1 text-2xl font-bold">{partner.linkVisitsCount}</p>
                  <p className="mt-1 text-xs text-slate-500">Tracked referrals</p>
                </div>
              </div>
            </>
          )}

          {activeTab === "plan" && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">
                  {commissionPlan?.name || "Your Commission Plan"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Approval trigger: {commissionPlan?.approvalTrigger || "first_payment"} · Clawback:{" "}
                  {commissionPlan?.clawbackDays ?? 90} days · Withholding tax:{" "}
                  {commissionPlan?.withholdingTaxPct ?? 0}%
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(commissionPlan?.rules || []).map((r, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50"
                    >
                      <p className="text-xs capitalize text-slate-500">
                        {r.eventType.replace(/_/g, " ")}
                      </p>
                      <p className="mt-1 text-2xl font-bold text-[#01728e] dark:text-[#5aa8ba]">
                        {r.rateType === "percentage" ? `${r.value}%` : `${company.currency} ${r.value}`}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">Partner Tiers</h2>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(program.tiers || []).map((t, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                      <p className="font-semibold">{t.name}</p>
                      <p className="text-xs text-slate-500">From {t.minWonDeals} won deals</p>
                      <p className="mt-1 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        +{t.bonusPercent}% bonus
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "profile" && (
            <form
              onSubmit={handleSaveKyc}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <h2 className="text-lg font-semibold">Encrypted KYC & Payout Vault</h2>
                <p className="text-xs text-slate-500">
                  Sensitive tax and banking numbers are encrypted at rest and displayed masked (current:{" "}
                  {partner.kycSummary?.taxIdMasked || "no tax ID"} /{" "}
                  {partner.kycSummary?.bankAccountMasked || "no payout account"}).
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {program.kycConfig.taxIdLabel}
                  <input
                    value={kycForm.taxId}
                    onChange={(e) => setKycForm({ ...kycForm, taxId: e.target.value })}
                    placeholder="Enter new value to update"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {program.kycConfig.secondaryTaxIdLabel || "Secondary Tax ID"}
                  <input
                    value={kycForm.secondaryTaxId}
                    onChange={(e) => setKycForm({ ...kycForm, secondaryTaxId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Payout Method
                  <select
                    value={kycForm.payoutMethod}
                    onChange={(e) =>
                      setKycForm({ ...kycForm, payoutMethod: e.target.value as PayoutMethodType })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="wire_swift">International Wire / SWIFT</option>
                    <option value="ach">ACH</option>
                    <option value="upi">UPI</option>
                    <option value="pix">PIX</option>
                    <option value="paypal">PayPal</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Account Holder Name
                  <input
                    value={kycForm.accountHolderName}
                    onChange={(e) => setKycForm({ ...kycForm, accountHolderName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Account Number / Payout ID
                  <input
                    value={kycForm.bankAccount}
                    onChange={(e) => setKycForm({ ...kycForm, bankAccount: e.target.value })}
                    placeholder="Enter new number to update"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Routing / IFSC / SWIFT Code
                  <input
                    value={kycForm.routingCode}
                    onChange={(e) => setKycForm({ ...kycForm, routingCode: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={savingKyc}
                className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
              >
                {savingKyc ? "Saving..." : "Update Payout Vault"}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
