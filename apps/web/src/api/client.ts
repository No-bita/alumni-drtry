import type { PostAudience } from "../lib/postAudience";
import { getApiRateLimit, rateLimitedFetch } from "../lib/apiRateLimit";
import type { NoteDetails } from "../lib/noteForm";
import { notifyAuthSessionExpired } from "../lib/authSessionExpiredBridge";
import type { OpenToPreferences } from "../lib/openToPreferences";
import type { ExperienceBand, JobFunction } from "../lib/jobFunctions";

/** Member-facing network failure text. Deployment details belong in docs, not in the UI. */
export const NETWORK_ERROR_MESSAGE = "We couldn't reach the server. Check your connection and try again in a moment.";

const rawApiBaseUrl = import.meta.env.VITE_API_URL?.trim() ?? "";
/**
 * Production uses same-origin `/v1/*` via hosting rewrites (see `vercel.json`) so
 * auth cookies remain first-party and survive browser third-party cookie restrictions.
 */
export const API_BASE_URL = import.meta.env.PROD ? "" : rawApiBaseUrl;
const API_BASE = API_BASE_URL;

export type ApiError = { code: string; message?: string };

/** Admin "view as member": the only writes allowed while viewing end it or switch to another member. */
export const VIEW_AS_END_API_PATH = "/v1/admin/view-as/end";
export const VIEW_AS_SWITCH_API_PATH = "/v1/admin/view-as/switch";
export const VIEW_AS_READ_ONLY_CODE = "VIEW_AS_READ_ONLY";
export const VIEW_AS_READ_ONLY_MESSAGE = "You're viewing as a member (read-only). Exit view-as to make changes.";

let viewAsReadOnly = false;

/**
 * Set from the session snapshot (GET /v1/me `viewAs`). While on, the browser does not send any write
 * (POST/PUT/PATCH/DELETE) except ending view-as or switching member: background beacons and "seen" markers stay quiet and
 * explicit actions get the same read-only error the API would return. The API enforces it regardless.
 */
export function setViewAsReadOnly(on: boolean): void {
  viewAsReadOnly = on;
}

export function isViewAsReadOnly(): boolean {
  return viewAsReadOnly;
}

function blockedByViewAs(method: string | undefined, path: string): boolean {
  const m = (method ?? "GET").toUpperCase();
  if (!viewAsReadOnly || m === "GET" || m === "HEAD") return false;
  const p = path.split("?")[0];
  return p !== VIEW_AS_END_API_PATH && !(m === "POST" && p === VIEW_AS_SWITCH_API_PATH);
}

const viewAsReadOnlyError = (): ApiError => ({ code: VIEW_AS_READ_ONLY_CODE, message: VIEW_AS_READ_ONLY_MESSAGE });

async function request<T>(
  path: string,
  options: RequestInit & { manualRetry?: boolean } = {}
): Promise<{ data?: T; error?: ApiError; retryAfterSeconds?: number; aborted?: boolean; status?: number }> {
  const url = `${API_BASE}${path}`;
  if (blockedByViewAs(options.method, path)) {
    return { error: viewAsReadOnlyError(), status: 403 };
  }
  const { signal, headers: optHeaders, manualRetry, ...rest } = options;
  const headers: Record<string, string> = { ...(optHeaders as Record<string, string>) };
  // Fastify rejects `Content-Type: application/json` when there is no JSON body (e.g. GET).
  const jsonBody = typeof rest.body === "string" && rest.body.length > 0;
  if (jsonBody && !headers["Content-Type"] && !headers["content-type"]) {
    headers["Content-Type"] = "application/json";
  }
  let res: Response;
  try {
    res = await rateLimitedFetch(url, {
      ...rest,
      credentials: "include",
      headers,
      signal,
    }, manualRetry);
  } catch (err: unknown) {
    if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
      return { aborted: true };
    }
    return {
      error: {
        code: "NETWORK_ERROR",
        message:
          NETWORK_ERROR_MESSAGE,
      },
    };
  }
  const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  if (!res.ok) {
    if (!getApiRateLimit().paused && res.status === 401 && body.code === "AUTH_UNAUTHORIZED") {
      notifyAuthSessionExpired();
    }
    const retryAfter = res.headers.get("retry-after");
    return {
      error: {
        code: body.code ?? "UNKNOWN",
        message: body.message ?? res.statusText,
      },
      retryAfterSeconds: retryAfter ? parseInt(retryAfter, 10) : undefined,
      status: res.status,
    };
  }
  return { data: body as T };
}

