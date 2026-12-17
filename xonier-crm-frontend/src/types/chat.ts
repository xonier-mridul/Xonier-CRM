export interface ChatUser { id: string; name: string }
export interface UserStatus { emoji: string; text: string }
export interface Conversation {
  id: string;
  kind: "dm" | "group" | "channel";
  name: string;
  description: string;
  visibility: "private" | "public";
  ownerId: string;
  memberIds: string[];
  memberNames: Record<string, string>;
  memberAvatars?: Record<string, string>;
  lastSeq: number;
  read: Record<string, number>;
  unread?: number;
  archived?: boolean;
  updatedAt: string;
  activeCallId?: string;
  lastMessage?: { text: string; senderName: string; seq: number } | null;
}
export interface Attachment { id: string; name: string; size: number; contentType: string; state?: string }
export interface SharedFile extends Attachment {
  uploaderId?: string;
  uploaderName?: string;
  messageId?: string;
  createdAt?: string;
}
export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  clientId: string;
  text: string;
  parentId: string | null;
  attachments: Attachment[];
  seq: number;
  version: number;
  reactions: Record<string, string[]>;
  replyCount: number;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt?: string | null;
  pinnedBy?: string | null;
  delivery?: "sending" | "failed";
}
export interface ChatCall {
  id: string;
  conversationId: string;
  kind: "voice" | "video";
  createdBy: string;
  creatorName: string;
  status: "ringing" | "live" | "ended" | "missed";
  participants: string[];
  declined: string[];
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
}
export interface Capabilities {
  ready: boolean; reason: string; files: boolean; storageMode?: "gridfs" | "s3"; calls: boolean;
  maxFileBytes: number; maxMembers: number; maxCallParticipants: number; currentUserId: string;
}
export interface ChatEvent {
  event: string;
  eventId?: string;
  conversationId?: string;
  data?: unknown;
}
export interface JoinCall { token: string; serverUrl: string; call: ChatCall }
export interface ChatReminder {
  id: string;
  userId: string;
  conversationId: string;
  conversationName: string;
  messageId: string;
  senderName: string;
  messagePreview: string;
  note?: string;
  remindAt: string;
  status: "pending" | "triggered" | "completed" | "dismissed";
  createdAt: string;
  triggeredAt?: string | null;
  completedAt?: string | null;
}
export interface GlobalSearchResult {
  conversations: { id: string; kind: Conversation["kind"]; name: string; description: string; visibility: "private" | "public" }[];
  messages: (ChatMessage & { conversationName: string; conversationKind: Conversation["kind"] })[];
  files: (SharedFile & { conversationId: string; conversationName: string })[];
}
export interface SlackChannelPreview {
  id: string;
  name: string;
  kind: "channel" | "group" | "dm";
  isPrivate: boolean;
  isArchived: boolean;
  numMembers: number;
  topic: string;
  alreadyImported: boolean;
}
export interface SlackPreviewResult {
  workspace: { team: string; user: string; teamId: string };
  userStats: { totalSlackUsers: number; matchedCrmUsers: number };
  channels: SlackChannelPreview[];
}
export interface SlackImportSummary {
  importedChannels: number;
  importedMessages: number;
  importedReplies: number;
  importedFiles: number;
  skippedDuplicates: number;
  errors: string[];
}
export function conversationName(c: Conversation, uid: string) {
  if (c.kind !== "dm") return c.name;
  const other = c.memberIds.find(id => id !== uid);
  if (!other) return `${c.memberNames[uid] || "Personal Space"} (you)`;
  return c.memberNames[other] || "Direct message";
}
