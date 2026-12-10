export type TicketStatus = "open" | "in_progress" | "waiting" | "resolved" | "closed";
export type TicketPriority = "low" | "medium" | "high" | "urgent";
export type SlaState = "met" | "breached" | "paused" | "due_soon" | "on_track";

export const TICKET_STATUSES: TicketStatus[] = ["open", "in_progress", "waiting", "resolved", "closed"];
export const TICKET_PRIORITIES: TicketPriority[] = ["low", "medium", "high", "urgent"];

export interface SlaPhase {
  state: SlaState;
  dueAt: string | null;
  remainingMs: number;
}

export interface TicketSlaStatus {
  response: SlaPhase;
  resolution: SlaPhase;
  paused: boolean;
}

export interface TicketAssignee {
  _id: string;
  name: string;
}

export interface Ticket {
  _id: string;
  ticketNumber: string;
  source: "website" | "manual";
  customer: { name: string; email: string; phone?: string | null };
  subject: string;
  description: string;
  category?: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  assignedTo?: string | null;
  assignee?: TicketAssignee | null;
  meta?: { pageUrl?: string | null; origin?: string | null } | null;
  sla: {
    firstResponseMinutes: number;
    resolutionMinutes: number;
    firstResponseDueAt: string;
    resolutionDueAt: string;
    firstRespondedAt?: string | null;
    resolvedAt?: string | null;
    pausedAt?: string | null;
  };
  slaStatus: TicketSlaStatus;
  createdAt: string;
  updatedAt: string;
}

export interface TicketComment {
  _id: string;
  ticketId: string;
  userId?: string | null;
  authorName?: string | null;
  kind: "comment" | "system";
  message: string;
  isInternal: boolean;
  emailSent?: boolean;
  emailError?: string | null;
  createdAt: string;
}

export interface TicketStats {
  open: number;
  inProgress: number;
  waiting: number;
  resolved: number;
  closed: number;
  slaBreached: number;
  unassigned: number;
}

export interface TicketListParams {
  page?: number;
  limit?: number;
  status?: string;
  priority?: string;
  assignedTo?: string;
  sla?: string;
  search?: string;
}

export interface TicketListResponse {
  data: Ticket[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface SlaRule {
  firstResponseMinutes: number;
  resolutionMinutes: number;
}

export interface BusinessHours {
  enabled: boolean;
  timezone: string;
  days: number[];
  start: string;
  end: string;
}

export interface TicketSettings {
  _id: string;
  enabled: boolean;
  sla: Record<TicketPriority, SlaRule>;
  businessHours: BusinessHours;
  apiKeyPrefix?: string | null;
  apiKeyCreatedAt?: string | null;
  hasApiKey: boolean;
  allowedOrigins: string[];
  categories: string[];
  defaultCategory?: string | null;
  defaultAssigneeId?: string | null;
}

export interface CreateTicketPayload {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  description: string;
  category?: string;
  priority: TicketPriority;
  assignedTo?: string;
}

export interface UpdateTicketPayload {
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: string | null;
}

export interface UpdateTicketSettingsPayload {
  enabled?: boolean;
  sla?: Partial<Record<TicketPriority, SlaRule>>;
  businessHours?: BusinessHours;
  allowedOrigins?: string[];
  categories?: string[];
  defaultCategory?: string | null;
  defaultAssigneeId?: string | null;
}
