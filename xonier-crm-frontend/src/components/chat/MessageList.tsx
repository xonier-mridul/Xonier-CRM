"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Forward,
  Loader2,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Presentation,
  Smile,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import { toast } from "react-toastify";
import { chatApi, chatError } from "@/src/services/chat.service";
import type { Attachment, ChatMessage } from "@/src/types/chat";
import { useChat } from "./ChatProvider";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { EMOJI_GROUPS, FormattedMessageText, QUICK_EMOJIS } from "./formatMessage";
import { resolveAvatarUrl } from "@/src/services/auth.service";
import FilePreviewModal from "./FilePreviewModal";

const AVATAR_COLORS = [
  "bg-[#4A154B] text-white",
  "bg-[#1264A3] text-white",
  "bg-[#2BAC76] text-white",
  "bg-[#E8912D] text-white",
  "bg-[#CD2553] text-white",
  "bg-[#6D28D9] text-white",
];

function avatarColorFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function formatSlackDate(iso: string) {
  const d = new Date(iso);
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const month = d.toLocaleDateString("en-US", { month: "long" });
  const day = d.getDate();
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${weekday}, ${month} ${day}${suffix}`;
}

function Avatar({ name, src }: { name: string; src?: string | null }) {
  const [failed, setFailed] = useState(false);
  const url = !failed ? resolveAvatarUrl(src) : null;
  if (url) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={url}
        alt={name}
        onError={() => setFailed(true)}
        className="mt-0.5 h-9 w-9 shrink-0 rounded-md object-cover"
      />
    );
  }
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(n => n[0]?.toUpperCase() || "")
      .join("") || "?";
  return (
    <span
      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-bold ${avatarColorFor(name)}`}
    >
      {initials}
    </span>
  );
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type FileCategory = "image" | "video" | "audio" | "pdf" | "word" | "excel" | "ppt" | "archive" | "code" | "file";

