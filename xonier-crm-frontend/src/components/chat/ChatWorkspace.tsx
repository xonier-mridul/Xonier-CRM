"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  DownloadCloud,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Forward,
  Hash,
  Headphones,
  Info,
  Loader2,
  Lock,
  MessageSquare,
  Moon,
  Phone,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SmilePlus,
  SquarePen,
  Star,
  Sun,
  Trash2,
  Users,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { chatApi, chatError } from "@/src/services/chat.service";
import { conversationName, type ChatMessage, type ChatReminder, type Conversation, type SharedFile, type UserStatus } from "@/src/types/chat";
import { useChat } from "./ChatProvider";
import { useMessages } from "./useMessages";
import ChatComposer from "./ChatComposer";
import MessageList, { classifyFile, formatFileSize } from "./MessageList";
import ConversationDialog from "./ConversationDialog";
import ConfirmPopup from "@/src/components/ui/ConfirmPopup";
import { FormattedMessageText } from "./formatMessage";
import { loadChatPrefs, saveChatPrefs, type ChatPrefs } from "./chatPrefs";
import { resolveAvatarUrl } from "@/src/services/auth.service";
import FilePreviewModal from "./FilePreviewModal";
import GlobalSearchModal from "./GlobalSearchModal";
import SlackImportModal from "./SlackImportModal";

const AVATAR_COLORS = [
  "bg-[#4A154B] text-white",
  "bg-[#1264A3] text-white",
  "bg-[#2BAC76] text-white",
  "bg-[#E8912D] text-white",
  "bg-[#CD2553] text-white",
  "bg-[#6D28D9] text-white",
];

