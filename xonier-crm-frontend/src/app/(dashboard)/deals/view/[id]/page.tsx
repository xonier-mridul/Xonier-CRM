"use client";


import { useDealStages } from "@/src/hooks/useLeadStatuses";
import { handleCopy } from "@/src/app/utils/clipboard.utils";
import { formatDate } from "@/src/app/utils/date.utils";
import extractErrorMessages from "@/src/app/utils/error.utils";
import DataNotFound from "@/src/components/common/DataNotFound";
import {
  MaskEmailField,
  MaskPhoneField,
} from "@/src/components/ui/LeadComponent";
import PrimaryButton from "@/src/components/ui/PrimeryButton";
import { SIDEBAR_WIDTH } from "@/src/constants/constants";
import dealService from "@/src/services/deal.service";
import { Deal, DealStageUpdatePayload } from "@/src/types/deals/deal.types";
import axios from "axios";
import { useParams, useRouter } from "next/navigation";
import React, { JSX, useEffect, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import { toast } from "react-toastify";
import {
  MdOutlineSettings,
  MdCategory,
  MdTimeline,
  MdDeleteOutline,
} from "react-icons/md";
import Skeleton from "react-loading-skeleton";
import {
  FaRegUser,
  FaRegPaperPlane,
  FaPercent,
  FaChartLine,
  FaHandshake,
} from "react-icons/fa";
import {
  IoArrowBack,
  IoCalendarOutline,
  IoCashOutline,
  IoBusinessOutline,
  IoPersonOutline,
  IoMailOutline,
  IoCallOutline,
  IoEllipsisVertical,
  IoDuplicateOutline,
  IoDownloadOutline,
  IoPrintOutline,
  IoDocumentText,
  IoCheckmarkCircle,
  IoCloseCircle,
  IoFunnelOutline,
  IoTrendingUpOutline,
  IoLocationOutline,
  IoGlobeOutline,
  IoBriefcaseOutline,
  IoStatsChartOutline,
  IoFlagOutline,
  IoInformationCircleOutline,
} from "react-icons/io5";
import Link from "next/link";
import { usePermissions } from "@/src/hooks/usePermissions";
import { DEAL_STATUS, DEAL_STAGES, PERMISSIONS } from "@/src/constants/enum";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { useTranslation } from "react-i18next";
import { FormatDate } from "@/src/components/common/FormateDate";
import { useCompanyCurrency } from "@/src/components/providers/CompanyCurrencyProvider";
import { formatCurrency } from "@/src/app/utils/currency.utils";
import NextActions from "@/src/components/common/NextActions";
import CommercialTimeline from "@/src/components/common/CommercialTimeline";
import { CallSummaryStrip, LinkedLeadCallHistory } from "@/src/components/common/CallSummaryBadge";
import CompanyContactCard from "@/src/components/common/CompanyContactCard";
import DealClosureModal from "@/src/components/pages/deal/DealClosureModal";
import { QuoteService } from "@/src/services/quote.service";
import { Quotation } from "@/src/types/quotations/quote.types";

const DealViewPage = (): JSX.Element => {
  const { label: stageLabel } = useDealStages();
  const currency = useCompanyCurrency();
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(true);
  const [dealData, setDealData] = useState<Deal | null>(null);
  const [linkedQuotes, setLinkedQuotes] = useState<Quotation[]>([]);
  const [isPrinting, setIsPrinting] = useState(false);
  const [closureTarget, setClosureTarget] = useState<"won" | "lost" | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "lead" | "activity">(
    "overview"
  );

  const { id } = useParams();
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const componentRef = useRef<HTMLDivElement>(null);

  const getDealData = async (id: string) => {
    setIsLoading(true);
    try {
      const result = await dealService.getById(id);
      if (result.status === 200) {
        setDealData(result.data.data);
      }
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const messages = extractErrorMessages(error);
        
      } else {
        toast.error("Something went wrong");
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const loadDeal = async () => {
      try {
        const result = await dealService.getById(id as string);
        if (!cancelled && result.status === 200) setDealData(result.data.data);
      } catch (error) {
        if (cancelled) return;
        if (axios.isAxiosError(error)) {
          extractErrorMessages(error);
        } else {
          toast.error("Something went wrong");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void loadDeal();
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    QuoteService.getAll(1, 10, { dealId: id as string })
      .then((result) => setLinkedQuotes(result.data.data.data ?? []))
      .catch(() => setLinkedQuotes([]));
  }, [id]);

  const handleDelete = async () => {
    if (!dealData) return;

    try {
      const {isConfirmed} = await ConfirmPopup({
        title: "Are you sure?",
        text: `Do you want to delete deal "${dealData.dealName}"?`,
        btnTxt: "Yes, delete",
      });

      if (isConfirmed) {
        const result = await dealService.delete(dealData.id);
        if (result.status === 200) {
          toast.success("Deal deleted successfully");
          router.push("/deals");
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

  const handleDownload = async () => {
    toast.info("Download functionality coming soon");
  };

  const handleClosureConfirm = async (
    payload: DealStageUpdatePayload
  ): Promise<boolean> => {
    if (!dealData) return false;
    try {
      const result = await dealService.updateStage(dealData.id, payload);
      if (result.status === 200) {
        toast.success(
          payload.dealStage === DEAL_STAGES.LOST
            ? "Deal marked as Closed Lost"
            : "Deal marked as Closed Won"
        );
        await getDealData(dealData.id);
        return true;
      }
    } catch (error) {
      const messages = extractErrorMessages(error);
      toast.error(
        Array.isArray(messages) ? messages[0] : messages || "Failed to update deal stage"
      );
    }
    return false;
  };

  const handlePrint = useReactToPrint({
    contentRef: componentRef,
    documentTitle: `Deal-${dealData?.deal_id}`,
    onBeforePrint: () => {
      return new Promise<void>((resolve) => {
        setIsPrinting(true);
        resolve();
      });
    },
    onAfterPrint: () => setIsPrinting(false),
  });

  const getDealStageColor = (stage: string) => {
    const colors: Record<string, string> = {
      qualification:
        "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-400",
      proposal:
        "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400",
      negotiation:
        "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
      closed_won:
        "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
      closed_lost:
        "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
      delete: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
    };
    return (
      colors[stage] ||
      "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300"
    );
  };

  const getDealTypeColor = (type: string) => {
    const colors: Record<string, string> = {
      new_business:
        "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
      existing_business:
        "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400",
      renewal:
        "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-400",
    };
    return (
      colors[type] ||
      "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300"
    );
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 animate-pulse">
        <Skeleton
          height={120}
          borderRadius={12}
          className="dark:bg-gray-700 w-full"
        />
        <Skeleton
          height={60}
          borderRadius={12}
          className="dark:bg-gray-700 w-full"
        />
        <div className="flex items-start gap-6">
          <div className="w-2/3 flex flex-col gap-6">
            <Skeleton
              height={300}
              borderRadius={12}
              className="dark:bg-gray-700 w-full"
            />
            <Skeleton
              height={200}
              borderRadius={12}
              className="dark:bg-gray-700 w-full"
            />
          </div>
          <div className="w-1/3">
            <Skeleton
              height={400}
              borderRadius={12}
              className="dark:bg-gray-700 w-full"
            />
          </div>
        </div>
      </div>
    );
  }

  if (!dealData) {
    return (
      <div>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center">
            <IoDocumentText className="w-20 h-20 mx-auto text-gray-300 dark:text-gray-600 mb-4" />
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              {t("deal_not_found")}
            </h2>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              {t("the_deal_you're_looking_for_doesn't")}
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

  const { lead_id: lead } = dealData;
  const contactEmail = dealData.person?.email || dealData.lead_id?.email || dealData.organization?.email;
  const date = formatDate(dealData?.createDate);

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
          <div
            className={`${
              dealData.status === DEAL_STATUS.DELETE
                ? "border-red-400 bg-red-100 "
                : "bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-700"
            } rounded-xl border p-6`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <h1
                    className={`${
                      dealData.status === DEAL_STATUS.DELETE
                        ? "text-red-500 "
                        : "text-gray-900 dark:text-white"
                    } text-3xl font-bold line-clamp-1 w-64 capitalize`}
                  >
                    {dealData?.dealName}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium capitalize ${getDealStageColor(
                      dealData?.dealStage
                    )}`}
                  >
                    <IoFunnelOutline className="w-4 h-4 text-[10px]" />
                    {stageLabel(dealData?.dealStage ?? "")}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium capitalize ${getDealTypeColor(
                      dealData?.dealType
                    )}`}
                  >
                    <IoBriefcaseOutline className="w-4 h-4" />
                    {dealData?.dealType?.replace("_", " ")}
                  </span>
                </div>
                <p
                  className="text-gray-500 dark:text-gray-400 cursor-pointer hover:text-cyan-500 dark:hover:text-cyan-400 transition-colors flex items-center gap-2"
                  onClick={() => handleCopy(dealData ? dealData.deal_id : "")}
                >
                  <IoDocumentText className="w-4 h-4" />
                  {t("deal_id")} <span className="font-mono">{dealData?.deal_id}</span>
                </p>
              </div>

              {/* Hide action buttons when printing */}
           
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                {hasPermission(PERMISSIONS.emailProspects) && (contactEmail ? (
                  <Link href={`/emailManagement/mail?to=${encodeURIComponent(contactEmail)}`} aria-label="Email deal contact" title={`Email ${contactEmail}`} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-200 bg-cyan-50 text-cyan-700 transition hover:border-cyan-300 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-300 dark:hover:bg-cyan-950/50">
                    <IoMailOutline className="h-5 w-5" />
                  </Link>
                ) : (
                  <button type="button" disabled aria-label="Email unavailable: no contact email address" title="No email address is available for this deal contact" className="inline-flex h-10 w-10 cursor-not-allowed items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-500">
                    <IoMailOutline className="h-5 w-5" />
                  </button>
                ))}
                {hasPermission(PERMISSIONS.updateDeal) &&
                  dealData.status !== DEAL_STATUS.DELETE && (
                    <>
                      {!([DEAL_STAGES.WON, DEAL_STAGES.CLOSED_WON] as string[]).includes(
                        dealData.dealStage
                      ) && (
                        <button
                          type="button"
                          onClick={() => setClosureTarget("won")}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors"
                        >
                          <IoCheckmarkCircle className="w-4 h-4" />
                          Mark Won
                        </button>
                      )}
                      {dealData.dealStage !== DEAL_STAGES.LOST && (
                        <button
                          type="button"
                          onClick={() => setClosureTarget("lost")}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium rounded-lg transition-colors"
                        >
                          <IoCloseCircle className="w-4 h-4" />
                          Mark Lost
                        </button>
                      )}
                    </>
                  )}
                {hasPermission(PERMISSIONS.createQuote) &&
                  dealData.status !== DEAL_STATUS.DELETE && (
                    <Link
                      href={`/deals/quotation/${dealData.id}`}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors group"
                    >
                      <FaRegPaperPlane className="w-4 h-4 group-hover:rotate-12 transition-transform" />
                      {t("send_quotation")}
                    </Link>
                  )}

                {/* <button
                  onClick={handlePrint}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-600 hover:bg-gray-200 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded-lg transition-colors"
                >
                  <IoPrintOutline className="w-4 h-4" />
                </button> */}

                {/* More Actions Dropdown */}
                <div className="relative group ">
                  <button className="inline-flexitems-center gap-2 px-4 py-2.5 bg-gray-100 dark:bg-gray-600 hover:bg-gray-200 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded-lg transition-colors">
                    <IoEllipsisVertical className="w-5 h-5" />
                  </button>
                  <div className="opacity-0 invisible  group-hover:visible   translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 absolute right-0 top-10 mt-2 w-48 py-3  bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700  z-10">
                    {hasPermission(PERMISSIONS.updateDeal) &&
                    dealData.status !== DEAL_STATUS.DELETE ? (
                      <Link
                        href={`/deals/update/${dealData.id}`}
                        className="w-full flex items-center gap-2  px-4 py-2 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 transition-colors"
                      >
                        <MdOutlineSettings className="w-4 h-4" />
                        {t("update_deal")}
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-2 px-4 py-2 opacity-60 rounded-lg cursor-not-allowed">
                        <MdOutlineSettings className="w-4 h-4" />
                        {t("update_deal")}
                      </span>
                    )}

                    {hasPermission(PERMISSIONS.deleteDeal) &&
                      dealData.status !== DEAL_STATUS.DELETE && (
                        <button
                          onClick={handleDelete}
                          className="w-full flex items-center gap-2 px-4 py-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        >
                          <MdDeleteOutline className="w-4 h-4" />
                          {t("delete")}
                        </button>
                      )}
                  </div>
                </div>
              </div>
            
            </div>
          </div>
        </div>

        {/* Key Metrics Cards */}
        <div className="metric-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <MetricCard
            icon={<IoCashOutline className="w-6 h-6" />}
            label={t("deal_amount")}
            value={formatCurrency(Number(dealData?.amount) || 0, currency)}
            color="bg-green-500"
          />
          <MetricCard
            icon={<FaPercent className="w-5 h-5" />}
            label={t("deal_probability")}
            value={`${dealData?.dealProbability ?? 0}%`}
            color="bg-cyan-500"
          />
          <MetricCard
            icon={<FaChartLine className="w-5 h-5" />}
            label={t("forecast_probability")}
            value={`${dealData?.forecastProbability ?? 0}%`}
            color="bg-purple-500"
          />
          {date && (
            <MetricCard
              icon={<IoCalendarOutline className="w-5 h-5" />}
              label={t("created")}
              value={date}
              color="bg-amber-500"
            />
          )}
        </div>

        <CompanyContactCard
          organization={dealData.organization}
          person={dealData.person}
          onUpdated={() => { if (id) void getDealData(id as string); }}
        />

        {/* Hide tab nav when printing */}
        {!isPrinting && (
          <div className="bg-white dark:bg-gray-700 mb-6 rounded-xl border border-gray-200 dark:border-gray-700">
            <div className="flex gap-8 overflow-x-auto px-6 py-3.5">
              {(["overview", ...(dealData?.lead_id ? ["lead" as const] : []), "activity"] as const).map((tab) => (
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

        {/* Main content: stacked on print via print-col-stack */}
        <div className="flex gap-6 print-col-stack">
          <div className="w-2/3 print:w-full flex flex-col gap-6">
            {/* Overview Tab */}
            {(activeTab === "overview" || isPrinting) && (
              <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                <div className="flex items-center gap-2 mb-6">
                  <IoStatsChartOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t("deal_information")}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-6">
                  <InfoItem
                    icon={<IoFunnelOutline className="w-4 h-4" />}
                    label={t("pipeline")}
                    value={dealData?.dealPipeline}
                  />
                  <InfoItem
                    icon={<MdTimeline className="w-4 h-4" />}
                    label={t("stage")}
                    value={stageLabel(dealData?.dealStage ?? "")}
                  />
                  <InfoItem
                    icon={<MdCategory className="w-4 h-4" />}
                    label={t("type")}
                    value={dealData?.dealType}
                  />
                  <InfoItem
                    icon={<IoCashOutline className="w-4 h-4" />}
                    label={t("amount")}
                    value={formatCurrency(Number(dealData?.amount) || 0, currency)}
                  />
                  <InfoItem
                    icon={<FaPercent className="w-4 h-4" />}
                    label={t("deal_probability")}
                    value={`${dealData?.dealProbability ?? 0}%`}
                  />
                  <InfoItem
                    icon={<IoTrendingUpOutline className="w-4 h-4" />}
                    label={t("forecast_category")}
                    value={dealData?.forecastCategory ?? "—"}
                  />
                  <InfoItem
                    icon={<IoCalendarOutline className="w-4 h-4" />}
                    label={t("create_date")}
                    value={date}
                  />
                  <InfoItem
                    icon={<IoCalendarOutline className="w-4 h-4" />}
                    label={t("close_date")}
                    value={dealData?.closeDate ?? "—"}
                  />
                  <InfoItem
                    icon={<IoPersonOutline className="w-4 h-4" />}
                    label={t("deal_owner")}
                    value={dealData?.dealOwner ?? "—"}
                  />
                  <InfoItem
                    icon={<FaHandshake className="w-4 h-4" />}
                    label={t("deal_collaborator")}
                    value={dealData?.dealCollaborator ?? "—"}
                  />
                  <InfoItem
                    icon={<IoFlagOutline className="w-4 h-4" />}
                    label={t("next_step")}
                    value={dealData?.nextStep ?? "—"}
                  />
                  {([DEAL_STAGES.WON, DEAL_STAGES.CLOSED_WON] as string[]).includes(dealData.dealStage) && <InfoItem
                    icon={<IoCheckmarkCircle className="w-4 h-4" />}
                    label={t("closed_won_reason")}
                    value={dealData?.closedWonReason ?? "—"}
                  />}
                  {dealData.dealStage === DEAL_STAGES.LOST && <InfoItem
                    icon={<IoCloseCircle className="w-4 h-4" />}
                    label={t("closed_lost_reason")}
                    value={dealData?.closedLostReason ?? "—"}
                  />}
                  <InfoItem
                    icon={<IoInformationCircleOutline className="w-4 h-4" />}
                    label={t("original_traffic_source")}
                    value={dealData?.originalTrafficSource ?? "—"}
                  />
                  <InfoItem
                    icon={<FaChartLine className="w-4 h-4" />}
                    label={t("forecast_probability")}
                    value={`${dealData?.forecastProbability ?? 0}%`}
                  />
                </div>

                {dealData?.dealDescription && (
                  <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg break-inside-avoid">
                    <div className="flex items-center gap-2 mb-2">
                      <IoDocumentText className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {t("description_2")}
                      </p>
                    </div>
                    <p className="text-gray-900 dark:text-white">
                      {dealData.dealDescription}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Lead Tab */}
            {lead && (activeTab === "lead" || isPrinting) && (
              <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700 break-inside-avoid">
                <div className="flex items-center gap-2 mb-6">
                  <IoPersonOutline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t("lead_information")}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-6">
                  <InfoItem
                    icon={<IoPersonOutline className="w-4 h-4" />}
                    label={t("full_name")}
                    value={lead.fullName}
                  />
                  <MaskEmailField label={t("email")} value={lead.email} />
                  <MaskPhoneField label={t("phone")} value={lead.phone} />
                  <InfoItem
                    icon={<IoBusinessOutline className="w-4 h-4" />}
                    label={t("company")}
                    value={dealData.organization?.name ?? lead.companyName ?? "—"}
                  />
                  <InfoItem
                    icon={<IoFlagOutline className="w-4 h-4" />}
                    label={t("priority_2")}
                    value={lead.priority}
                  />
                  <InfoItem
                    icon={<IoStatsChartOutline className="w-4 h-4" />}
                    label={t("status")}
                    value={lead.status}
                  />
                  <InfoItem
                    icon={<IoInformationCircleOutline className="w-4 h-4" />}
                    label={t("source")}
                    value={lead.source}
                  />
                  <InfoItem
                    icon={<IoBriefcaseOutline className="w-4 h-4" />}
                    label={t("project_type")}
                    value={lead.projectType}
                  />
                  <InfoItem
                    icon={<IoLocationOutline className="w-4 h-4" />}
                    label={t("city")}
                    value={lead.city ?? "—"}
                  />
                  <InfoItem
                    icon={<IoGlobeOutline className="w-4 h-4" />}
                    label={t("country")}
                    value={lead.country ?? "—"}
                  />
                </div>

                {lead.message && (
                  <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg break-inside-avoid">
                    <div className="flex items-center gap-2 mb-2">
                      <IoDocumentText className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {t("lead_message")}
                      </p>
                    </div>
                    <p className="text-gray-900 dark:text-white">
                      {lead.message}
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeTab === "overview" && !isPrinting && <NextActions entityType="deal" entityId={dealData.id} canEdit={hasPermission(PERMISSIONS.updateDeal)} />}

            {/* Activity Tab — hidden when printing */}
            {activeTab === "activity" && !isPrinting && (
              <div className="bg-white dark:bg-gray-700 p-6 rounded-xl border border-gray-200 dark:border-gray-700">
                <div className="flex items-center gap-2 mb-6">
                  <MdTimeline className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                    {t("activity_timeline")}
                  </h3>
                </div>
                <CallSummaryStrip summary={dealData.callSummary} title="Linked Lead Call Duration Summary" />
                <CommercialTimeline entityType="deal" entityId={dealData.id} />
                <LinkedLeadCallHistory leadId={dealData.lead_id?.id} />
              </div>
            )}
          </div>

          {/* Sidebar - full width on print */}
          <div className="w-1/3 print:w-full flex flex-col gap-6">
            {/* Creator Information */}
            <div className="bg-gradient-to-br from-cyan-500 to-cyan-600 p-6 rounded-xl border border-cyan-400 shadow-lg break-inside-avoid">
              <div className="flex items-center gap-2 mb-4">
                <FaRegUser className="text-xl text-white" />
                <h2 className="text-white font-semibold text-xl">
                  {t("creator_information")}
                </h2>
              </div>
              <div className="border-b border-white/30 w-full mb-4"></div>
              {dealData.createdBy ? (
                <div className="space-y-4">
                  <ProfileField
                    icon={<IoPersonOutline className="w-4 h-4" />}
                    label={t("name_2")}
                    value={`${dealData.createdBy?.firstName} ${
                      dealData.createdBy?.lastName ?? ""
                    }`}
                  />
                  <ProfileField
                    icon={<IoMailOutline className="w-4 h-4" />}
                    label={t("email")}
                    value={dealData.createdBy?.email}
                  />
                  <ProfileField
                    icon={<IoCallOutline className="w-4 h-4" />}
                    label={t("phone")}
                    value={dealData.createdBy?.phone}
                  />
                  
                </div>
              ) : (
                <p className="text-white text-center py-4">
                  {t("creator_data_not_found")}
                </p>
              )}
            </div>

            {/* Assigned To Information */}
            {dealData.assignedTo && (
              <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 p-6 rounded-xl border border-indigo-400 shadow-lg break-inside-avoid">
                <div className="flex items-center gap-2 mb-4">
                  <FaRegUser className="text-xl text-white" />
                  <h2 className="text-white font-semibold text-xl">
                    Assigned To
                  </h2>
                </div>
                <div className="border-b border-white/30 w-full mb-4"></div>
                <div className="space-y-4">
                  <ProfileField
                    icon={<IoPersonOutline className="w-4 h-4" />}
                    label={t("name_2")}
                    value={`${dealData.assignedTo.firstName} ${
                      dealData.assignedTo.lastName ?? ""
                    }`}
                  />
                  <ProfileField
                    icon={<IoMailOutline className="w-4 h-4" />}
                    label={t("email")}
                    value={dealData.assignedTo.email}
                  />
                  <ProfileField
                    icon={<IoCallOutline className="w-4 h-4" />}
                    label={t("phone")}
                    value={dealData.assignedTo.phone}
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
                  label={t("in_quotation")}
                  value={dealData.inQuotation ? "Yes" : "No"}
                  color={
                    dealData.inQuotation
                      ? "text-green-600"
                      : "text-gray-600"
                  }
                />
                {linkedQuotes.map((quote) => (
                  <Link key={quote.id} href={`/quotations/view/${quote.id}`} className="block rounded-lg border border-cyan-100 bg-cyan-50 px-3 py-2 text-sm hover:bg-cyan-100 dark:border-cyan-900 dark:bg-cyan-950">
                    <span className="font-medium text-cyan-800 dark:text-cyan-200">{quote.title || quote.quoteId}</span>
                    <span className="ml-2 text-slate-600 dark:text-slate-300">{quote.quotationStatus}</span>
                  </Link>
                ))}
                <StatItem
                  label={t("created")}
                  value={FormatDate(dealData.createdAt)}
                  color="text-gray-600 dark:text-gray-400"
                />
                <StatItem
                  label={t("last_updated")}
                  value={FormatDate(dealData.updatedAt)}
                  color="text-gray-600 dark:text-gray-400"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <DealClosureModal
        isOpen={Boolean(closureTarget)}
        deal={dealData}
        initialStage={closureTarget ?? "won"}
        onClose={() => setClosureTarget(null)}
        onConfirm={handleClosureConfirm}
      />
    </div>
  );
};

export default DealViewPage;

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
    <div className="flex items-center gap-3">
      <div className={`${color} p-3 rounded-lg text-white`}>{icon}</div>
      <div className="flex-1">
        <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
        <p className="text-xl font-bold text-gray-900 dark:text-white mt-1">
          {value}
        </p>
      </div>
    </div>
  </div>
);

// Component for info items with icons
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
    <p className="font-medium text-gray-900 dark:text-white capitalize pl-6">
      {value}
    </p>
  </div>
);

// Component for profile fields in sidebar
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
  value: string | undefined;
  color: string;
}) => (
  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-600 last:border-0">
    <span className="text-sm text-gray-600 dark:text-gray-400">{label}</span>
    <span className={`text-sm font-medium ${color}`}>{value || "—"}</span>
  </div>
);