/** Options for `api.get`; pass `signal` from `AbortController` (e.g. `useEffect` cleanup) to cancel the fetch. */
export type ApiGetInit = Pick<RequestInit, "signal" | "headers"> & { manualRetry?: boolean };

export const api = {
  get: <T>(path: string, init?: ApiGetInit) => request<T>(path, { method: "GET", ...init }),
  post: <T>(path: string, body?: unknown, init?: Pick<RequestInit, "signal"> & { manualRetry?: boolean }) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined, ...init }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "DELETE", body: body ? JSON.stringify(body) : undefined }),
};

/** Multipart POST (e.g. PDF upload). Sends cookies; response body must be JSON. */
export async function apiPostForm<T>(path: string, form: FormData): Promise<{ data?: T; error?: ApiError }> {
  const url = `${API_BASE}${path}`;
  if (blockedByViewAs("POST", path)) {
    return { error: viewAsReadOnlyError() };
  }
  let res: Response;
  try {
    res = await rateLimitedFetch(url, { method: "POST", body: form, credentials: "include" });
  } catch {
    return {
      error: {
        code: "NETWORK_ERROR",
        message:
          NETWORK_ERROR_MESSAGE,
      },
    };
  }
  const body: unknown = await res.json().catch(() => ({}));
  const b = body as Record<string, unknown>;
  if (!res.ok) {
    if (!getApiRateLimit().paused && res.status === 401 && b.code === "AUTH_UNAUTHORIZED") {
      notifyAuthSessionExpired();
    }
    return {
      error: {
        code: typeof b.code === "string" ? b.code : "UNKNOWN",
        message: typeof b.message === "string" ? b.message : res.statusText
      }
    };
  }
  return { data: body as T };
}

/** GET /v1/me returns { person } — shape matches API SessionActor */
export type MePerson = {
  personId: string;
  institutionalEmail: string;
  role: "alumni" | "admin" | "super_admin";
  departmentCode: string | null;
  departmentName: string | null;
  joiningYear: number | null;
  isDemo?: boolean;
};

export function isSuperAdmin(person: Pick<MePerson, "role"> | undefined | null): boolean {
  return person?.role === "super_admin";
}

/** Active admin view-as session (GET /v1/me `viewAs`): `person` is then the member being viewed. */
export type ViewAsInfo = {
  sessionId: string;
  adminPersonId: string;
  targetPersonId: string;
  targetName: string | null;
  targetEmail: string;
  expiresAt: string;
  readOnly: true;
};

/** `canViewAs`: the signed-in admin themselves may use "view as member" (admin and on the server allowlist). */
export type Me = { person: MePerson; viewAs?: ViewAsInfo | null; canViewAs?: boolean };

/** GET /v1/me/profile returns { profile } */
export type MyProfileView = {
  id: string;
  fullName: string | null;
  institutionalEmail?: string;
  departmentCode: string | null;
  departmentName: string | null;
  /** Member-entered specification when departmentCode is "other"; never the email guess. */
  departmentOtherText: string | null;
  /** Review state of the typed other-department text. */
  departmentOtherStatus: "pending" | "approved" | "rejected";
  departmentOtherRejectionReason: string | null;
  parsedDepartmentCode: string | null;
  parsedDepartmentName: string | null;
  batchYear: number | null;
  parsedJoiningYear: number | null;
  degreeCode?: string | null;
  degreeName?: string | null;
  personalEmail?: string | null;
  mobilePhone?: string | null;
  residenceCountry?: string | null;
  residenceCity?: string | null;
  profileCompletedAt: string | null;
  /** Set when the full onboarding funnel (all steps) is finished. */
  onboardingCompletedAt: string | null;
  /** Successful OTP/magic-link logins; gates onboarding after cap (see onboardingEligibility). */
  appLoginCount: number;
  createdAt: string;
  updatedAt: string;
  /** Present on GET /v1/me/profile; used when gating onboarding if session `person` is stale. */
  role?: MePerson["role"];
  /** Open-to tags ("answer key"); raw JSON — parse with `parseOpenToPreferences`. */
  openToPreferences?: unknown;
  /** Job function (Tech, Product, …): who hiring requests reach. Missing on older API versions. */
  jobFunction?: JobFunction | null;
};

