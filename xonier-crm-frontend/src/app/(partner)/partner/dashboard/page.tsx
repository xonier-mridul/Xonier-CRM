"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { PartnerPortalService } from "@/src/services/referralProgram.service";
import {
  PartnerLeadDTO,
  PartnerLeadsSummaryDTO,
  PartnerSessionDTO,
  PayoutMethodType,
} from "@/src/types/referral/referralProgram.types";

type PartnerTab = "overview" | "submit" | "leads" | "plan" | "profile" | "password";

export default function PartnerDashboardPage() {
  const router = useRouter();
  const [session, setSession] = useState<PartnerSessionDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<PartnerTab>("overview");

  // Phase 2: Leads state
  const [leads, setLeads] = useState<PartnerLeadDTO[]>([]);
  const [summary, setSummary] = useState<PartnerLeadsSummaryDTO | null>(null);
  const [leadFilter, setLeadFilter] = useState<"all" | "locked" | "from_link" | "won">("all");
  const [selectedLead, setSelectedLead] = useState<PartnerLeadDTO | null>(null);

  // Submit Lead form state
  const [phoneCheck, setPhoneCheck] = useState<{
    checking: boolean;
    available?: boolean;
    status?: string;
    message?: string;
  }>({ checking: false });
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadForm, setLeadForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    companyName: "",
    city: "",
    projectType: "",
    expectedUsers: 10,
    expectedAnnualValue: 5000,
    notes: "",
    consentConfirmed: false,
  });

  // Profile & KYC state
  const [savingKyc, setSavingKyc] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: "",
    organizationName: "",
    city: "",
    website: "",
  });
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

  // Password state
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwForm, setPwForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmNewPassword: "",
  });

  const loadLeads = useCallback(async () => {
    try {
      const res = await PartnerPortalService.listLeads();
      setLeads(res.data?.data?.leads ?? []);
      setSummary(res.data?.data?.summary ?? null);
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await PartnerPortalService.me();
        const data: PartnerSessionDTO = res.data?.data;
        setSession(data);
        setProfileForm({
          fullName: data.partner.fullName || "",
          organizationName: data.partner.organizationName || "",
          city: data.partner.city || "",
          website: data.partner.website || "",
        });
        setKycForm((prev) => ({
          ...prev,
          payoutMethod: data.partner.kycSummary?.payoutMethod || "bank_transfer",
          accountHolderName: data.partner.kycSummary?.accountHolderName || "",
          bankName: data.partner.kycSummary?.bankName || "",
          routingCodeLabel: data.partner.kycSummary?.routingCodeLabel || "IFSC / SWIFT / Routing",
        }));
        await loadLeads();
      } catch {
        router.replace("/partner/login");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [router, loadLeads]);

  // Debounced live phone duplicate check
  useEffect(() => {
    const raw = leadForm.phone.trim();
    if (raw.replace(/\D/g, "").length < 7) {
      setPhoneCheck({ checking: false });
      return;
    }
    const timer = setTimeout(async () => {
      setPhoneCheck({ checking: true });
      try {
        const res = await PartnerPortalService.checkPhone(raw);
        const data = res.data?.data;
        setPhoneCheck({
          checking: false,
          available: data?.available,
          status: data?.status,
          message: data?.message,
        });
      } catch {
        setPhoneCheck({ checking: false });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [leadForm.phone]);

  const handleLogout = async () => {
    await PartnerPortalService.logout();
    toast.info("Signed out of Partner Portal");
    router.replace("/partner/login");
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneCheck.available) {
      toast.error(phoneCheck.message || "Please enter an available phone number.");
      return;
    }
    if (!leadForm.consentConfirmed) {
      toast.error("Please confirm customer contact consent.");
      return;
    }
    setSubmittingLead(true);
    try {
      const res = await PartnerPortalService.submitLead({
        fullName: leadForm.fullName.trim(),
        phone: leadForm.phone.trim(),
        email: leadForm.email.trim() || undefined,
        companyName: leadForm.companyName.trim() || undefined,
        city: leadForm.city.trim() || undefined,
        projectType: leadForm.projectType.trim() || undefined,
        expectedUsers: Number(leadForm.expectedUsers) || undefined,
        expectedAnnualValue: Number(leadForm.expectedAnnualValue) || 0,
        notes: leadForm.notes.trim() || undefined,
        consentConfirmed: leadForm.consentConfirmed,
      });
      if (res.data?.data?.queuedForReview) {
        toast.info(res.data?.message || "Sent for admin conflict review");
      } else {
        toast.success("Lead registered and locked to your account!");
      }
      setLeadForm({
        fullName: "",
        phone: "",
        email: "",
        companyName: "",
        city: "",
        projectType: "",
        expectedUsers: 10,
        expectedAnnualValue: 5000,
        notes: "",
        consentConfirmed: false,
      });
      setPhoneCheck({ checking: false });
      await loadLeads();
      setActiveTab("leads");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to register lead");
    } finally {
      setSubmittingLead(false);
    }
  };

  const handleRequestExtension = async (leadId: string) => {
    try {
      await PartnerPortalService.requestLockExtension(leadId);
      toast.success("Lock extension request sent to program admin");
      await loadLeads();
      if (selectedLead?.id === leadId) {
        setSelectedLead((prev) => (prev ? { ...prev, extensionRequested: true } : null));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not request extension");
    }
  };

  const handleSaveKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKyc(true);
    try {
      const res = await PartnerPortalService.updateProfile({
        fullName: profileForm.fullName.trim() || undefined,
        organizationName: profileForm.organizationName.trim(),
        city: profileForm.city.trim(),
        website: profileForm.website.trim(),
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
      toast.success("Profile & payout details updated securely");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update details");
    } finally {
      setSavingKyc(false);
    }
  };

  const pwChecks = {
    length: pwForm.newPassword.length >= 8,
    upper: /[A-Z]/.test(pwForm.newPassword),
    lower: /[a-z]/.test(pwForm.newPassword),
    digit: /\d/.test(pwForm.newPassword),
  };
  const isPwValid = pwChecks.length && pwChecks.upper && pwChecks.lower && pwChecks.digit;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPwValid) {
      toast.error("Password must be 8+ characters with uppercase, lowercase, and at least one number");
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmNewPassword) {
      toast.error("New password and confirm password do not match");
      return;
    }
    if (pwForm.currentPassword === pwForm.newPassword) {
      toast.error("New password must be different from your current password");
      return;
    }
    setSavingPassword(true);
    try {
      await PartnerPortalService.changePassword(pwForm);
      setPwForm({ currentPassword: "", newPassword: "", confirmNewPassword: "" });
      toast.success("Password updated successfully");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update password");
    } finally {
      setSavingPassword(false);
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

  const filteredLeads = leads.filter((l) => {
    if (leadFilter === "locked") return l.lockStatus === "locked";
    if (leadFilter === "from_link") return l.channel === "referral_link";
    if (leadFilter === "won") return l.status.toLowerCase() === "won" || l.status.toLowerCase() === "closed_won";
    return true;
  });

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
          {(
            [
              { id: "overview", label: "Dashboard & Link" },
              { id: "submit", label: "Submit a Lead" },
              { id: "leads", label: `My Leads (${leads.length})` },
              { id: "plan", label: "Commission Plan & Tiers" },
              { id: "profile", label: "KYC & Payout Vault" },
              { id: "password", label: "Reset Password" },
            ] as Array<{ id: PartnerTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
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
          <p className="text-xs text-slate-500">
            {partner.partnerCode || "Active"} · {summary?.currentTier || "Silver"}
          </p>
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
              {(!partner.kycSummary?.taxIdMasked || !partner.kycSummary?.bankAccountMasked) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
                  <div>
                    <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                      Complete your Tax & Payout details when ready
                    </p>
                    <p className="text-xs text-amber-700 dark:text-amber-300/80">
                      Add your payout account and tax info so commission payouts can be processed smoothly.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab("profile")}
                    className="rounded-lg bg-[#01728e] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#015e75]"
                  >
                    Complete Details →
                  </button>
                </div>
              )}

              <div className="rounded-2xl bg-gradient-to-r from-[#015b72] to-[#01728e] p-6 text-white shadow-lg">
                <p className="text-xs uppercase tracking-wider text-cyan-100">
                  Your Personal Referral Code & Tracking Link
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-mono text-3xl font-bold tracking-widest">
                      {partner.partnerCode || "PENDING"}
                    </p>
                    <p className="mt-1 break-all text-xs text-cyan-100">{referralUrl}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={copyLink}
                      className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#01728e] hover:bg-cyan-50"
                    >
                      Copy Link
                    </button>
                    {referralUrl && (
                      <a
                        href={referralUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-white/40 px-4 py-2 text-sm font-medium text-white hover:bg-white/10"
                      >
                        Preview Page
                      </a>
                    )}
                    <button
                      onClick={() => setActiveTab("submit")}
                      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-amber-300"
                    >
                      + Submit a Lead
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Forecast Commission</p>
                  <p className="mt-1 text-2xl font-bold text-[#01728e] dark:text-[#5aa8ba]">
                    {company.currency} {(summary?.forecastCommission ?? 0).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Potential: {company.currency} {(summary?.potentialCommission ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Open Locked Leads</p>
                  <p className="mt-1 text-2xl font-bold">{summary?.openLockedCount ?? 0}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {summary?.expiringSoonCount ?? 0} expiring in 30 days
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Link Visits / Leads</p>
                  <p className="mt-1 text-2xl font-bold">
                    {partner.linkVisitsCount} / {summary?.fromLinkCount ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Auto-locked {program.lockPeriodMonths}m</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-xs text-slate-500">Won Deals</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {summary?.wonCount ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Tier: {summary?.currentTier || "Silver"} (+{summary?.tierBonusPct ?? 0}%)
                  </p>
                </div>
              </div>
            </>
          )}

          {activeTab === "submit" && (
            <form
              onSubmit={handleSubmitLead}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <h2 className="text-lg font-semibold">Submit a Referral Lead</h2>
                <p className="text-xs text-slate-500">
                  Phone number is checked live for duplicates. Clean numbers are locked to you for {program.lockPeriodMonths} months.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Customer Phone Number *
                  <input
                    required
                    value={leadForm.phone}
                    onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                    placeholder="e.g. +91 98100 55555 or +1 415 555 2671"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                {phoneCheck.checking && (
                  <p className="mt-1.5 text-xs text-slate-500">Checking availability...</p>
                )}
                {!phoneCheck.checking && phoneCheck.message && (
                  <p
                    className={`mt-1.5 rounded-lg px-3 py-2 text-xs font-medium ${
                      phoneCheck.available
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                        : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                    }`}
                  >
                    {phoneCheck.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Customer Name *
                  <input
                    required
                    value={leadForm.fullName}
                    onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Company / Organization
                  <input
                    value={leadForm.companyName}
                    onChange={(e) => setLeadForm({ ...leadForm, companyName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Email
                  <input
                    type="email"
                    value={leadForm.email}
                    onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  City
                  <input
                    value={leadForm.city}
                    onChange={(e) => setLeadForm({ ...leadForm, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Expected Users / Seats
                  <input
                    type="number"
                    min={1}
                    value={leadForm.expectedUsers}
                    onChange={(e) => setLeadForm({ ...leadForm, expectedUsers: Number(e.target.value) || 1 })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Expected Deal Value ({company.currency})
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={leadForm.expectedAnnualValue}
                    onChange={(e) => setLeadForm({ ...leadForm, expectedAnnualValue: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Notes for the Sales Team
                <textarea
                  rows={3}
                  value={leadForm.notes}
                  onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
                  placeholder="Decision maker, requirements, best time to reach"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>

              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={leadForm.consentConfirmed}
                  onChange={(e) => setLeadForm({ ...leadForm, consentConfirmed: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#01728e]"
                />
                The customer has agreed to be contacted by {company.companyName}.
              </label>

              <button
                type="submit"
                disabled={submittingLead || !phoneCheck.available || !leadForm.consentConfirmed}
                className="rounded-lg bg-[#01728e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#015e75] disabled:opacity-45"
              >
                {submittingLead ? "Registering..." : "Register & Lock Lead"}
              </button>
            </form>
          )}

          {activeTab === "leads" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["all", "All"],
                      ["locked", "Locked"],
                      ["from_link", "From Link"],
                      ["won", "Won"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setLeadFilter(k)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                        leadFilter === k
                          ? "bg-[#01728e] text-white"
                          : "border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setActiveTab("submit")}
                  className="rounded-lg bg-[#01728e] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#015e75]"
                >
                  + Submit Lead
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
                    <tr>
                      <th className="px-4 py-3">Lead</th>
                      <th className="px-4 py-3">Stage</th>
                      <th className="px-4 py-3">Lock</th>
                      <th className="px-4 py-3 text-right">Est. Commission</th>
                      <th className="px-4 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLeads.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          No leads yet. Submit a lead or share your referral link.
                        </td>
                      </tr>
                    ) : (
                      filteredLeads.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900 dark:text-white">{l.fullName}</p>
                            <p className="text-xs text-slate-500">
                              {l.companyName ? `${l.companyName} · ` : ""}
                              {l.channel.replace("_", " ")} · <span className="font-mono">{l.leadId}</span>
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded-full bg-[#01728e]/10 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#01728e] dark:text-[#5aa8ba]">
                              {l.status.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {l.lockStatus === "locked" ? (
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                {l.daysLeft} days left
                              </span>
                            ) : (
                              <span className="capitalize text-slate-500">{l.lockStatus}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right text-xs font-semibold">
                            {l.currency} {l.estimatedCommission.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => setSelectedLead(l)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                            >
                              Timeline
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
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
                <h2 className="text-lg font-semibold">Profile, KYC & Payout Vault</h2>
                <p className="text-xs text-slate-500">
                  Update your basic info and encrypted payout/tax details (current:{" "}
                  {partner.kycSummary?.taxIdMasked || "no tax ID"} /{" "}
                  {partner.kycSummary?.bankAccountMasked || "no payout account"}). Leave encrypted fields blank to keep existing values.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-4 sm:grid-cols-2 dark:border-slate-700">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Full Name
                  <input
                    value={profileForm.fullName}
                    onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Organization / Agency
                  <input
                    value={profileForm.organizationName}
                    onChange={(e) => setProfileForm({ ...profileForm, organizationName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  City
                  <input
                    value={profileForm.city}
                    onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Website
                  <input
                    value={profileForm.website}
                    onChange={(e) => setProfileForm({ ...profileForm, website: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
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

          {activeTab === "password" && (
            <form
              onSubmit={handleChangePassword}
              className="max-w-lg space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <h2 className="text-lg font-semibold">Reset Your Password</h2>
                <p className="text-xs text-slate-500">
                  Update the password for your own Partner Portal account.
                </p>
              </div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Current Password *
                <input
                  required
                  type="password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                New Password *
                <input
                  required
                  type="password"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] dark:bg-slate-800/70">
                <span className={pwChecks.length ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                  {pwChecks.length ? "✓" : "•"} 8+ characters
                </span>
                <span className={pwChecks.upper ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                  {pwChecks.upper ? "✓" : "•"} 1 uppercase (A-Z)
                </span>
                <span className={pwChecks.lower ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                  {pwChecks.lower ? "✓" : "•"} 1 lowercase (a-z)
                </span>
                <span className={pwChecks.digit ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-slate-500"}>
                  {pwChecks.digit ? "✓" : "•"} 1 number (0-9)
                </span>
              </div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Confirm New Password *
                <input
                  required
                  type="password"
                  value={pwForm.confirmNewPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmNewPassword: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <button
                type="submit"
                disabled={savingPassword}
                className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
              >
                {savingPassword ? "Updating..." : "Update Password"}
              </button>
            </form>
          )}
        </div>
      </main>

      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <div>
                <h3 className="text-lg font-semibold">{selectedLead.fullName}</h3>
                <p className="text-xs text-slate-500">
                  {selectedLead.companyName || "Individual"} · {selectedLead.leadId}
                </p>
              </div>
              <button onClick={() => setSelectedLead(null)} className="text-xl text-slate-400">
                ×
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs dark:bg-slate-800/60">
                <div>
                  <span className="text-slate-500">Stage</span>
                  <p className="font-semibold capitalize">{selectedLead.status.replace(/_/g, " ")}</p>
                </div>
                <div>
                  <span className="text-slate-500">Lock</span>
                  <p className="font-semibold">
                    {selectedLead.lockStatus === "locked" ? `${selectedLead.daysLeft}d left` : selectedLead.lockStatus}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Est. Comm</span>
                  <p className="font-semibold">
                    {selectedLead.currency} {selectedLead.estimatedCommission.toLocaleString()}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Milestone History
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

              {selectedLead.lockStatus === "locked" && selectedLead.daysLeft <= 45 && (
                <button
                  disabled={selectedLead.extensionRequested}
                  onClick={() => handleRequestExtension(selectedLead.id)}
                  className="w-full rounded-lg border border-[#01728e] py-2 text-xs font-semibold text-[#01728e] hover:bg-[#01728e]/10 disabled:opacity-50 dark:text-[#5aa8ba]"
                >
                  {selectedLead.extensionRequested ? "Extension Requested" : "Request Lock Extension"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
