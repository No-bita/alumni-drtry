import { useState } from "react";
import { api } from "../api/client";
import { Button } from "./Button";
import { Input } from "./Input";
import { IIM_NAMES, IIT_NAMES } from "../constants/institutes";
import { ACCESS_COPY } from "../lib/accessRequestCopy";

export type AccessRequestKind = "institute_email_issue" | "access_request";

type Props = {
  kind: AccessRequestKind;
  /** What they typed on the login screen. */
  initialEmail: string;
  onBack: () => void;
};

/**
 * Two storage-only forms for people the sign-in turns away. Nothing is approved or emailed:
 * the answers are saved and the person sees a plain "sent" line.
 */
export function AccessRequestForm({ kind, initialEmail, onBack }: Props) {
  const isIssue = kind === "institute_email_issue";
  const [instituteEmail, setInstituteEmail] = useState("");
  const [email, setEmail] = useState(isIssue ? "" : initialEmail);
  const [fullName, setFullName] = useState("");
  const [institute, setInstitute] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const canSend =
    !sending &&
    fullName.trim().length > 0 &&
    email.trim().length > 0 &&
    (isIssue ? instituteEmail.trim().length > 0 : institute.length > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setError(null);
    const common = {
      email: email.trim(),
      fullName: fullName.trim(),
      graduationYear: graduationYear.trim(),
      linkedinUrl: linkedinUrl.trim(),
    };
    const body = isIssue
      ? { kind, instituteEmail: instituteEmail.trim(), ...common }
      : { kind, institute, note: note.trim(), ...common };
    try {
      const res = await api.post<{ request: { id: string } }>("/v1/access-requests", body);
      if (res.error) {
        setError(res.error.message ?? "Could not send that. Try again");
        return;
      }
      setSent(true);
    } catch {
      setError("Could not send that. Try again");
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div role="status">
        <h2 className="section-headline auth-merged__card-title">{ACCESS_COPY.sentTitle}</h2>
        <p className="auth-merged__card-subtitle">{ACCESS_COPY.sentBody}</p>
        <Button type="button" variant="secondary" style={{ width: "100%", marginTop: 16 }} onClick={onBack}>
          {ACCESS_COPY.back}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} aria-label={isIssue ? ACCESS_COPY.consumerTitle : ACCESS_COPY.otherTitle}>
      <h2 className="section-headline auth-merged__card-title">
        {isIssue ? ACCESS_COPY.consumerTitle : ACCESS_COPY.otherTitle}
      </h2>
      <p className="auth-merged__card-subtitle">{isIssue ? ACCESS_COPY.consumerSubline : ACCESS_COPY.otherSubline}</p>
      {isIssue ? (
        <Input
          type="email"
          placeholder="Institute email"
          aria-label="Institute email"
          value={instituteEmail}
          onChange={(e) => setInstituteEmail(e.target.value)}
          required
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <Input
        type="email"
        placeholder={isIssue ? "Email we can reach you on" : "Email"}
        aria-label={isIssue ? "Email we can reach you on" : "Email"}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        autoComplete="email"
        style={{ marginBottom: 12 }}
      />
      <Input
        type="text"
        placeholder="Full name"
        aria-label="Full name"
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        required
        autoComplete="name"
        maxLength={120}
        style={{ marginBottom: 12 }}
      />
      {!isIssue ? (
        <div style={{ marginBottom: 12 }}>
          <select
            className="input"
            aria-label="Institute"
            value={institute}
            onChange={(e) => setInstitute(e.target.value)}
            required
          >
            <option value="">Institute</option>
            <optgroup label="IITs">
              {IIT_NAMES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
            <optgroup label="IIMs">
              {IIM_NAMES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
          </select>
        </div>
      ) : null}
      <Input
        type="text"
        inputMode="numeric"
        placeholder="Graduation year"
        aria-label="Graduation year"
        value={graduationYear}
        onChange={(e) => setGraduationYear(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
        style={{ marginBottom: 12 }}
      />
      <Input
        type="url"
        placeholder="LinkedIn profile URL"
        aria-label="LinkedIn profile URL"
        value={linkedinUrl}
        onChange={(e) => setLinkedinUrl(e.target.value)}
        maxLength={300}
        style={{ marginBottom: 12 }}
      />
      {!isIssue ? (
        <div style={{ marginBottom: 12 }}>
          <textarea
            className="input"
            placeholder="Anything we should know?"
            aria-label="Anything we should know?"
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      ) : null}
      {error ? <p className="auth-merged__error" role="alert">{error}</p> : null}
      <Button type="submit" variant="primary" style={{ width: "100%" }} disabled={!canSend}>
        {isIssue ? "Send" : "Send request"}
      </Button>
      <Button type="button" variant="secondary" style={{ width: "100%", marginTop: 10 }} onClick={onBack}>
        {ACCESS_COPY.back}
      </Button>
    </form>
  );
}