export type MeProfileResponse = { profile: MyProfileView };

/** GET /v1/me/occupations returns { occupations } */
export type MyOccupationView = {
  id: string;
  occupationTypeCode: string;
  roleTitle: string;
  isCurrent: boolean;
  /** Returned by the API; optional here so older fixtures stay valid. */
  organizationName?: string | null;
};
export type MeOccupationsResponse = { occupations: MyOccupationView[] };

/** GET /v1/search returns { results, pageInfo } */
export type SearchProfileView = {
  id: string;
  fullName: string;
  departmentCode: string | null;
  departmentName: string | null;
  parsedDepartmentCode: string | null;
  parsedDepartmentName: string | null;
  batchYear: number | null;
  parsedJoiningYear: number | null;
  degreeCode: string | null;
  degreeName: string | null;
  headlineRoleTitle: string | null;
  headlineOrganizationName: string | null;
  residenceCountry: string | null;
  residenceCity: string | null;
  /** The member's institute from their email domain, e.g. "IIT Bombay" (absent from older API versions). */
  institutionName?: string | null;
  matchReasons: string[];
};

export type SearchNormalizationMeta = {
  applied: boolean;
  batchFromQuery?: number;
  deptFromQuery?: string;
  companyFromQuery?: string;
  removedTokens?: string[];
};

export type SearchResult = {
  results: SearchProfileView[];
  pageInfo: { hasMore: boolean; nextCursor: string | null };
  wideningSummary?: string | null;
  messageKey?: string | null;
  searchSessionId?: string | null;
  normalization?: SearchNormalizationMeta | null;
};

/** GET /v1/directory/residence-cities — city/country pairs ordered by alumni count */
export type ResidenceCityAggregate = { city: string; country: string; count: number };
export type ResidenceCitiesResponse = { cities: ResidenceCityAggregate[] };

/** GET /v1/campus-monthly/current — latest digest metadata (PDF bytes via /v1/campus-monthly/current/pdf) */
export type CampusMonthlyIssueDto = { issueMonth: string; headingLabel: string };
export type CampusMonthlyCurrentResponse = { issue: CampusMonthlyIssueDto | null };
export type CampusMonthlyUploadResponse = { issue: CampusMonthlyIssueDto | null };

/** GET /v1/contact-requests/inbox — pending requests where viewer is recipient */
export type ContactRequestInboxItem = {
  id: string;
  senderPersonId: string;
  senderFullName: string | null;
  senderDepartmentCode: string | null;
  /** Sender's institute and class year (for "IIT Bombay · Class of 2022"). */
  senderInstitutionName?: string | null;
  senderBatchYear?: number | null;
  message: string;
  details?: NoteDetails | null;
  createdAt: string;
};

export type ContactRequestsInboxResponse = { requests: ContactRequestInboxItem[] };

/** POST /v1/connection-threads */
export type CreateConnectionThreadResponse = { threadId: string; reusedThread: boolean };

/** GET /v1/connection-threads */
export type ConnectionThreadListItem = {
  id: string;
  initiatorPersonId: string;
  recipientPersonId: string;
  status: string;
  kind: "general" | "referral";
  updatedAt: string;
  counterpartyPersonId: string;
  counterpartyFullName: string | null;
  counterpartyDepartmentCode?: string | null;
  counterpartyBatchYear?: number | null;
  lastMessageBody: string;
  lastMessageAuthorPersonId: string;
  lastMessageCreatedAt: string;
};

export type ConnectionThreadsListResponse = { threads: ConnectionThreadListItem[] };

