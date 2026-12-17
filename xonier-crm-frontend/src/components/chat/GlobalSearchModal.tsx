"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Download,
  Eye,
  FileText,
  Hash,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Search,
  Users,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { chatApi, chatError } from "@/src/services/chat.service";
import type { GlobalSearchResult, SharedFile } from "@/src/types/chat";
import FilePreviewModal from "./FilePreviewModal";
import { formatFileSize } from "./MessageList";

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={idx}
            className="rounded bg-[var(--chat-accent)]/25 px-0.5 text-[var(--chat-heading)] font-semibold"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  );
}

export default function GlobalSearchModal({
  initialQuery = "",
  onSelectConversation,
  onClose,
}: {
  initialQuery?: string;
  onSelectConversation: (cid: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [tab, setTab] = useState<"all" | "messages" | "files" | "conversations">("all");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<GlobalSearchResult>({ conversations: [], messages: [], files: [] });
  const [previewFile, setPreviewFile] = useState<(SharedFile & { conversationId: string }) | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !previewFile) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, previewFile]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult({ conversations: [], messages: [], files: [] });
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void chatApi
        .globalSearch(trimmed, "all")
        .then(data => {
          if (!cancelled) setResult(data);
        })
        .catch(err => {
          if (!cancelled) toast.error(chatError(err));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const downloadFile = async (cid: string, fid: string) => {
    try {
      const { url } = await chatApi.download(cid, fid);
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      toast.error(chatError(err));
    }
  };

  const totalCount = result.conversations.length + result.messages.length + result.files.length;
  const showConvs = (tab === "all" || tab === "conversations") && result.conversations.length > 0;
  const showMsgs = (tab === "all" || tab === "messages") && result.messages.length > 0;
  const showFiles = (tab === "all" || tab === "files") && result.files.length > 0;
  const hasVisibleResults = showConvs || showMsgs || showFiles;

  return (
    <>
      <div
        className="fixed inset-0 z-[155] flex items-start justify-center bg-black/70 px-4 pt-[10vh] backdrop-blur-xs"
        onClick={onClose}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Global chat search"
          className="flex max-h-[78vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--chat-border-strong)] bg-[var(--chat-canvas)] text-[var(--chat-text)] shadow-2xl"
          onClick={e => e.stopPropagation()}
        >
          {/* Search Input Bar */}
          <div className="flex items-center gap-3 border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-4 py-3">
            <Search size={18} className="shrink-0 text-[var(--chat-link)]" />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search messages, files, channels, or teammates across all chats…"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none"
            />
            {loading && <Loader2 size={16} className="shrink-0 animate-spin text-[var(--chat-link)]" />}
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="rounded p-1 text-[var(--chat-muted)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
              >
                <X size={15} />
              </button>
            )}
            <button
              type="button"
              aria-label="Close global search"
              onClick={onClose}
              className="rounded-md border border-[var(--chat-border-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--chat-muted)] hover:text-[var(--chat-heading)]"
            >
              ESC
            </button>
          </div>

          {/* Filter Tabs */}
          {query.trim() && (
            <div className="flex items-center gap-1 border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-4 py-2 text-xs">
              {(
                [
                  ["all", "All", totalCount],
                  ["messages", "Messages", result.messages.length],
                  ["files", "Files", result.files.length],
                  ["conversations", "Chats", result.conversations.length],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
                    tab === key
                      ? "bg-[var(--chat-active)] text-[var(--chat-heading)]"
                      : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                  }`}
                >
                  <span>{label}</span>
                  <span className="rounded-full bg-[var(--chat-subtle-strong)] px-1.5 text-[10px] text-[var(--chat-muted)]">
                    {count}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Results Area */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!query.trim() ? (
              <div className="py-12 text-center">
                <Search size={30} className="mx-auto text-[var(--chat-disabled)]" />
                <p className="mt-2.5 text-sm font-semibold text-[var(--chat-heading)]">
                  Search across all your company chats
                </p>
                <p className="mt-1 text-xs text-[var(--chat-muted)]">
                  Find any message, shared PDF/CSV/image, channel, group, or DM instantly.
                </p>
              </div>
            ) : loading && !hasVisibleResults ? (
              <div className="flex items-center justify-center py-14 text-xs text-[var(--chat-muted)]">
                <Loader2 size={18} className="mr-2 animate-spin text-[var(--chat-link)]" />
                Searching…
              </div>
            ) : !hasVisibleResults ? (
              <div className="py-12 text-center">
                <p className="text-sm font-semibold text-[var(--chat-heading)]">No matches for &ldquo;{query.trim()}&rdquo;</p>
                <p className="mt-1 text-xs text-[var(--chat-muted)]">Try a different keyword or switch tabs above.</p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Matching Conversations */}
                {showConvs && (
                  <div>
                    <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-muted)]">
                      Chats &amp; Channels ({result.conversations.length})
                    </p>
                    <div className="space-y-1">
                      {result.conversations.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => { onSelectConversation(c.id); onClose(); }}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3.5 py-2.5 text-left transition hover:border-[var(--chat-border-strong)] hover:bg-[var(--chat-hover)] cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--chat-subtle-strong)] text-[var(--chat-link)]">
                              {c.kind === "channel" ? (c.visibility === "private" ? <Lock size={14} /> : <Hash size={15} />) : c.kind === "group" ? <Users size={14} /> : <MessageCircle size={14} />}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--chat-heading)]">
                                <HighlightMatch text={c.name} query={query} />
                              </p>
                              {c.description && (
                                <p className="truncate text-xs text-[var(--chat-muted)]">
                                  <HighlightMatch text={c.description} query={query} />
                                </p>
                              )}
                            </div>
                          </div>
                          <ArrowRight size={14} className="shrink-0 text-[var(--chat-muted)]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Matching Messages */}
                {showMsgs && (
                  <div>
                    <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-muted)]">
                      Messages ({result.messages.length})
                    </p>
                    <div className="space-y-1.5">
                      {result.messages.map(m => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => { onSelectConversation(m.conversationId); onClose(); }}
                          className="block w-full rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3.5 py-2.5 text-left transition hover:border-[var(--chat-border-strong)] hover:bg-[var(--chat-hover)] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5 text-xs">
                              <MessageSquare size={12} className="shrink-0 text-[var(--chat-link)]" />
                              <span className="truncate font-bold text-[var(--chat-heading)]">{m.senderName}</span>
                              <span className="truncate text-[var(--chat-muted)]">in {m.conversationName}</span>
                            </div>
                            <span className="shrink-0 text-[11px] text-[var(--chat-muted)]">
                              {new Date(m.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[13.5px] text-[var(--chat-text)]">
                            <HighlightMatch text={m.text} query={query} />
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Matching Files */}
                {showFiles && (
                  <div>
                    <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-muted)]">
                      Shared Files ({result.files.length})
                    </p>
                    <div className="space-y-1.5">
                      {result.files.map(f => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3.5 py-2.5 transition hover:border-[var(--chat-border-strong)]"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewFile(f)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--chat-subtle-strong)] text-[var(--chat-link)]">
                              <FileText size={15} />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-[var(--chat-heading)] hover:underline">
                                <HighlightMatch text={f.name} query={query} />
                              </p>
                              <p className="truncate text-[11px] text-[var(--chat-muted)]">
                                {formatFileSize(f.size)} · {f.uploaderName || "Teammate"} in {f.conversationName}
                              </p>
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              title="Preview file"
                              onClick={() => setPreviewFile(f)}
                              className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              type="button"
                              title="Download file"
                              onClick={() => void downloadFile(f.conversationId, f.id)}
                              className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                            >
                              <Download size={14} />
                            </button>
                            <button
                              type="button"
                              title="Open conversation"
                              onClick={() => { onSelectConversation(f.conversationId); onClose(); }}
                              className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                            >
                              <ArrowRight size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {previewFile && (
        <FilePreviewModal
          cid={previewFile.conversationId}
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onDownload={fid => void downloadFile(previewFile.conversationId, fid)}
        />
      )}
    </>
  );
}
