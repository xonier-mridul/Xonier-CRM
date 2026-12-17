"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  DownloadCloud,
  Hash,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { chatApi, chatError } from "@/src/services/chat.service";
import type { SlackImportSummary, SlackPreviewResult } from "@/src/types/chat";

const REQUIRED_SCOPES = [
  "channels:read",
  "channels:history",
  "groups:read",
  "groups:history",
  "im:read",
  "im:history",
  "mpim:read",
  "mpim:history",
  "users:read",
  "users:read.email",
  "files:read",
];

export default function SlackImportModal({
  onImported,
  onClose,
}: {
  onImported: () => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState<"connect" | "select" | "done">("connect");
  const [token, setToken] = useState("");
  const [showGuide, setShowGuide] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<SlackPreviewResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [includeFiles, setIncludeFiles] = useState(true);
  const [summary, setSummary] = useState<SlackImportSummary | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, loading]);

  const handlePreview = async () => {
    if (!token.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await chatApi.slackPreview(token.trim());
      setPreview(res);
      // Pre-select all non-archived channels by default
      setSelectedIds(new Set(res.channels.filter(c => !c.isArchived && c.kind !== "dm").map(c => c.id)));
      setStep("select");
    } catch (err) {
      setError(chatError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (!selectedIds.size) return;
    setLoading(true);
    setError("");
    try {
      const res = await chatApi.slackImport({
        token: token.trim(),
        channelIds: Array.from(selectedIds),
        includeFiles,
        maxMessagesPerChannel: 500,
      });
      setSummary(res);
      setStep("done");
      await onImported();
      toast.success(`Imported ${res.importedMessages + res.importedReplies} messages across ${res.importedChannels} chats`);
    } catch (err) {
      setError(chatError(err));
    } finally {
      setLoading(false);
    }
  };

  const toggleId = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredChannels = (preview?.channels || []).filter(c =>
    c.name.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onMouseDown={e => { if (e.target === e.currentTarget && !loading) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Import conversations from Slack"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--chat-border-strong)] bg-[var(--chat-canvas)] text-[var(--chat-text)] shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--chat-accent)]/15 text-[var(--chat-link)]">
              <DownloadCloud size={19} />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--chat-heading)]">Import from Slack</h2>
              <p className="text-xs text-[var(--chat-muted)]">
                Auto-creates channels, groups &amp; DMs with original history, threads &amp; files.
              </p>
            </div>
          </div>
          <button
            disabled={loading}
            aria-label="Close"
            onClick={onClose}
            className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </header>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {step === "connect" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--chat-heading)]">
                  Slack User OAuth Token <span className="font-normal text-[var(--chat-muted)]">(starts with xoxp-)</span>
                </label>
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 focus-within:border-[var(--chat-accent)]">
                  <KeyRound size={15} className="shrink-0 text-[var(--chat-muted)]" />
                  <input
                    autoFocus
                    type="password"
                    value={token}
                    onChange={e => setToken(e.target.value)}
                    placeholder="xoxp-..."
                    onKeyDown={e => { if (e.key === "Enter" && token.trim() && !loading) void handlePreview(); }}
                    className="w-full bg-transparent py-2.5 text-sm text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none"
                  />
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--chat-muted)]">
                  <ShieldCheck size={13} className="text-emerald-500 shrink-0" />
                  Your token is used only for this import session and is never stored in our database.
                </p>
              </div>

              {/* 30-second setup guide */}
              <div className="rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3.5">
                <button
                  type="button"
                  onClick={() => setShowGuide(prev => !prev)}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-[var(--chat-heading)] cursor-pointer"
                >
                  <span>How to get your Slack Token (takes ~2 mins)</span>
                  {showGuide ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </button>
                {showGuide && (
                  <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-xs text-[var(--chat-secondary)]">
                    <li>
                      Open <strong className="text-[var(--chat-heading)]">api.slack.com/apps</strong> → click <strong className="text-[var(--chat-heading)]">Create New App → From scratch</strong> → pick your Slack workspace.
                    </li>
                    <li>
                      Go to <strong className="text-[var(--chat-heading)]">OAuth &amp; Permissions → User Token Scopes</strong> and add these read-only scopes:
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {REQUIRED_SCOPES.map(s => (
                          <code key={s} className="rounded bg-[var(--chat-canvas)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--chat-link)]">
                            {s}
                          </code>
                        ))}
                      </div>
                    </li>
                    <li>
                      Scroll up → click <strong className="text-[var(--chat-heading)]">Install to Workspace</strong> → copy the <strong className="text-[var(--chat-heading)]">User OAuth Token (xoxp-...)</strong> and paste it above.
                    </li>
                  </ol>
                )}
              </div>

              {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-[#E06C75]">{error}</p>}
            </div>
          )}

          {step === "select" && preview && (
            <div className="space-y-4">
              {/* Workspace Info Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-[var(--chat-heading)]">{preview.workspace.team}</p>
                  <p className="text-xs text-[var(--chat-muted)]">
                    Connected as @{preview.workspace.user} · {preview.userStats.matchedCrmUsers}/{preview.userStats.totalSlackUsers} Slack users auto-matched to CRM accounts
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(filteredChannels.map(c => c.id)))}
                    className="font-medium text-[var(--chat-link)] hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                  <span className="text-[var(--chat-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="font-medium text-[var(--chat-secondary)] hover:underline cursor-pointer"
                  >
                    None
                  </button>
                </div>
              </div>

              {/* Search + File Import Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-1 min-w-[200px] items-center gap-2 rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3">
                  <Search size={14} className="text-[var(--chat-muted)]" />
                  <input
                    value={filter}
                    onChange={e => setFilter(e.target.value)}
                    placeholder="Filter channels, groups, or DMs…"
                    className="w-full bg-transparent py-2 text-xs text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3 py-2 text-xs text-[var(--chat-text)]">
                  <input
                    type="checkbox"
                    checked={includeFiles}
                    onChange={e => setIncludeFiles(e.target.checked)}
                    className="accent-[var(--chat-accent)]"
                  />
                  <span>Also import files &amp; photos</span>
                </label>
              </div>

              {/* Channels Checklist */}
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-[var(--chat-border)] bg-[var(--chat-sidebar)] p-2">
                {filteredChannels.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[var(--chat-muted)]">No matching Slack channels found.</p>
                ) : (
                  filteredChannels.map(c => (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 transition hover:bg-[var(--chat-subtle)]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(c.id)}
                          onChange={() => toggleId(c.id)}
                          className="accent-[var(--chat-accent)]"
                        />
                        <span className="text-[var(--chat-secondary)]">
                          {c.kind === "channel" ? (c.isPrivate ? <Lock size={14} /> : <Hash size={14} />) : c.kind === "group" ? <Users size={14} /> : <MessageCircle size={14} />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-[var(--chat-heading)]">{c.name}</span>
                            {c.alreadyImported && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                                Already imported
                              </span>
                            )}
                            {c.isArchived && (
                              <span className="rounded bg-[var(--chat-subtle-strong)] px-1.5 py-0.5 text-[10px] text-[var(--chat-muted)]">
                                Archived
                              </span>
                            )}
                          </div>
                          {c.topic && <p className="truncate text-[11px] text-[var(--chat-muted)]">{c.topic}</p>}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] capitalize text-[var(--chat-muted)]">
                        {c.kind === "dm" ? "DM" : `${c.numMembers} members`}
                      </span>
                    </label>
                  ))
                )}
              </div>

              {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-[#E06C75]">{error}</p>}
            </div>
          )}

          {step === "done" && summary && (
            <div className="space-y-4 py-4 text-center">
              <CheckCircle2 size={42} className="mx-auto text-emerald-500" />
              <div>
                <h3 className="text-lg font-bold text-[var(--chat-heading)]">Slack Import Complete!</h3>
                <p className="mt-1 text-xs text-[var(--chat-muted)]">
                  Your channels and message history are now live in Team Chat.
                </p>
              </div>
              <div className="mx-auto grid max-w-md grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  ["Chats", summary.importedChannels],
                  ["Messages", summary.importedMessages],
                  ["Replies", summary.importedReplies],
                  ["Files", summary.importedFiles],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3">
                    <p className="text-lg font-bold text-[var(--chat-heading)]">{val}</p>
                    <p className="text-[11px] text-[var(--chat-muted)]">{label}</p>
                  </div>
                ))}
              </div>
              {summary.skippedDuplicates > 0 && (
                <p className="text-xs text-[var(--chat-muted)]">
                  {summary.skippedDuplicates} previously imported messages skipped (no duplicates).
                </p>
              )}
              {summary.errors.length > 0 && (
                <div className="mx-auto max-w-md rounded-xl border border-[#E06C75]/30 bg-red-500/10 p-3 text-left text-xs text-[#E06C75]">
                  <p className="font-semibold">Some channels had issues:</p>
                  <ul className="mt-1 list-disc pl-4">
                    {summary.errors.map((e, i) => <li key={i}>{e}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between border-t border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-6 py-4">
          {step === "connect" ? (
            <>
              <span className="text-xs text-[var(--chat-muted)]">Channels will be auto-created in this company</span>
              <button
                type="button"
                disabled={loading || !token.trim()}
                onClick={() => void handlePreview()}
                className="flex items-center gap-2 rounded-lg bg-[var(--chat-accent)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40 cursor-pointer"
              >
                {loading && <Loader2 size={14} className="animate-spin" />}
                {loading ? "Connecting…" : "Fetch Slack Channels"}
              </button>
            </>
          ) : step === "select" ? (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => setStep("connect")}
                className="rounded-lg border border-[var(--chat-border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--chat-text)] hover:bg-[var(--chat-subtle)] disabled:opacity-40"
              >
                Back
              </button>
              <button
                type="button"
                disabled={loading || selectedIds.size === 0}
                onClick={() => void handleImport()}
                className="flex items-center gap-2 rounded-lg bg-[var(--chat-accent)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40 cursor-pointer"
              >
                {loading && <Loader2 size={14} className="animate-spin" />}
                {loading ? "Importing history…" : `Import ${selectedIds.size} selected`}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="ml-auto rounded-lg bg-[var(--chat-accent)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)] cursor-pointer"
            >
              View Imported Chats
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