export type AvailableDisclosureOption = {
  kind: "institutional_email" | "personal_email" | "mobile_phone" | "profile_link";
  label: string;
  profileLinkId?: string;
};

/** Inline on thread messages */
export type ConnectionThreadMessageReplyTo = {
  messageId: string;
  authorPersonId: string;
  body: string;
};

/** GET /v1/connection-threads/:id */
export type ConnectionThreadDetailResponse = {
  thread: {
    id: string;
    initiatorPersonId: string;
    recipientPersonId: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  };
  kind: "general" | "referral";
  counterpartyPersonId: string;
  counterpartyFullName: string | null;
  counterpartyDepartmentCode?: string | null;
  counterpartyDepartmentName?: string | null;
  counterpartyBatchYear?: number | null;
  messages: {
    id: string;
    authorPersonId: string;
    body: string;
    createdAt: string;
    editedAt: string | null;
    replyTo: ConnectionThreadMessageReplyTo | null;
    authorIsDemo?: boolean;
  }[];
  disclosures: {
    id: string;
    personId: string;
    kind: string;
    profileLinkId: string | null;
    disclosedValue: string;
    createdAt: string;
  }[];
  messageCount: number;
  showShareNudge: boolean;
  showOfflineContactPrompt: boolean;
  messagesDeletionWarning: string | null;
  referralReplyCount: number;
  availableDisclosures: AvailableDisclosureOption[];
};

/** GET /v1/notifications — aggregated in-app activity */
export type NotificationItem =
  | {
      kind: "contact_request_received";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      contactRequestId: string;
      senderPersonId: string;
      senderFullName: string | null;
      message: string;
      /** Note form fields (null on notes sent before the form). */
      details?: NoteDetails | null;
      /** Where the note came from (e.g. "cities") and its category, for copy. */
      source?: string | null;
      sourceCategory?: string | null;
    }
  | {
      /** Cities: a local offered to help the newcomer (in-app only). */
      kind: "city_help_offer_received";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      offerId: string;
      offererPersonId: string;
      offererFullName: string | null;
      kinds: Array<"areas" | "commute" | "coffee" | "intros">;
      cityName: string;
    }
  | {
      kind: "contact_request_resolved";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      contactRequestId: string;
      outcome: "accepted" | "declined";
      recipientPersonId: string;
      recipientFullName: string | null;
      /** "referral_request" / "hiring_request" when Alma Mater found this person for you. */
      source?: string | null;
    }
  | {
      /** Alma Mater asked you on someone's behalf (Accept / Decline). */
      kind: "broker_ask_received";
      id: string;
      occurredAt: string;
      unseen: boolean;
      askId: string;
      requestKind: "referral" | "hiring";
      askerPersonId: string;
      askerFullName: string | null;
      company: string;
      roleTitle: string | null;
    }
  | {
      /** Someone said yes to your request: you're connected and can message them (no contact is shared). */
      kind: "broker_request_connected";
      id: string;
      occurredAt: string;
      unseen: boolean;
      requestId: string;
      requestKind: "referral" | "hiring";
      company: string;
      roleTitle: string | null;
      helperPersonId: string;
      helperFullName: string | null;
    }
  | {
      /** A new message in a request's conversation; unseen until you read it (or mark all as seen). */
      kind: "broker_message_received";
      id: string;
      occurredAt: string;
      unseen: boolean;
      requestId: string;
      requestKind: "referral" | "hiring" | "startups" | "general";
      /** Brokered requests. */
      company: string | null;
      /** Shown requests (Build a business, Something else): the asker's headline. */
      title?: string | null;
      /** Set when you are the asker: whose conversation it is (a shown request can have several). */
      withPersonId?: string | null;
      counterpartPersonId: string;
      counterpartFullName: string | null;
      lastMessagePreview: string;
      unreadCount: number;
    }
  | {
      /** Your request closed after 2 days with no one available. */
      kind: "broker_request_expired";
      id: string;
      occurredAt: string;
      unseen: boolean;
      requestId: string;
      requestKind: "referral" | "hiring";
      company: string;
      askedCount: number;
    }
  | {
      kind: "bulletin_response";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      responseId: string;
      intentcastId: string;
      postPreview: string;
      responderPersonId: string;
      responderFullName: string;
      responseMessage: string;
    }
  | {
      kind: "connection_thread_reply";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      threadId: string;
      counterpartyPersonId: string;
      counterpartyFullName: string | null;
      lastMessagePreview: string;
    }
  | {
      /** Admin announcement sent in-app: title, plain-text message, optional page inside the app. */
      kind: "announcement";
      id: string;
      occurredAt: string;
      /** True when newer than the person's seen watermark (drives emphasis + badge count). */
      unseen: boolean;
      announcementId: string;
      title: string;
      body: string;
      /** Path inside the web app, e.g. "/notifications" (router-relative), or null. */
      linkPath: string | null;
    };

