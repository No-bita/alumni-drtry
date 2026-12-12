import { brokerRequestTitle, SHOWN_KIND_LABELS, type BrokerAsk, type BrokerConversationSummary, type BrokerOpportunity, type BrokerRequest } from "./broker";

/**
 * Notifications' "Chats": every conversation that started from a request, in one list (messaging is
 * only ever tied to a request). Your requests (each yes, or each alum who offered help), asks you said
 * yes to, and requests you offered help on. Unread first, then the most recent.
 */
export type RequestChat = {
  key: string;
  requestId: string;
  /** Set when you're the asker (open that helper's conversation). */
  withPersonId: string | null;
  name: string;
  /** What it's about: "Referral · Swiggy" / "Something else · Intro at Razorpay". */
  about: string;
  summary: BrokerConversationSummary;
};

const name = (n: string | null | undefined) => n?.trim() || "An alum";

export function requestChats(
  requests: readonly BrokerRequest[],
  asks: readonly BrokerAsk[],
  opportunities: readonly BrokerOpportunity[]
): RequestChat[] {
  const chats: RequestChat[] = [];
  for (const r of requests) {
    if (r.connection && r.conversation) {
      chats.push({ key: `r:${r.id}`, requestId: r.id, withPersonId: null, name: name(r.connection.fullName), about: brokerRequestTitle(r), summary: r.conversation });
    }
    for (const x of r.responders) {
      if (!x.conversation) continue;
      chats.push({ key: `r:${r.id}:${x.personId}`, requestId: r.id, withPersonId: x.personId, name: name(x.fullName), about: brokerRequestTitle(r), summary: x.conversation });
    }
  }
  for (const a of asks) {
    if (a.status !== "accepted" || !a.conversation) continue;
    chats.push({
      key: `a:${a.requestId}`,
      requestId: a.requestId,
      withPersonId: null,
      name: name(a.asker.fullName),
      about: brokerRequestTitle({ ...a, title: null }),
      summary: a.conversation,
    });
  }
  for (const o of opportunities) {
    if (!o.conversation) continue;
    chats.push({
      key: `o:${o.requestId}`,
      requestId: o.requestId,
      withPersonId: null,
      name: name(o.asker.fullName),
      about: `${SHOWN_KIND_LABELS[o.kind]} · ${o.title}`,
      summary: o.conversation,
    });
  }
  const last = (c: RequestChat) => (c.summary.lastMessageAt ? Date.parse(c.summary.lastMessageAt) : 0);
  return chats.sort((x, y) => Number(y.summary.unreadCount > 0) - Number(x.summary.unreadCount > 0) || last(y) - last(x));
}
