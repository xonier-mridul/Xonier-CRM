"use client";
import { CategoryBoardProps, PendingDrop, TaskItem } from "@/src/types/task/task.types";
import { useCallback, useEffect, useRef, useState } from "react";
import MarkFinalModal, { MarkFinalPayload } from "./Marrkfinalmodal";
import { toast } from "react-toastify";
import { getColorOption } from "./createStatusModal";
import BoardCard from "./BoardCard";
import { useTranslation } from "react-i18next";
import { AlertCircle, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Folder, Inbox } from "lucide-react";

const DEPT_AVATAR_TONES = [
  "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300",
];

function getDeptInitials(firstName?: string, lastName?: string): string {
  const f = firstName?.trim().replace(/[^a-zA-Z0-9]/g, "") || "";
  const l = lastName?.trim().replace(/[^a-zA-Z0-9]/g, "") || "";
  if (f && l) return (f[0] + l[0]).toUpperCase();
  if (f) return f.slice(0, 2).toUpperCase();
  return "U";
}

// Tunables
const DRAG_ACTIVATE_DELAY = 80; // ms cursor must dwell in a column before it's "active"
const SCROLL_EDGE_THRESHOLD = 180; // px from edge where auto-scroll kicks in
const SCROLL_MAX_SPEED = 32; // px per frame at the very edge (fast)
const SCROLL_MIN_SPEED = 4;
const DEFAULT_COLUMN_LIMIT = 12;
const LOAD_MORE_STEP = 20;

