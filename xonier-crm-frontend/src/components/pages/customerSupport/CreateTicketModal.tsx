"use client";

import { useState } from "react";
import { toast } from "react-toastify";
import UserSelect from "@/src/components/common/userselect";
import { CustomerSupportService, apiErrorMessage } from "@/src/services/customerSupport.service";
import {
  CreateTicketPayload,
  TICKET_PRIORITIES,
  TicketPriority,
} from "@/src/types/customerSupport/customerSupport.types";
import { PRIORITY_LABEL, fieldCls, ghostBtn, primaryBtn } from "./TicketUi";

type Props = {
  open: boolean;
  canAssign: boolean;
  onClose: () => void;
  onCreated: () => void;
};

const empty = { name: "", email: "", phone: "", subject: "", description: "", category: "", priority: "medium" as TicketPriority };

export default function CreateTicketModal({ open, canAssign, onClose, onCreated }: Props) {
  const [form, setForm] = useState(empty);
  const [assignedTo, setAssignedTo] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const set = (key: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload: CreateTicketPayload = {
        name: form.name.trim(),
        email: form.email.trim(),
        subject: form.subject.trim(),
        description: form.description.trim(),
        priority: form.priority,
        ...(form.phone.trim() && { phone: form.phone.trim() }),
        ...(form.category.trim() && { category: form.category.trim() }),
        ...(assignedTo && { assignedTo }),
      };
      const res = await CustomerSupportService.create(payload);
      toast.success(`Ticket ${res.data?.data?.ticketNumber ?? ""} created`);
      setForm(empty);
      setAssignedTo("");
      onCreated();
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to create ticket"));
    } finally {
      setSaving(false);
    }
  };

  const label = "mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={onClose}>
      <form
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">New support ticket</h2>
          <button type="button" onClick={onClose} className="text-2xl leading-none text-slate-400 hover:text-slate-600">
            ×
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label}>Customer name *</label>
            <input required minLength={2} maxLength={100} value={form.name} onChange={set("name")} className={fieldCls} />
          </div>
          <div>
            <label className={label}>Customer email *</label>
            <input required type="email" value={form.email} onChange={set("email")} className={fieldCls} />
          </div>
          <div>
            <label className={label}>Phone</label>
            <input maxLength={20} value={form.phone} onChange={set("phone")} className={fieldCls} />
          </div>
          <div>
            <label className={label}>Category</label>
            <input maxLength={60} value={form.category} onChange={set("category")} className={fieldCls} placeholder="e.g. Billing" />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Subject *</label>
            <input required minLength={3} maxLength={200} value={form.subject} onChange={set("subject")} className={fieldCls} />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Description *</label>
            <textarea required minLength={5} maxLength={5000} rows={5} value={form.description} onChange={set("description")} className={fieldCls} />
          </div>
          <div>
            <label className={label}>Priority</label>
            <select value={form.priority} onChange={set("priority")} className={fieldCls}>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
          {canAssign && (
            <div>
              <label className={label}>Assign to</label>
              <UserSelect mode="single" value={assignedTo} onChange={setAssignedTo} placeholder="Search user…" />
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={ghostBtn}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? "Creating…" : "Create ticket"}
          </button>
        </div>
      </form>
    </div>
  );
}
