import { api } from "../api/client";
import type { NoteDetails } from "./noteForm";
import { assertApiGet } from "./assertApiGet";
import { EXPERIENCE_BAND_LABELS, JOB_FUNCTION_LABELS, type ExperienceBand, type JobFunction } from "./jobFunctions";

/**
 * Requests, routed by Alma Mater (there is no Wall). Say what you need once and we reach the right
 * alumni for you:
 * - brokered (referral, hiring): we ask each eligible alum and connect you with the first who says yes;
 * - shown (Build a business, Something else): it appears in the matching alumni's Opportunities for
 *   you, and anyone who can help taps "I can help", which opens a conversation with you.
 */
export type BrokerKind = "referral" | "hiring" | "startups" | "general";
export type ShownKind = "startups" | "general";
export type BrokerDeliveryMode = "brokered" | "shown";

/** Someone who offered help on your shown request, with your conversation with them. */
export type BrokerResponder = {
  personId: string;
  fullName: string | null;
  respondedAt: string;
  conversation: BrokerConversationSummary | null;
};

/** GET /v1/broker-requests: the viewer's own requests (never who was asked). */
export type BrokerRequest = {
  id: string;
  kind: BrokerKind;
  deliveryMode: BrokerDeliveryMode;
  /** Brokered requests only. */
  company: string | null;
  jobFunction: JobFunction | null;
  experienceBand: ExperienceBand | null;
  roleTitle: string | null;
  jobUrl: string | null;
  /** Shown requests: your headline. */
  title: string | null;
  message: string;
  status: "open" | "connected" | "expired" | "closed";
  askedCount: number;
  seenCount: number;
  createdAt: string;
  expiresAt: string;
  firstSeenAt: string | null;
  connectedAt: string | null;
  expiredAt: string | null;
  closedAt: string | null;
  intentcastId: string | null;
  /** Who said yes: name and profile only. No contact is shared; you talk in the conversation. */
  connection: { personId: string; fullName: string | null } | null;
  /** Once connected: the way into your conversation with them. */
  conversation: BrokerConversationSummary | null;
  /** Shown requests: everyone who offered help, newest first, each with their own conversation. */
  responders: BrokerResponder[];
};

/** GET /v1/broker-requests/for-you: a shown request the platform targeted at you (Opportunities for you). */
export type BrokerOpportunity = {
  requestId: string;
  kind: ShownKind;
  title: string;
  message: string;
  shownAt: string;
  expiresAt: string;
  asker: { personId: string; fullName: string | null; institutionName: string | null; batchYear: number | null; departmentCode: string | null };
  /** When you offered help (null until you do). */
  respondedAt: string | null;
  /** Once you offered help: your conversation with the asker. */
  conversation: BrokerConversationSummary | null;
};

/** Why a conversation takes no new messages. */
export type BrokerReadOnlyReason = "closed_by_you" | "closed_by_them" | "inactive" | "limit" | "unavailable";

/** On list cards: is the conversation open, and how many messages you haven't read. */
export type BrokerConversationSummary = {
  state: "open" | "read_only";
  readOnlyReason: BrokerReadOnlyReason | null;
  unreadCount: number;
  messageCount: number;
  lastMessageAt: string | null;
};

/** GET /v1/broker-requests/:id/conversation: the asker and the helper who said yes, nobody else. */
export type BrokerConversation = BrokerConversationSummary & {
  requestId: string;
  /** The helper in this conversation (the asker opens a shown request's conversations by helper). */
  helperPersonId: string;
  role: "asker" | "helper";
  counterpart: { personId: string; fullName: string | null; departmentCode: string | null; batchYear: number | null; institutionName?: string | null };
  request: {
    kind: BrokerKind;
    deliveryMode: BrokerDeliveryMode;
    company: string | null;
    jobFunction: JobFunction | null;
    title: string | null;
    experienceBand: ExperienceBand | null;
    roleTitle: string | null;
    jobUrl: string | null;
    message: string;
    details: NoteDetails | null;
  };
  readOnlyAt: string | null;
  canSend: boolean;
  limits: { maxChars: number; maxUnanswered: number; inactiveDays: number; maxMessages: number };
  messages: BrokerMessage[];
};

export type BrokerMessage = { id: string; mine: boolean; body: string; createdAt: string };

/** GET /v1/broker-asks: asks waiting for the viewer, and the ones they said yes to. */
export type BrokerAsk = {
  askId: string;
  requestId: string;
  kind: "referral" | "hiring";
  status: "asked" | "accepted" | "declined" | "withdrawn";
  requestStatus: "open" | "connected" | "expired";
  askedAt: string;
  expiresAt: string;
  seenAt: string | null;
  company: string;
  jobFunction: JobFunction;
  experienceBand: ExperienceBand | null;
  roleTitle: string | null;
  jobUrl: string | null;
  message: string;
  details: NoteDetails | null;
  asker: { personId: string; fullName: string | null; institutionName: string | null; batchYear: number | null; departmentCode: string | null };
  /** Once you said yes: the way into your conversation with the asker. */
  conversation: BrokerConversationSummary | null;
};

