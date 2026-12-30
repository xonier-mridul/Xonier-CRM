"use client";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import axios from "axios";
import { TaskActivity, TaskItem, TASK_PRIORITY, TimeStatus } from "@/src/types/task/task.types";
import { PERMISSIONS, TASK_ACTIVITY_ACTION } from "@/src/constants/enum";
import { toast } from "react-toastify";
import { TaskService } from "@/src/services/tasks.service";
import ComingSoonOverlay from "@/src/components/ui/ComingSoonOverlay";
import { useParams } from "next/navigation";
import { MdContentCopy } from "react-icons/md";
import Link from "next/link";
import {
  Calendar,
  Clock,
  User,
  Tag,
  Layers,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  MessageSquare,
  Paperclip,
  ArrowUpDown,
  UserPlus,
  UserCheck,
  Trash2,
  RotateCcw,
  CircleDot,
  ChevronRight,
  Flame,
  TrendingUp,
  Minus,
  ChevronsUp,
  Link2,
  Building2,
  Plus,
  ListChecks,
  X,
  Circle,
  GripVertical,
  Pencil,
  CheckCheck,
  Activity,
  Zap,
  Target,
  BarChart3,
  Timer,
  Star,
} from "lucide-react";
import RemarkModal from "@/src/components/pages/task/RemarkModal";
import { getColorOption } from "@/src/components/pages/task/createStatusModal";
import { SubTaskModel } from "@/src/types/task/subTask.types";
import { Check } from "lucide-react";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { handleCopy } from "@/src/app/utils/clipboard.utils";
import ConvertSecondToTime from "@/src/app/utils/ConvertSecondToTime";
import { usePermissions } from "@/src/hooks/usePermissions";
import { useTranslation } from "react-i18next";







const PRIORITY_CONFIG: Record<TASK_PRIORITY, { label: string; colorClass: string; bgClass: string; gradient: string; icon: React.ReactNode }> = {
  [TASK_PRIORITY.LOW]: {
    label: "Low",
    colorClass: "text-slate-500 dark:text-slate-400",
    bgClass: "bg-slate-100 dark:bg-slate-800",
    gradient: "from-slate-400 to-slate-500",
    icon: <Minus size={12} />,
  },
  [TASK_PRIORITY.MEDIUM]: {
    label: "Medium",
    colorClass: "text-amber-600 dark:text-amber-400",
    bgClass: "bg-amber-50 dark:bg-amber-900/30",
    gradient: "from-amber-400 to-orange-400",
    icon: <TrendingUp size={12} />,
  },
  [TASK_PRIORITY.HIGH]: {
    label: "High",
    colorClass: "text-orange-600 dark:text-orange-400",
    bgClass: "bg-orange-50 dark:bg-orange-900/30",
    gradient: "from-orange-400 to-red-400",
    icon: <ChevronsUp size={12} />,
  },
  [TASK_PRIORITY.URGENT]: {
    label: "Urgent",
    colorClass: "text-red-600 dark:text-red-400",
    bgClass: "bg-red-50 dark:bg-red-900/30",
    gradient: "from-red-500 to-rose-600",
    icon: <Flame size={12} />,
  },
};

