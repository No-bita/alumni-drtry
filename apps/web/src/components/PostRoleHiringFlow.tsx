import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type AnimationEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CareerIntentFlowChrome } from "./CareerIntentFlowChrome";
import { FormActions, FormField } from "./forms";
import { PostAudienceField, PostAudienceLabel } from "./PostAudienceField";
import { freshAudienceChoice, toApiAudience, type AudienceChoice } from "../lib/postAudience";
import { api, type IntentcastFeedItem } from "../api/client";
import { BULLETIN_POST_MAX_LENGTH } from "../constants/bulletin";
import {
  buildHiringBulletinContent,
  hiringCompensationChipFromParsed,
  hiringExperienceChipFromParsed,
  parseHiringBulletin,
  splitHiringDetailsForCard,
  validateHiringBulletinFields,
  type HiringBulletinComposeFields,
} from "../lib/parseHiringBulletin";
import { queryKeys } from "../lib/queryKeys";

export type PostRoleHiringFlowProps = {
  /** After successful `POST /v1/intentcasts` (same bulletin feed as Home “Active requests”). */
  onPublishSuccess?: (intentcast: IntentcastFeedItem) => void;
};

export type PostRoleHiringFlowHandle = {
  open: () => void;
  close: () => void;
};

type HiringStep = "compose" | "preview";

/** Required compose fields that participate in {@link essentialsValid}. */
type HiringEssentialShakeField = "roleTitle" | "company" | "location" | "employmentType";

const SHAKE_ANIMATION_SUBSTR = "career-hiring-flow-field-shake";

const AUDIENCE_BLOCKED_MESSAGE = "No one else matches this audience yet. Remove a choice under Who can see this.";
const AUDIENCE_PENDING_MESSAGE = "Still checking who can see this. Try again in a moment.";

const INITIAL_HIRING_FORM = {
  kind: "" as "" | "ask" | "offer" | "invitation",
  roleTitle: "",
  company: "",
  location: "",
  employmentType: "Full-time",
  summary: "",
  experienceLevel: "",
  compensation: "",
  applyMethod: "",
  jdLink: "",
  hiringManagerNote: "",
};

const DIGITS_AND_HYPHEN_RE = /[^\d-]/g;

/** Leading digits only; trailing `+` in the field ⇒ `"5+"` so details use real `+` (chip shows `Exp: 5+ years`). */
function sanitizeYears(value: string): string {
  const t = value.trim();
  const m = t.match(/^(\d+)/);
  if (!m) return "";
  const n = m[1]!;
  const rest = t.slice(m[0].length);
  return rest.includes("+") ? `${n}+` : n;
}

function sanitizeCompensation(value: string): string {
  return value.replace(DIGITS_AND_HYPHEN_RE, "");
}

function hiringFormToComposeFields(form: typeof INITIAL_HIRING_FORM): HiringBulletinComposeFields {
  const summary = form.summary.trim();
  const parts: string[] = [];
  parts.push(`${form.employmentType.trim()}.`);
  if (summary) parts.push(summary);
  const exp = sanitizeYears(form.experienceLevel);
  if (exp) {
    parts.push(exp.endsWith("+") ? `${exp.slice(0, -1)}+ years experience.` : `${exp} years experience.`);
  }
  const comp = sanitizeCompensation(form.compensation);
  if (comp) parts.push(`Compensation: ₹ ${comp} LPA.`);
  const apply = form.applyMethod.trim();
  if (apply) parts.push(`Steps to apply: ${apply}.`);
  const jdLink = form.jdLink.trim();
  if (jdLink) parts.push(`Job description: ${jdLink}.`);
  const note = form.hiringManagerNote.trim();
  if (note) parts.push(note);
  return {
    company: form.company.trim(),
    title: form.roleTitle.trim(),
    location: form.location.trim(),
    details: parts.join(" ").replace(/\s+/g, " ").trim(),
  };
}

