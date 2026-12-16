"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Forward,
  Hash,
  Headphones,
  Info,
  Loader2,
  Lock,
  Phone,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SmilePlus,
  Sparkles,
  Star,
  Users,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { chatApi, chatError } from "@/src/services/chat.service";
import { conversationName, type ChatMessage, type Conversation, type SharedFile, type UserStatus } from "@/src/types/chat";
import { useChat } from "./ChatProvider";
import { useMessages } from "./useMessages";
import ChatComposer from "./ChatComposer";
import MessageList, { classifyFile, formatFileSize } from "./MessageList";
import ConversationDialog from "./ConversationDialog";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { FormattedMessageText } from "./formatMessage";
import { formatSidebarTime, loadChatPrefs, saveChatPrefs, type ChatPrefs } from "./chatPrefs";

const AVATAR_TONES = [
  "from-cyan-500/15 to-teal-500/20 text-cyan-800 dark:from-cyan-500/20 dark:to-teal-500/25 dark:text-cyan-200",
  "from-indigo-500/15 to-blue-500/20 text-indigo-800 dark:from-indigo-500/20 dark:to-blue-500/25 dark:text-indigo-200",
  "from-violet-500/15 to-purple-500/20 text-violet-800 dark:from-violet-500/20 dark:to-purple-500/25 dark:text-violet-200",
  "from-emerald-500/15 to-teal-500/20 text-emerald-800 dark:from-emerald-500/20 dark:to-teal-500/25 dark:text-emerald-200",
  "from-amber-500/15 to-orange-500/20 text-amber-800 dark:from-amber-500/20 dark:to-orange-500/25 dark:text-amber-200",
  "from-rose-500/15 to-pink-500/20 text-rose-800 dark:from-rose-500/20 dark:to-pink-500/25 dark:text-rose-200",
];

