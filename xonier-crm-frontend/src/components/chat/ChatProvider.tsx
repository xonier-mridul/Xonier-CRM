"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { BellRing, Check, Clock, MessageSquare, Phone, PhoneOff, Video, X } from "lucide-react";
import { toast } from "react-toastify";
import type { RootState } from "@/src/store";
import { chatApi, chatError, websocketUrl } from "@/src/services/chat.service";
import type { Capabilities, ChatCall, ChatEvent, ChatMessage, ChatReminder, Conversation, JoinCall } from "@/src/types/chat";
import { loadChatPrefs, playNotificationChime, requestDesktopNotificationPermission, showDesktopNotification } from "./chatPrefs";

const CallRoom = dynamic(() => import("./CallRoom"), { ssr: false });
interface ChatContextValue {
  uid: string; conversations: Conversation[]; capabilities: Capabilities | null;
  connection: "connecting" | "online" | "offline"; error: string;
  refresh: () => Promise<void>;
  subscribe: (fn: (event: ChatEvent) => void) => () => void;
  typing: (cid: string) => void;
  startCall: (cid: string, kind: "voice" | "video") => Promise<void>;
  joinCall: (call: ChatCall) => Promise<void>;
  calls: ChatCall[];
  reminders: ChatReminder[];
  refreshReminders: () => Promise<void>;
  snoozeReminder: (rid: string, minutes: number) => Promise<void>;
  completeReminder: (rid: string) => Promise<void>;
  deleteReminder: (rid: string) => Promise<void>;
  notificationPermission: NotificationPermission | "unsupported";
  enableDesktopNotifications: () => Promise<NotificationPermission | "unsupported">;
  chatTheme: "dark" | "light";
  chatThemeAnimating: boolean;
  toggleChatTheme: () => void;
}
const ChatContext = createContext<ChatContextValue | null>(null);
export function useChat() {
  const context = useContext(ChatContext);
  if (!context) throw new Error("ChatProvider is required");
  return context;
}

export default function ChatProvider({ children }: { children: React.ReactNode }) {
  const auth = useSelector((s: RootState) => s.auth);
  const accountKey = auth.user?.id || auth.user?._id || "signed-out";
  // A different login gets a fresh socket, state and call lifecycle. In-flight
  // requests from the previous account cannot populate the new account's inbox.
  return <ChatSession key={accountKey}>{children}</ChatSession>;
}