export const PostRoleHiringFlow = forwardRef<PostRoleHiringFlowHandle, PostRoleHiringFlowProps>(
  function PostRoleHiringFlow({ onPublishSuccess }, ref) {
    const queryClient = useQueryClient();
    const [hiringOpen, setHiringOpen] = useState(false);
    const [hiringStep, setHiringStep] = useState<HiringStep>("compose");
    const [hiringError, setHiringError] = useState<string | null>(null);
    const [hiringForm, setHiringForm] = useState({ ...INITIAL_HIRING_FORM });
    const [submitting, setSubmitting] = useState(false);
    /** Who can see the post: Everyone each time the composer opens; fixed once posted. */
    const [audience, setAudience] = useState<AudienceChoice>(freshAudienceChoice);
    const [audienceState, setAudienceState] = useState<{ label: string | null; blocked: boolean; pending: boolean }>({ label: null, blocked: false, pending: false });
    const [shakeEssentialFields, setShakeEssentialFields] = useState<HiringEssentialShakeField[]>([]);

    const composeFirstFieldRef = useRef<HTMLInputElement>(null);
    const previewPanelRef = useRef<HTMLElement>(null);

    const essentialsValid = Boolean(
      hiringForm.roleTitle.trim() &&
        hiringForm.company.trim() &&
        hiringForm.location.trim() &&
        hiringForm.employmentType.trim()
    );

    const bulletinFromForm = useMemo(() => {
      const compose = hiringFormToComposeFields(hiringForm);
      if (validateHiringBulletinFields(compose)) return { content: "", parsed: null as ReturnType<typeof parseHiringBulletin> };
      const content = buildHiringBulletinContent(compose).trim();
      return { content, parsed: parseHiringBulletin(content) };
    }, [hiringForm]);

    const cardSections =
      bulletinFromForm.parsed ? splitHiringDetailsForCard(bulletinFromForm.parsed.description) : null;

    const previewCareerChips = bulletinFromForm.parsed
      ? (
          [
            bulletinFromForm.parsed.employmentLabel,
            hiringExperienceChipFromParsed(bulletinFromForm.parsed.experienceLabel),
            hiringCompensationChipFromParsed(bulletinFromForm.parsed.salaryLabel),
          ].filter(Boolean) as string[]
        ).slice(0, 3)
      : [];

    const previewCompanyLocationLine = bulletinFromForm.parsed
      ? [bulletinFromForm.parsed.company.trim(), bulletinFromForm.parsed.locationLine.trim()].filter(Boolean).join(" | ")
      : "";

    /** Composer summary only — serialized tail repeats employment / exp / comp shown as chips. */
    const previewRoleSummaryCopy = hiringForm.summary.trim();

    useEffect(() => {
      if (!hiringOpen) return;
      const id = window.requestAnimationFrame(() => {
        if (hiringStep === "compose") {
          composeFirstFieldRef.current?.focus();
        } else {
          previewPanelRef.current?.focus();
        }
      });
      return () => window.cancelAnimationFrame(id);
    }, [hiringOpen, hiringStep]);

    // Maps compose validation copy to its field; anything else stays a dialog-level alert.
    const hiringErrorField: "kind" | "summary" | null = !hiringError
      ? null
      : hiringError.startsWith("Choose what this post")
        ? "kind"
        : hiringError.startsWith("Add a role summary")
          ? "summary"
          : null;

    const dialogAriaLabel =
      hiringStep === "compose"
        ? "Post a role to alumni, step 1 of 2: Write"
        : "Post a role to alumni, step 2 of 2: Preview";

    const openHiringFlow = useCallback(() => {
      setHiringOpen(true);
      setAudience(freshAudienceChoice());
      setHiringStep("compose");
      setHiringError(null);
      setShakeEssentialFields([]);
    }, []);

    const closeHiringFlow = useCallback(() => {
      setHiringOpen(false);
      setHiringStep("compose");
      setHiringError(null);
      setShakeEssentialFields([]);
    }, []);

    const clearEssentialShake = useCallback((field: HiringEssentialShakeField) => {
      setShakeEssentialFields((prev) => prev.filter((f) => f !== field));
    }, []);

    const essentialShakeClass = useCallback(
      (field: HiringEssentialShakeField) =>
        shakeEssentialFields.includes(field) ? " career-hiring-flow__field--shake" : "",
      [shakeEssentialFields]
    );

    const onEssentialShakeEnd = useCallback(
      (field: HiringEssentialShakeField) => (e: AnimationEvent<HTMLDivElement>) => {
        if (e.target !== e.currentTarget) return;
        if (!String(e.animationName).includes(SHAKE_ANIMATION_SUBSTR)) return;
        clearEssentialShake(field);
      },
      [clearEssentialShake]
    );

    const goToPreview = useCallback(() => {
      if (!essentialsValid) {
        setHiringError(null);
        const empty: HiringEssentialShakeField[] = [];
        if (!hiringForm.roleTitle.trim()) empty.push("roleTitle");
        if (!hiringForm.company.trim()) empty.push("company");
        if (!hiringForm.location.trim()) empty.push("location");
        if (!hiringForm.employmentType.trim()) empty.push("employmentType");
        setShakeEssentialFields([]);
        window.requestAnimationFrame(() => setShakeEssentialFields(empty));
        return;
      }
      if (!hiringForm.kind) {
        setHiringError("Choose what this post is: an ask, an offer or an invitation.");
        return;
      }
      const summary = hiringForm.summary.trim();
      if (summary.length < 10) {
        setHiringError("Add a role summary (at least 10 characters) before preview.");
        return;
      }
      if (audienceState.pending) {
        setHiringError(AUDIENCE_PENDING_MESSAGE);
        return;
      }
      if (audienceState.blocked) {
        setHiringError(AUDIENCE_BLOCKED_MESSAGE);
        return;
      }
      setHiringError(null);
      setShakeEssentialFields([]);
      setHiringStep("preview");
    }, [audienceState.blocked, audienceState.pending, essentialsValid, hiringForm.kind, hiringForm.company, hiringForm.location, hiringForm.roleTitle, hiringForm.employmentType, hiringForm.summary]);

    const goBackToCompose = useCallback(() => {
      setHiringError(null);
      setShakeEssentialFields([]);
      setHiringStep("compose");
    }, []);

    const publishHiringPost = useCallback(async () => {
      if (!hiringForm.kind) {
        setHiringError("Choose what this post is: an ask, an offer or an invitation.");
        return;
      }
      const compose = hiringFormToComposeFields(hiringForm);
      const fieldErr = validateHiringBulletinFields(compose);
      if (fieldErr) {
        setHiringError(fieldErr);
        return;
      }
      const content = buildHiringBulletinContent(compose).trim();
      if (content.length < 10) {
        setHiringError("Post is too short — add a bit more detail.");
        return;
      }
      if (content.length > BULLETIN_POST_MAX_LENGTH) {
        setHiringError(`Post is too long — shorten details (max ${BULLETIN_POST_MAX_LENGTH} characters).`);
        return;
      }
      if (audienceState.pending) {
        setHiringError(AUDIENCE_PENDING_MESSAGE);
        return;
      }
      if (audienceState.blocked) {
        setHiringError(AUDIENCE_BLOCKED_MESSAGE);
        return;
      }
      setHiringError(null);
      setSubmitting(true);
      const { data, error: apiErr } = await api.post<{ intentcast: IntentcastFeedItem }>("/v1/intentcasts", {
        category: "hiring",
        content,
        kind: hiringForm.kind || null,
        ...(toApiAudience(audience) ? { audience: toApiAudience(audience) } : {}),
      });
      setSubmitting(false);
      if (apiErr || !data?.intentcast) {
        setHiringError(apiErr?.message ?? apiErr?.code ?? "Could not publish hiring post.");
        return;
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.intentcasts.feedQueries() });
      void queryClient.invalidateQueries({ queryKey: ["home", "opportunity-rail"], refetchType: "active" });
      onPublishSuccess?.(data.intentcast);
      setHiringOpen(false);
      setHiringStep("compose");
      setHiringForm({ ...INITIAL_HIRING_FORM });
      setAudience(freshAudienceChoice());
    }, [audience, audienceState.blocked, audienceState.pending, hiringForm, onPublishSuccess, queryClient]);

    useImperativeHandle(
      ref,
      () => ({
        open: openHiringFlow,
        close: closeHiringFlow,
      }),
      [closeHiringFlow, openHiringFlow]
    );

    if (!hiringOpen) return null;

    return (
      <CareerIntentFlowChrome
        ariaLabel={dialogAriaLabel}
        onRequestClose={closeHiringFlow}
        step={hiringStep}
        stepsAriaLabel="Hiring flow steps"
        closeAriaLabel="Close hiring flow"
        composeStepLabel="Write"
        closeDisabled={submitting}
      >
          <div className="career-hiring-flow__layout career-hiring-flow__layout--review">
            <div className="career-hiring-flow__main ds-surface-card">
              {hiringStep === "compose" ? (
                <>
                  <div className="career-hiring-flow__grid">
                    <FormField
                      label="What is this?"
                      required
                      error={hiringErrorField === "kind" ? hiringError : undefined}
                      className="career-hiring-flow__field--wide"
                    >
                      <select
                        id="hiring-flow-kind"
                        className="input"
                        value={hiringForm.kind}
                        onChange={(e) => setHiringForm((prev) => ({ ...prev, kind: e.target.value as "ask" | "offer" | "invitation" }))}
                      >
                        <option value="" disabled>
                          Choose one
                        </option>
                        <option value="ask">Ask — I need something</option>
                        <option value="offer">Offer — I’m offering something</option>
                        <option value="invitation">Invitation — join me for something</option>
                      </select>
                    </FormField>
                    <div
                      className={`career-hiring-flow__field${essentialShakeClass("roleTitle")}`}
                      onAnimationEnd={onEssentialShakeEnd("roleTitle")}
                    >
                      <FormField label="Role" required>
                        <input
                          ref={composeFirstFieldRef}
                          className="input"
                          value={hiringForm.roleTitle}
                          onChange={(e) => setHiringForm((prev) => ({ ...prev, roleTitle: e.target.value }))}
                          placeholder="Backend Engineer"
                        />
                      </FormField>
                    </div>
                    <div
                      className={`career-hiring-flow__field${essentialShakeClass("company")}`}
                      onAnimationEnd={onEssentialShakeEnd("company")}
                    >
                      <FormField label="Company" required>
                        <input
                          className="input"
                          value={hiringForm.company}
                          onChange={(e) => setHiringForm((prev) => ({ ...prev, company: e.target.value }))}
                          placeholder="Razorpay"
                        />
                      </FormField>
                    </div>
                    <div
                      className={`career-hiring-flow__field${essentialShakeClass("location")}`}
                      onAnimationEnd={onEssentialShakeEnd("location")}
                    >
                      <FormField label="Location" required>
                        <input
                          className="input"
                          value={hiringForm.location}
                          onChange={(e) => setHiringForm((prev) => ({ ...prev, location: e.target.value }))}
                          placeholder="Bengaluru"
                        />
                      </FormField>
                    </div>
                    <div
                      className={`career-hiring-flow__field${essentialShakeClass("employmentType")}`}
                      onAnimationEnd={onEssentialShakeEnd("employmentType")}
                    >
                      <FormField label="Employment type" required>
                        <select
                          className="input"
                          value={hiringForm.employmentType}
                          onChange={(e) => setHiringForm((prev) => ({ ...prev, employmentType: e.target.value }))}
                        >
                          <option>Full-time</option>
                          <option>Internship</option>
                          <option>Contract</option>
                        </select>
                      </FormField>
                    </div>
                    <FormField label="Experience" controlId="hiring-flow-experience-years">
                      <div className="career-hiring-flow__input-slot">
                        <input
                          id="hiring-flow-experience-years"
                          className="career-hiring-flow__input-slot-control"
                          inputMode="text"
                          autoComplete="off"
                          title="Years of experience; add + after the number if you mean ‘or more’ (e.g. 5+)."
                          value={hiringForm.experienceLevel}
                          onChange={(e) =>
                            setHiringForm((prev) => ({
                              ...prev,
                              experienceLevel: sanitizeYears(e.target.value),
                            }))
                          }
                          placeholder="5"
                        />
                        <span className="career-hiring-flow__input-slot-suffix" aria-hidden="true">
                          years
                        </span>
                      </div>
                    </FormField>
                    <FormField label="Compensation" controlId="hiring-flow-compensation-lpa">
                      <div className="career-hiring-flow__input-slot">
                        <input
                          id="hiring-flow-compensation-lpa"
                          className="career-hiring-flow__input-slot-control"
                          inputMode="numeric"
                          autoComplete="off"
                          value={hiringForm.compensation}
                          onChange={(e) =>
                            setHiringForm((prev) => ({
                              ...prev,
                              compensation: sanitizeCompensation(e.target.value),
                            }))
                          }
                          placeholder="12-18"
                        />
                        <span className="career-hiring-flow__input-slot-suffix" aria-hidden="true">
                          LPA
                        </span>
                      </div>
                    </FormField>
                    <FormField label="How to apply?">
                      <input
                        className="input"
                        value={hiringForm.applyMethod}
                        onChange={(e) => setHiringForm((prev) => ({ ...prev, applyMethod: e.target.value }))}
                        placeholder="Email / Application link / Message"
                      />
                    </FormField>
                    <FormField label="Link to Job Description" className="career-hiring-flow__field--wide">
                      <input
                        className="input"
                        type="text"
                        inputMode="url"
                        autoComplete="url"
                        value={hiringForm.jdLink}
                        onChange={(e) => setHiringForm((prev) => ({ ...prev, jdLink: e.target.value }))}
                        placeholder="https://…"
                      />
                    </FormField>
                    <FormField
                      label="Role summary"
                      required
                      error={hiringErrorField === "summary" ? hiringError : undefined}
                      className="career-hiring-flow__field--wide"
                    >
                      <textarea
                        className="input input--textarea"
                        rows={4}
                        value={hiringForm.summary}
                        onChange={(e) => setHiringForm((prev) => ({ ...prev, summary: e.target.value }))}
                        placeholder="Work on scalable backend systems that power millions of transactions every day."
                      />
                    </FormField>
                  </div>
                  <PostAudienceField value={audience} onChange={setAudience} onStateChange={setAudienceState} />
                  <FormActions primary={{ label: "Preview", onClick: goToPreview }} />
                </>
              ) : null}

              {hiringStep === "preview" ? (
                <>
                  <div className="career-hiring-flow__preview-stack">
                    <article
                      ref={previewPanelRef}
                      tabIndex={-1}
                      className="career-hiring-flow__preview ds-surface-card"
                      aria-label="Structured bulletin preview"
                    >
                      {bulletinFromForm.parsed ? (
                        <>
                          <p className="career-hiring-flow__preview-title">{bulletinFromForm.parsed.title}</p>
                          {previewCompanyLocationLine ? (
                            <p className="career-hiring-flow__preview-meta">{previewCompanyLocationLine}</p>
                          ) : null}
                          {previewRoleSummaryCopy ? (
                            <p className="career-hiring-flow__preview-copy">{previewRoleSummaryCopy}</p>
                          ) : null}
                          {cardSections?.jdUrl ? (
                            <>
                              <p className="career-hiring-flow__preview-section-title">Role link</p>
                              <p className="career-hiring-flow__preview-note">
                                <a href={cardSections.jdUrl}>{cardSections.jdUrl}</a>
                              </p>
                            </>
                          ) : null}
                          {previewCareerChips.length > 0 ? (
                            <div className="career-hiring-flow__preview-chips">
                              {previewCareerChips.map((label, idx) => (
                                <span key={`${label}-${idx}`}>{label}</span>
                              ))}
                            </div>
                          ) : null}
                          {cardSections?.applySteps ? (
                            <>
                              <p className="career-hiring-flow__preview-section-title">How to apply</p>
                              <p className="career-hiring-flow__preview-copy">{cardSections.applySteps}</p>
                            </>
                          ) : null}
                        </>
                      ) : (
                        <p className="career-hiring-flow__preview-copy">
                          {bulletinFromForm.content ||
                            "Unable to build preview — go back and check required fields."}
                        </p>
                      )}
                      <PostAudienceLabel label={audienceState.label} />
                    </article>
                  </div>
                </>
              ) : null}

              {hiringError && hiringErrorField === null ? (
                <p className="career-hiring-flow__error" role="alert">
                  {hiringError}
                </p>
              ) : null}

              {hiringStep === "preview" ? (
                <>
                  <FormActions
                    secondary={{ label: "Back", onClick: goBackToCompose }}
                    primary={{ label: submitting ? "Publishing…" : "Publish role", disabled: submitting, onClick: () => void publishHiringPost() }}
                  />
                  <p className="career-hiring-flow__publish-note">Your role will go live instantly.</p>
                </>
              ) : null}
            </div>
          </div>
      </CareerIntentFlowChrome>
    );
  }
);
