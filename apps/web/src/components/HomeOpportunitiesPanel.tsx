import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import {
  BROKER_MESSAGE_MAX_CHARS,
  brokerKeys,
  conversationPath,
  fetchBrokerOpportunities,
  offerHelp,
  SHOWN_KIND_LABELS,
  type BrokerOpportunity,
} from "../lib/broker";
import { formatRelativeTime } from "../lib/formatRelativeTime";
import { firstName, personLine, rowMeta } from "../lib/requestsForYou";
import { useDialogFocusManager } from "../hooks/useDialogFocusManager";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { ConversationLink } from "./broker/BrokerSections";
import { LineIcon } from "./LineIcon";
import "../styles/home-requests.css";

/** Rows shown on Home before the rest are tucked behind "Show all". */
export const HOME_OPPORTUNITIES_MAX = 5;

/** The opportunity as Home's compact rows and pop-up read it. */
function personOf(o: BrokerOpportunity) {
  return { personId: o.asker.personId, name: o.asker.fullName?.trim() || "An alum", institution: o.asker.institutionName, batchYear: o.asker.batchYear };
}

/**
 * Home's "Opportunities for you": requests Alma Mater showed you because you match them (Build a
 * business, Something else). There is no Wall: nobody else's requests appear here. Each is a compact
 * row that opens as a pop-up with the request and "I can help": you write a first message, and that
 * opens your own conversation with them. Empty: one short line, the column stays.
 */