function ChatSession({ children }: { children: React.ReactNode }) {
  const auth = useSelector((s: RootState) => s.auth);
  const accountId = auth.user?.id || auth.user?._id || "";
  const enabled = Boolean(accountId && auth.user?.companyId && !auth.isAdmin);
  const [uid, setUid] = useState(accountId);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [calls, setCalls] = useState<ChatCall[]>([]);
  const [reminders, setReminders] = useState<ChatReminder[]>([]);
  const [dismissedBannerIds, setDismissedBannerIds] = useState<Set<string>>(new Set());
  const notifiedRemindersRef = useRef<Set<string>>(new Set());
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission;
  });

  const enableDesktopNotifications = useCallback(async () => {
    const res = await requestDesktopNotificationPermission();
    setNotificationPermission(res);
    if (res === "granted") {
      const fired = showDesktopNotification(
        "Trakeroo Team Chat",
        "Desktop notifications are active! You will see alerts here even when using other apps.",
        undefined,
        { requireInteraction: false, silent: false },
      );
      if (fired) {
        toast.success("Test OS notification sent! If you didn't see a banner at top-right, enable Chrome notifications in macOS/Windows System Settings.");
      }
    } else if (res === "denied") {
      toast.error("Browser notifications are blocked. Click the lock/tune icon in your browser address bar → Notifications → Allow.");
    } else if (res === "unsupported") {
      toast.error("Desktop notifications require HTTPS (or localhost) in this browser.");
    }
    return res;
  }, []);

  // Keep permission state synced when user changes it in browser settings
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const syncPerm = () => setNotificationPermission(Notification.permission);
    window.addEventListener("focus", syncPerm);
    return () => window.removeEventListener("focus", syncPerm);
  }, []);
  const [connection, setConnection] = useState<ChatContextValue["connection"]>("offline");
  const [error, setError] = useState("");
  const [room, setRoom] = useState<JoinCall | null>(null);
  const [joining, setJoining] = useState(false);
  const [chatTheme, setChatTheme] = useState<"dark" | "light">(() => {
    if (typeof window === "undefined") return "dark";
    return window.localStorage.getItem("trakeroo:chat:theme") === "light" ? "light" : "dark";
  });
  const [chatThemeAnimating, setChatThemeAnimating] = useState(false);
  const themeTimerRef = useRef<number | null>(null);

  const toggleChatTheme = useCallback(() => {
    setChatThemeAnimating(true);
    setChatTheme(prev => {
      const next = prev === "dark" ? "light" : "dark";
      try { window.localStorage.setItem("trakeroo:chat:theme", next); } catch { /* ignore */ }
      return next;
    });
    if (themeTimerRef.current) window.clearTimeout(themeTimerRef.current);
    themeTimerRef.current = window.setTimeout(() => {
      setChatThemeAnimating(false);
      themeTimerRef.current = null;
    }, 520);
  }, []);

  useEffect(() => () => {
    if (themeTimerRef.current) window.clearTimeout(themeTimerRef.current);
  }, []);
  const socket = useRef<WebSocket | null>(null);
  const listeners = useRef(new Set<(event: ChatEvent) => void>());

  const refresh = useCallback(async () => {
    const items = await chatApi.conversations();
    setConversations(items);
    const active = await Promise.all(items.filter(c => c.activeCallId).map(c => chatApi.calls(c.id)));
    setCalls(active.flat().filter(c => c.status === "ringing" || c.status === "live"));
  }, []);
  const subscribe = useCallback((fn: (event: ChatEvent) => void) => {
    listeners.current.add(fn);
    return () => { listeners.current.delete(fn); };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setInterval>;
    let refreshTimer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const seen = new Set<string>();
    const sync = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { if (!stopped) void refresh().catch(() => { }); }, 300);
    };
    const connect = async () => {
      if (stopped) return;
      setConnection("connecting");
      try {
        const { ticket } = await chatApi.ticket();
        if (stopped) return;
        const ws = new WebSocket(websocketUrl(ticket));
        socket.current = ws;
        ws.onopen = () => {
          failures = 0;
          setConnection("online");
          setError("");
          sync();
          listeners.current.forEach(fn => fn({ event: "sync.required" }));
          clearInterval(heartbeat);
          heartbeat = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" })); }, 20000);
        };
        ws.onmessage = message => {
          let event: ChatEvent;
          try { event = JSON.parse(message.data); } catch { return; }
          if (event.eventId) {
            if (seen.has(event.eventId)) return;
            seen.add(event.eventId);
            if (seen.size > 1000) seen.delete(seen.values().next().value!);
          }
          if (event.event === "call.updated") {
            const call = event.data as ChatCall;
            setCalls(previous => [...previous.filter(c => c.id !== call.id), ...(["ringing", "live"].includes(call.status) ? [call] : [])]);
            if (["ended", "missed"].includes(call.status)) setRoom(previous => previous?.call.id === call.id ? null : previous);
          }
          if (event.event === "conversation.read") {
            const payload = event.data as { userId?: string; seq?: number } | undefined;
            if (payload?.userId && typeof payload.seq === "number" && event.conversationId) {
              const readerId = payload.userId;
              const readSeq = payload.seq;
              setConversations(previous =>
                previous.map(c =>
                  c.id === event.conversationId
                    ? { ...c, read: { ...(c.read || {}), [readerId]: Math.max(c.read?.[readerId] || 0, readSeq) } }
                    : c,
                ),
              );
            }
          }
          if (event.event === "conversation.removed") {
            setConversations(previous => previous.filter(c => c.id !== event.conversationId));
            setRoom(previous => previous?.call.conversationId === event.conversationId ? null : previous);
          }
          if (event.event === "message.created") {
            const msg = event.data as ChatMessage | undefined;
            if (msg && msg.senderId !== accountId) {
              const prefs = loadChatPrefs(accountId);
              const isMuted = event.conversationId ? prefs.muted.includes(event.conversationId) : false;
              const isViewingSame =
                typeof window !== "undefined" &&
                document.visibilityState === "visible" &&
                document.hasFocus() &&
                window.location.pathname.startsWith("/communication") &&
                new URLSearchParams(window.location.search).get("conversation") === event.conversationId;
              if (!isMuted) {
                if (prefs.soundEnabled && !isViewingSame) playNotificationChime();
                showDesktopNotification(
                  msg.senderName || "New message",
                  msg.text || (msg.attachments?.length ? `📎 Shared ${msg.attachments.length} file(s)` : "New message"),
                  () => {
                    if (event.conversationId) {
                      window.location.href = `/communication?conversation=${encodeURIComponent(event.conversationId)}`;
                    }
                  },
                  { tag: `chat-msg-${event.conversationId || msg.id}`, silent: !prefs.soundEnabled },
                );
              }
            }
          }
          if (["message.created", "message.updated", "conversation.updated", "sync.required", "call.updated"].includes(event.event)) sync();
          listeners.current.forEach(fn => fn(event));
        };
        ws.onerror = () => { ws.close(); };
        ws.onclose = () => {
          clearInterval(heartbeat);
          if (stopped) return;
          setConnection("offline");
          retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)) + Math.random() * 500);
        };
      } catch {
        if (stopped) return;
        setConnection("offline");
        retry = setTimeout(connect, Math.min(30000, 2000 * 2 ** Math.min(failures++, 4)));
      }
    };
    const initialize = async () => {
      try {
        const caps = await chatApi.capabilities();
        if (stopped) return;
        setUid(caps.currentUserId);
        setCapabilities(caps);
        if (!caps.ready) { setError(caps.reason); return; }
        await refresh();
        if (!stopped) await connect();
      } catch (err) { if (!stopped) setError(chatError(err)); }
    };
    void initialize();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refresh().catch(() => { });
    }, 15000);
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      if (socket.current?.readyState === WebSocket.OPEN) {
        socket.current.send(JSON.stringify({ type: "ping" }));
        sync();
        listeners.current.forEach(fn => fn({ event: "sync.required" }));
      } else if (!socket.current || socket.current.readyState === WebSocket.CLOSED) {
        clearTimeout(retry);
        void connect();
      }
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      clearTimeout(retry); clearTimeout(refreshTimer); clearInterval(heartbeat); clearInterval(interval);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      socket.current?.close();
      socket.current = null;
      setConversations([]); setCalls([]); setRoom(null); setCapabilities(null);
    };
  }, [enabled, accountId, refresh]);

  const typing = useCallback((cid: string) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ type: "typing", conversationId: cid }));
  }, []);
  const joinCall = useCallback(async (call: ChatCall) => {
    if (room) { toast.info("Leave your current call before joining another."); return; }
    setJoining(true);
    try { setRoom(await chatApi.joinCall(call.conversationId, call.id)); }
    catch (err) { toast.error(chatError(err)); }
    finally { setJoining(false); }
  }, [room]);
  const startCall = useCallback(async (cid: string, kind: "voice" | "video") => {
    if (room) { toast.info("Leave your current call before starting another."); return; }
    try {
      const call = await chatApi.startCall(cid, kind);
      await joinCall(call);
      await refresh();
    } catch (err) { toast.error(chatError(err)); }
  }, [room, joinCall, refresh]);
  const refreshReminders = useCallback(async () => {
    if (!enabled) return;
    try {
      const items = await chatApi.reminders(false);
      setReminders(items);
      const prefs = loadChatPrefs(uid);
      for (const r of items) {
        if (r.status === "triggered" && !notifiedRemindersRef.current.has(r.id)) {
          notifiedRemindersRef.current.add(r.id);
          if (prefs.soundEnabled) playNotificationChime();
          showDesktopNotification(
            `⏰ Reminder · ${r.conversationName}`,
            `${r.senderName}: ${r.messagePreview}${r.note ? ` (${r.note})` : ""}`,
            () => {
              window.focus();
              window.location.href = `/communication?conversation=${encodeURIComponent(r.conversationId)}`;
            },
            { requireInteraction: true, tag: `chat-reminder-${r.id}`, silent: !prefs.soundEnabled },
          );
        }
      }
    } catch {
      /* ignore when chat backend is warming up */
    }
  }, [enabled, uid]);

  const snoozeReminder = useCallback(async (rid: string, minutes: number) => {
    const nextIso = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    await chatApi.updateReminder(rid, { remindAt: nextIso });
    notifiedRemindersRef.current.delete(rid);
    setDismissedBannerIds(prev => { const next = new Set(prev); next.delete(rid); return next; });
    await refreshReminders();
    toast.success(`Snoozed for ${minutes} min`);
  }, [refreshReminders]);

  const completeReminder = useCallback(async (rid: string) => {
    await chatApi.updateReminder(rid, { status: "completed" });
    setReminders(prev => prev.filter(r => r.id !== rid));
    notifiedRemindersRef.current.delete(rid);
  }, []);

  const deleteReminder = useCallback(async (rid: string) => {
    await chatApi.deleteReminder(rid);
    setReminders(prev => prev.filter(r => r.id !== rid));
    notifiedRemindersRef.current.delete(rid);
  }, []);

  // Poll reminders even in background tabs so OS notifications always fire on time
  useEffect(() => {
    if (!enabled || !capabilities?.ready) return;
    void refreshReminders();
    const interval = window.setInterval(() => {
      void refreshReminders();
    }, 20000);
    return () => window.clearInterval(interval);
  }, [enabled, capabilities?.ready, refreshReminders]);

  // Update browser tab title with live unread + due reminder badge
  useEffect(() => {
    if (typeof document === "undefined") return;
    const unread = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);
    const due = reminders.filter(r => r.status === "triggered").length;
    const total = unread + due;
    const baseTitle = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = total > 0 ? `(${total}) ${baseTitle}` : baseTitle;
  }, [conversations, reminders]);

  useEffect(() => {
    if (!enabled || !capabilities?.ready) return;
    const nextPending = reminders
      .filter(r => r.status === "pending")
      .map(r => new Date(r.remindAt).getTime())
      .filter(t => !Number.isNaN(t))
      .sort((a, b) => a - b)[0];
    if (!nextPending) return;
    const delay = Math.max(500, Math.min(nextPending - Date.now() + 400, 2_147_000_000));
    const timer = window.setTimeout(() => { void refreshReminders(); }, delay);
    return () => window.clearTimeout(timer);
  }, [enabled, capabilities?.ready, reminders, refreshReminders]);

  const activeReminder = reminders.find(r => r.status === "triggered" && !dismissedBannerIds.has(r.id));
  const incoming = calls.find(c => c.createdBy !== uid && !c.declined.includes(uid) && c.status === "ringing" && c.id !== room?.call.id);

  return <ChatContext.Provider value={{ uid, conversations, capabilities, connection, error, refresh, subscribe, typing, startCall, joinCall, calls, reminders, refreshReminders, snoozeReminder, completeReminder, deleteReminder, notificationPermission, enableDesktopNotifications, chatTheme, chatThemeAnimating, toggleChatTheme }}>
    {children}
    {activeReminder && (
      <div
        role="alert"
        className="fixed bottom-6 right-6 z-[155] w-[350px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[#D97757]/40 bg-[#1F1E1D] p-4 text-[#ECEBE6] shadow-2xl"
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D97757]/20 text-[#E08B6C]">
              <BellRing size={15} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-[#E08B6C]">Message Reminder</p>
              <p className="truncate text-xs text-[#B4B2A9]">{activeReminder.senderName} · {activeReminder.conversationName}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss reminder popup"
            onClick={() => setDismissedBannerIds(prev => new Set(prev).add(activeReminder.id))}
            className="rounded p-1 text-[#8E8C84] hover:bg-white/10 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
        <p className="line-clamp-3 rounded-lg bg-[#262624] px-3 py-2 text-[13px] text-[#ECEBE6]">
          {activeReminder.messagePreview}
        </p>
        {activeReminder.note && (
          <p className="mt-1.5 text-xs italic text-[#B4B2A9]">Note: {activeReminder.note}</p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <Link
            href={`/communication?conversation=${encodeURIComponent(activeReminder.conversationId)}`}
            onClick={() => setDismissedBannerIds(prev => new Set(prev).add(activeReminder.id))}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#D97757] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C66647]"
          >
            Open chat
          </Link>
          <button
            type="button"
            onClick={() => void snoozeReminder(activeReminder.id, 15).catch(err => toast.error(chatError(err)))}
            className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-[#ECEBE6] hover:bg-white/10"
          >
            <Clock size={12} /> +15m
          </button>
          <button
            type="button"
            onClick={() => void completeReminder(activeReminder.id).catch(err => toast.error(chatError(err)))}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
          >
            <Check size={12} /> Done
          </button>
        </div>
      </div>
    )}
    {incoming && <div role="alert" className="fixed bottom-6 right-6 z-[150] w-80 rounded-2xl border border-cyan-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-600 dark:bg-slate-800 dark:text-white">
      <div className="mb-3 flex items-center gap-3"><span className="rounded-xl bg-cyan-100 p-3 text-cyan-700">{incoming.kind === "video" ? <Video size={22} /> : <Phone size={22} />}</span><div><p className="font-semibold">{incoming.creatorName}</p><p className="text-sm text-slate-500">Incoming {incoming.kind} call</p></div></div>
      <div className="flex gap-2"><button disabled={joining} onClick={() => void joinCall(incoming)} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-cyan-700 p-2 text-white disabled:opacity-50"><Phone size={16} />Join</button>
        <button onClick={() => void chatApi.declineCall(incoming.conversationId, incoming.id).then(() => setCalls(previous => previous.map(c => c.id === incoming.id ? { ...c, declined: [...c.declined, uid] } : c))).catch(err => toast.error(chatError(err)))} className="flex items-center gap-2 rounded-lg bg-red-50 px-3 text-red-700"><PhoneOff size={16} />Decline</button></div>
    </div>}
    {room && <CallRoom session={room} onLeave={() => { setRoom(null); void refresh().catch(() => { }); }} canEnd={room.call.createdBy === uid || conversations.find(c => c.id === room.call.conversationId)?.ownerId === uid} />}
  </ChatContext.Provider>;
}

export function ChatNavLink() {
  const { conversations } = useChat();
  const count = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);
  return <Link href="/communication" className="flex items-center gap-2.5 rounded-md border-l-2 border-transparent px-3 py-2 text-sm transition hover:bg-cyan-600/10"><MessageSquare size={16} />Team Chat{count > 0 && <span className="ml-auto rounded-full bg-cyan-700 px-2 py-0.5 text-xs text-white">{count > 99 ? "99+" : count}</span>}</Link>;
}
