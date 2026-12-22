"use client";
import { useLeadStatuses } from "@/src/hooks/useLeadStatuses";

import { handleCopy } from "@/src/app/utils/clipboard.utils";
import extractErrorMessages from "@/src/app/utils/error.utils";
import { formatDate } from "@/src/app/utils/date.utils";
import {
  Badge,
  Field,
  InfoCard,
  LeadSkeleton,
  MaskEmailField,
  MaskPhoneField,
} from "@/src/components/ui/LeadComponent";
import PrimaryButton from "@/src/components/ui/PrimeryButton";
import { SIDEBAR_WIDTH } from "@/src/constants/constants";
import { COUNTRY_CODE, PERMISSIONS, SALES_STATUS } from "@/src/constants/enum";
import LeadService from "@/src/services/lead.service";
import CallService from "@/src/services/call.service";
import { Lead } from "@/src/types/leads/leads.types";
import axios from "axios";
import { useParams, useRouter } from "next/navigation";
import React, { JSX, useEffect, useState,useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { toast } from "react-toastify";
import {
  MdOutlineEdit,
  MdDeleteOutline,
  MdTimeline,
  MdCategory,
} from "react-icons/md";
import {
  IoArrowBack,
  IoPersonOutline,
  IoMailOutline,
  IoCallOutline,
  IoBusinessOutline,
  IoLocationOutline,
  IoGlobeOutline,
  IoBriefcaseOutline,
  IoDocumentText,
  IoEllipsisVertical,
  IoDuplicateOutline,
  IoDownloadOutline,
  IoPrintOutline,
  IoCheckmarkCircle,
  IoCalendarOutline,
  IoInformationCircleOutline,
  IoFlagOutline,
  IoStatsChartOutline,
  IoLanguageOutline,
  IoCodeOutline,
  IoChatbubbleOutline,
  IoCreateOutline,
  IoTimeOutline,
} from "react-icons/io5";
import { MdOutlineLeaderboard } from "react-icons/md";
import { FaRegUser, FaIndustry, FaWhatsapp } from "react-icons/fa";
import { usePermissions } from "@/src/hooks/usePermissions";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import Skeleton from "react-loading-skeleton";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import NextActions from "@/src/components/common/NextActions";
import CommercialTimeline from "@/src/components/common/CommercialTimeline";
import CompanyContactCard from "@/src/components/common/CompanyContactCard";
import LeadInteractionLog from "@/src/components/pages/lead/LeadInteractionLog";
import { CallSummaryStrip } from "@/src/components/common/CallSummaryBadge";

interface CallTimelineItem {
  id: string;
  status: "pending" | "delivered" | "dialing" | "ended" | "failed" | "cancelled" | "expired";
  disposition?: "connected" | "not_connected" | null;
  failureReason?: string | null;
  requestedAt?: string | null;
  dialedAt?: string | null;
  endedAt?: string | null;
  durationSec?: number | null;
  agentName?: string;
  connectStatus?: string | null;
  feedback?: string | null;
  followUpAt?: string | null;
}

const formatCallDuration = (seconds?: number | null) => {
  if (seconds == null) return null;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds.toString().padStart(2, "0")}s`;
};

const formatTimelineDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—";

const formatTimelineTime = (value?: string | null) =>
  value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "—";

const LeadViewPage = (): JSX.Element => {
  const { t } = useTranslation();
  const { label: leadStatusLabel, statuses: leadStatuses } = useLeadStatuses();
  const [err, setErr] = useState<string | string[]>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [leadData, setLeadData] = useState<Lead | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "overview" | "contact" | "activity"
  >("overview");
  const [callHistory, setCallHistory] = useState<CallTimelineItem[]>([]);
  const [isCallHistoryLoading, setIsCallHistoryLoading] = useState(false);
  const [disqualifyOpen, setDisqualifyOpen] = useState(false);
  const [disqualifyReason, setDisqualifyReason] = useState("");
  const [isDisqualifying, setIsDisqualifying] = useState(false);
  const [isChangingStage, setIsChangingStage] = useState(false);
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [promptNextAction, setPromptNextAction] = useState(false);

  const { id } = useParams();
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const componentRef = useRef<HTMLDivElement>(null);

  const getLeadData = async () => {
    setIsLoading(true);
    try {
      const result = await LeadService.getById(id);
      if (result.status === 200) {
        setLeadData(result.data.data);
      }
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        setErr(messages);
        toast.error(`${messages}`);
      } else {
        setErr(["Something went wrong"]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const loadLead = async () => {
      try {
        const result = await LeadService.getById(id);
        if (!cancelled && result.status === 200) setLeadData(result.data.data);
      } catch (error) {
        if (cancelled) return;
        if (axios.isAxiosError(error)) {
          const messages = extractErrorMessages(error);
          setErr(messages);
          toast.error(`${messages}`);
        } else {
          setErr(["Something went wrong"]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void loadLead();
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (activeTab !== "activity" || !id) return;

    const loadCallHistory = async () => {
      setIsCallHistoryLoading(true);
      try {
        const leadId = Array.isArray(id) ? id[0] : id;
        const result = await CallService.getLeadHistory(leadId);
        setCallHistory(result.data?.data ?? []);
      } catch (error) {
        setCallHistory([]);
        if (axios.isAxiosError(error)) {
          toast.error(extractErrorMessages(error).toString());
        }
      } finally {
        setIsCallHistoryLoading(false);
      }
    };

    void loadCallHistory();
  }, [activeTab, id]);

  const handleDelete = async (id: string) => {
    if (!leadData) return;

    try {
      const confirm = await ConfirmPopup({
        title: "Are you sure?",
        text: `Do you want to delete lead "${leadData.fullName}"?`,
        btnTxt: "Yes, delete",
      });

      if (confirm) {
        const result = await LeadService.delete(id);

        if (result.status === 200) {
          toast.success("Lead deleted successfully");
          router.push("/leads");
        }
      }
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        toast.error(`${messages}`);
      } else {
        toast.error("Something went wrong");
      }
    }
  };

  const handleDuplicate = async () => {
    toast.info("Duplicate functionality coming soon");
  };

  const handleDisqualify = async () => {
    if (!leadData || disqualifyReason.trim().length < 2) {
      toast.error("Please enter a disqualification reason");
      return;
    }
    setIsDisqualifying(true);
    try {
      const result = await LeadService.disqualify(leadData.id, { reason: disqualifyReason.trim() });
      setLeadData(result.data.data);
      setDisqualifyOpen(false);
      setDisqualifyReason("");
      toast.success(result.data.message || "Lead disqualified");
    } catch (error) {
      toast.error(axios.isAxiosError(error) ? extractErrorMessages(error).toString() : "Could not disqualify lead");
    } finally { setIsDisqualifying(false); }
  };

  const handleStageChange = async (stage: string) => {
    if (!leadData || stage === leadData.status) return;
    setIsChangingStage(true);
    try {
      await LeadService.updateStatus(leadData.id, { status: stage });
      setLeadData((current) => current ? { ...current, status: stage } : current);
      toast.success("Lead stage updated");
    } catch (error) {
      toast.error(axios.isAxiosError(error) ? extractErrorMessages(error).toString() : "Could not update lead stage");
    } finally { setIsChangingStage(false); }
  };

  const handleDownload = async () => {
    toast.info("Download functionality coming soon");
  };

 const handlePrint = useReactToPrint({
  contentRef: componentRef,
  documentTitle: `Lead-${leadData?.lead_id}`,
  onBeforePrint: () => {
    return new Promise<void>((resolve) => {
      setIsPrinting(true);
      resolve();
    });
  },
  onAfterPrint: () => setIsPrinting(false),
});

  const getPriorityColor = (priority: string) => {
    const colors: Record<string, string> = {
      high: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
      medium:
        "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
      low: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
    };
    return (
      colors[priority] ||
      "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300"
    );
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      new: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-400",
      contacted:
        "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400",
      qualified:
        "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400",
      won: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
      lost: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
      disqualified: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400",
      delete: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
    };
    return (
      colors[status] ||
      "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300"
    );
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 animate-pulse">
        <Skeleton height={120} borderRadius={12} className="dark:bg-gray-700 w-full" />
        <Skeleton height={60} borderRadius={12} className="dark:bg-gray-700 w-full" />
        <div className="flex items-start gap-6">
          <div className="w-2/3 flex flex-col gap-6">
            <Skeleton height={300} borderRadius={12} className="dark:bg-gray-700 w-full" />
            <Skeleton height={200} borderRadius={12} className="dark:bg-gray-700 w-full" />
          </div>
          <div className="w-1/3">
            <Skeleton height={400} borderRadius={12} className="dark:bg-gray-700 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!leadData) {
    return (
      <div>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center">
            <IoPersonOutline className="w-20 h-20 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              {t("lead_not_found")}
            </h2>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              {t("the_lead_you're_looking_for_doesn't")}
            </p>
            <button
              onClick={() => router.back()}
              className="inline-flex items-center gap-2 px-6 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors"
            >
              <IoArrowBack className="w-5 h-5" />
              {t("go_back")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
  <div className="min-h-screen">
    {/* Global print styles: fixes gap-based whitespace at page breaks */}
    <style>{`
      @media print {
        /* Convert flex+gap layout to block so gaps don't create dead space at page breaks */
        .print-col-stack { display: block !important; }
        .print-col-stack > * { margin-bottom: 1.5rem; width: 100% !important; }

        /* Prevent section headings from being orphaned at bottom of page */
        h3 { break-after: avoid; }

        /* Metric grid: force 4 columns */
        .metric-grid { grid-template-columns: repeat(4, 1fr) !important; }
      }
    `}</style>
    <div ref={componentRef} className="print:p-6">
      {/* Header Section */}
      <div className="mb-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-gray-800">
          <div className="p-5 sm:p-6 lg:p-7">
            <div className="flex flex-col gap-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-3xl capitalize">
                  {leadData?.fullName || leadData?.lead_id}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${getPriorityColor(
                    leadData?.priority,
                  )}`}
                >
                  <IoFlagOutline className="w-4 h-4" />
                  {leadData?.priority}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${getStatusColor(
                    leadData?.status,
                  )}`}
                >
                  <IoStatsChartOutline className="w-4 h-4" />
                  {leadStatusLabel(leadData?.status || "")}
                </span>
              </div>
              <p
                className="mt-2 inline-flex max-w-full cursor-pointer items-center gap-2 text-sm text-slate-500 transition-colors hover:text-cyan-600 dark:text-slate-400 dark:hover:text-cyan-400"
                onClick={() =>
                  handleCopy(leadData ? leadData.lead_id : "text not found")
                }
              >
                <IoDocumentText className="w-4 h-4" />
                {t("lead_id_3")} <span className="truncate font-mono text-xs sm:text-sm">{leadData?.lead_id}</span>
              </p>
            </div>

            {/* Hide action buttons when printing */}
            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 print:hidden dark:border-slate-700 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-wrap items-center gap-2">
              {hasPermission(PERMISSIONS.updateLead) && !leadData.inDeal && leadData.status !== SALES_STATUS.DELETE && leadData.status !== "disqualified" && <label className="text-xs font-medium text-slate-500">Stage
                <select aria-label="Lead stage" value={leadData.status} disabled={isChangingStage} onChange={(event) => void handleStageChange(event.target.value)} className="ml-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
                  {leadStatuses.map((stage) => <option key={stage.key} value={stage.key}>{stage.name}</option>)}
                  {!leadStatuses.some((stage) => stage.key === leadData.status) && <option value={leadData.status}>{leadStatusLabel(leadData.status)}</option>}
                </select>
              </label>}
              <button type="button" onClick={() => setActiveTab("activity")} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700">Log interaction</button>
              {hasPermission(PERMISSIONS.emailProspects) && (leadData.email ? (
                <Link href={`/emailManagement/mail?to=${encodeURIComponent(leadData.email)}&leadId=${encodeURIComponent(leadData.id)}`} aria-label={`Email ${leadData.fullName || "lead"}`} title="Email this lead" className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-200 bg-cyan-50 text-cyan-700 transition hover:border-cyan-300 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-300 dark:hover:bg-cyan-950/50">
                  <IoMailOutline className="h-5 w-5" />
                </Link>
              ) : (
                <button type="button" disabled aria-label="Email unavailable: this lead has no email address" title="No email address is available for this lead" className="inline-flex h-10 w-10 cursor-not-allowed items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500">
                  <IoMailOutline className="h-5 w-5" />
                </button>
              ))}
              {leadData?.phone && leadData.phone.replace(/\D/g, "").length >= 7 ? (
                <Link href={`/whatsapp?phone=${encodeURIComponent(leadData.phone.replace(/\D/g, ""))}&name=${encodeURIComponent(leadData.fullName || "Lead")}`} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2 text-sm font-medium text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300 dark:hover:bg-emerald-950/40">
                  <FaWhatsapp className="h-4 w-4" /> WhatsApp
                </Link>
              ) : (
                <button type="button" disabled title="No phone number is available for this lead" className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500">
                  <FaWhatsapp className="h-4 w-4" /> WhatsApp
                </button>
              )}
              {hasPermission(PERMISSIONS.createDeal) && !leadData.inDeal && leadData.status !== SALES_STATUS.DELETE && leadData.status !== "disqualified" && <Link href={`/leads/make-deal/${leadData.id}`} className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300">Convert to Deal</Link>}
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {hasPermission(PERMISSIONS.updateLead) &&
              leadData.status !== SALES_STATUS.DELETE ? (
                <Link
                  href={`/leads/update/${leadData.id}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-cyan-700"
                >
                  <MdOutlineEdit className="w-4 h-4" />
                  {t("update_lead")}
                </Link>
              ) : (
                <span className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white opacity-60">
                  <MdOutlineEdit className="w-4 h-4" />
                  {t("update_lead")}
                </span>
              )}
              {hasPermission(PERMISSIONS.updateLead) && !leadData.inDeal && leadData.status !== SALES_STATUS.DELETE && leadData.status !== "disqualified" && (
                <button type="button" onClick={() => setDisqualifyOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-800 dark:text-rose-300 dark:hover:bg-rose-950/30">
                  <IoCheckmarkCircle className="h-4 w-4" /> Disqualify
                </button>
              )}
{/* 
              <button
                onClick={handlePrint}
                className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-600 hover:bg-gray-200 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded-lg transition-colors cursor-pointer"
              >
                <IoPrintOutline className="w-4 h-4" />
              </button> */}

              {/* More Actions Dropdown */}
              {/* <div className="relative group">
                <button className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-600 cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded-lg transition-colors">
                  <IoEllipsisVertical className="w-4 h-4" />
                </button>
                <div className="absolute border border-slate-200 py-2 hover:border-red-400  text-red-600 dark:text-red-400 hover:bg-red-50  rounded-xl mt-3 bg-white/60 right-0 top-full pt-2 w-30 opacity-0 invisible translate-y-2 group-hover:opacity-100  group-hover:visible group-hover:translate-y-0 transition-all  duration-300">
                  {hasPermission(PERMISSIONS.deleteLead) && (
                    <button
                      onClick={() => handleDelete(leadData.id)}
                      className="w-full flex items-center gap-2 px-4  dark:hover:bg-red-900/20 transition-colors cursor-pointer"
                    >
                      <MdDeleteOutline className="w-4 h-4" />
                      Delete
                    </button>
                  )}
                </div>
              </div> */}
              
                {hasPermission(PERMISSIONS.deleteLead) && (
                <div className="rounded-lg border border-slate-200 bg-white text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 dark:border-slate-600 dark:bg-slate-800 dark:text-rose-300 dark:hover:bg-rose-950/30">
                    <button
                      onClick={() => handleDelete(leadData.id)}
                      className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-sm font-medium transition-colors"
                    >
                      <MdDeleteOutline className="w-4 h-4" />
                      {t("delete")}
                    </button>
                </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      <div className="metric-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard
          icon={<IoBusinessOutline className="w-6 h-6" />}
          label={t("company")}
          value={leadData?.organization?.name || leadData?.companyName || "—"}
          color="bg-cyan-500"
        />
        <MetricCard
          icon={<IoCodeOutline className="w-5 h-5" />}
          label={t("project_type")}
          value={leadData?.projectType?.replace("_", " ") || "—"}
          color="bg-purple-500"
        />
        <MetricCard
          icon={<IoLocationOutline className="w-5 h-5" />}
          label={t("location")}
          value={leadData?.city || "—"}
          color="bg-green-500"
        />
        <MetricCard
          icon={<IoCheckmarkCircle className="w-5 h-5" />}
          label={t("in_deal")}
          value={leadData?.inDeal ? "Yes" : "No"}
          color={leadData?.inDeal ? "bg-emerald-500" : "bg-gray-500"}
        />
      </div>

      <CompanyContactCard
        organization={leadData?.organization}
        person={leadData?.person}
        onUpdated={() => { void getLeadData(); }}
      />

      {/* Hide tab nav when printing */}
      {!isPrinting && (
        <div className="bg-white dark:bg-gray-700 mb-6 rounded-xl border border-gray-200 dark:border-gray-700">
          <div className="flex gap-8 overflow-x-auto px-6 py-3.5">
            {(["overview", "contact", "activity"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`pb-1.5 px-1 font-medium transition-colors cursor-pointer relative whitespace-nowrap ${
                  activeTab === tab
                    ? "text-cyan-600 dark:text-cyan-400"
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                {activeTab === tab && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-cyan-600 dark:bg-cyan-400"></div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      
      <div className="flex gap-6 print-col-stack">
        <div className="w-2/3 print:w-full flex flex-col gap-6">
          {(activeTab === "overview" || isPrinting) && (
            <>
             
              <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                <div className="flex items-center gap-2 mb-6">
                  <IoInformationCircleOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t("lead_information")}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 print:grid-cols-2 gap-6">
                  <InfoItem
                    icon={<IoInformationCircleOutline className="w-4 h-4" />}
                    label={t("source")}
                    value={leadData?.source}
                  />
                  <InfoItem
                    icon={<IoCodeOutline className="w-4 h-4" />}
                    label={t("project_type")}
                    value={leadData?.projectType?.replace("_", " ")}
                  />
                  <InfoItem
                    icon={<FaIndustry className="w-4 h-4" />}
                    label={t("industry_2")}
                    value={leadData?.industry || "—"}
                  />
                  <InfoItem
                    icon={<IoLanguageOutline className="w-4 h-4" />}
                    label={t("language")}
                    value={leadData?.language || "—"}
                  />
                  <InfoItem
                    icon={<IoFlagOutline className="w-4 h-4" />}
                    label={t("priority")}
                    value={leadData?.priority}
                  />
                  <InfoItem
                    icon={<IoStatsChartOutline className="w-4 h-4" />}
                    label={t("status")}
                    value={leadStatusLabel(leadData?.status || "")}
                  />
                  {leadData?.status === "disqualified" && <>
                    <InfoItem icon={<IoInformationCircleOutline className="w-4 h-4" />} label="Disqualification reason" value={leadData.disqualifiedReason || "—"} />
                    <InfoItem icon={<IoTimeOutline className="w-4 h-4" />} label="Disqualified on" value={formatTimelineDate(leadData.disqualifiedAt)} />
                  </>}
                  {leadData?.extraFields &&
                    Object.entries(leadData.extraFields).map(([key, value]) => (
                      <InfoItem
                        key={key}
                        icon={<IoInformationCircleOutline className="w-4 h-4" />}
                        label={key
                          .replace(/([A-Z])/g, " $1")
                          .replace(/^./, (c) => c.toUpperCase())
                          .trim()}
                        value={String(value) || "—"}
                      />
                    ))}
                </div>
              </div>

              {/* Employee Details */}
              <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                <div className="flex items-center gap-2 mb-6">
                  <IoBriefcaseOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t("employee_details")}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6">
                  <InfoItem
                    icon={<IoBriefcaseOutline className="w-4 h-4" />}
                    label={t("role")}
                    value={leadData?.employeeRole || "—"}
                  />
                  <InfoItem
                    icon={<IoStatsChartOutline className="w-4 h-4" />}
                    label={t("seniority")}
                    value={leadData?.employeeSeniority || "—"}
                  />
                </div>
              </div>

              {hasPermission(PERMISSIONS.viewAssignLeadInformation) && (
                <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                  <div className="flex items-center gap-2 mb-6">
                    <MdOutlineLeaderboard className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                      {t("lead_assign_information")}
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6">
                    {leadData?.assignedTo?.map((item, i) => {
                      const isAssigned = leadData.assignedAt
                        ? formatDate(leadData.assignedAt)
                        : "-";
                      return (
                        <React.Fragment key={i}>
                          <InfoItem
                            icon={<IoBriefcaseOutline className="w-4 h-4" />}
                            label={t("assign_to")}
                            value={`${item.firstName} ${item.lastName}` || "—"}
                          />
                          <InfoItem
                            icon={<IoStatsChartOutline className="w-4 h-4" />}
                            label={t("assign_at")}
                            value={isAssigned || "—"}
                          />
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              )}

              {(leadData?.message || leadData?.membershipNotes) && (
                <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                  <div className="flex items-center gap-2 mb-6">
                    <IoChatbubbleOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                      {t("notes_messages")}
                    </h3>
                  </div>

                  <div className="space-y-4">
                    {leadData?.message && (
                      <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg break-inside-avoid">
                        <div className="flex items-center gap-2 mb-2">
                          <IoChatbubbleOutline className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                          <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                            {t("message")}
                          </p>
                        </div>
                        <p className="text-gray-900 dark:text-white">
                          {leadData.message}
                        </p>
                      </div>
                    )}
                    {leadData?.membershipNotes && (
                      <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg break-inside-avoid">
                        <div className="flex items-center gap-2 mb-2">
                          <IoDocumentText className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                          <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                            {t("membership_notes")}
                          </p>
                        </div>
                        <p className="text-gray-900 dark:text-white">
                          {leadData.membershipNotes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Contact Tab */}
          {(activeTab === "contact" || isPrinting) && (
            <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
              <div className="flex items-center gap-2 mb-6">
                <IoPersonOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {t("contact_information")}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6">
                <InfoItem
                  icon={<IoPersonOutline className="w-4 h-4" />}
                  label={t("full_name")}
                  value={leadData?.fullName}
                />
                <MaskEmailField label={t("email")} value={leadData?.email} />
                <MaskPhoneField label={t("phone")} value={leadData?.phone} />
                <InfoItem
                  icon={<IoGlobeOutline className="w-4 h-4" />}
                  label={t("linkedin link")}
                  value={
                    leadData?.linkedin ? (
                      <a
                        href={
                          leadData.linkedin.startsWith("http")
                            ? leadData.linkedin
                            : `https://${leadData.linkedin}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-600 dark:text-cyan-400 hover:underline break-all"
                      >
                        {leadData.linkedin}
                      </a>
                    ) : (
                      "—"
                    )
                  }
                />
                <InfoItem
                  icon={<IoBusinessOutline className="w-4 h-4" />}
                  label={t("company")}
                  value={leadData?.companyName || "—"}
                />
                <InfoItem
                  icon={<IoLocationOutline className="w-4 h-4" />}
                  label={t("city")}
                  value={leadData?.city || "—"}
                />
                <InfoItem
                  icon={<IoGlobeOutline className="w-4 h-4" />}
                  label={t("country")}
                  value={leadData?.country || "—"}
                />
                <InfoItem
                  icon={<IoLocationOutline className="w-4 h-4" />}
                  label={t("postal_code")}
                  value={leadData?.postalCode || "—"}
                />
              </div>
            </div>
          )}

            {activeTab === "overview" && !isPrinting && <NextActions entityType="lead" entityId={leadData.id} canEdit={hasPermission(PERMISSIONS.updateLead) && !leadData.inDeal && leadData.status !== "disqualified" && leadData.status !== SALES_STATUS.DELETE} defaultOwnerId={leadData.assignedTo?.[0]?.id || leadData.createdBy?.id} promptOnOpen={promptNextAction} onActionCreated={() => setPromptNextAction(false)} />}

            {/* Activity Tab — hidden when printing */}
          {activeTab === "activity" && !isPrinting && (
            <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700">
              {hasPermission(PERMISSIONS.updateLead) && !leadData.inDeal && leadData.status !== "disqualified" && leadData.status !== SALES_STATUS.DELETE && <LeadInteractionLog leadId={leadData.id} onSaved={() => { setTimelineVersion(value => value + 1); setPromptNextAction(true); setActiveTab("overview"); toast.success("Interaction logged. Schedule the next action on this lead."); }} />}
              <div className="flex items-center gap-2 mb-6">
                <MdTimeline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {t("activity_timeline")}
                </h3>
              </div>
              <CallSummaryStrip summary={leadData.callSummary} title="Lead Call Duration Summary" />
              <CommercialTimeline key={timelineVersion} entityType="lead" entityId={leadData.id} />
              {isCallHistoryLoading ? (
                <div className="space-y-5">
                  {[0, 1, 2].map((item) => <Skeleton key={item} height={74} borderRadius={10} />)}
                </div>
              ) : callHistory.length === 0 ? (
                <div className="text-center py-12">
                  <IoInformationCircleOutline className="w-12 h-12 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                  <p className="text-gray-500 dark:text-gray-400">No mobile call activity recorded yet</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {callHistory.map((call, index) => {
                    const eventAt = call.endedAt || call.dialedAt || call.requestedAt;
                    const isConnected = call.disposition === "connected";
                    const isFailed = call.status === "failed" || call.status === "cancelled" || call.status === "expired" || call.disposition === "not_connected";
                    const label = isConnected
                      ? "Outgoing Connected"
                      : call.status === "failed"
                        ? "Outgoing Failed"
                        : call.status === "cancelled"
                          ? "Outgoing Cancelled"
                          : call.status === "expired"
                            ? "Call Request Expired"
                            : call.disposition === "not_connected"
                              ? "Outgoing Not Connected"
                              : call.status === "ended"
                                ? "Outgoing Call Ended"
                                : "Outgoing Call In Progress";
                    const duration = formatCallDuration(call.durationSec);

                    return (
                      <div key={call.id} className="grid grid-cols-[104px_36px_1fr] gap-3 sm:grid-cols-[150px_44px_1fr] sm:gap-4">
                        <div className="pt-1.5">
                          <span className="inline-flex rounded-md bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300 sm:text-xs">
                            {formatTimelineDate(eventAt)}
                          </span>
                        </div>
                        <div className="relative flex justify-center">
                          {index < callHistory.length - 1 && <span className="absolute top-9 bottom-[-10px] w-0.5 bg-gray-200 dark:bg-gray-600" />}
                          <span className={`z-10 flex h-9 w-9 items-center justify-center rounded-full text-white ${isConnected ? "bg-emerald-500" : isFailed ? "bg-rose-500" : "bg-amber-500"}`}>
                            <IoCallOutline className="h-4 w-4" />
                          </span>
                        </div>
                        <div className="pb-6">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="font-semibold text-gray-900 dark:text-white">{label}</p>
                            <span className="text-sm text-gray-500 dark:text-gray-400">| {formatTimelineTime(eventAt)}</span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                            <span>Agent: <span className="font-medium text-gray-700 dark:text-gray-200">{call.agentName || "Agent"}</span></span>
                            <span>Status: <span className="font-medium capitalize text-gray-700 dark:text-gray-200">{(call.connectStatus || call.status).replace(/_/g, " ")}</span></span>
                            {duration ? (
                              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                Duration: {duration}
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                                0s unverified
                              </span>
                            )}
                          </div>
                          {call.feedback && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">Feedback: {call.feedback}</p>}
                          {call.followUpAt && <p className="mt-1 text-xs text-cyan-700 dark:text-cyan-300">Next follow-up: {formatTimelineDate(call.followUpAt)} at {formatTimelineTime(call.followUpAt)}</p>}
                          {call.failureReason && <p className="mt-1 text-xs text-rose-600 dark:text-rose-300">Reason: {call.failureReason}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sidebar - full width on print */}
        <div className="w-1/3 print:w-full flex flex-col gap-6">
          {/* Creator Information */}
          {leadData.createdBy && (
            <div className="bg-gradient-to-br from-cyan-500 to-cyan-600 p-6 rounded-xl border border-cyan-400 shadow-lg break-inside-avoid">
              <div className="flex items-center gap-2 mb-4">
                <FaRegUser className="text-xl text-white" />
                <h2 className="text-white font-semibold text-xl">
                  {t("creator_information")}
                </h2>
              </div>
              <div className="border-b border-white/30 w-full mb-4"></div>
              <div className="space-y-4">
                <ProfileField
                  icon={<IoPersonOutline className="w-4 h-4" />}
                  label={t("name_2")}
                  value={`${leadData.createdBy?.firstName} ${
                    leadData.createdBy?.lastName ?? ""
                  }`}
                />
                <ProfileField
                  icon={<IoMailOutline className="w-4 h-4" />}
                  label={t("email")}
                  value={leadData.createdBy?.email}
                />
                <ProfileField
                  icon={<IoCallOutline className="w-4 h-4" />}
                  label={t("phone")}
                  value={leadData.createdBy?.phone}
                />
                
              </div>
            </div>
          )}

          {/* Quick Stats */}
          <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              {t("quick_stats")}
            </h3>
            <div className="space-y-3">
              <StatItem
                label={t("in_deal")}
                value={leadData.inDeal ? "Yes" : "No"}
                color={
                  leadData.inDeal
                    ? "text-green-600 dark:text-green-400"
                    : "text-gray-600 dark:text-gray-400"
                }
              />
              <StatItem
                label={t("created")}
                value={formatDate(leadData.createdAt)}
                color="text-gray-600 dark:text-gray-400"
              />
              <StatItem
                label={t("last_updated")}
                value={formatDate(leadData.updatedAt)}
                color="text-gray-600 dark:text-gray-400"
              />
            </div>
          </div>

          {/* Location Info */}
          {(leadData?.country || leadData?.postalCode) && (
            <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
              <div className="flex items-center gap-2 mb-4">
                <IoLocationOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {t("location_details")}
                </h3>
              </div>
              <div className="space-y-3">
                <StatItem
                  label={t("country")}
                  value={leadData?.country ? leadData?.country : "-"}
                  color="text-gray-600 dark:text-gray-400"
                />
                <StatItem
                  label={t("postal_code")}
                  value={leadData?.postalCode ? leadData?.postalCode : null}
                  color="text-gray-600 dark:text-gray-400"
                />
              </div>
            </div>
          )}
        </div>
      </div>
      {disqualifyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="disqualify-title">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-800">
            <h2 id="disqualify-title" className="text-lg font-semibold text-slate-900 dark:text-white">Disqualify lead</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">This closes the lead as disqualified. A reason is required and will be visible to managers.</p>
            <label className="mt-5 block text-sm font-medium text-slate-700 dark:text-slate-200" htmlFor="disqualification-reason">Reason <span className="text-rose-500">*</span></label>
            <textarea id="disqualification-reason" autoFocus value={disqualifyReason} onChange={(e) => setDisqualifyReason(e.target.value)} maxLength={2000} rows={4} placeholder="e.g. Budget unavailable, duplicate enquiry, outside our target market" className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100 dark:border-slate-600 dark:bg-slate-900 dark:text-white" />
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" disabled={isDisqualifying} onClick={() => { setDisqualifyOpen(false); setDisqualifyReason(""); }} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700">Cancel</button>
              <button type="button" disabled={isDisqualifying || disqualifyReason.trim().length < 2} onClick={handleDisqualify} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">{isDisqualifying ? "Disqualifying…" : "Disqualify lead"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
  );
};

export default LeadViewPage;

// Component for metric cards
const MetricCard = ({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: string;
}) => (
  <div className="bg-white dark:bg-gray-700 p-5 rounded-xl border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-shadow">
    <div className="flex items-start gap-3">
      <div className={`${color} shrink-0 p-3 rounded-lg text-white`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-gray-500 dark:text-gray-400 break-words">{label}</p>
        <p className="text-xl font-bold text-gray-900 dark:text-white mt-1 capitalize break-words [overflow-wrap:anywhere]">
          {value}
        </p>
      </div>
    </div>
  </div>
);

const InfoItem = ({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) => (
  <div className="group">
    <div className="flex items-center gap-2 mb-1">
      {icon && <span className="text-gray-400 dark:text-gray-500">{icon}</span>}
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
    </div>
    <p className="font-medium text-gray-900 dark:text-white pl-6">{value}</p>
  </div>
);

const ProfileField = ({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-center gap-2">
      {icon && <span className="text-white/80">{icon}</span>}
      <span className="text-sm text-white/80">{label}</span>
    </div>
    <div className="font-medium text-white pl-6">{value}</div>
  </div>
);

// Component for quick stats
const StatItem = ({
  label,
  value,
  color,
}: {
  label: string;
  value: string | undefined | number | null;
  color: string;
}) => (
  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-600 last:border-0">
    <span className="text-sm text-gray-600 dark:text-gray-400">{label}</span>
    <span className={`text-sm font-medium ${color}`}>{value || "—"}</span>
  </div>
);
