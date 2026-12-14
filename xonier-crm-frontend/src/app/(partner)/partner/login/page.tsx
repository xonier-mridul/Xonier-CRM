"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "react-toastify";
import { PartnerPortalService } from "@/src/services/referralProgram.service";

function PartnerLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialSlug = searchParams.get("company") || "";

  const [companySlug, setCompanySlug] = useState(initialSlug);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await PartnerPortalService.login({
        email,
        password,
        companySlug: companySlug.trim() || undefined,
      });
      toast.success("Welcome to the Partner Portal");
      router.replace("/partner/dashboard");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Invalid credentials");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#013e4e] via-[#015b72] to-[#01728e] p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl dark:bg-slate-900">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
          External Partner Portal · Restricted Access
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
          Partner Sign In
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Access your referral code, submitted leads, and commission earnings.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Company Workspace Slug (optional if unique email)
            <input
              value={companySlug}
              onChange={(e) => setCompanySlug(e.target.value)}
              placeholder="e.g. acme-corp"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Email *
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="partner@company.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Password *
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#01728e] py-2.5 text-sm font-semibold text-white hover:bg-[#015e75] disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In to Partner Portal"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function PartnerLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#013e4e]" />}>
      <PartnerLoginForm />
    </Suspense>
  );
}
