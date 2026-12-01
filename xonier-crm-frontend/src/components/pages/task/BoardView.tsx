"use client";
import { useEffect, useMemo, useState } from "react";
import { BoardViewProps } from "@/src/types/task/task.types";
import CategoryBoard from "./CategoryBoard";
import { useTranslation } from "react-i18next";
import { ChevronsDownUp, ChevronsUpDown, Eye, EyeOff, Inbox, Layers } from "lucide-react";

const COLLAPSE_STORAGE_KEY = "xonier_task_board_collapsed_cats";
const HIDE_EMPTY_STORAGE_KEY = "xonier_task_board_hide_empty";

export default function BoardView({
  tasks,
  statusOptions,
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
  isLoading,
  skeletonlength,
  taskTimerMap,
  activeTimerTaskId,
  liveElapsedSeconds,
  onEdit,
  onDelete,
  onStatusChange,
  onRemark,
  onTimer,
  onStop,
}: BoardViewProps) {
  const { t } = useTranslation();
  const [selectedDeptId, setSelectedDeptId] = useState<string>("all");
  const [hideEmptyColumns, setHideEmptyColumns] = useState<boolean>(false);
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const categories = useMemo(() => {
    const categoriesMap = new Map<
      string,
      { id: string; name: string; color: string; icon: string; count: number }
    >();
    tasks.forEach((task) => {
      if (task.category) {
        const existing = categoriesMap.get(task.category.id);
        if (existing) {
          existing.count += 1;
        } else {
          categoriesMap.set(task.category.id, {
            id: task.category.id,
            name: task.category.name,
            color: task.category.color ?? "#01728e",
            icon: task.category.icon ?? "",
            count: 1,
          });
        }
      }
    });
    return Array.from(categoriesMap.values());
  }, [tasks]);

  // Load persisted collapse & hide-empty preferences
  useEffect(() => {
    try {
      const savedHide = localStorage.getItem(HIDE_EMPTY_STORAGE_KEY);
      if (savedHide !== null) setHideEmptyColumns(savedHide === "true");
      const savedCollapsed = localStorage.getItem(COLLAPSE_STORAGE_KEY);
      if (savedCollapsed) {
        setCollapsedMap(JSON.parse(savedCollapsed));
        setPrefsLoaded(true);
        return;
      }
    } catch {
      // ignore storage errors
    }
    setPrefsLoaded(true);
  }, []);

  // Keep the board in accordion mode: normalize old multi-open preferences to one open department.
  useEffect(() => {
    if (!prefsLoaded || categories.length === 0) return;
    setCollapsedMap((prev) => {
      const hasSavedPreference = Object.keys(prev).length > 0;
      const firstOpen = hasSavedPreference
        ? categories.find((cat) => prev[cat.id] === false)?.id
        : categories[0]?.id;
      const next: Record<string, boolean> = {};
      categories.forEach((cat) => {
        next[cat.id] = cat.id !== firstOpen;
      });
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [prefsLoaded, categories]);

  const persistCollapsed = (next: Record<string, boolean>) => {
    setCollapsedMap(next);
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const toggleCategoryCollapse = (catId: string) => {
    const shouldOpen = Boolean(collapsedMap[catId]);
    const next: Record<string, boolean> = {};
    categories.forEach((category) => {
      next[category.id] = category.id !== catId || !shouldOpen;
    });
    persistCollapsed(next);
  };

  const toggleHideEmpty = () => {
    setHideEmptyColumns((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_EMPTY_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const allCollapsed =
    categories.length > 0 && categories.every((c) => Boolean(collapsedMap[c.id]));

  const handleToggleAll = () => {
    const next: Record<string, boolean> = {};
    categories.forEach((c) => {
      next[c.id] = true;
    });
    if (allCollapsed && categories[0]) next[categories[0].id] = false;
    persistCollapsed(next);
  };

  if (isLoading) {
    return (
      <div className="space-y-8">
        {Array.from({ length: skeletonlength }).map((_, gi) => (
          <div key={gi} className="animate-pulse space-y-4">
            <div className="h-6 w-44 bg-slate-200 dark:bg-slate-800 rounded-lg" />
            <div className="flex gap-4">
              {Array.from({ length: 3 }).map((_, ci) => (
                <div
                  key={ci}
                  className="min-w-[275px] bg-slate-50/70 dark:bg-slate-900/40 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-3"
                >
                  <div className="h-4 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                  {Array.from({ length: 2 }).map((_, ti) => (
                    <div
                      key={ti}
                      className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200/60 dark:border-slate-700/60 p-3.5 space-y-2.5"
                    >
                      <div className="h-3.5 w-16 bg-slate-100 dark:bg-slate-700 rounded-md" />
                      <div className="h-4 w-full bg-slate-100 dark:bg-slate-700 rounded-md" />
                      <div className="h-3 w-3/4 bg-slate-100 dark:bg-slate-700 rounded-md" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (categories.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-slate-400 dark:text-slate-500">
        <Inbox className="w-12 h-12 mb-3 text-slate-300 dark:text-slate-600" />
        <p className="text-sm font-medium">{t("no_tasks_to_display")}</p>
      </div>
    );
  }

  const visibleCategories =
    selectedDeptId === "all"
      ? categories
      : categories.filter((c) => c.id === selectedDeptId);

  return (
    <div className="space-y-5">
      {/* Top Department Jump / Filter Chips + Board Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2">
        <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar py-0.5">
          <button
            type="button"
            onClick={() => setSelectedDeptId("all")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
              selectedDeptId === "all"
                ? "bg-[#01728e] text-white shadow-xs"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
            }`}
          >
            <Layers size={13} />
            <span>All Departments</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
                selectedDeptId === "all"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300"
              }`}
            >
              {tasks.length}
            </span>
          </button>

          {categories.map((cat) => {
            const active = selectedDeptId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  if (active) {
                    setSelectedDeptId("all");
                  } else {
                    setSelectedDeptId(cat.id);
                    const next: Record<string, boolean> = {};
                    categories.forEach((category) => {
                      next[category.id] = category.id !== cat.id;
                    });
                    persistCollapsed(next);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  active
                    ? "bg-[#01728e] text-white shadow-xs"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? "#ffffff" : cat.color }}
                />
                <span>{cat.name}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300"
                  }`}
                >
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleHideEmpty}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer border ${
              hideEmptyColumns
                ? "bg-cyan-50 dark:bg-cyan-950/40 text-[#01728e] dark:text-cyan-300 border-cyan-200 dark:border-cyan-800"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700 hover:border-slate-300"
            }`}
            title="Hide columns with 0 tasks"
          >
            {hideEmptyColumns ? <EyeOff size={13} /> : <Eye size={13} />}
            <span>{hideEmptyColumns ? "Empty hidden" : "Hide empty"}</span>
          </button>

          {selectedDeptId === "all" && categories.length > 1 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 transition-all duration-150 cursor-pointer"
            >
              {allCollapsed ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />}
              <span>{allCollapsed ? "Open first" : "Collapse all"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Department Swimlanes */}
      <div className="space-y-6">
        {visibleCategories.map((cat) => {
          const catStatuses = statusOptions.filter(
            (s) => s.category?.id === cat.id || (s as any).category === cat.id,
          );
          const catTasks = tasks.filter((t) => t.category?.id === cat.id);
          const isCollapsed = Boolean(collapsedMap[cat.id]);

          return (
            <CategoryBoard
              key={cat.id}
              categoryId={cat.id}
              categoryName={cat.name}
              categoryColor={cat.color}
              categoryIcon={cat.icon}
              tasks={catTasks}
              statuses={catStatuses}
              isCollapsed={isCollapsed}
              onToggleCollapse={() => toggleCategoryCollapse(cat.id)}
              hideEmptyColumns={hideEmptyColumns}
              canEdit={canEdit}
              canRemark={canRemark}
              canDelete={canDelete}
              canViewTimer={canViewTimer}
              canStartTimer={canStartTimer}
              canPauseTimer={canPauseTimer}
              canResumeTimer={canResumeTimer}
              canStopTimer={canStopTimer}
              canChangeStatus={canChangeStatus}
              canMarkFinal={canMarkFinal}
              deleting={deleting}
              taskTimerMap={taskTimerMap}
              activeTimerTaskId={activeTimerTaskId}
              liveElapsedSeconds={liveElapsedSeconds}
              onEdit={onEdit}
              onDelete={onDelete}
              onStatusChange={onStatusChange}
              onRemark={onRemark}
              onTimer={onTimer}
              onStop={onStop}
            />
          );
        })}
      </div>
    </div>
  );
}
