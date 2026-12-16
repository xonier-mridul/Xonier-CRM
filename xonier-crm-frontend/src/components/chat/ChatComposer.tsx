"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/src/store";
import {
  AtSign,
  Bold,
  Code,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Italic,
  List,
  Loader2,
  Mic,
  Paperclip,
  Presentation,
  Send,
  Smile,
  Square,
  Strikethrough,
  UploadCloud,
  X,
} from "lucide-react";
import { chatApi, chatError, type SendMessage } from "@/src/services/chat.service";
import type { Attachment } from "@/src/types/chat";
import { useChat } from "./ChatProvider";
import { EMOJI_GROUPS } from "./formatMessage";

const MAX_FILES_PER_MESSAGE = 10;
const ZWS = "\u200B";

const ACCEPT_ATTR = [
  "image/*",
  "video/*",
  "audio/*",
  ".pdf",
  ".doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf",
  ".txt,.csv,.md,.json,.xml,.log",
  ".zip,.rar,.7z,.tar,.gz",
].join(",");

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function chipIcon(file: Attachment) {
  const ct = (file.contentType || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (ct.startsWith("image/")) return <ImageIcon size={15} className="shrink-0 text-cyan-600" />;
  if (ct.startsWith("video/")) return <FileVideo size={15} className="shrink-0 text-purple-600" />;
  if (ct.startsWith("audio/")) return <FileAudio size={15} className="shrink-0 text-pink-600" />;
  if (ct === "application/pdf" || name.endsWith(".pdf")) return <FileText size={15} className="shrink-0 text-red-500" />;
  if (ct.includes("spreadsheet") || ct.includes("excel") || /\.(xlsx?|csv|ods)$/.test(name)) {
    return <FileSpreadsheet size={15} className="shrink-0 text-emerald-600" />;
  }
  if (ct.includes("presentation") || ct.includes("powerpoint") || /\.(pptx?|odp)$/.test(name)) {
    return <Presentation size={15} className="shrink-0 text-orange-500" />;
  }
  if (ct.includes("word") || /\.(docx?|odt|rtf)$/.test(name)) return <FileText size={15} className="shrink-0 text-blue-600" />;
  if (ct.includes("zip") || ct.includes("rar") || ct.includes("tar") || ct.includes("gzip") || ct.includes("7z") || /\.(zip|rar|7z|tar|gz)$/.test(name)) {
    return <FileArchive size={15} className="shrink-0 text-amber-600" />;
  }
  if (ct.includes("json") || ct.includes("xml") || /\.(json|xml|md|log|txt)$/.test(name)) {
    return <FileCode2 size={15} className="shrink-0 text-violet-600" />;
  }
  return <FileText size={15} className="shrink-0 text-slate-500" />;
}

/** Serialize WYSIWYG contentEditable DOM into Slack-style Markdown for storage/delivery. */
function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || "").replace(/\u200B/g, "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") return "\n";

  const inner = Array.from(el.childNodes).map(serializeNode).join("");
  const trimmed = inner.trim();

  if (tag === "strong" || tag === "b") {
    return trimmed ? `*${trimmed}*` : inner;
  }
  if (tag === "em" || tag === "i") {
    return trimmed ? `_${trimmed}_` : inner;
  }
  if (tag === "s" || tag === "strike" || tag === "del") {
    return trimmed ? `~${trimmed}~` : inner;
  }
  if (tag === "code") {
    return trimmed ? `\`${trimmed}\`` : "";
  }
  if (tag === "li") {
    return `- ${inner.replace(/\n+$/, "")}\n`;
  }
  if (tag === "ul" || tag === "ol") {
    return `${inner.endsWith("\n") ? inner : `${inner}\n`}`;
  }
  if (tag === "div" || tag === "p") {
    return `${inner}\n`;
  }
  return inner;
}

