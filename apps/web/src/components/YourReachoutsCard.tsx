import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { HubSideCard } from "./HubSideCard";
import {
  brokerKeys,
  conversationPath,
  fetchBrokerRequests,
  progressStages,
  SHOWN_KIND_LABELS,
  shownProgressLabel,
  type BrokerRequest,
} from "../lib/broker";
import { EXPERIENCE_BAND_LABELS, JOB_FUNCTION_LABELS } from "../lib/jobFunctions";
import { SENT_NOTES_QUERY_KEY, fetchSentNotes, sentNoteStatusLabel } from "../lib/sentNotes";
import { formatRelativeTime } from "../lib/formatRelativeTime";

function requestLabel(r: BrokerRequest): string {
  if (r.kind === "startups" || r.kind === "general") return r.title?.trim() || SHOWN_KIND_LABELS[r.kind];
  if (r.kind === "referral") return `Referral at ${r.company}`;
  const fn = r.jobFunction ? JOB_FUNCTION_LABELS[r.jobFunction] : "A";
  return `Hiring: ${r.roleTitle || `${fn} role`}${r.experienceBand ? ` · ${EXPERIENCE_BAND_LABELS[r.experienceBand]}` : ""}`;
}

/** Where a request stands, in the ride-style wording: "2 have seen it" while open, or why it closed. */
function requestStage(r: BrokerRequest): string {
  if (r.deliveryMode === "shown") return shownProgressLabel(r);
  const stages = progressStages(r);
  const key = r.status === "open" ? "seen" : "result";
  return (stages.find((s) => s.key === key) ?? stages[stages.length - 1]!).label;
}

/**
 * "Your reachouts": what you've asked of others. Requests Alma Mater is routing for you (open or just
 * closed), each alum who offered help on a shown request (Open chat), and the last three notes you
 * sent. A brokered request that connected shows as the accepted note with that alum, so it isn't listed
 * twice. Hidden when there is nothing.
 */
export function YourReachoutsCard() {
  const sent = useQuery({ queryKey: SENT_NOTES_QUERY_KEY, queryFn: ({ signal }) => fetchSentNotes(signal) });
  const brokered = useQuery({ queryKey: brokerKeys.requests(), queryFn: ({ signal }) => fetchBrokerRequests(signal) });
  const requests = (brokered.data ?? []).filter((r) => r.status !== "connected").slice(0, 3);
  // Everyone who offered help on your shown requests, newest first: each has their own chat.
  const offers = (brokered.data ?? [])
    .flatMap((r) => r.responders.map((x) => ({ request: r, responder: x })))
    .sort((a, b) => Date.parse(b.responder.respondedAt) - Date.parse(a.responder.respondedAt))
    .slice(0, 3);
  // Unread messages in a connected request's conversation show on its note.
  const unreadByRequest = new Map((brokered.data ?? []).map((r) => [r.id, r.conversation?.unreadCount ?? 0]));
  const reachouts = (sent.data?.requests ?? []).slice(0, 3);
  if (requests.length === 0 && offers.length === 0 && reachouts.length === 0) return null;
  return (
    <HubSideCard
      id="hub-your-reachouts-title"
      title="Your reachouts"
      icon="advice"
      action={
        <Link to="/notifications" className="hub-card__more">
          All
        </Link>
      }
    >
      <ul className="hub-card__list">
        {requests.map((r) => (
          <li key={r.id}>
            <Link to="/notifications#your-requests" className="hub-card__item">
              <span className="hub-card__item-main">
                <span className="hub-card__item-title">{requestLabel(r)}</span>
                <span className="hub-card__meta">{requestStage(r)}</span>
              </span>
              <span className={`hub-card__status hub-card__status--${r.status === "open" ? "pending" : "declined"}`}>
                {r.status === "open" ? (r.deliveryMode === "shown" ? "Showing" : "Asking") : "Closed"}
              </span>
            </Link>
          </li>
        ))}
        {offers.map(({ request, responder }) => {
          const unread = responder.conversation?.unreadCount ?? 0;
          return (
            <li key={`${request.id}:${responder.personId}`}>
              <Link to={conversationPath(request.id, responder.personId)} className="hub-card__item">
                <span className="hub-card__item-main">
                  <span className="hub-card__item-title">{responder.fullName?.trim() || "An alum"}</span>
                  <span className="hub-card__meta">Offered help · {requestLabel(request)}</span>
                </span>
                <span className={`hub-card__status hub-card__status--${unread > 0 ? "pending" : "accepted"}`}>
                  {unread > 0 ? `${unread} new` : "Open chat"}
                </span>
              </Link>
            </li>
          );
        })}
        {reachouts.map((n) => (
          <li key={n.id}>
            {/* A brokered yes opens its conversation (no contact is shared). */}
            <Link to={n.brokerRequestId ? conversationPath(n.brokerRequestId) : "/notifications"} className="hub-card__item">
              <span className="hub-card__item-main">
                <span className="hub-card__item-title">{n.recipientFullName?.trim() || "An alum"}</span>
                <span className="hub-card__meta">Sent {formatRelativeTime(n.createdAt)}</span>
              </span>
              {n.brokerRequestId && (unreadByRequest.get(n.brokerRequestId) ?? 0) > 0 ? (
                <span className="hub-card__status hub-card__status--pending">{unreadByRequest.get(n.brokerRequestId)} new</span>
              ) : (
                <span className={`hub-card__status hub-card__status--${n.status}`}>{sentNoteStatusLabel(n)}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </HubSideCard>
  );
}
