"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LuTicket } from "react-icons/lu";
import { IoSettingsOutline } from "react-icons/io5";
import { toast } from "react-toastify";
import PageHeader from "@/src/components/common/PageHeader";
import Pagination from "@/src/components/common/pagination";
import { usePermissions } from "@/src/hooks/usePermissions";
import { PERMISSIONS } from "@/src/constants/enum";
import { CustomerSupportService, apiErrorMessage } from "@/src/services/customerSupport.service";
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  Ticket,
  TicketListResponse,
  TicketStats,
} from "@/src/types/customerSupport/customerSupport.types";
import CreateTicketModal from "./CreateTicketModal";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  SlaBadge,
  TicketPriorityBadge,
  TicketStatusBadge,
  fieldCls,
  formatDateTime,
  ghostBtn,
  primaryBtn,
  useNow,
} from "./TicketUi";

type Quick = "" | "open" | "in_progress" | "waiting" | "resolved" | "breached" | "unassigned";

export default function TicketListPage() {
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission(PERMISSIONS.createTicket);
  const canAssign = hasPermission(PERMISSIONS.assignTicket);
  const canSettings = hasPermission(PERMISSIONS.settingsTicket);

  const now = useNow(30000);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [stats, setStats] = useState<TicketStats | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [quick, setQuick] = useState<Quick>("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 400);
    return () => window.clearTimeout(id);
  }, [search]);

  const load = useCallback(
    async (silent = false) => {
      const current = ++requestId.current;
      if (!silent) setLoading(true);
      try {
        const effectiveStatus = quick && !["breached", "unassigned"].includes(quick) ? quick : status;
        const [listRes, statsRes] = await Promise.all([
          CustomerSupportService.getAll({
            page,
            limit: 10,
            search: debouncedSearch,
            status: effectiveStatus,
            priority,
            assignedTo: quick === "unassigned" ? "unassigned" : assignee,
            sla: quick === "breached" ? "breached" : "",
          }),
          CustomerSupportService.stats(),
        ]);
        if (current !== requestId.current) return;
        const list: TicketListResponse = listRes.data.data;
        setTickets(list.data);
        setTotalPages(list.pagination.totalPages || 1);
        setTotal(list.pagination.total);
        setStats(statsRes.data.data);
      } catch (err) {
        if (!silent) toast.error(apiErrorMessage(err, "Failed to load tickets"));
      } finally {
        if (current === requestId.current && !silent) setLoading(false);
      }
    },
    [page, debouncedSearch, quick, status, priority, assignee],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => void load(true), 60000);
    return () => window.clearInterval(id);
  }, [load]);

  const pickQuick = (value: Quick) => {
    setQuick((prev) => (prev === value ? "" : value));
    setStatus("");
    setPage(1);
  };

  const cards: { key: Quick; label: string; value: number | undefined; tone: string }[] = [
    { key: "open", label: "Open", value: stats?.open, tone: "text-sky-600" },
    { key: "in_progress", label: "In Progress", value: stats?.inProgress, tone: "text-violet-600" },
    { key: "waiting", label: "Waiting", value: stats?.waiting, tone: "text-amber-600" },
    { key: "breached", label: "SLA Breached", value: stats?.slaBreached, tone: "text-rose-600" },
    { key: "unassigned", label: "Unassigned", value: stats?.unassigned, tone: "text-orange-600" },
    { key: "resolved", label: "Resolved", value: stats?.resolved, tone: "text-emerald-600" },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Customer Support"
        title="Support Tickets"
        description="Issues raised from your website, with SLA tracking and assignment."
        icon={<LuTicket size={20} />}
        actions={
          <>
            {canSettings && (
              <Link href="/customer-support/settings" className={ghostBtn}>
                <IoSettingsOutline /> Settings
              </Link>
            )}
            {canCreate && (
              <button onClick={() => setShowCreate(true)} className={primaryBtn}>
                + New ticket
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => (
          <button
            key={card.key}
            onClick={() => pickQuick(card.key)}
            className={`rounded-xl border p-3 text-left transition hover:shadow-sm ${
              quick === card.key
                ? "border-[#01728e] bg-cyan-50 dark:border-cyan-500 dark:bg-cyan-900/20"
                : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
            }`}
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className={`mt-1 text-2xl font-bold ${card.tone}`}>{card.value ?? "–"}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ticket #, subject, customer…"
          className={`${fieldCls} sm:max-w-xs`}
        />
        <select
          value={quick && !["breached", "unassigned"].includes(quick) ? quick : status}
          onChange={(e) => {
            setQuick("");
            setStatus(e.target.value);
            setPage(1);
          }}
          className={`${fieldCls} sm:w-44`}
        >
          <option value="">All statuses</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
          className={`${fieldCls} sm:w-40`}
        >
          <option value="">All priorities</option>
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
        {canAssign && (
          <select
            value={assignee}
            onChange={(e) => {
              setAssignee(e.target.value);
              setPage(1);
            }}
            className={`${fieldCls} sm:w-44`}
          >
            <option value="">All assignees</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
          </select>
        )}
        <span className="ml-auto text-xs text-slate-500">{total} ticket(s)</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Ticket</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Assignee</th>
              <th className="px-4 py-3">SLA</th>
              <th className="px-4 py-3">Created</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                  Loading tickets…
                </td>
              </tr>
            )}
            {!loading && tickets.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                  No tickets found.
                </td>
              </tr>
            )}
            {!loading &&
              tickets.map((t) => (
                <tr
                  key={t._id}
                  onClick={() => router.push(`/customer-support/${t._id}`)}
                  className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50 dark:border-slate-700/60 dark:hover:bg-slate-700/30"
                >
                  <td className="max-w-[280px] px-4 py-3">
                    <p className="text-xs font-semibold text-[#01728e] dark:text-cyan-400">{t.ticketNumber}</p>
                    <p className="truncate font-medium text-slate-800 dark:text-slate-100">{t.subject}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-slate-800 dark:text-slate-100">{t.customer.name}</p>
                    <p className="text-xs text-slate-500">{t.customer.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <TicketPriorityBadge priority={t.priority} />
                  </td>
                  <td className="px-4 py-3">
                    <TicketStatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                    {t.assignee?.name ?? <span className="text-slate-400">Unassigned</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <SlaBadge caption="Reply" phase={t.slaStatus.response} now={now} />
                      <SlaBadge caption="Solve" phase={t.slaStatus.resolution} now={now} />
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateTime(t.createdAt)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />

      <CreateTicketModal
        open={showCreate}
        canAssign={canAssign}
        onClose={() => setShowCreate(false)}
        onCreated={() => void load(true)}
      />
    </div>
  );
}
