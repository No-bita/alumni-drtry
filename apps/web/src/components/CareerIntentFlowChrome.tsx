import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import "../styles/career-hiring-flow-scroll.css";

/** Focusable controls inside the dialog, for the keyboard focus trap. */
const DIALOG_FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type CareerIntentFlowStep = "compose" | "preview";

export type CareerIntentFlowChromeProps = {
  ariaLabel: string;
  onRequestClose: () => void;
  step: CareerIntentFlowStep;
  /** Step 1 label under the indicator (default: Compose). */
  composeStepLabel?: string;
  /** Step 2 label under the indicator (default: Preview). */
  previewStepLabel?: string;
  /** `aria-label` on the steps row for screen readers. */
  stepsAriaLabel?: string;
  /** Accessible label for the dialog close control. */
  closeAriaLabel?: string;
  /** Optional visible heading shown in the dialog header. When omitted, the
      header keeps only the visually-hidden aria heading (existing behavior). */
  title?: string;
  /** Hide the numbered two-step indicator (e.g. single-purpose flows). */
  hideSteps?: boolean;
  /** Add a light backdrop blur over the page behind the dialog. */
  blurOverlay?: boolean;
  /** While true (e.g. a publish request is pending) the dialog cannot be dismissed:
      Escape, the backdrop and the close control all stay inert so an in-flight request
      can't discard newer edits or close a newer draft. */
  closeDisabled?: boolean;
  children: ReactNode;
};

/**
 * Shared overlay, dialog frame, close control, and two-step indicator for Career intent flows
 * (hiring compose/preview and general bulletin compose/preview).
 */
export function CareerIntentFlowChrome({
  ariaLabel,
  onRequestClose,
  step,
  composeStepLabel = "Compose",
  previewStepLabel = "Preview",
  stepsAriaLabel = "Flow steps",
  closeAriaLabel = "Close",
  title,
  hideSteps = false,
  blurOverlay = false,
  closeDisabled = false,
  children,
}: CareerIntentFlowChromeProps) {
  const dialogRef = useRef<HTMLElement | null>(null);

  // Move focus into the dialog on open and back to the trigger on unmount.
  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = node.querySelector<HTMLElement>(DIALOG_FOCUSABLE);
    (first ?? node).focus();
    return () => {
      previouslyFocused?.focus?.();
    };
  }, []);

  const requestClose = () => {
    if (!closeDisabled) onRequestClose();
  };

  // Escape dismisses (unless a request is pending); Tab cycles inside the dialog so keyboard
  // focus can never escape to background page controls while the modal is open.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      requestClose();
      return;
    }
    if (event.key !== "Tab") return;
    const node = dialogRef.current;
    if (!node) return;
    const focusables = Array.from(node.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE));
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !node.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !node.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className={`career-hiring-flow__overlay${blurOverlay ? " career-hiring-flow__overlay--blur" : ""}`}
      role="presentation"
      onClick={requestClose}
      onKeyDown={handleKeyDown}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="career-hiring-flow__dialog"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="career-hiring-flow__head">
          <div className="career-hiring-flow__head-title">
            <div>
              {title ? <h2>{title}</h2> : <h2 className="visually-hidden">{ariaLabel}</h2>}
            </div>
          </div>
          <button
            type="button"
            className="career-hiring-flow__close"
            onClick={requestClose}
            aria-label={closeAriaLabel}
            disabled={closeDisabled}
          >
            ×
          </button>
        </header>
        {hideSteps ? null : (
          <div className="career-hiring-flow__steps career-hiring-flow__steps--two" aria-label={stepsAriaLabel}>
            <span className={step === "compose" ? "is-active" : "is-done"}>
              <b>{step === "preview" ? "✓" : "1"}</b>
              <small>{composeStepLabel}</small>
            </span>
            <span className={step === "preview" ? "is-active" : ""}>
              <b>2</b>
              <small>{previewStepLabel}</small>
            </span>
          </div>
        )}
        {children}
      </section>
    </div>
  );
}
