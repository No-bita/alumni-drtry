import { useParams, useSearchParams } from "react-router-dom";
import { Nav } from "../components/Nav";
import { BrokerConversationThread } from "../components/broker/BrokerConversationThread";
import "../styles/broker.css";

/**
 * /requests/:requestId/conversation[?with=<helper>]: the asker and one helper (who said yes, or offered
 * help), talking about one request. The asker of a shown request names the helper with ?with=.
 */
export function BrokerConversationPage() {
  const { requestId } = useParams<{ requestId: string }>();
  const [params] = useSearchParams();
  const withPersonId = params.get("with");
  return (
    <>
      <Nav variant="home" />
      {/* The conversation card carries its own Back ("Requests for you" or "Your requests"). */}
      <main className="broker-convo-page">{requestId ? <BrokerConversationThread key={`${requestId}:${withPersonId ?? ""}`} requestId={requestId} withPersonId={withPersonId} /> : null}</main>
    </>
  );
}
