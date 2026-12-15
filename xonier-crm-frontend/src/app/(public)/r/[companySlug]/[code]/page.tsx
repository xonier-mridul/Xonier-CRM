"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralPublicService } from "@/src/services/referralProgram.service";
import { PublicReferralLinkDTO } from "@/src/types/referral/referralProgram.types";

export default function PublicReferralCapturePage() {
  const params = useParams();
  const companySlug = String(params?.companySlug || "");
  const code = String(params?.code || "");

  const [info, setInfo] = useState<PublicReferralLinkDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [form, setForm] = useState({
    fullName: "",
    companyName: "",
    phone: "",
    email: "",
    city: "",
    expectedUsers: 10,
    notes: "",
    consentConfirmed: true,
    hp: "",
  });

  useEffect(() => {
    if (!companySlug || !code) return;
    ReferralPublicService.getReferralLink(companySlug, code)
      .then((res) => setInfo(res.data?.data ?? null))
      .catch((err: any) =>
        setErrorMsg(err?.response?.data?.message || "This referral link is invalid or inactive.")
      );
  }, [companySlug, code]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || form.phone.replace(/\D/g, "").length < 6) {
      toast.error("Please enter your name and a valid phone number.");
      return;
    }
    if (!form.consentConfirmed) {
      toast.error("Please confirm you agree to be contacted.");
      return;
    }
    setSubmitting(true);
    try {
      await ReferralPublicService.submitReferralLead(companySlug, code, {
        fullName: form.fullName.trim(),
        companyName: form.companyName.trim() || undefined,
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        city: form.city.trim() || undefined,
        expectedUsers: Number(form.expectedUsers) || 10,
        notes: form.notes.trim() || undefined,
        consentConfirmed: form.consentConfirmed,
        hp: form.hp || undefined,
      });
      setSubmitted(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Could not submit your request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (errorMsg) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#013e4e] p-6 text-white">
        <div className="max-w-md rounded-2xl bg-white/10 p-8 text-center backdrop-blur">
          <h1 className="text-xl font-bold">Referral Link Unavailable</h1>
          <p className="mt-2 text-sm text-cyan-100">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#013e4e] text-sm text-cyan-100">
        Loading...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#013e4e] text-white">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-10 px-6 py-12 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-medium text-cyan-100">
            <span className="h-2 w-2 rounded-full bg-amber-300" />
            Recommended by <strong className="text-white">{info.partnerName}</strong> ({info.partnerCode})
          </div>
          <h1 className="text-4xl font-bold leading-tight">{info.companyName}</h1>
          <p className="text-lg text-cyan-100">{info.headline}</p>
          <p className="text-sm text-cyan-200/90">{info.subheadline}</p>
        </div>

        <div className="rounded-2xl bg-white p-6 text-slate-900 shadow-2xl lg:col-span-5 dark:bg-slate-900 dark:text-white">
          {submitted ? (
            <div className="space-y-3 py-6 text-center">
              <h2 className="text-2xl font-bold text-[#01728e]">Thank you!</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Our team at <strong>{info.companyName}</strong> will contact you shortly to walk you through a personalized demo.
              </p>
              <p className="text-xs text-slate-400">Referred by {info.partnerName}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <h2 className="text-lg font-bold">Request a Demo</h2>
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.hp}
                onChange={(e) => setForm({ ...form, hp: e.target.value })}
                className="hidden"
                aria-hidden="true"
              />
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Your Name *
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Company / Organization
                <input
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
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
                Work Email
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  City
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Team Size
                  <select
                    value={form.expectedUsers}
                    onChange={(e) => setForm({ ...form, expectedUsers: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value={5}>Up to 5</option>
                    <option value={10}>6 – 15</option>
                    <option value={25}>16 – 40</option>
                    <option value={60}>40+</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                What are you looking for? (optional)
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.consentConfirmed}
                  onChange={(e) => setForm({ ...form, consentConfirmed: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#01728e]"
                />
                I agree to be contacted by {info.companyName} regarding my enquiry.
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#01728e] py-2.5 text-sm font-semibold text-white hover:bg-[#015e75] disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Request Demo"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
