"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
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

const AVATAR_PALETTE = [
  "from-cyan-500/15 to-teal-500/20 text-cyan-800 dark:from-cyan-500/20 dark:to-teal-500/25 dark:text-cyan-200",
  "from-indigo-500/15 to-blue-500/20 text-indigo-800 dark:from-indigo-500/20 dark:to-blue-500/25 dark:text-indigo-200",
  "from-violet-500/15 to-purple-500/20 text-violet-800 dark:from-violet-500/20 dark:to-purple-500/25 dark:text-violet-200",
  "from-emerald-500/15 to-teal-500/20 text-emerald-800 dark:from-emerald-500/20 dark:to-teal-500/25 dark:text-emerald-200",
  "from-amber-500/15 to-orange-500/20 text-amber-800 dark:from-amber-500/20 dark:to-orange-500/25 dark:text-amber-200",
  "from-rose-500/15 to-pink-500/20 text-rose-800 dark:from-rose-500/20 dark:to-pink-500/25 dark:text-rose-200",
];

function avatarToneFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function Avatar({ name, isOwn = false }: { name: string; isOwn?: boolean }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(n => n[0]?.toUpperCase() || "")
      .join("") || "?";
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold shadow-2xs ${
        isOwn
          ? "bg-[#01728e] text-white dark:bg-cyan-600"
          : `bg-gradient-to-br ${avatarToneFor(name)}`
      }`}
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
      return { label: "PDF", bg: "bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400", icon: <FileText size={20} /> };
    case "excel":
      return { label: ext || "SHEET", bg: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400", icon: <FileSpreadsheet size={20} /> };
    case "word":
      return { label: ext || "DOC", bg: "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400", icon: <FileText size={20} /> };
    case "ppt":
      return { label: ext || "SLIDES", bg: "bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400", icon: <Presentation size={20} /> };
    case "archive":
      return { label: ext || "ZIP", bg: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400", icon: <FileArchive size={20} /> };
    case "code":
      return { label: ext || "TEXT", bg: "bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400", icon: <FileCode2 size={20} /> };
    case "video":
      return { label: ext || "VIDEO", bg: "bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400", icon: <FileVideo size={20} /> };
    case "audio":
      return { label: ext || "AUDIO", bg: "bg-pink-50 text-pink-600 dark:bg-pink-950/60 dark:text-pink-400", icon: <FileAudio size={20} /> };
    default:
      return { label: ext || "FILE", bg: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300", icon: <FileText size={20} /> };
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
      className="fixed inset-0 z-[200] flex flex-col bg-slate-950/90 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-4 pb-3 text-white" onClick={e => e.stopPropagation()}>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{file.name}</p>
          <p className="text-xs text-slate-300">{formatFileSize(file.size)}</p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
          >
            <ExternalLink size={14} /> Open
          </a>
          <button
            type="button"
            onClick={() => onDownload(file.id)}
            className="flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
          >
            <Download size={14} /> Download
          </button>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={e => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={file.name}
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
        />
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
    <div className="mt-2 space-y-2.5">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? "max-w-sm grid-cols-1" : "max-w-lg grid-cols-2"}`}>
          {images.map(file => {
            const url = chatApi.fileContentUrl(cid, file.id);
            return (
              <div
                key={file.id}
                className="group/img relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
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
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition group-hover/img:opacity-100">
                  <span className="truncate text-[11px] font-medium text-white">{file.name}</span>
                  <div className="pointer-events-auto flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Zoom ${file.name}`}
                      onClick={() => onPreviewImage(file)}
                      className="rounded-md bg-black/50 p-1 text-white hover:bg-black/80"
                    >
                      <ZoomIn size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Download ${file.name}`}
                      onClick={() => onDownload(file.id)}
                      className="rounded-md bg-black/50 p-1 text-white hover:bg-black/80"
                    >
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
          <div
            key={file.id}
            className="max-w-md overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-700"
          >
            <video src={url} controls preload="metadata" className="max-h-72 w-full bg-black" />
            <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 text-xs dark:bg-slate-800">
              <div className="flex min-w-0 items-center gap-2">
                <FileVideo size={15} className="shrink-0 text-purple-600" />
                <span className="truncate font-medium text-slate-700 dark:text-slate-200" title={file.name}>{file.name}</span>
                <span className="shrink-0 text-[10px] text-slate-400">{formatFileSize(file.size)}</span>
              </div>
              <button
                type="button"
                aria-label={`Download ${file.name}`}
                onClick={() => onDownload(file.id)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-cyan-700 dark:hover:bg-slate-700"
              >
                <Download size={14} />
              </button>
            </div>
          </div>
        );
      })}

      {audios.map(file => {
        const url = chatApi.fileContentUrl(cid, file.id);
        return (
          <div
            key={file.id}
            className="max-w-sm rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800"
          >
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileAudio size={15} className="shrink-0 text-pink-600" />
                <span className="truncate font-medium text-slate-700 dark:text-slate-200" title={file.name}>{file.name}</span>
                <span className="shrink-0 text-[10px] text-slate-400">{formatFileSize(file.size)}</span>
              </div>
              <button
                type="button"
                aria-label={`Download ${file.name}`}
                onClick={() => onDownload(file.id)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-cyan-700 dark:hover:bg-slate-700"
              >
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
            const inlineUrl = chatApi.fileContentUrl(cid, file.id);
            const isPdf = cat === "pdf";
            return (
              <div
                key={file.id}
                className="flex w-full max-w-sm items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 transition hover:border-cyan-500/70 dark:border-slate-700 dark:bg-slate-800"
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${meta.bg}`}>
                  {meta.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100" title={file.name}>
                    {file.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {meta.label} · {formatFileSize(file.size)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {isPdf && (
                    <a
                      href={inlineUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Preview PDF"
                      aria-label={`Preview ${file.name}`}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-cyan-700 dark:hover:bg-slate-700 dark:hover:text-cyan-300"
                    >
                      <ExternalLink size={15} />
                    </a>
                  )}
                  <button
                    type="button"
                    title="Download file"
                    aria-label={`Download ${file.name}`}
                    onClick={() => onDownload(file.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-cyan-700 dark:hover:bg-slate-700 dark:hover:text-cyan-300"
                  >
                    <Download size={15} />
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

function Message({
  message,
  compact = false,
  memberNames = [],
  seenBy = [],
  isLatestOwn = false,
  isDm = true,
  update,
  onThread,
  onPinChange,
  onForward,
  discard,
  onPreviewImage,
}: {
  message: ChatMessage;
  compact?: boolean;
  memberNames?: string[];
  seenBy?: string[];
  isLatestOwn?: boolean;
  isDm?: boolean;
  update: (m: ChatMessage) => void;
  onThread?: (m: ChatMessage) => void;
  onPinChange?: () => void;
  onForward?: (m: ChatMessage) => void;
  discard: (id: string) => void;
  onPreviewImage: (cid: string, file: Attachment) => void;
}) {
  const { uid } = useChat();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.text);
  const [reactions, setReactions] = useState(false);
  const [moreEmojis, setMoreEmojis] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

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
  const timeStr = new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const hoverActions = !message.deletedAt && !message.delivery && !editing && (
    <div className="relative inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200/90 bg-white p-0.5 shadow-xs opacity-0 transition focus-within:opacity-100 group-hover:opacity-100 dark:border-slate-700 dark:bg-slate-800">
      <button
        title="React"
        aria-label="Add reaction"
        onClick={() => { setReactions(!reactions); setMoreEmojis(false); }}
        className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <Smile size={14} />
      </button>
      {onThread && (
        <button
          title="Reply in thread"
          aria-label="Reply in thread"
          onClick={() => onThread(message)}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <MessageSquare size={14} />
        </button>
      )}
      <button
        disabled={busy}
        title={message.pinnedAt ? "Unpin message" : "Pin message"}
        aria-label={message.pinnedAt ? "Unpin message" : "Pin message"}
        onClick={() => void act(() => chatApi.pin(message.conversationId, message.id), true)}
        className={`rounded-md p-1 hover:bg-slate-100 dark:hover:bg-slate-700 ${
          message.pinnedAt ? "text-amber-600 dark:text-amber-400" : "text-slate-500 hover:text-slate-800 dark:text-slate-300"
        }`}
      >
        {message.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
      {message.text && (
        <button
          title={copied ? "Copied!" : "Copy text"}
          aria-label="Copy message text"
          onClick={() => void copyText()}
          className={`rounded-md p-1 hover:bg-slate-100 dark:hover:bg-slate-700 ${
            copied ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500 hover:text-slate-800 dark:text-slate-300"
          }`}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      )}
      {onForward && message.text && (
        <button
          title="Forward message"
          aria-label="Forward message"
          onClick={() => onForward(message)}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <Forward size={14} />
        </button>
      )}
      {isOwn && (
        <>
          <button
            title="Edit message"
            aria-label="Edit message"
            onClick={() => { setText(message.text); setEditing(true); }}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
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
            className="rounded-md p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
      {reactions && (
        <div className="absolute left-0 top-full z-30 mt-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center gap-1">
            {QUICK_EMOJIS.map(emoji => (
              <button
                key={emoji}
                disabled={busy}
                aria-label={`React ${emoji}`}
                onClick={() => { setReactions(false); void act(() => chatApi.reaction(message.conversationId, message.id, emoji)); }}
                className="rounded-lg p-1.5 text-base hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                {emoji}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMoreEmojis(prev => !prev)}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-cyan-700 hover:bg-slate-100 dark:text-cyan-300 dark:hover:bg-slate-700"
            >
              {moreEmojis ? "Less" : "More"}
            </button>
          </div>
          {moreEmojis && (
            <div className="mt-2 max-h-48 w-64 space-y-2 overflow-y-auto border-t border-slate-100 pt-2 dark:border-slate-700">
              {EMOJI_GROUPS.slice(1).map(group => (
                <div key={group.label}>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{group.label}</p>
                  <div className="grid grid-cols-6 gap-1">
                    {group.emojis.map(emoji => (
                      <button
                        key={emoji}
                        disabled={busy}
                        onClick={() => { setReactions(false); setMoreEmojis(false); void act(() => chatApi.reaction(message.conversationId, message.id, emoji)); }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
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
      className={`group relative flex gap-3 border-l-2 px-5 transition-colors ${
        message.pinnedAt
          ? "border-amber-400 bg-amber-50/50 hover:bg-amber-50/80 dark:bg-amber-950/20 dark:hover:bg-amber-950/30"
          : isOwn
            ? "border-cyan-600/45 bg-cyan-50/25 hover:bg-cyan-50/55 dark:border-cyan-500/40 dark:bg-cyan-950/15 dark:hover:bg-cyan-950/30"
            : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50"
      } ${compact ? "py-1" : "pt-3 pb-1.5"} ${message.delivery ? "opacity-65" : ""}`}
    >
      {/* Left Avatar / Compact Timestamp Gutter */}
      {compact ? (
        <span className="flex w-9 shrink-0 items-start justify-end pt-0.5 text-[10px] text-slate-400 opacity-0 transition group-hover:opacity-100">
          {timeStr}
        </span>
      ) : (
        <Avatar name={message.senderName} isOwn={isOwn} />
      )}

      {/* Message Content Column (always left-aligned, readable max-w-3xl) */}
      <div className="min-w-0 max-w-3xl flex-1">
        {message.pinnedAt && (
          <div className="mb-1 flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
            <Pin size={10} />
            <span>Pinned{message.pinnedBy ? ` by ${message.pinnedBy}` : ""}</span>
          </div>
        )}

        {!compact && (
          <div className="flex min-h-[26px] flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">{message.senderName}</span>
            {isOwn && (
              <span className="rounded-md bg-cyan-100/90 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200">
                You
              </span>
            )}
            <time className="text-[11px] text-slate-400" dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()}>
              {timeStr}
            </time>
            {message.editedAt && !message.deletedAt && <span className="text-[10px] text-slate-400">(edited)</span>}
            {isOwn && !message.delivery && (
              <span
                title={seenBy.length > 0 ? `Seen by ${seenBy.join(", ")}` : "Sent"}
                className={`inline-flex items-center gap-0.5 text-[11px] ${
                  seenBy.length > 0 ? "text-cyan-600 dark:text-cyan-400" : "text-slate-400"
                }`}
              >
                {seenBy.length > 0 ? <CheckCheck size={13} /> : <Check size={12} />}
              </span>
            )}
            <span className="ml-1">{hoverActions}</span>
          </div>
        )}

        {editing ? (
          <div className="mt-2 max-w-xl rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-slate-700 dark:bg-slate-800">
            <textarea
              aria-label="Edit message"
              value={text}
              onChange={e => setText(e.target.value)}
              maxLength={10000}
              className="w-full rounded-lg border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-600"
            />
            <div className="mt-2 flex gap-2">
              <button
                disabled={busy || !text.trim()}
                onClick={() => void act(() => chatApi.edit(message.conversationId, message.id, text.trim(), message.version))}
                className="rounded-lg bg-cyan-700 px-3 py-1 text-xs font-medium text-white hover:bg-cyan-800"
              >
                Save
              </button>
              <button onClick={() => setEditing(false)} className="text-xs text-slate-500 hover:text-slate-700">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <div className={compact ? "flex flex-wrap items-start gap-x-3 gap-y-1" : ""}>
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
              <div className="mt-1.5 flex flex-wrap gap-1">
                {Object.entries(message.reactions).map(([emoji, users]) => (
                  <button
                    key={emoji}
                    disabled={busy}
                    onClick={() => void act(() => chatApi.reaction(message.conversationId, message.id, emoji))}
                    aria-label={`${emoji}, ${users.length} reactions`}
                    className={`rounded-full border px-2 py-0.5 text-xs transition ${
                      users.includes(uid)
                        ? "border-cyan-400 bg-cyan-50 font-medium text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-600 dark:bg-slate-800"
                    }`}
                  >
                    {emoji} {users.length}
                  </button>
                ))}
              </div>
            )}
            {onThread && message.replyCount > 0 && (
              <button
                onClick={() => onThread(message)}
                className="mt-1.5 text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300"
              >
                {message.replyCount} {message.replyCount === 1 ? "reply" : "replies"} · Open thread
              </button>
            )}
            {isLatestOwn && !message.delivery && (
              <div
                title={seenBy.length > 0 ? `Seen by ${seenBy.join(", ")}` : "Sent · Not seen yet"}
                className={`mt-1 inline-flex items-center gap-1 text-[11px] font-medium ${
                  seenBy.length > 0 ? "text-cyan-600 dark:text-cyan-400" : "text-slate-400"
                }`}
              >
                {seenBy.length > 0 ? (
                  <>
                    <CheckCheck size={13} />
                    <span>{isDm ? "Seen" : `Seen by ${seenBy.length}`}</span>
                  </>
                ) : (
                  <>
                    <Check size={12} />
                    <span>Sent</span>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {message.delivery === "sending" && <span className="mt-0.5 block text-[11px] text-slate-400">Sending…</span>}
        {message.delivery === "failed" && (
          <span className="mt-0.5 block text-xs text-red-500">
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
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        role="log"
        aria-label="Messages"
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-white py-4 dark:bg-slate-900"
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
            <button
              disabled={loading}
              onClick={() => void older()}
              className="rounded-full border border-slate-200 px-4 py-1 text-xs text-slate-500 hover:border-cyan-500 dark:border-slate-600"
            >
              {loading ? "Loading…" : "Load earlier messages"}
            </button>
          </div>
        )}
        {loading && !visibleMessages.length ? (
          <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-cyan-600" /></div>
        ) : !visibleMessages.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-5 text-center">
            <MessageSquare className="text-cyan-600" size={32} />
            <p className="font-semibold">Start the conversation</p>
            <p className="text-sm text-slate-400">A little hello goes a long way.</p>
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
            const isLatestOwn = message.id === latestOwnId;
            return (
              <div key={`${message.senderId}:${message.clientId}`}>
                {showDate && (
                  <div className="my-4 flex items-center gap-3 px-5">
                    <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-700/80" />
                    <span className="rounded-full border border-slate-200/80 bg-slate-50 px-3 py-0.5 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      {new Date(message.createdAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                    </span>
                    <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-700/80" />
                  </div>
                )}
                {showUnreadDivider && (
                  <div className="my-3 flex items-center gap-2 px-5">
                    <span className="h-px flex-1 bg-rose-400/70 dark:bg-rose-500/60" />
                    <span className="rounded-full bg-rose-500 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white shadow-2xs">
                      New messages
                    </span>
                    <span className="h-px flex-1 bg-rose-400/70 dark:bg-rose-500/60" />
                  </div>
                )}
                <Message
                  message={message}
                  compact={isCompact}
                  memberNames={memberNames}
                  seenBy={seenBy}
                  isLatestOwn={isLatestOwn}
                  isDm={isDm}
                  update={update}
                  discard={discard}
                  onThread={onThread}
                  onPinChange={onPinChange}
                  onForward={onForward}
                  onPreviewImage={(cid, file) => setLightbox({ cid, file })}
                />
              </div>
            );
          })
        )}
        </div>
      </div>

      {/* Floating Jump to Latest Pill */}
      {showJump && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-lg backdrop-blur-xs transition hover:border-cyan-400 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200"
        >
          <ArrowDown size={13} />
          <span>Jump to latest</span>
        </button>
      )}

      {lightbox && (
        <ImageLightbox
          cid={lightbox.cid}
          file={lightbox.file}
          onClose={() => setLightbox(null)}
          onDownload={fid => void downloadFromLightbox(lightbox.cid, fid)}
        />
      )}
    </div>
  );
}
