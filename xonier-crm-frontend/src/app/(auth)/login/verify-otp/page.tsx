"use client";

import React, { FormEvent, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import { toast } from "react-toastify";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { AppDispatch } from "@/src/store";
import { AuthService } from "@/src/services/auth.service";
import { ResendLoginOtpPayload, VerifyLoginOtpPayload } from "@/src/types";
import { login } from "@/src/store/slices/authSlice";
import extractErrorMessages from "@/src/app/utils/error.utils";
import ThemeToggle from "@/src/components/common/ThemeToggle";

const OTP_LENGTH = 6;
const OTP_TIMER = 60;

const VerifyOtpPage = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { resolvedTheme } = useTheme();

  const [mounted, setMounted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [password, setPassword] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [timeLeft, setTimeLeft] = useState<number>(OTP_TIMER);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const otp = digits.join("");

  useEffect(() => {
    setMounted(true);
    const userEmail = sessionStorage.getItem("loginMail");
    const userPassword = sessionStorage.getItem("loginPassword");
    const savedCompanyId = sessionStorage.getItem("companyId");
    if (userEmail) setEmail(userEmail);
    if (savedCompanyId) setCompanyId(savedCompanyId);
    if (userPassword) setPassword(userPassword);
    requestAnimationFrame(() => inputRefs.current[0]?.focus());
  }, []);

  useEffect(() => {
    if (timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [timeLeft]);

  const handleOtpChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, "");
    if (!cleaned && value !== "") return;

    if (cleaned.length > 1) {
      const next = [...digits];
      cleaned
        .slice(0, OTP_LENGTH - index)
        .split("")
        .forEach((char, offset) => {
          next[index + offset] = char;
        });
      setDigits(next);
      const nextFocus = Math.min(index + cleaned.length, OTP_LENGTH - 1);
      inputRefs.current[nextFocus]?.focus();
      if (errors.length) setErrors([]);
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (errors.length) setErrors([]);

    if (cleaned && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        const next = [...digits];
        next[index] = "";
        setDigits(next);
        return;
      }
      if (index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH);
    if (!pasted) return;

    const next = Array(OTP_LENGTH).fill("");
    pasted.split("").forEach((char, idx) => {
      next[idx] = char;
    });
    setDigits(next);
    if (errors.length) setErrors([]);
    inputRefs.current[Math.min(pasted.length, OTP_LENGTH) - 1]?.focus();
  };

  const verifyOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (otp.length !== OTP_LENGTH) {
      toast.error("Please enter 6 digit OTP");
      return;
    }

    setIsLoading(true);
    setErrors([]);

    try {
      const payload: VerifyLoginOtpPayload = {
        email,
        otp: Number(otp),
        password,
        companyId,
      };
      const result = await AuthService.verifyLoginOtp(payload);

      if (result.status === 200) {
        toast.success("Logged in successfully");
        sessionStorage.removeItem("loginMail");
        sessionStorage.removeItem("loginPassword");
        sessionStorage.removeItem("companyId");
        dispatch(login(result.data.data));
        window.location.href = "/dashboard";
      }
    } catch (error: unknown) {
      if (process.env.NEXT_PUBLIC_ENV === "development") {
        console.error(error);
      }
      if (axios.isAxiosError(error)) {
        setErrors(extractErrorMessages(error));
      } else {
        setErrors(["Something went wrong. Please try again."]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const resendOtp = async () => {
    if (resendLoading || timeLeft > 0) return;
    if (!email || !password) {
      setErrors([
        "Session expired. Please go back to the login form and sign in again.",
      ]);
      return;
    }

    setResendLoading(true);
    setErrors([]);
    try {
      const payload: ResendLoginOtpPayload = {
        email,
        password,
        companyId,
      };
      const result = await AuthService.resendOTP(payload);
      if (result.status === 200) {
        toast.success("Verification OTP sent successfully");
        setTimeLeft(OTP_TIMER);
        setDigits(Array(OTP_LENGTH).fill(""));
        requestAnimationFrame(() => inputRefs.current[0]?.focus());
      }
    } catch (error) {
      if (process.env.NEXT_PUBLIC_ENV === "development") {
        console.error(error);
      }
      if (axios.isAxiosError(error)) {
        setErrors(extractErrorMessages(error));
      } else {
        setErrors(["Something went wrong. Please try again."]);
      }
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white dark:bg-[#090f1a] text-slate-900 dark:text-slate-100">
      {/* Left Brand & Security Showcase Panel */}
      <aside className="hidden lg:flex lg:w-[54%] xl:w-[56%] relative overflow-hidden flex-col justify-between bg-[#06131f] text-white p-12 xl:p-16">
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
            Two-Factor Security
          </span>
        </div>

        {/* Center Verification Card */}
        <div className="relative z-10 my-auto py-10 max-w-xl">
          <h2 className="text-3xl xl:text-[40px] font-semibold tracking-tight leading-[1.15] text-white">
            Protecting your team&apos;s{" "}
            <span className="bg-gradient-to-r from-cyan-300 via-teal-200 to-sky-300 bg-clip-text text-transparent">
              revenue &amp; customer data.
            </span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-300/85 max-w-lg">
            Every sign-in is verified with a one-time passcode sent to your
            registered work email, keeping leads, deals, and conversations safe.
          </p>

          <div className="mt-9 rounded-2xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl shadow-black/40 backdrop-blur-md space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/20">
                  <ShieldCheck className="h-4.5 w-4.5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">Session Verification</p>
                  <p className="text-xs text-slate-400">Encrypted 6-digit one-time code</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/20">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Step 2 of 2
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                <p className="text-[11px] text-slate-400">Verification Channel</p>
                <p className="mt-1 text-sm font-medium text-white truncate">
                  {email || "Registered Email"}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3.5">
                <p className="text-[11px] text-slate-400">Workspace ID</p>
                <p className="mt-1 text-sm font-medium text-white truncate">
                  {companyId || "Verified Company"}
                </p>
              </div>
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
            Single-Use Passcode
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-cyan-400" />
            Encrypted Cloud Sync
          </span>
        </div>
      </aside>

      {/* Right OTP Verification Panel */}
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

        {/* Centered OTP Card */}
        <div className="mx-auto my-auto w-full max-w-[420px] py-8">
          <button
            type="button"
            onClick={() => router.back()}
            className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-[#01728e] dark:text-slate-400 dark:hover:text-cyan-400 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("step_back") || "Back to sign in"}
          </button>

          <div className="mb-7">
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 text-[#01728e] ring-1 ring-cyan-100 dark:bg-cyan-950/60 dark:text-cyan-400 dark:ring-cyan-800/50">
              <MailCheck className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#01728e] dark:text-cyan-400">
              Two-Step Verification
            </p>
            <h1 className="mt-1.5 text-[28px] font-semibold tracking-tight text-slate-900 dark:text-white">
              {t("verify_login_otp") || "Verify Login OTP"}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              {t("otp_is_sent_to") || "We sent a 6-digit verification code to"}{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {email || "your email"}
              </span>
            </p>
          </div>

          {errors.length > 0 && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
              <div className="space-y-0.5">
                {errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={verifyOtp} className="space-y-6">
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                Enter 6-digit code
              </label>
              <div className="grid grid-cols-6 gap-2.5 sm:gap-3">
                {Array.from({ length: OTP_LENGTH }).map((_, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      inputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    maxLength={1}
                    aria-label={`OTP digit ${index + 1}`}
                    value={digits[index] || ""}
                    onChange={(e) => handleOtpChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    onPaste={handlePaste}
                    className={`h-13 sm:h-14 w-full rounded-xl border text-center text-lg font-semibold transition-all focus:outline-none focus:ring-4 ${
                      digits[index]
                        ? "border-[#01728e] bg-cyan-50/30 text-slate-900 focus:ring-[#01728e]/15 dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-white dark:focus:ring-cyan-500/20"
                        : "border-slate-200 bg-slate-50/60 text-slate-900 focus:border-[#01728e] focus:bg-white focus:ring-[#01728e]/10 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-white dark:focus:border-cyan-500 dark:focus:bg-slate-900 dark:focus:ring-cyan-500/15"
                    }`}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || otp.length !== OTP_LENGTH}
              className="group w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#01728e] to-[#0284a8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#01728e]/25 transition-all hover:from-[#015f77] hover:to-[#01728e] hover:shadow-md hover:shadow-[#01728e]/30 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#01728e]/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying…</span>
                </>
              ) : (
                <>
                  <span>{t("verify_otp") || "Verify OTP"}</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            {timeLeft > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                <Clock className="h-3.5 w-3.5 text-[#01728e] dark:text-cyan-400" />
                {t("resend_otp_in") || "Resend OTP in"}{" "}
                <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {timeLeft}s
                </span>
              </span>
            ) : (
              <button
                type="button"
                onClick={resendOtp}
                disabled={resendLoading}
                className="inline-flex items-center gap-1.5 font-semibold text-[#01728e] hover:text-[#015d73] hover:underline disabled:opacity-50 dark:text-cyan-400 dark:hover:text-cyan-300 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${resendLoading ? "animate-spin" : ""}`} />
                {resendLoading ? t("sending_3") || "Sending…" : t("resend_otp") || "Resend OTP"}
              </button>
            )}
          </div>
        </div>

        {/* Footer Legal Links */}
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

export default VerifyOtpPage;
