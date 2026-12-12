import { forwardRef, useId, useImperativeHandle, useRef, useState } from "react";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { useDialogFocusManager } from "../../hooks/useDialogFocusManager";
import type { BrokerRequest, ShownKind } from "../../lib/broker";
import type { JobFunction } from "../../lib/jobFunctions";
import { FormActions } from "../forms";
import { TapPills } from "../TapPills";
import { HiringPrivateAsk } from "./HiringPrivateAsk";
import { ReferralRequestFlow } from "./ReferralRequestFlow";
import { ShownRequestComposer } from "./ShownRequestComposer";
import "../../styles/broker.css";
import "../../styles/match.css";

/** Career help's tracks. Guidance is paused (open point), so only these two show. */
type CareersTrack = "hiring" | "referral";
const CAREERS_TRACKS: ReadonlyArray<{ value: CareersTrack; label: string }> = [
  { value: "hiring", label: "Hiring" },
  { value: "referral", label: "Referral" },
];

export type RequestComposerOpen =
  | { category: "careers" }
  | { category: "referral"; company?: string | null }
  | { category: "hiring"; hiring?: { jobFunction: JobFunction | null; roleTitle: string | null; company: string | null } }
  | { category: ShownKind; title?: string };

export type RequestComposerHandle = { open: (options: RequestComposerOpen) => void; close: () => void };

type Step =
  | { step: "careers" }
  | { step: "referral"; company: string }
  | { step: "hiring"; prefill?: { jobFunction: JobFunction | null; roleTitle: string | null; company: string | null } }
  | { step: "shown"; kind: ShownKind; title: string };

/**
 * Every way to ask for help (it replaces posting to the Wall): Career help (Hiring or Referral, both
 * brokered), Build a business and Something else (shown to the alumni they match). Opened from Home's
 * tiles and from Ask's "Ask alumni for me".
 */
export const RequestComposer = forwardRef<RequestComposerHandle, { onSent?: (request: BrokerRequest) => void }>(function RequestComposer({ onSent }, ref) {
  const [current, setCurrent] = useState<Step | null>(null);
  const close = () => setCurrent(null);

  useImperativeHandle(ref, () => ({
    open: (o) => {
      if (o.category === "careers") setCurrent({ step: "careers" });
      else if (o.category === "referral") setCurrent({ step: "referral", company: (o.company ?? "").trim() });
      else if (o.category === "hiring") setCurrent({ step: "hiring", prefill: o.hiring });
      else setCurrent({ step: "shown", kind: o.category, title: o.title ?? "" });
    },
    close,
  }));

  if (!current) return null;
  if (current.step === "careers") return <CareersChooser onPick={(track) => setCurrent(track === "referral" ? { step: "referral", company: "" } : { step: "hiring" })} onClose={close} />;
  if (current.step === "referral") return <ReferralRequestFlow onClose={close} initialCompany={current.company} />;
  if (current.step === "hiring") return <HiringPrivateAsk prefill={current.prefill} onClose={close} />;
  return <ShownRequestComposer kind={current.kind} initialTitle={current.title} onClose={close} onSent={onSent} />;
});

RequestComposer.displayName = "RequestComposer";

/** Career help: what do you need? (tap, then Next opens that form). */
function CareersChooser({ onPick, onClose }: { onPick: (track: CareersTrack) => void; onClose: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [track, setTrack] = useState<CareersTrack | null>(null);
  useBodyScrollLock(true);
  useDialogFocusManager({ open: true, containerRef: dialogRef, onClose });
  return (
    <div
      className="match-dialog__overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="match-dialog" ref={dialogRef} tabIndex={-1}>
        <button type="button" className="match-dialog__close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2 id={titleId} className="match-dialog__title">
          Career help
        </h2>
        <div className="match-dialog__form">
          <TapPills
            label="What do you need?"
            hint="We ask the right alumni for you and connect you with whoever says yes."
            options={CAREERS_TRACKS}
            value={track}
            onChange={setTrack}
          />
          <FormActions
            secondary={{ label: "Cancel", onClick: onClose }}
            primary={{ label: "Next", disabled: !track, onClick: () => track && onPick(track) }}
          />
        </div>
      </div>
    </div>
  );
}