function CategoryBoard({
  categoryId,
  categoryName,
  categoryColor,
  categoryIcon,
  tasks,
  statuses,
  isCollapsed = false,
  onToggleCollapse,
  hideEmptyColumns = false,
  canEdit,
  canRemark,
  canDelete,
  canViewTimer,
  canStartTimer,
  canPauseTimer,
  canResumeTimer,
  canStopTimer,
  canChangeStatus,
  canMarkFinal,
  deleting,
  taskTimerMap,
  activeTimerTaskId,
  liveElapsedSeconds,
  onEdit,
  onDelete,
  onStatusChange,
  onRemark,
  onTimer,
  onStop,
}: CategoryBoardProps) {
  const { t } = useTranslation();
  const boardRef = useRef<HTMLDivElement>(null);

  // --- Auto-scroll (rAF based, smooth, eased, window-driven) ---
  const scrollAnimationRef = useRef<number | null>(null);
  const scrollDirectionRef = useRef<0 | 1 | -1>(0);
  const scrollSpeedRef = useRef(0);
  const isDraggingRef = useRef(false);

  // --- Drag state ---
  const [dragOverStatusId, setDragOverStatusId] = useState<string | null>(null);
  const dragTaskRef = useRef<TaskItem | null>(null);
  const dragCounterRef = useRef<Record<string, number>>({});
  const dragActivateTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const columnRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const updateScrollHints = useCallback(() => {
    const el = boardRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    if (isCollapsed) return;
    const raf = requestAnimationFrame(updateScrollHints);
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(updateScrollHints);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [isCollapsed, hideEmptyColumns, statuses.length, tasks.length, updateScrollHints]);

  const scrollBoardBy = (delta: number) => {
    boardRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const scrollToStatusColumn = (statusId: string) => {
    if (isCollapsed && onToggleCollapse) {
      onToggleCollapse();
      setTimeout(() => {
        columnRefs.current[statusId]?.scrollIntoView({
          behavior: "smooth",
          inline: "center",
          block: "nearest",
        });
      }, 120);
      return;
    }
    columnRefs.current[statusId]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  };

  // ---------------- Auto scroll engine (rAF) ----------------
  const tickScroll = () => {
    const container = boardRef.current;
    if (container && scrollDirectionRef.current !== 0 && isDraggingRef.current) {
      container.scrollLeft += scrollDirectionRef.current * scrollSpeedRef.current;
      scrollAnimationRef.current = requestAnimationFrame(tickScroll);
    } else {
      scrollAnimationRef.current = null;
    }
  };

  const startAutoScroll = (direction: 1 | -1, speed: number) => {
    scrollDirectionRef.current = direction;
    scrollSpeedRef.current = speed;
    if (!scrollAnimationRef.current) {
      scrollAnimationRef.current = requestAnimationFrame(tickScroll);
    }
  };

  const stopAutoScroll = () => {
    scrollDirectionRef.current = 0;
    scrollSpeedRef.current = 0;
    if (scrollAnimationRef.current) {
      cancelAnimationFrame(scrollAnimationRef.current);
      scrollAnimationRef.current = null;
    }
  };

  // Eased speed curve: quadratic ramp feels smoother & reaches top speed faster near edge
  const computeScrollFromClientX = (clientX: number) => {
    const container = boardRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();

    if (clientX < rect.left + SCROLL_EDGE_THRESHOLD) {
      const raw = Math.min(1, (rect.left + SCROLL_EDGE_THRESHOLD - clientX) / SCROLL_EDGE_THRESHOLD);
      const intensity = raw * raw; // ease-in quadratic
      const speed = SCROLL_MIN_SPEED + intensity * (SCROLL_MAX_SPEED - SCROLL_MIN_SPEED);
      startAutoScroll(-1, speed);
    } else if (clientX > rect.right - SCROLL_EDGE_THRESHOLD) {
      const raw = Math.min(1, (clientX - (rect.right - SCROLL_EDGE_THRESHOLD)) / SCROLL_EDGE_THRESHOLD);
      const intensity = raw * raw;
      const speed = SCROLL_MIN_SPEED + intensity * (SCROLL_MAX_SPEED - SCROLL_MIN_SPEED);
      startAutoScroll(1, speed);
    } else {
      stopAutoScroll();
    }
  };
   const resetDragState = () => {
    dragCounterRef.current = {};
    if (dragActivateTimeoutRef.current) {
      clearTimeout(dragActivateTimeoutRef.current);
      dragActivateTimeoutRef.current = null;
    }
    setDragOverStatusId(null);
  };

  // ---------------- Global drag tracking ----------------
  // This keeps auto-scroll + drag alive even when the cursor moves over
  // elements outside this board (sidebar, other page sections, nav links, etc.)
  useEffect(() => {
    const handleWindowDragOver = (e: DragEvent) => {
      if (!isDraggingRef.current) return;
      e.preventDefault(); // keep drag alive / allow continued dragover anywhere
      computeScrollFromClientX(e.clientX);
    };

    const handleWindowDrop = () => {
      stopAutoScroll();
      isDraggingRef.current = false;
    };

    const handleWindowDragEnd = () => {
      stopAutoScroll();
      isDraggingRef.current = false;
      resetDragState();
      dragTaskRef.current = null;
    };

    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("drop", handleWindowDrop);
    window.addEventListener("dragend", handleWindowDragEnd);

    return () => {
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("drop", handleWindowDrop);
      window.removeEventListener("dragend", handleWindowDragEnd);
      stopAutoScroll();
      if (dragActivateTimeoutRef.current) clearTimeout(dragActivateTimeoutRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDragStart = (e: React.DragEvent, task: TaskItem) => {
    dragTaskRef.current = task;
    isDraggingRef.current = true;
    e.dataTransfer.effectAllowed = "move";
    const el = e.currentTarget as HTMLElement;
    setTimeout(() => { el.style.opacity = "0.5"; }, 0);
    e.currentTarget.addEventListener("dragend", () => { el.style.opacity = "1"; }, { once: true });
  };

  // ---------------- Column enter/leave with dwell-based activation ----------------
  const handleDragEnter = (e: React.DragEvent, statusId: string) => {
    e.preventDefault();
    dragCounterRef.current[statusId] = (dragCounterRef.current[statusId] || 0) + 1;

    if (dragActivateTimeoutRef.current) clearTimeout(dragActivateTimeoutRef.current);
    dragActivateTimeoutRef.current = setTimeout(() => {
      if ((dragCounterRef.current[statusId] || 0) > 0) {
        setDragOverStatusId(statusId);
      }
    }, DRAG_ACTIVATE_DELAY);
  };

  const handleDragOverColumn = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDragLeaveColumn = (e: React.DragEvent, statusId: string) => {
    dragCounterRef.current[statusId] = Math.max(0, (dragCounterRef.current[statusId] || 0) - 1);

    if (dragCounterRef.current[statusId] === 0) {
      if (dragActivateTimeoutRef.current) {
        clearTimeout(dragActivateTimeoutRef.current);
        dragActivateTimeoutRef.current = null;
      }
      setDragOverStatusId((prev) => (prev === statusId ? null : prev));
    }
  };

 

  const handleDrop = (e: React.DragEvent, targetStatusId: string) => {
    e.preventDefault();
    e.stopPropagation();
    stopAutoScroll();
    isDraggingRef.current = false;

    const task = dragTaskRef.current;
    dragTaskRef.current = null;

    const wasActivated = dragOverStatusId === targetStatusId;
    resetDragState();

    if (!task || !wasActivated) return;
    if (task.status.id === targetStatusId) return;

    const targetStatus = statuses.find((s) => s.id === targetStatusId);
    if (!targetStatus) return;

    if (targetStatus.isFinal) {
      if (!canMarkFinal) { toast.error("You don't have permission to mark tasks as final."); return; }
      setPendingDrop({ task, targetStatus, categoryId });
      return;
    }
    if (!canChangeStatus) { toast.error("No permission to change status."); return; }
    onStatusChange(task.id, { status: targetStatusId, category: categoryId });
  };

  const handleFinalConfirm = async (payload: MarkFinalPayload) => {
    if (!pendingDrop) return;
    const { task, targetStatus } = pendingDrop;
    setPendingDrop(null);
    await onStatusChange(task.id, {
      status: targetStatus.id,
      category: categoryId,
      remark: payload.remark,
      rating: payload.feedbackStars,
      actual_hours: payload.actualHours,
      actual_days: payload.actualDays,
    });
  };

  const handleDragEnd = (e: React.DragEvent<HTMLDivElement>) => {
    stopAutoScroll();
    isDraggingRef.current = false;
    resetDragState();
    dragTaskRef.current = null;
  };

  const isCategoryEmoji = categoryIcon && categoryIcon !== "❓" && categoryIcon !== "?";

  const displayedStatuses = hideEmptyColumns
    ? statuses.filter((s) => tasks.some((tk) => tk?.status?.id === s.id))
    : statuses;

  // Department dashboard metrics: completion %, overdue count, unique assignees, status segments
  const nowStart = new Date();
  nowStart.setHours(0, 0, 0, 0);
  const finalStatusIds = new Set(statuses.filter((s) => s.isFinal).map((s) => s.id));
  const completedCount = tasks.filter(
    (tk) => tk.status?.isFinal || (tk.status?.id && finalStatusIds.has(tk.status.id))
  ).length;
  const completionPct = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  const deptOverdueCount = tasks.filter((tk) => {
    if (!tk.dueDate || tk.status?.isFinal || (tk.status?.id && finalStatusIds.has(tk.status.id))) {
      return false;
    }
    const d = new Date(tk.dueDate);
    return !Number.isNaN(d.getTime()) && d.getTime() < nowStart.getTime();
  }).length;

  const uniqueAssigneesMap = new Map<string, { id: string; firstName: string; lastName?: string }>();
  tasks.forEach((tk) => {
    tk.assignedTo?.forEach((u) => {
      if (u?.id && !uniqueAssigneesMap.has(u.id)) {
        uniqueAssigneesMap.set(u.id, { id: u.id, firstName: u.firstName, lastName: u.lastName });
      }
    });
  });
  const deptAssignees = Array.from(uniqueAssigneesMap.values());

  const statusSegments = statuses.map((s) => {
    const count = tasks.filter((tk) => tk?.status?.id === s.id).length;
    const pct = tasks.length ? Math.round((count / tasks.length) * 100) : 0;
    const color = s.isFinal
      ? "#10b981"
      : s.color && s.color.toLowerCase() !== "#ffffff"
        ? s.color
        : "#01728e";
    return { status: s, count, pct, color };
  });

  return (
    <>
      <div className="relative rounded-2xl border border-slate-200/75 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/40 p-3 sm:p-4 transition-all duration-200">
        {/* Sticky Collapsible Dashboard-style Department Header */}
        <div
          className={`flex flex-wrap lg:flex-nowrap items-center justify-between gap-4 sticky top-0 z-30 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
            isCollapsed ? "mb-0" : "mb-4"
          }`}
        >
          {/* Left: Collapse + Dept Name + Completion % + Overdue + Assignee Stack */}
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <button
              type="button"
              onClick={onToggleCollapse}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group/hdr"
            >
              <span className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-400 group-hover/hdr:text-slate-700 dark:group-hover/hdr:text-slate-200 group-hover/hdr:bg-slate-100 dark:group-hover/hdr:bg-slate-800 transition-colors shrink-0">
                {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              </span>
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center text-sm shrink-0"
                style={{
                  backgroundColor: categoryColor ? `${categoryColor}15` : "rgba(100, 116, 139, 0.1)",
                  color: categoryColor || "#01728e",
                  border: `1px solid ${categoryColor ? `${categoryColor}30` : "rgba(100, 116, 139, 0.2)"}`,
                }}
              >
                {isCategoryEmoji ? categoryIcon : <Folder size={15} />}
              </span>
              <h2 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 tracking-tight truncate">
                {categoryName}
              </h2>
            </button>

            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 tabular-nums shrink-0">
              {tasks.length} {tasks.length !== 1 ? t("tasks") : t("task")}
            </span>

            {/* Department Completion % */}
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 tabular-nums shrink-0">
              <CheckCircle2 size={11} className="text-emerald-500" />
              {completionPct}% done
            </span>

            {/* Overdue Count */}
            {deptOverdueCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-rose-50/90 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 tabular-nums shrink-0">
                <AlertCircle size={11} className="text-rose-500" />
                {deptOverdueCount} overdue
              </span>
            )}

            {/* Assignee Avatars Stack */}
            {deptAssignees.length > 0 && (
              <div className="flex items-center -space-x-1.5 pl-1 shrink-0">
                {deptAssignees.slice(0, 4).map((u, idx) => {
                  const fullName = `${u.firstName ?? ""} ${u.lastName && u.lastName !== "-" ? u.lastName : ""}`.trim() || "Member";
                  return (
                    <span
                      key={u.id}
                      title={fullName}
                      className={`w-6 h-6 rounded-full border-2 border-white dark:border-slate-900 flex items-center justify-center text-[9px] font-semibold ${
                        DEPT_AVATAR_TONES[idx % DEPT_AVATAR_TONES.length]
                      }`}
                    >
                      {getDeptInitials(u.firstName, u.lastName)}
                    </span>
                  );
                })}
                {deptAssignees.length > 4 && (
                  <span
                    title={`${deptAssignees.length - 4} more assignees`}
                    className="w-6 h-6 rounded-full border-2 border-white dark:border-slate-900 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[9px] font-medium"
                  >
                    +{deptAssignees.length - 4}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right: Segmented Color-Coded Progress Bar with Hover Breakdown */}
          <div className="relative group/bar flex items-center gap-3 w-full lg:w-auto lg:min-w-[260px] lg:max-w-[360px] shrink-0">
            <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex gap-[1px] p-[1px] border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
              {statusSegments.map(({ status, count, color }) => {
                if (count === 0 || tasks.length === 0) return null;
                const widthPct = (count / tasks.length) * 100;
                return (
                  <div
                    key={status.id}
                    onClick={() => scrollToStatusColumn(status.id)}
                    style={{ width: `${widthPct}%`, backgroundColor: color }}
                    className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300 hover:opacity-80"
                    title={`${status.name}: ${count} (${Math.round(widthPct)}%)`}
                  />
                );
              })}
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {completedCount}/{tasks.length}
            </span>

            {/* Hover Breakdown Popover */}
            <div className="invisible opacity-0 group-hover/bar:visible group-hover/bar:opacity-100 transition-all duration-150 absolute right-0 top-full mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2.5 z-50">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span>Status breakdown</span>
                <span className="tabular-nums">{tasks.length} total</span>
              </div>
              <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar">
                {statusSegments.map(({ status, count, pct, color }) => (
                  <button
                    key={status.id}
                    type="button"
                    onClick={() => scrollToStatusColumn(status.id)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-left text-xs transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate text-slate-700 dark:text-slate-200 font-normal">
                        {status.name}
                      </span>
                    </span>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                      {count} <span className="text-slate-400">({pct}%)</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Board Columns Scroll Area with Horizontal Scroll Hints */}
        {!isCollapsed && (
          <div className="relative group/board">
            {/* Left Scroll Fade & Arrow */}
            {canScrollLeft && (
              <>
                <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white/95 dark:from-slate-900/95 to-transparent z-20 rounded-l-xl" />
                <button
                  type="button"
                  onClick={() => scrollBoardBy(-320)}
                  aria-label="Scroll columns left"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 z-25 w-8 h-8 rounded-full bg-white/95 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#01728e] hover:border-[#01728e]/50 transition-all cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
              </>
            )}

            {/* Right Scroll Fade & Arrow */}
            {canScrollRight && (
              <>
                <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-white/95 dark:from-slate-900/95 to-transparent z-20 rounded-r-xl" />
                <button
                  type="button"
                  onClick={() => scrollBoardBy(320)}
                  aria-label="Scroll columns right"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 z-25 w-8 h-8 rounded-full bg-white/95 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#01728e] hover:border-[#01728e]/50 transition-all cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
              </>
            )}

            <div
              ref={boardRef}
              onScroll={updateScrollHints}
              className="flex gap-3.5 overflow-x-auto pb-3 custom-scrollbar items-start scroll-smooth"
              onDrop={() => { stopAutoScroll(); isDraggingRef.current = false; }}
            >
              {displayedStatuses.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-10 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-slate-400">
                  <Inbox className="w-7 h-7 mb-2 opacity-50" />
                  <p className="text-xs font-medium">
                    {hideEmptyColumns && statuses.length > 0
                      ? "All columns are empty in this department."
                      : t("no_statuses_for_this_category")}
                  </p>
                </div>
              ) : (
                displayedStatuses.map((status) => {
                  const columnTasks = tasks.filter((tk) => tk?.status?.id === status.id);
                  const isDragOver = dragOverStatusId === status.id;
                  const isFinal = status.isFinal;
                  const dotColor = isFinal
                    ? "#10b981"
                    : status.color && status.color.toLowerCase() !== "#ffffff"
                      ? status.color
                      : "#01728e";
                  const colSharePct = tasks.length
                    ? Math.round((columnTasks.length / tasks.length) * 100)
                    : 0;

                  // Collapse empty columns into a narrow vertical strip (unless dragged over)
                  if (columnTasks.length === 0 && !isDragOver) {
                    return (
                      <div
                        key={status.id}
                        ref={(el) => {
                          columnRefs.current[status.id] = el;
                        }}
                        onDragEnter={(e) => handleDragEnter(e, status.id)}
                        onDragOver={handleDragOverColumn}
                        onDragLeave={(e) => handleDragLeaveColumn(e, status.id)}
                        onDrop={(e) => handleDrop(e, status.id)}
                        title={`${status.name} (0)`}
                        className="w-12 min-w-[48px] h-[220px] flex flex-col items-center justify-between py-3 px-1.5 rounded-2xl border border-dashed border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-150 shrink-0"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span
                          className="text-[11px] font-medium tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap select-none"
                          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                        >
                          {status.name}
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-500 tabular-nums">
                          0
                        </span>
                      </div>
                    );
                  }

                  const visibleLimit = visibleCounts[status.id] ?? DEFAULT_COLUMN_LIMIT;
                  const visibleTasks = columnTasks.slice(0, visibleLimit);
                  const remainingCount = columnTasks.length - visibleTasks.length;

                  return (
                    <div
                      key={status.id}
                      ref={(el) => {
                        columnRefs.current[status.id] = el;
                      }}
                      className={`flex flex-col rounded-2xl transition-all duration-150 ease-out min-w-[280px] max-w-[310px] flex-shrink-0 p-2.5 max-h-[520px] ${
                        isDragOver
                          ? "border-2 border-dashed border-cyan-500 bg-cyan-50/50 dark:bg-cyan-950/30 ring-4 ring-cyan-500/15 shadow-sm"
                          : "border border-slate-200/80 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/50"
                      }`}
                      onDragEnter={(e) => handleDragEnter(e, status.id)}
                      onDragOver={handleDragOverColumn}
                      onDragLeave={(e) => handleDragLeaveColumn(e, status.id)}
                      onDrop={(e) => handleDrop(e, status.id)}
                    >
                      {/* Scrolling container: header sits directly inside and sticks to top-0 */}
                      <div className="flex-1 overflow-y-auto min-h-[140px] max-h-[490px] custom-scrollbar px-0.5">
                        {/* Sticky Column Header with Share % + Progress Bar + Drag WIP Preview */}
                        <div className="sticky top-0 z-20 px-3 pt-2.5 pb-2 mb-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] bg-white dark:bg-slate-800 overflow-hidden">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {isFinal ? (
                                <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                              ) : (
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-slate-100 dark:ring-slate-700"
                                  style={{ backgroundColor: dotColor }}
                                />
                              )}
                              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100 capitalize truncate tracking-tight">
                                {status.name}
                              </h3>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {isDragOver ? (
                                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/60 text-cyan-700 dark:text-cyan-300 tabular-nums animate-pulse">
                                  {columnTasks.length} → {columnTasks.length + 1}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded-full tabular-nums">
                                  {columnTasks.length}{" "}
                                  <span className="text-slate-400 dark:text-slate-400 font-normal">
                                    ({colSharePct}%)
                                  </span>
                                </span>
                              )}
                              {isFinal && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 shrink-0">
                                  <Check size={9} strokeWidth={2.5} />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Column Progress Bar relative to department */}
                          <div className="mt-2 h-1 w-full rounded-full bg-slate-100 dark:bg-slate-700/70 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.max(columnTasks.length > 0 ? 4 : 0, colSharePct)}%`,
                                backgroundColor: dotColor,
                              }}
                            />
                          </div>
                        </div>

                        {/* Task List */}
                        <div className="space-y-2.5 pb-1">
                          {columnTasks.length === 0 ? (
                            <div
                              className={`flex flex-col items-center justify-center py-8 rounded-xl border border-dashed transition-colors duration-150 ${
                                isDragOver
                                  ? "border-cyan-500 bg-cyan-50/70 dark:bg-cyan-900/50"
                                  : "border-slate-200 dark:border-slate-700/60"
                              }`}
                            >
                              <Inbox className="w-5 h-5 mb-1 text-cyan-500/70" />
                              <p className="text-[11px] text-cyan-700 dark:text-cyan-300 font-medium">
                                {isDragOver ? `Drop to move to ${status.name}` : t("no_task")}
                              </p>
                            </div>
                          ) : (
                            visibleTasks.map((task) => (
                              <BoardCard
                                key={task.id}
                                task={task}
                                handleDragEnd={handleDragEnd}
                                canEdit={canEdit}
                                canRemark={canRemark}
                                canDelete={canDelete}
                                canViewTimer={canViewTimer}
                                canStartTimer={canStartTimer}
                                canPauseTimer={canPauseTimer}
                                canResumeTimer={canResumeTimer}
                                canStopTimer={canStopTimer}
                                deleting={deleting}
                                taskTimerMap={taskTimerMap}
                                activeTimerTaskId={activeTimerTaskId}
                                liveElapsedSeconds={liveElapsedSeconds}
                                onEdit={onEdit}
                                onDelete={onDelete}
                                onDragStart={handleDragStart}
                                onRemark={onRemark}
                                onTimer={onTimer}
                                onStop={onStop}
                              />
                            ))
                          )}

                          {/* Column Load More Controls */}
                          {remainingCount > 0 && (
                            <div className="pt-1 flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleCounts((prev) => ({
                                    ...prev,
                                    [status.id]: visibleLimit + LOAD_MORE_STEP,
                                  }))
                                }
                                className="flex-1 py-2 px-3 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-[#01728e]/50 hover:text-[#01728e] dark:hover:text-cyan-300 transition-colors cursor-pointer"
                              >
                                Show {Math.min(LOAD_MORE_STEP, remainingCount)} more ({remainingCount} left)
                              </button>
                              {remainingCount > LOAD_MORE_STEP && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVisibleCounts((prev) => ({
                                      ...prev,
                                      [status.id]: columnTasks.length,
                                    }))
                                  }
                                  className="py-2 px-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                  title="Show all tasks in this column"
                                >
                                  All
                                </button>
                              )}
                            </div>
                          )}

                          {columnTasks.length > 0 && isDragOver && (
                            <div className="flex items-center justify-center py-3 rounded-xl border-2 border-dashed border-cyan-500 dark:border-cyan-400 bg-cyan-50/70 dark:bg-cyan-950/30">
                              <p className="text-xs text-cyan-700 dark:text-cyan-300 font-medium">
                                Drop to move to {status.name}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {pendingDrop && (
        <MarkFinalModal
          taskTitle={pendingDrop.task.title}
          statusName={pendingDrop.targetStatus.name}
          statusColor={pendingDrop.targetStatus.color ?? "#22c55e"}
          onConfirm={handleFinalConfirm}
          onCancel={() => setPendingDrop(null)}
        />
      )}
    </>
  );
}

export default CategoryBoard;