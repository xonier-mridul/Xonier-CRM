"use client";

import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Search,
  Table as TableIcon,
  X,
} from "lucide-react";
import { chatApi } from "@/src/services/chat.service";
import type { Attachment } from "@/src/types/chat";

type PreviewKind = "image" | "pdf" | "csv" | "excel" | "text" | "video" | "audio" | "unsupported";

const TEXT_EXT_RE = /\.(txt|md|markdown|json|xml|log|csv|tsv|js|jsx|ts|tsx|py|java|go|rs|c|cpp|h|css|scss|html|htm|yml|yaml|toml|ini|sql|sh|bash|env|gitignore)$/i;

function detectPreviewKind(file: Pick<Attachment, "name" | "contentType">): PreviewKind {
  const ct = (file.contentType || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (ct.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(name)) return "image";
  if (ct === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (ct === "text/csv" || ct === "text/tab-separated-values" || /\.(csv|tsv)$/.test(name)) return "csv";
  if (
    ct.includes("spreadsheet") ||
    ct.includes("excel") ||
    /\.(xlsx|xls|ods)$/.test(name)
  ) {
    return "excel";
  }
  if (ct.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/.test(name)) return "video";
  if (ct.startsWith("audio/") || /\.(mp3|wav|ogg|webm|m4a|aac|flac)$/.test(name)) return "audio";
  if (ct.startsWith("text/") || ct === "application/json" || ct === "application/xml" || TEXT_EXT_RE.test(name)) {
    return "text";
  }
  return "unsupported";
}

function formatBytes(bytes: number) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface SheetData {
  name: string;
  rows: string[][];
}

export default function FilePreviewModal({
  cid,
  file,
  onClose,
  onDownload,
}: {
  cid: string;
  file: Pick<Attachment, "id" | "name" | "size" | "contentType">;
  onClose: () => void;
  onDownload: (fid: string) => void;
}) {
  const kind = useMemo(() => detectPreviewKind(file), [file]);
  const rawUrl = useMemo(() => chatApi.fileContentUrl(cid, file.id), [cid, file.id]);

  const [loading, setLoading] = useState(kind === "pdf" || kind === "csv" || kind === "excel" || kind === "text");
  const [error, setError] = useState("");
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string>("");
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (kind === "image" || kind === "video" || kind === "audio" || kind === "unsupported") {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError("");

    const load = async () => {
      try {
        const res = await fetch(rawUrl, { credentials: "include" });
        if (!res.ok) throw new Error(`Failed to load file (${res.status})`);

        if (kind === "pdf") {
          const blob = await res.blob();
          const pdfBlob = blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" });
          createdUrl = URL.createObjectURL(pdfBlob);
          if (!cancelled) setBlobUrl(createdUrl);
        } else if (kind === "csv") {
          const txt = await res.text();
          const parsed = Papa.parse<string[]>(txt, { skipEmptyLines: false });
          const rows = (parsed.data || []).map(r => (Array.isArray(r) ? r.map(c => String(c ?? "")) : [String(r ?? "")]));
          // Trim trailing completely empty rows
          while (rows.length > 0 && rows[rows.length - 1].every(cell => cell.trim() === "")) {
            rows.pop();
          }
          if (!cancelled) {
            setSheets([{ name: file.name, rows }]);
            setActiveSheet(0);
          }
        } else if (kind === "excel") {
          const buf = await res.arrayBuffer();
          const wb = XLSX.read(buf, { type: "array" });
          const parsedSheets: SheetData[] = wb.SheetNames.map(sheetName => {
            const ws = wb.Sheets[sheetName];
            const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
            const rows = aoa.map(r => (Array.isArray(r) ? r.map(c => String(c ?? "")) : []));
            return { name: sheetName, rows };
          });
          if (!cancelled) {
            setSheets(parsedSheets);
            setActiveSheet(0);
          }
        } else if (kind === "text") {
          let txt = await res.text();
          if (file.name.toLowerCase().endsWith(".json")) {
            try {
              txt = JSON.stringify(JSON.parse(txt), null, 2);
            } catch {
              // Keep raw text if invalid JSON
            }
          }
          if (!cancelled) setTextContent(txt);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not preview this file.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [kind, rawUrl, file.name]);

  const currentSheet = sheets[activeSheet] || null;
  const headerRow = currentSheet?.rows?.[0] || [];
  const bodyRows = useMemo(() => {
    if (!currentSheet) return [];
    const rows = currentSheet.rows.slice(1);
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r => r.some(cell => cell.toLowerCase().includes(q)));
  }, [currentSheet, search]);

  const MAX_DISPLAY_ROWS = 500;
  const displayedRows = bodyRows.slice(0, MAX_DISPLAY_ROWS);

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className="fixed inset-0 z-[200] flex flex-col bg-black/85 p-3 sm:p-5 backdrop-blur-xs"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 rounded-t-xl border border-b-0 border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-4 py-3 text-[var(--chat-text)]"
        onClick={e => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--chat-subtle)] text-[var(--chat-link)]">
            {kind === "csv" || kind === "excel" ? <TableIcon size={16} /> : <FileText size={16} />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--chat-heading)]" title={file.name}>{file.name}</p>
            <p className="text-xs text-[var(--chat-secondary)]">
              {formatBytes(file.size)}
              {currentSheet && ` · ${Math.max(0, currentSheet.rows.length - 1)} rows × ${headerRow.length} cols`}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {kind === "text" && textContent && (
            <button
              type="button"
              onClick={() => void copyText()}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--chat-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--chat-heading)] hover:bg-[var(--chat-subtle-strong)]"
            >
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
          <a
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center gap-1.5 rounded-lg bg-[var(--chat-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--chat-heading)] hover:bg-[var(--chat-subtle-strong)]"
          >
            <ExternalLink size={14} /> Open
          </a>
          <button
            type="button"
            onClick={() => onDownload(file.id)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--chat-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--chat-accent-hover)]"
          >
            <Download size={14} /> Download
          </button>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div
        className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden rounded-b-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] text-[var(--chat-text)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-[var(--chat-secondary)]">
            <Loader2 size={24} className="animate-spin text-[#D97757]" />
            <p className="text-sm">Loading preview…</p>
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-[#E06C75]">{error}</p>
            <button
              type="button"
              onClick={() => onDownload(file.id)}
              className="rounded-lg bg-[var(--chat-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)]"
            >
              Download instead
            </button>
          </div>
        ) : kind === "image" ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#141413] p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={rawUrl} alt={file.name} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
          </div>
        ) : kind === "video" ? (
          <div className="flex min-h-0 flex-1 items-center justify-center bg-black p-4">
            <video src={rawUrl} controls autoPlay className="max-h-full max-w-full rounded-lg" />
          </div>
        ) : kind === "audio" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
            <p className="text-sm font-medium text-[var(--chat-text)]">{file.name}</p>
            <audio src={rawUrl} controls className="w-full max-w-md" />
          </div>
        ) : kind === "pdf" && blobUrl ? (
          <iframe
            src={blobUrl}
            title={file.name}
            className="h-full w-full flex-1 border-0 bg-white"
          />
        ) : (kind === "csv" || kind === "excel") && currentSheet ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Sheet Tabs + Search Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-4 py-2">
              <div className="flex items-center gap-1 overflow-x-auto">
                {sheets.length > 1 &&
                  sheets.map((s, idx) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => setActiveSheet(idx)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        idx === activeSheet
                          ? "bg-[var(--chat-active)] text-[var(--chat-heading)]"
                          : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
              </div>
              <div className="flex items-center gap-2 rounded-md border border-[var(--chat-border)] bg-[var(--chat-surface)] px-2.5 py-1">
                <Search size={13} className="text-[var(--chat-muted)]" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Filter rows…"
                  className="w-44 bg-transparent text-xs text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none"
                />
                {search && (
                  <button type="button" onClick={() => setSearch("")} className="text-[var(--chat-muted)] hover:text-[var(--chat-heading)]">
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Table Grid */}
            <div className="min-h-0 flex-1 overflow-auto">
              {currentSheet.rows.length === 0 ? (
                <p className="p-8 text-center text-sm text-[var(--chat-muted)]">This sheet is empty.</p>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--chat-sidebar)] text-[var(--chat-heading)]">
                    <tr>
                      <th className="w-10 border-b border-r border-[var(--chat-border)] px-2.5 py-2 text-center font-mono text-[11px] text-[var(--chat-muted)]">
                        #
                      </th>
                      {headerRow.map((col, idx) => (
                        <th
                          key={idx}
                          className="max-w-[260px] truncate border-b border-r border-[var(--chat-border)] px-3 py-2 font-semibold"
                          title={col}
                        >
                          {col || `Column ${idx + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((row, rIdx) => (
                      <tr key={rIdx} className="border-b border-[var(--chat-border-soft)] hover:bg-[var(--chat-surface)]">
                        <td className="border-r border-[var(--chat-border-soft)] px-2.5 py-1.5 text-center font-mono text-[11px] text-[var(--chat-muted)]">
                          {rIdx + 1}
                        </td>
                        {headerRow.map((_, cIdx) => {
                          const val = row[cIdx] ?? "";
                          return (
                            <td
                              key={cIdx}
                              className="max-w-[300px] truncate border-r border-[var(--chat-border-soft)] px-3 py-1.5 text-[var(--chat-text)]"
                              title={val}
                            >
                              {val}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {bodyRows.length > MAX_DISPLAY_ROWS && (
                <p className="border-t border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-4 py-2 text-center text-xs text-[var(--chat-secondary)]">
                  Showing first {MAX_DISPLAY_ROWS} of {bodyRows.length} rows. Download the file to view all rows.
                </p>
              )}
            </div>
          </div>
        ) : kind === "text" ? (
          <div className="min-h-0 flex-1 overflow-auto bg-[var(--chat-sidebar)] p-4">
            <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-[var(--chat-text)]">
              {textContent || "(Empty file)"}
            </pre>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--chat-subtle)] text-[var(--chat-link)]">
              <FileText size={28} />
            </span>
            <p className="text-base font-semibold text-[var(--chat-heading)]">{file.name}</p>
            <p className="max-w-sm text-xs text-[var(--chat-secondary)]">
              Direct browser preview isn&apos;t available for this file format ({file.contentType || "binary"}). You can open or download it below.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDownload(file.id)}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--chat-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)]"
              >
                <Download size={14} /> Download file
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
