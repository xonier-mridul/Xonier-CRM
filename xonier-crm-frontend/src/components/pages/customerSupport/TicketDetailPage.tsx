"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "react-toastify";
import UserSelect from "@/src/components/common/userselect";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { usePermissions } from "@/src/hooks/usePermissions";
import { PERMISSIONS } from "@/src/constants/enum";
import { CustomerSupportService, apiErrorMessage } from "@/src/services/customerSupport.service";
import {
  SlaPhase,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  Ticket,
  TicketComment,
  TicketPriority,
  TicketStatus,
} from "@/src/types/customerSupport/customerSupport.types";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  SlaBadge,
  TicketPriorityBadge,
  TicketStatusBadge,
  cardCls,
  fieldCls,
  formatDateTime,
  ghostBtn,
  parseServerDate,
  primaryBtn,
  useNow,
} from "./TicketUi";

const SlaCard = ({
  title,
  phase,
  startedAt,
  doneAt,
  doneLabel,
  now,
}: {
  title: string;
  phase: SlaPhase;
  startedAt: string;
  doneAt?: string | null;
  doneLabel: string;
  now: number;
}) => {
  const start = parseServerDate(startedAt).getTime();
  const due = phase.dueAt ? new Date(phase.dueAt).getTime() : start;
  const end = doneAt ? parseServerDate(doneAt).getTime() : now;
  const pct = Math.min(100, Math.max(0, ((end - start) / Math.max(due - start, 1)) * 100));
  const bar =
    phase.state === "breached" || pct >= 100 ? "bg-rose-500" : phase.state === "due_soon" || pct >= 80 ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
        <SlaBadge phase={phase} now={now} />
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-slate-500">Due: {formatDateTime(phase.dueAt)}</p>
      {doneAt && (
        <p className="text-xs text-slate-500">
          {doneLabel}: {formatDateTime(doneAt)}
        </p>
      )}
    </div>
  );
};

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const canUpdate = hasPermission(PERMISSIONS.updateTicket);
  const canAssign = hasPermission(PERMISSIONS.assignTicket);
  const canDelete = hasPermission(PERMISSIONS.deleteTicket);

  const now = useNow(1000 * 20);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [internal, setInternal] = useState(false);
  const [assigneeValue, setAssigneeValue] = useState("");

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([CustomerSupportService.getById(id), CustomerSupportService.getComments(id)]);
      setTicket(t.data.data);
      setAssigneeValue(t.data.data.assignedTo ?? "");
      setComments(c.data.data);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to load ticket"));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = (status: TicketStatus) =>
    run(() => CustomerSupportService.update(id, { status }), "Status updated");
  const changePriority = (priority: TicketPriority) =>
    run(() => CustomerSupportService.update(id, { priority }), "Priority updated");
  const changeAssignee = (userId: string) => {
    setAssigneeValue(userId);
    if (userId === (ticket?.assignedTo ?? "")) return;
    void run(() => CustomerSupportService.assign(id, userId || null), userId ? "Ticket assigned" : "Ticket unassigned");
  };

  const sendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const res = await CustomerSupportService.addComment(id, text, internal);
      const saved: TicketComment | undefined = res.data?.data;
      setMessage("");
      if (internal) {
        toast.success("Internal note added");
      } else if (saved?.emailSent) {
        toast.success(`Reply emailed to ${ticket?.customer.email ?? "customer"}`);
      } else if (saved?.emailError) {
        toast.warn(`Reply saved in CRM, but email not sent: ${saved.emailError}`);
      } else {
        toast.success("Reply added");
      }
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const { isConfirmed } = await ConfirmPopup({
      title: "Delete ticket",
      text: "This ticket will be removed from the list. Continue?",
      btnTxt: "Yes, delete",
    });
    if (!isConfirmed) return;
    try {
      await CustomerSupportService.delete(id);
      toast.success("Ticket deleted");
      router.push("/customer-support");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to delete ticket"));
    }
  };

  if (loading) return <p className="py-16 text-center text-slate-400">Loading ticket…</p>;
  if (!ticket)
    return (
      <div className="py-16 text-center">
        <p className="text-slate-500">Ticket not found or you don&apos;t have access.</p>
        <Link href="/customer-support" className={`${ghostBtn} mt-4`}>
          Back to tickets
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/customer-support" className="text-xs font-medium text-[#01728e] hover:underline dark:text-cyan-400">
            ← All tickets
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {ticket.ticketNumber} · {ticket.subject}
            </h1>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <TicketStatusBadge status={ticket.status} />
            <TicketPriorityBadge priority={ticket.priority} />
            {ticket.category && (
              <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                {ticket.category}
              </span>
            )}
            <span className="text-xs text-slate-500">
              {ticket.source === "website" ? "From website" : "Created manually"} · {formatDateTime(ticket.createdAt)}
            </span>
          </div>
        </div>
        {canDelete && (
          <button onClick={remove} className={`${ghostBtn} !text-rose-600`}>
            Delete
          </button>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className={cardCls}>
            <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Customer</h2>
            <div className="grid gap-1 text-sm text-slate-600 dark:text-slate-300 sm:grid-cols-3">
              <p>{ticket.customer.name}</p>
              <p className="break-all">{ticket.customer.email}</p>
              <p>{ticket.customer.phone || "—"}</p>
            </div>
            <h2 className="mb-2 mt-4 text-sm font-semibold text-slate-900 dark:text-white">Issue</h2>
            <p className="whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">{ticket.description}</p>
            {ticket.meta?.pageUrl && (
              <p className="mt-3 break-all text-xs text-slate-500">Submitted from: {ticket.meta.pageUrl}</p>
            )}
          </section>

          <section className={cardCls}>
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Conversation &amp; activity</h2>
            <div className="flex flex-col gap-3">
              {comments.length === 0 && <p className="text-sm text-slate-400">No activity yet.</p>}
              {comments.map((c) =>
                c.kind === "system" ? (
                  <p key={c._id} className="text-center text-xs text-slate-400">
                    {c.message} · {formatDateTime(c.createdAt)}
                  </p>
                ) : (
                  <div
                    key={c._id}
                    className={`rounded-lg border p-3 ${
                      c.isInternal
                        ? "border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-900/10"
                        : "border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {c.authorName ?? "User"}
                        {c.isInternal && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] text-amber-800">Internal note</span>}
                        {!c.isInternal && c.emailSent && (
                          <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                            Emailed
                          </span>
                        )}
                        {!c.isInternal && !c.emailSent && c.emailError && (
                          <span
                            title={c.emailError}
                            className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                          >
                            Email not sent
                          </span>
                        )}
                      </span>
                      <span className="text-slate-400">{formatDateTime(c.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">{c.message}</p>
                  </div>
                ),
              )}
            </div>

            {canUpdate && (
              <form onSubmit={sendComment} className="mt-4 flex flex-col gap-2">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  maxLength={5000}
                  placeholder={internal ? "Write an internal note (not shown to customer)…" : "Write a reply…"}
                  className={fieldCls}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                    Internal note
                  </label>
                  <button type="submit" disabled={busy || !message.trim()} className={primaryBtn}>
                    {internal ? "Add note" : "Add reply"}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">
                  Replies are emailed to the customer via your connected CRM email (Gmail/Microsoft) and count as the first response for SLA.
                </p>
              </form>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-5">
          <section className={`${cardCls} flex flex-col gap-4`}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-500">Status</label>
              <select
                value={ticket.status}
                disabled={!canUpdate || busy}
                onChange={(e) => void changeStatus(e.target.value as TicketStatus)}
                className={fieldCls}
              >
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
              {ticket.status === "waiting" && (
                <p className="mt-1 text-[11px] text-slate-400">SLA timer is paused while waiting for the customer.</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-500">Priority</label>
              <select
                value={ticket.priority}
                disabled={!canUpdate || busy}
                onChange={(e) => void changePriority(e.target.value as TicketPriority)}
                className={fieldCls}
              >
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-400">Changing priority recalculates the SLA deadlines.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-500">Assignee</label>
              {canAssign ? (
                <div className="flex flex-col gap-2">
                  <UserSelect mode="single" value={assigneeValue} onChange={changeAssignee} placeholder={ticket.assignee?.name ?? "Search user…"} />
                  {ticket.assignedTo && (
                    <button type="button" onClick={() => changeAssignee("")} disabled={busy} className="self-start text-xs text-rose-600 hover:underline">
                      Unassign
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-700 dark:text-slate-200">{ticket.assignee?.name ?? "Unassigned"}</p>
              )}
              {canAssign && ticket.assignee && <p className="mt-1 text-xs text-slate-500">Currently: {ticket.assignee.name}</p>}
            </div>
          </section>

          <section className={`${cardCls} flex flex-col gap-3`}>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">SLA</h2>
            <SlaCard
              title="First response"
              phase={ticket.slaStatus.response}
              startedAt={ticket.createdAt}
              doneAt={ticket.sla.firstRespondedAt}
              doneLabel="Responded"
              now={now}
            />
            <SlaCard
              title="Resolution"
              phase={ticket.slaStatus.resolution}
              startedAt={ticket.createdAt}
              doneAt={ticket.sla.resolvedAt}
              doneLabel="Resolved"
              now={now}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