export const brokerKeys = {
  all: ["broker"] as const,
  requests: () => ["broker", "requests"] as const,
  asks: () => ["broker", "asks"] as const,
  companies: (query: string) => ["broker", "referral-companies", query] as const,
  opportunities: () => ["broker", "opportunities"] as const,
  conversation: (requestId: string, withPersonId: string | null = null) => ["broker", "conversation", requestId, withPersonId ?? ""] as const,
};

export async function fetchBrokerRequests(signal: AbortSignal): Promise<BrokerRequest[]> {
  return (await assertApiGet<{ requests: BrokerRequest[] }>("/v1/broker-requests", signal)).requests;
}

export async function fetchBrokerAsks(signal: AbortSignal): Promise<BrokerAsk[]> {
  return (await assertApiGet<{ asks: BrokerAsk[] }>("/v1/broker-asks", signal)).asks;
}

/** Company names for what was typed in the referral flow (none before typing; never alumni counts). */
export async function searchReferralCompanies(query: string, signal: AbortSignal): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  return (await assertApiGet<{ companies: string[] }>(`/v1/broker-requests/referral-companies?q=${encodeURIComponent(q)}`, signal)).companies;
}

export async function fetchBrokerOpportunities(signal: AbortSignal): Promise<BrokerOpportunity[]> {
  return (await assertApiGet<{ opportunities: BrokerOpportunity[] }>("/v1/broker-requests/for-you", signal)).opportunities;
}

/** "We'll show this to N" before sending a shown request (or Ask needs a company, role or topic). */
export function shownAudiencePreview(kind: ShownKind, title: string, message: string, signal?: AbortSignal) {
  return api.post<{ count: number; needsDetail: boolean }>("/v1/broker-requests/audience-preview", { kind, title, message }, { signal });
}

export function createShownRequest(kind: ShownKind, title: string, message: string) {
  return api.post<{ request: BrokerRequest }>("/v1/broker-requests", { kind, title: title.trim(), message: message.trim() });
}

/** "I can help" with your first message: opens your conversation with the asker. */
export function offerHelp(requestId: string, message: string) {
  return api.post<{ requestId: string }>(`/v1/broker-requests/${requestId}/help`, { message });
}

/** Close your shown request: it leaves everyone's Opportunities for you; conversations stay. */
export function closeShownRequest(requestId: string) {
  return api.post<{ request: BrokerRequest }>(`/v1/broker-requests/${requestId}/close`, {});
}

export function referralEligible(company: string, signal?: AbortSignal) {
  return api.get<{ company: string; count: number }>(`/v1/broker-requests/referral-eligible?company=${encodeURIComponent(company.trim())}`, { signal });
}

export function hiringEligible(jobFunction: JobFunction, experience: ExperienceBand, signal?: AbortSignal) {
  return api.get<{ count: number }>(`/v1/broker-requests/hiring-eligible?jobFunction=${jobFunction}&experience=${experience}`, { signal });
}

/** ?with=<helper> when the asker opens one helper's conversation on a shown request. */
const withQuery = (withPersonId: string | null) => (withPersonId ? `?with=${encodeURIComponent(withPersonId)}` : "");

export async function fetchBrokerConversation(requestId: string, withPersonId: string | null, signal: AbortSignal): Promise<BrokerConversation> {
  return (await assertApiGet<{ conversation: BrokerConversation }>(`/v1/broker-requests/${requestId}/conversation${withQuery(withPersonId)}`, signal))
    .conversation;
}

export function sendBrokerMessage(requestId: string, body: string, withPersonId: string | null = null) {
  return api.post<{ message: BrokerMessage }>(`/v1/broker-requests/${requestId}/conversation/messages${withQuery(withPersonId)}`, { body });
}

export function markBrokerConversationRead(requestId: string, withPersonId: string | null = null) {
  return api.post(`/v1/broker-requests/${requestId}/conversation/read${withQuery(withPersonId)}`, {});
}

export function closeBrokerConversation(requestId: string, withPersonId: string | null = null) {
  return api.post(`/v1/broker-requests/${requestId}/conversation/close${withQuery(withPersonId)}`, {});
}

/**
 * Where a request's conversation lives. The asker of a shown request names the helper (each helper who
 * offered help has their own conversation); everyone else leaves it out.
 */
export function conversationPath(requestId: string, withPersonId: string | null = null): string {
  return `/requests/${requestId}/conversation${withQuery(withPersonId)}`;
}

