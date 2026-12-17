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

// Tokenizes Slack-style Markdown: *bold*, **bold**, _italic_, ~strike~, `code`, URLs, emails, and @mentions.
const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s<]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|@(?:channel|here|everyone|[A-Za-z][A-Za-z0-9._-]*(?:\s[A-Za-z][A-Za-z0-9._-]*)?))/g;

function renderInline(line: string, memberNames: string[], keyPrefix: string): React.ReactNode[] {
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
          className="rounded border border-[var(--chat-border)] bg-[var(--chat-surface)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--chat-code)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={k} className="font-bold text-[var(--chat-heading)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <strong key={k} className="font-bold text-[var(--chat-heading)]">
          {token.slice(1, -1)}
        </strong>,
      );
    } else if (token.startsWith("_") && token.endsWith("_")) {
      nodes.push(
        <em key={k} className="italic text-[var(--chat-text)]">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("~") && token.endsWith("~")) {
      nodes.push(
        <del key={k} className="text-[var(--chat-muted)] line-through">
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
          className="text-[var(--chat-link)] hover:underline"
        >
          {cleanUrl}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else if (!token.startsWith("@") && token.includes("@")) {
      nodes.push(
        <a
          key={k}
          href={`mailto:${token}`}
          className="text-[var(--chat-link)] hover:underline"
        >
          {token}
        </a>,
      );
    } else if (token.startsWith("@")) {
      const mentionBody = token.slice(1).trim();
      const lower = mentionBody.toLowerCase();
      const isBroadcast = lower === "channel" || lower === "here" || lower === "everyone";
      const isKnown = isBroadcast || lowerMembers.has(lower) || [...lowerMembers].some(m => m.startsWith(lower));
      if (isKnown) {
        nodes.push(
          <span
            key={k}
            className={`inline-block rounded px-1 py-0.5 text-[14px] font-medium ${isBroadcast
                ? "bg-[#E8912D]/20 text-[#F2B84B]"
                : "bg-[var(--chat-accent)]/15 text-[var(--chat-link)]"
              }`}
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
}: {
  text: string;
  memberNames?: string[];
  inverted?: boolean;
}) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="mt-0.5 space-y-0.5 break-words text-[15px] leading-[1.35] text-[var(--chat-text)]">
      {segments.map((seg, idx) => {
        if (!seg) return null;
        if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
          const code = seg.slice(3, -3).replace(/^\n/, "").replace(/\n$/, "");
          return (
            <pre
              key={idx}
              className="my-1.5 overflow-x-auto rounded-lg border border-[var(--chat-border)] bg-[var(--chat-surface)] p-3 font-mono text-[13px] text-[var(--chat-text)]"
            >
              <code>{code}</code>
            </pre>
          );
        }
        const lines = seg.split("\n");
        return (
          <div key={idx} className="whitespace-pre-wrap">
            {lines.map((line, lineIdx) => {
              const quoteMatch = line.match(/^>\s?(.*)$/);
              if (quoteMatch) {
                return (
                  <blockquote
                    key={lineIdx}
                    className="my-0.5 border-l-[3px] border-[#565856] pl-3 text-[var(--chat-secondary)]"
                  >
                    {renderInline(quoteMatch[1], memberNames, `${idx}-${lineIdx}`)}
                  </blockquote>
                );
              }
              const bulletMatch = line.match(/^\s*[-•]\s+(.*)$/);
              if (bulletMatch) {
                return (
                  <div key={lineIdx} className="flex items-start gap-2 pl-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--chat-secondary)]" />
                    <span>{renderInline(bulletMatch[1], memberNames, `${idx}-${lineIdx}`)}</span>
                  </div>
                );
              }
              const numMatch = line.match(/^\s*(\d+\.)\s+(.*)$/);
              if (numMatch) {
                return (
                  <div key={lineIdx} className="flex items-start gap-2 pl-2">
                    <span className="shrink-0 text-[var(--chat-secondary)]">{numMatch[1]}</span>
                    <span>{renderInline(numMatch[2], memberNames, `${idx}-${lineIdx}`)}</span>
                  </div>
                );
              }
              return (
                <React.Fragment key={lineIdx}>
                  {renderInline(line, memberNames, `${idx}-${lineIdx}`)}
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
