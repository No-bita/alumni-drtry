import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { brokerKeys, conversationPath, fetchBrokerAsks, fetchBrokerOpportunities, fetchBrokerRequests } from "../../lib/broker";
import { requestChats } from "../../lib/requestChats";
import { formatRelativeTime } from "../../lib/formatRelativeTime";
import "../../styles/broker.css";

/**
 * Notifications' "Chats": your conversations, each started from a request (a yes, or "I can help").
 * The top bar is unchanged; this section and the cards on Home are the ways in. Hidden when empty.
 */
export function ChatsSection({ enabled }: { enabled: boolean }) {
  const requests = useQuery({ queryKey: brokerKeys.requests(), queryFn: ({ signal }) => fetchBrokerRequests(signal), enabled });
  const asks = useQuery({ queryKey: brokerKeys.asks(), queryFn: ({ signal }) => fetchBrokerAsks(signal), enabled });
  const opportunities = useQuery({ queryKey: brokerKeys.opportunities(), queryFn: ({ signal }) => fetchBrokerOpportunities(signal), enabled });
  const chats = requestChats(requests.data ?? [], asks.data ?? [], opportunities.data ?? []);
  if (!enabled || chats.length === 0) return null;
  return (
    <section className="broker-section" id="chats" aria-labelledby="chats-title">
      <h2 id="chats-title" className="broker-section__title">
        Chats
      </h2>
      <p className="broker-section__sub">Conversations from your requests. Contact details stay private unless someone shares them.</p>
      <ul className="broker-chats" aria-label="Chats">
        {chats.map((c) => (
          <li key={c.key}>
            <Link to={conversationPath(c.requestId, c.withPersonId)} className={`broker-chat${c.summary.unreadCount > 0 ? " broker-chat--unread" : ""}`}>
              <span className="broker-chat__copy">
                <span className="broker-chat__name">{c.name}</span>
                <span className="broker-chat__about">{c.about}</span>
              </span>
              <span className="broker-chat__meta">
                {c.summary.unreadCount > 0
                  ? `${c.summary.unreadCount} new`
                  : c.summary.lastMessageAt
                    ? formatRelativeTime(c.summary.lastMessageAt)
                    : c.summary.state === "read_only"
                      ? "Closed"
                      : "Start"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
