"use client";

export interface ChatPrefs {
  starred: string[];
  muted: string[];
  hidden: string[];
  soundEnabled: boolean;
}

const DEFAULT_PREFS: ChatPrefs = {
  starred: [],
  muted: [],
  hidden: [],
  soundEnabled: true,
};

const keyFor = (uid: string) => `trakeroo:chat:prefs:${uid || "default"}`;

export function loadChatPrefs(uid: string): ChatPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(keyFor(uid));
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ChatPrefs>;
    return {
      starred: Array.isArray(parsed.starred) ? parsed.starred : [],
      muted: Array.isArray(parsed.muted) ? parsed.muted : [],
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
      soundEnabled: typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveChatPrefs(uid: string, prefs: ChatPrefs) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify(prefs));
  } catch {
    /* private browsing or storage full */
  }
}

let audioCtx: AudioContext | null = null;

export function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const now = audioCtx.currentTime;

    // Gentle two-note Slack-like pop chime
    const notes = [
      { freq: 659.25, start: 0, dur: 0.09 },
      { freq: 880, start: 0.08, dur: 0.14 },
    ];
    for (const n of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    /* autoplay blocked or unsupported */
  }
}

export function showDesktopNotification(
  title: string,
  body: string,
  onClick?: () => void,
  options?: { requireInteraction?: boolean; tag?: string; silent?: boolean },
): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  try {
    // Use a unique tag per notification so Chrome/macOS always pops a fresh OS banner
    const uniqueTag = options?.tag ? `${options.tag}-${Date.now()}` : `trakeroo-${Date.now()}`;
    const n = new Notification(title, {
      body,
      icon: "/images/trakeroo.png",
      silent: options?.silent ?? false,
      requireInteraction: options?.requireInteraction ?? false,
      tag: uniqueTag,
    });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    if (!options?.requireInteraction) {
      setTimeout(() => n.close(), 8000);
    }
    return true;
  } catch {
    return false;
  }
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function formatSidebarTime(iso?: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  const diffDays = (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}
