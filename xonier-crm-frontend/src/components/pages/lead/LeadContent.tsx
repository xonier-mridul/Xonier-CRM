"use client";
import { Settings2, ChevronDown } from "lucide-react";
import LeadStatusConfiguration from "./LeadStatusConfiguration";
import { useLeadStatuses } from "@/src/hooks/useLeadStatuses";
import React, { JSX, useState, useEffect, useMemo, useRef } from "react";
import { IoIosSearch } from "react-icons/io";
import Link from "next/link";
import { MdOutlineEdit } from "react-icons/md";
import { FaRegEye } from "react-icons/fa";
import { FaPlus, FaXmark, FaCheck } from "react-icons/fa6";
import { FiFilter, FiActivity, FiUser, FiCalendar, FiUserPlus, FiX, FiTag, FiPhone, FiTarget, FiHash, FiMessageCircle, FiSettings, FiUserCheck } from "react-icons/fi";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useFeatures } from "@/src/hooks/useFeatures";
import { FEATURES, LEAD_SOURCE_TYPE, PERMISSIONS, SALES_STATUS, PROJECT_TYPES } from "@/src/constants/enum";
import axios from "axios";
import extractErrorMessages from "@/src/app/utils/error.utils";
import { subscribeToLeadEngagementUpdates } from "@/src/app/utils/leadEngagementUpdates";
import { toast } from "react-toastify";
import LeadService from "@/src/services/lead.service";
import { SALES_TASK_BATCH_LIMIT, SALES_TASK_DRAFT_KEY, type SalesTaskMode } from "@/src/services/sales-task.service";
import { TeamService } from "@/src/services/team.service";
// import { DesignationService } from "@/src/services/designation.service"; // ✅ uncommented
import { useAdvancedFilters } from "@/src/hooks/useAdvanceFilter";
import AdvancedFilters from "@/src/components/common/AdvanceFilter";
import { CallSummaryBadge } from "@/src/components/common/CallSummaryBadge";
import { Lead } from "@/src/types/leads/leads.types";
import { Team } from "@/src/types/team/team.types";
import Skeleton from "react-loading-skeleton";
import PrimaryButton from "@/src/components/ui/PrimeryButton";
import { LiaMailBulkSolid } from "react-icons/lia";
import { ParamValue } from "next/dist/server/request/params";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import SensitiveField from "@/src/components/common/SensitiveField";
import TabsButton from "@/src/components/ui/TabsButton";
import { FaRegHandshake, FaHandshake } from "react-icons/fa";
import Pagination from "@/src/components/common/pagination";
import { useSearchParams, useRouter } from "next/navigation";
import { maskEmail, maskPhone } from "@/src/app/utils/mask.utils";
import { AuthService } from "@/src/services/auth.service";
import { User } from "@/src/types";
import { MdDeleteOutline, MdOutlinePersonAdd } from "react-icons/md";
import { HiOutlineUserGroup } from "react-icons/hi2";
import { SUPER_ADMIN_ROLE_CODE } from "@/src/constants/constants";
import { TbArrowsExchange, TbChartBar, TbTrendingUp } from "react-icons/tb";
import { HiOutlineLightBulb } from "react-icons/hi";
import { RiUserSharedLine } from "react-icons/ri";
import StatusBadge from "@/src/components/common/Status";
import CreatedAt from "@/src/components/common/CreatedAt";
import DateFilterButton from "@/src/components/common/dateFilter";
import FollowUpCountCard from "@/src/components/common/FollowUpCountCard";
import type { DateFilter } from "@/src/types/components/ui/dateFilter.types";
import TagBadge from "@/src/components/common/tagBadge";
import StatusDropdown, { STATUS_CONFIG } from "@/src/components/pages/lead/StatusDropdown";
import { LeadEngagementStatus } from "@/src/constants/enum";
import UserSelect from "@/src/components/common/userselect";
import { useTranslation } from "react-i18next";
import { HiOutlineViewBoards, HiOutlineTable } from "react-icons/hi";
import LeadKanbanBoard, { LeadKanbanSkeleton } from "./LeadKanbanBoard";
import PageLimit from "../../common/PageLimit";
import CallablePhone from "../../common/CallablePhone";

import { useSelector } from "react-redux";
import { RootState } from "@/src/store";

type AssignmentRole = { code?: string; power?: number; canManageBelow?: boolean; status?: boolean | string; deletedAt?: string | null };
const assignmentRank = (roles: AssignmentRole[]) => Math.max(0, ...roles.map(r =>
  ({ SUPER_ADMIN: 100, COMPANY_ADMIN: 90, ADMIN: 80, MANAGER: 50, USER: 10 } as Record<string, number>)[r.code || ""] ?? r.power ?? 10));
const canManageAssignments = (roles: AssignmentRole[]) => roles.some(role =>
  role.code && role.status !== false && !role.deletedAt && (
    ["SUPER_ADMIN", "COMPANY_ADMIN", "ADMIN", "MANAGER"].includes(role.code) ||
    (role.code !== "USER" && role.canManageBelow === true)
  ));

const TAB = { ALL: 1, WON: 2, LOST: 3, ASSIGNED: 4 } as const;

const AssignedToPill = ({
  user,
  showChevron = false,
}: {
  user: { firstName?: string; lastName?: string } | null | undefined;
  showChevron?: boolean;
}) => {
  if (!user)
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
        Unassigned
        {showChevron && <ChevronDown size={12} className="opacity-70" />}
      </span>
    );
  const initials = `${user.firstName?.charAt(0) ?? ""}${user.lastName?.charAt(0) ?? ""}`.toUpperCase();
  const name = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim();
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium
        bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300
        border border-amber-200 dark:border-amber-700/40 capitalize hover:bg-amber-100/80 dark:hover:bg-amber-900/35 transition-colors"
    >
      <span className="w-4 h-4 rounded-full bg-amber-400 dark:bg-amber-500 text-white flex items-center justify-center text-[9px] font-bold shrink-0 ">
        {initials || "?"}
      </span>
      {name || "Unknown"}
      {showChevron && <ChevronDown size={12} className="opacity-70 ml-0.5" />}
    </span>
  );
};