export type NotificationsResponse = { items: NotificationItem[] };

/** GET /v1/notifications/summary — badge counts */
export type NotificationsSummaryResponse = { count: number; unseenCount: number };

/** GET /v1/intentcasts */
export type IntentcastFeedItem = {
  /** Home Wall ranking metadata, never an audience override. */
  wallPinnedAt?: string | null;
  id: string;
  authorPersonId: string;
  authorFullName: string;
  /** Institution display name from the allowed-domain directory (null when unlisted). */
  authorInstitutionName?: string | null;
  authorDepartmentCode: string | null;
  authorDepartmentName: string | null;
  /** Graduation / cohort year for short bylines (e.g. ’24). */
  authorBatchYear?: number | null;
  /** Current occupation (from feed join); used for author hover tooltips. */
  authorCurrentRoleTitle?: string | null;
  authorCurrentOrganizationName?: string | null;
  category: "hiring" | "mentorship" | "collaboration" | "guidance";
  /** Ask / Offer / Invitation: the author's own statement (null on posts that predate the choice). */
  kind?: "ask" | "offer" | "invitation" | null;
  content: string;
  status: string;
  expiresAt: string;
  closedAt: string | null;
  createdAt: string;
  editableUntil: string;
  /** Set when the author removed the post from the public bulletin; others no longer see it. */
  authorSoftDeletedAt?: string | null;
  /** After this time the row and replies are permanently deleted server-side (default ~7 days after author removal). */
  authorDeletePurgeAt?: string | null;
  responseCount: number;
  /** True when the signed-in user has already replied (at most one reply per post). */
  viewerHasResponded: boolean;
  /** Author is demo/test alumni (`is_test_user` or batchdemo/platformdemo email prefixes). */
  authorIsDemo?: boolean;
  /** Who can see it; null or missing = Everyone. Fixed once posted. */
  audience?: PostAudience;
  /** Hiring posts from the Wall composer: the tapped answers (null on older posts). */
  hiring?: HiringFields | null;
};

/** A hiring post's answers; the card header is built from them (there is no heading). */
export type HiringFields = {
  jobFunction: JobFunction;
  roleTitle: string | null;
  experience: ExperienceBand;
  location: string | null;
  company: string | null;
  respondVia: "reachout" | "link";
  applyUrl: string | null;
};

/** GET /v1/intentcasts/:id/responses (author only) */
export type IntentcastResponseItem = {
  id: string;
  intentcastId: string;
  responderPersonId: string;
  responderFullName: string;
  responderDepartmentCode: string | null;
  responderDepartmentName: string | null;
  message: string;
  createdAt: string;
  responderIsDemo?: boolean;
};

export type IntentcastFeedResponse = {
  intentcasts: IntentcastFeedItem[];
  pageInfo: { hasMore: boolean; nextOffset: number | null };
};

/** GET /v1/intentcasts/me/received-responses — replies on the signed-in user’s bulletin posts */
export type ReceivedBulletinReplyFeedItem = {
  responseId: string;
  responseCreatedAt: string;
  responseMessage: string;
  intentcastId: string;
  intentcastContent: string;
  responderPersonId: string;
  responderFullName: string;
  responderDepartmentCode: string | null;
  responderBatchYear: number | null;
  responderIsDemo?: boolean;
};