function toneFor(label: string) {
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function initialsFor(label: string) {
  return (
    label
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(part => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function Thread({
  cid,
  parent,
  members,
  memberMap,
  readMap,
  isDm,
  isChannel,
  onRead,
  onForward,
  close,
}: {
  cid: string;
  parent: ChatMessage;
  members: { id: string; name: string }[];
  memberMap: Record<string, string>;
  readMap: Record<string, number>;
  isDm: boolean;
  isChannel: boolean;
  onRead: (seq: number) => void;
  onForward: (m: ChatMessage) => void;
  close: () => void;
}) {
  const timeline = useMessages(cid, parent.id);
  const memberNames = useMemo(() => members.map(m => m.name), [members]);
  return (
    <aside className="absolute inset-0 z-20 flex flex-col border-l border-slate-200/80 bg-white xl:static xl:w-96 xl:shrink-0 dark:border-slate-700/80 dark:bg-slate-900">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 px-5 dark:border-slate-700/80">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Thread</h2>
          <p className="text-[11px] text-slate-400">Replies to {parent.senderName}</p>
        </div>
        <button
          aria-label="Close thread"
          onClick={close}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X size={18} />
        </button>
      </header>
      <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{parent.senderName}</p>
        <p className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {parent.text || "📎 Shared a file"}
        </p>
      </div>
      {timeline.error && <p role="alert" className="p-3 text-xs text-red-500">{timeline.error}</p>}
      <MessageList
        {...timeline}
        memberNames={memberNames}
        memberMap={memberMap}
        readMap={readMap}
        isDm={isDm}
        onRead={onRead}
        onForward={onForward}
      />
      <ChatComposer
        cid={cid}
        parentId={parent.id}
        members={members}
        isChannel={isChannel}
        onSend={command => timeline.send(command, "You")}
      />
    </aside>
  );
}

function SharedFilesDrawer({
  cid,
  files,
  loading,
  close,
}: {
  cid: string;
  files: SharedFile[];
  loading: boolean;
  close: () => void;
}) {
  const [tab, setTab] = useState<"all" | "images" | "docs" | "media">("all");
  const filtered = files.filter(f => {
    const cat = classifyFile(f);
    if (tab === "images") return cat === "image";
    if (tab === "media") return cat === "video" || cat === "audio";
    if (tab === "docs") return !["image", "video", "audio"].includes(cat);
    return true;
  });

  const downloadFile = async (fid: string) => {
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
    <aside className="absolute inset-0 z-20 flex flex-col border-l border-slate-200/80 bg-white xl:static xl:w-96 xl:shrink-0 dark:border-slate-700/80 dark:bg-slate-900">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 px-5 dark:border-slate-700/80">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Shared Files</h2>
          <p className="text-[11px] text-slate-400">{files.length} {files.length === 1 ? "item" : "items"} in this conversation</p>
        </div>
        <button
          aria-label="Close files drawer"
          onClick={close}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <X size={18} />
        </button>
      </header>
      <div className="border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(["all", "images", "docs", "media"] as const).map(item => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={`rounded-lg py-1 text-[11px] font-medium capitalize transition ${tab === item
                ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white"
                : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
                }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-cyan-600" /></div>
        ) : !filtered.length ? (
          <div className="py-12 text-center">
            <FolderOpen size={28} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs text-slate-400">No shared files in this category yet.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map(file => {
              const cat = classifyFile(file);
              const url = chatApi.fileContentUrl(cid, file.id);
              const isImage = cat === "image";
              const isPdf = cat === "pdf";
              return (
                <div
                  key={file.id}
                  className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 transition hover:border-cyan-400/70 dark:border-slate-700/80 dark:bg-slate-800/50"
                >
                  {isImage ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-700">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt={file.name} className="h-full w-full object-cover" />
                    </a>
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300">
                      <FileText size={19} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100" title={file.name}>{file.name}</p>
                    <p className="truncate text-[10px] text-slate-400">
                      {formatFileSize(file.size)} · {file.uploaderName || "Teammate"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {(isImage || isPdf) && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-cyan-700 dark:hover:bg-slate-700"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      title="Download"
                      onClick={() => void downloadFile(file.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-cyan-700 dark:hover:bg-slate-700"
                    >
                      <Download size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

function PinnedDrawer({
  cid,
  pinned,
  loading,
  memberNames,
  onUnpin,
  close,
}: {
  cid: string;
  pinned: ChatMessage[];
  loading: boolean;
  memberNames: string[];
  onUnpin: (mid: string) => void;
  close: () => void;
}) {
  return (
    <aside className="absolute inset-0 z-20 flex flex-col border-l border-slate-200/80 bg-white xl:static xl:w-96 xl:shrink-0 dark:border-slate-700/80 dark:bg-slate-900">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 px-5 dark:border-slate-700/80">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Pinned Messages</h2>
          <p className="text-[11px] text-slate-400">{pinned.length} pinned in this conversation</p>
        </div>
        <button
          aria-label="Close pinned drawer"
          onClick={close}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <X size={18} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-cyan-600" /></div>
        ) : !pinned.length ? (
          <div className="py-12 text-center">
            <Pin size={26} className="mx-auto text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs text-slate-400">No pinned messages yet. Hover any message and click the pin icon.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pinned.map(msg => (
              <div
                key={msg.id}
                className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-3 dark:border-amber-900/50 dark:bg-amber-950/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{msg.senderName}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {new Date(msg.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                    </span>
                  </div>
                  <button
                    type="button"
                    title="Unpin"
                    onClick={() => onUnpin(msg.id)}
                    className="rounded p-1 text-amber-600 hover:bg-amber-100 dark:text-amber-400 dark:hover:bg-amber-900/40"
                  >
                    <PinOff size={13} />
                  </button>
                </div>
                {msg.text ? (
                  <FormattedMessageText text={msg.text} memberNames={memberNames} />
                ) : (
                  <p className="mt-1 text-xs text-slate-500">📎 {msg.attachments.map(a => a.name).join(", ")}</p>
                )}
                {msg.attachments.length > 0 && msg.text && (
                  <p className="mt-1.5 text-[11px] text-cyan-700 dark:text-cyan-300">
                    📎 {msg.attachments.length} {msg.attachments.length === 1 ? "attachment" : "attachments"}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

const STATUS_PRESETS: UserStatus[] = [
  { emoji: "📅", text: "In a meeting" },
  { emoji: "📞", text: "On a call" },
  { emoji: "🎯", text: "Focusing" },
  { emoji: "☕", text: "On a break" },
  { emoji: "🌴", text: "Out of office" },
];

function StatusDialog({
  current,
  onSave,
  onClose,
}: {
  current: UserStatus | null;
  onSave: (status: UserStatus | null) => void;
  onClose: () => void;
}) {
  const [emoji, setEmoji] = useState(current?.emoji || "💬");
  const [text, setText] = useState(current?.text || "");
  const [saving, setSaving] = useState(false);

  const save = async (eVal: string, tVal: string) => {
    setSaving(true);
    try {
      const res = await chatApi.setStatus(eVal.trim(), tVal.trim());
      onSave(res.status);
      onClose();
      toast.success(res.status ? "Status updated" : "Status cleared");
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Set your status"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Set your status</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            aria-label="Status emoji"
            value={emoji}
            onChange={e => setEmoji(e.target.value)}
            maxLength={8}
            className="h-10 w-12 rounded-xl border border-slate-200 bg-slate-50 text-center text-lg outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            autoFocus
            aria-label="Status message"
            value={text}
            onChange={e => setText(e.target.value)}
            maxLength={80}
            placeholder="What's your status?"
            onKeyDown={e => { if (e.key === "Enter") void save(emoji, text); }}
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <div className="mt-4 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Quick presets</p>
          {STATUS_PRESETS.map(preset => (
            <button
              key={preset.text}
              type="button"
              disabled={saving}
              onClick={() => void save(preset.emoji, preset.text)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="text-base">{preset.emoji}</span>
              <span className="font-medium">{preset.text}</span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between gap-2">
          {current ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void save("", "")}
              className="rounded-lg px-3 py-2 text-xs font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              Clear status
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300">
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !text.trim()}
              onClick={() => void save(emoji, text)}
              className="rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function ChannelSettingsDialog({
  conversation,
  onUpdated,
  onClose,
}: {
  conversation: Conversation;
  onUpdated: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(conversation.name);
  const [description, setDescription] = useState(conversation.description || "");
  const [saving, setSaving] = useState(false);

  const save = async (archived?: boolean) => {
    setSaving(true);
    try {
      await chatApi.updateConversation(conversation.id, {
        name: name.trim() || conversation.name,
        description: description.trim(),
        ...(typeof archived === "boolean" ? { archived } : {}),
      });
      await onUpdated();
      toast.success(
        typeof archived === "boolean"
          ? archived
            ? "Conversation archived"
            : "Conversation unarchived"
          : "Details updated",
      );
      onClose();
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Conversation settings"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {conversation.kind === "channel" ? "Channel settings" : "Group settings"}
          </h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Name</label>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              maxLength={80}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Description</label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="What is this conversation about?"
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  {conversation.archived ? "Archived conversation" : "Archive conversation"}
                </p>
                <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                  {conversation.archived
                    ? "Unarchive to allow members to send new messages again."
                    : "Members can still read history, but no new messages can be sent."}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save(!conversation.archived)}
                className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
              >
                {conversation.archived ? "Unarchive" : "Archive"}
              </button>
            </div>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300">
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={() => void save()}
            className="rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </section>
    </div>
  );
}

function ForwardDialog({
  message,
  conversations,
  uid,
  onClose,
  onForwarded,
}: {
  message: ChatMessage;
  conversations: Conversation[];
  uid: string;
  onClose: () => void;
  onForwarded: (targetCid: string) => void;
}) {
  const [q, setQ] = useState("");
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const filtered = conversations.filter(c => conversationName(c, uid).toLowerCase().includes(q.toLowerCase()));

  const handleForward = async (target: Conversation) => {
    setSendingTo(target.id);
    try {
      const text = `↪ _Forwarded from ${message.senderName}:_\n${message.text}`;
      await chatApi.send(target.id, {
        clientId: crypto.randomUUID(),
        text,
        attachmentIds: [],
        parentId: null,
      });
      toast.success(`Forwarded to ${conversationName(target, uid)}`);
      onForwarded(target.id);
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setSendingTo(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Forward message"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Forward size={16} className="text-cyan-700" />
            Forward message
          </h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>
        <div className="mb-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <p className="font-semibold text-slate-800 dark:text-slate-100">{message.senderName}</p>
          <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap">{message.text}</p>
        </div>
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-800">
          <Search size={14} className="text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search teammates or channels…"
            className="w-full bg-transparent py-2 text-xs outline-none"
          />
        </div>
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {filtered.map(c => {
            const name = conversationName(c, uid);
            return (
              <button
                key={c.id}
                disabled={sendingTo !== null}
                onClick={() => void handleForward(c)}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-[10px] font-bold ${toneFor(name)}`}>
                    {c.kind === "channel" ? <Hash size={13} /> : c.kind === "group" ? <Users size={13} /> : initialsFor(name)}
                  </span>
                  <span className="truncate font-medium text-slate-800 dark:text-slate-100">{name}</span>
                </span>
                {sendingTo === c.id ? (
                  <Loader2 size={14} className="animate-spin text-cyan-700" />
                ) : (
                  <span className="rounded-lg bg-cyan-50 px-2.5 py-1 text-[11px] font-medium text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300">Send</span>
                )}
              </button>
            );
          })}
          {!filtered.length && <p className="py-6 text-center text-xs text-slate-400">No matching conversations.</p>}
        </div>
      </section>
    </div>
  );
}

function ConversationView({
  conversation,
  isStarred,
  isMuted,
  onToggleStar,
  onToggleMute,
  onForward,
  back,
}: {
  conversation: Conversation;
  isStarred: boolean;
  isMuted: boolean;
  onToggleStar: () => void;
  onToggleMute: () => void;
  onForward: (m: ChatMessage) => void;
  back: () => void;
}) {
  const { uid, capabilities, subscribe, refresh, startCall, joinCall, calls } = useChat();
  const [thread, setThread] = useState<ChatMessage | null>(null);
  const [drawer, setDrawer] = useState<null | "pinned" | "files">(null);
  const [pinned, setPinned] = useState<ChatMessage[]>([]);
  const [pinnedLoading, setPinnedLoading] = useState(false);
  const [sharedFiles, setSharedFiles] = useState<SharedFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [online, setOnline] = useState<string[]>([]);
  const [memberStatuses, setMemberStatuses] = useState<Record<string, UserStatus>>({});
  const [initialReadSeq] = useState<number | null>(() => (conversation.unread ? conversation.read?.[uid] ?? 0 : null));
  const [typing, setTyping] = useState<Record<string, { name: string; until: number }>>({});
  const [history, setHistory] = useState(false);
  const [callHistory, setCallHistory] = useState<typeof calls>([]);
  const timeline = useMessages(conversation.id, null, search);
  const activeCall = calls.find(c => c.conversationId === conversation.id && ["ringing", "live"].includes(c.status));
  const title = conversationName(conversation, uid);

  const memberList = useMemo(
    () => conversation.memberIds.map(id => ({ id, name: conversation.memberNames[id] || "Teammate" })),
    [conversation.memberIds, conversation.memberNames],
  );
  const memberNames = useMemo(() => memberList.map(m => m.name), [memberList]);

  // For DMs, check the other participant's online status & custom status.
  const isDm = conversation.kind === "dm";
  const otherDmId = isDm ? conversation.memberIds.find(id => id !== uid) : undefined;
  const otherDmOnline = Boolean(otherDmId && online.includes(otherDmId));
  const otherDmStatus = otherDmId ? memberStatuses[otherDmId] : undefined;

  const loadPinned = useCallback(async () => {
    setPinnedLoading(true);
    try { setPinned(await chatApi.pinned(conversation.id)); }
    catch { /* ignore */ }
    finally { setPinnedLoading(false); }
  }, [conversation.id]);

  const loadFiles = useCallback(async () => {
    setFilesLoading(true);
    try { setSharedFiles(await chatApi.files(conversation.id)); }
    catch (err) { toast.error(chatError(err)); }
    finally { setFilesLoading(false); }
  }, [conversation.id]);

  useEffect(() => {
    void loadPinned();
  }, [loadPinned]);

  useEffect(() => {
    if (drawer === "files") void loadFiles();
    if (drawer === "pinned") void loadPinned();
  }, [drawer, loadFiles, loadPinned]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const presence = () =>
      void chatApi.presence(conversation.id).then(p => {
        if (!cancelled) {
          setOnline(p.onlineIds);
          if (p.statuses) setMemberStatuses(p.statuses);
        }
      }).catch(() => { });
    presence();
    const timer = setInterval(presence, 15000);
    const expire = setInterval(
      () => setTyping(previous => Object.fromEntries(Object.entries(previous).filter(([, value]) => value.until > Date.now()))),
      1000,
    );
    const stop = subscribe(event => {
      if (event.conversationId === conversation.id && event.event === "typing") {
        const data = event.data as { userId: string; name: string };
        if (data.userId !== uid) setTyping(previous => ({ ...previous, [data.userId]: { name: data.name, until: Date.now() + 4000 } }));
      }
      if (event.conversationId === conversation.id && event.event === "message.updated") {
        void loadPinned();
      }
    });
    return () => { cancelled = true; clearInterval(timer); clearInterval(expire); stop(); };
  }, [conversation.id, uid, subscribe, loadPinned]);

  useEffect(() => {
    if (history) void chatApi.calls(conversation.id).then(setCallHistory).catch(err => toast.error(chatError(err)));
  }, [history, conversation.id]);

  const read = useCallback((seq: number) => {
    void chatApi.read(conversation.id, seq).then(() => refresh()).catch(() => { });
  }, [conversation.id, refresh]);

  const invite = async () => {
    const promptRes = await ConfirmPopup({
      title: "Add teammate to conversation",
      text: "Search for a teammate by name to invite them to this channel.",
      btnTxt: "Search",
      variant: "primary",
      input: { label: "Teammate name", placeholder: "e.g. Alex Morgan", required: true },
    });
    const name = promptRes.isConfirmed ? promptRes.inputValue : undefined;
    if (!name?.trim()) return;
    try {
      const people = (await chatApi.users(name)).filter(p => !conversation.memberIds.includes(p.id));
      if (people.length !== 1) {
        toast.info(people.length ? "Several teammates match. Enter a more specific name." : "No eligible teammate found.");
        return;
      }
      const { isConfirmed } = await ConfirmPopup({
        title: `Add ${people[0].name}?`,
        text: "They will be added to this conversation and able to read its history.",
        btnTxt: "Add member",
        variant: "primary",
      });
      if (!isConfirmed) return;
      await chatApi.addMembers(conversation.id, [people[0].id]);
      await refresh();
    } catch (err) {
      toast.error(chatError(err));
    }
  };

  const typingNames = Object.values(typing).map(t => t.name);

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-white dark:bg-slate-900">
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Sleek Top Conversation Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-xs md:px-5 dark:border-slate-700/80 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button aria-label="Back to conversations" onClick={back} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800">
              <ArrowLeft size={19} />
            </button>
            <span className="relative shrink-0">
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-xs font-bold ${isDm ? toneFor(title) : "from-cyan-50 to-teal-100/80 text-cyan-800 dark:from-cyan-950 dark:to-teal-950 dark:text-cyan-200"
                  }`}
              >
                {conversation.kind === "channel" ? (
                  conversation.visibility === "private" ? <Lock size={17} /> : <Hash size={17} />
                ) : conversation.kind === "group" ? (
                  <Users size={17} />
                ) : (
                  initialsFor(title)
                )}
              </span>
              {isDm && (
                <span
                  aria-hidden="true"
                  className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${otherDmOnline ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                    }`}
                />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">{title}</h2>
                {isDm ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${otherDmOnline
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${otherDmOnline ? "bg-emerald-500" : "bg-slate-400"}`} />
                    {otherDmOnline ? "Online" : "Offline"}
                  </span>
                ) : (
                  online.length > 0 && (
                    <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {online.length} online
                    </span>
                  )
                )}
              </div>
              {isDm ? (
                <p className="truncate text-[11px] text-slate-400">
                  {otherDmStatus ? (
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                      <span>{otherDmStatus.emoji}</span>
                      <span>{otherDmStatus.text}</span>
                    </span>
                  ) : (
                    "Direct message"
                  )}
                </p>
              ) : (
                <button
                  onClick={() => setMembers(!members)}
                  className="text-[11px] text-slate-400 transition hover:text-cyan-700 dark:hover:text-cyan-300"
                >
                  {conversation.archived && <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">Archived</span>}
                  {conversation.memberIds.length} {conversation.memberIds.length === 1 ? "member" : "members"}
                  {conversation.description ? ` · ${conversation.description}` : ""}
                </button>
              )}
            </div>
          </div>

          {/* Right Action Toolbar */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={isStarred ? "Remove from Starred" : "Star conversation"}
              aria-label={isStarred ? "Unstar conversation" : "Star conversation"}
              onClick={onToggleStar}
              className={`rounded-lg p-2 transition ${isStarred
                ? "text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/50"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                }`}
            >
              <Star size={16} className={isStarred ? "fill-amber-400" : ""} />
            </button>
            <button
              type="button"
              title={isMuted ? "Unmute notifications" : "Mute notifications"}
              aria-label={isMuted ? "Unmute notifications" : "Mute notifications"}
              onClick={onToggleMute}
              className={`rounded-lg p-2 transition ${isMuted
                ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                }`}
            >
              {isMuted ? <BellOff size={16} /> : <Bell size={16} />}
            </button>
            <button
              type="button"
              title="Pinned messages"
              aria-label="Pinned messages"
              onClick={() => { setThread(null); setDrawer(prev => (prev === "pinned" ? null : "pinned")); }}
              className={`relative flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${drawer === "pinned"
                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
            >
              <Pin size={16} />
              {pinned.length > 0 && <span className="text-[11px]">{pinned.length}</span>}
            </button>
            <button
              type="button"
              title="Shared files & media"
              aria-label="Shared files"
              onClick={() => { setThread(null); setDrawer(prev => (prev === "files" ? null : "files")); }}
              className={`rounded-lg p-2 transition ${drawer === "files"
                ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
            >
              <FolderOpen size={17} />
            </button>
            <button
              type="button"
              title="Search messages"
              aria-label="Search messages"
              onClick={() => {
                setSearchOpen(prev => {
                  if (prev) setSearchInput("");
                  return !prev;
                });
              }}
              className={`rounded-lg p-2 transition ${searchOpen || searchInput
                ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
            >
              <Search size={17} />
            </button>
            <button
              type="button"
              title={history ? "Back to messages" : "Call history"}
              aria-label="Call history"
              onClick={() => setHistory(!history)}
              className={`rounded-lg p-2 transition ${history
                ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
            >
              <Clock size={17} />
            </button>
            <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
            <button
              type="button"
              title={capabilities?.calls ? "Start voice call" : "Calling requires LiveKit setup"}
              aria-label="Start voice call"
              disabled={!capabilities?.calls}
              onClick={() => void startCall(conversation.id, "voice")}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-25 dark:hover:bg-slate-800"
            >
              <Phone size={17} />
            </button>
            <button
              type="button"
              title={capabilities?.calls ? "Start video call" : "Calling requires LiveKit setup"}
              aria-label="Start video call"
              disabled={!capabilities?.calls}
              onClick={() => void startCall(conversation.id, "video")}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-25 dark:hover:bg-slate-800"
            >
              <Video size={18} />
            </button>
            {!isDm && conversation.ownerId === uid && (
              <button
                type="button"
                title="Channel / Group settings"
                aria-label="Conversation settings"
                onClick={() => setSettingsOpen(true)}
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Settings size={17} />
              </button>
            )}
            <button
              type="button"
              title="Members & details"
              aria-label="Show members"
              onClick={() => setMembers(!members)}
              className={`rounded-lg p-2 transition ${members
                ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
            >
              <Info size={17} />
            </button>
          </div>
        </header>

        {/* Collapsible Search Bar */}
        {(searchOpen || searchInput) && (
          <div className="flex items-center gap-2 border-b border-slate-200/70 bg-slate-50/70 px-5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
            <Search size={14} className="text-slate-400" />
            <input
              autoFocus
              aria-label="Search this conversation"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              maxLength={100}
              placeholder="Search messages in this conversation…"
              className="min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none dark:text-slate-200"
            />
            <button
              type="button"
              aria-label="Close search"
              onClick={() => { setSearchInput(""); setSearchOpen(false); }}
              className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Members Strip */}
        {members && (
          <div className="max-h-52 overflow-auto border-b border-slate-200/80 bg-slate-50/90 px-5 py-3 dark:border-slate-700/80 dark:bg-slate-800/70">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {conversation.description || "Conversation members"}
              </p>
              {conversation.ownerId === uid && conversation.kind !== "dm" && (
                <button onClick={() => void invite()} className="text-xs font-semibold text-cyan-700 hover:underline dark:text-cyan-300">
                  + Add member
                </button>
              )}
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              {conversation.memberIds.map(id => {
                const st = memberStatuses[id];
                return (
                  <div key={id} className="flex items-center gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs dark:bg-slate-900/60">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${online.includes(id) ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"}`} />
                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                      {conversation.memberNames[id]}{id === uid ? " (you)" : ""}
                    </span>
                    {st && (
                      <span className="truncate text-[10px] text-slate-400" title={`${st.emoji} ${st.text}`}>
                        {st.emoji} {st.text}
                      </span>
                    )}
                    {id === conversation.ownerId && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">Owner</span>
                    )}
                    {conversation.ownerId === uid && id !== uid && conversation.kind !== "dm" && (
                      <button
                        onClick={async () => {
                          const { isConfirmed } = await ConfirmPopup({
                            title: `Remove ${conversation.memberNames[id]}?`,
                            text: "They will no longer have access to this conversation.",
                            btnTxt: "Remove",
                            variant: "danger",
                          });
                          if (isConfirmed) void chatApi.removeMember(conversation.id, id).then(refresh).catch(err => toast.error(chatError(err)));
                        }}
                        className="ml-auto text-[11px] text-red-500 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Call Banner */}
        {activeCall && (
          <div className="flex items-center justify-between gap-3 border-b border-cyan-100 bg-cyan-50/90 px-5 py-2 dark:border-cyan-900 dark:bg-cyan-950/70">
            <span className="flex items-center gap-2 text-xs font-medium text-cyan-800 dark:text-cyan-200">
              <Headphones size={15} />
              {activeCall.kind === "video" ? "Video call" : "Voice huddle"} · {activeCall.participants.length} joined
            </span>
            <button onClick={() => void joinCall(activeCall)} className="rounded-lg bg-cyan-700 px-3 py-1 text-xs font-medium text-white hover:bg-cyan-800">
              Join call
            </button>
          </div>
        )}

        {/* Main Content */}
        {history ? (
          <div className="flex-1 overflow-auto p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Recent calls</h3>
              <button onClick={() => setHistory(false)} className="text-xs font-medium text-cyan-700 hover:underline dark:text-cyan-300">
                Back to messages
              </button>
            </div>
            {!callHistory.length && <p className="text-sm text-slate-400">No calls in this conversation yet.</p>}
            {callHistory.map(call => (
              <div key={call.id} className="mb-2.5 flex items-center gap-3 rounded-xl border border-slate-200/80 p-3 text-sm dark:border-slate-700/80">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300">
                  <Phone size={16} />
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{call.creatorName} · {call.kind}</p>
                  <p className="text-[11px] text-slate-400">{new Date(call.createdAt).toLocaleString()} · {call.status}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {timeline.error && (
              <p role="alert" className="bg-red-50 px-5 py-2 text-xs text-red-600 dark:bg-red-950 dark:text-red-300">
                {timeline.error}
              </p>
            )}
            <MessageList
              {...timeline}
              memberNames={memberNames}
              memberMap={conversation.memberNames}
              readMap={conversation.read}
              isDm={isDm}
              unreadAfterSeq={initialReadSeq}
              onThread={m => { setDrawer(null); setThread(m); }}
              onRead={read}
              onPinChange={() => void loadPinned()}
              onForward={onForward}
            />
            {typingNames.length > 0 && (
              <div aria-live="polite" className="flex items-center gap-2 px-5 py-1 text-[11px] text-slate-400">
                <span className="inline-flex gap-0.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-500 [animation-delay:-0.2s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-500 [animation-delay:-0.1s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-500" />
                </span>
                <span>{typingNames.join(", ")} typing…</span>
              </div>
            )}
            {conversation.archived ? (
              <div className="flex items-center justify-between gap-3 border-t border-amber-200/80 bg-amber-50/70 px-5 py-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                <span className="flex items-center gap-2 font-medium">
                  <Archive size={15} />
                  This conversation is archived. You can read history, but new messages are disabled.
                </span>
                {conversation.ownerId === uid && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="shrink-0 rounded-lg bg-amber-700 px-3 py-1 text-xs font-medium text-white hover:bg-amber-800"
                  >
                    Manage
                  </button>
                )}
              </div>
            ) : (
              !search && (
                <ChatComposer
                  key={conversation.id}
                  cid={conversation.id}
                  members={memberList}
                  isChannel={conversation.kind !== "dm"}
                  onSend={command => timeline.send(command, conversation.memberNames[uid] || "You")}
                />
              )
            )}
          </>
        )}
      </section>

      {thread && (
        <Thread
          key={thread.id}
          cid={conversation.id}
          parent={thread}
          members={memberList}
          memberMap={conversation.memberNames}
          readMap={conversation.read}
          isDm={isDm}
          isChannel={conversation.kind !== "dm"}
          onRead={read}
          onForward={onForward}
          close={() => setThread(null)}
        />
      )}
      {drawer === "files" && (
        <SharedFilesDrawer cid={conversation.id} files={sharedFiles} loading={filesLoading} close={() => setDrawer(null)} />
      )}
      {drawer === "pinned" && (
        <PinnedDrawer
          cid={conversation.id}
          pinned={pinned}
          loading={pinnedLoading}
          memberNames={memberNames}
          onUnpin={mid =>
            void chatApi
              .pin(conversation.id, mid)
              .then(updated => {
                timeline.update(updated);
                void loadPinned();
              })
              .catch(err => toast.error(chatError(err)))
          }
          close={() => setDrawer(null)}
        />
      )}
      {settingsOpen && (
        <ChannelSettingsDialog
          conversation={conversation}
          onUpdated={refresh}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

export default function ChatWorkspace() {
  const { uid, conversations, capabilities, connection, error, refresh } = useChat();
  const router = useRouter();
  const selected = useSearchParams().get("conversation") || "";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "channels">("all");
  const [openSections, setOpenSections] = useState({ starred: true, channels: true, groups: true, dms: true });
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs(uid));
  const [onlinePeers, setOnlinePeers] = useState<Set<string>>(new Set());
  const [peerStatuses, setPeerStatuses] = useState<Record<string, UserStatus>>({});
  const [statusOpen, setStatusOpen] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [create, setCreate] = useState(false);
  const [discover, setDiscover] = useState<Pick<Conversation, "id" | "name" | "description">[] | null>(null);
  const current = conversations.find(c => c.id === selected);

  useEffect(() => {
    setPrefs(loadChatPrefs(uid));
  }, [uid]);

  const updatePrefs = useCallback(
    (updater: (prev: ChatPrefs) => ChatPrefs) => {
      setPrefs(prev => {
        const next = updater(prev);
        saveChatPrefs(uid, next);
        return next;
      });
    },
    [uid],
  );

  const toggleStar = (cid: string) =>
    updatePrefs(prev => ({
      ...prev,
      starred: prev.starred.includes(cid) ? prev.starred.filter(id => id !== cid) : [...prev.starred, cid],
    }));

  const toggleMute = (cid: string) =>
    updatePrefs(prev => ({
      ...prev,
      muted: prev.muted.includes(cid) ? prev.muted.filter(id => id !== cid) : [...prev.muted, cid],
    }));

  const hideDm = (cid: string) => {
    updatePrefs(prev => ({
      ...prev,
      hidden: prev.hidden.includes(cid) ? prev.hidden : [...prev.hidden, cid],
      starred: prev.starred.filter(id => id !== cid),
    }));
    if (selected === cid) {
      router.replace("/communication", { scroll: false });
    }
  };

  const unhideDm = useCallback(
    (cid: string) => {
      updatePrefs(prev => (prev.hidden.includes(cid) ? { ...prev, hidden: prev.hidden.filter(id => id !== cid) } : prev));
    },
    [updatePrefs],
  );

  const toggleSound = () => {
    updatePrefs(prev => {
      const nextSound = !prev.soundEnabled;
      if (nextSound && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
        void Notification.requestPermission().catch(() => { });
      }
      return { ...prev, soundEnabled: nextSound };
    });
  };

  useEffect(() => {
    if (!capabilities?.ready) return;
    let cancelled = false;
    const poll = () =>
      void chatApi
        .bulkPresence()
        .then(res => {
          if (!cancelled) {
            setOnlinePeers(new Set(res.onlineIds));
            if (res.statuses) setPeerStatuses(res.statuses);
          }
        })
        .catch(() => { });
    poll();
    const timer = setInterval(poll, 20000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [capabilities?.ready]);

  const myStatus = peerStatuses[uid] || null;

  const hiddenSet = new Set(prefs.hidden);
  const searching = query.trim().length > 0;

  // Auto-restore a hidden DM if a new unread message arrives in it.
  useEffect(() => {
    if (!prefs.hidden.length) return;
    const toRestore = conversations.filter(c => prefs.hidden.includes(c.id) && (c.unread || 0) > 0).map(c => c.id);
    if (toRestore.length) {
      updatePrefs(prev => ({ ...prev, hidden: prev.hidden.filter(id => !toRestore.includes(id)) }));
    }
  }, [conversations, prefs.hidden, updatePrefs]);

  const visible = conversations.filter(
    c =>
      conversationName(c, uid).toLowerCase().includes(query.toLowerCase()) &&
      (filter !== "unread" || !!c.unread) &&
      (filter !== "channels" || c.kind === "channel") &&
      (searching || !hiddenSet.has(c.id)),
  );
  const totalUnread = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);

  const starredSet = new Set(prefs.starred);
  const mutedSet = new Set(prefs.muted);
  const starredItems = visible.filter(c => starredSet.has(c.id));
  const unstarred = visible.filter(c => !starredSet.has(c.id));
  const channels = unstarred.filter(c => c.kind === "channel");
  const groups = unstarred.filter(c => c.kind === "group");
  const dms = unstarred.filter(c => c.kind === "dm");
  const useGroupedSections = filter === "all" && !searching;

  const select = (id: string) => {
    if (id && hiddenSet.has(id)) unhideDm(id);
    router.replace(id ? `/communication?conversation=${encodeURIComponent(id)}` : "/communication", { scroll: false });
  };

  const renderConversationRow = (c: Conversation) => {
    const name = conversationName(c, uid);
    const active = selected === c.id;
    const isDm = c.kind === "dm";
    const peerId = isDm ? c.memberIds.find(id => id !== uid) : undefined;
    const peerOnline = Boolean(peerId && onlinePeers.has(peerId));
    const peerStatus = peerId ? peerStatuses[peerId] : undefined;
    const isMuted = mutedSet.has(c.id);
    const timeLabel = formatSidebarTime(c.updatedAt);

    return (
      <div
        key={c.id}
        className={`group relative mb-0.5 flex w-full items-center rounded-xl transition ${active
          ? "bg-cyan-700/10 text-slate-900 dark:bg-cyan-500/15 dark:text-white"
          : "hover:bg-slate-200/50 dark:hover:bg-slate-800/70"
          }`}
      >
        {active && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-cyan-700 dark:bg-cyan-400" />}
        <button
          type="button"
          onClick={() => select(c.id)}
          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left"
        >
          <span className="relative shrink-0">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold transition ${active
                ? "bg-cyan-700 text-white shadow-xs"
                : isDm
                  ? `bg-gradient-to-br ${toneFor(name)}`
                  : "bg-white text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
                }`}
            >
              {c.kind === "channel" ? (
                c.visibility === "private" ? <Lock size={14} /> : <Hash size={15} />
              ) : c.kind === "group" ? (
                <Users size={14} />
              ) : (
                initialsFor(name)
              )}
            </span>
            {isDm && (
              <span
                aria-hidden="true"
                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-slate-50 dark:border-slate-900 ${peerOnline ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                  }`}
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className={`flex items-center gap-1 truncate text-[13px] ${c.unread ? "font-bold text-slate-900 dark:text-white" : "font-medium text-slate-700 dark:text-slate-200"}`}>
                <span className="truncate">{name}</span>
                {peerStatus?.emoji && (
                  <span className="shrink-0 text-xs" title={`${peerStatus.emoji} ${peerStatus.text}`}>{peerStatus.emoji}</span>
                )}
                {isMuted && <BellOff size={11} className="shrink-0 text-slate-400" />}
              </span>
              <span className={`flex shrink-0 items-center gap-1.5 ${isDm && !searching ? "group-hover:opacity-0" : ""}`}>
                {timeLabel && <span className="text-[10px] text-slate-400">{timeLabel}</span>}
                {!!c.unread && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white ${isMuted ? "bg-slate-400" : "bg-cyan-700"}`}>
                    {c.unread > 99 ? "99+" : c.unread}
                  </span>
                )}
              </span>
            </span>
            <span className={`mt-0.5 block truncate text-[11px] ${c.unread ? "font-medium text-slate-600 dark:text-slate-300" : "text-slate-400"}`}>
              {c.lastMessage?.text || (c.kind === "channel" ? c.description || "Channel" : "Start a conversation")}
            </span>
          </span>
        </button>
        {isDm && !searching && (
          <button
            type="button"
            aria-label={`Remove ${name} from sidebar`}
            title="Remove from sidebar (chats stay saved)"
            onClick={e => {
              e.stopPropagation();
              hideDm(c.id);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 opacity-0 transition hover:bg-slate-200/80 hover:text-slate-700 focus:opacity-100 group-hover:opacity-100 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X size={14} />
          </button>
        )}
      </div>
    );
  };

  const renderSection = (key: "starred" | "channels" | "groups" | "dms", label: string, items: Conversation[]) => {
    if (!items.length) return null;
    const isOpen = openSections[key];
    return (
      <div className="mb-2">
        <button
          type="button"
          onClick={() => setOpenSections(prev => ({ ...prev, [key]: !prev[key] }))}
          className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          <span className="flex items-center gap-1">
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {key === "starred" && <Star size={11} className="fill-amber-400 text-amber-400" />}
            <span>{label}</span>
          </span>
          <span className="text-[10px] font-normal">{items.length}</span>
        </button>
        {isOpen && items.map(renderConversationRow)}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-100">
      {/* Left Workspace Rail */}
      <aside
        className={`${current ? "hidden md:flex" : "flex"
          } w-full shrink-0 flex-col border-r border-slate-200/80 bg-slate-50/70 md:w-80 lg:w-[340px] xl:w-[370px] dark:border-slate-700/80 dark:bg-slate-900/95`}
      >
        <header className="flex h-16 shrink-0 items-center justify-between px-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">Team Chat</h2>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${connection === "online" ? "bg-emerald-500" : connection === "connecting" ? "bg-amber-400 animate-pulse" : "bg-red-400"
                  }`}
              />
              {connection === "online" ? "Connected" : connection === "connecting" ? "Connecting…" : "Reconnecting"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={prefs.soundEnabled ? "Mute notification sounds" : "Enable notification sounds"}
              title={prefs.soundEnabled ? "Notification sounds on" : "Notification sounds off"}
              onClick={toggleSound}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${prefs.soundEnabled
                ? "border-slate-200/80 bg-white text-slate-500 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                : "border-slate-200/80 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800/60"
                }`}
            >
              {prefs.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              aria-label="New conversation"
              title="New conversation"
              disabled={!capabilities?.ready}
              onClick={() => setCreate(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-700 text-white shadow-xs transition hover:bg-cyan-800 active:scale-95 disabled:opacity-30"
            >
              <Plus size={18} />
            </button>
          </div>
        </header>

        {/* Search, Status & Segmented Filter Pills */}
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className="mb-2 flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-left text-xs transition hover:border-cyan-400/70 dark:border-slate-700 dark:bg-slate-800/70"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              {myStatus ? (
                <>
                  <span className="shrink-0 text-sm">{myStatus.emoji}</span>
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">{myStatus.text}</span>
                </>
              ) : (
                <>
                  <SmilePlus size={14} className="shrink-0 text-slate-400" />
                  <span className="truncate text-slate-400">Set your status…</span>
                </>
              )}
            </span>
            <span className="shrink-0 text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
              {myStatus ? "Edit" : "Set"}
            </span>
          </button>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 transition focus-within:border-cyan-500/70 focus-within:ring-2 focus-within:ring-cyan-500/10 dark:border-slate-700 dark:bg-slate-800/80">
            <Search size={14} className="shrink-0 text-slate-400" />
            <input
              aria-label="Find a conversation"
              placeholder="Jump to conversation…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-full bg-transparent py-2 text-xs outline-none"
            />
            {query && (
              <button aria-label="Clear search" onClick={() => setQuery("")} className="text-slate-400 hover:text-slate-600">
                <X size={13} />
              </button>
            )}
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-200/60 p-1 dark:bg-slate-800/80">
            {(["all", "unread", "channels"] as const).map(item => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium capitalize transition ${filter === item
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white"
                  : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
              >
                <span>{item}</span>
                {item === "unread" && totalUnread > 0 && (
                  <span className="rounded-full bg-cyan-700 px-1.5 text-[9px] font-semibold text-white">
                    {totalUnread > 99 ? "99+" : totalUnread}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation List (Grouped Slack Sections in All mode) */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
          {useGroupedSections ? (
            <>
              {renderSection("starred", "Starred", starredItems)}
              {renderSection("channels", "Channels", channels)}
              {renderSection("groups", "Groups", groups)}
              {renderSection("dms", "Direct Messages", dms)}
            </>
          ) : (
            visible.map(renderConversationRow)
          )}
          {!visible.length && capabilities?.ready && (
            <p className="px-4 py-10 text-center text-xs text-slate-400">
              {query ? "No matching conversations." : "Your conversations will appear here."}
            </p>
          )}
        </div>

        {/* Footer Channel Browser */}
        <button
          disabled={!capabilities?.ready}
          onClick={() => void chatApi.discover().then(setDiscover).catch(err => toast.error(chatError(err)))}
          className="flex items-center gap-2 border-t border-slate-200/80 px-4 py-3 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-cyan-700 disabled:opacity-30 dark:border-slate-700/80 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
        >
          <Hash size={15} />
          <span>Browse company channels</span>
        </button>
      </aside>

      {/* Main Conversation Canvas */}
      {error ? (
        <div role="alert" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <WifiOff size={32} className="text-amber-500" />
          <h2 className="text-base font-semibold">Chat is not ready yet</h2>
          <p className="max-w-md text-sm text-slate-500">{error}</p>
          <button onClick={() => window.location.reload()} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium hover:bg-slate-50">
            Try again
          </button>
        </div>
      ) : current ? (
        <ConversationView
          key={current.id}
          conversation={current}
          isStarred={starredSet.has(current.id)}
          isMuted={mutedSet.has(current.id)}
          onToggleStar={() => toggleStar(current.id)}
          onToggleMute={() => toggleMute(current.id)}
          onForward={setForwardMsg}
          back={() => select("")}
        />
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-4 bg-gradient-to-b from-white to-slate-50/70 p-8 text-center md:flex dark:from-slate-900 dark:to-slate-900">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500/15 to-teal-500/20 text-cyan-700 dark:text-cyan-300">
            <Sparkles size={30} strokeWidth={1.6} />
          </span>
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              Your team workspace, in one place.
            </h2>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-400">
              Share files, photos, videos, voice notes, and quick decisions with your teammates in real time.
            </p>
          </div>
          <button
            disabled={!capabilities?.ready}
            onClick={() => setCreate(true)}
            className="mt-1 flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-cyan-800 disabled:opacity-30"
          >
            <Plus size={16} /> New conversation
          </button>
          {!capabilities && <Loader2 size={18} className="animate-spin text-slate-400" />}
        </div>
      )}

      {create && <ConversationDialog close={() => setCreate(false)} onSelect={select} />}

      {statusOpen && (
        <StatusDialog
          current={myStatus}
          onSave={next =>
            setPeerStatuses(prev => {
              const copy = { ...prev };
              if (next) copy[uid] = next;
              else delete copy[uid];
              return copy;
            })
          }
          onClose={() => setStatusOpen(false)}
        />
      )}

      {forwardMsg && (
        <ForwardDialog
          message={forwardMsg}
          conversations={conversations}
          uid={uid}
          onClose={() => setForwardMsg(null)}
          onForwarded={targetCid => {
            setForwardMsg(null);
            void refresh();
            if (targetCid !== selected) select(targetCid);
          }}
        />
      )}

      {discover && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-label="Browse company channels" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-semibold">Explore company channels</h2>
              <button aria-label="Close channel browser" onClick={() => setDiscover(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X size={19} />
              </button>
            </div>
            <div className="max-h-80 overflow-auto">
              {discover.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No public channels to join yet.</p>}
              {discover.map(c => (
                <div key={c.id} className="flex items-center justify-between gap-3 border-b border-slate-100 py-3 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold"># {c.name}</p>
                    <p className="truncate text-xs text-slate-400">{c.description}</p>
                  </div>
                  <button
                    onClick={() =>
                      void chatApi.joinChannel(c.id).then(async () => {
                        await refresh();
                        select(c.id);
                        setDiscover(null);
                      }).catch(err => toast.error(chatError(err)))
                    }
                    className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
                  >
                    Join
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
