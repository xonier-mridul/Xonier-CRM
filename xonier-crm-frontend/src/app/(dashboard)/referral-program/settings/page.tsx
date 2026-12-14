"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import {
  LeadAssignStrategy,
  PartnerOnboardingMode,
  PostReleasePolicy,
  ReferralSettingsDTO,
} from "@/src/types/referral/referralProgram.types";

export default function ReferralSettingsPage() {
  const router = useRouter();
  const { isHigherRole, canManageSettings } = useReferralRole();

  const [settings, setSettings] = useState<ReferralSettingsDTO | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    const load = async () => {
      try {
        const res = await ReferralAdminService.getSettings();
        setSettings(res.data?.data ?? null);
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to load referral settings");
      }
    };
    load();
  }, [isHigherRole, router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await ReferralAdminService.updateSettings({
        onboardingMode: settings.onboardingMode,
        lockPeriodMonths: settings.lockPeriodMonths,
        inactivityWarnDays: settings.inactivityWarnDays,
        postReleaseCommissionPolicy: settings.postReleaseCommissionPolicy,
        softMatchOrganizationName: settings.softMatchOrganizationName,
        autoAssignStrategy: settings.autoAssignStrategy,
        tiers: settings.tiers,
        notificationChannels: settings.notificationChannels,
        kycConfig: settings.kycConfig,
        portalHeadline: settings.portalHeadline,
        portalSubheadline: settings.portalSubheadline,
        agreementTitle: settings.agreementTitle,
        agreementBody: settings.agreementBody,
        agreementVersion: settings.agreementVersion,
      });
      setSettings(res.data?.data ?? settings);
      toast.success("Referral program settings saved");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (!isHigherRole) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
          Referral Program › Rules & Settings
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
          Program Rules, Tiers & Regional Compliance
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure ownership lock periods, onboarding mode, region-adaptive KYC/tax labels, partner tiers, and notifications.
        </p>
      </div>

      {settings && (
        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Attribution & Ownership Rules
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Partner Onboarding Mode
                  <select
                    disabled={!canManageSettings}
                    value={settings.onboardingMode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        onboardingMode: e.target.value as PartnerOnboardingMode,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="self_signup_approval">Public Sign-up + Admin Approval</option>
                    <option value="invite_only">Invite Only (Admin Created)</option>
                    <option value="auto_approve">Public Sign-up (Auto-Approve)</option>
                  </select>
                </label>

                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Lead Assignment Strategy
                  <select
                    disabled={!canManageSettings}
                    value={settings.autoAssignStrategy}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        autoAssignStrategy: e.target.value as LeadAssignStrategy,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="round_robin">Round Robin</option>
                    <option value="manual">Manual Assignment</option>
                    <option value="team_pool">Sales Team Pool</option>
                  </select>
                </label>

                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Attribution Lock Period (Months)
                  <input
                    disabled={!canManageSettings}
                    type="number"
                    min={1}
                    max={36}
                    value={settings.lockPeriodMonths}
                    onChange={(e) =>
                      setSettings({ ...settings, lockPeriodMonths: Number(e.target.value) || 6 })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>

                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Inactivity Warning (Days)
                  <input
                    disabled={!canManageSettings}
                    type="number"
                    min={7}
                    max={365}
                    value={settings.inactivityWarnDays}
                    onChange={(e) =>
                      setSettings({ ...settings, inactivityWarnDays: Number(e.target.value) || 60 })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Commission Policy if Lead Converts After Release to Open Pool
                <select
                  disabled={!canManageSettings}
                  value={settings.postReleaseCommissionPolicy}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      postReleaseCommissionPolicy: e.target.value as PostReleasePolicy,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="none">None (0% after lock expiry)</option>
                  <option value="half">Half Commission (50%)</option>
                  <option value="full">Full Commission (100%)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  disabled={!canManageSettings}
                  type="checkbox"
                  checked={settings.softMatchOrganizationName}
                  onChange={(e) =>
                    setSettings({ ...settings, softMatchOrganizationName: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#01728e]"
                />
                Flag same Organization name for conflict review (soft match)
              </label>
            </div>

            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Region-Adaptive KYC & Notification Channels
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Primary Tax ID Label
                  <input
                    disabled={!canManageSettings}
                    value={settings.kycConfig.taxIdLabel}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        kycConfig: { ...settings.kycConfig, taxIdLabel: e.target.value },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Secondary Tax ID Label
                  <input
                    disabled={!canManageSettings}
                    value={settings.kycConfig.secondaryTaxIdLabel || ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        kycConfig: { ...settings.kycConfig, secondaryTaxIdLabel: e.target.value },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              </div>

              <div className="pt-2">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Partner Notification Channels
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {(["inApp", "email", "whatsapp", "sms"] as const).map((ch) => (
                    <label
                      key={ch}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm capitalize dark:border-slate-700"
                    >
                      <span>{ch === "inApp" ? "In-App" : ch}</span>
                      <input
                        disabled={!canManageSettings}
                        type="checkbox"
                        checked={settings.notificationChannels[ch]}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            notificationChannels: {
                              ...settings.notificationChannels,
                              [ch]: e.target.checked,
                            },
                          })
                        }
                        className="h-4 w-4 accent-[#01728e]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Partner Tiers (Automatic Bonus %)
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {settings.tiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="space-y-2 rounded-lg border border-slate-200 p-4 dark:border-slate-700"
                >
                  <input
                    disabled={!canManageSettings}
                    value={tier.name}
                    onChange={(e) => {
                      const next = [...settings.tiers];
                      next[idx] = { ...tier, name: e.target.value };
                      setSettings({ ...settings, tiers: next });
                    }}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm font-semibold dark:border-slate-700 dark:bg-slate-800"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-slate-500">
                      Min Wins
                      <input
                        disabled={!canManageSettings}
                        type="number"
                        min={0}
                        value={tier.minWonDeals}
                        onChange={(e) => {
                          const next = [...settings.tiers];
                          next[idx] = { ...tier, minWonDeals: Number(e.target.value) || 0 };
                          setSettings({ ...settings, tiers: next });
                        }}
                        className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                    <label className="text-xs text-slate-500">
                      Bonus %
                      <input
                        disabled={!canManageSettings}
                        type="number"
                        min={0}
                        step="0.5"
                        value={tier.bonusPercent}
                        onChange={(e) => {
                          const next = [...settings.tiers];
                          next[idx] = { ...tier, bonusPercent: Number(e.target.value) || 0 };
                          setSettings({ ...settings, tiers: next });
                        }}
                        className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Public Onboarding Copy & Agreement
            </h2>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Portal Headline
                <input
                  disabled={!canManageSettings}
                  value={settings.portalHeadline}
                  onChange={(e) => setSettings({ ...settings, portalHeadline: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Agreement Body (Version {settings.agreementVersion})
                <textarea
                  disabled={!canManageSettings}
                  rows={4}
                  value={settings.agreementBody}
                  onChange={(e) => setSettings({ ...settings, agreementBody: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            </div>
            {canManageSettings && (
              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Program Settings"}
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
