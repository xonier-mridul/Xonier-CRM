"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralPublicService } from "@/src/services/referralProgram.service";
import {
  PartnerTypeValue,
  PayoutMethodType,
  PublicJoinConfigDTO,
} from "@/src/types/referral/referralProgram.types";

export default function PublicPartnerJoinPage() {
  const params = useParams();
  const companySlug = String(params?.companySlug || "");

  const [config, setConfig] = useState<PublicJoinConfigDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{
    status: string;
    partnerCode?: string | null;
    autoApproved?: boolean;
  } | null>(null);

  const [form, setForm] = useState({
    fullName: "",
    organizationName: "",
    email: "",
    phone: "",
    password: "",
    partnerType: "referral_partner" as PartnerTypeValue,
    city: "",
    taxId: "",
    secondaryTaxId: "",
    payoutMethod: "bank_transfer" as PayoutMethodType,
    accountHolderName: "",
    bankAccount: "",
    routingCode: "",
    agreementAccepted: false,
    consentConfirmed: false,
    hp: "",
  });

  useEffect(() => {
    if (!companySlug) return;
    ReferralPublicService.getJoinConfig(companySlug)
      .then((res) => setConfig(res.data?.data ?? null))
      .catch((err: any) =>
        setErrorMsg(err?.response?.data?.message || "Partner program not available")
      );
  }, [companySlug]);

  const passwordChecks = {
    length: form.password.length >= 8,
    upper: /[A-Z]/.test(form.password),
    lower: /[a-z]/.test(form.password),
    digit: /\d/.test(form.password),
  };
  const isPasswordValid =
    passwordChecks.length &&
    passwordChecks.upper &&
    passwordChecks.lower &&
    passwordChecks.digit;

  const handleNextStep = () => {
    setStepError(null);
    if (step === 1) {
      if (!form.fullName.trim() || form.fullName.trim().length < 2) {
        setStepError("Please enter your full name (at least 2 characters).");
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
        setStepError("Please enter a valid email address.");
        return;
      }
      if (form.phone.replace(/\D/g, "").length < 6) {
        setStepError("Please enter a valid phone number.");
        return;
      }
      if (!isPasswordValid) {
        setStepError("Password must be 8+ characters with uppercase, lowercase, and at least one number.");
        return;
      }
    }
    setStep((s) => (s + 1) as 1 | 2 | 3);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.agreementAccepted || !form.consentConfirmed) {
      toast.error("Please accept both agreement checkboxes to continue");
      return;
    }
    setSubmitting(true);
    try {
      const res = await ReferralPublicService.applyPartner(companySlug, {
        fullName: form.fullName,
        organizationName: form.organizationName || undefined,
        email: form.email,
        phone: form.phone,
        password: form.password,
        partnerType: form.partnerType,
        city: form.city || undefined,
        country: config?.country || undefined,
        kyc: {
          country: config?.country || undefined,
          taxIdType: config?.kycConfig.taxIdLabel,
          taxId: form.taxId || undefined,
          secondaryTaxIdType: config?.kycConfig.secondaryTaxIdLabel || undefined,
          secondaryTaxId: form.secondaryTaxId || undefined,
          payoutMethod: form.payoutMethod,
          accountHolderName: form.accountHolderName || undefined,
          bankAccount: form.bankAccount || undefined,
          routingCode: form.routingCode || undefined,
        },
        agreementAccepted: form.agreementAccepted,
        consentConfirmed: form.consentConfirmed,
        hp: form.hp || undefined,
      });
      setSubmitted(res.data?.data ?? { status: "pending" });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  if (errorMsg) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#013e4e] p-6 text-white">
        <div className="max-w-md rounded-2xl bg-white/10 p-8 text-center backdrop-blur">
          <h1 className="text-xl font-bold">Partner Program Unavailable</h1>
          <p className="mt-2 text-sm text-cyan-100">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#013e4e] text-sm text-cyan-100">
        Loading partner program...
      </div>
    );
  }

  const matchedPlan =
    config.defaultPlans.find((p) => p.partnerType === form.partnerType) ||
    config.defaultPlans[0];

  return (
    <div className="min-h-screen bg-[#013e4e] text-white">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-6 py-12 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <p className="text-sm font-semibold uppercase tracking-wider text-amber-300">
            {config.companyName} · Partner Program
          </p>
          <h1 className="text-4xl font-bold leading-tight">{config.portalHeadline}</h1>
          <p className="text-base text-cyan-100">{config.portalSubheadline}</p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="font-semibold">Attribution Protection</p>
              <p className="mt-1 text-sm text-cyan-100">
                Registered leads stay locked to you for {config.lockPeriodMonths} months.
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="font-semibold">Dedicated Partner Portal</p>
              <p className="mt-1 text-sm text-cyan-100">
                Track stages, referral link traffic, and payouts in {config.currency}.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white p-6 text-slate-900 shadow-2xl lg:col-span-5 dark:bg-slate-900 dark:text-white">
          {submitted ? (
            <div className="space-y-4 py-6">
              <h2 className="text-2xl font-bold text-[#01728e]">
                {submitted.autoApproved ? "You're Approved!" : "Application Received"}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {submitted.autoApproved
                  ? `Your partner account is active with referral code ${submitted.partnerCode}. You can sign in right now.`
                  : `Thank you for applying to ${config.companyName}. Our team will review your application and notify you once approved.`}
              </p>
              <Link
                href={`/partner/login?company=${config.companySlug}`}
                className="inline-block rounded-lg bg-[#01728e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#015e75]"
              >
                Go to Partner Login
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">
                  {step === 1 ? "1. Account Details" : step === 2 ? "2. Tax & Payout Vault" : "3. Agreement"}
                </h2>
                <span className="text-xs text-slate-500">Step {step} of 3</span>
              </div>

              {/* Honeypot */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.hp}
                onChange={(e) => setForm({ ...form, hp: e.target.value })}
                className="hidden"
                aria-hidden="true"
              />

              {step === 1 && (
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Full Name *
                    <input
                      required
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Email *
                    <input
                      required
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Phone Number *
                    <input
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Portal Password *
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={form.password}
                      onChange={(e) => {
                        setStepError(null);
                        setForm({ ...form, password: e.target.value });
                      }}
                      placeholder="Min 8 chars, upper, lower, digit"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] dark:bg-slate-800/70">
                    <span className={passwordChecks.length ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                      {passwordChecks.length ? "✓" : "•"} 8+ characters
                    </span>
                    <span className={passwordChecks.upper ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                      {passwordChecks.upper ? "✓" : "•"} 1 uppercase (A-Z)
                    </span>
                    <span className={passwordChecks.lower ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                      {passwordChecks.lower ? "✓" : "•"} 1 lowercase (a-z)
                    </span>
                    <span className={passwordChecks.digit ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                      {passwordChecks.digit ? "✓" : "•"} 1 number (0-9)
                    </span>
                  </div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Joining As
                    <select
                      value={form.partnerType}
                      onChange={(e) =>
                        setForm({ ...form, partnerType: e.target.value as PartnerTypeValue })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="referral_partner">Individual Referral Partner</option>
                      <option value="channel_partner">Agency / Channel Partner</option>
                      <option value="reseller">Reseller</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Company / Agency Name (optional)
                    <input
                      value={form.organizationName}
                      onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {config.kycConfig.taxIdLabel}
                    <input
                      value={form.taxId}
                      onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {config.kycConfig.secondaryTaxIdLabel || "Secondary Tax ID"}
                    <input
                      value={form.secondaryTaxId}
                      onChange={(e) => setForm({ ...form, secondaryTaxId: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Payout Method
                    <select
                      value={form.payoutMethod}
                      onChange={(e) =>
                        setForm({ ...form, payoutMethod: e.target.value as PayoutMethodType })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="wire_swift">Wire / SWIFT</option>
                      <option value="ach">ACH</option>
                      <option value="upi">UPI</option>
                      <option value="pix">PIX</option>
                      <option value="paypal">PayPal</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Account Holder Name
                    <input
                      value={form.accountHolderName}
                      onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Account / Payout Number
                    <input
                      value={form.bankAccount}
                      onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Routing / IFSC / SWIFT Code
                    <input
                      value={form.routingCode}
                      onChange={(e) => setForm({ ...form, routingCode: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                  <p className="text-xs text-slate-500">
                    Stored encrypted at rest and displayed masked to company admins.
                  </p>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-3">
                  {matchedPlan && (
                    <div className="rounded-lg border border-[#01728e]/30 bg-[#01728e]/5 p-3 text-xs">
                      <p className="font-semibold text-[#01728e]">{matchedPlan.name}</p>
                      <ul className="mt-1 list-disc pl-4 text-slate-600 dark:text-slate-300">
                        {matchedPlan.rules.map((r, i) => (
                          <li key={i}>
                            {r.eventType.replace(/_/g, " ")}:{" "}
                            {r.rateType === "percentage" ? `${r.value}%` : `${matchedPlan.currency} ${r.value}`}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <p className="font-semibold">{config.agreementTitle}</p>
                    <p className="mt-1 whitespace-pre-line">{config.agreementBody}</p>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.agreementAccepted}
                      onChange={(e) => setForm({ ...form, agreementAccepted: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-[#01728e]"
                    />
                    I accept the {config.agreementTitle} (v{config.agreementVersion}).
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.consentConfirmed}
                      onChange={(e) => setForm({ ...form, consentConfirmed: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-[#01728e]"
                    />
                    I confirm I will only submit contacts who consented to be contacted.
                  </label>
                </div>
              )}

              {stepError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                  {stepError}
                </p>
              )}

              <div className="flex justify-between gap-2 pt-2">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStepError(null);
                      setStep((s) => (s - 1) as 1 | 2 | 3);
                    }}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  >
                    Back
                  </button>
                ) : (
                  <span />
                )}
                {step < 3 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#015e75]"
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#015e75] disabled:opacity-50"
                  >
                    {submitting ? "Submitting..." : "Submit Application"}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
