"use client";

import React from "react";

export const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "👀", "✅"];

export const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: "Frequent",
    emojis: ["👍", "❤️", "😂", "🎉", "👀", "✅", "🔥", "🙌", "👏", "💯", "🚀", "🙏"],
  },
  {
    label: "Smileys",
    emojis: ["😀", "😊", "😁", "😅", "🤣", "😉", "😎", "🥳", "🤔", "😮", "😢", "😤"],
  },
  {
    label: "Work & CRM",
    emojis: ["💼", "📈", "💰", "📞", "📧", "📅", "📌", "📝", "⚡", "🎯", "🤝", "🏆"],
  },
  {
    label: "Status",
    emojis: ["🟢", "🟡", "🔴", "⏳", "✨", "💡", "⚠️", "❌", "☑️", "🔔", "📎", "🔒"],
  },
];

// Tokenizes inline Slack-style Markdown: *bold*, **bold**, _italic_, ~strike~, `code`, URLs, and @mentions.
const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s<]+|@(?:channel|here|everyone|[A-Za-z][A-Za-z0-9._-]*(?:\s[A-Za-z][A-Za-z0-9._-]*)?))/g;

function renderInline(line: string, memberNames: string[], keyPrefix: string, inverted = false): React.ReactNode[] {
  const lowerMembers = new Set(memberNames.map(n => n.trim().toLowerCase()).filter(Boolean));
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(INLINE_TOKEN_RE.source, "g");

  while ((match = re.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `${keyPrefix}-${match.index}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={k}
          className={
            inverted
              ? "rounded bg-white/15 px-1.5 py-0.5 font-mono text-[12px] text-white"
              : "rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-rose-600 dark:bg-slate-800 dark:text-rose-300"
          }
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={k} className={inverted ? "font-semibold text-white" : "font-semibold text-slate-900 dark:text-white"}>
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <strong key={k} className={inverted ? "font-semibold text-white" : "font-semibold text-slate-900 dark:text-white"}>
          {token.slice(1, -1)}
        </strong>,
      );
    } else if (token.startsWith("_") && token.endsWith("_")) {
      nodes.push(
        <em key={k} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("~") && token.endsWith("~")) {
      nodes.push(
        <del key={k} className={inverted ? "text-white/70 line-through" : "text-slate-400 line-through"}>
          {token.slice(1, -1)}
        </del>,
      );
    } else if (token.startsWith("http://") || token.startsWith("https://")) {
      const cleanUrl = token.replace(/[),.;!?]+$/, "");
      const trailing = token.slice(cleanUrl.length);
      nodes.push(
        <a
          key={k}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={
            inverted
              ? "text-cyan-100 underline decoration-white/50 underline-offset-2 hover:text-white"
              : "text-cyan-700 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-800 dark:text-cyan-300 dark:hover:text-cyan-200"
          }
        >
          {cleanUrl}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else if (token.startsWith("@")) {
      const mentionBody = token.slice(1).trim();
      const lower = mentionBody.toLowerCase();
      const isBroadcast = lower === "channel" || lower === "here" || lower === "everyone";
      const isKnown = isBroadcast || lowerMembers.has(lower) || [...lowerMembers].some(m => m.startsWith(lower));
      if (isKnown) {
        nodes.push(
          <span
            key={k}
            className={
              inverted
                ? "inline-block rounded-md bg-white/20 px-1.5 py-0.5 text-[12.5px] font-medium text-white"
                : `inline-block rounded-md px-1.5 py-0.5 text-[12.5px] font-medium ${
                    isBroadcast
                      ? "bg-amber-100/90 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                      : "bg-cyan-100/90 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200"
                  }`
            }
          >
            @{mentionBody}
          </span>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

export function FormattedMessageText({
  text,
  memberNames = [],
  inverted = false,
}: {
  text: string;
  memberNames?: string[];
  inverted?: boolean;
}) {
  // Split fenced ```code``` blocks first
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className={`space-y-1 break-words text-[13.5px] leading-relaxed ${inverted ? "text-white" : "text-slate-700 dark:text-slate-200"}`}>
      {segments.map((seg, idx) => {
        if (!seg) return null;
        if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
          const code = seg.slice(3, -3).replace(/^\n/, "").replace(/\n$/, "");
          return (
            <pre
              key={idx}
              className="my-1.5 overflow-x-auto rounded-xl border border-slate-200/30 bg-slate-900 p-3 font-mono text-xs text-slate-100 dark:border-slate-700"
            >
              <code>{code}</code>
            </pre>
          );
        }
        const lines = seg.split("\n");
        return (
          <div key={idx} className="whitespace-pre-wrap">
            {lines.map((line, lineIdx) => {
              const bulletMatch = line.match(/^\s*[-•]\s+(.*)$/);
              if (bulletMatch) {
                return (
                  <div key={lineIdx} className="flex items-start gap-2 pl-1">
                    <span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${inverted ? "bg-white/80" : "bg-cyan-600/70"}`} />
                    <span>{renderInline(bulletMatch[1], memberNames, `${idx}-${lineIdx}`, inverted)}</span>
                  </div>
                );
              }
              return (
                <React.Fragment key={lineIdx}>
                  {renderInline(line, memberNames, `${idx}-${lineIdx}`, inverted)}
                  {lineIdx < lines.length - 1 ? "\n" : null}
                </React.Fragment>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
