import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { useDialogFocusManager } from "../../hooks/useDialogFocusManager";
import { alumniCount, brokerKeys, createShownRequest, shownAudiencePreview, type BrokerRequest, type ShownKind } from "../../lib/broker";
import { lengthCounter } from "../../lib/noteForm";
import { FormActions, FormField } from "../forms";
import "../../styles/broker.css";
import "../../styles/match.css";

export const SHOWN_TITLE_MIN = 3;
export const SHOWN_TITLE_MAX = 120;
export const SHOWN_MESSAGE_MIN = 10;
export const SHOWN_MESSAGE_MAX = 1500;
/** Wait this long after the last keystroke before counting who it would reach. */
const PREVIEW_DELAY_MS = 400;

const COPY: Record<ShownKind, { title: string; intro: string; titleLabel: string; titlePlaceholder: string; messagePlaceholder: string }> = {
  startups: {
    title: "Build a business",
    intro: "We show this to alumni who advise or collaborate with founders, founders themselves, and alumni whose experience matches what you write.",
    titleLabel: "What do you need?",
    titlePlaceholder: "e.g. Pricing advice for a B2B SaaS",
    messagePlaceholder: "Where you are, what you've tried, and what would help.",
  },
  general: {
    title: "Something else",
    intro: "We show this to the alumni who match what you write: a company, a role, a place or a topic.",
    titleLabel: "What do you need?",
    titlePlaceholder: "e.g. Intro to someone on Razorpay's partnerships team",
    messagePlaceholder: "Give the context so the right alum can help quickly.",
  },
};

type Audience = { state: "idle" } | { state: "checking" } | { state: "ok"; count: number; needsDetail: boolean } | { state: "error" };

type Props = {
  kind: ShownKind;
  /** Prefill the headline (e.g. Ask's question). */
  initialTitle?: string;
  onClose: () => void;
  onSent?: (request: BrokerRequest) => void;
};

/**
 * Build a business / Something else. Nothing is posted publicly: we show the request only to the alumni
 * it matches (in their Opportunities for you) for 7 days. Anyone who can help writes to you, and each
 * of them gets their own conversation with you. The form says who it will reach before you send, and
 * won't send when no one matches.
 */
export function ShownRequestComposer({ kind, initialTitle = "", onClose, onSent }: Props) {
  const copy = COPY[kind];
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(initialTitle.replace(/\s+/g, " ").trim().slice(0, SHOWN_TITLE_MAX));
  const [message, setMessage] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<BrokerRequest | null>(null);
  useBodyScrollLock(true);
  useDialogFocusManager({ open: true, containerRef: dialogRef, onClose: sending ? undefined : onClose });

  const t = title.trim();
  const m = message.trim();
  const titleOk = t.length >= SHOWN_TITLE_MIN && t.length <= SHOWN_TITLE_MAX;
  const messageOk = m.length >= SHOWN_MESSAGE_MIN && m.length <= SHOWN_MESSAGE_MAX;

  // Who it would reach, for the text as it stands (after a short pause). Only the latest answer counts.
  const key = `${t}\n${m}`;
  const [checked, setChecked] = useState<{ key: string; result: Audience } | null>(null);
  useEffect(() => {
    if (!t && !m) return;
    const ctl = new AbortController();
    const timer = window.setTimeout(() => {
      void shownAudiencePreview(kind, t, m, ctl.signal).then(({ data, error: err }) => {
        if (ctl.signal.aborted) return;
        setChecked({ key, result: err || !data ? { state: "error" } : { state: "ok", count: data.count, needsDetail: data.needsDetail } });
      });
    }, PREVIEW_DELAY_MS);
    return () => {
      ctl.abort();
      window.clearTimeout(timer);
    };
  }, [kind, key, t, m]);
  const audience: Audience = !t && !m ? { state: "idle" } : checked && checked.key === key ? checked.result : { state: "checking" };
  const reachable = audience.state === "ok" && !audience.needsDetail && audience.count > 0;

  const send = async () => {
    setAttempted(true);
    if (!titleOk || !messageOk || !reachable || sending) return;
    setSending(true);
    setError(null);
    const { data, error: err } = await createShownRequest(kind, t, m);
    setSending(false);
    if (err || !data) {
      setError(err?.message ?? "Couldn't send. Try again.");
      return;
    }
    setSent(data.request);
    void queryClient.invalidateQueries({ queryKey: brokerKeys.all });
    onSent?.(data.request);
  };

  const audienceLine =
    audience.state === "checking"
      ? "Checking who this reaches…"
      : audience.state === "error"
        ? "Couldn't check who this reaches. Try again in a moment."
        : audience.state === "ok"
          ? audience.needsDetail
            ? "Add a company, role or topic so we know who to show this to."
            : audience.count === 0
              ? "No alumni on Alma Mater match this yet, so we can't send it. Try different words."
              : `We'll show this to ${alumniCount(audience.count)}.`
          : "";

  return (
    <div
      className="match-dialog__overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="match-dialog" ref={dialogRef} tabIndex={-1}>
        <button type="button" className="match-dialog__close" aria-label="Close" onClick={onClose} disabled={sending}>
          ×
        </button>
        <h2 id={titleId} className="match-dialog__title">
          {sent ? "Request sent" : copy.title}
        </h2>
        {sent ? (
          <div role="status">
            <p className="broker-note">
              We&apos;ve shown your request to {alumniCount(sent.askedCount)} for the next 7 days. Anyone who can help will message you,
              and you&apos;ll find each conversation under Your reachouts.
            </p>
            <FormActions primary={{ label: "Done", onClick: onClose }} />
          </div>
        ) : (
          <form
            className="match-dialog__form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <p className="match-dialog__body">{copy.intro}</p>
            <FormField
              label={copy.titleLabel}
              required
              error={attempted && !titleOk ? `Write ${SHOWN_TITLE_MIN} to ${SHOWN_TITLE_MAX} characters` : undefined}
            >
              <input
                className="match-dialog__input"
                value={title}
                maxLength={SHOWN_TITLE_MAX}
                autoComplete="off"
                placeholder={copy.titlePlaceholder}
                onChange={(e) => setTitle(e.target.value)}
              />
            </FormField>
            <FormField
              label="Details"
              required
              error={attempted && !messageOk ? `Write ${SHOWN_MESSAGE_MIN} to ${SHOWN_MESSAGE_MAX} characters` : undefined}
              help={lengthCounter(m.length, SHOWN_MESSAGE_MIN, SHOWN_MESSAGE_MAX)}
            >
              <textarea
                className="match-dialog__textarea"
                rows={5}
                value={message}
                maxLength={SHOWN_MESSAGE_MAX}
                placeholder={copy.messagePlaceholder}
                onChange={(e) => setMessage(e.target.value)}
              />
            </FormField>
            {audienceLine ? (
              <p className={`broker-note${audience.state === "ok" && !reachable ? " broker-note--warn" : ""}`} role="status">
                {audienceLine}
              </p>
            ) : null}
            {error ? (
              <p className="match-dialog__error" role="alert">
                {error}
              </p>
            ) : null}
            <FormActions
              secondary={{ label: "Cancel", onClick: onClose, disabled: sending }}
              primary={{
                label: sending ? "Sending…" : reachable && audience.state === "ok" ? `Show to ${alumniCount(audience.count)}` : "Send",
                disabled: sending || !reachable,
                onClick: () => void send(),
              }}
            />
          </form>
        )}
      </div>
    </div>
  );
}