function editorToMarkdown(el: HTMLElement | null): string {
  if (!el) return "";
  const raw = Array.from(el.childNodes).map(serializeNode).join("");
  return raw.replace(/\u200B/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function closestCodeElement(node: Node | null, root: HTMLElement | null): HTMLElement | null {
  let curr: Node | null = node;
  while (curr && curr !== root) {
    if (curr.nodeType === Node.ELEMENT_NODE && (curr as HTMLElement).tagName.toLowerCase() === "code") {
      return curr as HTMLElement;
    }
    curr = curr.parentNode;
  }
  return null;
}

function getTextBeforeCaret(root: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return "";
  const range = sel.getRangeAt(0);
  if (!root.contains(range.endContainer)) return "";
  const pre = range.cloneRange();
  pre.selectNodeContents(root);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().replace(/\u200B/g, "");
}

interface MentionOption {
  id: string;
  label: string;
  sub?: string;
  isBroadcast?: boolean;
}

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  list: boolean;
}

export default function ChatComposer({
  cid,
  parentId = null,
  members = [],
  isChannel = false,
  onSend,
}: {
  cid: string;
  parentId?: string | null;
  members?: { id: string; name: string }[];
  isChannel?: boolean;
  onSend: (command: SendMessage) => Promise<boolean>;
}) {
  const { uid, capabilities, typing } = useChat();
  const authFirstName = useSelector((state: RootState) => state.auth.user?.firstName);
  const firstName = useMemo(() => {
    const raw = authFirstName?.trim() || members.find(m => m.id === uid)?.name?.trim() || "";
    return raw.split(/\s+/)[0] || "";
  }, [authFirstName, members, uid]);

  const dynamicPlaceholder = useMemo(() => {
    if (parentId) return firstName ? `Reply in thread, ${firstName}…` : "Reply in thread…";
    const templates = firstName
      ? [
          `What's on your mind, ${firstName}?`,
          `Note down something, ${firstName}…`,
          `Share an update, ${firstName}…`,
          `Drop a message or idea, ${firstName}…`,
        ]
      : [
          "What's on your mind?",
          "Note down something…",
          "Share an update…",
          "Drop a message or idea…",
        ];
    let hash = 0;
    for (let i = 0; i < cid.length; i++) hash = (hash * 31 + cid.charCodeAt(i)) | 0;
    return templates[Math.abs(hash) % templates.length];
  }, [cid, firstName, parentId]);

  const key = `trakeroo:chat:draft:${uid}:${cid}:${parentId || "main"}`;
  const [hasText, setHasText] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState<{ name: string; progress: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [formats, setFormats] = useState<ActiveFormats>({
    bold: false,
    italic: false,
    strike: false,
    code: false,
    list: false,
  });

  const input = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const lastTyping = useRef(0);
  const mounted = useRef(true);
  const failed = useRef<SendMessage | null>(null);
  const dragDepth = useRef(0);

  const filesEnabled = capabilities?.files !== false;

  const mentionOptions = useMemo<MentionOption[]>(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const list: MentionOption[] = [];
    if (isChannel) {
      if ("channel".startsWith(q)) list.push({ id: "__channel", label: "channel", sub: "Notify everyone in this channel", isBroadcast: true });
      if ("here".startsWith(q)) list.push({ id: "__here", label: "here", sub: "Notify online members", isBroadcast: true });
    }
    for (const m of members) {
      if (!m.name) continue;
      if (m.name.toLowerCase().includes(q)) {
        list.push({ id: m.id, label: m.name, sub: m.id === uid ? "You" : "Member" });
      }
    }
    return list.slice(0, 6);
  }, [mentionQuery, members, isChannel, uid]);

  const syncFormatState = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const inside = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode));
    if (!inside) {
      setFormats({ bold: false, italic: false, strike: false, code: false, list: false });
      return;
    }
    try {
      setFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        strike: document.queryCommandState("strikeThrough"),
        code: Boolean(closestCodeElement(sel?.anchorNode || null, el)),
        list: document.queryCommandState("insertUnorderedList"),
      });
    } catch {
      /* ignore unsupported command state */
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const restore = async () => {
      await Promise.resolve();
      try {
        if (!mounted.current) return;
        const draft = sessionStorage.getItem(key) || "";
        if (editorRef.current) {
          editorRef.current.textContent = draft;
          setHasText(Boolean(draft.trim()));
        }
        const saved = JSON.parse(sessionStorage.getItem(`${key}:pending`) || "null") as { command: SendMessage; attachments: Attachment[] } | null;
        if (saved?.command?.clientId && saved.command.parentId === parentId && Array.isArray(saved.attachments)) {
          failed.current = saved.command;
          if (editorRef.current) {
            editorRef.current.textContent = saved.command.text;
            setHasText(Boolean(saved.command.text.trim()));
          }
          setAttachments(saved.attachments);
          setError("An earlier message was not confirmed. Send to safely retry it.");
        }
      } catch { /* private browsing or invalid saved draft */ }
    };
    void restore();

    document.addEventListener("selectionchange", syncFormatState);
    return () => {
      mounted.current = false;
      document.removeEventListener("selectionchange", syncFormatState);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    };
  }, [key, parentId, syncFormatState]);

  useEffect(() => {
    if (!emojiOpen) return;
    const onDown = (e: MouseEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) setEmojiOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [emojiOpen]);

  const clearPending = () => {
    failed.current = null;
    try { sessionStorage.removeItem(`${key}:pending`); } catch { /* private browsing */ }
  };

  const detectMention = () => {
    const el = editorRef.current;
    if (!el) return;
    const before = getTextBeforeCaret(el);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
  };

  const handleEditorChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const md = editorToMarkdown(el);
    // Clean up empty leftover <br> so CSS placeholder shows cleanly
    if (!md && el.innerHTML !== "") {
      if (el.textContent?.replace(/\u200B/g, "") === "" && !el.querySelector("li, code")) {
        el.innerHTML = "";
      }
    }
    setHasText(Boolean(md));
    clearPending();
    setError("");
    try { sessionStorage.setItem(key, md); } catch { /* private browsing */ }
    detectMention();
    syncFormatState();
    if (Date.now() - lastTyping.current > 2000) {
      typing(cid);
      lastTyping.current = Date.now();
    }
  };

  const focusEditorEnd = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const toggleExecFormat = (cmd: "bold" | "italic" | "strikeThrough" | "insertUnorderedList") => {
    focusEditorEnd();
    document.execCommand(cmd, false);
    syncFormatState();
    handleEditorChange();
  };

  const toggleInlineCode = () => {
    const el = editorRef.current;
    if (!el) return;
    focusEditorEnd();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const existingCode = closestCodeElement(range.startContainer, el);

    if (existingCode) {
      if (range.collapsed) {
        // Exit the <code> pill cleanly by placing caret right after it
        const after = document.createTextNode(ZWS);
        existingCode.parentNode?.insertBefore(after, existingCode.nextSibling);
        const nextRange = document.createRange();
        nextRange.setStart(after, 1);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        // Remove empty code tag if user toggled it off without typing
        if (!existingCode.textContent?.replace(/\u200B/g, "")) {
          existingCode.remove();
        }
      } else {
        // Unwrap <code>
        const textNode = document.createTextNode(existingCode.textContent || "");
        existingCode.parentNode?.replaceChild(textNode, existingCode);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(textNode);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
      syncFormatState();
      handleEditorChange();
      return;
    }

    const codeEl = document.createElement("code");
    codeEl.className = "rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-rose-600 dark:bg-slate-800 dark:text-rose-300";

    if (range.collapsed) {
      const zwsNode = document.createTextNode(ZWS);
      codeEl.appendChild(zwsNode);
      range.insertNode(codeEl);
      const nextRange = document.createRange();
      nextRange.setStart(zwsNode, 1);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    } else {
      const selectedText = range.toString();
      range.deleteContents();
      codeEl.textContent = selectedText;
      range.insertNode(codeEl);
      const after = document.createTextNode(ZWS);
      codeEl.parentNode?.insertBefore(after, codeEl.nextSibling);
      const nextRange = document.createRange();
      nextRange.setStart(after, 1);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
    syncFormatState();
    handleEditorChange();
  };

  const insertPlainText = (str: string) => {
    focusEditorEnd();
    document.execCommand("insertText", false, str);
    handleEditorChange();
  };

  const insertMention = (option: MentionOption) => {
    const el = editorRef.current;
    if (!el || mentionQuery === null) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    // Delete `@<mentionQuery>` before the caret
    const charsToDelete = mentionQuery.length + 1;
    if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset >= charsToDelete) {
      range.setStart(range.startContainer, range.startOffset - charsToDelete);
      range.deleteContents();
    }
    document.execCommand("insertText", false, `@${option.label} `);
    setMentionQuery(null);
    handleEditorChange();
  };

  const insertEmoji = (emoji: string) => {
    setEmojiOpen(false);
    insertPlainText(emoji);
  };

  const triggerAtButton = () => {
    const el = editorRef.current;
    if (!el) return;
    focusEditorEnd();
    const before = getTextBeforeCaret(el);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    insertPlainText(needsSpace ? " @" : "@");
  };

  const uploadFiles = async (fileList: FileList | File[] | null) => {
    const items = fileList ? Array.from(fileList) : [];
    if (!items.length || !filesEnabled) return;
    if (attachments.length + items.length > MAX_FILES_PER_MESSAGE) {
      setError(`You can attach up to ${MAX_FILES_PER_MESSAGE} files per message.`);
      return;
    }
    const maxBytes = capabilities?.maxFileBytes || 25 * 1024 * 1024;
    const mode = capabilities?.storageMode || "gridfs";
    setError("");

    for (const file of items) {
      if (file.size === 0) {
        setError(`"${file.name}" is empty and cannot be uploaded.`);
        continue;
      }
      if (file.size > maxBytes) {
        setError(`"${file.name}" exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        continue;
      }
      setUploading({ name: file.name, progress: 0 });
      try {
        const attachment = await chatApi.upload(
          cid,
          file,
          progress => { if (mounted.current) setUploading({ name: file.name, progress }); },
          mode,
        );
        if (mounted.current) {
          clearPending();
          setAttachments(previous => [...previous, attachment]);
        }
      } catch (err) {
        if (mounted.current) setError(chatError(err));
      } finally {
        if (mounted.current) setUploading(null);
      }
    }
    if (input.current) input.current.value = "";
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!filesEnabled || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
          ? "audio/ogg"
          : "audio/mp4";
      const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "weba";
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) recordChunksRef.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
        if (mounted.current) {
          setRecording(false);
          setRecordSeconds(0);
        }
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        if (blob.size > 0 && mounted.current) {
          const voiceFile = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mimeType });
          void uploadFiles([voiceFile]);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      setError("");
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds(prev => prev + 1);
      }, 1000);
    } catch {
      setError("Microphone permission was denied.");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const clipboardFiles = Array.from(e.clipboardData?.files || []);
    if (clipboardFiles.length > 0 && filesEnabled && !sending && !uploading) {
      e.preventDefault();
      void uploadFiles(clipboardFiles);
      return;
    }
    e.preventDefault();
    const plain = e.clipboardData.getData("text/plain");
    if (plain) insertPlainText(plain);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!filesEnabled || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (!filesEnabled || sending || uploading) return;
    if (e.dataTransfer.files?.length) {
      void uploadFiles(e.dataTransfer.files);
    }
  };

  const submit = async () => {
    const markdown = editorToMarkdown(editorRef.current);
    if (sending || uploading !== null || recording || (!markdown && !attachments.length)) return;
    const command = failed.current || {
      clientId: crypto.randomUUID(),
      text: markdown,
      attachmentIds: attachments.map(a => a.id),
      parentId,
    };
    failed.current = command;
    try { sessionStorage.setItem(`${key}:pending`, JSON.stringify({ command, attachments })); } catch { /* private browsing */ }
    setSending(true); setError(""); setMentionQuery(null); setEmojiOpen(false);
    const success = await onSend(command);
    if (!mounted.current) return;
    setSending(false);
    if (success) {
      if (editorRef.current) editorRef.current.innerHTML = "";
      setHasText(false);
      setAttachments([]);
      setFormats({ bold: false, italic: false, strike: false, code: false, list: false });
      clearPending();
      try { sessionStorage.removeItem(key); } catch { /* private browsing */ }
      requestAnimationFrame(() => {
        editorRef.current?.focus();
      });
    } else {
      failed.current = command;
      setError("Could not confirm delivery. Send again to retry safely.");
    }
  };

  const fmtBtn = (active: boolean) =>
    `rounded-md p-1.5 transition ${
      active
        ? "bg-cyan-100 text-cyan-800 shadow-2xs dark:bg-cyan-900/70 dark:text-cyan-200"
        : "text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-slate-100"
    }`;

  return (
    <div
      className="relative shrink-0 border-t border-slate-200/80 bg-white px-4 pb-3.5 pt-2.5 dark:border-slate-700/80 dark:bg-slate-900"
      onDragEnter={handleDragEnter}
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-cyan-500 bg-cyan-50/90 text-sm font-medium text-cyan-800 backdrop-blur-xs dark:bg-cyan-950/90 dark:text-cyan-200">
          <UploadCloud size={20} />
          <span>Drop photos, videos, PDFs or docs to attach</span>
        </div>
      )}

      {/* @Mention Autocomplete Popover */}
      {mentionOptions.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention a teammate"
          className="absolute bottom-full left-4 z-30 mb-2 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800"
        >
          <div className="border-b border-slate-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-700">
            Mention
          </div>
          {mentionOptions.map((option, idx) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={idx === mentionIndex}
              onMouseDown={e => { e.preventDefault(); insertMention(option); }}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                idx === mentionIndex
                  ? "bg-cyan-50 text-cyan-900 dark:bg-cyan-950/70 dark:text-cyan-100"
                  : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/60"
              }`}
            >
              <span className="flex items-center gap-2 truncate font-medium">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                    option.isBroadcast
                      ? "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-200"
                      : "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/60 dark:text-cyan-200"
                  }`}
                >
                  @
                </span>
                <span className="truncate">{option.label}</span>
              </span>
              {option.sub && <span className="shrink-0 text-[10px] text-slate-400">{option.sub}</span>}
            </button>
          ))}
        </div>
      )}

      {error && <p role="alert" className="mb-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

      {attachments.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {attachments.map(file => {
            const isImage = (file.contentType || "").startsWith("image/");
            if (isImage) {
              return (
                <div
                  key={file.id}
                  className="group relative h-16 w-16 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                  title={`${file.name} (${formatSize(file.size)})`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={chatApi.fileContentUrl(cid, file.id)} alt={file.name} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    disabled={sending}
                    aria-label={`Remove ${file.name}`}
                    onClick={() => { clearPending(); setAttachments(previous => previous.filter(a => a.id !== file.id)); }}
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/75 text-white opacity-90 transition hover:bg-red-600"
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            }
            return (
              <div
                key={file.id}
                className="flex max-w-[230px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {chipIcon(file)}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-700 dark:text-slate-200" title={file.name}>{file.name}</p>
                  <p className="text-[10px] text-slate-400">{formatSize(file.size)}</p>
                </div>
                <button
                  type="button"
                  disabled={sending}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => { clearPending(); setAttachments(previous => previous.filter(a => a.id !== file.id)); }}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="w-full rounded-2xl border border-slate-200/90 bg-slate-50/50 transition focus-within:border-cyan-500/80 focus-within:bg-white focus-within:ring-4 focus-within:ring-cyan-500/10 dark:border-slate-700 dark:bg-slate-800/50 dark:focus-within:bg-slate-900">
        {/* True Slack-Style Active Formatting Strip */}
        <div className="flex items-center gap-0.5 border-b border-slate-200/60 px-2.5 py-1.5 dark:border-slate-700/60">
          <button
            type="button"
            title="Bold (⌘B)"
            aria-label="Bold"
            aria-pressed={formats.bold}
            onMouseDown={e => { e.preventDefault(); toggleExecFormat("bold"); }}
            className={fmtBtn(formats.bold)}
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            title="Italic (⌘I)"
            aria-label="Italic"
            aria-pressed={formats.italic}
            onMouseDown={e => { e.preventDefault(); toggleExecFormat("italic"); }}
            className={fmtBtn(formats.italic)}
          >
            <Italic size={14} />
          </button>
          <button
            type="button"
            title="Strikethrough (⌘⇧X)"
            aria-label="Strikethrough"
            aria-pressed={formats.strike}
            onMouseDown={e => { e.preventDefault(); toggleExecFormat("strikeThrough"); }}
            className={fmtBtn(formats.strike)}
          >
            <Strikethrough size={14} />
          </button>
          <button
            type="button"
            title="Inline code (⌘E)"
            aria-label="Inline code"
            aria-pressed={formats.code}
            onMouseDown={e => { e.preventDefault(); toggleInlineCode(); }}
            className={fmtBtn(formats.code)}
          >
            <Code size={14} />
          </button>
          <button
            type="button"
            title="Bullet list"
            aria-label="Bullet list"
            aria-pressed={formats.list}
            onMouseDown={e => { e.preventDefault(); toggleExecFormat("insertUnorderedList"); }}
            className={fmtBtn(formats.list)}
          >
            <List size={14} />
          </button>
        </div>

        {/* WYSIWYG Rich Text Input */}
        <div className="relative">
          {!hasText && !formats.list && !formats.code && (
            <span className="pointer-events-none absolute left-4 top-2.5 select-none text-sm text-slate-400">
              {dynamicPlaceholder}
            </span>
          )}
          <div
            ref={editorRef}
            role="textbox"
            aria-multiline="true"
            aria-label={parentId ? "Write a thread reply" : "Write a message"}
            contentEditable={!sending}
            suppressContentEditableWarning
            onInput={handleEditorChange}
            onClick={() => { detectMention(); syncFormatState(); }}
            onKeyUp={syncFormatState}
            onPaste={handlePaste}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && !e.altKey) {
                const k = e.key.toLowerCase();
                if (k === "b") { e.preventDefault(); toggleExecFormat("bold"); return; }
                if (k === "i") { e.preventDefault(); toggleExecFormat("italic"); return; }
                if (k === "e") { e.preventDefault(); toggleInlineCode(); return; }
                if (k === "x" && e.shiftKey) { e.preventDefault(); toggleExecFormat("strikeThrough"); return; }
              }
              if (mentionOptions.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setMentionIndex(prev => (prev + 1) % mentionOptions.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIndex(prev => (prev - 1 + mentionOptions.length) % mentionOptions.length);
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  insertMention(mentionOptions[mentionIndex] || mentionOptions[0]);
                  return;
                }
                if (e.key === "Escape") {
                  setMentionQuery(null);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                if (formats.list) {
                  // Allow Enter inside bullet list; press Enter on empty bullet to exit list
                  const sel = window.getSelection();
                  const li = sel?.anchorNode?.parentElement?.closest("li");
                  if (li && !li.textContent?.trim()) {
                    e.preventDefault();
                    toggleExecFormat("insertUnorderedList");
                  }
                  return;
                }
                e.preventDefault();
                void submit();
              }
            }}
            className="min-h-[54px] max-h-44 w-full overflow-y-auto whitespace-pre-wrap break-words bg-transparent px-4 py-2.5 text-sm leading-relaxed text-slate-800 outline-none dark:text-slate-100 [&_ul]:list-disc [&_ul]:pl-5"
          />
        </div>

        <div className="flex items-center justify-between px-2.5 pb-2 pt-1">
          <div className="flex min-w-0 items-center gap-1">
            <input
              ref={input}
              type="file"
              multiple
              className="hidden"
              onChange={e => void uploadFiles(e.target.files)}
              accept={ACCEPT_ATTR}
            />
            <button
              type="button"
              aria-label="Attach files"
              title={filesEnabled ? "Attach photos, videos, PDFs, or docs" : "File sharing is disabled"}
              disabled={!filesEnabled || uploading !== null || sending}
              onClick={() => input.current?.click()}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-cyan-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-cyan-300"
            >
              <Paperclip size={18} />
            </button>

            {/* Emoji Picker Button */}
            <div ref={emojiRef} className="relative">
              <button
                type="button"
                aria-label="Insert emoji"
                title="Insert emoji"
                onClick={() => setEmojiOpen(prev => !prev)}
                className={`rounded-lg p-1.5 transition ${
                  emojiOpen
                    ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300"
                    : "text-slate-500 hover:bg-slate-200/70 hover:text-cyan-700 dark:hover:bg-slate-700"
                }`}
              >
                <Smile size={18} />
              </button>
              {emojiOpen && (
                <div className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                  <div className="max-h-60 space-y-2.5 overflow-y-auto">
                    {EMOJI_GROUPS.map(group => (
                      <div key={group.label}>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{group.label}</p>
                        <div className="grid grid-cols-6 gap-1">
                          {group.emojis.map(emoji => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => insertEmoji(emoji)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              aria-label="Mention someone"
              title="Mention a teammate (@)"
              onMouseDown={e => { e.preventDefault(); triggerAtButton(); }}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-cyan-700 dark:hover:bg-slate-700 dark:hover:text-cyan-300"
            >
              <AtSign size={17} />
            </button>

            <button
              type="button"
              aria-label={recording ? "Stop recording voice note" : "Record voice note"}
              title={recording ? "Stop & attach voice note" : "Record voice note"}
              disabled={!filesEnabled || uploading !== null || sending}
              onClick={() => void toggleRecording()}
              className={`flex items-center gap-1.5 rounded-lg p-1.5 transition disabled:opacity-30 ${
                recording
                  ? "bg-red-50 px-2.5 text-xs font-medium text-red-600 dark:bg-red-950/70 dark:text-red-300"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-cyan-700 dark:hover:bg-slate-700"
              }`}
            >
              {recording ? (
                <>
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                  <span>{formatDuration(recordSeconds)}</span>
                  <Square size={12} className="fill-current" />
                </>
              ) : (
                <Mic size={17} />
              )}
            </button>

            {uploading !== null ? (
              <div className="ml-2 flex items-center gap-1.5 text-xs text-cyan-700 dark:text-cyan-300">
                <Loader2 size={13} className="animate-spin shrink-0" />
                <span className="max-w-[170px] truncate">Uploading {uploading.name}… {uploading.progress}%</span>
              </div>
            ) : !recording ? (
              <span className="ml-2 hidden truncate text-[11px] text-slate-400 sm:inline">
                Shift + Enter for new line
              </span>
            ) : null}
          </div>

          <button
            type="button"
            aria-label="Send message"
            onClick={() => void submit()}
            disabled={sending || uploading !== null || recording || (!hasText && !attachments.length)}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-700 text-white shadow-xs transition hover:bg-cyan-800 active:scale-95 disabled:opacity-35"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