export function classifyFile(file: Attachment): FileCategory {
  const ct = (file.contentType || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (ct.startsWith("image/") && !ct.includes("svg")) return "image";
  if (ct.startsWith("video/")) return "video";
  if (ct.startsWith("audio/")) return "audio";
  if (ct === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (ct.includes("spreadsheet") || ct.includes("excel") || /\.(xlsx?|csv|ods)$/.test(name)) return "excel";
  if (ct.includes("presentation") || ct.includes("powerpoint") || /\.(pptx?|odp)$/.test(name)) return "ppt";
  if (ct.includes("word") || /\.(docx?|odt|rtf)$/.test(name)) return "word";
  if (ct.includes("zip") || ct.includes("rar") || ct.includes("tar") || ct.includes("gzip") || ct.includes("7z") || /\.(zip|rar|7z|tar|gz)$/.test(name)) return "archive";
  if (ct.includes("json") || ct.includes("xml") || /\.(json|xml|md|log|txt)$/.test(name)) return "code";
  return "file";
}

function fileBadgeMeta(cat: FileCategory, name: string) {
  const ext = name.includes(".") ? name.split(".").pop()?.toUpperCase() : "";
  switch (cat) {
    case "pdf":
      return { label: "PDF", bg: "bg-red-500/15 text-red-400", icon: <FileText size={19} /> };
    case "excel":
      return { label: ext || "SHEET", bg: "bg-emerald-500/15 text-emerald-400", icon: <FileSpreadsheet size={19} /> };
    case "word":
      return { label: ext || "DOC", bg: "bg-blue-500/15 text-blue-400", icon: <FileText size={19} /> };
    case "ppt":
      return { label: ext || "SLIDES", bg: "bg-orange-500/15 text-orange-400", icon: <Presentation size={19} /> };
    case "archive":
      return { label: ext || "ZIP", bg: "bg-amber-500/15 text-amber-400", icon: <FileArchive size={19} /> };
    case "code":
      return { label: ext || "TEXT", bg: "bg-violet-500/15 text-violet-400", icon: <FileCode2 size={19} /> };
    case "video":
      return { label: ext || "VIDEO", bg: "bg-purple-500/15 text-purple-400", icon: <FileVideo size={19} /> };
    case "audio":
      return { label: ext || "AUDIO", bg: "bg-pink-500/15 text-pink-400", icon: <FileAudio size={19} /> };
    default:
      return { label: ext || "FILE", bg: "bg-[var(--chat-subtle)] text-[var(--chat-secondary)]", icon: <FileText size={19} /> };
  }
}

function ImageLightbox({
  cid,
  file,
  onClose,
  onDownload,
}: {
  cid: string;
  file: Attachment;
  onClose: () => void;
  onDownload: (fid: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const url = chatApi.fileContentUrl(cid, file.id);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className="fixed inset-0 z-[200] flex flex-col bg-black/90 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-4 pb-3 text-white" onClick={e => e.stopPropagation()}>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{file.name}</p>
          <p className="text-xs text-[var(--chat-secondary)]">{formatFileSize(file.size)}</p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-[var(--chat-subtle)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--chat-subtle-strong)]"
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
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={e => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={file.name} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      </div>
    </div>
  );
}

function AttachmentGallery({
  cid,
  attachments,
  onDownload,
  onPreviewImage,
}: {
  cid: string;
  attachments: Attachment[];
  onDownload: (fid: string) => void;
  onPreviewImage: (file: Attachment) => void;
}) {
  const images = attachments.filter(f => classifyFile(f) === "image");
  const videos = attachments.filter(f => classifyFile(f) === "video");
  const audios = attachments.filter(f => classifyFile(f) === "audio");
  const docs = attachments.filter(f => !["image", "video", "audio"].includes(classifyFile(f)));

  return (
    <div className="mt-1.5 space-y-2">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? "max-w-sm grid-cols-1" : "max-w-lg grid-cols-2"}`}>
          {images.map(file => {
            const url = chatApi.fileContentUrl(cid, file.id);
            return (
              <div
                key={file.id}
                className="group/img relative overflow-hidden rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)]"
              >
                <button
                  type="button"
                  onClick={() => onPreviewImage(file)}
                  className="block w-full text-left focus:outline-none"
                  title={`Click to view ${file.name}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={file.name}
                    loading="lazy"
                    className={`w-full object-cover transition duration-200 group-hover/img:scale-[1.01] ${images.length === 1 ? "max-h-80" : "h-44"}`}
                  />
                </button>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition group-hover/img:opacity-100">
                  <span className="truncate text-[11px] font-medium text-white">{file.name}</span>
                  <div className="pointer-events-auto flex items-center gap-1">
                    <button type="button" aria-label={`Zoom ${file.name}`} onClick={() => onPreviewImage(file)} className="rounded bg-black/60 p-1 text-white hover:bg-black/90">
                      <ZoomIn size={13} />
                    </button>
                    <button type="button" aria-label={`Download ${file.name}`} onClick={() => onDownload(file.id)} className="rounded bg-black/60 p-1 text-white hover:bg-black/90">
                      <Download size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {videos.map(file => {
        const url = chatApi.fileContentUrl(cid, file.id);
        return (
          <div key={file.id} className="max-w-md overflow-hidden rounded-lg border border-[var(--chat-border)] bg-black">
            <video src={url} controls preload="metadata" className="max-h-72 w-full bg-black" />
            <div className="flex items-center justify-between gap-2 bg-[var(--chat-surface)] px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileVideo size={14} className="shrink-0 text-purple-400" />
                <span className="truncate font-medium text-[var(--chat-text)]" title={file.name}>{file.name}</span>
                <span className="shrink-0 text-[10px] text-[var(--chat-muted)]">{formatFileSize(file.size)}</span>
              </div>
              <button type="button" aria-label={`Download ${file.name}`} onClick={() => onDownload(file.id)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
                <Download size={14} />
              </button>
            </div>
          </div>
        );
      })}

      {audios.map(file => {
        const url = chatApi.fileContentUrl(cid, file.id);
        return (
          <div key={file.id} className="max-w-sm rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileAudio size={14} className="shrink-0 text-pink-400" />
                <span className="truncate font-medium text-[var(--chat-text)]" title={file.name}>{file.name}</span>
                <span className="shrink-0 text-[10px] text-[var(--chat-muted)]">{formatFileSize(file.size)}</span>
              </div>
              <button type="button" aria-label={`Download ${file.name}`} onClick={() => onDownload(file.id)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
                <Download size={14} />
              </button>
            </div>
            <audio src={url} controls preload="metadata" className="h-9 w-full" />
          </div>
        );
      })}

      {docs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {docs.map(file => {
            const cat = classifyFile(file);
            const meta = fileBadgeMeta(cat, file.name);
            return (
              <div
                key={file.id}
                className="flex w-full max-w-sm items-center gap-3 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3 py-2.5 transition hover:border-[var(--chat-border-strong)]"
              >
                <button
                  type="button"
                  onClick={() => onPreviewImage(file)}
                  title={`Click to preview ${file.name}`}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none cursor-pointer"
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${meta.bg}`}>
                    {meta.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[var(--chat-text)] hover:underline" title={file.name}>{file.name}</p>
                    <p className="text-[11px] text-[var(--chat-muted)]">{meta.label} · {formatFileSize(file.size)}</p>
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" title="Preview file" aria-label={`Preview ${file.name}`} onClick={() => onPreviewImage(file)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
                    <Eye size={14} />
                  </button>
                  <button type="button" title="Download file" aria-label={`Download ${file.name}`} onClick={() => onDownload(file.id)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
                    <Download size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ReceiptMember {
  id: string;
  name: string;
  avatar?: string | null;
}

function ReadReceiptsModal({
  message,
  seen,
  unseen,
  onClose,
}: {
  message: ChatMessage;
  seen: ReceiptMember[];
  unseen: ReceiptMember[];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const total = seen.length + unseen.length;
  const renderMemberRow = (m: ReceiptMember, hasSeen: boolean) => {
    const imgUrl = resolveAvatarUrl(m.avatar);
    const initials = m.name.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() || "").join("") || "?";
    return (
      <div key={m.id} className="flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-[var(--chat-subtle)]">
        <div className="flex min-w-0 items-center gap-2.5">
          {imgUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={imgUrl} alt={m.name} className="h-7 w-7 shrink-0 rounded-md object-cover" />
          ) : (
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${avatarColorFor(m.name)}`}>
              {initials}
            </span>
          )}
          <span className="truncate text-sm font-medium text-[var(--chat-text)]">{m.name}</span>
        </div>
        {hasSeen ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--chat-link)]">
            <CheckCheck size={13} /> Seen
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--chat-muted)]">
            <Clock size={12} /> Unread
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Message read receipts"
        className="flex max-h-[80vh] w-full max-w-md flex-col rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-5 text-[var(--chat-text)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[var(--chat-heading)]">Read receipts</h2>
            <p className="text-xs text-[var(--chat-muted)]">Seen by {seen.length} of {total} members</p>
          </div>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]">
            <X size={18} />
          </button>
        </div>

        <p className="mb-4 line-clamp-2 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3 py-2 text-xs text-[var(--chat-secondary)]">
          {message.text || (message.attachments.length ? `📎 ${message.attachments.map(a => a.name).join(", ")}` : "Message")}
        </p>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-link)]">
              <CheckCheck size={13} />
              Seen ({seen.length})
            </p>
            {seen.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[var(--chat-muted)]">No one has read this message yet.</p>
            ) : (
              <div className="space-y-0.5">{seen.map(m => renderMemberRow(m, true))}</div>
            )}
          </div>

          <div className="border-t border-[var(--chat-border)] pt-3">
            <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-muted)]">
              <Clock size={12} />
              Not seen yet ({unseen.length})
            </p>
            {unseen.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-emerald-500">Everyone in this conversation has read this message!</p>
            ) : (
              <div className="space-y-0.5">{unseen.map(m => renderMemberRow(m, false))}</div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function Message({
  message,
  compact = false,
  memberNames = [],
  avatarSrc = null,
  seenBy = [],
  totalRecipients = 0,
  isLatestOwn = false,
  isDm = true,
  update,
  onThread,
  onPinChange,
  onForward,
  onShowReceipts,
  discard,
  onPreviewImage,
}: {
  message: ChatMessage;
  compact?: boolean;
  memberNames?: string[];
  avatarSrc?: string | null;
  seenBy?: string[];
  totalRecipients?: number;
  isLatestOwn?: boolean;
  isDm?: boolean;
  update: (m: ChatMessage) => void;
  onThread?: (m: ChatMessage) => void;
  onPinChange?: () => void;
  onForward?: (m: ChatMessage) => void;
  onShowReceipts?: (m: ChatMessage) => void;
  discard: (id: string) => void;
  onPreviewImage: (cid: string, file: Attachment) => void;
}) {
  const { uid, refreshReminders, notificationPermission, enableDesktopNotifications } = useChat();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.text);
  const [reactions, setReactions] = useState(false);
  const [moreEmojis, setMoreEmojis] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const [customRemindOpen, setCustomRemindOpen] = useState(false);
  const [customRemindAt, setCustomRemindAt] = useState("");
  const [remindNote, setRemindNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const scheduleReminder = async (targetDate: Date, label?: string) => {
    setBusy(true);
    try {
      await chatApi.createReminder({
        conversationId: message.conversationId,
        messageId: message.id,
        remindAt: targetDate.toISOString(),
        note: remindNote.trim(),
      });
      await refreshReminders();
      if (notificationPermission === "default") {
        void enableDesktopNotifications();
      }
      setRemindOpen(false);
      setCustomRemindOpen(false);
      setRemindNote("");
      const niceTime = label || targetDate.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      toast.success(`Reminder set for ${niceTime}`);
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setBusy(false);
    }
  };

  const remindPresets = () => {
    const now = new Date();
    const tomorrow10 = new Date(now);
    tomorrow10.setDate(tomorrow10.getDate() + 1);
    tomorrow10.setHours(10, 0, 0, 0);
    const nextMon10 = new Date(now);
    const daysUntilMon = ((8 - nextMon10.getDay()) % 7) || 7;
    nextMon10.setDate(nextMon10.getDate() + daysUntilMon);
    nextMon10.setHours(10, 0, 0, 0);
    return [
      { label: "In 15 minutes", sub: new Date(now.getTime() + 15 * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), date: new Date(now.getTime() + 15 * 60000) },
      { label: "In 30 minutes", sub: new Date(now.getTime() + 30 * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), date: new Date(now.getTime() + 30 * 60000) },
      { label: "In 1 hour", sub: new Date(now.getTime() + 60 * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), date: new Date(now.getTime() + 60 * 60000) },
      { label: "In 3 hours", sub: new Date(now.getTime() + 180 * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), date: new Date(now.getTime() + 180 * 60000) },
      { label: "Tomorrow at 10:00 AM", sub: tomorrow10.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }), date: tomorrow10 },
      { label: "Next Monday at 10:00 AM", sub: nextMon10.toLocaleDateString([], { month: "short", day: "numeric" }), date: nextMon10 },
    ];
  };

  const copyText = async () => {
    if (!message.text) return;
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy message");
    }
  };

  const act = async (fn: () => Promise<ChatMessage>, notifyPin = false) => {
    setBusy(true);
    try {
      update(await fn());
      setEditing(false);
      if (notifyPin) onPinChange?.();
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setBusy(false);
    }
  };

  const download = async (fid: string) => {
    try {
      const { url } = await chatApi.download(message.conversationId, fid);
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

  const isOwn = message.senderId === uid;
  const timeStr = new Date(message.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  const hoverActions = !message.deletedAt && !message.delivery && !editing && (
    <div className={`relative inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-0.5 shadow-lg transition ${reactions || remindOpen ? "opacity-100" : "opacity-0 focus-within:opacity-100 group-hover:opacity-100"}`}>
      <button title="React" aria-label="Add reaction" onClick={() => { setRemindOpen(false); setReactions(!reactions); setMoreEmojis(false); }} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
        <Smile size={14} />
      </button>
      {onThread && (
        <button title="Reply in thread" aria-label="Reply in thread" onClick={() => onThread(message)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
          <MessageSquare size={14} />
        </button>
      )}
      <button
        disabled={busy}
        title="Remind me about this"
        aria-label="Remind me about this"
        onClick={() => { setReactions(false); setRemindOpen(prev => !prev); setCustomRemindOpen(false); }}
        className={`rounded p-1 hover:bg-[var(--chat-subtle)] ${remindOpen ? "text-[var(--chat-link)]" : "text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"}`}
      >
        <Clock size={14} />
      </button>
      <button
        disabled={busy}
        title={message.pinnedAt ? "Unpin message" : "Pin message"}
        aria-label={message.pinnedAt ? "Unpin message" : "Pin message"}
        onClick={() => void act(() => chatApi.pin(message.conversationId, message.id), true)}
        className={`rounded p-1 hover:bg-[var(--chat-subtle)] ${message.pinnedAt ? "text-[var(--chat-pinned-text)]" : "text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"}`}
      >
        {message.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
      {message.text && (
        <button title={copied ? "Copied!" : "Copy text"} aria-label="Copy message text" onClick={() => void copyText()} className={`rounded p-1 hover:bg-[var(--chat-subtle)] ${copied ? "text-emerald-500" : "text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"}`}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      )}
      {onForward && message.text && (
        <button title="Forward message" aria-label="Forward message" onClick={() => onForward(message)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
          <Forward size={14} />
        </button>
      )}
      {isOwn && (
        <>
          <button title="Edit message" aria-label="Edit message" onClick={() => { setText(message.text); setEditing(true); }} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
            <Pencil size={14} />
          </button>
          <button
            disabled={busy}
            title="Delete message"
            aria-label="Delete message"
            onClick={async () => {
              const { isConfirmed } = await ConfirmPopup({
                title: "Delete message?",
                text: "This message will be permanently removed for everyone.",
                btnTxt: "Delete",
                variant: "danger",
              });
              if (isConfirmed) void act(() => chatApi.delete(message.conversationId, message.id), !!message.pinnedAt);
            }}
            className="rounded p-1 text-[#E06C75] hover:bg-red-500/15"
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
      {remindOpen && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] p-2 shadow-2xl">
          <div className="mb-1.5 flex items-center justify-between px-2 pt-0.5">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--chat-muted)]">
              <BellRing size={12} className="text-[var(--chat-link)]" />
              Remind me
            </span>
            <button type="button" onClick={() => setRemindOpen(false)} className="rounded p-0.5 text-[var(--chat-muted)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]">
              <X size={13} />
            </button>
          </div>
          {!customRemindOpen ? (
            <div className="space-y-0.5">
              {remindPresets().map(preset => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={busy}
                  onClick={() => void scheduleReminder(preset.date, preset.label)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--chat-text)] transition hover:bg-[var(--chat-subtle)] cursor-pointer"
                >
                  <span className="font-medium">{preset.label}</span>
                  <span className="text-[10.5px] text-[var(--chat-muted)]">{preset.sub}</span>
                </button>
              ))}
              <div className="my-1 border-t border-[var(--chat-border)]" />
              <button
                type="button"
                onClick={() => {
                  const defaultDt = new Date(Date.now() + 60 * 60000);
                  const pad = (n: number) => String(n).padStart(2, "0");
                  const localIso = `${defaultDt.getFullYear()}-${pad(defaultDt.getMonth() + 1)}-${pad(defaultDt.getDate())}T${pad(defaultDt.getHours())}:${pad(defaultDt.getMinutes())}`;
                  setCustomRemindAt(localIso);
                  setCustomRemindOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--chat-link)] hover:bg-[var(--chat-subtle)] cursor-pointer"
              >
                <span>Custom date &amp; time…</span>
                <Clock size={12} />
              </button>
            </div>
          ) : (
            <div className="space-y-2 p-1.5">
              <label className="block text-[11px] font-medium text-[var(--chat-secondary)]">
                When
                <input
                  type="datetime-local"
                  value={customRemindAt}
                  onChange={e => setCustomRemindAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-canvas)] px-2.5 py-1.5 text-xs text-[var(--chat-heading)] outline-none focus:border-[var(--chat-accent)]"
                />
              </label>
              <label className="block text-[11px] font-medium text-[var(--chat-secondary)]">
                Note <span className="text-[var(--chat-muted)]">(optional)</span>
                <input
                  type="text"
                  maxLength={280}
                  value={remindNote}
                  onChange={e => setRemindNote(e.target.value)}
                  placeholder="e.g. Follow up with client"
                  className="mt-1 w-full rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-canvas)] px-2.5 py-1.5 text-xs text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none focus:border-[var(--chat-accent)]"
                />
              </label>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCustomRemindOpen(false)}
                  className="rounded-lg px-2.5 py-1 text-xs text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy || !customRemindAt}
                  onClick={() => {
                    const dt = new Date(customRemindAt);
                    if (Number.isNaN(dt.getTime())) { toast.error("Invalid date/time"); return; }
                    void scheduleReminder(dt);
                  }}
                  className="rounded-lg bg-[var(--chat-accent)] px-3 py-1 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40"
                >
                  Set reminder
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {reactions && (
        <div className="absolute left-0 top-full z-30 mt-1 rounded-xl border border-[var(--chat-border)] bg-[var(--chat-surface)] p-2 shadow-2xl">
          <div className="flex items-center gap-1">
            {QUICK_EMOJIS.map(emoji => (
              <button key={emoji} disabled={busy} aria-label={`React ${emoji}`} onClick={() => { setReactions(false); void act(() => chatApi.reaction(message.conversationId, message.id, emoji)); }} className="rounded p-1.5 text-base hover:bg-[var(--chat-subtle)]">
                {emoji}
              </button>
            ))}
            <button type="button" onClick={() => setMoreEmojis(prev => !prev)} className="rounded px-2 py-1 text-[11px] font-medium text-[var(--chat-link)] hover:bg-[var(--chat-subtle)]">
              {moreEmojis ? "Less" : "More"}
            </button>
          </div>
          {moreEmojis && (
            <div className="mt-2 max-h-48 w-64 space-y-2 overflow-y-auto border-t border-[var(--chat-border)] pt-2">
              {EMOJI_GROUPS.slice(1).map(group => (
                <div key={group.label}>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--chat-muted)]">{group.label}</p>
                  <div className="grid grid-cols-6 gap-1">
                    {group.emojis.map(emoji => (
                      <button key={emoji} disabled={busy} onClick={() => { setReactions(false); setMoreEmojis(false); void act(() => chatApi.reaction(message.conversationId, message.id, emoji)); }} className="flex h-8 w-8 items-center justify-center rounded text-base hover:bg-[var(--chat-subtle)]">
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <article
      className={`group relative flex gap-2.5 px-5 transition-colors ${message.pinnedAt
        ? "bg-[var(--chat-pinned-bg)] hover:bg-[var(--chat-pinned-hover)]"
        : "hover:bg-[var(--chat-hover)]"
        } ${compact ? "py-0.5" : "mt-[1px] py-1.5"} ${message.delivery ? "opacity-65" : ""}`}
    >
      {/* Slack 36px Avatar / Compact Time Gutter */}
      {compact ? (
        <span className="flex w-9 shrink-0 items-start justify-end pt-1 text-[11px] text-[var(--chat-muted)] opacity-0 transition group-hover:opacity-100">
          {new Date(message.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/, "")}
        </span>
      ) : (
        <Avatar name={message.senderName} src={avatarSrc} />
      )}

      {/* Slack Message Body Column */}
      <div className="min-w-0 max-w-4xl flex-1">
        {message.pinnedAt && (
          <div className="mb-0.5 flex items-center gap-1 text-[12px] font-medium text-[var(--chat-pinned-text)]">
            <Pin size={11} />
            <span>Pinned{message.pinnedBy ? ` by ${message.pinnedBy}` : ""}</span>
          </div>
        )}

        {!compact && (
          <div className="flex flex-wrap items-baseline gap-2 leading-[1.2]">
            <span className="text-[15px] font-bold leading-[1.2] text-[var(--chat-heading)]">{message.senderName}</span>
            <time className="text-[12px] leading-none text-[var(--chat-muted)]" dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()}>
              {timeStr}
            </time>
            {message.editedAt && !message.deletedAt && <span className="text-[12px] leading-none text-[var(--chat-muted)]">(edited)</span>}
            {isOwn && !message.delivery && (
              !isDm && onShowReceipts && totalRecipients > 0 ? (
                <button
                  type="button"
                  onClick={() => onShowReceipts(message)}
                  title={seenBy.length > 0 ? `Seen by ${seenBy.length}/${totalRecipients} · Click for details` : `Not seen yet (0/${totalRecipients}) · Click for details`}
                  className={`inline-flex translate-y-[1px] items-center gap-0.5 rounded px-1 py-0.5 text-[11px] transition hover:bg-[var(--chat-subtle)] cursor-pointer ${seenBy.length > 0 ? "text-[var(--chat-link)]" : "text-[var(--chat-muted)]"}`}
                >
                  {seenBy.length > 0 ? <CheckCheck size={13} /> : <Check size={12} />}
                  <span className="font-medium">{seenBy.length}/{totalRecipients}</span>
                </button>
              ) : (
                <span
                  title={seenBy.length > 0 ? `Seen by ${seenBy.join(", ")}` : "Sent"}
                  className={`inline-flex translate-y-[1px] items-center ${seenBy.length > 0 ? "text-[var(--chat-link)]" : "text-[var(--chat-muted)]"}`}
                >
                  {seenBy.length > 0 ? <CheckCheck size={13} /> : <Check size={12} />}
                </span>
              )
            )}
            <span className="-my-1.5 inline-flex self-center">{hoverActions}</span>
          </div>
        )}

        {editing ? (
          <div className="mt-1.5 max-w-xl rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] p-2.5">
            <textarea
              aria-label="Edit message"
              value={text}
              onChange={e => setText(e.target.value)}
              maxLength={10000}
              className="w-full rounded border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-2 text-sm text-[var(--chat-text)] outline-none"
            />
            <div className="mt-2 flex gap-2">
              <button disabled={busy || !text.trim()} onClick={() => void act(() => chatApi.edit(message.conversationId, message.id, text.trim(), message.version))} className="rounded bg-[var(--chat-accent)] px-3 py-1 text-xs font-medium text-white hover:bg-[var(--chat-accent-hover)]">
                Save
              </button>
              <button onClick={() => setEditing(false)} className="text-xs text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <div className={compact ? "flex flex-wrap items-start gap-x-3 gap-y-0.5" : ""}>
              {message.text && (
                <div className="min-w-0 max-w-full">
                  <FormattedMessageText text={message.text} memberNames={memberNames} />
                </div>
              )}
              {compact && hoverActions}
            </div>
            {message.attachments.length > 0 && (
              <AttachmentGallery
                cid={message.conversationId}
                attachments={message.attachments}
                onDownload={fid => void download(fid)}
                onPreviewImage={file => onPreviewImage(message.conversationId, file)}
              />
            )}
            {Object.keys(message.reactions).length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {Object.entries(message.reactions).map(([emoji, users]) => (
                  <button
                    key={emoji}
                    disabled={busy}
                    onClick={() => void act(() => chatApi.reaction(message.conversationId, message.id, emoji))}
                    aria-label={`${emoji}, ${users.length} reactions`}
                    className={`rounded-full border px-2 py-0.5 text-[13px] transition ${users.includes(uid)
                      ? "border-[var(--chat-accent)] bg-[var(--chat-accent)]/15 font-medium text-[var(--chat-link)]"
                      : "border-[var(--chat-border)] bg-[var(--chat-surface)] text-[var(--chat-text)] hover:border-[var(--chat-border-strong)]"
                      }`}
                  >
                    {emoji} {users.length}
                  </button>
                ))}
              </div>
            )}
            {onThread && message.replyCount > 0 && (
              <button onClick={() => onThread(message)} className="mt-1 text-[13px] font-semibold text-[var(--chat-link)] hover:underline">
                {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"}
              </button>
            )}
            {isLatestOwn && !message.delivery && (
              !isDm && onShowReceipts && totalRecipients > 0 ? (
                <button
                  type="button"
                  onClick={() => onShowReceipts(message)}
                  title="Click to see who read this message"
                  className={`mt-0.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11.5px] font-medium transition hover:bg-[var(--chat-subtle)] hover:underline cursor-pointer ${seenBy.length > 0 ? "text-[var(--chat-link)]" : "text-[var(--chat-muted)]"}`}
                >
                  {seenBy.length > 0 ? <CheckCheck size={12} /> : <Check size={12} />}
                  <span>Seen by {seenBy.length}/{totalRecipients}</span>
                </button>
              ) : (
                <div
                  title={seenBy.length > 0 ? `Seen by ${seenBy.join(", ")}` : "Sent · Not seen yet"}
                  className={`mt-0.5 inline-flex items-center gap-1 text-[11.5px] ${seenBy.length > 0 ? "text-[var(--chat-link)]" : "text-[var(--chat-muted)]"}`}
                >
                  {seenBy.length > 0 ? (
                    <>
                      <CheckCheck size={12} />
                      <span>{isDm ? "Seen" : `Seen by ${seenBy.length}`}</span>
                    </>
                  ) : (
                    <span>Sent</span>
                  )}
                </div>
              )
            )}
          </>
        )}

        {message.delivery === "sending" && <span className="mt-0.5 block text-[11px] text-[var(--chat-muted)]">Sending…</span>}
        {message.delivery === "failed" && (
          <span className="mt-0.5 block text-xs text-[#E06C75]">
            Delivery unconfirmed · retry from composer{" "}
            <button onClick={() => discard(message.clientId)} className="ml-1 underline">Dismiss</button>
          </span>
        )}
      </div>
    </article>
  );
}

export default function MessageList({
  messages,
  loading,
  hasMore,
  loadOlder,
  update,
  discard,
  onThread,
  onRead,
  onPinChange,
  onForward,
  memberNames = [],
  memberMap = {},
  avatarMap = {},
  readMap = {},
  isDm = true,
  unreadAfterSeq = null,
}: {
  messages: ChatMessage[];
  loading: boolean;
  hasMore: boolean;
  loadOlder: () => Promise<void>;
  update: (message: ChatMessage) => void;
  discard: (id: string) => void;
  onThread?: (message: ChatMessage) => void;
  onRead?: (seq: number) => void;
  onPinChange?: () => void;
  onForward?: (message: ChatMessage) => void;
  memberNames?: string[];
  memberMap?: Record<string, string>;
  avatarMap?: Record<string, string>;
  readMap?: Record<string, number>;
  isDm?: boolean;
  unreadAfterSeq?: number | null;
}) {
  const { uid } = useChat();
  const box = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const lastRead = useRef(0);
  const readRef = useRef(onRead);
  const [showJump, setShowJump] = useState(false);
  const [lightbox, setLightbox] = useState<{ cid: string; file: Attachment } | null>(null);
  const [receiptMsg, setReceiptMsg] = useState<ChatMessage | null>(null);

  useEffect(() => { readRef.current = onRead; }, [onRead]);

  useEffect(() => {
    if (bottom.current && box.current) box.current.scrollTop = box.current.scrollHeight;
    const seq = Math.max(0, ...messages.filter(m => !m.delivery).map(m => m.seq));
    if (bottom.current && document.visibilityState === "visible" && seq > lastRead.current) {
      lastRead.current = seq;
      readRef.current?.(seq);
    }
  }, [messages]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !bottom.current) return;
      const seq = Math.max(0, ...messages.filter(m => !m.delivery).map(m => m.seq));
      if (seq > lastRead.current) {
        lastRead.current = seq;
        readRef.current?.(seq);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [messages]);

  const visibleMessages = messages.filter(m => !m.deletedAt);
  const latestOwnId = [...visibleMessages].reverse().find(m => m.senderId === uid && !m.delivery)?.id;
  const firstUnreadId =
    unreadAfterSeq !== null
      ? visibleMessages.find(m => !m.delivery && m.seq > unreadAfterSeq && m.senderId !== uid)?.id
      : undefined;

  const older = async () => {
    if (!box.current) return;
    const height = box.current.scrollHeight;
    bottom.current = false;
    await loadOlder();
    requestAnimationFrame(() => { if (box.current) box.current.scrollTop += box.current.scrollHeight - height; });
  };

  const jumpToLatest = () => {
    if (!box.current) return;
    box.current.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" });
    bottom.current = true;
    setShowJump(false);
  };

  const downloadFromLightbox = async (cid: string, fid: string) => {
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

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-[var(--chat-canvas)]">
      <div
        ref={box}
        role="log"
        aria-label="Messages"
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-3"
        onScroll={() => {
          if (!box.current) return;
          const distFromBottom = box.current.scrollHeight - box.current.scrollTop - box.current.clientHeight;
          bottom.current = distFromBottom < 80;
          setShowJump(distFromBottom > 260);
          if (bottom.current && document.visibilityState === "visible") {
            const seq = Math.max(0, ...messages.filter(m => !m.delivery).map(m => m.seq));
            if (seq > lastRead.current) { lastRead.current = seq; readRef.current?.(seq); }
          }
        }}
      >
        <div className="w-full">
          {hasMore && (
            <div className="mb-3 text-center">
              <button disabled={loading} onClick={() => void older()} className="rounded-full border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-4 py-1 text-xs text-[var(--chat-secondary)] hover:border-[var(--chat-border-strong)] hover:text-[var(--chat-heading)]">
                {loading ? "Loading…" : "Load earlier messages"}
              </button>
            </div>
          )}
          {loading && !visibleMessages.length ? (
            <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-[var(--chat-link)]" /></div>
          ) : !visibleMessages.length ? (
            <div className="flex h-60 flex-col items-center justify-center gap-2 px-5 text-center">
              <MessageSquare className="text-[var(--chat-link)]" size={28} />
              <p className="text-sm font-semibold text-[var(--chat-heading)]">Start the conversation</p>
              <p className="text-xs text-[var(--chat-muted)]">Send a message, share files, or paste an image.</p>
            </div>
          ) : (
            visibleMessages.map((message, index) => {
              const prev = index > 0 ? visibleMessages[index - 1] : null;
              const showDate = !prev || new Date(prev.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
              const showUnreadDivider = Boolean(firstUnreadId && message.id === firstUnreadId);
              const isCompact =
                !showDate &&
                !showUnreadDivider &&
                !!prev &&
                prev.senderId === message.senderId &&
                !message.pinnedAt &&
                new Date(message.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
              const seenBy =
                message.senderId === uid && !message.delivery
                  ? Object.entries(readMap)
                    .filter(([readerId, seq]) => readerId !== uid && seq >= message.seq)
                    .map(([readerId]) => memberMap[readerId] || "Teammate")
                  : [];
              const totalRecipients = !isDm ? Object.keys(memberMap).filter(id => id !== message.senderId).length : 0;
              const isLatestOwn = message.id === latestOwnId;
              return (
                <div key={`${message.senderId}:${message.clientId}`}>
                  {showDate && (
                    <div className="my-3 flex items-center">
                      <span className="h-px flex-1 bg-[var(--chat-border)]" />
                      <span className="rounded-full border border-[var(--chat-border-strong)] bg-[var(--chat-canvas)] px-3.5 py-0.5 text-[11.5px] font-semibold text-[var(--chat-text)]">
                        {formatSlackDate(message.createdAt)}
                      </span>
                      <span className="h-px flex-1 bg-[var(--chat-border)]" />
                    </div>
                  )}
                  {showUnreadDivider && (
                    <div className="my-2 flex items-center gap-2 px-5">
                      <span className="h-px flex-1 bg-[#E01E5A]" />
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#E01E5A]">New</span>
                      <span className="h-px flex-1 bg-[#E01E5A]" />
                    </div>
                  )}
                  <Message
                    message={message}
                    compact={isCompact}
                    memberNames={memberNames}
                    avatarSrc={avatarMap[message.senderId] || null}
                    seenBy={seenBy}
                    totalRecipients={totalRecipients}
                    isLatestOwn={isLatestOwn}
                    isDm={isDm}
                    update={update}
                    discard={discard}
                    onThread={onThread}
                    onPinChange={onPinChange}
                    onForward={onForward}
                    onShowReceipts={!isDm ? m => setReceiptMsg(m) : undefined}
                    onPreviewImage={(cid, file) => setLightbox({ cid, file })}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--chat-heading)] shadow-xl transition hover:bg-[var(--chat-hover)] cursor-pointer"
        >
          <ArrowDown size={13} />
          <span>Jump to latest</span>
        </button>
      )}

      {lightbox && (
        <FilePreviewModal
          cid={lightbox.cid}
          file={lightbox.file}
          onClose={() => setLightbox(null)}
          onDownload={fid => void downloadFromLightbox(lightbox.cid, fid)}
        />
      )}

      {receiptMsg && !isDm && (() => {
        const recipients = Object.entries(memberMap)
          .filter(([id]) => id !== receiptMsg.senderId)
          .map(([id, name]) => ({ id, name: name || "Teammate", avatar: avatarMap[id] || null }));
        const seen = recipients.filter(r => (readMap[r.id] || 0) >= receiptMsg.seq);
        const unseen = recipients.filter(r => (readMap[r.id] || 0) < receiptMsg.seq);
        return (
          <ReadReceiptsModal
            message={receiptMsg}
            seen={seen}
            unseen={unseen}
            onClose={() => setReceiptMsg(null)}
          />
        );
      })()}
    </div>
  );
}
