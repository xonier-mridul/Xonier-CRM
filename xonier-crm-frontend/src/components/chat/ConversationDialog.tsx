"use client";

import { useEffect, useState } from "react";
import { Hash, Lock, MessageCircle, Users, X, Loader2, Search } from "lucide-react";
import { chatApi, chatError } from "@/src/services/chat.service";
import type { ChatUser, Conversation } from "@/src/types/chat";
import { useChat } from "./ChatProvider";

export default function ConversationDialog({ close, onSelect }: { close: () => void; onSelect: (id: string) => void }) {
  const { uid, refresh, capabilities } = useChat();
  const [kind, setKind] = useState<Conversation["kind"]>("dm");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [selected, setSelected] = useState<ChatUser[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      void chatApi.users(query).then(data => {
        if (cancelled) return;
        if (kind === "dm") {
          // Put current user at the top for Slack-style personal space DM
          const sorted = [...data].sort((a, b) => (a.id === uid ? -1 : b.id === uid ? 1 : 0));
          setUsers(sorted);
        } else {
          setUsers(data.filter(u => u.id !== uid));
        }
      })
        .catch(err => { if (!cancelled) setError(chatError(err)); }).finally(() => { if (!cancelled) setLoading(false); });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, uid, kind]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) close(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [close, busy]);
  const submit = async () => {
    setBusy(true); setError("");
    try {
      const conversation = await chatApi.create({ kind, name, description, visibility: kind === "channel" ? visibility : "private", memberIds: selected.map(u => u.id) });
      await refresh(); onSelect(conversation.id); close();
    } catch (err) { setError(chatError(err)); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="new-conversation-title" className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--chat-border)] bg-[var(--chat-canvas)] text-[var(--chat-text)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--chat-border)] px-6 py-4">
          <div>
            <h2 id="new-conversation-title" className="text-[16px] font-bold text-[var(--chat-heading)]">Bring your team together</h2>
            <p className="mt-0.5 text-xs text-[var(--chat-secondary)]">Start a conversation in your company.</p>
          </div>
          <button disabled={busy} aria-label="Close dialog" onClick={close} className="rounded p-1 text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle-strong)] hover:text-[var(--chat-heading)]"><X size={18} /></button>
        </header>
        <div className="overflow-y-auto p-6">
          <div className="mb-5 grid grid-cols-3 gap-2">
            {([["dm", "Direct message", MessageCircle], ["group", "Group", Users], ["channel", "Channel", Hash]] as const).map(([value, label, Icon]) => (
              <button
                key={value}
                onClick={() => { setKind(value); setSelected([]); }}
                className={`flex flex-col items-center gap-2 rounded-lg border p-3 text-xs font-medium transition-colors ${kind === value ? "border-[var(--chat-accent)] bg-[var(--chat-accent)]/15 text-[var(--chat-heading)]" : "border-[var(--chat-border)] bg-[var(--chat-surface)] text-[var(--chat-secondary)] hover:bg-[var(--chat-subtle)] hover:text-[var(--chat-heading)]"}`}
              >
                <Icon size={18} />{label}
              </button>
            ))}
          </div>
          {kind !== "dm" && (
            <>
              <label className="mb-4 block text-xs font-semibold text-[var(--chat-text)]">
                Name
                <input autoFocus value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={kind === "channel" ? "e.g. sales-team" : "e.g. Product launch"} className="mt-1.5 w-full rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 py-2 text-sm text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none focus:border-[var(--chat-accent)]" />
              </label>
              <label className="mb-4 block text-xs font-semibold text-[var(--chat-text)]">
                Description <span className="font-normal text-[var(--chat-muted)]">(optional)</span>
                <input value={description} maxLength={500} onChange={e => setDescription(e.target.value)} placeholder="What's this about?" className="mt-1.5 w-full rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 py-2 text-sm text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none focus:border-[var(--chat-accent)]" />
              </label>
            </>
          )}
          {kind === "channel" && (
            <label className="mb-4 flex items-center justify-between rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3 text-sm text-[var(--chat-text)]">
              <span className="flex items-center gap-2">{visibility === "private" ? <Lock size={15} className="text-[var(--chat-secondary)]" /> : <Hash size={15} className="text-[var(--chat-secondary)]" />}Channel visibility</span>
              <select value={visibility} onChange={e => setVisibility(e.target.value as "private" | "public")} className="rounded border border-[var(--chat-border)] bg-[var(--chat-canvas)] px-2 py-1 text-xs text-[var(--chat-heading)] outline-none">
                <option value="private">Private</option>
                <option value="public">Public within company</option>
              </select>
            </label>
          )}
          <label className="block text-xs font-semibold text-[var(--chat-text)]">{kind === "dm" ? "Choose a teammate" : "Add teammates"}</label>
          {selected.length > 0 && (
            <div className="my-2 flex flex-wrap gap-1.5">
              {selected.map(u => (
                <button key={u.id} onClick={() => setSelected(previous => previous.filter(p => p.id !== u.id))} className="flex items-center gap-1 rounded-md bg-[var(--chat-accent)]/20 px-2 py-1 text-xs font-medium text-[#7DD3FC] hover:bg-[var(--chat-accent)]/30">
                  {u.name}<X size={12} />
                </button>
              ))}
            </div>
          )}
          <div className="my-2 flex items-center gap-2 rounded-lg border border-[var(--chat-border-strong)] bg-[var(--chat-surface)] px-3 focus-within:border-[var(--chat-accent)]">
            <Search size={14} className="text-[var(--chat-muted)]" />
            <input aria-label="Search teammates" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name…" className="w-full bg-transparent py-2 text-sm text-[var(--chat-heading)] placeholder-[var(--chat-muted)] outline-none" />
          </div>
          <div className="max-h-48 overflow-y-auto">
            {loading ? (
              <Loader2 size={18} className="mx-auto my-4 animate-spin text-[var(--chat-link)]" />
            ) : users.length === 0 ? (
              <p className="p-4 text-center text-sm text-[var(--chat-muted)]">No teammates found.</p>
            ) : (
              users.map(u => (
                <label key={u.id} className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-[var(--chat-subtle)]">
                  <input type="checkbox" checked={selected.some(s => s.id === u.id)} onChange={e => setSelected(previous => e.target.checked ? kind === "dm" ? [u] : [...previous, u] : previous.filter(p => p.id !== u.id))} className="accent-[var(--chat-accent)]" />
                  <span className="flex h-7 w-7 items-center justify-center rounded bg-[var(--chat-active)] text-xs font-semibold text-[var(--chat-heading)]">{u.name[0]}</span>
                  <span className="flex items-center gap-2 text-sm text-[var(--chat-text)]">
                    <span>{u.name}</span>
                    {u.id === uid && <span className="rounded bg-[var(--chat-accent)]/25 px-1.5 py-0.5 text-[10px] font-medium text-[#2BAC76]">you · Personal space</span>}
                  </span>
                </label>
              ))
            )}
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
        </div>
        <footer className="flex items-center justify-between border-t border-[var(--chat-border)] px-6 py-4">
          <span className="text-xs text-[var(--chat-muted)]">{selected.length} selected · max {(capabilities?.maxMembers || 100) - 1}</span>
          <button disabled={busy || (kind === "dm" ? selected.length !== 1 : !name.trim())} onClick={() => void submit()} className="rounded-lg bg-[var(--chat-accent)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--chat-accent-hover)] disabled:opacity-40">
            {busy ? "Creating…" : "Start conversation"}
          </button>
        </footer>
      </section>
    </div>
  );
}
