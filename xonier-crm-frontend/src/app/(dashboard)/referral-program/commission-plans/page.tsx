"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import {
  CommissionApprovalTrigger,
  CommissionEventType,
  CommissionPlanDTO,
  CommissionRateType,
  CommissionRuleDTO,
  PartnerTypeValue,
} from "@/src/types/referral/referralProgram.types";

const EVENT_LABELS: Record<CommissionEventType, string> = {
  new_business: "New Business / First-Year Value",
  renewal: "Renewal (Recurring)",
  expansion_licences: "Additional Licences / Seats",
  upsell: "Upsell / Add-on Modules",
  services_implementation: "Implementation / Services Fee",
  flat_won_bonus: "Flat Bonus per Won Deal",
};

export default function CommissionPlansPage() {
  const router = useRouter();
  const { isHigherRole, canManageSettings } = useReferralRole();

  const [plans, setPlans] = useState<CommissionPlanDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [draft, setDraft] = useState<CommissionPlanDTO | null>(null);
  const [saving, setSaving] = useState(false);
  const [simDealValue, setSimDealValue] = useState(10000);
  const [simTierBonus, setSimTierBonus] = useState(0);

  const loadPlans = async (keepId?: string) => {
    try {
      const res = await ReferralAdminService.listCommissionPlans();
      const list: CommissionPlanDTO[] = res.data?.data ?? [];
      setPlans(list);
      const target = list.find((p) => p.id === (keepId || selectedId)) || list[0] || null;
      if (target) {
        setSelectedId(target.id);
        setDraft(JSON.parse(JSON.stringify(target)));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load commission plans");
    }
  };

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHigherRole, router]);

  const handleSelectPlan = (id: string) => {
    setSelectedId(id);
    const found = plans.find((p) => p.id === id);
    if (found) setDraft(JSON.parse(JSON.stringify(found)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await ReferralAdminService.updateCommissionPlan(draft.id, {
        name: draft.name,
        description: draft.description,
        defaultForType: draft.defaultForType,
        rules: draft.rules,
        approvalTrigger: draft.approvalTrigger,
        clawbackDays: draft.clawbackDays,
        withholdingTaxPct: draft.withholdingTaxPct,
        firstYearCapAmount: draft.firstYearCapAmount,
        isActive: draft.isActive,
      });
      toast.success("Commission plan saved");
      await loadPlans(draft.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save plan");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNew = async () => {
    try {
      const res = await ReferralAdminService.createCommissionPlan({
        name: `Custom Plan ${plans.length + 1}`,
        description: "Custom commission rules",
        rules: [{ eventType: "new_business", rateType: "percentage", value: 15 }],
        approvalTrigger: "first_payment",
        clawbackDays: 90,
        withholdingTaxPct: 0,
      });
      toast.success("New commission plan created");
      await loadPlans(res.data?.data?.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create plan");
    }
  };

  const preview = useMemo(() => {
    if (!draft) return { gross: 0, tax: 0, net: 0 };
    const newBizRule = draft.rules.find((r) => r.eventType === "new_business");
    const flatBonus = draft.rules.find((r) => r.eventType === "flat_won_bonus");
    let gross = 0;
    if (newBizRule) {
      gross +=
        newBizRule.rateType === "percentage"
          ? (simDealValue * (newBizRule.value + simTierBonus)) / 100
          : newBizRule.value;
    }
    if (flatBonus) {
      gross +=
        flatBonus.rateType === "percentage"
          ? (simDealValue * flatBonus.value) / 100
          : flatBonus.value;
    }
    if (draft.firstYearCapAmount && draft.firstYearCapAmount > 0) {
      gross = Math.min(gross, draft.firstYearCapAmount);
    }
    const tax = (gross * (draft.withholdingTaxPct || 0)) / 100;
    return { gross, tax, net: Math.max(0, gross - tax) };
  }, [draft, simDealValue, simTierBonus]);

  if (!isHigherRole) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program › Commission Plans
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            Commission Plans & Simulator
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configure percentage or flat-fee commission structures per revenue event, tax withholding, and clawback windows.
          </p>
        </div>
        {canManageSettings && (
          <button
            onClick={handleCreateNew}
            className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75]"
          >
            + New Plan
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {plans.map((pl) => (
          <button
            key={pl.id}
            onClick={() => handleSelectPlan(pl.id)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
              pl.id === selectedId
                ? "bg-[#01728e] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            {pl.name}
          </button>
        ))}
      </div>

      {draft && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleSave}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2 dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Plan Name
                <input
                  disabled={!canManageSettings}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Default For Partner Type
                <select
                  disabled={!canManageSettings}
                  value={draft.defaultForType || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      defaultForType: (e.target.value || null) as PartnerTypeValue | null,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">None (Manual assignment)</option>
                  <option value="referral_partner">Referral Partner</option>
                  <option value="channel_partner">Channel Partner</option>
                  <option value="reseller">Reseller</option>
                  <option value="affiliate">Affiliate</option>
                  <option value="strategic">Strategic Partner</option>
                </select>
              </label>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Commission Event Rules
                </span>
                {canManageSettings && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        rules: [
                          ...draft.rules,
                          { eventType: "upsell", rateType: "percentage", value: 10 },
                        ],
                      })
                    }
                    className="text-xs font-medium text-[#01728e] hover:underline dark:text-[#5aa8ba]"
                  >
                    + Add Rule
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {draft.rules.map((r: CommissionRuleDTO, idx: number) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-12 dark:border-slate-700"
                  >
                    <select
                      disabled={!canManageSettings}
                      value={r.eventType}
                      onChange={(e) => {
                        const next = [...draft.rules];
                        next[idx] = { ...r, eventType: e.target.value as CommissionEventType };
                        setDraft({ ...draft, rules: next });
                      }}
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-5 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {Object.entries(EVENT_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <select
                      disabled={!canManageSettings}
                      value={r.rateType}
                      onChange={(e) => {
                        const next = [...draft.rules];
                        next[idx] = { ...r, rateType: e.target.value as CommissionRateType };
                        setDraft({ ...draft, rules: next });
                      }}
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-3 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="percentage">% of Deal Value</option>
                      <option value="fixed">Fixed ({draft.currency || "USD"})</option>
                    </select>
                    <input
                      disabled={!canManageSettings}
                      type="number"
                      min={0}
                      step="0.5"
                      value={r.value}
                      onChange={(e) => {
                        const next = [...draft.rules];
                        next[idx] = { ...r, value: Number(e.target.value) || 0 };
                        setDraft({ ...draft, rules: next });
                      }}
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                    {canManageSettings && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            rules: draft.rules.filter((_, i) => i !== idx),
                          })
                        }
                        className="rounded border border-rose-200 px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 sm:col-span-2 dark:border-rose-900 dark:text-rose-400"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Approval Trigger
                <select
                  disabled={!canManageSettings}
                  value={draft.approvalTrigger}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      approvalTrigger: e.target.value as CommissionApprovalTrigger,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="deal_won">When Deal is Won</option>
                  <option value="first_payment">On First Customer Payment</option>
                  <option value="full_invoice_paid">When Full Invoice is Paid</option>
                  <option value="manual_review">Manual Finance Approval</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Clawback Window (Days)
                <input
                  disabled={!canManageSettings}
                  type="number"
                  min={0}
                  value={draft.clawbackDays}
                  onChange={(e) => setDraft({ ...draft, clawbackDays: Number(e.target.value) || 0 })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Withholding Tax / TDS (%)
                <input
                  disabled={!canManageSettings}
                  type="number"
                  min={0}
                  step="0.5"
                  value={draft.withholdingTaxPct}
                  onChange={(e) =>
                    setDraft({ ...draft, withholdingTaxPct: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Per-Deal Cap ({draft.currency || "USD"}, blank = uncapped)
                <input
                  disabled={!canManageSettings}
                  type="number"
                  min={0}
                  value={draft.firstYearCapAmount ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      firstYearCapAmount: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            </div>

            {canManageSettings && (
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-500">
                  Version {draft.version} · {draft.activePartnerCount ?? 0} active partner(s) on this plan
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#01728e] px-5 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Plan"}
                </button>
              </div>
            )}
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Live Payout Preview
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Test what a partner earns on a won deal under this plan ({draft.currency || "USD"}).
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Sample Deal Value ({draft.currency || "USD"})
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={simDealValue}
                  onChange={(e) => setSimDealValue(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Partner Tier Bonus (%)
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  value={simTierBonus}
                  onChange={(e) => setSimTierBonus(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>

              <div className="mt-4 space-y-2 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800/70">
                <div className="flex justify-between">
                  <span className="text-slate-500">Gross Commission</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {draft.currency || "USD"} {preview.gross.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Withholding Tax ({draft.withholdingTaxPct}%)</span>
                  <span className="text-rose-600 dark:text-rose-400">
                    −{draft.currency || "USD"} {preview.tax.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 dark:border-slate-700">
                  <span className="font-semibold text-[#01728e] dark:text-[#5aa8ba]">Net Payout</span>
                  <span className="text-lg font-bold text-[#01728e] dark:text-[#5aa8ba]">
                    {draft.currency || "USD"} {preview.net.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