/** Longest message (the API's BROKER_MESSAGE_MAX_CHARS); the thread itself reads the limit from the server. */
export const BROKER_MESSAGE_MAX_CHARS = 1000;

/** Refresh while the conversation is open (new messages arrive without a reload). */
export const BROKER_CONVERSATION_POLL_MS = 15_000;

/** Why it's read-only, in the broker UI's wording. */
export function readOnlyLabel(reason: BrokerReadOnlyReason, name: string, inactiveDays: number): string {
  switch (reason) {
    case "closed_by_you":
      return "You closed this conversation. You can still read it.";
    case "closed_by_them":
      return `${name} closed this conversation. You can still read it.`;
    case "inactive":
      return `This conversation went quiet for ${inactiveDays} days, so it's read-only now.`;
    case "limit":
      return "This conversation reached its message limit, so it's read-only now.";
    case "unavailable":
      return `${name} is no longer on Alma Mater.`;
  }
}

/** "Message Vikram" / "2 new messages" on a card. */
export function conversationLinkLabel(c: BrokerConversationSummary, firstName: string): string {
  if (c.unreadCount > 0) return c.unreadCount === 1 ? "1 new message" : `${c.unreadCount} new messages`;
  if (c.state === "read_only" || c.messageCount > 0) return "Open conversation";
  return `Message ${firstName}`;
}

/** The small label for a shown request's kind. */
export const SHOWN_KIND_LABELS: Record<ShownKind, string> = { startups: "Build a business", general: "Something else" };

/** "Referral · Swiggy · Product Manager" / "Hiring · Product role · 3–7 yrs" / "Build a business · Pricing advice". */
export function brokerRequestTitle(r: Pick<BrokerRequest, "kind" | "company" | "roleTitle" | "jobFunction" | "experienceBand" | "title">): string {
  if (r.kind === "startups" || r.kind === "general") return [SHOWN_KIND_LABELS[r.kind], r.title].filter(Boolean).join(" · ");
  if (r.kind === "referral") return ["Referral", r.company, r.roleTitle].filter(Boolean).join(" · ");
  return [
    "Hiring",
    r.roleTitle || `${r.jobFunction ? JOB_FUNCTION_LABELS[r.jobFunction] : "A"} role`,
    r.experienceBand ? EXPERIENCE_BAND_LABELS[r.experienceBand] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "6 alumni" / "1 alum". */
export function alumniCount(n: number): string {
  return n === 1 ? "1 alum" : `${n} alumni`;
}

export type ProgressStage = { key: "received" | "sent" | "seen" | "result"; label: string; state: "done" | "current" | "todo" | "closed" };

/** A shown request's progress: "Shown to 14 alumni · 2 offered help" / "Closed · 2 offered help". */
export function shownProgressLabel(r: Pick<BrokerRequest, "askedCount" | "responders" | "status">): string {
  const offered = r.responders.length;
  const help = offered === 0 ? "no one has offered help yet" : offered === 1 ? "1 offered help" : `${offered} offered help`;
  if (r.status === "open") return `Shown to ${alumniCount(r.askedCount)} · ${help}`;
  return `${r.status === "closed" ? "Closed" : "Ended"} · ${help}`;
}

/**
 * The asker's timeline for a brokered request, like a ride booking: Request received → Sent to N alumni
 * at X → K have seen it → Connected (or Closed: no one was available). Updated on each visit.
 */
export function progressStages(r: BrokerRequest): ProgressStage[] {
  const where = r.kind === "referral" ? `at ${r.company}` : "who match your role";
  const seen = r.seenCount > 0;
  const result: ProgressStage =
    r.status === "connected"
      ? { key: "result", label: `${r.connection?.fullName?.trim() || "An alum"} said yes. You're connected`, state: "done" }
      : r.status === "expired"
        ? { key: "result", label: "Closed: no one was available this time", state: "closed" }
        : { key: "result", label: "Someone says yes, and we connect you", state: "todo" };
  return [
    { key: "received", label: "Request received", state: "done" },
    { key: "sent", label: `Sent to ${alumniCount(r.askedCount)} ${where}`, state: "done" },
    {
      key: "seen",
      label: seen ? `${r.seenCount} ${r.seenCount === 1 ? "has" : "have"} seen it` : "Waiting for someone to see it",
      state: seen ? "done" : r.status === "open" ? "current" : "todo",
    },
    r.status === "open" && seen ? { ...result, state: "current" } : result,
  ];
}

/** "Closes in 1 day" / "Closes in 5 hours" while open. */
export function closesInLabel(expiresAt: string, now: number = Date.now()): string {
  const hours = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 3_600_000));
  if (hours >= 24) {
    const days = Math.round(hours / 24);
    return `Closes in ${days} ${days === 1 ? "day" : "days"}`;
  }
  return hours <= 1 ? "Closes within the hour" : `Closes in ${hours} hours`;
}
