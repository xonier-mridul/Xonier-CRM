"use client";
import React, { useState, useEffect, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import { LoginPayload } from "@/src/types";
import { AuthService } from "@/src/services/auth.service";
import extractErrorMessages from "../../utils/error.utils";
import ThemeToggle from "@/src/components/common/ThemeToggle";

const LoginPage = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [err, setErr] = useState<string[] | string | null>(null);
  const [formData, setFormData] = useState<LoginPayload>({
    email: "",
    password: "",
    companyId: "",
  });

  useEffect(() => {
    setMounted(true);
    const companyId = localStorage.getItem("companyId");
    if (companyId) {
      setFormData((prev) => ({
        ...prev,
        companyId,
      }));
    }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (err) setErr(null);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setErr(null);
    try {
      const result = await AuthService.login(formData);
      if (result.status === 200) {
        sessionStorage.setItem("loginMail", formData.email);
        sessionStorage.setItem("companyId", formData.companyId);
        localStorage.setItem("companyId", formData.companyId);
        sessionStorage.setItem("loginPassword", formData.password);
        router.push("/login/verify-otp");
        setFormData({ email: "", password: "", companyId: "" });
        toast.success(result.data.message);
      }
    } catch (error) {
      if (process.env.NEXT_PUBLIC_ENV === "development") {
        console.error(error);
      }
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
      } else {
        setErr(["Something went wrong. Please try again."]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const errorList = Array.isArray(err) ? err : err ? [err] : [];

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white dark:bg-[#090f1a] text-slate-900 dark:text-slate-100">
      {/* Left Brand & Product Showcase Panel */}
      <aside className="hidden lg:flex lg:w-[54%] xl:w-[56%] relative overflow-hidden flex-col justify-between bg-[#06131f] text-white p-12 xl:p-16">
        {/* Subtle Architectural Grid & Ambient Glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 h-[420px] w-[420px] rounded-full bg-cyan-500/20 blur-[120px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 right-0 h-[380px] w-[380px] rounded-full bg-[#01728e]/30 blur-[120px]"
        />

        {/* Top Brand Row */}
        <div className="relative z-10 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center">
            <Image
              src="/images/trakeroo-light.png"
              height={64}
              width={210}
              alt={t("xonier_logo") || "Trakeroo CRM"}
              className="h-12 w-auto object-contain"
              priority
            />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] font-medium tracking-wide text-cyan-200 backdrop-blur-sm">
            <Sparkles className="h-3 w-3 text-cyan-400" />
            Enterprise Revenue OS
          </span>
        </div>

        {/* Center Hero & Glassmorphic SaaS Preview */}
        <div className="relative z-10 my-auto py-10 max-w-xl">
          <h2 className="text-3xl xl:text-[40px] font-semibold tracking-tight leading-[1.15] text-white">
            Close deals faster with{" "}
            <span className="bg-gradient-to-r from-cyan-300 via-teal-200 to-sky-300 bg-clip-text text-transparent">
              unified pipeline intelligence.
            </span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-300/85 max-w-lg">
            Track every lead, automate stage workflows, and engage customers across
            Email, Calls, and WhatsApp — all inside one secure workspace.
          </p>

          {/* Elevated SaaS Product Preview Card */}
          <div className="mt-9 rounded-2xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl shadow-black/40 backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/20">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-medium text-slate-300">Active Pipeline Value</p>
                  <p className="text-lg font-semibold tracking-tight text-white">₹48.6L</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/20">
                +24.8% this quarter
              </span>
            </div>

            {/* Pipeline Stage Bars */}
            <div className="mt-4 grid grid-cols-3 gap-3">
              {[
                { label: "Qualified", value: "42 leads", pct: "w-4/5", color: "bg-cyan-400" },
                { label: "Proposal", value: "19 deals", pct: "w-3/5", color: "bg-sky-400" },
                { label: "Closed Won", value: "14 deals", pct: "w-2/3", color: "bg-emerald-400" },
              ].map((stage) => (
                <div
                  key={stage.label}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3"
                >
                  <p className="text-[11px] text-slate-400">{stage.label}</p>
                  <p className="mt-1 text-sm font-semibold text-white">{stage.value}</p>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div className={`h-full rounded-full ${stage.pct} ${stage.color}`} />
                  </div>
                </div>
              ))}
            </div>

            {/* Omnichannel Sync Strip */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3.5 py-2.5 text-[11.5px] text-slate-300">
              <span className="inline-flex items-center gap-2">
                <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
                WhatsApp &amp; Gmail synced in real time
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Trust Badges */}
        <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-6 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
            2FA OTP Protected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400" />
            Role-Based Access Control
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-cyan-400" />
            Encrypted Cloud Sync
          </span>
        </div>
      </aside>

      {/* Right Authentication Panel */}
      <main className="flex-1 flex flex-col justify-between px-6 py-6 sm:px-10 lg:px-14 xl:px-20 bg-white dark:bg-[#090f1a]">
        {/* Top Utility Bar */}
        <div className="flex items-center justify-between">
          <div className="lg:hidden">
            <Link href="/" className="inline-flex items-center">
              <Image
                src={
                  mounted && resolvedTheme === "dark"
                    ? "/images/trakeroo-light.png"
                    : "/images/trakeroo.png"
                }
                height={52}
                width={176}
                alt={t("xonier_logo") || "Trakeroo CRM"}
                className="h-10 w-auto object-contain"
                priority
              />
            </Link>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <ThemeToggle />
          </div>
        </div>

        {/* Centered Login Form */}
        <div className="mx-auto my-auto w-full max-w-[400px] py-8">
          <div className="mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#01728e] dark:text-cyan-400">
              Workspace Sign In
            </p>
            <h1 className="mt-2 text-[28px] font-semibold tracking-tight text-slate-900 dark:text-white">
              {t("welcome_back_admin") || "Welcome back"}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Sign in with your work email and company ID to continue.
            </p>
          </div>

          {errorList.length > 0 && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
              <div className="space-y-0.5">
                {errorList.map((msg, idx) => (
                  <p key={idx}>{msg}</p>
                ))}
              </div>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            {/* Email Field */}
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-[13px] font-medium text-slate-700 dark:text-slate-200"
              >
                {t("email") || "Email"}
              </label>
              <div className="relative">
                <Mail
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={formData.email}
                  onChange={handleChange}
                  placeholder={t("example_gmail_com") || "name@company.com"}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-[#01728e] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#01728e]/10 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-500 dark:focus:bg-slate-900 dark:focus:ring-cyan-500/15"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-medium text-slate-700 dark:text-slate-200"
                >
                  {t("password_2") || "Password"}
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-[#01728e] hover:text-[#015d73] hover:underline dark:text-cyan-400 dark:hover:text-cyan-300"
                >
                  {t("forgot_password") || "Forgot password?"}
                </Link>
              </div>
              <div className="relative">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-[#01728e] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#01728e]/10 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-500 dark:focus:bg-slate-900 dark:focus:ring-cyan-500/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Company ID Field */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="login-company-id"
                  className="block text-[13px] font-medium text-slate-700 dark:text-slate-200"
                >
                  {t("company_id") || "Company ID"}
                </label>
                <Link
                  href="/forgot-companyId"
                  className="text-xs font-medium text-[#01728e] hover:text-[#015d73] hover:underline dark:text-cyan-400 dark:hover:text-cyan-300"
                >
                  {t("get_companyId") || "Find Company ID"}
                </Link>
              </div>
              <div className="relative">
                <Building2
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-company-id"
                  name="companyId"
                  type="text"
                  value={formData.companyId}
                  onChange={handleChange}
                  placeholder="e.g. XON-4501"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-[#01728e] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#01728e]/10 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-500 dark:focus:bg-slate-900 dark:focus:ring-cyan-500/15"
                />
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || !formData.email || !formData.password}
              className="mt-2 group w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#01728e] to-[#0284a8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#01728e]/25 transition-all hover:from-[#015f77] hover:to-[#01728e] hover:shadow-md hover:shadow-[#01728e]/30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#01728e]/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing in…</span>
                </>
              ) : (
                <>
                  <span>{t("sign_in") || "Sign In"}</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Protected by two-step email OTP verification.
          </p>
        </div>

        {/* Footer Legal Links (Google App Verification) */}
        <footer className="mt-4 flex flex-col items-center justify-between gap-2 border-t border-slate-100 pt-5 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400 sm:flex-row">
          <span>© {new Date().getFullYear()} Trakeroo CRM</span>
          <nav aria-label="Legal links" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
            <a
              href="https://trakeroo.com/privacy_policy"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[#01728e] hover:underline dark:hover:text-cyan-400"
            >
              Privacy Policy
            </a>
            <a
              href="https://trakeroo.com/terms_of_use"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[#01728e] hover:underline dark:hover:text-cyan-400"
            >
              Terms &amp; Conditions
            </a>
            <a
              href="https://trakeroo.com/refund_policy"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[#01728e] hover:underline dark:hover:text-cyan-400"
            >
              Refund Policy
            </a>
          </nav>
        </footer>
      </main>
    </div>
  );
};

export default LoginPage;
