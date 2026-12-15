"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { ReferralAdminService } from "@/src/services/referralProgram.service";
import { useReferralRole } from "@/src/hooks/useReferralRole";
import {
  CommissionPlanDTO,
  PartnerStatusValue,
  PartnerTypeValue,
  PayoutMethodType,
  ReferralPartnerDTO,
  ReferralSettingsDTO,
} from "@/src/types/referral/referralProgram.types";

const PARTNER_TYPE_LABELS: Record<PartnerTypeValue, string> = {
  referral_partner: "Referral Partner",
  channel_partner: "Channel Partner",
  reseller: "Reseller",
  affiliate: "Affiliate",
  strategic: "Strategic Partner",
};

export default function ReferralPartnersPage() {
  const router = useRouter();
  const { isHigherRole, canManagePartners } = useReferralRole();

  const [loading, setLoading] = useState(true);
  const [partners, setPartners] = useState<ReferralPartnerDTO[]>([]);
  const [plans, setPlans] = useState<CommissionPlanDTO[]>([]);
  const [settings, setSettings] = useState<ReferralSettingsDTO | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selectedPlanByPartner, setSelectedPlanByPartner] = useState<Record<string, string>>({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingPartner, setEditingPartner] = useState<ReferralPartnerDTO | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: "",
    organizationName: "",
    city: "",
    website: "",
    taxId: "",
    secondaryTaxId: "",
    payoutMethod: "bank_transfer" as PayoutMethodType,
    accountHolderName: "",
    bankName: "",
    bankAccount: "",
    routingCode: "",
  });
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    fullName: "",
    organizationName: "",
    email: "",
    phone: "",
    password: "",
    partnerType: "referral_partner" as PartnerTypeValue,
    city: "",
    commissionPlanId: "",
    partnerCode: "",
    autoApprove: true,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, planRes, sRes] = await Promise.all([
        ReferralAdminService.listPartners({ status: statusFilter, search }),
        ReferralAdminService.listCommissionPlans(),
        ReferralAdminService.getSettings(),
      ]);
      const list: ReferralPartnerDTO[] = pRes.data?.data?.partners ?? [];
      setPartners(list);
      setPlans(planRes.data?.data ?? []);
      setSettings(sRes.data?.data ?? null);
      const planMap: Record<string, string> = {};
      list.forEach((p) => {
        if (p.commissionPlanId) planMap[p.id] = p.commissionPlanId;
      });
      setSelectedPlanByPartner(planMap);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load partners");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  const openEditModal = (partner: ReferralPartnerDTO) => {
    setEditingPartner(partner);
    setEditForm({
      fullName: partner.fullName || "",
      organizationName: partner.organizationName || "",
      city: partner.city || "",
      website: partner.website || "",
      taxId: "",
      secondaryTaxId: "",
      payoutMethod: partner.kycSummary?.payoutMethod || "bank_transfer",
      accountHolderName: partner.kycSummary?.accountHolderName || "",
      bankName: partner.kycSummary?.bankName || "",
      bankAccount: "",
      routingCode: "",
    });
  };

  const handleSavePartnerDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartner) return;
    setSavingEdit(true);
    try {
      await ReferralAdminService.updatePartner(editingPartner.id, {
        fullName: editForm.fullName.trim() || undefined,
        organizationName: editForm.organizationName.trim(),
        city: editForm.city.trim(),
        website: editForm.website.trim(),
        kyc: {
          taxIdType: settings?.kycConfig?.taxIdLabel,
          taxId: editForm.taxId.trim() || undefined,
          secondaryTaxIdType: settings?.kycConfig?.secondaryTaxIdLabel || undefined,
          secondaryTaxId: editForm.secondaryTaxId.trim() || undefined,
          payoutMethod: editForm.payoutMethod,
          accountHolderName: editForm.accountHolderName.trim() || undefined,
          bankName: editForm.bankName.trim() || undefined,
          bankAccount: editForm.bankAccount.trim() || undefined,
          routingCode: editForm.routingCode.trim() || undefined,
        },
      });
      toast.success("Partner profile & KYC details updated");
      setEditingPartner(null);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update partner details");
    } finally {
      setSavingEdit(false);
    }
  };

  useEffect(() => {
    if (!isHigherRole) {
      router.replace("/referral-program/my-leads");
      return;
    }
    loadData();
  }, [isHigherRole, router, loadData]);

  const handleApprove = async (partner: ReferralPartnerDTO) => {
    try {
      await ReferralAdminService.approvePartner(partner.id, {
        commissionPlanId: selectedPlanByPartner[partner.id] || partner.commissionPlanId || undefined,
      });
      toast.success(`${partner.fullName} approved and referral code generated`);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Approval failed");
    }
  };

  const handleReject = async (partner: ReferralPartnerDTO) => {
    try {
      await ReferralAdminService.rejectPartner(partner.id, { reason: "Application declined by admin" });
      toast.info(`${partner.fullName} rejected`);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Reject failed");
    }
  };

  const handleStatusChange = async (partnerId: string, status: PartnerStatusValue) => {
    try {
      await ReferralAdminService.updatePartner(partnerId, { status });
      toast.success(`Partner status updated to ${status}`);
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Update failed");
    }
  };

  const handlePlanChange = async (partnerId: string, commissionPlanId: string) => {
    try {
      await ReferralAdminService.updatePartner(partnerId, { commissionPlanId });
      toast.success("Commission plan updated");
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to change plan");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await ReferralAdminService.createPartner({
        fullName: form.fullName,
        organizationName: form.organizationName || undefined,
        email: form.email,
        phone: form.phone,
        password: form.password,
        partnerType: form.partnerType,
        city: form.city || undefined,
        commissionPlanId: form.commissionPlanId || undefined,
        partnerCode: form.partnerCode || undefined,
        autoApprove: form.autoApprove,
      });
      toast.success("Partner added successfully");
      setShowCreateModal(false);
      setForm({
        fullName: "",
        organizationName: "",
        email: "",
        phone: "",
        password: "",
        partnerType: "referral_partner",
        city: "",
        commissionPlanId: "",
        partnerCode: "",
        autoApprove: true,
      });
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create partner");
    } finally {
      setSubmitting(false);
    }
  };

  if (!isHigherRole) return null;

  const pendingPartners = partners.filter((p) => p.status === "pending");
  const directoryPartners = statusFilter === "pending" ? pendingPartners : partners.filter((p) => p.status !== "pending");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#01728e] dark:text-[#5aa8ba]">
            Referral Program › Partners
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
            Partners & Applications
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Approve partner sign-ups, assign commission plans, and manage external portal access.
          </p>
        </div>
        {canManagePartners && (
          <button
            onClick={() => setShowCreateModal(true)}
            className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75]"
          >
            + Add Partner
          </button>
        )}
      </div>

      {pendingPartners.length > 0 && statusFilter !== "active" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Pending Applications ({pendingPartners.length})
          </h2>
          <div className="mt-4 space-y-3">
            {pendingPartners.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {p.fullName}
                    {p.organizationName ? ` · ${p.organizationName}` : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    {PARTNER_TYPE_LABELS[p.partnerType]} · {p.email} · {p.phone}
                    {p.city ? ` · ${p.city}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    KYC: {p.kycSummary?.taxIdMasked ? `Tax ${p.kycSummary.taxIdMasked}` : "Not provided"}
                    {p.kycSummary?.bankAccountMasked ? ` · Bank ${p.kycSummary.bankAccountMasked}` : ""}
                  </p>
                </div>
                {canManagePartners && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedPlanByPartner[p.id] || ""}
                      onChange={(e) =>
                        setSelectedPlanByPartner((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">Default Plan</option>
                      {plans.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleApprove(p)}
                      className="rounded-lg bg-[#01728e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#015e75]"
                    >
                      Approve & Issue Code
                    </button>
                    <button
                      onClick={() => handleReject(p)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {["all", "active", "pending", "suspended", "rejected"].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                  statusFilter === st
                    ? "bg-[#01728e] text-white"
                    : "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, code..."
            className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-700 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Commission Plan</th>
                <th className="px-4 py-3">KYC / Payout</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading partners...
                  </td>
                </tr>
              ) : directoryPartners.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No partners match the current filter.
                  </td>
                </tr>
              ) : (
                directoryPartners.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-white">{p.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {PARTNER_TYPE_LABELS[p.partnerType]}
                        {p.organizationName ? ` · ${p.organizationName}` : ""}
                      </p>
                      <p className="text-xs text-slate-400">{p.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#01728e] dark:text-[#5aa8ba]">
                      {p.partnerCode || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        disabled={!canManagePartners}
                        value={p.commissionPlanId || ""}
                        onChange={(e) => handlePlanChange(p.id, e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">Unassigned</option>
                        {plans.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {p.kycSummary?.taxIdMasked ? `Tax ${p.kycSummary.taxIdMasked}` : "No tax ID"}
                      <br />
                      {p.kycSummary?.bankAccountMasked ? `Acct ${p.kycSummary.bankAccountMasked}` : "No bank acct"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                          p.status === "active"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : p.status === "suspended"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canManagePartners && (
                          <button
                            onClick={() => openEditModal(p)}
                            className="rounded border border-[#01728e]/40 px-2.5 py-1 text-xs font-medium text-[#01728e] hover:bg-[#01728e]/10 dark:text-[#5aa8ba]"
                          >
                            Edit / KYC
                          </button>
                        )}
                        {canManagePartners && p.status === "active" && (
                          <button
                            onClick={() => handleStatusChange(p.id, "suspended")}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                          >
                            Suspend
                          </button>
                        )}
                        {canManagePartners && p.status === "suspended" && (
                          <button
                            onClick={() => handleStatusChange(p.id, "active")}
                            className="rounded bg-[#01728e] px-2.5 py-1 text-xs text-white hover:bg-[#015e75]"
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editingPartner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                  Edit Partner & KYC Vault
                </h2>
                <p className="text-xs text-slate-500">
                  {editingPartner.fullName} ({editingPartner.email}) — leave encrypted fields blank to keep existing values.
                </p>
              </div>
              <button
                onClick={() => setEditingPartner(null)}
                className="text-xl text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSavePartnerDetails} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Full Name
                <input
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Organization / Agency
                <input
                  value={editForm.organizationName}
                  onChange={(e) => setEditForm({ ...editForm, organizationName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                City
                <input
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Website
                <input
                  value={editForm.website}
                  onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>

              <div className="col-span-full border-t border-slate-200 pt-3 dark:border-slate-700">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#01728e] dark:text-[#5aa8ba]">
                  Tax & Payout Details
                </p>
              </div>

              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {settings?.kycConfig?.taxIdLabel || "Tax ID"}
                <input
                  value={editForm.taxId}
                  onChange={(e) => setEditForm({ ...editForm, taxId: e.target.value })}
                  placeholder={editingPartner.kycSummary?.taxIdMasked ? `Saved: ${editingPartner.kycSummary.taxIdMasked}` : "Enter tax ID"}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {settings?.kycConfig?.secondaryTaxIdLabel || "Secondary Tax ID"}
                <input
                  value={editForm.secondaryTaxId}
                  onChange={(e) => setEditForm({ ...editForm, secondaryTaxId: e.target.value })}
                  placeholder={editingPartner.kycSummary?.secondaryTaxIdProvided ? "Already saved" : "Optional"}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Payout Method
                <select
                  value={editForm.payoutMethod}
                  onChange={(e) => setEditForm({ ...editForm, payoutMethod: e.target.value as PayoutMethodType })}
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
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Account Holder Name
                <input
                  value={editForm.accountHolderName}
                  onChange={(e) => setEditForm({ ...editForm, accountHolderName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Bank Name
                <input
                  value={editForm.bankName}
                  onChange={(e) => setEditForm({ ...editForm, bankName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Account / Payout Number
                <input
                  value={editForm.bankAccount}
                  onChange={(e) => setEditForm({ ...editForm, bankAccount: e.target.value })}
                  placeholder={editingPartner.kycSummary?.bankAccountMasked ? `Saved: ${editingPartner.kycSummary.bankAccountMasked}` : "Enter account number"}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="col-span-full text-xs font-medium text-slate-600 dark:text-slate-300">
                Routing / IFSC / SWIFT Code
                <input
                  value={editForm.routingCode}
                  onChange={(e) => setEditForm({ ...editForm, routingCode: e.target.value })}
                  placeholder={editingPartner.kycSummary?.routingMasked ? `Saved: ${editingPartner.kycSummary.routingMasked}` : "Enter routing code"}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>

              <div className="col-span-full flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingPartner(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
                >
                  {savingEdit ? "Saving..." : "Save Details"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Add External Partner
              </h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-xl text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Full Name *
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Organization / Agency
                <input
                  value={form.organizationName}
                  onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Email *
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Phone *
                <input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+1 555 123 4567"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Initial Portal Password *
                <input
                  required
                  type="password"
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Min 8 chars, upper, lower, digit"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Partner Type
                <select
                  value={form.partnerType}
                  onChange={(e) => setForm({ ...form, partnerType: e.target.value as PartnerTypeValue })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {Object.entries(PARTNER_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Commission Plan
                <select
                  value={form.commissionPlanId}
                  onChange={(e) => setForm({ ...form, commissionPlanId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">Default for partner type</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Custom Referral Code (optional)
                <input
                  value={form.partnerCode}
                  onChange={(e) => setForm({ ...form, partnerCode: e.target.value.toUpperCase() })}
                  placeholder="Auto-generated if blank"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
              <div className="col-span-full flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#01728e] px-4 py-2 text-sm font-medium text-white hover:bg-[#015e75] disabled:opacity-50"
                >
                  {submitting ? "Creating..." : "Create Partner"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