export function HomeOpportunitiesPanel() {
  const auth = useAuth();
  const signedIn = auth.status === "authenticated";
  const q = useQuery({ queryKey: brokerKeys.opportunities(), queryFn: ({ signal }) => fetchBrokerOpportunities(signal), enabled: signedIn });
  const [openId, setOpenId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Not yet answered first (newest first), then the ones you already offered help on.
  const items = useMemo(
    () => [...(q.data ?? [])].sort((x, y) => Number(Boolean(x.respondedAt)) - Number(Boolean(y.respondedAt)) || Date.parse(y.shownAt) - Date.parse(x.shownAt)),
    [q.data],
  );
  const shown = showAll ? items : items.slice(0, HOME_OPPORTUNITIES_MAX);
  const more = items.length - shown.length;
  const openItem = items.find((o) => o.requestId === openId) ?? null;
  const close = () => {
    setFocusId(openId);
    setOpenId(null);
  };

  return (
    <section className="home-ideal__opportunities home-requests ds-surface-card" aria-labelledby="home-opportunities-heading">
      <header className="home-ideal__opportunities-header ds-section-head">
        <span className="hub-card__icon home-wall__icon" aria-hidden>
          <LineIcon name="bolt" />
        </span>
        <div className="home-ideal__opportunities-headcopy">
          <h2 id="home-opportunities-heading" className="home-ideal__opportunities-title ds-title-lg">
            Opportunities for you
          </h2>
          <p className="home-ideal__opportunities-sub">Requests from alumni that match your experience.</p>
        </div>
      </header>
      {q.isPending && signedIn ? (
        <p className="home-requests__empty" role="status">
          Loading opportunities…
        </p>
      ) : q.isError ? (
        <p className="home-requests__empty" role="alert">
          Couldn&apos;t load opportunities. Refresh to try again.
        </p>
      ) : items.length === 0 ? (
        <p className="home-requests__empty">Nothing for you right now. We&apos;ll show requests here when you match one.</p>
      ) : (
        <>
          <ul className="home-requests__list" aria-label="Opportunities for you">
            {shown.map((o) => (
              <li key={o.requestId}>
                <OpportunityRow
                  item={o}
                  focus={focusId === o.requestId}
                  onOpen={() => {
                    setFocusId(null);
                    setOpenId(o.requestId);
                  }}
                />
              </li>
            ))}
          </ul>
          {more > 0 ? (
            <button type="button" className="home-requests__more" onClick={() => setShowAll(true)}>
              Show {more} more
            </button>
          ) : null}
        </>
      )}
      {openItem ? (
        <div
          className="home-request-dialog-overlay"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <OpportunityDetail item={openItem} onClose={close} />
        </div>
      ) : null}
    </section>
  );
}

function OpportunityRow({ item, focus, onOpen }: { item: BrokerOpportunity; focus: boolean; onOpen: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  const person = personOf(item);
  const unread = item.conversation?.unreadCount ?? 0;
  return (
    <button ref={ref} type="button" className={`home-request${item.respondedAt ? " home-request--answered" : ""}`} onClick={onOpen}>
      <Avatar name={person.name} size="sm" className="home-request__avatar" />
      <span className="home-request__copy">
        <span className="home-request__title">{item.title}</span>
        <span className="home-request__meta">
          {SHOWN_KIND_LABELS[item.kind]} · {rowMeta(person)}
        </span>
      </span>
      {unread > 0 ? <span className="home-request__new">{unread} new</span> : item.respondedAt ? null : <span className="home-request__new">New</span>}
      <span className="home-request__chevron" aria-hidden>
        <LineIcon name="chevron" size={18} />
      </span>
    </button>
  );
}

function OpportunityDetail({ item, onClose }: { item: BrokerOpportunity; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const messageId = useId();
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDialogFocusManager({ open: true, containerRef: dialogRef, onClose: sending ? undefined : onClose, initialFocusRef: titleRef });
  const person = personOf(item);
  const first = firstName(person.name);
  const who = personLine(person);
  const titleId = `opportunity-${item.requestId}`;
  const text = message.trim();

  const send = async () => {
    if (!text || text.length > BROKER_MESSAGE_MAX_CHARS || sending) return;
    setSending(true);
    setError(null);
    const { error: err } = await offerHelp(item.requestId, text);
    setSending(false);
    if (err) {
      setError(err.message ?? "Couldn't send. Try again.");
      if (err.code === "BROKER_REQUEST_CLOSED" || err.code === "BROKER_ALREADY_OFFERED") void queryClient.invalidateQueries({ queryKey: brokerKeys.opportunities() });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: brokerKeys.all });
    navigate(conversationPath(item.requestId));
  };

  return (
    <div ref={dialogRef} tabIndex={-1} className="home-request-detail home-request-detail--dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="home-request-detail__top">
        <button type="button" className="home-request-detail__close" aria-label="Close request" onClick={onClose} disabled={sending}>
          ×
        </button>
      </div>
      <p className="home-request-detail__note-label">{SHOWN_KIND_LABELS[item.kind]}</p>
      <h3 id={titleId} ref={titleRef} tabIndex={-1} className="home-request-detail__title">
        {item.title}
      </h3>
      <div className="home-request-detail__person">
        <Avatar name={person.name} size="md" className="home-request__avatar" />
        <div>
          <Link to={`/profiles/${person.personId}`} className="home-request-detail__name">
            {person.name}
          </Link>
          {who ? <p className="home-request-detail__who">{who}</p> : null}
        </div>
      </div>
      <div className="home-request-detail__note">
        <p className="home-request-detail__note-label">{first}&apos;s note</p>
        <p className="home-request-detail__note-text">{item.message}</p>
      </div>
      <p className="home-request-detail__who">Shown to you {formatRelativeTime(item.shownAt)} because your profile matches.</p>
      {item.respondedAt ? (
        <>
          <p className="home-request-detail__status" role="status">
            You offered help. Keep talking in your conversation with {first}.
          </p>
          {item.conversation ? (
            <div className="home-request-detail__actions">
              <ConversationLink requestId={item.requestId} summary={item.conversation} name={person.name} />
            </div>
          ) : null}
        </>
      ) : writing ? (
        <form
          className="home-request-detail__reply"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label htmlFor={messageId} className="home-request-detail__note-label">
            Your message to {first}
          </label>
          <textarea
            id={messageId}
            className="input input--textarea"
            rows={4}
            value={message}
            maxLength={BROKER_MESSAGE_MAX_CHARS}
            autoFocus
            placeholder="How you can help, in a line or two."
            onChange={(e) => setMessage(e.target.value)}
          />
          <p className="home-request-detail__privacy">Only {first} sees this. Your contact details stay private unless you share them.</p>
          <div className="home-request-detail__actions">
            <Button type="submit" variant="primary" disabled={!text || sending}>
              {sending ? "Sending…" : "Send"}
            </Button>
            <Button type="button" variant="secondary" disabled={sending} onClick={() => setWriting(false)}>
              Back
            </Button>
          </div>
        </form>
      ) : (
        <div className="home-request-detail__actions">
          <Button type="button" variant="primary" onClick={() => setWriting(true)}>
            I can help
          </Button>
        </div>
      )}
      {error ? (
        <p className="home-request-detail__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