const AssignedToDropdown = ({
  leadId,
  assignedUser,
  assignedUserId,
  users,
  isSaving,
  onChangeAssignee,
}: {
  leadId: string;
  assignedUser: { firstName?: string; lastName?: string } | null | undefined;
  assignedUserId?: string;
  users: User[];
  isSaving: boolean;
  onChangeAssignee: (leadId: string, newUserId: string | null, wasAssigned: boolean) => Promise<void>;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleScroll = () => setOpen(false);
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  const toggleOpen = () => {
    if (isSaving) return;
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const dropdownWidth = 240;
      const left = Math.min(rect.left, window.innerWidth - dropdownWidth - 16);
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow < 260 ? Math.max(12, rect.top - 252) : rect.bottom + 6;
      setCoords({ top, left });
      setQuery("");
    }
    setOpen((prev) => !prev);
  };

  const filtered = users.filter((u) => {
    const full = `${u.firstName ?? ""} ${u.lastName ?? ""}`.toLowerCase();
    return full.includes(query.trim().toLowerCase());
  });

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        disabled={isSaving}
        title="Click to change assignee"
        className="cursor-pointer disabled:opacity-60 focus:outline-none"
      >
        <AssignedToPill user={assignedUser} showChevron />
      </button>

      {open && (
        <div
          ref={menuRef}
          style={{ top: coords.top, left: coords.left }}
          className="fixed z-[9999] w-60 bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100 dark:border-gray-700">
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search user..."
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#01728e]"
            />
          </div>
          <div className="max-h-48 overflow-y-auto py-1">
            {filtered.length > 0 ? (
              filtered.map((u) => {
                const isCurrent = assignedUserId === u.id;
                const initials = `${u.firstName?.charAt(0) ?? ""}${u.lastName?.charAt(0) ?? ""}`.toUpperCase();
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={async () => {
                      setOpen(false);
                      if (isCurrent) return;
                      await onChangeAssignee(leadId, u.id, Boolean(assignedUserId));
                    }}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors
                      ${isCurrent
                        ? "bg-amber-50/70 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 font-semibold"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-gray-700/70"}`}
                  >
                    <span className="flex items-center gap-2 truncate capitalize">
                      <span className="w-5 h-5 rounded-full bg-[#01728e]/15 text-[#01728e] dark:text-cyan-300 flex items-center justify-center text-[10px] font-bold shrink-0">
                        {initials || "?"}
                      </span>
                      <span className="truncate">{`${u.firstName ?? ""} ${u.lastName ?? ""}`.trim()}</span>
                    </span>
                    {isCurrent && <FaCheck className="text-amber-500 text-[10px] shrink-0" />}
                  </button>
                );
              })
            ) : (
              <p className="px-3 py-3 text-xs text-slate-400 text-center">No users found</p>
            )}
          </div>
          {assignedUserId && (
            <div className="border-t border-slate-100 dark:border-gray-700 p-1.5">
              <button
                type="button"
                onClick={async () => {
                  setOpen(false);
                  await onChangeAssignee(leadId, null, true);
                }}
                className="w-full px-2.5 py-1.5 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
              >
                Unassign lead
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const LeadContent = (): JSX.Element => {
  const stageState = useLeadStatuses();
  const { statuses: leadStatuses, options: leadStatusOptions, label: leadStatusLabel } = stageState;
  const finalStageKey = leadStatuses.find(stage => stage.type === "final")?.key || "__no_final__";
  const { t } = useTranslation();
  const authUser = useSelector((state: RootState) => state.auth.user);
  const assignmentRoles = authUser?.userRole || [];
  const router = useRouter();
  const searchParams = useSearchParams();
  const isConfigParam = searchParams.get("view") === "configuration";
  const [configurationOpen, setConfigurationOpen] = useState(isConfigParam);
  const canConfigureLeads = assignmentRoles.some(role => ["COMPANY_ADMIN", "SUPER_ADMIN", "ADMIN"].includes(role.code || ""));
  const isAdmin = assignmentRoles.some(role => ["SUPER_ADMIN", "COMPANY_ADMIN", "ADMIN"].includes(role.code || ""));
  const canAssignLeads = canManageAssignments(assignmentRoles);

  useEffect(() => {
    setConfigurationOpen(searchParams.get("view") === "configuration");
  }, [searchParams]);

  useEffect(() => {
    const handleNav = (e: any) => {
      if (e.detail?.path === "/leads") {
        setConfigurationOpen(false);
        if (searchParams.get("view")) {
          router.replace("/leads");
        }
      }
    };
    window.addEventListener("app:navigation", handleNav);
    return () => window.removeEventListener("app:navigation", handleNav);
  }, [searchParams, router]);

  const openConfiguration = () => {
    setConfigurationOpen(true);
    router.push("/leads?view=configuration");
  };

  const closeConfiguration = () => {
    setConfigurationOpen(false);
    if (searchParams.get("view") === "configuration") {
      router.push("/leads");
    }
  };


  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [engagementRefresh, setEngagementRefresh] = useState(0);

  useEffect(() => subscribeToLeadEngagementUpdates(() => {
    setEngagementRefresh(value => value + 1);
    window.dispatchEvent(new Event("follow-up-updated"));
  }), []);
  const leadFetchSequence = useRef({ all: 0, won: 0, lost: 0, assigned: 0 });
  const activeLeadLoadingSequence = useRef(0);
  const [leadData, setLeadData] = useState<Lead[]>([]);
  const [wonLeadData, setWonLeadData] = useState<Lead[]>([]);
  const [totalWonLeads, setTotalWonLeads] = useState<number>(0);
  const [lostLeadData, setLostLeadData] = useState<Lead[]>([]);
  const [assignedLeadData, setAssignedLeadData] = useState<Lead[]>([]);
  const [err, setErr] = useState<string[] | string>("");
  const [currentTab, setCurrentTab] = useState<number>(TAB.ALL);
  const [viewMode, setViewMode] = useState<"table" | "kanban">("kanban");
  const [kanbanLimit, setKanbanLimit] = useState<number | "all">(50);
  const [kanbanVisibleLimit, setKanbanVisibleLimit] = useState<number>(50);
  const [kanbanTotal, setKanbanTotal] = useState<number>(0);
  const [isLoadingMoreKanban, setIsLoadingMoreKanban] = useState<boolean>(false);
  // Advanced filter data sources
  const [userData, setUserData] = useState<User[]>([]);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [currentWonPage, setWonCurrentPage] = useState<number>(1);
  const [currentLostPage, setLostCurrentPage] = useState<number>(1);
  const [currentAssignedPage, setAssignedCurrentPage] = useState<number>(1);
  const [pageLimit, setPageLimit] = useState<number>(10);
  const [wonPageLimit, setWonPageLimit] = useState<number>(10);
  const [lostPageLimit, setLostPageLimit] = useState<number>(10);
  const [assignedPageLimit, setAssignedPageLimit] = useState<number>(10);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalLeads, setTotalLeads] = useState<number | null>(null);
  const [leadCounts, setLeadCounts] = useState<{ final: number; ongoing: number } | null>(null);
  const [wonTotalPages, setWonTotalPages] = useState<number>(1);
  const [lostTotalPages, setLostTotalPages] = useState<number>(1);
  const [assignedTotalPages, setAssignedTotalPages] = useState<number>(1);
  const [searchVal, setSearchVal] = useState<string>("");
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const isFilterFetchReady = useRef<boolean>(false);
  const [dateFilter, setDateFilter] = useState<DateFilter>({ fromDate: "", toDate: "" });
  const [assignFilter, setAssignFilter] = useState<string>("");

  // ✅ SINGLE SOURCE OF TRUTH for all advanced filters (Team, Designation, Sales Person, Source)
  const {
    salesPersonFilter,
    setSalesPersonFilter,
    sourceFilter,
    setSourceFilter,
    reset: resetAdvancedFilters,
    activeCount: activeAdvancedFilterCount,
  } = useAdvancedFilters();

  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);

  const [filters, setFilters] = useState<Record<string, string>>({
    type: "",
    search: "",
    status: "",
    source: "",
    tag: "",
    engagementStatus: "",
    team: "",
    designation: "",
    createdBy: "",
  });

  const pageLimitMap: Record<number, number> = {
    [TAB.ALL]: pageLimit,
    [TAB.WON]: wonPageLimit,
    [TAB.LOST]: lostPageLimit,
    [TAB.ASSIGNED]: assignedPageLimit,
  };

  useEffect(() => {
    if (leadStatuses.length && filters.status && !leadStatuses.some(s => s.key === filters.status)) {
      setFilters(previous => ({...previous, status: ""})); setCurrentPage(1);
    }
  }, [leadStatuses, filters.status]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [isAssigning, setIsAssigning] = useState<boolean>(false);
  const [assignDropdownOpen, setAssignDropdownOpen] = useState<boolean>(false);
  const [assignSearchVal, setAssignSearchVal] = useState<string>("");
  const assignDropdownRef = useRef<HTMLDivElement>(null);

  const [selectedReassignIds, setSelectedReassignIds] = useState<Set<string>>(new Set());
  const [selectedReassignUserId, setSelectedReassignUserId] = useState<string>("");
  const [isReassigning, setIsReassigning] = useState<boolean>(false);
  const [reassignDropdownOpen, setReassignDropdownOpen] = useState<boolean>(false);
  const [reassignSearchVal, setReassignSearchVal] = useState<string>("");
  const reassignDropdownRef = useRef<HTMLDivElement>(null);

  const { hasPermission } = usePermissions();
  const { hasFeature } = useFeatures();
  const salesTasksEnabled = hasFeature(FEATURES.SALES) && hasFeature(FEATURES.CRM);
  const startSalesTask = (mode: SalesTaskMode) => {
    const userId = mode === "assign" ? selectedUserId : selectedReassignUserId;
    const leadIds = Array.from(mode === "assign" ? selectedLeadIds : selectedReassignIds);
    if (!userId || !leadIds.length || leadIds.length > SALES_TASK_BATCH_LIMIT) return;
    try {
      sessionStorage.setItem(SALES_TASK_DRAFT_KEY, JSON.stringify({
        requestId: crypto.randomUUID(), mode, userId, leadIds,
      }));
      router.push("/sales/tasks/create");
    } catch {
      toast.error("Could not open the Sales task form. Please try again.");
    }
  };

  const selectedAssignee = userData.find(user => (user.id || user._id) === selectedUserId);
  const selectedReassignee = userData.find(user => (user.id || user._id) === selectedReassignUserId);
  const dashboardTab = searchParams.get("tab");
  useEffect(() => {
    const tabs: Record<string, number> = { won: TAB.WON, lost: TAB.LOST, assigned: TAB.ASSIGNED };
    const tab = tabs[dashboardTab ?? ""];
    setCurrentTab(tab ?? TAB.ALL);
  }, [dashboardTab]);

  const userid = searchParams.get("userid");
  const query = userid ? { userid } : {};

  // ✅ Build common API filter object
  const getLeadFilters = () => ({
    ...filters,
    ...query,
    ...dateFilter,
    source: sourceFilter || undefined,
    createdBy: salesPersonFilter || undefined,
  });

  // Base data for the active tab
  const baseLeadData =
    currentTab === TAB.ALL ? leadData
      : currentTab === TAB.WON ? wonLeadData
        : currentTab === TAB.LOST ? lostLeadData
          : assignedLeadData;

  // Client-side filter: Sales Person filter compares against lead's createdBy user
  const currentLeadData = useMemo(() => !salesPersonFilter
    ? baseLeadData
    : baseLeadData.filter((item) => item.createdBy?.id === salesPersonFilter),
  [baseLeadData, salesPersonFilter]);

  const fetchAllLeadPages = async (leadFilters: Record<string, any>) => {
    const batchSize = 200;
    const firstResponse = await LeadService.getAll(1, batchSize, leadFilters);
    const firstPage = firstResponse.data.data;
    const totalPages = Math.max(1, Number(firstPage.totalPages) || 1);
    const leads = [...(firstPage.data || [])];

    // Fetch in small groups so the board can show every matching lead without
    // sending an unbounded limit or flooding the API with requests.
    for (let firstPageNumber = 2; firstPageNumber <= totalPages; firstPageNumber += 5) {
      const pageNumbers = Array.from(
        { length: Math.min(5, totalPages - firstPageNumber + 1) },
        (_, index) => firstPageNumber + index,
      );
      const pageResponses = await Promise.all(
        pageNumbers.map((page) => LeadService.getAll(page, batchSize, leadFilters)),
      );
      pageResponses.forEach((response) => leads.push(...(response.data.data.data || [])));
    }

    const uniqueLeads = Array.from(
      new Map<string, Lead>(leads.map((lead): [string, Lead] => [lead.id, lead])).values(),
    );
    return {
      ...firstResponse,
      data: {
        ...firstResponse.data,
        data: { ...firstPage, data: uniqueLeads },
      },
    };
  };

  const fetchKanbanLeads = async (
    leadFilters: Record<string, any>,
    limitMode: number | "all" = kanbanLimit,
    targetCount: number = kanbanVisibleLimit,
  ) => {
    if (limitMode === "all") {
      return fetchAllLeadPages(leadFilters);
    }
    const desired = Math.max(1, targetCount);
    const batchSize = Math.min(200, desired);
    const firstResponse = await LeadService.getAll(1, batchSize, leadFilters);
    const firstPage = firstResponse.data.data;
    const totalAvailable = Number(firstPage.total ?? firstPage.data?.length ?? 0);
    const leads: Lead[] = [...(firstPage.data || [])];

    if (desired > batchSize && leads.length < totalAvailable) {
      const pagesNeeded = Math.min(
        Math.ceil(desired / batchSize),
        Math.max(1, Number(firstPage.totalPages) || 1),
      );
      for (let startPage = 2; startPage <= pagesNeeded; startPage += 5) {
        const pageNumbers = Array.from(
          { length: Math.min(5, pagesNeeded - startPage + 1) },
          (_, index) => startPage + index,
        );
        const pageResponses = await Promise.all(
          pageNumbers.map((page) => LeadService.getAll(page, batchSize, leadFilters)),
        );
        pageResponses.forEach((response) => leads.push(...(response.data.data.data || [])));
      }
    }

    const uniqueLeads = Array.from(
      new Map<string, Lead>(leads.map((lead): [string, Lead] => [lead.id, lead])).values(),
    ).slice(0, desired);

    return {
      ...firstResponse,
      data: {
        ...firstResponse.data,
        data: { ...firstPage, data: uniqueLeads, total: totalAvailable },
      },
    };
  };

  const getLeadData = async (
    showLoading = true,
    allPages = viewMode === "kanban",
    overrideLimit?: number | "all",
    overrideTarget?: number,
  ): Promise<void> => {
    const requestId = ++leadFetchSequence.current.all;
    const loadingId = showLoading ? ++activeLeadLoadingSequence.current : null;
    if (showLoading) setIsLoading(true);
    try {
      const result = allPages
        ? await fetchKanbanLeads(
            getLeadFilters(),
            overrideLimit ?? kanbanLimit,
            overrideTarget ?? kanbanVisibleLimit,
          )
        : await LeadService.getAll(currentPage, pageLimit, getLeadFilters());
      if (requestId !== leadFetchSequence.current.all) return;
      if (result.status === 200) {
        const data = result.data.data;
        setLeadData(data.data);
        setTotalLeads(Number(data.total ?? data.data?.length ?? 0));
        if (!allPages) {
          setCurrentPage(Number(data.page));
          setPageLimit(Number(data.limit));
        } else {
          setKanbanTotal(Number(data.total ?? data.data.length));
        }
        setTotalPages(allPages
          ? Math.max(1, Math.ceil(Number(data.total ?? data.data.length) / pageLimit))
          : Number(data.totalPages));
        setTotalLeads(typeof data.total === "number" ? data.total : null);
        setLeadCounts(typeof data.finalCount === "number" && typeof data.ongoingCount === "number" ? { final: data.finalCount, ongoing: data.ongoingCount } : null);
      }
    } catch (error) {
      if (requestId !== leadFetchSequence.current.all) return;
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    } finally {
      if (loadingId !== null && loadingId === activeLeadLoadingSequence.current) setIsLoading(false);
    }
  };

  const getWonLeadData = async (
    showLoading = true,
    allPages = viewMode === "kanban",
    overrideLimit?: number | "all",
    overrideTarget?: number,
  ): Promise<void> => {
    const requestId = ++leadFetchSequence.current.won;
    const loadingId = showLoading ? ++activeLeadLoadingSequence.current : null;
    if (showLoading) setIsLoading(true);
    try {
      const leadFilters = {
        ...getLeadFilters(),
        status: finalStageKey,
      };
      const result = allPages
        ? await fetchKanbanLeads(
            leadFilters,
            overrideLimit ?? kanbanLimit,
            overrideTarget ?? kanbanVisibleLimit,
          )
        : await LeadService.getAll(currentWonPage, wonPageLimit, leadFilters);
      if (requestId !== leadFetchSequence.current.won) return;
      if (result.status === 200) {
        const data = result.data.data;
        setWonLeadData(data.data);
        setTotalWonLeads(Number(data.total ?? data.data?.length ?? 0));
        if (!allPages) {
          setWonCurrentPage(Number(data.page));
          setWonPageLimit(Number(data.limit));
        } else {
          setKanbanTotal(Number(data.total ?? data.data.length));
        }
        setWonTotalPages(allPages
          ? Math.max(1, Math.ceil(Number(data.total ?? data.data.length) / wonPageLimit))
          : Number(data.totalPages));
      }
    } catch (error) {
      if (requestId !== leadFetchSequence.current.won) return;
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    } finally {
      if (loadingId !== null && loadingId === activeLeadLoadingSequence.current) setIsLoading(false);
    }
  };

  const getLostLeadData = async (
    showLoading = true,
    allPages = viewMode === "kanban",
    overrideLimit?: number | "all",
    overrideTarget?: number,
  ): Promise<void> => {
    const requestId = ++leadFetchSequence.current.lost;
    const loadingId = showLoading ? ++activeLeadLoadingSequence.current : null;
    if (showLoading) setIsLoading(true);
    try {
      const leadFilters = {
        ...getLeadFilters(),
        status: SALES_STATUS.LOST,
      };
      const result = allPages
        ? await fetchKanbanLeads(
            leadFilters,
            overrideLimit ?? kanbanLimit,
            overrideTarget ?? kanbanVisibleLimit,
          )
        : await LeadService.getAll(currentLostPage, lostPageLimit, leadFilters);
      if (requestId !== leadFetchSequence.current.lost) return;
      if (result.status === 200) {
        const data = result.data.data;
        setLostLeadData(data.data);
        if (!allPages) {
          setLostCurrentPage(Number(data.page));
          setLostPageLimit(Number(data.limit));
        } else {
          setKanbanTotal(Number(data.total ?? data.data.length));
        }
        setLostTotalPages(allPages
          ? Math.max(1, Math.ceil(Number(data.total ?? data.data.length) / lostPageLimit))
          : Number(data.totalPages));
      }
    } catch (error) {
      if (requestId !== leadFetchSequence.current.lost) return;
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    } finally {
      if (loadingId !== null && loadingId === activeLeadLoadingSequence.current) setIsLoading(false);
    }
  };

  const getAssignedLeadData = async (
    showLoading = true,
    allPages = viewMode === "kanban",
    overrideLimit?: number | "all",
    overrideTarget?: number,
  ): Promise<void> => {
    const requestId = ++leadFetchSequence.current.assigned;
    const loadingId = showLoading ? ++activeLeadLoadingSequence.current : null;
    if (showLoading) setIsLoading(true);
    try {
      const leadFilters = {
        ...getLeadFilters(),
        isAssigned: true,
        assignee: assignFilter || undefined,
      };
      const result = allPages
        ? await fetchKanbanLeads(
            leadFilters,
            overrideLimit ?? kanbanLimit,
            overrideTarget ?? kanbanVisibleLimit,
          )
        : await LeadService.getAll(currentAssignedPage, assignedPageLimit, leadFilters);
      if (requestId !== leadFetchSequence.current.assigned) return;
      if (result.status === 200) {
        const data = result.data.data;
        setAssignedLeadData(data.data);
        if (!allPages) {
          setAssignedCurrentPage(Number(data.page));
          setAssignedPageLimit(Number(data.limit));
        } else {
          setKanbanTotal(Number(data.total ?? data.data.length));
        }
        setAssignedTotalPages(allPages
          ? Math.max(1, Math.ceil(Number(data.total ?? data.data.length) / assignedPageLimit))
          : Number(data.totalPages));
      }
    } catch (error) {
      if (requestId !== leadFetchSequence.current.assigned) return;
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) setErr(extractErrorMessages(error));
      else setErr(["Something went wrong"]);
    } finally {
      if (loadingId !== null && loadingId === activeLeadLoadingSequence.current) setIsLoading(false);
    }
  };

  const handleKanbanLimitChange = (raw: string) => {
    if (raw === "all") {
      setKanbanLimit("all");
      return;
    }
    const next = Number(raw) || 50;
    setKanbanLimit(next);
    setKanbanVisibleLimit(next);
  };

  const handleKanbanLoadMore = async () => {
    if (isLoadingMoreKanban || kanbanLimit === "all") return;
    const nextTarget = kanbanVisibleLimit + 50;
    setKanbanVisibleLimit(nextTarget);
    setIsLoadingMoreKanban(true);
    try {
      if (currentTab === TAB.ALL) {
        await getLeadData(false, true, kanbanLimit, nextTarget);
      } else if (currentTab === TAB.WON) {
        await getWonLeadData(false, true, kanbanLimit, nextTarget);
      } else if (currentTab === TAB.LOST) {
        await getLostLeadData(false, true, kanbanLimit, nextTarget);
      } else {
        await getAssignedLeadData(false, true, kanbanLimit, nextTarget);
      }
    } finally {
      setIsLoadingMoreKanban(false);
    }
  };

  const getUserData = async (): Promise<void> => {
    try {
      const result = await AuthService.getAllActiveWithoutPagination();
      if (result.status === 200) setUserData(result.data.data);
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
    }
  };

  const activeFinalStageKey = currentTab === TAB.WON ? finalStageKey : null;

  useEffect(() => {
    if (kanbanLimit !== "all") {
      setKanbanVisibleLimit(kanbanLimit);
    }
  }, [currentTab, kanbanLimit]);

  useEffect(() => {
    if (currentTab === TAB.ALL) {
      getLeadData(true);
    } else if (currentTab === TAB.WON) {
      getWonLeadData(true);
    } else if (currentTab === TAB.LOST) {
      getLostLeadData(true);
    } else {
      getAssignedLeadData(true);
    }
  }, [
    currentTab,
    currentPage,
    pageLimit,
    currentWonPage,
    wonPageLimit,
    currentLostPage,
    lostPageLimit,
    currentAssignedPage,
    assignedPageLimit,
    assignFilter,
    activeFinalStageKey,
    viewMode,
    kanbanLimit,
    engagementRefresh,
  ]);
  useEffect(() => {
    getUserData();
  }, []);

  // Close assign dropdowns on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (assignDropdownRef.current && !assignDropdownRef.current.contains(e.target as Node)) {
        setAssignDropdownOpen(false);
      }
      if (reassignDropdownRef.current && !reassignDropdownRef.current.contains(e.target as Node)) {
        setReassignDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Clear search when dropdowns close
  useEffect(() => { if (!assignDropdownOpen) setAssignSearchVal(""); }, [assignDropdownOpen]);
  useEffect(() => { if (!reassignDropdownOpen) setReassignSearchVal(""); }, [reassignDropdownOpen]);

  // const assignableLeads = currentLeadData.filter(
  //   (l) => l.leadSource === LEAD_SOURCE_TYPE.ADMIN_CREATED && !l.assignedTo?.length
  // );
  // const assignableLeads = currentLeadData;
  const assignableLeads = currentLeadData.filter(
  (lead) => !lead.assignedTo?.length
);
// const isAllSelected =
//   assignableLeads.length > 0 &&
//   assignableLeads.every((lead) => selectedLeadIds.has(lead.id));

// const isIndeterminate =
//   selectedLeadIds.size > 0 &&
//   selectedLeadIds.size < assignableLeads.length;

  const selectedAssignableCount = assignableLeads.filter((lead) =>
  selectedLeadIds.has(lead.id)
).length;

const isAllSelected =
  assignableLeads.length > 0 &&
  selectedAssignableCount === assignableLeads.length;

const isIndeterminate =
  selectedAssignableCount > 0 &&
  selectedAssignableCount < assignableLeads.length;
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = isIndeterminate;
  }, [isIndeterminate]);
  const handleSelectAll = () => {
  const s = new Set(selectedLeadIds);

  if (isAllSelected) {
    // All unassigned are selected → deselect them
    assignableLeads.forEach((lead) => {
      s.delete(lead.id);
    });
  } else {
    // Select all unassigned leads
    assignableLeads.forEach((lead) => {
      s.add(lead.id);
    });
  }

  setSelectedLeadIds(s);
};

  // const handleSelectAll = () => {
  //   const s = new Set(selectedLeadIds);
  //   if (isAllSelected) assignableLeads.forEach((l) => s.delete(l.id));
  //   else assignableLeads.forEach((l) => s.add(l.id));
  //   setSelectedLeadIds(s);
  // };
  const handleSelectOne = (id: string) => {
    const s = new Set(selectedLeadIds);
    s.has(id) ? s.delete(id) : s.add(id);
    setSelectedLeadIds(s);
  };
  const clearAssignSelection = () => {
    setSelectedLeadIds(new Set());
    setSelectedUserId("");
  };

  const handleAssignLeads = async (): Promise<void> => {
    if (!canAssignLeads || !hasPermission(PERMISSIONS.assignLead)) return;
    if (!selectedUserId) {
      toast.warning("Please select a user to assign leads to");
      return;
    }
    if (selectedLeadIds.size === 0) {
      toast.warning("Please select at least one lead");
      return;
    }
    setIsAssigning(true);
    try {
      const result = await LeadService.assignBulkLead(selectedUserId, Array.from(selectedLeadIds));
      if (result.status === 200) {
        const { assigned, skipped, skippedRecords } = result.data.data;
        toast.success(`${assigned} lead(s) assigned successfully`);
        if (skipped > 0) {
          toast.info(`${skipped} lead(s) were skipped`);
          console.info("Skipped:", skippedRecords);
        }
        clearAssignSelection();
        await Promise.all([getLeadData(true), getAssignedLeadData(false)]);
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        setErr(m);
        toast.error(`${m}`);
      } else setErr(["Something went wrong"]);
    } finally {
      setIsAssigning(false);
    }
  };

  const allAssignedSelected = assignedLeadData.length > 0 && assignedLeadData.every((l) => selectedReassignIds.has(l.id));
  const isReassignIndeterminate = selectedReassignIds.size > 0 && !allAssignedSelected;
  const reassignSelectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (reassignSelectAllRef.current) reassignSelectAllRef.current.indeterminate = isReassignIndeterminate;
  }, [isReassignIndeterminate]);

  const handleReassignSelectAll = () => {
    const s = new Set(selectedReassignIds);
    if (allAssignedSelected) assignedLeadData.forEach((l) => s.delete(l.id));
    else assignedLeadData.forEach((l) => s.add(l.id));
    setSelectedReassignIds(s);
  };
  const handleReassignSelectOne = (id: string) => {
    const s = new Set(selectedReassignIds);
    s.has(id) ? s.delete(id) : s.add(id);
    setSelectedReassignIds(s);
  };
  const clearReassignSelection = () => {
    setSelectedReassignIds(new Set());
    setSelectedReassignUserId("");
  };

  const handleReassignLeads = async (): Promise<void> => {
    if (!canAssignLeads || !hasPermission(PERMISSIONS.reassignLead)) return;
    if (!selectedReassignUserId) {
      toast.warning("Please select a user to reassign leads to");
      return;
    }
    if (selectedReassignIds.size === 0) {
      toast.warning("Please select at least one lead to reassign");
      return;
    }
    setIsReassigning(true);
    try {
      const result = await LeadService.reassignBulkLead({
        userId: selectedReassignUserId,
        leadsId: Array.from(selectedReassignIds),
      });
      if (result.status === 200) {
        const { reassigned, skipped, skippedRecords } = result.data.data;
        toast.success(`${reassigned} lead(s) reassigned successfully`);
        if (skipped > 0) {
          toast.info(`${skipped} lead(s) skipped`);
          console.info("Skipped:", skippedRecords);
        }
        clearReassignSelection();
        await getAssignedLeadData();
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        setErr(m);
        toast.error(`${m}`);
      } else setErr(["Something went wrong"]);
    } finally {
      setIsReassigning(false);
    }
  };

  const [inlineAssigningLeadId, setInlineAssigningLeadId] = useState<string | null>(null);

  const handleInlineAssignChange = async (
    leadId: string,
    newUserId: string | null,
    wasAssigned: boolean
  ): Promise<void> => {
    setInlineAssigningLeadId(leadId);
    try {
      if (!newUserId) {
        const res = await LeadService.revokeLeads([leadId]);
        if (res.status === 200) {
          toast.success("Lead unassigned successfully");
          await Promise.all([getAssignedLeadData(), getLeadData()]);
        }
      } else if (wasAssigned) {
        const res = await LeadService.reassignBulkLead({ userId: newUserId, leadsId: [leadId] });
        if (res.status === 200) {
          const target = userData.find((u) => u.id === newUserId);
          const name = target ? `${target.firstName} ${target.lastName}`.trim() : "user";
          toast.success(`Lead reassigned to ${name}`);
          await Promise.all([getAssignedLeadData(), getLeadData()]);
        }
      } else {
        const res = await LeadService.assignBulkLead(newUserId, [leadId]);
        if (res.status === 200) {
          const target = userData.find((u) => u.id === newUserId);
          const name = target ? `${target.firstName} ${target.lastName}`.trim() : "user";
          toast.success(`Lead assigned to ${name}`);
          await Promise.all([getAssignedLeadData(), getLeadData()]);
        }
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        toast.error(Array.isArray(m) ? m[0] : `${m}`);
      } else {
        toast.error("Failed to update assignee");
      }
    } finally {
      setInlineAssigningLeadId(null);
    }
  };

  const handleRevokeLeads = async (): Promise<void> => {
    if (!canAssignLeads || !hasPermission(PERMISSIONS.assignLead)) return;
    if (selectedReassignIds.size === 0) {
      toast.warning("Please select a lead to reassign");
      return;
    }
    try {
      const confirm = await ConfirmPopup({
        text: `Are you want to revoke ${selectedReassignIds.size} leads`,
        title: "Are you sure",
        btnTxt: "Yes, revoke"
      });
      if (confirm.isConfirmed) {
        const result = await LeadService.revokeLeads(Array.from(selectedReassignIds));
        if (result.status === 200) {
          toast.success(`${selectedReassignIds.size} leads revoked successfully`);
          await getAssignedLeadData();
        }
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        setErr(m);
        toast.error(`${m}`);
      } else setErr(["Something went wrong"]);
    } finally {
      setIsReassigning(false);
    }
  };

  const handleDelete = async (id: ParamValue, name: string): Promise<void> => {
    if (!isAdmin) return;
    try {
      const confirm = await ConfirmPopup({
        text: `Are you want to delete ${name} lead`,
        title: "Are you sure",
        btnTxt: "Yes, delete"
      });
      if (confirm.isConfirmed) {
        const leadIdStr = String(id);
        const result = await LeadService.delete(leadIdStr);
        if (result.status === 200) {
          toast.success(`${name} lead deleted successfully`);
          setLeadData((prev) => prev.filter((l) => l.id !== leadIdStr));
          setWonLeadData((prev) => prev.filter((l) => l.id !== leadIdStr));
          setLostLeadData((prev) => prev.filter((l) => l.id !== leadIdStr));
          setAssignedLeadData((prev) => prev.filter((l) => l.id !== leadIdStr));
          setSelectedLeadIds((prev) => {
            const next = new Set(prev);
            next.delete(leadIdStr);
            return next;
          });
          setSelectedReassignIds((prev) => {
            const next = new Set(prev);
            next.delete(leadIdStr);
            return next;
          });
        }
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const m = extractErrorMessages(error);
        setErr(m);
        toast.error(`${m}`);
      } else setErr(["Something went wrong"]);
    }
  };

  const updateLeadStatus = async (id: string, newStatus: LeadEngagementStatus, followUpIn?: string): Promise<void> => {
    try {
      const result = await LeadService.updateEngagementStatus(id, {
        status: newStatus,
        ...(followUpIn ? { followUpIn } : {}),
      });

      if (result.status === 200 && result.data?.success !== false) {
        const label = STATUS_CONFIG[newStatus]?.label ?? newStatus;
        toast.success(result.data?.message || `Lead status updated to "${label}" successfully`);

        setLeadData((prevData) =>
          prevData.map((lead) =>
            lead.id === id ? {
              ...lead,
              connectStatus: newStatus,
              followUpAt: newStatus === LeadEngagementStatus.FOLLOW_UP
                ? result.data?.data?.followUpAt ?? lead.followUpAt
                : null,
            } : lead
          )
        );
        setAssignedLeadData((prevData) =>
          prevData.map((lead) =>
            lead.id === id ? {
              ...lead,
              connectStatus: newStatus,
              followUpAt: newStatus === LeadEngagementStatus.FOLLOW_UP
                ? result.data?.data?.followUpAt ?? lead.followUpAt
                : null,
            } : lead
          )
        );
      } else {
        const msg = result.data?.message || "Failed to update lead status";
        toast.error(msg);
      }
    } catch (error) {
      process.env.NEXT_PUBLIC_ENV === "development" && console.error(error);
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
        toast.error(Array.isArray(messages) ? messages[0] : `${messages}`);
      } else {
        setErr(["Something went wrong"]);
        toast.error("Something went wrong while updating lead status");
      }
    }
  };

  const handleTabs = async (no: number): Promise<void> => {
    setCurrentTab(no);
    clearAssignSelection();
    clearReassignSelection();
  };

  const handlePageLimit = (val: number): void => {
    if (currentTab === TAB.ALL) {
      setCurrentPage(1);
      setPageLimit(val);
    } else if (currentTab === TAB.WON) {
      setWonCurrentPage(1);
      setWonPageLimit(val);
    } else if (currentTab === TAB.LOST) {
      setLostCurrentPage(1);
      setLostPageLimit(val);
    } else if (currentTab === TAB.ASSIGNED) {
      setAssignedCurrentPage(1);
      setAssignedPageLimit(val);
    }
  };

  // ✅ Updated handlers for advanced filters

  const handleSalesPersonFilter = (value: string): void => {
    setSalesPersonFilter(value);
    setFilters((prev) => ({ ...prev, createdBy: value }));
  };

  const handleSourceFilter = (value: "" | "all" | "company" | "referral"): void => {
    setSourceFilter(value);
    setFilters((prev) => ({ ...prev, source: value }));
  };

  const clearAllAdvancedFilters = (): void => {
    resetAdvancedFilters();
    setFilters((prev) => ({
      ...prev,
      type: "",
      status: "",
      tag: "",
      engagementStatus: "",
      team: "",
      designation: "",
      source: "",
      createdBy: "",
    }));
    setAssignFilter("");
  };

  const prevTabRef = useRef<number>(currentTab);
  const skipNextFilterFetchRef = useRef(false);

  // ✅ Fixed search handler to use 'search' field (single debounce in filter effect)
  const handleSearch = (val: string) => {
    setSearchVal(val);
    setFilters((prev) => ({ ...prev, search: val }));
  };

  const handleProjectType = (val: string): void => {
    setFilters((prev) => ({ ...prev, type: val }));
  };

  const handleStatus = (val: string): void => {
    setFilters((prev) => ({ ...prev, status: val }));
  };

  const handleSource = (val: string): void => {
    setFilters((prev) => ({ ...prev, source: val }));
  };

  const handleDataTag = (val: string): void => {
    setFilters((prev) => ({ ...prev, tag: val }));
  };

  function clearFields() {
    const selects = document.querySelectorAll<HTMLSelectElement>("select.field");
    selects.forEach((select) => {
      select.value = "";
    });
  }

  // ✅ SINGLE effect — refetch whenever any filter changes
  useEffect(() => {
    // Page-specific effects load the initial data. Skip the initial mount run
    // so we never trigger a duplicate request + shimmer cycle on load.
    if (!isFilterFetchReady.current) {
      isFilterFetchReady.current = true;
      return;
    }

    // Tab switches already trigger a direct fetch via the currentTab effect;
    // avoid double-fetching when filters reset on tab switch.
    if (skipNextFilterFetchRef.current) {
      skipNextFilterFetchRef.current = false;
      return;
    }

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      if (currentTab === TAB.ALL) {
        setCurrentPage(1);
        getLeadData();
      } else if (currentTab === TAB.WON) {
        setWonCurrentPage(1);
        getWonLeadData();
      } else if (currentTab === TAB.LOST) {
        setLostCurrentPage(1);
        getLostLeadData();
      } else if (currentTab === TAB.ASSIGNED) {
        setAssignedCurrentPage(1);
        getAssignedLeadData();
      }
    }, 250);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [filters, dateFilter, sourceFilter, salesPersonFilter, assignFilter]);

  // ✅ SINGLE effect — reset everything ONLY when switching tabs (not on initial mount)
  useEffect(() => {
    if (prevTabRef.current === currentTab) return;
    prevTabRef.current = currentTab;
    skipNextFilterFetchRef.current = true;
    setFilters({
      type: "",
      search: "",
      status: "",
      source: "",
      tag: "",
      engagementStatus: "",
      team: "",
      designation: "",
      createdBy: "",
    });
    setSearchVal("");
    setDateFilter({ fromDate: "", toDate: "" });
    resetAdvancedFilters();
    clearAssignSelection();
    clearReassignSelection();
    clearFields();
  }, [currentTab]);

  const [limitOpen, setLimitOpen] = useState(false);
  const limits = [10, 20, 30, 40, 50, 100, 200];
  const handleLimit = (n: number) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    handlePageLimit(Number(n));
  };
  

  const options: Record<
    string,
    { value: string[]; handlefunction: (value: string) => void }
  > = {
    Status: {
      value: leadStatuses.map(s => s.key),
      handlefunction: handleStatus,
    },
  };

  const Spinner = ({ color }: { color: string }) => (
    <svg className={`animate-spin h-4 w-4 ${color}`} fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
    </svg>
  );

  const SkeletonRows = ({ cols }: { cols: number }) =>
    Array.from({ length: 10 }).map((_, i) => (
      <tr key={i} className={i % 2 === 0 ? "bg-white dark:bg-transparent" : "bg-slate-100/50 dark:bg-slate-800"}>
        {Array.from({ length: cols }).map((__, j) => (
          <td key={j} className="p-4">
            <Skeleton height={28} borderRadius={8} />
          </td>
        ))}
      </tr>
    ));

  const RowActions = ({ item }: { item: Lead }) => (
    <div className="flex items-center gap-1 px-4 py-3.5">
      {hasPermission(PERMISSIONS.readLead) ? (
        <Link
          href={`/leads/view/${item.id}`}
          className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors"
          title="View"
        >
          <FaRegEye size={15} />
        </Link>
      ) : (
        <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
          <FaRegEye size={15} />
        </span>
      )}
      {hasPermission(PERMISSIONS.updateLead) && item.status !== SALES_STATUS.DELETE ? (
        <Link
          href={`/leads/update/${item.id}`}
          className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          title="Edit"
        >
          <MdOutlineEdit size={16} />
        </Link>
      ) : (
        <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
          <MdOutlineEdit size={16} />
        </span>
      )}
      {!item.inDeal && hasPermission(PERMISSIONS.createDeal) ? (
        item.status !== SALES_STATUS.DELETE ? (
          item.inDeal === false ? (
            <Link
              href={`/leads/make-deal/${item.id}`}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors"
              title="Create Deal"
            >
              <FaRegHandshake size={15} />
            </Link>
          ) : (
            <span title={t("already_on_deal")} className="h-8 w-8 flex items-center justify-center rounded-lg text-cyan-400">
              <FaHandshake size={15} />
            </span>
          )
        ) : (
          <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
            <FaHandshake size={15} />
          </span>
        )
      ) : (
        <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
          <FaHandshake size={15} />
        </span>
      )}
      {isAdmin && item.status !== SALES_STATUS.DELETE && (
        <button
          type="button"
          onClick={() => handleDelete(item.id, item.fullName || item.lead_id || "Lead")}
          className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors cursor-pointer"
          title="Delete"
        >
          <MdDeleteOutline size={17} />
        </button>
      )}
    </div>
  );

  const handleStatusChange = async (leadId: string, newStatus: string) => {
    const targetStage = leadStatuses.find((s) => s.key === newStatus);
    const targetLead =
      leadData.find((l) => l.id === leadId) ||
      assignedLeadData.find((l) => l.id === leadId) ||
      wonLeadData.find((l) => l.id === leadId) ||
      lostLeadData.find((l) => l.id === leadId);

    if (targetStage?.type === "final" && targetLead && !targetLead.inDeal) {
      router.push(`/leads/make-deal/${leadId}`);
      return false;
    }

    const prevLeadData = leadData;
    const prevWonLeadData = wonLeadData;
    const prevLostLeadData = lostLeadData;
    const prevAssignedLeadData = assignedLeadData;

    const updatedAt = new Date().toISOString();
    const updateStatusInList = (list: Lead[]) => {
      const lead = list.find(item => item.id === leadId);
      if (!lead) return list;

      return [
        { ...lead, status: newStatus, updatedAt },
        ...list.filter(item => item.id !== leadId),
      ];
    };

    setLeadData(updateStatusInList);
    setWonLeadData(updateStatusInList);
    setLostLeadData(updateStatusInList);
    setAssignedLeadData(updateStatusInList);

    try {
      const result = await LeadService.updateStatus(leadId, { status: newStatus });
      if (result.status === 200) {
        toast.success(result.data.message || "Status updated successfully");
        return true;
      }
      setLeadData(prevLeadData);
      setWonLeadData(prevWonLeadData);
      setLostLeadData(prevLostLeadData);
      setAssignedLeadData(prevAssignedLeadData);
      return false;
    } catch (error) {
      setLeadData(prevLeadData);
      setWonLeadData(prevWonLeadData);
      setLostLeadData(prevLostLeadData);
      setAssignedLeadData(prevAssignedLeadData);
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const messages = status && status >= 400 && status < 500 && axios.isAxiosError(error)
        ? extractErrorMessages(error)
        : undefined;
      toast.error((Array.isArray(messages) ? messages[0] : messages) || "Failed to update status");
      return false;
    }
  };

  const renderLeadRows = (data: Lead[]) => {
    if (!isLoading && data.length === 0)
      return (
        <tr>
          <td className="p-8 text-center text-slate-400 text-sm" colSpan={10}>
            {t("no_leads_found")}
          </td>
        </tr>
      );
    if (isLoading) return <SkeletonRows cols={(canAssignLeads && hasPermission(PERMISSIONS.assignLead)) && currentTab === TAB.ALL ? 11 : 10} />;

    return data.map((item, i) => {
      const isChecked = selectedLeadIds.has(item.id);
      return (
        <tr
          key={item.lead_id}
          className={`${
            isChecked
              ? "bg-slate-50 dark:bg-slate-900/20 border-l-[3px] border-l-cyan-500"
              : "border-b border-slate-100 dark:border-gray-700/60 hover:bg-slate-50 dark:hover:bg-gray-700/30"
          } w-full transition-colors duration-150 text-nowrap`}
        >
          {(canAssignLeads && hasPermission(PERMISSIONS.assignLead)) && currentTab === TAB.ALL && (
            <td className="px-4 py-3.5 text-center">
              {!item.assignedTo?.length ? (
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only" checked={isChecked} onChange={() => handleSelectOne(item.id)} />
                  <div
                    className={`w-4.5 h-4.5 rounded-sm border-2 flex items-center justify-center transition-all duration-150
                    ${
                      isChecked
                        ? "bg-cyan-600 border-cyan-600"
                        : "bg-white dark:bg-gray-700 border-slate-300 dark:border-slate-500 hover:border-cyan-400"
                    }`}
                  >
                    {isChecked && <FaCheck className="text-white text-[9px]" />}
                  </div>
                </label>
              ) : item.assignedTo?.length ? (
                <span
                  className="inline-flex items-center justify-center w-4.5 h-4.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30"
                  title={t("already_assigned")}
                >
                  <FaCheck className="text-emerald-500 text-[8px]" />
                </span>
              ) : (
                <span className="inline-flex items-center justify-center w-4.5 h-4.5" title={t("self_created_leads_cannot_be_assigned")}>
                  <span className="block w-2.5 h-0.5 bg-slate-300 dark:bg-slate-600 rounded-full" />
                </span>
              )}
            </td>
          )}

          <td className="px-4 py-3.5">
            <p className="capitalize font-semibold text-[13px] text-slate-700 dark:text-slate-200">{item.fullName || item.lead_id}</p>
            <SensitiveField value={item.email} link={`mailto:${item.email}`} maskedValue={maskEmail(item.email)} fontSize="[13px]" />
          </td>
          <td className="px-4 py-3.5">
            <CallablePhone
              lead={item}
              displayValue={maskPhone(item.phone) || item.phone}
              onLeadUpdated={(leadId, updatedLead) => {
                setLeadData((previous) => previous.map((item) =>
                  item.id === leadId ? { ...item, ...updatedLead } : item
                ));
              }}
              onCallDisposed={(leadId, connectStatus) => {
                setLeadData((prev) =>
                  prev.map((l) => l.id === leadId ? { ...l, connectStatus } : l)
                );
              }}
            />
            {item.callSummary && item.callSummary.totalCalls > 0 && (
              <div className="mt-1">
                <CallSummaryBadge summary={item.callSummary} compact />
              </div>
            )}
          </td>
          <td className="px-4 py-3.5">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 capitalize">
              {(item.projectType || "N/A").replace(/_/g, " ")}
            </span>
          </td>
          <td className="px-4 py-3.5">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-cyan-50 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400 capitalize">
              {(item.source || "N/A").replace(/_/g, " ")}
            </span>
          </td>
          <td className="px-4 py-3.5">
            <StatusBadge status={item.status} label={leadStatusLabel(item.status)} color={leadStatuses.find(s => s.key === item.status)?.color} />
          </td>
          <td className="px-4 py-3.5">
            <TagBadge tag={item.dataTag || "N/A"} />
          </td>
          <td className="px-4 py-3.5">
            <CreatedAt timestamp={item.createdAt} />
          </td>
          <td className="px-4 py-3.5">
            <span className="text-[13px] text-slate-500 dark:text-slate-400 capitalize">
              {item.createdBy?.firstName + " " + item.createdBy?.lastName}
            </span>
          </td>
          <td className="px-4 py-3.5">
            {item.campaign ? (
              <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 capitalize max-w-[140px] truncate" title={item.campaign}>
                {item.campaign}
              </span>
            ) : (
              <span className="text-[12px] text-slate-400 dark:text-slate-500">N/A</span>
            )}
          </td>
          <td className="px-4 py-3.5">
            {hasPermission(PERMISSIONS.updateLead) ? (
              <StatusDropdown currentStatus={item.connectStatus as LeadEngagementStatus} Id={item.id} followUpAt={item.followUpAt} onStatusUpdate={updateLeadStatus} />
            ) : (
              <StatusBadge status={item.connectStatus || "N/A"} />
            )}
          </td>
          <td>
            <RowActions item={item} />
          </td>
        </tr>
      );
    });
  };

  const renderAssignedRows = () => {
    if (!isLoading && assignedLeadData.length === 0)
      return (
        <tr>
          <td colSpan={12} className="py-20 text-center">
            <div className="flex flex-col items-center gap-3">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center border border-amber-100 dark:border-amber-800/30">
                <RiUserSharedLine className="text-amber-400 text-3xl" />
              </div>
              <p className="text-slate-600 dark:text-slate-300 text-sm font-semibold">{t("no_assigned_leads_yet")}</p>
              <p className="text-slate-400 dark:text-slate-500 text-xs max-w-xs">{t("assign_leads_from_the_all_leads")}</p>
            </div>
          </td>
        </tr>
      );
    if (isLoading) return <SkeletonRows cols={12} />;

    return currentLeadData.map((item, i) => {
      const isChecked = selectedReassignIds.has(item.id);
      const assignedUser = item.assignedTo?.[0] as unknown as { firstName?: string; lastName?: string } | null;
      const assignedUserId = item.assignedTo?.[0] as unknown as { id?: string } | null;

      return (
        <tr
          key={item.lead_id}
          className={`${
            isChecked
              ? "bg-amber-50 dark:bg-amber-900/10 border-l-[3px] border-l-amber-500"
              : "border-b border-slate-100 dark:border-gray-700/60 hover:bg-slate-50 dark:hover:bg-gray-700/30"
          } w-full transition-colors duration-150 text-nowrap`}
        >
          {(canAssignLeads && hasPermission(PERMISSIONS.reassignLead)) && (
            <td className="px-4 py-3.5 text-center">
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" className="sr-only" checked={isChecked} onChange={() => handleReassignSelectOne(item.id)} />
                <div
                  className={`w-4.5 h-4.5 rounded-sm border-2 flex items-center justify-center transition-all duration-150
                  ${
                    isChecked
                      ? "bg-amber-500 border-amber-500"
                      : "bg-white dark:bg-gray-700 border-slate-300 dark:border-slate-500 hover:border-amber-400"
                  }`}
                >
                  {isChecked && <FaCheck className="text-white text-[9px]" />}
                </div>
              </label>
            </td>
          )}

          <td className="px-4 py-3.5">
            <p className="capitalize font-semibold text-[13px] text-slate-700 dark:text-slate-200">{item.fullName || item.lead_id}</p>
            <SensitiveField value={item.email} link={`mailto:${item.email}`} maskedValue={maskEmail(item.email)} fontSize="[13px]" />
          </td>
          <td className="px-4 py-3.5">
            <CallablePhone
              lead={item}
              displayValue={maskPhone(item.phone) || item.phone}
              onLeadUpdated={(leadId, updatedLead) => {
                setLeadData((previous) => previous.map((item) =>
                  item.id === leadId ? { ...item, ...updatedLead } : item
                ));
              }}
              onCallDisposed={(leadId, connectStatus) => {
                setAssignedLeadData((prev) =>
                  prev.map((l) => l.id === leadId ? { ...l, connectStatus } : l)
                );
              }}
            />
            {item.callSummary && item.callSummary.totalCalls > 0 && (
              <div className="mt-1">
                <CallSummaryBadge summary={item.callSummary} compact />
              </div>
            )}
          </td>
          <td className="px-4 py-3.5">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 capitalize">
              {(item.projectType || "N/A").replace(/_/g, " ")}
            </span>
          </td>
          <td className="px-4 py-3.5">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-cyan-50 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400 capitalize">
              {(item.source || "N/A").replace(/_/g, " ")}
            </span>
          </td>
          <td className="px-4 py-3.5">
            <StatusBadge status={item.status || "N/A"} label={leadStatusLabel(item.status)} color={leadStatuses.find(s => s.key === item.status)?.color} />
          </td>
          <td className="px-4 py-3.5">
            <TagBadge tag={item.dataTag || "N/A"} />
          </td>
          <td className="px-4 py-3.5">
            <CreatedAt timestamp={item.createdAt} />
          </td>
          <td className="px-4 py-3.5">
            <span className="text-[13px] text-slate-500 dark:text-slate-400 capitalize">
              {item.createdBy?.firstName + " " + item.createdBy?.lastName}
            </span>
          </td>
          <td className="px-4 py-3.5">
            {item.campaign ? (
              <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-medium bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 capitalize max-w-[140px] truncate" title={item.campaign}>
                {item.campaign}
              </span>
            ) : (
              <span className="text-[12px] text-slate-400 dark:text-slate-500">N/A</span>
            )}
          </td>
          {hasPermission(PERMISSIONS.updateLead) ? (
            <td className="px-4 py-3.5">
              <StatusDropdown currentStatus={item.connectStatus as LeadEngagementStatus} Id={item.id} followUpAt={item.followUpAt} onStatusUpdate={updateLeadStatus} />
            </td>
          ) : (
            <td className="px-4 py-3.5">
              <StatusBadge status={item.connectStatus || "N/A"} />
            </td>
          )}
          <td className="px-4 py-3.5">
            {canAssignLeads && (hasPermission(PERMISSIONS.reassignLead) || hasPermission(PERMISSIONS.assignLead)) ? (
              <AssignedToDropdown
                leadId={item.id}
                assignedUser={assignedUser}
                assignedUserId={assignedUserId?.id}
                users={userData}
                isSaving={inlineAssigningLeadId === item.id}
                onChangeAssignee={handleInlineAssignChange}
              />
            ) : (
              <Link href={`/users/${assignedUserId?.id}`}>
                <AssignedToPill user={assignedUser} />
              </Link>
            )}
          </td>
          <td className="px-4 py-3.5">
            <div className="flex items-center gap-1">
              {hasPermission(PERMISSIONS.readLead) ? (
                <Link
                  href={`/leads/view/${item.id}`}
                  className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors"
                  title="View"
                >
                  <FaRegEye size={15} />
                </Link>
              ) : (
                <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
                  <FaRegEye size={15} />
                </span>
              )}
              {hasPermission(PERMISSIONS.updateLead) && item.status !== SALES_STATUS.DELETE ? (
                <Link
                  href={`/leads/update/${item.id}`}
                  className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  title="Edit"
                >
                  <MdOutlineEdit size={16} />
                </Link>
              ) : (
                <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
                  <MdOutlineEdit size={16} />
                </span>
              )}
              {!item.inDeal && hasPermission(PERMISSIONS.createDeal) ? (
                item.status !== SALES_STATUS.DELETE ? (
                  item.inDeal === false ? (
                    <Link
                      href={`/leads/make-deal/${item.id}`}
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors"
                      title="Create Deal"
                    >
                      <FaRegHandshake size={15} />
                    </Link>
                  ) : (
                    <span title={t("already_on_deal")} className="h-8 w-8 flex items-center justify-center rounded-lg text-cyan-400">
                      <FaHandshake size={15} />
                    </span>
                  )
                ) : (
                  <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
                    <FaHandshake size={15} />
                  </span>
                )
              ) : (
                <span className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-300 cursor-not-allowed">
                  <FaHandshake size={15} />
                </span>
              )}
              {isAdmin && item.status !== SALES_STATUS.DELETE && (
                <button
                  type="button"
                  onClick={() => handleDelete(item.id, item.fullName || item.lead_id || "Lead")}
                  className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors cursor-pointer"
                  title="Delete"
                >
                  <MdDeleteOutline size={17} />
                </button>
              )}
            </div>

          </td>
        </tr>
      );
    });
  };

  if ((configurationOpen || isConfigParam) && canConfigureLeads) {
    return <LeadStatusConfiguration onBack={closeConfiguration} />;
  }

  return (
    <>
      <div>
        <div className="bg-white mb-4 dark:bg-gray-700 dark:backdrop-blur-sm gap-5 p-6 rounded-xl border border-slate-900/10 w-full flex items-center justify-between">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-bold dark:text-white text-slate-900">{t("add_bulk_leads")}</h2>
            <p className="text-gray-500 dark:text-gray-400">{t("create_bulk_leads_via_csv_file")}</p>
          </div>
          <div className="flex items-center justify-end gap-3">
            {hasPermission(PERMISSIONS.createLead) ? (
              <PrimaryButton text="Create Bulk Leads" link="/leads/bulk" icon={<LiaMailBulkSolid />} />
            ) : (
              <span className="bg-cyan-400 cursor-not-allowed text-white px-5 py-2.5 rounded-md flex items-center gap-2">
                <LiaMailBulkSolid /> {t("create_bulk_leads")}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white mb-10 dark:bg-gray-700 dark:backdrop-blur-sm p-6 rounded-xl border border-slate-900/10 w-full flex flex-col gap-6">
          <div className="grid w-full grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="flex items-center gap-3 rounded-xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-sky-50 p-4 dark:border-cyan-800/40 dark:from-cyan-900/20 dark:to-sky-900/20">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-cyan-100 dark:bg-cyan-900/40"><TbChartBar className="text-cyan-600 dark:text-cyan-400" size={20} /></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">Filtered CRM Leads</p><p className="text-lg font-bold text-slate-800 dark:text-white">{totalLeads ?? "—"}</p><p className="text-xs text-slate-500">All matching pages</p></div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-green-50 p-4 dark:border-emerald-800/40 dark:from-emerald-900/20 dark:to-green-900/20">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/40"><TbTrendingUp className="text-emerald-600 dark:text-emerald-400" size={20} /></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Final Leads</p><p className="text-lg font-bold text-slate-800 dark:text-white">{leadCounts?.final ?? "—"}</p><p className="text-xs text-slate-500">All matching pages</p></div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-rose-100 bg-gradient-to-br from-rose-50 to-red-50 p-4 dark:border-rose-800/40 dark:from-rose-900/20 dark:to-red-900/20">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-100 dark:bg-rose-900/40"><HiOutlineLightBulb className="text-rose-600 dark:text-rose-400" size={20} /></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">Ongoing Leads</p><p className="text-lg font-bold text-slate-800 dark:text-white">{leadCounts?.ongoing ?? "—"}</p><p className="text-xs text-slate-500">All matching pages</p></div>
            </div>
            <FollowUpCountCard entity="lead" dateFilter={dateFilter} />
          </div>
          <div className="flex w-full items-center gap-12 justify-between">
            <div className="flex flex-col gap-1.5">
              <h2 className="text-xl font-bold dark:text-white text-slate-900">{t("all_sales_leads")}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t("create_edit_or_remove_leads")}</p>
            </div>
            <div className="flex items-center gap-4">
              {viewMode === "table" && (
                <PageLimit
                  setLimitOpen={setLimitOpen}
                  pageLimit={pageLimitMap[currentTab] ?? pageLimit}
                  limitOpen={limitOpen}
                  limits={limits}
                  handleLimit={handleLimit}
                />
              )}
              {/* <select
                value={pageLimitMap[currentTab] ?? pageLimit}
                className="bg-slate-50 outline-none text-slate-500 dark:bg-gray-600 dark:text-white/70 px-3 py-2.5 rounded-lg border border-slate-900/10 "
                onChange={(e) => handlePageLimit(Number(e.target.value))}
              >
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="30">30</option>
                <option value="50">50</option>
              </select> */}

              <div className="bg-slate-50 dark:bg-gray-600 px-3 py-2.5 rounded-lg outline-none border border-slate-900/10 flex items-center gap-2">
                <IoIosSearch className="text-xl text-slate-400" />
                <input
                  type="text"
                  id="searchbar"
                  className="outline-none bg-transparent text-sm w-36 dark:text-white/70"
                  placeholder={t("search_3")}
                  onChange={(e) => handleSearch(e.target.value)}
                  value={searchVal}
                />
              </div>

              {viewMode === "kanban" && (
                <select
                  aria-label="Leads to load on board"
                  value={String(kanbanLimit)}
                  onChange={(e) => handleKanbanLimitChange(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-medium text-slate-700 outline-none transition hover:border-cyan-200 focus:border-cyan-500 dark:border-slate-500 dark:bg-slate-700 dark:text-slate-200"
                >
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="300">300</option>
                  <option value="all">All</option>
                </select>
              )}

              {canConfigureLeads && <button onClick={openConfiguration} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-medium text-slate-600 transition hover:border-cyan-200 hover:bg-cyan-50/50 hover:text-cyan-700 dark:border-slate-500 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600"><Settings2 size={16} />Lead configuration</button>}
              {hasPermission(PERMISSIONS.createLead) ? (
                <Link
                  href="/leads/add"
                  className="bg-[#01728e] hover:bg-[#015d73] text-white px-5 py-2.5 rounded-lg flex items-center gap-2 text-sm font-medium transition-colors group"
                >
                  <FaPlus className="group-hover:rotate-90 transition-transform duration-300" /> {t("create_lead")}
                </Link>
              ) : (
                <span className="bg-[#01728e] text-white px-5 py-2.5 rounded-lg flex items-center gap-2 opacity-70 cursor-not-allowed text-sm">
                  <FaPlus /> {t("create_lead")}
                </span>
              )}
            </div>
          </div>

          <div className="flex justify-between items-center gap-2 border-b border-slate-100 dark:border-slate-600 pb-3">
            <div className="flex items-center gap-2 ">
              <TabsButton
                btnTxt={t("all_leads")}
                dataLen={totalLeads ?? leadData.length}
                no={TAB.ALL}
                currentVal={currentTab}
                onClickEvent={() => setCurrentTab(TAB.ALL)}
              />
              <TabsButton
                btnTxt="Final leads"
                dataLen={totalWonLeads}
                no={TAB.WON}
                currentVal={currentTab}
                onClickEvent={() => handleTabs(TAB.WON)}
              />

              {(canAssignLeads && hasPermission(PERMISSIONS.assignLead)) && (
                <button
                  onClick={() => handleTabs(TAB.ASSIGNED)}
                  className={`relative flex items-center gap-2 px-4 py-2.5 rounded-t-lg text-sm font-medium transition-all duration-150 border-b-2 -mb-px cursor-pointer
                  ${
                    currentTab === TAB.ASSIGNED
                      ? "border-[#01728e] text-[#01728e] dark:text-[#5aa8ba] bg-[#01728e]/5 dark:bg-[#01728e]/15"
                      : "border-transparent text-slate-500 dark:text-slate-400 hover:text-[#01728e] dark:hover:text-[#5aa8ba] hover:border-[#01728e]/40 "
                  }`}
                >
                  <TbArrowsExchange
                    className={`text-base transition-transform duration-300 ${currentTab === TAB.ASSIGNED ? "rotate-180" : ""}`}
                  />
                  {t("assigned_leads")}
                  {assignedLeadData.length > 0 && (
                    <span
                      className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold
                    ${
                      currentTab === TAB.ASSIGNED
                        ? "bg-[#01728e] text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                    >
                      {assignedLeadData.length}
                    </span>
                  )}
                </button>
              )}
            </div>

            {/* View Mode Toggle & Advanced Filters */}
            <div className="flex items-center gap-3">
              <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  onClick={() => setViewMode("table")}
                  className={`p-1.5 rounded-md transition-all flex items-center justify-center ${
                    viewMode === "table"
                      ? "bg-white dark:bg-slate-700 text-[#01728e] shadow-sm"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  }`}
                  title="Table View"
                >
                  <HiOutlineTable size={18} />
                </button>
                <button
                  onClick={() => setViewMode("kanban")}
                  className={`p-1.5 rounded-md transition-all flex items-center justify-center ${
                    viewMode === "kanban"
                      ? "bg-white dark:bg-slate-700 text-[#01728e] shadow-sm"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  }`}
                  title="Kanban Board View"
                >
                  <HiOutlineViewBoards size={18} />
                </button>
              </div>
            </div>
          </div>

          {/* ✅ Leads Premium Filter Bar */}
          <div className="w-full flex flex-wrap items-end gap-3 p-4 bg-white dark:bg-gray-700/50 rounded-xl border border-slate-200/80 dark:border-gray-600/50">

            {/* Project Type */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                <FiTag className="text-violet-500" /> {t("project_type")}
              </label>
              <select
                value={filters.type}
                onChange={(e) => handleProjectType(e.target.value)}
                className="bg-slate-50 dark:bg-gray-600 px-3 py-2 rounded-lg border border-slate-200 dark:border-gray-500 text-[13px] text-slate-600 dark:text-white/80 outline-none focus:ring-2 focus:ring-cyan-500/30 transition-all cursor-pointer min-w-[155px]"
              >
                <option value="">{t("all")}</option>
                {Object.values(PROJECT_TYPES).map((pt) => (
                  <option key={pt} value={pt}>
                    {pt.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                  </option>
                ))}
              </select>
            </div>

            {/* Status (All Leads tab only) */}
            {currentTab === TAB.ALL && (
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                  <FiActivity className="text-indigo-400" /> {t("status")}
                </label>
                <select
                  value={filters.status}
                  onChange={(e) => handleStatus(e.target.value)}
                  className="bg-slate-50 dark:bg-gray-600 px-3 py-2 rounded-lg border border-slate-200 dark:border-gray-500 text-[13px] text-slate-600 dark:text-white/80 outline-none focus:ring-2 focus:ring-cyan-500/30 transition-all cursor-pointer min-w-[155px]"
                >
                  <option value="">{t("all")}</option>
                  {leadStatusOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Engagement Status */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                <FiUser className="text-teal-500" /> {t("engagement_status")}
              </label>
              <select
                value={filters.engagementStatus}
                onChange={(e) => setFilters((prev) => ({ ...prev, engagementStatus: e.target.value }))}
                className="bg-slate-50 dark:bg-gray-600 px-3 py-2 rounded-lg border border-slate-200 dark:border-gray-500 text-[13px] text-slate-600 dark:text-white/80 outline-none focus:ring-2 focus:ring-cyan-500/30 transition-all cursor-pointer min-w-[170px]"
              >
                <option value="">{t("all")}</option>
                {Object.values(LeadEngagementStatus).map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, " ").charAt(0).toUpperCase() + s.replace(/_/g, " ").slice(1)}
                  </option>
                ))}
              </select>
            </div>

            {/* Assigned To (Assigned tab only) */}
            {currentTab === TAB.ASSIGNED && (
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                  <FiUserPlus className="text-slate-400" /> {t("assigned_to")}
                </label>
                <UserSelect mode="single" value={assignFilter} onChange={setAssignFilter} placeholder={t("search_select_user")} />
              </div>
            )}

            {/* Created By */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                <FiUser className="text-rose-400" /> Created By
              </label>
              <UserSelect
                mode="single"
                value={salesPersonFilter}
                onChange={handleSalesPersonFilter}
                placeholder="All users"
              />
            </div>

            {/* Data Tag */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                <FiTag className="text-amber-500" /> Data Tag
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={filters.tag}
                  onChange={(e) => {
                    setFilters((prev) => ({ ...prev, tag: e.target.value }));
                    setCurrentPage(1);
                    setAssignedCurrentPage(1);
                  }}
                  placeholder="Filter by tag..."
                  className="bg-slate-50 dark:bg-gray-600 px-3 py-2 pr-7 rounded-lg border border-slate-200 dark:border-gray-500 text-[13px] text-slate-600 dark:text-white/80 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-cyan-500/30 transition-all w-[160px]"
                />
                {filters.tag && (
                  <button
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, tag: "" }))}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <FiX size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Date Range */}
            <div className="flex flex-col gap-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
                <FiCalendar className="text-emerald-500" /> {t("date")}
              </label>
              <DateFilterButton dateFilter={dateFilter} onChange={setDateFilter} />
            </div>

            {/* Clear Filters */}
            {(filters.type || filters.status || filters.engagementStatus || filters.tag || assignFilter || salesPersonFilter || dateFilter.fromDate || dateFilter.toDate) && (
              <button
                onClick={() => {
                  setFilters((prev) => ({ ...prev, type: "", status: "", engagementStatus: "", tag: "" }));
                  setAssignFilter("");
                  handleSalesPersonFilter("");
                  setDateFilter({ fromDate: "", toDate: "" });
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-700 text-rose-500 dark:text-rose-400 text-[12px] font-medium hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors self-end"
              >
                <FiX size={13} /> Clear Filters
              </button>
            )}

            {/* ── Assign Toolbar (All Leads tab) ── */}
            {canAssignLeads && hasPermission(PERMISSIONS.assignLead) && selectedLeadIds.size > 0 && currentTab === TAB.ALL && (
              <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-cyan-50/50 dark:bg-cyan-900/20 rounded-xl border border-cyan-200 dark:border-cyan-800 self-end ml-auto">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-cyan-700 dark:text-cyan-300">
                  <span className="w-5 h-5 rounded-full bg-cyan-500 text-white text-[10px] flex items-center justify-center font-bold">
                    {selectedLeadIds.size}
                  </span>
                  selected
                </span>
                <div className="w-px h-5 bg-cyan-200 dark:bg-cyan-800" />
                <div className="relative" ref={assignDropdownRef}>
                  <button
                    onClick={() => setAssignDropdownOpen((v) => !v)}
                    disabled={isAssigning}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-[12px] font-semibold rounded-lg transition-colors disabled:opacity-60"
                  >
                    <FiUserCheck size={14} />
                    {isAssigning ? "Assigning..." : "Assign To"}
                    <svg className={`w-3.5 h-3.5 transition-transform ${assignDropdownOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
                  </button>
                  {assignDropdownOpen && (
                    <div className="absolute top-full mt-2 right-0 w-64 bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-600 rounded-xl shadow-xl overflow-hidden z-50">
                      <div className="p-2 border-b border-slate-100 dark:border-gray-700">
                        <div className="relative">
                          <IoIosSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                          <input
                            type="text"
                            placeholder="Search users..."
                            autoFocus
                            value={assignSearchVal}
                            onChange={(e) => setAssignSearchVal(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-600 rounded-lg text-[13px] text-slate-700 dark:text-slate-200 outline-none focus:border-cyan-500 transition-colors"
                          />
                        </div>
                      </div>
                      <ul className="max-h-52 overflow-y-auto">
                        {userData.filter(u => u.userRole?.length && assignmentRank(assignmentRoles) > assignmentRank(u.userRole)).filter(u => `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase().includes(assignSearchVal.toLowerCase())).length === 0 ? (
                          <li className="px-4 py-3 text-[13px] text-slate-400 text-center">No users found</li>
                        ) : (
                          userData.filter(u => u.userRole?.length && assignmentRank(assignmentRoles) > assignmentRank(u.userRole)).filter(u => `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase().includes(assignSearchVal.toLowerCase())).map((u: any) => (
                            <li key={u.id || u._id}>
                              <button
                                onClick={() => {
                                  setSelectedUserId(u.id || u._id);
                                  setAssignDropdownOpen(false);
                                }}
                                className="w-full text-left px-4 py-2.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 hover:text-cyan-700 transition-colors flex items-center gap-2"
                              >
                                <span className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center text-white text-[11px] font-bold shrink-0">
                                  {(u.firstName?.[0] || "").toUpperCase()}{(u.lastName?.[0] || "").toUpperCase()}
                                </span>
                                <span className="capitalize truncate">{u.firstName} {u.lastName}</span>
                              </button>
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  )}
                </div>
                {selectedUserId && <>
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {selectedAssignee?.firstName}
                    {" "}
                    {selectedAssignee?.lastName}
                  </span>
                  <button type="button" onClick={handleAssignLeads} disabled={isAssigning}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
                    Assign Lead
                  </button>
                  {salesTasksEnabled && <button type="button" onClick={() => startSalesTask("assign")}
                    disabled={isAssigning || selectedLeadIds.size > SALES_TASK_BATCH_LIMIT}
                    title={selectedLeadIds.size > SALES_TASK_BATCH_LIMIT ? `Select up to ${SALES_TASK_BATCH_LIMIT} leads to create tasks` : undefined}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                    Create Task
                  </button>}
                </>}
                <button
                  onClick={clearAssignSelection}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[12px] font-medium text-cyan-700 dark:text-cyan-400 hover:bg-cyan-100 dark:hover:bg-cyan-900/40 transition-colors"
                  title="Clear selection"
                >
                  <FiX size={14} />
                </button>
              </div>
            )}

            {/* ── Reassign Toolbar (Assigned Leads tab) ── */}
            {canAssignLeads && hasPermission(PERMISSIONS.reassignLead) && selectedReassignIds.size > 0 && currentTab === TAB.ASSIGNED && (
              <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-amber-50/60 dark:bg-amber-900/20 rounded-xl border border-amber-200 dark:border-amber-800 self-end ml-auto">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-700 dark:text-amber-300">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] flex items-center justify-center font-bold">
                    {selectedReassignIds.size}
                  </span>
                  selected
                </span>
                <div className="w-px h-5 bg-amber-200 dark:bg-amber-800" />
                <div className="relative" ref={reassignDropdownRef}>
                  <button
                    onClick={() => setReassignDropdownOpen((v) => !v)}
                    disabled={isReassigning}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-[12px] font-semibold rounded-lg transition-colors disabled:opacity-60"
                  >
                    <FiUserCheck size={14} />
                    {isReassigning ? "Reassigning..." : "Reassign To"}
                    <svg className={`w-3.5 h-3.5 transition-transform ${reassignDropdownOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
                  </button>
                  {reassignDropdownOpen && (
                    <div className="absolute top-full mt-2 right-0 w-64 bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-600 rounded-xl shadow-xl overflow-hidden z-50">
                      <div className="p-2 border-b border-slate-100 dark:border-gray-700">
                        <div className="relative">
                          <IoIosSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                          <input
                            type="text"
                            placeholder="Search users..."
                            autoFocus
                            value={reassignSearchVal}
                            onChange={(e) => setReassignSearchVal(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-gray-700/50 border border-slate-200 dark:border-gray-600 rounded-lg text-[13px] text-slate-700 dark:text-slate-200 outline-none focus:border-amber-500 transition-colors"
                          />
                        </div>
                      </div>
                      <ul className="max-h-52 overflow-y-auto">
                        {userData.filter(u => u.userRole?.length && assignmentRank(assignmentRoles) > assignmentRank(u.userRole)).filter(u => `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase().includes(reassignSearchVal.toLowerCase())).length === 0 ? (
                          <li className="px-4 py-3 text-[13px] text-slate-400 text-center">No users found</li>
                        ) : (
                          userData.filter(u => u.userRole?.length && assignmentRank(assignmentRoles) > assignmentRank(u.userRole)).filter(u => `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase().includes(reassignSearchVal.toLowerCase())).map((u: any) => (
                            <li key={u.id || u._id}>
                              <button
                                onClick={() => {
                                  setSelectedReassignUserId(u.id || u._id);
                                  setReassignDropdownOpen(false);
                                }}
                                className="w-full text-left px-4 py-2.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-700 transition-colors flex items-center gap-2"
                              >
                                <span className="w-7 h-7 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white text-[11px] font-bold shrink-0">
                                  {(u.firstName?.[0] || "").toUpperCase()}{(u.lastName?.[0] || "").toUpperCase()}
                                </span>
                                <span className="capitalize truncate">{u.firstName} {u.lastName}</span>
                              </button>
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  )}
                </div>
                {selectedReassignUserId && <>
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {selectedReassignee?.firstName}
                    {" "}
                    {selectedReassignee?.lastName}
                  </span>
                  <button type="button" onClick={handleReassignLeads} disabled={isReassigning}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
                    Reassign Lead
                  </button>
                  {salesTasksEnabled && <button type="button" onClick={() => startSalesTask("reassign")}
                    disabled={isReassigning || selectedReassignIds.size > SALES_TASK_BATCH_LIMIT}
                    title={selectedReassignIds.size > SALES_TASK_BATCH_LIMIT ? `Select up to ${SALES_TASK_BATCH_LIMIT} leads to create tasks` : undefined}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                    Create Task
                  </button>}
                </>}
                {hasPermission(PERMISSIONS.assignLead) && <button
                  onClick={handleRevokeLeads}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-500 dark:text-red-400 text-[12px] font-semibold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  title="Revoke leads"
                >
                  {t("revoke")}
                </button>}
                <button
                  onClick={clearReassignSelection}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[12px] font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                  title="Clear selection"
                >
                  <FiX size={14} />
                </button>
              </div>
            )}
          </div>



          {viewMode === "kanban" ? (
            <div className="mt-4 w-full min-w-0 overflow-x-hidden">
              {isLoading ? (
                <LeadKanbanSkeleton />
              ) : (
                <LeadKanbanBoard
                  stageState={stageState}
                  leads={currentLeadData}
                  onStatusChange={handleStatusChange}
                  onDelete={isAdmin ? handleDelete : undefined}
                  hasMore={kanbanLimit !== "all" && currentLeadData.length < kanbanTotal}
                  totalCount={kanbanTotal}
                  loadingMore={isLoadingMoreKanban}
                  onLoadMore={handleKanbanLoadMore}
                />
              )}
            </div>
          ) : currentTab !== TAB.ASSIGNED ? (
            <div className="overflow-x-scroll custom-scrollbar">
              <table className="w-full rounded-xl overflow-hidden">
                <thead>
                <tr className="w-full border-b border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-800">
                   {(canAssignLeads && hasPermission(PERMISSIONS.assignLead)) &&
                    currentTab === TAB.ALL && (
                      <th className="px-4 py-3 w-12">
                        {assignableLeads.length > 0 && (
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input ref={selectAllRef} type="checkbox" className="sr-only"
                            checked={isAllSelected} onChange={handleSelectAll} />
                            <div
                              className={`w-4.5 h-4.5 rounded-sm border-2 flex items-center justify-center transition-all duration-150
                            ${
                              isAllSelected || isIndeterminate
                                ? "bg-cyan-600 border-cyan-600"
                                : "bg-white dark:bg-gray-700 border-slate-300 hover:border-cyan-400"
                            }`}
                            >
                              {
                              isIndeterminate && <FaCheck className="text-white text-[9px]" />}
                              {isAllSelected && <span className="block w-2.5 h-0.5 bg-white rounded-full" />}
                            </div>
                          </label>
                        )}
                      </th>
                     )}
                     {[
                      { key: "client_info", icon: <FiUser className="text-[13px] text-sky-500" />, label: t("client_info") },
                      { key: "phone", icon: <FiPhone className="text-[13px] text-emerald-500" />, label: t("phone") },
                      { key: "project_type", icon: <FiTag className="text-[13px] text-violet-500" />, label: t("project_type") },
                      { key: "source", icon: <FiTarget className="text-[13px] text-rose-400" />, label: t("source") },
                      { key: "status", icon: <FiActivity className="text-[13px] text-indigo-400" />, label: t("status") },
                      { key: "data_tag", icon: <FiHash className="text-[13px] text-amber-500" />, label: t("data_tag") },
                      { key: "created_date", icon: <FiCalendar className="text-[13px] text-teal-500" />, label: t("created_date") },
                      { key: "created_by", icon: <FiUserPlus className="text-[13px] text-slate-400" />, label: t("created_by") },
                      { key: "campaign", icon: <FiTarget className="text-[13px] text-purple-500" />, label: "Campaign" },
                      { key: "engagement_status", icon: <FiMessageCircle className="text-[13px] text-blue-400" />, label: t("engagement_status") },
                                            { key: "actions", icon: <FiSettings className="text-[13px] text-slate-400" />, label: t("actions") },
                    ].map((col) => (
                      <th
                        key={col.key}
                        className="px-4 py-3 uppercase text-[11px] text-start text-slate-400 dark:text-slate-500 font-semibold text-nowrap tracking-wider"
                      >
                        <div className="flex items-center gap-1.5">{col.icon} {col.label}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>{renderLeadRows(currentLeadData)}</tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-scroll custom-scrollbar">
              <table className="w-full rounded-xl ">
                <thead>
                  <tr className="w-full border-b border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-800">
                    {(canAssignLeads && hasPermission(PERMISSIONS.reassignLead)) && (
                      <th className="px-4 py-3 w-12 rounded-tl-xl">
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            ref={reassignSelectAllRef}
                            type="checkbox"
                            className="sr-only"
                            checked={allAssignedSelected}
                            onChange={handleReassignSelectAll}
                          />
                          <div
                            className={`w-4.5 h-4.5 rounded-sm border-2 flex items-center justify-center transition-all duration-150
                          ${
                            allAssignedSelected || isReassignIndeterminate
                              ? "bg-amber-500 border-amber-500"
                              : "bg-white dark:bg-gray-700 border-slate-300 hover:border-amber-400"
                          }`}
                          >
                            {allAssignedSelected && <FaCheck className="text-white text-[9px]" />}
                            {isReassignIndeterminate && <span className="block w-2.5 h-0.5 bg-white rounded-full" />}
                          </div>
                        </label>
                      </th>
                    )}
                    {[
                      { key: "Client Info", icon: <FiUser className="text-[13px] text-sky-500" />, label: "Client Info" },
                      { key: "Phone", icon: <FiPhone className="text-[13px] text-emerald-500" />, label: "Phone" },
                      { key: "Project Type", icon: <FiTag className="text-[13px] text-violet-500" />, label: "Project Type" },
                      { key: "Source", icon: <FiTarget className="text-[13px] text-rose-400" />, label: "Source" },
                      { key: "Status", icon: <FiActivity className="text-[13px] text-indigo-400" />, label: "Status" },
                      { key: "Data Tag", icon: <FiHash className="text-[13px] text-amber-500" />, label: "Data Tag" },
                      { key: "Created Date", icon: <FiCalendar className="text-[13px] text-teal-500" />, label: "Created Date" },
                      { key: "Created By", icon: <FiUserPlus className="text-[13px] text-slate-400" />, label: "Created By" },
                      { key: "Campaign", icon: <FiTarget className="text-[13px] text-purple-500" />, label: "Campaign" },
                      { key: "Engagement Status", icon: <FiMessageCircle className="text-[13px] text-blue-400" />, label: "Engagement Status" },
                    ].map((col) => (
                      <th
                        key={col.key}
                        className="px-4 py-3 uppercase text-[11px] text-start text-nowrap text-slate-400 dark:text-slate-500 font-semibold tracking-wider"
                      >
                        <div className="flex items-center gap-1.5">{col.icon} {col.label}</div>
                      </th>
                    ))}
                    <th className="px-4 py-3 uppercase text-[11px] text-start text-amber-500 dark:text-amber-400 font-semibold tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <RiUserSharedLine /> <div className="flex items-center gap-1.5"><FiUserPlus className="text-[13px] text-slate-400"/> {t("assigned_to")}</div>
                      </span>
                    </th>
                    <th className="px-4 py-3 rounded-tr-xl uppercase text-[11px] text-start text-slate-400 dark:text-slate-500 font-semibold tracking-wider">
                      <div className="flex items-center gap-1.5"><FiSettings className="text-[13px] text-slate-400"/> {t("actions")}</div>
                    </th>
                  </tr>
                </thead>
                <tbody>{renderAssignedRows()}</tbody>
              </table>
            </div>
          )}

          {viewMode === "table" && currentTab === TAB.ALL && <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={(p) => setCurrentPage(p)} className="w-full" />}
          {viewMode === "table" && currentTab === TAB.WON && <Pagination currentPage={currentWonPage} totalPages={wonTotalPages} onPageChange={(p) => setWonCurrentPage(p)} className="w-full" />}
          {viewMode === "table" && currentTab === TAB.LOST && <Pagination currentPage={currentLostPage} totalPages={lostTotalPages} onPageChange={(p) => setLostCurrentPage(p)} className="w-full" />}
          {viewMode === "table" && currentTab === TAB.ASSIGNED && <Pagination currentPage={currentAssignedPage} totalPages={assignedTotalPages} onPageChange={(p) => setAssignedCurrentPage(p)} className="w-full" />}
        </div>
      </div>
    </>
  );
};

export default LeadContent;