function colorFor(label: string) {
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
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
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Set your status" className="w-full max-w-md rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-5 text-[var(--chat-text)] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--chat-heading)]">Set a status</h2>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]">
            <X size={18} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input aria-label="Status emoji" value={emoji} onChange={e => setEmoji(e.target.value)} maxLength={8} className="h-10 w-12 rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] text-center text-lg outline-none focus:border-[#E08B6C]" />
          <input autoFocus aria-label="Status message" value={text} onChange={e => setText(e.target.value)} maxLength={80} placeholder="What's your status?" onKeyDown={e => { if (e.key === "Enter") void save(emoji, text); }} className="h-10 flex-1 rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 text-xs text-[var(--chat-heading)] outline-none focus:border-[var(--chat-accent)]" />
        </div>
        <div className="mt-4 space-y-0.5">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--chat-muted)]">Quick presets</p>
          {STATUS_PRESETS.map(preset => (
            <button key={preset.text} type="button" disabled={saving} onClick={() => void save(preset.emoji, preset.text)} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[var(--chat-text)] transition hover:bg-[var(--chat-subtle)]">
              <span className="text-base">{preset.emoji}</span>
              <span className="font-medium">{preset.text}</span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between gap-2">
          {current ? (
            <button type="button" disabled={saving} onClick={() => void save("", "")} className="rounded-lg px-3 py-2 text-xs font-medium text-[#E06C75] hover:bg-red-500/10">
              Clear status
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-[var(--chat-border-strong)] px-3 py-2 text-xs font-medium text-[var(--chat-text)] hover:bg-[var(--chat-subtle)]">Cancel</button>
            <button type="button" disabled={saving || !text.trim()} onClick={() => void save(emoji, text)} className="rounded-lg bg-[var(--chat-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40">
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
      toast.success(typeof archived === "boolean" ? (archived ? "Conversation archived" : "Conversation unarchived") : "Details updated");
      onClose();
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Conversation settings" className="w-full max-w-md rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-5 text-[var(--chat-text)] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--chat-heading)]">{conversation.kind === "channel" ? "Channel settings" : "Group settings"}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={18} /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--chat-secondary)]">Name</label>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={80} className="w-full rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 py-2 text-xs text-[var(--chat-heading)] outline-none focus:border-[#E08B6C]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--chat-secondary)]">Description</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={3} placeholder="What is this conversation about?" className="w-full resize-none rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 py-2 text-xs text-[var(--chat-heading)] outline-none focus:border-[#E08B6C]" />
          </div>
          <div className="rounded-lg border border-[#E8912D]/30 bg-[#E8912D]/10 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--chat-pinned-text)]">{conversation.archived ? "Archived conversation" : "Archive conversation"}</p>
                <p className="text-[11px] text-[var(--chat-secondary)]">
                  {conversation.archived ? "Unarchive to allow members to send new messages again." : "Members can still read history, but no new messages can be sent."}
                </p>
              </div>
              <button type="button" disabled={saving} onClick={() => void save(!conversation.archived)} className="shrink-0 rounded-lg border border-[#F2B84B]/40 bg-[var(--chat-surface)] px-3 py-1.5 text-xs font-medium text-[var(--chat-pinned-text)] hover:bg-[#E8912D]/20">
                {conversation.archived ? "Unarchive" : "Archive"}
              </button>
            </div>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-[var(--chat-border-strong)] px-3 py-2 text-xs font-medium text-[var(--chat-text)] hover:bg-[var(--chat-subtle)]">Cancel</button>
          <button type="button" disabled={saving || !name.trim()} onClick={() => void save()} className="rounded-lg bg-[var(--chat-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40">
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
      const text = message.senderId === uid ? message.text : `↪ _Forwarded from ${message.senderName}:_\n${message.text}`;
      await chatApi.send(target.id, { clientId: crypto.randomUUID(), text, attachmentIds: [], parentId: null });
      toast.success(`Forwarded to ${conversationName(target, uid)}`);
      onForwarded(target.id);
    } catch (err) {
      toast.error(chatError(err));
    } finally {
      setSendingTo(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Forward message" className="w-full max-w-md rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-5 text-[var(--chat-text)] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--chat-heading)]"><Forward size={15} className="text-[var(--chat-link)]" />Forward message</h2>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={18} /></button>
        </div>
        <div className="mb-3 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] px-3 py-2 text-xs">
          <p className="font-semibold text-[var(--chat-heading)]">{message.senderName}</p>
          <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[var(--chat-secondary)]">{message.text}</p>
        </div>
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3">
          <Search size={14} className="text-[var(--chat-muted)]" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search teammates or channels…" className="w-full bg-transparent py-2 text-xs text-[var(--chat-heading)] outline-none" />
        </div>
        <div className="max-h-64 space-y-0.5 overflow-y-auto">
          {filtered.map(c => {
            const name = conversationName(c, uid);
            return (
              <button key={c.id} disabled={sendingTo !== null} onClick={() => void handleForward(c)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-[var(--chat-subtle)] disabled:opacity-50">
                <span className="flex items-center gap-2.5 truncate">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded text-[10px] font-bold ${colorFor(name)}`}>
                    {c.kind === "channel" ? <Hash size={12} /> : c.kind === "group" ? <Users size={12} /> : initialsFor(name)}
                  </span>
                  <span className="truncate font-medium text-[var(--chat-text)]">{name}</span>
                </span>
                {sendingTo === c.id ? <Loader2 size={14} className="animate-spin text-[var(--chat-link)]" /> : <span className="rounded bg-[var(--chat-accent)] px-2.5 py-1 text-[11px] font-medium text-white">Send</span>}
              </button>
            );
          })}
          {!filtered.length && <p className="py-6 text-center text-xs text-[var(--chat-muted)]">No matching conversations.</p>}
        </div>
      </section>
    </div>
  );
}

function Thread({
  cid,
  parent,
  members,
  memberMap,
  avatarMap,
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
  avatarMap?: Record<string, string>;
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
    <aside className="absolute inset-0 z-20 flex flex-col border-l border-[var(--chat-border)] bg-[var(--chat-canvas)] xl:static xl:w-96 xl:shrink-0">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--chat-border)] px-4">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[15px] font-bold text-[var(--chat-heading)]">Thread</h2>
          <span className="text-xs text-[var(--chat-muted)]">{parent.senderName}</span>
        </div>
        <button aria-label="Close thread" onClick={close} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={17} /></button>
      </header>
      <div className="border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)]/60 px-4 py-3">
        <p className="text-xs font-bold text-[var(--chat-heading)]">{parent.senderName}</p>
        <p className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--chat-secondary)]">
          {parent.text || "📎 Shared a file"}
        </p>
      </div>
      {timeline.error && <p role="alert" className="p-3 text-xs text-[#E06C75]">{timeline.error}</p>}
      <MessageList {...timeline} memberNames={memberNames} memberMap={memberMap} avatarMap={avatarMap} readMap={readMap} isDm={isDm} onRead={onRead} onForward={onForward} />
      <ChatComposer cid={cid} parentId={parent.id} members={members} isChannel={isChannel} onSend={command => timeline.send(command, "You")} />
    </aside>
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
  const [activeTab, setActiveTab] = useState<"messages" | "files" | "pinned">("messages");
  const [fileFilter, setFileFilter] = useState<"all" | "images" | "docs" | "media">("all");
  const [pinned, setPinned] = useState<ChatMessage[]>([]);
  const [pinnedLoading, setPinnedLoading] = useState(false);
  const [sharedFiles, setSharedFiles] = useState<SharedFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<SharedFile | null>(null);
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

  const isDm = conversation.kind === "dm";
  const otherDmId = isDm ? conversation.memberIds.find(id => id !== uid) : undefined;
  const isSelfDm = isDm && !otherDmId;
  const otherDmOnline = isSelfDm ? true : Boolean(otherDmId && online.includes(otherDmId));
  const otherDmStatus = otherDmId ? memberStatuses[otherDmId] : undefined;
  const otherDmAvatar = isSelfDm
    ? resolveAvatarUrl(conversation.memberAvatars?.[uid])
    : otherDmId
      ? resolveAvatarUrl(conversation.memberAvatars?.[otherDmId])
      : null;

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

  useEffect(() => { void loadPinned(); }, [loadPinned]);
  useEffect(() => {
    if (activeTab === "files") void loadFiles();
    if (activeTab === "pinned") void loadPinned();
  }, [activeTab, loadFiles, loadPinned]);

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
    const expire = setInterval(() => setTyping(prev => Object.fromEntries(Object.entries(prev).filter(([, v]) => v.until > Date.now()))), 1000);
    const stop = subscribe(event => {
      if (event.conversationId === conversation.id && event.event === "typing") {
        const data = event.data as { userId: string; name: string };
        if (data.userId !== uid) setTyping(prev => ({ ...prev, [data.userId]: { name: data.name, until: Date.now() + 4000 } }));
      }
      if (event.conversationId === conversation.id && event.event === "message.updated") void loadPinned();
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
      if (people.length !== 1) { toast.info(people.length ? "Several teammates match. Enter a more specific name." : "No eligible teammate found."); return; }
      const { isConfirmed } = await ConfirmPopup({ title: `Add ${people[0].name}?`, text: "They will be added to this conversation and able to read its history.", btnTxt: "Add member", variant: "primary" });
      if (!isConfirmed) return;
      await chatApi.addMembers(conversation.id, [people[0].id]);
      await refresh();
    } catch (err) { toast.error(chatError(err)); }
  };

  const downloadFile = async (fid: string) => {
    try {
      const { url } = await chatApi.download(conversation.id, fid);
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) { toast.error(chatError(err)); }
  };

  const filteredFiles = sharedFiles.filter(f => {
    const cat = classifyFile(f);
    if (fileFilter === "images") return cat === "image";
    if (fileFilter === "media") return cat === "video" || cat === "audio";
    if (fileFilter === "docs") return !["image", "video", "audio"].includes(cat);
    return true;
  });

  const typingNames = Object.values(typing).map(t => t.name);

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--chat-canvas)] text-[var(--chat-text)]">
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Slack Two-Row Header: Row 1 = Star + Avatar + Title + Actions; Row 2 = Messages | Files & links | Pinned */}
        <header className="shrink-0 border-b border-[var(--chat-border)] bg-[var(--chat-canvas)]">
          <div className="flex h-12 items-center justify-between gap-3 px-4">
            <div className="flex min-w-0 items-center gap-2">
              <button aria-label="Back to conversations" onClick={back} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] md:hidden">
                <ArrowLeft size={18} />
              </button>
              <button
                type="button"
                title={isStarred ? "Remove from Starred" : "Star conversation"}
                aria-label={isStarred ? "Unstar conversation" : "Star conversation"}
                onClick={onToggleStar}
                className={`rounded p-1 transition ${isStarred ? "text-[var(--chat-pinned-text)]" : "text-[var(--chat-muted)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"}`}
              >
                <Star size={15} className={isStarred ? "fill-[#F2B84B]" : ""} />
              </button>
              <span className="relative shrink-0">
                {isDm && otherDmAvatar ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={otherDmAvatar} alt={title} className="h-6 w-6 rounded object-cover" />
                ) : (
                  <span className={`flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold ${isDm ? colorFor(title) : "bg-[var(--chat-subtle-strong)] text-[var(--chat-text)]"}`}>
                    {conversation.kind === "channel" ? (conversation.visibility === "private" ? <Lock size={13} /> : <Hash size={13} />) : conversation.kind === "group" ? <Users size={13} /> : initialsFor(title)}
                  </span>
                )}
                {isDm && (
                  <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#262624] ${otherDmOnline ? "bg-[#2BAC76]" : "bg-[var(--chat-disabled)]"}`} />
                )}
              </span>
              <h2 className="truncate text-[17px] font-bold tracking-tight text-[var(--chat-heading)]">{title}</h2>
              {isDm && otherDmStatus && (
                <span className="hidden sm:inline-flex items-center gap-1 rounded bg-[var(--chat-subtle)] px-2 py-0.5 text-[12px] text-[var(--chat-secondary)]">
                  <span>{otherDmStatus.emoji}</span>
                  <span>{otherDmStatus.text}</span>
                </span>
              )}
              {!isDm && (
                <button onClick={() => setMembers(!members)} className="hidden sm:inline-flex items-center gap-1 rounded px-2 py-0.5 text-[13px] text-[var(--chat-muted)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-text)]">
                  <Users size={13} />
                  <span>{conversation.memberIds.length}</span>
                </button>
              )}
            </div>

            {/* Right Header Utility Icons */}
            <div className="flex items-center gap-1">
              <button type="button" title={capabilities?.calls ? "Start huddle" : "Calling requires LiveKit setup"} aria-label="Start voice call" disabled={!capabilities?.calls} onClick={() => void startCall(conversation.id, "voice")} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] disabled:opacity-30">
                <Headphones size={16} />
              </button>
              <button type="button" title={capabilities?.calls ? "Start video call" : "Calling requires LiveKit setup"} aria-label="Start video call" disabled={!capabilities?.calls} onClick={() => void startCall(conversation.id, "video")} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] disabled:opacity-30">
                <Video size={16} />
              </button>
              <button type="button" title={isMuted ? "Unmute notifications" : "Mute notifications"} aria-label={isMuted ? "Unmute" : "Mute"} onClick={onToggleMute} className={`rounded p-1.5 transition ${isMuted ? "bg-[var(--chat-subtle-strong)] text-[var(--chat-heading)]" : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"}`}>
                {isMuted ? <BellOff size={16} /> : <Bell size={16} />}
              </button>
              <button type="button" title="Search in conversation" aria-label="Search messages" onClick={() => { setSearchOpen(prev => { if (prev) setSearchInput(""); return !prev; }); }} className={`rounded p-1.5 transition ${searchOpen || searchInput ? "bg-[var(--chat-subtle-strong)] text-[var(--chat-heading)]" : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"}`}>
                <Search size={16} />
              </button>
              <button type="button" title={history ? "Back to messages" : "Call history"} aria-label="Call history" onClick={() => setHistory(!history)} className={`rounded p-1.5 transition ${history ? "bg-[var(--chat-subtle-strong)] text-[var(--chat-heading)]" : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"}`}>
                <Clock size={16} />
              </button>
              {!isDm && conversation.ownerId === uid && (
                <button type="button" title="Channel / Group settings" aria-label="Conversation settings" onClick={() => setSettingsOpen(true)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]">
                  <Settings size={16} />
                </button>
              )}
              <button type="button" title="Details & members" aria-label="Show members" onClick={() => setMembers(!members)} className={`rounded p-1.5 transition ${members ? "bg-[var(--chat-subtle-strong)] text-[var(--chat-heading)]" : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"}`}>
                <Info size={16} />
              </button>
            </div>
          </div>

          {/* Row 2: Slack Header Tabs (Messages | Files & links | Pinned) */}
          <div className="flex items-center gap-1 px-4 text-[13px]">
            <button
              type="button"
              onClick={() => { setHistory(false); setActiveTab("messages"); }}
              className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 font-medium transition ${activeTab === "messages" && !history
                ? "border-[var(--chat-heading)] text-[var(--chat-heading)]"
                : "border-transparent text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"
                }`}
            >
              <MessageSquare size={14} />
              <span>Messages</span>
            </button>
            <button
              type="button"
              onClick={() => { setHistory(false); setActiveTab("files"); }}
              className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 font-medium transition ${activeTab === "files" && !history
                ? "border-[var(--chat-heading)] text-[var(--chat-heading)]"
                : "border-transparent text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"
                }`}
            >
              <FolderOpen size={14} />
              <span>Files &amp; links</span>
            </button>
            <button
              type="button"
              onClick={() => { setHistory(false); setActiveTab("pinned"); }}
              className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 font-medium transition ${activeTab === "pinned" && !history
                ? "border-[var(--chat-heading)] text-[var(--chat-heading)]"
                : "border-transparent text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"
                }`}
            >
              <Pin size={14} />
              <span>Pinned</span>
              {pinned.length > 0 && <span className="rounded-full bg-[var(--chat-subtle-strong)] px-1.5 text-[11px] text-[var(--chat-text)]">{pinned.length}</span>}
            </button>
          </div>
        </header>

        {/* Collapsible Search Bar */}
        {(searchOpen || searchInput) && (
          <div className="flex items-center gap-2 border-b border-[var(--chat-border)] bg-[var(--chat-surface)] px-5 py-2">
            <Search size={14} className="text-[var(--chat-muted)]" />
            <input autoFocus aria-label="Search this conversation" value={searchInput} onChange={e => setSearchInput(e.target.value)} maxLength={100} placeholder={`Search in ${title}…`} className="min-w-0 flex-1 bg-transparent text-xs text-[var(--chat-heading)] outline-none" />
            <button type="button" aria-label="Close search" onClick={() => { setSearchInput(""); setSearchOpen(false); }} className="rounded p-1 text-[var(--chat-muted)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={13} /></button>
          </div>
        )}

        {/* Members Strip */}
        {members && (
          <div className="max-h-52 overflow-auto border-b border-[var(--chat-border)] bg-[var(--chat-sidebar)] px-5 py-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--chat-muted)]">
                {conversation.description || (isSelfDm ? "Personal space" : "Conversation members")}
              </p>
              {conversation.ownerId === uid && conversation.kind !== "dm" && (
                <button onClick={() => void invite()} className="text-xs font-semibold text-[var(--chat-link)] hover:underline">+ Add member</button>
              )}
            </div>
            <div className="grid gap-1 sm:grid-cols-2">
              {conversation.memberIds.map(id => {
                const st = memberStatuses[id];
                return (
                  <div key={id} className="flex items-center gap-2 rounded-lg bg-[var(--chat-surface)] px-2.5 py-1.5 text-xs">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${online.includes(id) ? "bg-[#2BAC76]" : "bg-[var(--chat-disabled)]"}`} />
                    <span className="truncate font-medium text-[var(--chat-text)]">{conversation.memberNames[id]}{id === uid ? " (you)" : ""}</span>
                    {st && <span className="truncate text-[10px] text-[var(--chat-muted)]">{st.emoji} {st.text}</span>}
                    {id === conversation.ownerId && <span className="rounded bg-[var(--chat-subtle-strong)] px-1.5 py-0.5 text-[10px] text-[var(--chat-secondary)]">Owner</span>}
                    {conversation.ownerId === uid && id !== uid && conversation.kind !== "dm" && (
                      <button
                        onClick={async () => {
                          const { isConfirmed } = await ConfirmPopup({ title: `Remove ${conversation.memberNames[id]}?`, text: "They will no longer have access to this conversation.", btnTxt: "Remove", variant: "danger" });
                          if (isConfirmed) void chatApi.removeMember(conversation.id, id).then(refresh).catch(err => toast.error(chatError(err)));
                        }}
                        className="ml-auto text-[11px] text-[#E06C75] hover:underline"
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
          <div className="flex items-center justify-between gap-3 border-b border-[#D97757]/40 bg-[var(--chat-accent)]/20 px-5 py-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#2BAC76]">
              <Headphones size={15} />
              {activeCall.kind === "video" ? "Video call" : "Huddle"} · {activeCall.participants.length} joined
            </span>
            <button onClick={() => void joinCall(activeCall)} className="rounded bg-[var(--chat-accent)] px-3 py-1 text-xs font-medium text-white hover:bg-[var(--chat-accent-hover)]">Join</button>
          </div>
        )}

        {/* Tab Views */}
        {history ? (
          <div className="flex-1 overflow-auto p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--chat-heading)]">Recent calls</h3>
              <button onClick={() => setHistory(false)} className="text-xs font-medium text-[var(--chat-link)] hover:underline">Back to messages</button>
            </div>
            {!callHistory.length && <p className="text-sm text-[var(--chat-muted)]">No calls in this conversation yet.</p>}
            {callHistory.map(call => (
              <div key={call.id} className="mb-2 flex items-center gap-3 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3 text-sm">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--chat-subtle-strong)] text-[var(--chat-link)]"><Phone size={15} /></span>
                <div>
                  <p className="text-xs font-semibold text-[var(--chat-heading)]">{call.creatorName} · {call.kind}</p>
                  <p className="text-[11px] text-[var(--chat-muted)]">{new Date(call.createdAt).toLocaleString()} · {call.status}</p>
                </div>
              </div>
            ))}
          </div>
        ) : activeTab === "files" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-1.5 border-b border-[var(--chat-border-soft)] px-5 py-2.5">
              {(["all", "images", "docs", "media"] as const).map(item => (
                <button key={item} onClick={() => setFileFilter(item)} className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${fileFilter === item ? "bg-[var(--chat-subtle-strong)] text-[var(--chat-heading)]" : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"}`}>
                  {item}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {filesLoading ? (
                <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-[var(--chat-link)]" /></div>
              ) : !filteredFiles.length ? (
                <div className="py-14 text-center">
                  <FolderOpen size={28} className="mx-auto text-[var(--chat-disabled)]" />
                  <p className="mt-2 text-xs text-[var(--chat-muted)]">No shared files in this category yet.</p>
                </div>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredFiles.map(file => {
                    const cat = classifyFile(file);
                    const url = chatApi.fileContentUrl(conversation.id, file.id);
                    const isImage = cat === "image";
                    const isPdf = cat === "pdf";
                    return (
                      <div key={file.id} className="flex items-center gap-3 rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3 transition hover:border-[var(--chat-border-strong)]">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          title={`Click to preview ${file.name}`}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none cursor-pointer"
                        >
                          {isImage ? (
                            <span className="h-11 w-11 shrink-0 overflow-hidden rounded bg-[var(--chat-canvas)]">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt={file.name} className="h-full w-full object-cover" />
                            </span>
                          ) : (
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded bg-[var(--chat-subtle-strong)] text-[var(--chat-link)]"><FileText size={18} /></span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[var(--chat-heading)] hover:underline" title={file.name}>{file.name}</p>
                            <p className="truncate text-[11px] text-[var(--chat-muted)]">{formatFileSize(file.size)} · {file.uploaderName || "Teammate"}</p>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button type="button" title="Preview" onClick={() => setPreviewFile(file)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><Eye size={14} /></button>
                          <button type="button" title="Download" onClick={() => void downloadFile(file.id)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><Download size={14} /></button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "pinned" ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {pinnedLoading ? (
              <div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin text-[var(--chat-link)]" /></div>
            ) : !pinned.length ? (
              <div className="py-14 text-center">
                <Pin size={26} className="mx-auto text-[var(--chat-disabled)]" />
                <p className="mt-2 text-xs text-[var(--chat-muted)]">No pinned messages yet. Hover any message and click the pin icon.</p>
              </div>
            ) : (
              <div className="max-w-3xl space-y-2.5">
                {pinned.map(msg => (
                  <div key={msg.id} className="rounded-lg border border-[#E8912D]/30 bg-[var(--chat-surface)] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="truncate text-xs font-bold text-[var(--chat-heading)]">{msg.senderName}</span>
                        <span className="shrink-0 text-[10px] text-[var(--chat-muted)]">{new Date(msg.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
                      </div>
                      <button
                        type="button"
                        title="Unpin"
                        onClick={() => void chatApi.pin(conversation.id, msg.id).then(updated => { timeline.update(updated); void loadPinned(); }).catch(err => toast.error(chatError(err)))}
                        className="rounded p-1 text-[var(--chat-pinned-text)] hover:bg-[var(--chat-subtle-strong)]"
                      >
                        <PinOff size={13} />
                      </button>
                    </div>
                    {msg.text ? <div className="mt-1"><FormattedMessageText text={msg.text} memberNames={memberNames} /></div> : <p className="mt-1 text-xs text-[var(--chat-secondary)]">📎 {msg.attachments.map(a => a.name).join(", ")}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {timeline.error && <p role="alert" className="bg-red-500/15 px-5 py-2 text-xs text-[#E06C75]">{timeline.error}</p>}
            <MessageList
              {...timeline}
              memberNames={memberNames}
              memberMap={conversation.memberNames}
              avatarMap={conversation.memberAvatars}
              readMap={conversation.read}
              isDm={isDm}
              unreadAfterSeq={initialReadSeq}
              onThread={m => setThread(m)}
              onRead={read}
              onPinChange={() => void loadPinned()}
              onForward={onForward}
            />
            {typingNames.length > 0 && (
              <div aria-live="polite" className="flex items-center gap-2 bg-[var(--chat-canvas)] px-5 py-1 text-[11px] text-[var(--chat-secondary)]">
                <span className="inline-flex gap-0.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#B4B2A9] [animation-delay:-0.2s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#B4B2A9] [animation-delay:-0.1s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#B4B2A9]" />
                </span>
                <span><strong className="text-[var(--chat-heading)]">{typingNames.join(", ")}</strong> is typing…</span>
              </div>
            )}
            {conversation.archived ? (
              <div className="flex items-center justify-between gap-3 border-t border-[var(--chat-border)] bg-[var(--chat-surface)] px-5 py-3 text-xs text-[var(--chat-pinned-text)]">
                <span className="flex items-center gap-2 font-medium"><Archive size={15} />This conversation is archived.</span>
                {conversation.ownerId === uid && (
                  <button type="button" onClick={() => setSettingsOpen(true)} className="shrink-0 rounded bg-[var(--chat-accent)] px-3 py-1 text-xs font-medium text-white">Manage</button>
                )}
              </div>
            ) : (
              !search && (
                <ChatComposer
                  key={conversation.id}
                  cid={conversation.id}
                  targetName={title}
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
          avatarMap={conversation.memberAvatars}
          readMap={conversation.read}
          isDm={isDm}
          isChannel={conversation.kind !== "dm"}
          onRead={read}
          onForward={onForward}
          close={() => setThread(null)}
        />
      )}

      {settingsOpen && <ChannelSettingsDialog conversation={conversation} onUpdated={refresh} onClose={() => setSettingsOpen(false)} />}
      {previewFile && (
        <FilePreviewModal
          cid={conversation.id}
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onDownload={fid => void downloadFile(fid)}
        />
      )}
    </div>
  );
}

export default function ChatWorkspace() {
  const { uid, conversations, capabilities, connection, error, refresh, reminders, snoozeReminder, completeReminder, deleteReminder, notificationPermission, enableDesktopNotifications, chatTheme, toggleChatTheme } = useChat();
  const router = useRouter();
  const selected = useSearchParams().get("conversation") || "";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "channels">("all");
  const [openSections, setOpenSections] = useState({ starred: true, channels: true, groups: true, dms: true });
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs(uid));
  const [onlinePeers, setOnlinePeers] = useState<Set<string>>(new Set());
  const [peerStatuses, setPeerStatuses] = useState<Record<string, UserStatus>>({});
  const [statusOpen, setStatusOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [slackImportOpen, setSlackImportOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setGlobalSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [create, setCreate] = useState(false);
  const [discover, setDiscover] = useState<Pick<Conversation, "id" | "name" | "description">[] | null>(null);
  const current = conversations.find(c => c.id === selected);

  useEffect(() => { setPrefs(loadChatPrefs(uid)); }, [uid]);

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
    updatePrefs(prev => ({ ...prev, starred: prev.starred.includes(cid) ? prev.starred.filter(id => id !== cid) : [...prev.starred, cid] }));

  const toggleMute = (cid: string) =>
    updatePrefs(prev => ({ ...prev, muted: prev.muted.includes(cid) ? prev.muted.filter(id => id !== cid) : [...prev.muted, cid] }));

  const hideDm = (cid: string) => {
    updatePrefs(prev => ({ ...prev, hidden: prev.hidden.includes(cid) ? prev.hidden : [...prev.hidden, cid], starred: prev.starred.filter(id => id !== cid) }));
    if (selected === cid) router.replace("/communication", { scroll: false });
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
      void chatApi.bulkPresence().then(res => {
        if (!cancelled) {
          setOnlinePeers(new Set(res.onlineIds));
          if (res.statuses) setPeerStatuses(res.statuses);
        }
      }).catch(() => { });
    poll();
    const timer = setInterval(poll, 20000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [capabilities?.ready]);

  const myStatus = peerStatuses[uid] || null;
  const hiddenSet = new Set(prefs.hidden);
  const searching = query.trim().length > 0;

  useEffect(() => {
    if (!prefs.hidden.length) return;
    const toRestore = conversations.filter(c => prefs.hidden.includes(c.id) && (c.unread || 0) > 0).map(c => c.id);
    if (toRestore.length) updatePrefs(prev => ({ ...prev, hidden: prev.hidden.filter(id => !toRestore.includes(id)) }));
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

  // Compact Slack-style single-line sidebar row
  const renderConversationRow = (c: Conversation) => {
    const name = conversationName(c, uid);
    const active = selected === c.id;
    const isDm = c.kind === "dm";
    const peerId = isDm ? c.memberIds.find(id => id !== uid) : undefined;
    const isSelf = isDm && !peerId;
    const peerOnline = isSelf ? true : Boolean(peerId && onlinePeers.has(peerId));
    const peerStatus = peerId ? peerStatuses[peerId] : undefined;
    const peerAvatar = isSelf
      ? resolveAvatarUrl(c.memberAvatars?.[uid])
      : peerId
        ? resolveAvatarUrl(c.memberAvatars?.[peerId])
        : null;
    const isMuted = mutedSet.has(c.id);

    return (
      <div
        key={c.id}
        className={`group relative mb-0.5 flex w-full items-center rounded-md transition ${active
          ? "bg-[var(--chat-active)] text-[var(--chat-heading)]"
          : c.unread
            ? "text-[var(--chat-heading)] hover:bg-[var(--chat-subtle)]"
            : "text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-text)]"
          }`}
      >
        <button
          type="button"
          onClick={() => select(c.id)}
          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left"
        >
          <span className="relative shrink-0">
            {isDm ? (
              peerAvatar ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={peerAvatar} alt={name} className="h-5 w-5 rounded object-cover" />
              ) : (
                <span className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold ${colorFor(name)}`}>
                  {initialsFor(name)}
                </span>
              )
            ) : (
              <span className="flex h-5 w-5 items-center justify-center text-[var(--chat-secondary)]">
                {c.kind === "channel" ? (c.visibility === "private" ? <Lock size={13} /> : <Hash size={14} />) : <Users size={13} />}
              </span>
            )}
            {isDm && (
              <span
                aria-hidden="true"
                className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[var(--chat-sidebar)] ${peerOnline ? "bg-[#2BAC76]" : "bg-[var(--chat-disabled)]"
                  }`}
              />
            )}
          </span>
          <span className={`flex min-w-0 flex-1 items-center gap-1.5 ${isDm && !searching ? "pr-5" : ""}`}>
            <span className={`truncate text-[14.5px] leading-snug ${c.unread ? "font-bold text-[var(--chat-heading)]" : "font-normal"}`}>
              {name}
            </span>
            {peerStatus?.emoji && (
              <span className="shrink-0 text-xs" title={`${peerStatus.emoji} ${peerStatus.text}`}>{peerStatus.emoji}</span>
            )}
          </span>
          {isMuted && <BellOff size={11} className={`shrink-0 text-[var(--chat-disabled)] ${isDm && !searching ? "group-hover:opacity-0" : ""}`} />}
          {!!c.unread && (
            <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ${isMuted ? "bg-[var(--chat-disabled)]" : "bg-[#CD2553]"} ${isDm && !searching ? "group-hover:opacity-0" : ""}`}>
              {c.unread > 99 ? "99+" : c.unread}
            </span>
          )}
        </button>
        {isDm && !searching && (
          <button
            type="button"
            aria-label={`Remove ${name} from sidebar`}
            title="Close direct message"
            onClick={e => { e.stopPropagation(); hideDm(c.id); }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--chat-muted)] opacity-0 transition hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] focus:opacity-100 group-hover:opacity-100"
          >
            <X size={13} />
          </button>
        )}
      </div>
    );
  };

  const renderSection = (
    key: "starred" | "channels" | "groups" | "dms",
    label: string,
    items: Conversation[],
    action?: { label: string; onClick: () => void },
  ) => {
    if (!items.length && !action) return null;
    const isOpen = openSections[key];
    return (
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setOpenSections(prev => ({ ...prev, [key]: !prev[key] }))}
          className="flex w-full items-center gap-1 px-2 py-1 text-[13px] font-medium text-[var(--chat-secondary)] hover:text-[var(--chat-heading)]"
        >
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {key === "starred" && <Star size={12} className="mr-0.5 text-[var(--chat-secondary)]" />}
          <span>{label}</span>
        </button>
        {isOpen && (
          <div className="mt-0.5">
            {items.map(renderConversationRow)}
            {action && (
              <button
                type="button"
                disabled={!capabilities?.ready}
                onClick={action.onClick}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[14px] text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)] disabled:opacity-30"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded bg-[var(--chat-subtle)]"><Plus size={13} /></span>
                <span>{action.label}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] text-[var(--chat-text)] shadow-2xl">
      {/* Slack Dark Sidebar (#1F1E1D) */}
      <aside
        className={`${current ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-[var(--chat-border)] bg-[var(--chat-sidebar)] md:w-64 lg:w-[270px] xl:w-[285px]`}
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--chat-border-soft)] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[17px] font-bold tracking-tight text-[var(--chat-heading)]">Team Chat</h2>
            <span
              title={connection === "online" ? "Connected" : connection === "connecting" ? "Connecting…" : "Reconnecting"}
              className={`h-2 w-2 shrink-0 rounded-full ${connection === "online" ? "bg-[#2BAC76]" : connection === "connecting" ? "bg-[#E8912D] animate-pulse" : "bg-[#E01E5A]"}`}
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={chatTheme === "dark" ? "Switch Team Chat to light theme" : "Switch Team Chat to dark theme"}
              title={chatTheme === "dark" ? "Light theme" : "Dark theme"}
              onClick={toggleChatTheme}
              className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] cursor-pointer"
            >
              <Sun
                size={15}
                className={`absolute transition-all duration-500 ease-out ${chatTheme === "dark"
                  ? "rotate-0 scale-100 opacity-100"
                  : "rotate-90 scale-0 opacity-0"
                  }`}
              />
              <Moon
                size={15}
                className={`absolute transition-all duration-500 ease-out ${chatTheme === "light"
                  ? "rotate-0 scale-100 opacity-100"
                  : "-rotate-90 scale-0 opacity-0"
                  }`}
              />
            </button>
            <button type="button" aria-label={prefs.soundEnabled ? "Mute notification sounds" : "Enable notification sounds"} title={prefs.soundEnabled ? "Sounds on" : "Sounds off"} onClick={toggleSound} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]">
              {prefs.soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            <button aria-label="New message" title="New message" disabled={!capabilities?.ready} onClick={() => setCreate(true)} className="rounded p-1.5 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)] disabled:opacity-30">
              <SquarePen size={16} />
            </button>
          </div>
        </header>

        {/* Search + Status + Filter Pills */}
        <div className="space-y-2 border-b border-[var(--chat-border-soft)] px-3 py-2.5">
          {notificationPermission === "default" && (
            <button
              type="button"
              onClick={() => void enableDesktopNotifications()}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--chat-accent)]/40 bg-[var(--chat-pinned-bg)] px-2.5 py-2 text-left text-xs text-[var(--chat-heading)] transition hover:bg-[var(--chat-pinned-hover)] cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Bell size={14} className="shrink-0 text-[var(--chat-link)]" />
                <span className="truncate font-medium">Enable desktop alerts</span>
              </span>
              <span className="shrink-0 rounded bg-[var(--chat-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">Allow</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 rounded-md border border-[var(--chat-border)] bg-[var(--chat-surface)] px-2.5 focus-within:border-[var(--chat-border-strong)]">
            <Search size={14} className="shrink-0 text-[var(--chat-muted)]" />
            <input
              aria-label="Find a conversation or press Enter to search all chats"
              placeholder="Search chats, messages, files…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && query.trim()) {
                  e.preventDefault();
                  setGlobalSearchOpen(true);
                }
              }}
              className="w-full bg-transparent py-1.5 text-[13px] text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none"
            />
            {query ? (
              <button aria-label="Clear search" onClick={() => setQuery("")} className="text-[var(--chat-muted)] hover:text-[var(--chat-heading)]"><X size={13} /></button>
            ) : null}
            <button
              type="button"
              title="Search across all messages & files (⌘⇧K)"
              onClick={() => setGlobalSearchOpen(true)}
              className="shrink-0 rounded bg-[var(--chat-subtle-strong)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--chat-secondary)] transition hover:bg-[var(--chat-active)] hover:text-[var(--chat-heading)] cursor-pointer"
            >
              All
            </button>
          </div>

          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[13px] text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              {myStatus ? (
                <>
                  <span className="shrink-0 text-sm">{myStatus.emoji}</span>
                  <span className="truncate text-[var(--chat-text)]">{myStatus.text}</span>
                </>
              ) : (
                <>
                  <SmilePlus size={15} className="shrink-0 text-[var(--chat-muted)]" />
                  <span className="truncate text-[var(--chat-muted)]">Update your status</span>
                </>
              )}
            </span>
            <span className="shrink-0 text-[11px] text-[var(--chat-muted)]">{myStatus ? "Edit" : "Set"}</span>
          </button>

          <button
            type="button"
            onClick={() => setRemindersOpen(true)}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[13px] text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              <BellRing size={14} className={`shrink-0 ${reminders.some(r => r.status === "triggered") ? "text-[var(--chat-link)] animate-pulse" : "text-[var(--chat-muted)]"}`} />
              <span className="truncate">Reminders</span>
            </span>
            {reminders.length > 0 && (
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ${reminders.some(r => r.status === "triggered") ? "bg-[var(--chat-accent)]" : "bg-[var(--chat-disabled)]"}`}>
                {reminders.length}
              </span>
            )}
          </button>

          <div className="grid grid-cols-3 gap-1 rounded-md bg-[var(--chat-subtle)] p-0.5">
            {(["all", "unread", "channels"] as const).map(item => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={`flex items-center justify-center gap-1 rounded py-1 text-[12px] font-medium capitalize transition ${filter === item ? "bg-[var(--chat-active)] text-[var(--chat-heading)]" : "text-[var(--chat-muted)] hover:text-[var(--chat-text)]"
                  }`}
              >
                <span>{item}</span>
                {item === "unread" && totalUnread > 0 && (
                  <span className="rounded-full bg-[#CD2553] px-1.5 text-[10px] font-bold text-[var(--chat-heading)]">{totalUnread > 99 ? "99+" : totalUnread}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Slack Sections */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
          {useGroupedSections ? (
            <>
              {renderSection("starred", "Starred", starredItems)}
              {renderSection("channels", "Channels", channels, { label: "Add channels", onClick: () => setCreate(true) })}
              {renderSection("groups", "Groups", groups)}
              {renderSection("dms", "Direct messages", dms, { label: "Invite people", onClick: () => setCreate(true) })}
            </>
          ) : (
            visible.map(renderConversationRow)
          )}
          {!visible.length && capabilities?.ready && (
            <p className="px-4 py-10 text-center text-xs text-[var(--chat-muted)]">
              {query ? "No matching conversations." : "Your conversations will appear here."}
            </p>
          )}
        </div>

        {/* Footer: Import from Slack + Browse Channels */}
        <div className="border-t border-[var(--chat-border)]">
          <button
            type="button"
            disabled={!capabilities?.ready}
            onClick={() => setSlackImportOpen(true)}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)] disabled:opacity-30 cursor-pointer"
          >
            <DownloadCloud size={15} className="text-[var(--chat-link)]" />
            <span>Import from Slack</span>
          </button>
          <button
            disabled={!capabilities?.ready}
            onClick={() => void chatApi.discover().then(setDiscover).catch(err => toast.error(chatError(err)))}
            className="flex w-full items-center gap-2 border-t border-[var(--chat-border-soft)] px-3.5 py-2 text-[13px] text-[var(--chat-secondary)] transition hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)] disabled:opacity-30 cursor-pointer"
          >
            <Hash size={15} />
            <span>Browse company channels</span>
          </button>
        </div>
      </aside>

      {/* Main Conversation Canvas */}
      {error ? (
        <div role="alert" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-[var(--chat-canvas)] p-8 text-center">
          <WifiOff size={32} className="text-[#E8912D]" />
          <h2 className="text-base font-bold text-[var(--chat-heading)]">Chat is not ready yet</h2>
          <p className="max-w-md text-sm text-[var(--chat-secondary)]">{error}</p>
          <button onClick={() => window.location.reload()} className="rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-4 py-2 text-xs font-medium text-[var(--chat-heading)] hover:bg-[var(--chat-subtle-strong)]">Try again</button>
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
        <div className="hidden flex-1 flex-col items-center justify-center gap-4 bg-[var(--chat-canvas)] p-8 text-center md:flex">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--chat-surface)] text-[var(--chat-link)] ring-1 ring-white/10">
            <MessageSquare size={26} />
          </span>
          <div>
            <h2 className="text-base font-bold text-[var(--chat-heading)]">Select a channel or direct message</h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--chat-muted)]">
              Collaborate with your team in channels, share files, voice clips, and keep personal notes in your own DM.
            </p>
          </div>
          <button disabled={!capabilities?.ready} onClick={() => setCreate(true)} className="flex items-center gap-2 rounded-lg bg-[var(--chat-accent)] px-4 py-2 text-xs font-semibold text-[var(--chat-heading)] transition hover:bg-[var(--chat-accent-hover)] disabled:opacity-30">
            <Plus size={15} /> New conversation
          </button>
          {!capabilities && <Loader2 size={18} className="animate-spin text-[var(--chat-muted)]" />}
        </div>
      )}

      {create && <ConversationDialog close={() => setCreate(false)} onSelect={select} />}

      {globalSearchOpen && (
        <GlobalSearchModal
          initialQuery={query}
          onSelectConversation={cid => {
            select(cid);
            setQuery("");
          }}
          onClose={() => setGlobalSearchOpen(false)}
        />
      )}

      {slackImportOpen && (
        <SlackImportModal
          onImported={refresh}
          onClose={() => setSlackImportOpen(false)}
        />
      )}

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

      {remindersOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs" onClick={() => setRemindersOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Message reminders" className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-5 text-[var(--chat-text)] shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BellRing size={17} className="text-[var(--chat-link)]" />
                <h2 className="text-base font-bold text-[var(--chat-heading)]">Message Reminders</h2>
                {reminders.length > 0 && (
                  <span className="rounded-full bg-[var(--chat-subtle-strong)] px-2 py-0.5 text-xs font-semibold text-[var(--chat-text)]">
                    {reminders.length}
                  </span>
                )}
              </div>
              <button aria-label="Close" onClick={() => setRemindersOpen(false)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]">
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
              {reminders.length === 0 ? (
                <div className="py-12 text-center">
                  <Clock size={28} className="mx-auto text-[var(--chat-disabled)]" />
                  <p className="mt-2 text-sm font-semibold text-[var(--chat-heading)]">No active reminders</p>
                  <p className="mt-1 text-xs text-[var(--chat-muted)]">Hover any message and click the clock icon to set a reminder.</p>
                </div>
              ) : (
                reminders.map((r: ChatReminder) => {
                  const isDue = r.status === "triggered";
                  return (
                    <div
                      key={r.id}
                      className={`rounded-xl border p-3.5 ${
                        isDue
                          ? "border-[var(--chat-accent)]/50 bg-[var(--chat-pinned-bg)]"
                          : "border-[var(--chat-border)] bg-[var(--chat-surface)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--chat-heading)]">
                            {r.senderName} <span className="font-normal text-[var(--chat-muted)]">in {r.conversationName}</span>
                          </p>
                          <p className={`mt-0.5 text-[11px] font-medium ${isDue ? "text-[var(--chat-link)]" : "text-[var(--chat-muted)]"}`}>
                            {isDue ? "Due now · " : ""}
                            {new Date(r.remindAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                          </p>
                        </div>
                        <button
                          type="button"
                          title="Delete reminder"
                          aria-label="Delete reminder"
                          onClick={() => void deleteReminder(r.id).catch(err => toast.error(chatError(err)))}
                          className="rounded p-1 text-[var(--chat-muted)] hover:bg-red-500/15 hover:text-[#E06C75]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <p className="mt-2 line-clamp-2 rounded-lg bg-[var(--chat-canvas)] px-2.5 py-1.5 text-xs text-[var(--chat-text)]">
                        {r.messagePreview}
                      </p>
                      {r.note && <p className="mt-1.5 text-[11px] italic text-[var(--chat-secondary)]">Note: {r.note}</p>}
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => { select(r.conversationId); setRemindersOpen(false); }}
                          className="rounded-lg bg-[var(--chat-accent)] px-3 py-1 text-xs font-semibold text-white hover:bg-[var(--chat-accent-hover)]"
                        >
                          Open chat
                        </button>
                        <button
                          type="button"
                          onClick={() => void snoozeReminder(r.id, 30).catch(err => toast.error(chatError(err)))}
                          className="rounded-lg border border-[var(--chat-border-strong)] px-2.5 py-1 text-xs font-medium text-[var(--chat-text)] hover:bg-[var(--chat-subtle)]"
                        >
                          Snooze +30m
                        </button>
                        <button
                          type="button"
                          onClick={() => void completeReminder(r.id).then(() => toast.success("Reminder completed")).catch(err => toast.error(chatError(err)))}
                          className="ml-auto flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-500 hover:bg-emerald-500/20"
                        >
                          <Check size={12} /> Done
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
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
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-label="Browse company channels" className="w-full max-w-lg rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] p-6 text-[var(--chat-text)] shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--chat-heading)]">Explore company channels</h2>
              <button aria-label="Close channel browser" onClick={() => setDiscover(null)} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={19} /></button>
            </div>
            <div className="max-h-80 overflow-auto">
              {discover.length === 0 && <p className="py-8 text-center text-sm text-[var(--chat-muted)]">No public channels to join yet.</p>}
              {discover.map(c => (
                <div key={c.id} className="flex items-center justify-between gap-3 border-b border-[var(--chat-border)] py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--chat-heading)]"># {c.name}</p>
                    <p className="truncate text-xs text-[var(--chat-muted)]">{c.description}</p>
                  </div>
                  <button
                    onClick={() => void chatApi.joinChannel(c.id).then(async () => { await refresh(); select(c.id); setDiscover(null); }).catch(err => toast.error(chatError(err)))}
                    className="rounded-lg bg-[var(--chat-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--chat-heading)] hover:bg-[var(--chat-accent-hover)]"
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