export type ReceivedBulletinRepliesFeedResponse = {
  responses: ReceivedBulletinReplyFeedItem[];
  totalCount: number;
  pageInfo: { hasMore: boolean; nextOffset: number | null };
};

/** GET /v1/intentcasts/:id — one card if the viewer may see it */
export type IntentcastSingleResponse = { intentcast: IntentcastFeedItem };

/** GET /v1/profiles/:id returns { profile, occupations, links, areas } */
export type PublicProfileView = {
  id: string;
  fullName: string;
  departmentCode: string | null;
  departmentName: string | null;
  /** Member-entered specification when departmentCode is "other"; null publicly until approved. */
  departmentOtherText: string | null;
  /** Review state; present only on the owner's own view. */
  departmentOtherStatus: "pending" | "approved" | "rejected" | null;
  /** Rejection feedback; present only on the owner's own view. */
  departmentOtherRejectionReason?: string | null;
  degreeCode?: string | null;
  degreeName?: string | null;
  batchYear: number | null;
  parsedJoiningYear: number | null;
  residenceCountry: string | null;
  residenceCity: string | null;
  openToPreferences?: OpenToPreferences | null;
  /** The member's institute from their email domain, e.g. "IIT Bombay" (absent from older API versions). */
  institutionName?: string | null;
};

export type { OpenToPreferences };

export type OccupationView = {
  id: string;
  occupationTypeCode: string;
  occupationTypeName: string;
  organizationId: string | null;
  organizationName: string | null;
  roleTitle: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
};

export type ProfileLinkView = {
  id: string;
  platform: string;
  url: string;
  label: string | null;
};

export type MeLinksResponse = { links: ProfileLinkView[] };

export type ProfileResponse = {
  profile: PublicProfileView;
  occupations: OccupationView[];
  links: ProfileLinkView[];
  /** Areas of experience, in the member's order (absent from older API versions). */
  areas?: string[];
  /** The viewer's latest reachout to this member; null on your own profile or when there's none. */
  yourNote?: "pending" | "accepted" | "declined" | null;
};

/** PUT /v1/me/areas returns the list as stored. */
export type MeAreasResponse = { areas: string[] };

/** GET /v1/admin/metrics */
export type AdminMetricsResponse = {
  metrics: {
    totalPeople: number;
    profileCompletedCount: number;
    searchableCount: number;
    searchVolume: number;
    directoryMix: {
      betaProfiles: number;
      demoProfiles: number;
      adminProfiles: number;
      testProfiles: number;
      betaProfilesCompleted: number;
      betaProfilesSearchable: number;
    };
    betaAuthFunnel: {
      attempts: number;
      successes: number;
      failures: number;
      rateLimited: number;
      attempts24h: number;
      successes24h: number;
      failures24h: number;
      rateLimited24h: number;
    };
    betaUsage: {
      searchExecuted24h: number;
      profileViewed24h: number;
      profileClicked24h: number;
      onboardingStarted24h: number;
      onboardingCompleted24h: number;
      searchZeroResults24h: number;
      threadCreated24h: number;
      threadMessageSent24h: number;
      intentcastPosted24h: number;
      intentcastResponded24h: number;
    };
    betaFunnel24h: {
      authSuccesses: number;
      onboardingStarted: number;
      onboardingCompleted: number;
      searchesExecuted: number;
      profilesClicked: number;
      highIntentActions: number;
    };
    betaKpis: {
      onboardingCompletionRate24h: number;
      discoveryCtr24h: number;
      connectionConversionRate24h: number;
      intentcastResponseRate24h: number;
      activeUsers24h: number;
      activeUsers7d: number;
      repeatUsers7d: number;
    };
  };
};

/** GET /v1/admin/allowed-admin-emails */
export type AdminAllowedEmail = {
  id: string;
  email: string;
  status: "active" | "revoked";
  notes: string | null;
  addedByPersonId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminAllowedEmailsResponse = {
  emails: AdminAllowedEmail[];
};

/** GET /v1/admin/beta/allowed-emails */
export type BetaAllowedEmailsResponse = {
  emails: AdminAllowedEmail[];
};