const ACTION_CONFIG: Record<TASK_ACTIVITY_ACTION, { icon: React.ReactNode; color: string; dot: string; bg: string }> = {
  [TASK_ACTIVITY_ACTION.CREATED]: { icon: <CircleDot size={12} />, color: "text-emerald-600 dark:text-emerald-400", dot: "bg-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-900/20" },
  [TASK_ACTIVITY_ACTION.STATUS_CHANGED]: { icon: <ArrowUpDown size={12} />, color: "text-cyan-600 dark:text-cyan-400", dot: "bg-cyan-500", bg: "bg-cyan-50 dark:bg-cyan-900/20" },
  [TASK_ACTIVITY_ACTION.ASSIGNED]: { icon: <UserPlus size={12} />, color: "text-sky-600 dark:text-sky-400", dot: "bg-sky-500", bg: "bg-sky-50 dark:bg-sky-900/20" },
  [TASK_ACTIVITY_ACTION.REASSIGNED]: { icon: <UserCheck size={12} />, color: "text-cyan-600 dark:text-cyan-400", dot: "bg-cyan-500", bg: "bg-cyan-50 dark:bg-cyan-900/20" },
  [TASK_ACTIVITY_ACTION.PRIORITY_CHANGED]: { icon: <ChevronsUp size={12} />, color: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500", bg: "bg-amber-50 dark:bg-amber-900/20" },
  [TASK_ACTIVITY_ACTION.DUE_DATE_CHANGED]: { icon: <Calendar size={12} />, color: "text-rose-600 dark:text-rose-400", dot: "bg-rose-500", bg: "bg-rose-50 dark:bg-rose-900/20" },
  [TASK_ACTIVITY_ACTION.COMMENTED]: { icon: <MessageSquare size={12} />, color: "text-slate-600 dark:text-slate-400", dot: "bg-slate-500", bg: "bg-slate-50 dark:bg-slate-900/20" },
  [TASK_ACTIVITY_ACTION.ATTACHMENT_ADDED]: { icon: <Paperclip size={12} />, color: "text-teal-600 dark:text-teal-400", dot: "bg-teal-500", bg: "bg-teal-50 dark:bg-teal-900/20" },
  [TASK_ACTIVITY_ACTION.COMPLETED]: { icon: <CheckCircle2 size={12} />, color: "text-emerald-600 dark:text-emerald-400", dot: "bg-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-900/20" },
  [TASK_ACTIVITY_ACTION.REOPENED]: { icon: <RotateCcw size={12} />, color: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500", bg: "bg-amber-50 dark:bg-amber-900/20" },
  [TASK_ACTIVITY_ACTION.DELETED]: { icon: <Trash2 size={12} />, color: "text-red-600 dark:text-red-400", dot: "bg-red-500", bg: "bg-red-50 dark:bg-red-900/20" },
  [TASK_ACTIVITY_ACTION.UPDATED]: { icon: <Pencil size={12} />, color: "text-blue-600 dark:text-blue-400", dot: "bg-blue-500", bg: "bg-blue-50 dark:bg-blue-900/20" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const formatDate = (date: string | Date | null | undefined): string => {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const formatDateTime = (
  date: string | null | undefined
): string => {
  if (!date) return "—";

  const parsedDate = new Date(
    date.replace(" ", "T").replace(/(\.\d{3})\d+/, "$1") + "Z"
  );

  return parsedDate.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const formatRelativeTime = (date: string): string => {
  const diff = Date.now() - new Date(date.replace(" ", "T") + "Z").getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return formatDate(date);
};



const AvatarCircle = ({ name, avatar, size = "sm" }: { name: string; avatar?: string; size?: "sm" | "md" | "lg" }) => {
  const sizeClass = size === "lg" ? "w-10 h-10 text-sm" : size === "md" ? "w-8 h-8 text-xs" : "w-6 h-6 text-[10px]";
  const colors = [
    "bg-gradient-to-br from-cyan-500 to-cyan-600",
    "bg-gradient-to-br from-sky-500 to-blue-600",
    "bg-gradient-to-br from-emerald-500 to-teal-600",
    "bg-gradient-to-br from-amber-500 to-orange-500",
    "bg-gradient-to-br from-rose-500 to-pink-600",
    "bg-gradient-to-br from-cyan-500 to-blue-600",
  ];
  const color = colors[name.charCodeAt(0) % colors.length];
  if (avatar)
    return <img src={avatar} alt={name} className={`${sizeClass} rounded-full object-cover ring-2 ring-white dark:ring-gray-900`} />;
  return (
    <div className={`${sizeClass} ${color} rounded-full flex items-center justify-center text-white font-bold ring-2 ring-white dark:ring-gray-900 shrink-0`}>
      {name[0]?.toUpperCase()}
    </div>
  );
};

const SkeletonBlock = ({ className }: { className?: string }) => (
  <div className={`animate-pulse bg-linear-to-r from-gray-200 via-gray-100 to-gray-200 dark:from-gray-800 dark:via-gray-700 dark:to-gray-800 rounded-xl ${className}`} />
);

const TaskDetailSkeleton = () => (
  <div className="space-y-6">
    <SkeletonBlock className="h-10 w-2/3" />
    <div className="grid grid-cols-3 gap-6">
      <div className="col-span-2 space-y-4">
        <SkeletonBlock className="h-40" />
        <SkeletonBlock className="h-28" />
        <SkeletonBlock className="h-52" />
      </div>
      <div className="space-y-4">
        <SkeletonBlock className="h-52" />
        <SkeletonBlock className="h-36" />
      </div>
    </div>
  </div>
);

const MetaRow = ({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) => (
  <div className="flex items-start gap-3 py-3.5 border-b border-gray-100 dark:border-gray-700/60 last:border-0">
    <div className="flex items-center gap-1.5 w-32 shrink-0 text-[10px] font-bold text-gray-400 dark:text-gray-300 uppercase tracking-widest mt-0.5">
      <span className="text-gray-400 dark:text-gray-600">{icon}</span>
      {label}
    </div>
    <div className="flex-1 text-sm text-gray-700 dark:text-gray-200 font-medium">{children}</div>
  </div>
);

// ─── Stat Card ─────────────────────────────────────────────────────────────────

const StatCard = ({ label, value, sub, icon, accent }: {
  label: string; value: React.ReactNode; sub?: string; icon: React.ReactNode; accent: string;
}) => (
  <div className={`relative overflow-hidden rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-slate-900/50 p-4`}>
    <div className={`absolute top-0 right-0 w-20 h-20 rounded-full opacity-10 blur-2xl ${accent}`} />
    <div className={`inline-flex items-center justify-center w-9 h-9 rounded-xl mb-3 ${accent} bg-opacity-10`}>
      <span className="opacity-80">{icon}</span>
    </div>
    <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-gray-300 mb-0.5">{label}</p>
    <p className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">{value}</p>
    {sub && <p className="text-[11px] text-gray-400 dark:text-gray-300 mt-0.5">{sub}</p>}
  </div>
);



const ProgressRing = ({ percent, size = 64, stroke = 5 }: { percent: number; size?: number; stroke?: number }) => {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (percent / 100) * circ;
  const color = percent === 100 ? "#10b981" : percent >= 60 ? "#8b5cf6" : percent >= 30 ? "#f59e0b" : "#6b7280";
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-gray-100 dark:text-gray-800" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeDasharray={circ} strokeDashoffset={offset}
        strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.6s cubic-bezier(0.4,0,0.2,1)" }}
      />
    </svg>
  );
};


const ActivityLog = ({ activities, loading }: { activities: TaskActivity[]; loading: boolean }) => {
  const { t } = useTranslation();
  const completed = activities.filter((a) => a.action === TASK_ACTIVITY_ACTION.COMPLETED).length;
  const pct = activities.length === 0 ? 0 : Math.round((completed / activities.length) * 100);

  
  const progressPercent = (() => {
    
    const total = activities.length;
    if (total === 0) return 0;
    const positiveEvents = activities.filter(a =>
      [TASK_ACTIVITY_ACTION.COMPLETED, TASK_ACTIVITY_ACTION.STATUS_CHANGED, TASK_ACTIVITY_ACTION.ATTACHMENT_ADDED].includes(a.action)
    ).length;
    return Math.min(100, Math.round((positiveEvents / total) * 100));
  })();

  const barColor =
    progressPercent === 100 ? "from-emerald-400 to-emerald-500" :
      progressPercent >= 60 ? "from-cyan-500 to-cyan-600" :
        progressPercent >= 30 ? "from-amber-400 to-orange-400" :
          "from-slate-300 to-slate-400";

  return (
    <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-gray-200 dark:border-gray-700 dark:shadow-none flex flex-col"
      style={{ height: "600px" }}>

      
      <div className="shrink-0 px-5 pt-4 pb-0">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-linear-to-r from-cyan-500 to-cyan-600 flex items-center justify-center">
              <Activity size={15} className="text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("activity_log")}</h3>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">{activities.length} {t("events_recorded")}</p>
            </div>
          </div>
          {activities.length > 0 && (
            <span className="text-xs bg-cyan-50 dark:bg-cyan-900/20 text-cyan-600 dark:text-cyan-400 px-3 py-1.5 rounded-full font-bold border border-cyan-100 dark:border-cyan-800">
              {activities.length} {t("events")}
            </span>
          )}
        </div>

        
        {activities.length > 0 && (
          <div className="mb-4 p-3.5 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-700/60">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <BarChart3 size={13} className="text-gray-400 dark:text-gray-500" />
                <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t("activity_progress")}</span>
              </div>
              <span className={`text-sm font-black ${progressPercent === 100 ? "text-emerald-500" : "text-gray-700 dark:text-gray-200"}`}>
                {progressPercent}%
              </span>
            </div>
            <div className="relative h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div
                className={`h-full bg-linear-to-r ${barColor} rounded-full transition-all duration-700 ease-out relative`}
                style={{ width: `${progressPercent}%` }}
              >
                <div className="absolute inset-0 bg-white/20 rounded-full animate-pulse" />
              </div>
            </div>
            <div className="flex justify-between mt-2">
              <span className="text-[10px] text-gray-400 dark:text-gray-500">{activities.filter(a => a.action === TASK_ACTIVITY_ACTION.COMPLETED).length} {t("completions")}</span>
              <span className="text-[10px] text-gray-400 dark:text-gray-500">{activities.filter(a => a.action === TASK_ACTIVITY_ACTION.STATUS_CHANGED).length} {t("status_changes")}</span>
            </div>
          </div>
        )}

        
        <div className="h-px bg-linear-to-r from-transparent via-gray-200 dark:via-gray-700 to-transparent mb-1" />
      </div>

      
      <div className="flex-1 overflow-y-auto px-5 py-3 space-y-1 scrollbar-thin scrollbar-thumb-gray-200 dark:scrollbar-thumb-gray-700 scrollbar-track-transparent">
        {loading ? (
          <div className="space-y-4 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3 items-start">
                <SkeletonBlock className="w-8 h-8 rounded-xl shrink-0" />
                <div className="flex-1 space-y-2">
                  <SkeletonBlock className="h-4 w-3/4" />
                  <SkeletonBlock className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : activities.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 py-8">
            <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
              <Activity size={24} className="text-gray-300 dark:text-gray-600" />
            </div>
            <p className="text-sm font-semibold text-gray-400 dark:text-gray-500">{t("no_activity_recorded_yet")}</p>
            <p className="text-xs text-gray-300 dark:text-gray-600">{t("actions_will_appear_here_as_they")}</p>
          </div>
        ) : (
          <div className="space-y-1 pb-2">
            {activities.map((activity, index) => {
              const cfg = ACTION_CONFIG[activity.action] ?? { icon: <CircleDot size={12} />, color: "text-gray-500", dot: "bg-gray-400", bg: "bg-gray-50 dark:bg-gray-800" };
              const isLast = index === activities.length - 1;
              return (
                <div key={activity.id} className="flex gap-3 relative group">
                  {!isLast && <div className="absolute left-3.75 top-9 bottom-0 w-px bg-linear-to-b from-gray-200 dark:from-gray-700 to-transparent" />}
                  <div className={`w-8 h-8 rounded-xl ${cfg.bg} border border-gray-100 dark:border-gray-700 flex items-center justify-center shrink-0 z-10 ${cfg.color} transition-transform group-hover:scale-110`}>
                    {cfg.icon}
                  </div>
                  <div className="flex-1 pb-4 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] text-gray-700 dark:text-gray-300 leading-snug font-medium">{activity.description}</p>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 whitespace-nowrap shrink-0 mt-0.5 bg-gray-50 dark:bg-gray-800 px-2 py-0.5 rounded-full border border-gray-100 dark:border-gray-700">{formatRelativeTime(activity.createdAt)}</span>
                    </div>
                    {(activity.oldValue || activity.newValue) && (
                      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                        {activity.oldValue && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400 text-[11px] font-semibold line-through">{activity.oldValue}</span>
                        )}
                        {activity.oldValue && activity.newValue && <ChevronRight size={10} className="text-gray-400 shrink-0" />}
                        {activity.newValue && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">{activity.newValue}</span>
                        )}
                      </div>
                    )}
                    <div className="mt-1 flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 capitalize font-medium">{activity.action.replace(/_/g, " ")}</span>
                      <span className="text-[10px] text-gray-300 dark:text-gray-600">·</span>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500">{formatDateTime(activity.createdAt)}</span>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 "> {t("by")} {activity.performedBy.firstName} {activity.performedBy.lastName}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};



interface SubTaskItemProps {
  subtask: SubTaskModel;
  isToggling: boolean;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string, title: string) => void;
}

const SubTaskItem = ({ subtask, isToggling, onToggle, onDelete, onEdit }: SubTaskItemProps) => {
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(subtask.title);

  const handleEditSubmit = () => {
    if (editTitle.trim() && editTitle !== subtask.title) {
      
      onEdit(subtask.id, editTitle.trim());
    }
    setEditing(false);
  };

  const {hasPermission} = usePermissions()

  return (
    <div className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
      subtask.isCompleted
        ? "bg-gray-50 dark:bg-gray-800/50 border-gray-100 dark:border-gray-700/50"
        : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700"
    }`}>

      {/* ── Toggle button ── */}
      <button
        onClick={() => onToggle(subtask.id)}
        disabled={subtask.isCompleted || isToggling}
        className={`shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
          subtask.isCompleted
            ? "bg-emerald-500 border-emerald-500 cursor-not-allowed"
            : isToggling
            ? "border-cyan-300 cursor-wait animate-pulse"
            : "border-gray-300 dark:border-gray-600 hover:border-cyan-500 cursor-pointer"
        }`}
      >
        {subtask.isCompleted && <Check size={11} className="text-white" />}
      </button>

      {/* ── Title ── */}
      {editing ? (
        <input
          autoFocus
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onBlur={handleEditSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleEditSubmit();
            if (e.key === "Escape") { setEditing(false); setEditTitle(subtask.title); }
          }}
          className="flex-1 text-sm bg-transparent border-b border-cyan-400 focus:outline-none text-gray-800 dark:text-gray-200"
        />
      ) : (
        <span
          onDoubleClick={() => !subtask.isCompleted && setEditing(true)}
          className={`flex-1 text-sm transition-all ${
            subtask.isCompleted
              ? "line-through text-gray-400 dark:text-gray-500"
              : "text-gray-700 dark:text-gray-200"
          }`}
        >
          {subtask.title}
        </span>
      )}


      {subtask.actualHours != null && subtask.actualHours > 0 && (
        <span className="text-[11px] text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full shrink-0">
          {subtask.actualHours}h
        </span>
      )}

      
      {!subtask.isCompleted && (
        <div className="flex items-center gap-1 shrink-0">
          {hasPermission(PERMISSIONS.updateTask) && <button
            onClick={() => setEditing(true)}
            className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <Pencil size={12} />
          </button>}
          {hasPermission(PERMISSIONS.deleteTask) && <button
            onClick={() => onDelete(subtask.id)}
            className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors"
          >
            <Trash2 size={12} />
          </button>}
        </div>
      )}

     
      {subtask.isCompleted && subtask.completedAt && (
        <div className="flex items-center flex-col gap-1">
        <span className="text-[10px] text-gray-400 dark:text-gray-500 shrink-0">
          {new Date(subtask.completedAt).toLocaleDateString()}
        </span>
        <span className="text-[10px]  dark:text-gray-500 shrink-0 bg-green-50 text-green-500 px-1.5 py-0.5 rounded-full">
          {subtask.completedBy?.firstName} {subtask.completedBy?.lastName}
        </span>
        </div>
      )}
    </div>
  );
};


const SubTaskSection = ({ taskId }: { taskId: string }) => {
  const { t } = useTranslation();
  const [subtasks, setSubtasks] = useState<SubTaskModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [actualSubTasksHours, setActualSubTasksHours] = useState<number>(0);
  const [filter, setFilter] = useState<"all" | "active" | "completed">("all");
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await TaskService.getSubTasks(taskId);
      if (res.status === 200) {
        const raw = res.data?.data?.data;
        setSubtasks(Array.isArray(raw) ? raw : raw ? [raw] : []);
      }
    } catch {
      
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async () => {
    if (!newTitle.trim()) return;
    try {
      const res = await TaskService.createSubTask(taskId, {
        title: newTitle.trim(),
        order: subtasks.length,
        actualHours: actualSubTasksHours || undefined,
      });
      if (res.status === 200 || res.status === 201) {
        const created = res.data?.data;
        if (created) setSubtasks((p) => [...p, created]);
        toast.success("Sub-task added");
      }
    } catch (e) {
      if (axios.isAxiosError(e)) toast.error(e.response?.data?.message ?? "Failed to add sub-task");
    } finally {
      setNewTitle("");
      setActualSubTasksHours(0);
      setAdding(false);
    }
  };

  const handleToggle = async (id: string) => {
    const st = subtasks.find((s) => s.id === id);
    if (!st || st.isCompleted) {
      toast.error("Sub-task is already completed");
      return;
    }
    

    try {
      const {isConfirmed} = await ConfirmPopup({title: "Are you sure", text: "Are you sure to mark this subtask complete, make sure after mark completed you not able to update or reverse it", btnTxt: "Yes, Competed", cancelTxt: "Not Completed"})

      if(isConfirmed){
      await TaskService.markSubTaskComplete(id);
      setSubtasks((p) => p.map((s) => s.id === id ? { ...s, isCompleted: true, completedAt: new Date().toISOString() } : s));
    setTogglingIds((p) => new Set(p).add(id));
      // toast.success("Sub-task marked as completed");
      }
      
    } catch (e) {
      
      setSubtasks((p) => p.map((s) => s.id === id ? { ...s, isCompleted: false, completedAt: null } : s));
      if (axios.isAxiosError(e)) toast.error(e.response?.data?.message ?? "Failed to complete sub-task");
    } finally {
      setTogglingIds((p) => { const next = new Set(p); next.delete(id); return next; });
    }
  };

  const handleDelete = async (id: string) => {
    
    try {
      const {isConfirmed} = await ConfirmPopup({title: "Are you sure", text: "Are you sure to delete this subtask", btnTxt: "Yes, delete"})
      if(isConfirmed){
        await TaskService.deleteSubTask(id);
        toast.success("Sub-task removed");
        setSubtasks((p) => p.filter((s) => s.id !== id));

      }
      
    } catch(error) {
      if (axios.isAxiosError(error)) toast.error(error.response?.data?.message ?? "Something went wrong");
      // load();
    }
  };

  const handleEdit = async (id: string, title: string) => {
    if (!title.trim()) return;
    setSubtasks((p) => p.map((s) => s.id === id ? { ...s, title } : s));
    try {
      await TaskService.updateSubTask(id, { title: title.trim() });
    } catch {
      toast.error("Failed to update sub-task");
      load();
    }
  };

  const completed = subtasks.filter((s) => s.isCompleted).length;
  const total = subtasks.length;
  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

  const filtered = subtasks.filter((s) =>
    filter === "all" ? true : filter === "active" ? !s.isCompleted : s.isCompleted
  );

  const barColor =
    pct === 100 ? "from-emerald-400 to-emerald-500" :
    pct >= 60 ? "from-cyan-400 to-cyan-600" :
    pct >= 30 ? "from-amber-400 to-amber-500" :
    "from-gray-300 to-gray-400";

  return (
    <div className="bg-white dark:bg-gray-900/50 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">

     
      <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between bg-gradient-to-r from-cyan-50/50 to-cyan-50/30 dark:from-slate-900/50 dark:to-slate-900/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center">
            <ListChecks size={15} className="text-white" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("sub_tasks")}</h3>
            {total > 0 && (
              <p className="text-[11px] text-gray-400 dark:text-gray-500">{completed} {t("of")} {total} {t("done_2")}</p>
            )}
          </div>
          {total > 0 && (
            <span className="text-xs bg-cyan-100 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 px-2 py-0.5 rounded-full font-bold">
              {total}
            </span>
          )}
        </div>
        <button
          onClick={() => setAdding(true)}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white transition-colors"
        >
          <Plus size={13} /> {t("add_sub_task")}
        </button>
      </div>

      <div className="p-5 space-y-4 dark:bg-slate-900/50 ">

        {/* ── Progress ── */}
        {total > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <ProgressRing percent={pct} size={48} stroke={4} />
                <div>
                  <p className={`text-2xl font-black leading-none ${pct === 100 ? "text-emerald-500" : "text-gray-900 dark:text-white"}`}>
                    {pct}%
                  </p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5 font-medium">{t("complete")}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-lg font-black text-gray-900 dark:text-white">
                  {completed}<span className="text-gray-400 font-normal text-sm"> / {total}</span>
                </p>
                <p className="text-[11px] text-gray-400 dark:text-gray-500 font-medium">{t("tasks_done")}</p>
              </div>
            </div>
            <div className="relative h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
              <div
                className={`h-full bg-gradient-to-r ${barColor} rounded-full transition-all duration-700`}
                style={{ width: `${pct}%` }}
              />
            </div>
            {pct === 100 && (
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl px-3 py-2 border border-emerald-100 dark:border-emerald-900/40 font-semibold">
                <CheckCheck size={13} /> {t("all_sub_tasks_completed")}
              </div>
            )}
          </div>
        )}

        {/* ── Filter tabs ── */}
        {total > 0 && (
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl w-fit">
            {(["all", "active", "completed"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg capitalize transition-all ${
                  filter === f
                    ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                {f}
                {f !== "all" && (
                  <span className="ml-1 opacity-60">
                    ({f === "active" ? total - completed : completed})
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* ── Add input ── */}
        {adding && (
          <div className="flex items-center  gap-2 p-3.5 bg-cyan-50/60 dark:bg-slate-900/20 border border-cyan-200 dark:border-cyan-800 rounded-xl">
            <Circle size={16} className="text-cyan-300 dark:text-cyan-600 shrink-0" />
            <input
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") { setAdding(false); setNewTitle(""); }
              }}
              placeholder={t("sub_task_title_enter_to_save_esc_to_cancel")}
              className="flex-1 text-sm bg-transparent focus:outline-none text-gray-800 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-100"
            />
            <input
              type="number"
              min={0}
              value={actualSubTasksHours || ""}
              onChange={(e) => setActualSubTasksHours(Number(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") { setAdding(false); setNewTitle(""); }
              }}
              placeholder={t("hours")}
              className="w-20 text-sm focus:outline-none placeholder-gray-400 dark:placeholder-gray-100 text-gray-800 dark:text-gray-100 border-l border-cyan-200 dark:border-cyan-800 pl-2"
            />
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={handleAdd}
                className="p-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white transition-colors"
              >
                <Plus size={13} />
              </button>
              <button
                onClick={() => { setAdding(false); setNewTitle(""); setActualSubTasksHours(0); }}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {/* ── List ── */}
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => <SkeletonBlock key={i} className="h-12" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
              <ListChecks size={22} className="text-gray-300 dark:text-gray-600" />
            </div>
            <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">
              {filter === "all" ? "No sub-tasks yet" : `No ${filter} sub-tasks`}
            </p>
            {filter === "all" && (
              <button onClick={() => setAdding(true)} className="text-xs text-cyan-500 hover:underline font-semibold">
                {t("add_your_first_sub_task")}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((st) => (
              <SubTaskItem
                key={st.id}
                subtask={st}
                isToggling={togglingIds.has(st.id)}
                onToggle={handleToggle}
                onDelete={handleDelete}
                onEdit={handleEdit}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};


const RatingStars = ({ rating = 0 }: { rating: number }) => {
  return (
    <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`text-xs ${i <= rating ? "text-amber-500" : "text-gray-300"}`}>
          ★
        </span>
      ))}
      {/* <span className="ml-1 text-xs font-bold text-amber-600 dark:text-amber-400">
        {rating}/5
      </span> */}
    </div>
  );
};



const page = () => {
  const { t } = useTranslation();
  const [taskData, setTaskData] = useState<TaskItem | null>(null);
  const [taskActivity, setTaskActivity] = useState<TaskActivity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(true);
  const [timeCount, setTimeCount] = useState<number>(0)
  const [showRemarkModal, setShowRemarkModal] = useState(false);
  const [lastStartSecond, setLastStartSecond] = useState<number>(0)
  const { id } = useParams();

  const getTaskData = async (taskId: string) => {
    try {
      const result = await TaskService.getById(taskId);
      if (result.status === 200){
setTaskData(result.data.data);
      const dd = result.data.data?.lastStartedTime
     if(dd){
      const normalized = dd.endsWith("Z") ? dd : dd + "Z";

  const start = new Date(normalized).getTime();
  const now = Date.now();

  const diffSeconds = Math.floor((now - start) / 1000);

  

  setLastStartSecond(diffSeconds);
     }
      } 

    } catch (e) {
      if (axios.isAxiosError(e)) toast.error(e.response?.data?.message ?? "Failed to load task");
    } finally { setIsLoading(false); }
  };

  
  useEffect(() => {
    let id:any;
    if(taskData?.timerStatus === TimeStatus.continue){
    id = setInterval(()=> setTimeCount((prev)=> prev +1), 1000)
  }
  
    return () => {
      clearInterval(id)
    }
  }, [taskData, timeCount])
  
  

  const getTaskActivity = async (taskId: string) => {
    try {
      const result = await TaskService.getActivity(taskId);
      if (result.status === 200) {
        const raw = result.data.data;
        setTaskActivity(Array.isArray(raw) ? raw : raw ? [raw] : []);
      }
    } catch (e) {
      if (axios.isAxiosError(e)) toast.error(e.response?.data?.message ?? "Failed to load activity");
    } finally { setActivityLoading(false); }
  };

  useEffect(() => {
    if (!id) return;
    const taskId = String(id);
    getTaskData(taskId);
    getTaskActivity(taskId);
  }, []);



  const { hasPermission } = usePermissions();
  const [editingDueDate, setEditingDueDate] = useState(false);
  const [savingDueDate, setSavingDueDate] = useState(false);

  if (isLoading) return <TaskDetailSkeleton />;

  if (!taskData) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mx-auto">
            <AlertCircle size={28} className="text-gray-300 dark:text-gray-600" />
          </div>
          <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">{t("task_not_found")}</p>
        </div>
      </div>
    );
  }

  const priority = PRIORITY_CONFIG[taskData.priority];

  const handleUpdateDueDate = async (newDateValue: string) => {
    if (!taskData) return;
    setSavingDueDate(true);
    try {
      const payloadDate = newDateValue ? newDateValue : null;
      const res = await TaskService.updateDueDate(taskData.id, payloadDate);
      const updatedIso = res.data?.data?.dueDate ?? payloadDate;
      setTaskData((prev) => (prev ? { ...prev, dueDate: updatedIso } : prev));
      toast.success(payloadDate ? "Deadline updated" : "Deadline cleared");
      setEditingDueDate(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || "Failed to update deadline");
    } finally {
      setSavingDueDate(false);
    }
  };

  const isOverdue = taskData.dueDate && new Date(taskData.dueDate as string) < new Date();
  const isDueSoon = !isOverdue && taskData.dueDate && new Date(taskData.dueDate as string) < new Date(Date.now() + 86400000 * 2);
  const taskId = String(id);

  // Task completion percent from subtasks if available, else activity-based
  const taskProgressPct = (() => {
    if (taskData.completedAt) return 100;
    if (taskData.estimatedHours && taskData.actualHours) {
      return Math.min(100, Math.round((taskData.actualHours / taskData.estimatedHours) * 100));
    }
    return 0;
  })();
  const getStatusLabel = (statusName: string) => {
  // Create a mapping of status names to translation keys
  const statusMap: { [key: string]: string } = {
    'pending': 'status_pending',
    'in_progress': 'status_in_progress', 
    'completed': 'status_completed',
    'cancelled': 'status_cancelled',
    'on_hold': 'status_on_hold',
    'review': 'status_review',
    // Add more status mappings as needed
  };

  const normalizedStatus = statusName?.toLowerCase().replace(/\s+/g, '_');
  const translationKey = statusMap[normalizedStatus];
  
  // Return translation if exists, otherwise return original name
  return translationKey ? t(translationKey) : statusName;
};

const getPriorityLabel = (priorityKey: string) => {
  const priorityMap: { [key: string]: string } = {
    'high': 'priority_high',
    'medium': 'priority_medium', 
    'low': 'priority_low',
    'urgent': 'priority_urgent',
    'critical': 'priority_critical',
  };

  const normalizedPriority = priorityKey?.toLowerCase();
  const translationKey = priorityMap[normalizedPriority];
  
  return translationKey ? t(translationKey) : priorityKey;
};

console.log("taskStatus:",taskData.status.name)



  const taskProgressColor =
    taskProgressPct === 100 ? "from-emerald-400 to-emerald-500" :
      taskProgressPct >= 60 ? "from-cyan-500 to-cyan-600" :
        taskProgressPct >= 30 ? "from-amber-400 to-orange-400" :
          "from-gray-300 to-gray-400";
  const statusColor = getColorOption(taskData.status.color);
  return (
    <div className="">
      <div className=" dark:bg-transparent dark:backdrop-blur-sm   w-full mb-10">
        <div className=" max-w-[1400px] space-y-5">

          
          <div className="relative overflow-hidden rounded-2xl border-gray-200 dark:border-gray-700 ">
            
            <div className="absolute inset-0  pointer-events-none" />
            <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-cyan-100/50 to-transparent dark:from-cyan-900/20 rounded-full blur-3xl pointer-events-none" />

            <div className="relative p-6">
              
              <div className="flex items-center gap-2 mb-3  w-full">
                <div className="flex items-center justify-between gap-3 w-full">
                  {taskData.category && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1.5 rounded-full border border-gray-200 dark:border-gray-700">
                      <Layers size={11} />
                      {taskData.category?.name ?? taskData.categoryName}
                    </span>
                  )}
                  {taskData.entityType && (taskData.entityName || taskData.entityId) && (
                    taskData.entityId &&
                    (taskData.entityType === "lead" || taskData.entityType === "deal") ? (
                      <Link
                        href={`/${taskData.entityType}s/view/${taskData.entityId}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/20 px-3 py-1.5 rounded-full border border-sky-100 dark:border-sky-900/40 hover:underline"
                      >
                        <Link2 size={11} />
                        {taskData.entityType} · {taskData.entityName || `#${taskData.entityId.slice(-6)}`}
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/20 px-3 py-1.5 rounded-full border border-sky-100 dark:border-sky-900/40">
                        <Link2 size={11} />
                        {taskData.entityType}
                        {taskData.entityName ? ` · ${taskData.entityName}` : ""}
                      </span>
                    )
                  )}

                  
                  
                </div>
                <RatingStars rating={taskData.rating || 0} />
              </div>


              <div className="flex items-start justify-between gap-6">
                <div className="flex-1 min-w-0">
                  <h1 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight leading-tight mb-3">
                    {taskData.title}
                  </h1>

                 
                  <div className="flex items-center gap-2 flex-wrap">
                <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-400
                          ${statusColor.bg}
                          ${statusColor.text}
                          dark:bg-emerald-900/50
                          dark:text-emerald-400
                          dark:border-emerald-900
                        `}
                      >
                        <span className={`w-2 h-2 rounded-full animate-pulse border bg ${statusColor.text} dark:text-emerald-400`} />
                        {getStatusLabel(taskData.status?.name ?? taskData.statusName)}
                      </span>

                      <span className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold ${priority.bgClass} ${priority.colorClass}`}>
                        {priority.icon}
                        {getPriorityLabel(priority.label)}
                      </span>
                    {taskData.isRecurring && (
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-cyan-50 dark:bg-cyan-900/20 text-cyan-600 dark:text-cyan-400 border border-cyan-100 dark:border-cyan-900/40">
                        <RefreshCw size={11} />
                        {t("recurring_2")} {taskData.recurrenceType}
                      </span>
                    )}

                    {taskData.completedAt && (
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/40">
                        <CheckCircle2 size={11} />
                        {t("completed")} {formatDate(taskData.completedAt)}
                      </span>
                    )}
                    <div className="text-sm bg-green-50 dark:bg-green-900/50 px-3 py-1 rounded text-green-500 flex items-center gap-1.5">
                    <span className="">{taskData.task_id}</span><span className="cursor-pointer" onClick={()=>handleCopy(taskData.task_id)}><MdContentCopy /></span></div>
                  </div>

                  
                  {(taskData.estimatedHours || taskData.completedAt) && (
                    <div className="mt-4 max-w-md">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider flex items-center gap-1">
                          <Target size={10} />{t("task_progress")}
                        </span>
                        <span className={`text-xs font-black ${taskProgressPct === 100 ? "text-emerald-500" : "text-gray-600 dark:text-gray-300"}`}>
                          {taskProgressPct}%
                        </span>
                      </div>
                      <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full bg-linear-to-r ${taskProgressColor} rounded-full transition-all duration-700`}
                          style={{ width: `${taskProgressPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Right quick stats */}
                <div className="hidden xl:flex flex-col gap-3 shrink-0 min-w-50">
                  {taskData.dueDate && (
                    <div className={`px-4 py-3 rounded-xl border text-center ${isOverdue ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-900/40"
                      : isDueSoon ? "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-900/40"
                        : "bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700"
                      }`}>
                      <p className={`text-[10px] font-black uppercase tracking-widest mb-0.5 ${isOverdue ? "text-red-400" : isDueSoon ? "text-amber-500" : "text-gray-400"}`}>
                        {isOverdue ? `⚠ ${t("overdue")}` : isDueSoon ? `⏰ ${t("due_soon")}` : `${t("due_date")}`}
                      </p>
                      <p className={`text-sm font-black ${isOverdue ? "text-red-600 dark:text-red-400" : isDueSoon ? "text-amber-600 dark:text-amber-400" : "text-gray-800 dark:text-gray-100"}`}>
                        {formatDate(taskData.dueDate as string)}
                      </p>
                    </div>
                  )}
                  {taskData.createdBy && (
                    <div className="flex items-center gap-2.5 px-3 py-2.5 bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
                      <AvatarCircle name={`${taskData.createdBy.firstName} ${taskData.createdBy.lastName ?? ""}`} size="md" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">{t("created_by")}</p>
                        <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 truncate">{taskData.createdBy.firstName}</p>
                      </div>
                    </div>
                  )}

                </div>
              </div>
            </div>
          </div>


        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
  <StatCard
    label={t("estimated")}
    value={taskData.estimatedHours ? `${taskData.estimatedHours}h` : "—"}
    sub={t("planned_hours")}
    icon={<Timer size={18} className="text-white" />}
    accent="bg-cyan-500"
  />
  <StatCard
    label={t("actual")}
    value={taskData?.totalSeconds ? `${ConvertSecondToTime(taskData?.totalSeconds + lastStartSecond + timeCount)}` : t("not_found")}
    sub={t("hours_logged")}
    icon={<Clock size={18} className="text-white" />}
    accent="bg-blue-500"
  />
  <StatCard
    label={t("activities")}
    value={taskActivity.length || "0"}
    sub={t("events_recorded")}
    icon={<Zap size={18} className="text-white" />}
    accent="bg-amber-500"
  />
  <StatCard
    label={t("priority")}
    value={priority.label}
    sub={t("task_urgency")}
    icon={<Star size={18} className="text-white" />}
    accent="bg-rose-500"
  />
</div>

          {/* ── Main grid ── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">

            {/* Left column */}
            <div className="xl:col-span-2 space-y-5">

              {/* Description */}
              {taskData.description && (
                <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-gray-200 dark:border-gray-700  overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                      <MessageSquare size={13} className="text-slate-500 dark:text-slate-400" />
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("description_2")}</h3>
                  </div>
                  <div className="p-5">
                    <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-wrap">{taskData.description}</p>
                  </div>
                </div>
              )}

              {/* Sub-tasks */}
              {/* <ComingSoonOverlay show={true}>
              </ComingSoonOverlay> */}
              <SubTaskSection taskId={taskId} />


             
              <ActivityLog activities={taskActivity} loading={activityLoading} />
            </div>

           
            <div className="space-y-5">
              
              {taskData.tags && taskData.tags.length > 0 && (
                <div className="bg-white dark:bg-gray-700 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
                      <Tag size={13} className="text-gray-500 dark:text-gray-400" />
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("tags")}</h3>
                  </div>
                  <div className="p-5">
                    <div className="flex flex-wrap gap-2">
                      {taskData.tags.map((tag) => (
                        <span key={tag} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 hover:text-cyan-600 hover:border-cyan-200 transition-colors">
                          <Tag size={10} /> {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Assignees */}
              <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-gray-200 dark:border-gray-700  overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-sky-50 dark:bg-sky-900/20 flex items-center justify-center">
                    <User size={13} className="text-sky-500 dark:text-sky-400" />
                  </div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("assigned_to")}</h3>
                </div>
                <div className="p-4">
                  {taskData.assignedTo && taskData.assignedTo.length > 0 ? (
                    <div className="space-y-2">
                      {taskData.assignedTo.map((user) => (
                        <Link
                          key={user.id}
                          href={`/users/${user.id}`}
                          className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors group"
                        >
                          <div key={user.id} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors group">
                            <AvatarCircle name={`${user.firstName} ${user.lastName ?? ""}`} avatar={user.avatar} size="md" />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-gray-800 dark:text-gray-200 truncate">{user.firstName} {user.lastName}</p>
                              <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{user.email}</p>
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-6">
                      <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mx-auto mb-2">
                        <User size={18} className="text-gray-300 dark:text-gray-600" />
                      </div>
                      <p className="text-sm text-gray-400 dark:text-gray-500 font-medium">{t("no_assignees")}</p>
                    </div>
                  )}
                </div>
              </div>

              
              <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-cyan-50 dark:bg-cyan-900/20 flex items-center justify-center">
                    <TrendingUp size={13} className="text-cyan-500 dark:text-cyan-400" />
                  </div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("time_tracking")}</h3>
                </div>
                <div className="p-4 space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-linear-to-br from-cyan-50 to-cyan-50 dark:from-cyan-900/20 dark:to-cyan-900/10 rounded-xl p-3 text-center border border-cyan-100 dark:border-cyan-900/30">
                      <p className="text-[10px] font-black uppercase tracking-wider text-cyan-400 mb-1">{t("estimated")}</p>
                      <p className="text-2xl font-black text-cyan-700 dark:text-cyan-300">
                        {taskData.estimatedHours ?? "—"}
                        {taskData.estimatedHours && <span className="text-xs font-bold opacity-60 ml-0.5">h</span>}
                      </p>
                    </div>
                    <div className="bg-linear-to-br from-sky-50 to-blue-50 dark:from-sky-900/20 dark:to-blue-900/10 rounded-xl p-3 text-center border border-sky-100 dark:border-sky-900/30">
                      <p className="text-[10px] font-black uppercase tracking-wider text-sky-400 mb-1">{t("actual")}</p>
                      <p className="text-2xl font-black text-sky-700 dark:text-sky-300">
                        {taskData?.totalSeconds ? `${ConvertSecondToTime(taskData?.totalSeconds + lastStartSecond + timeCount) }`:  "Not Found"}
                      </p>
                    </div>
                  </div>
                  {taskData.estimatedHours ? (
                    <div>
                      <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mb-1.5">
                        <span className="font-semibold">{t("progress")}</span>
                        <span className="font-black text-gray-700 dark:text-gray-200">
                          {Math.min(100, Math.round(((taskData?.totalSeconds ? (taskData?.totalSeconds + lastStartSecond + timeCount) : 0) / (taskData.estimatedHours * 3600)) * 100))}%
                        </span>
                      </div>
                      <div className="h-2.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-linear-to-br from-cyan-400 to-cyan-600 rounded-full transition-all"
                          style={{ width: `${Math.min(100, ((taskData?.totalSeconds ? (taskData?.totalSeconds + lastStartSecond + timeCount) : 0) / (taskData.estimatedHours*3600)) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400 dark:text-gray-300 text-center font-medium">{t("no_estimate_set")}</p>
                  )}
                </div>
              </div>

              {/* Recurrence */}
              {taskData.isRecurring && (
                <div className="bg-white dark:bg-gray-700 rounded-2xl border border-gray-200 dark:border-gray-700  overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-cyan-50 dark:bg-cyan-900/20 flex items-center justify-center">
                      <RefreshCw size={13} className="text-cyan-500 dark:text-cyan-400" />
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("recurrence")}</h3>
                  </div>
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
                      <span className="text-xs text-gray-500 dark:text-gray-400 font-semibold">{t("frequency")}</span>
                      <span className="text-xs font-black capitalize text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-900/20 px-2.5 py-1 rounded-lg">{taskData.recurrenceType}</span>
                    </div>
                    {taskData.recurrenceEndsAt && (
                      <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
                        <span className="text-xs text-gray-500 dark:text-gray-400 font-semibold">{t("ends_on")}</span>
                        <span className="text-xs font-black text-gray-700 dark:text-gray-200">{formatDate(taskData.recurrenceEndsAt)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* Details */}
              <div className="bg-white dark:bg-slate-900/50 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
                    <Layers size={13} className="text-gray-500 dark:text-gray-400" />
                  </div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("details")}</h3>
                </div>
                <div className="p-5">
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/60">
                    <MetaRow icon={<Calendar size={11} />} label={t("due_date")}>
                      {editingDueDate && hasPermission(PERMISSIONS.updateTask) ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            autoFocus
                            disabled={savingDueDate}
                            defaultValue={taskData.dueDate ? new Date(taskData.dueDate as string).toISOString().slice(0, 10) : ""}
                            onChange={(e) => handleUpdateDueDate(e.target.value)}
                            onBlur={() => setEditingDueDate(false)}
                            className="h-7 rounded-md border border-cyan-400 bg-white dark:bg-slate-800 px-2 text-xs text-gray-800 dark:text-gray-100 outline-none"
                          />
                          {taskData.dueDate && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleUpdateDueDate("");
                              }}
                              className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          {taskData.dueDate ? (
                            <span className={`font-semibold ${isOverdue ? "text-red-600 dark:text-red-400" : isDueSoon ? "text-amber-600 dark:text-amber-400" : ""}`}>
                              {formatDate(taskData.dueDate as string)}
                              {isOverdue && <span className="ml-2 text-[10px] font-black text-red-500 bg-red-50 dark:bg-red-900/20 px-1.5 py-0.5 rounded-md">{t("overdue")}</span>}
                              {!isOverdue && isDueSoon && <span className="ml-2 text-[10px] font-black text-amber-500 bg-amber-50 dark:bg-amber-900/20 px-1.5 py-0.5 rounded-md">SOON</span>}
                            </span>
                          ) : <span className="text-gray-400">—</span>}
                          {hasPermission(PERMISSIONS.updateTask) && (
                            <button
                              type="button"
                              onClick={() => setEditingDueDate(true)}
                              className="text-[11px] font-semibold text-cyan-600 hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      )}
                    </MetaRow>
                    <MetaRow icon={<Calendar size={11} />} label={t("start_date")}>
                      {taskData.startDate ? <span className="font-semibold">{formatDate(taskData.startDate as string)}</span> : <span className="text-gray-400">—</span>}
                    </MetaRow>
                    <MetaRow icon={<Clock size={11} />} label={t("hours_2")}>
                      {taskData.estimatedHours
                        ? <span className="font-semibold">{taskData.estimatedHours}{t("h_estimated")}{taskData.actualHours ? ` · ${taskData.actualHours}h actual` : ""}</span>
                        : <span className="text-gray-400">—</span>}
                    </MetaRow>
                    {taskData.entityType && (
                      <MetaRow icon={<Building2 size={11} />} label={t("linked_to")}>
                        {taskData.entityId &&
                        (taskData.entityType === "lead" || taskData.entityType === "deal") ? (
                          <Link
                            href={`/${taskData.entityType}s/view/${taskData.entityId}`}
                            className="capitalize font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                          >
                            {taskData.entityType}
                            {taskData.entityName
                              ? ` · ${taskData.entityName}`
                              : ` · #${taskData.entityId.slice(-6)}`}
                          </Link>
                        ) : (
                          <span className="capitalize font-semibold">
                            {taskData.entityType}
                            {taskData.entityName ? ` · ${taskData.entityName}` : ""}
                          </span>
                        )}
                      </MetaRow>
                    )}
                    <MetaRow icon={<User size={11} />} label={t("created_by")}>
                      {taskData.createdBy ? (
                        <div className="flex items-center gap-2">
                          <AvatarCircle name={`${taskData.createdBy.firstName} ${taskData.createdBy.lastName ?? ""}`} />
                          <span className="font-semibold">{taskData.createdBy.firstName} {taskData.createdBy.lastName}</span>
                        </div>
                      ) : <span className="text-gray-400">—</span>}
                    </MetaRow>
                    <MetaRow icon={<Clock size={11} />} label={t("created")}>
                      <span className="font-semibold">{formatDateTime(taskData.createdAt)}</span>
                    </MetaRow>
                    <MetaRow icon={<Clock size={11} />} label={t("updated")}>
                      <span className="font-semibold">{formatDateTime(taskData.updatedAt)}</span>
                    </MetaRow>
                  </div>
                </div>
              </div>

              {/* {Final Rating detail} */}
              <div className="bg-white dark:border-slate-700 rounded-2xl border border-gray-200 dark:bg-slate-900/50 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center">
                    <Star size={13} className="text-amber-500 dark:text-amber-400" />
                  </div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("final_rating")}</h3>
                  <div className="ml-auto flex items-center gap-2">
                    {/* {actual days and hours} */}
                    <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/40">
                      <Clock size={10} className="text-blue-500 dark:text-blue-400" />
                      <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                        {taskData.actual_days ? `${taskData.actual_days}d` : "—"}
                      </span>
                      <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                        {taskData.actual_hours ? `${taskData.actual_hours}h` : "—"}
                      </span>

                    </div>
                  </div>
                </div>
                <div className="p-4">
                  {taskData.rating ? (
                    <RatingStars rating={taskData.rating} />
                  ) : (
                    <p className="text-xs text-gray-400 dark:text-gray-500 text-center font-medium">{t("no_rating_given")}</p>
                  )}
                </div>
                {/* remark message task.remark */}
                <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-700">
                  {taskData.remark ? (
                    <p className="px-3 text-sm text-cyan-900 dark:text-white bg-cyan-100 dark:bg-cyan-800 p-3 rounded-2xl">
                      {taskData.remark.split("\n").map((line, i) => (
                        <span key={i} className="flex items-start gap-2 mb-1">
                          <span className="text-cyan-600 dark:text-cyan-300 leading-5 mt-[2px]">•</span>
                          <span className="leading-5">{line}</span>
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="px-3 text-sm text-cyan-900 dark:text-white bg-cyan-100 dark:bg-cyan-800 p-2 rounded rounded-full text-center">
                      {t("no_remarks_available")}
                    </p>
                  )}
                </div>

                {/* {rate by } */}
                <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-700"    >
                  {taskData.ratedBy ? (
                    <div className="flex items-center justify-center gap-2">
                      <AvatarCircle name={`${taskData.ratedBy.firstName} ${taskData.ratedBy.lastName ?? ""}`} size="sm" />
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                        {t("rated_by")} {taskData.ratedBy.firstName} {taskData.ratedBy.lastName}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 dark:text-gray-500 text-center font-medium">
                      {t("no_rater_information")}
                    </p>
                  )}

                </div>
              </div>

              {/* Attachments */}
              {taskData.attachments && taskData.attachments.length > 0 && (
                <div className="bg-white dark:bg-gray-700 rounded-2xl border border-gray-200 dark:border-gray-700  overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-teal-50 dark:bg-teal-900/20 flex items-center justify-center">
                        <Paperclip size={13} className="text-teal-500 dark:text-teal-400" />
                      </div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t("attachments")}</h3>
                    </div>
                    <span className="text-xs bg-gray-100 dark:bg-gray-800 text-gray-500 px-2 py-0.5 rounded-full font-bold">{taskData.attachments.length}</span>
                  </div>
                  <div className="p-4 space-y-2">
                    {taskData.attachments.map((att, i) => (
                      <a key={i} href={att} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2.5 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 hover:bg-teal-50 dark:hover:bg-teal-900/20 border border-gray-100 dark:border-gray-700 hover:border-teal-200 dark:hover:border-teal-800 transition-all group">
                        <div className="w-8 h-8 rounded-lg bg-teal-100 dark:bg-teal-900/30 flex items-center justify-center shrink-0">
                          <Paperclip size={13} className="text-teal-500 dark:text-teal-400" />
                        </div>
                        <span className="text-xs text-gray-600 dark:text-gray-300 truncate flex-1 group-hover:text-teal-600 dark:group-hover:text-teal-400 font-medium">{att.split("/").pop()}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </div>
         
          {(
            <RemarkModal
              taskId={taskId}
            // onClose={()=>{setShowRemarkModal(false)}}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default page;
