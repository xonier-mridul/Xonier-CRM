"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { dateRangeLabel } from "./report-types";

type Range = { start?: string; end?: string };
const dayMs = 86_400_000;
const toDate = (value: string) => new Date(`${value}T00:00:00Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);
const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const weekdays = Array.from({ length: 7 }, (_, index) => weekdayLabel.format(new Date(Date.UTC(2024, 0, index + 1))));
const control = "rounded-lg text-sm outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-40";
const iconButton = `${control} grid size-9 place-items-center border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800`;

export function getQuickDatePresets(today: string): Array<{ label: string; shortLabel: string; range: Range }> {
  const date = toDate(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const quarterStartMonth = Math.floor(month / 3) * 3;
  const yesterday = iso(new Date(date.getTime() - dayMs));
  return [
    { label: "Today", shortLabel: "Today", range: { start: today, end: today } },
    { label: "Yesterday", shortLabel: "Yesterday", range: { start: yesterday, end: yesterday } },
    { label: "Last 7 days", shortLabel: "Last 7d", range: { start: iso(new Date(date.getTime() - 6 * dayMs)), end: today } },
    { label: "This month", shortLabel: "This month", range: { start: iso(new Date(Date.UTC(year, month, 1))), end: today } },
    { label: "Last 30 days", shortLabel: "Last 30d", range: { start: iso(new Date(date.getTime() - 29 * dayMs)), end: today } },
    { label: "Last month", shortLabel: "Last month", range: { start: iso(new Date(Date.UTC(year, month - 1, 1))), end: iso(new Date(Date.UTC(year, month, 0))) } },
    { label: "This quarter", shortLabel: "Quarter", range: { start: iso(new Date(Date.UTC(year, quarterStartMonth, 1))), end: today } },
    { label: "All time", shortLabel: "All time", range: {} },
  ];
}

function presets(today: string) {
  return getQuickDatePresets(today);
}

function RangeDialog({ value, today, onChange, close }: { value: Range; today: string; onChange: (value: Range) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();
  const [start, setStart] = useState(value.start ?? "");
  const [end, setEnd] = useState(value.end ?? "");
  const [month, setMonth] = useState(() => toDate(value.start ?? today));
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const invalid = start && end && (start > end || (toDate(end).getTime() - toDate(start).getTime()) / dayMs > 365);
  const canApply = Boolean(start && end && !invalid && start >= "1970-01-01" && end <= "9998-12-31");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const html = document.documentElement;
    const body = document.body;
    const main = document.querySelector<HTMLElement>(".crm-dashboard-main");
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    const prevMain = main?.style.overflow ?? "";
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (main) main.style.overflow = "hidden";
    return () => {
      element?.close();
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
      if (main) main.style.overflow = prevMain;
    };
  }, []);

  function apply(range: Range) {
    onChange(range);
    close();
  }

  function chooseDay(day: string) {
    if (!start || end) {
      setStart(day);
      setEnd("");
    } else if (day < start) {
      setEnd(start);
      setStart(day);
    } else {
      setEnd(day);
    }
  }

  function stepMonth(step: number) {
    setMonth(new Date(Date.UTC(year, monthIndex + step, 1)));
  }

  function editDate(value: string, edge: "start" | "end") {
    if (edge === "start") setStart(value);
    else setEnd(value);
    if (value && value >= "1970-01-01" && value <= "9998-12-31") setMonth(toDate(value));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canApply) apply({ start, end });
  }

  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200/90 bg-white p-0 text-slate-900 shadow-2xl ring-1 ring-slate-950/5 backdrop:bg-slate-950/55 backdrop:backdrop-blur-[2px] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10 sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(94vw,560px)] sm:rounded-2xl">
    <div>
      <header className="flex items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
        <h2 id={titleId} className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"><CalendarDays size={15} className="text-teal-700 dark:text-teal-300" /> Reporting period</h2>
        <button type="button" aria-label="Close date picker" className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800" onClick={close}><X size={15} /></button>
      </header>
      <div className="grid sm:grid-cols-[9.5rem_minmax(0,1fr)]">
        <div className="grid grid-cols-2 content-start gap-1 border-b border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/50 sm:grid-cols-1 sm:border-b-0 sm:border-r" aria-label="Date presets">
          {presets(today).map(({ label, range }) => {
            const active = value.start === range.start && value.end === range.end;
            return <button key={label} type="button" aria-pressed={active} onClick={() => apply(range)}
              className={`${control} flex h-8 items-center justify-between gap-2 px-2.5 text-left text-xs font-medium ${active
                ? "bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-200/80 dark:bg-teal-900/50 dark:text-teal-200 dark:ring-teal-800/60"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
              {label}{active && <Check size={13} aria-hidden="true" />}
            </button>;
          })}
        </div>
        <form onSubmit={submit} className="min-w-0 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" aria-label="Previous month" className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" disabled={year === 1970 && monthIndex === 0} onClick={() => stepMonth(-1)}><ChevronLeft size={15} /></button>
            <p aria-live="polite" className="text-[13px] font-semibold">{monthLabel.format(first)}</p>
            <button type="button" aria-label="Next month" className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" disabled={year === 9998 && monthIndex === 11} onClick={() => stepMonth(1)}><ChevronRight size={15} /></button>
          </div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center">
            {weekdays.map((name, index) => <span key={index} className="py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{name}</span>)}
            {Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
            {Array.from({ length: days }, (_, index) => {
              const date = new Date(Date.UTC(year, monthIndex, index + 1));
              const day = iso(date);
              const edge = day === start || day === end;
              const inside = Boolean(start && end && day > start && day < end);
              return <button key={day} type="button" aria-label={dayLabel.format(date)} aria-pressed={edge || inside}
                aria-current={day === today ? "date" : undefined} onClick={() => chooseDay(day)}
                className={`${control} relative h-8 text-xs font-medium tabular-nums ${edge
                  ? "bg-teal-600 text-white shadow-xs dark:bg-teal-400 dark:text-slate-950"
                  : inside ? "rounded-none bg-teal-50 text-teal-900 dark:bg-teal-900/40 dark:text-teal-100"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"}`}>
                {index + 1}{day === today && <span className="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />}
              </button>;
            })}
          </div>
          <div className="mt-3.5 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800">
            {([["Start date", "start", start], ["End date", "end", end]] as const).map(([label, edge, day]) =>
              <label key={edge} className="min-w-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {label}
                <input type="date" value={day} min="1970-01-01" max="9998-12-31" aria-describedby={messageId}
                  onInput={(event) => editDate(event.currentTarget.value, edge)}
                  className={`${control} mt-1 h-8 w-full min-w-0 border border-slate-200 bg-slate-50/70 px-2 text-xs text-slate-800 focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:[color-scheme:dark]`} />
              </label>)}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p id={messageId} aria-live="polite" className={`text-[11px] ${invalid ? "text-rose-600 dark:text-rose-300" : "text-slate-400"}`}>
              {invalid ? "Choose dates in order, up to 366 days." : !start || end ? "Choose a custom range" : "Choose an end date"}
            </p>
            <button type="submit" disabled={!canApply} className={`${control} h-8 bg-teal-600 px-3.5 text-xs font-semibold text-white hover:bg-teal-700 dark:bg-teal-400 dark:text-slate-950 dark:hover:bg-teal-300`}>Apply range</button>
          </div>
        </form>
      </div>
    </div>
  </dialog>;
}

export default function ReportDatePicker({ value, today, onChange }: { value: Range; today: string; onChange: (range: Range) => void }) {
  const [open, setOpen] = useState(false);
  const active = presets(today).find(({ range }) => value.start === range.start && value.end === range.end);
  const label = active?.label ?? dateRangeLabel(value.start, value.end);
  const tooltip = value.start && value.end ? dateRangeLabel(value.start, value.end) : undefined;
  return <div className="min-w-0">
    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">Date range</span>
    <button type="button" aria-label={`Date range, ${label}`} aria-haspopup="dialog" aria-expanded={open} title={tooltip}
      onClick={() => setOpen(true)} className={`${control} flex min-h-10 w-full items-center gap-2.5 border border-slate-200 bg-white px-3 text-left font-medium hover:border-teal-500/60 dark:border-slate-700 dark:bg-slate-950 dark:hover:border-teal-400/60`}>
      <CalendarDays size={16} className="shrink-0 text-teal-700 dark:text-teal-300" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ChevronDown size={15} className="shrink-0 text-slate-500" />
    </button>
    {open && <RangeDialog value={value} today={today} onChange={onChange} close={() => setOpen(false)} />}
  </div>;
}
