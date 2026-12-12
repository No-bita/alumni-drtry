import type { Pool, PoolClient } from "pg";
import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import {
  EXPERIENCE_BAND_LABELS,
  JOB_FUNCTION_LABELS,
  experienceBandForBatchYear,
  type ExperienceBand,
  type JobFunction
} from "../lib/jobFunctions.js";
import { composeNoteMessage, NoteDetailsError, validateNoteDetails, type NoteInput, type ReferralDetails } from "../lib/noteDetails.js";
import { webAppUrl } from "../lib/webAppUrl.js";
import { isViewAsRequest } from "../lib/viewAsContext.js";
import {
  BrokerRepo,
  type AskerRequestView,
  type BrokeredKind,
  type BrokerRequestRow,
  type HelperAskView,
  type ShownKind,
  type ShownRequestView
} from "../repos/brokerRepo.js";
import { BrokerConversationRepo } from "../repos/brokerConversationRepo.js";
import { escapeRegexLiteral } from "../lib/matchIntent.js";
import type { BrokerEmailPayload, EmailSender } from "./emailSender.js";
import {
  BROKER_MESSAGE_RATE_WINDOW_MINUTES,
  BROKER_MESSAGES_PER_WINDOW,
  normalizeBrokerMessage
} from "./brokerConversationService.js";

/** How long a request stays open (approved: 2 days). */
export const BROKER_REQUEST_OPEN_HOURS = 48;
/** Most referral requests one member can have open at once. */
export const BROKER_OPEN_REFERRALS_MAX = 3;
/** Company suggestions for the referral search (shown only once the asker has typed). */
export const BROKER_COMPANIES_MAX = 20;
/** How long a shown request (Build a business, Something else) stays in Opportunities for you (approved: 7 days). */
export const BROKER_SHOWN_OPEN_DAYS = 7;
const LIST_LIMIT = 50;
const EXPIRE_BATCH = 500;

export const BROKER_WHATSAPP_SETTING = "broker_whatsapp";

/** Another way to put an ask in front of a helper (WhatsApp, behind the admin switch). */
export interface BrokerAskChannel {
  trySendBrokerAsk(input: {
    askId: string;
    helperPersonId: string;
    askerName: string;
    askerBatchYear: number | null;
    message: string;
  }): Promise<boolean>;
}

export interface CreateReferralRequestInput {
  jobFunction: JobFunction;
  /** The referral note form: role, company, job link, why you're a fit, optional résumé. */
  note: NoteInput;
}

/** Ask's "Ask them privately if they're interested" (no Wall post). Lengths are checked by the route. */
export interface PrivateHiringInput {
  jobFunction: JobFunction;
  experience: ExperienceBand;
  roleTitle: string | null;
  company: string | null;
  message: string;
}

/** Build a business / Something else: the asker's headline and details. Lengths are checked by the route. */
export interface ShownRequestInput {
  title: string;
  message: string;
}

/** Who a shown request would reach, told before sending ("We'll show this to N"). */
export interface ShownAudiencePreview {
  count: number;
  /** Something else: Ask can't tell what it's about yet; add a company, role or topic first. */
  needsDetail: boolean;
}

/** Ask's matcher, for Something else: everyone it qualifies for the text (no cap). */
export interface GeneralAudienceSource {
  audienceFor(
    text: string,
    viewer: { viewerPersonId: string; viewerIsDemo: boolean }
  ): Promise<{ intent: unknown; needsDetail: boolean; personIds: string[] }>;
}

export interface RespondResult {
  status: "connected" | "declined";
  /** Once connected: the request, whose conversation the two of them now share. No contact is shared. */
  requestId: string | null;
  askerName: string | null;
}

function firstName(full: string | null | undefined): string {
  return (full ?? "").trim().split(/\s+/)[0] || "there";
}

/** The text a shown request is matched on: its headline, then its details. */
function shownText(input: ShownRequestInput): string {
  return `${input.title.trim()}. ${input.message.trim()}`;
}

/** Area keys that appear in the text as whole words (case-insensitive). */
export function areasNamedInText(text: string, candidateKeys: readonly string[]): string[] {
  const lower = text.toLowerCase();
  return candidateKeys.filter((key) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegexLiteral(key)}($|[^\\p{L}\\p{N}])`, "u").test(lower));
}

function hiringHeadline(r: Pick<BrokerRequestRow, "role_title" | "job_function" | "experience_band" | "company">): string {
  const fn = JOB_FUNCTION_LABELS[r.job_function as JobFunction] ?? "Role";
  const role = r.role_title?.trim() || `${fn} role`;
  const exp = r.experience_band ? EXPERIENCE_BAND_LABELS[r.experience_band as ExperienceBand] : null;
  return [role, r.company, exp].filter(Boolean).join(" · ");
}

/** The one-line ask a helper reads (email, WhatsApp). */
export function helperAskLine(kind: BrokeredKind, askerName: string, r: Pick<BrokerRequestRow, "role_title" | "job_function" | "experience_band" | "company">): string {
  if (kind === "referral") {
    return `${askerName} is looking for a referral at ${r.company}${r.role_title ? ` for ${r.role_title}` : ""}. You're there now, so Alma Mater asked you.`;
  }
  return `${askerName} is hiring: ${hiringHeadline(r)}. Your profile matches, so Alma Mater asked whether you're interested.`;
}

/**
 * Brokered requests (approved): the member says what they need once; we ask every eligible alum on
 * their behalf, the first yes connects them (an accepted reachout), and everyone else asked is told
 * it's taken care of. Declines are never shown to the asker. Requests close after 2 days.
 */
export class BrokerService {
  private readonly repo: BrokerRepo;
  private channel: BrokerAskChannel | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly emailSender: EmailSender,
    /** Ask's matcher, for Something else (null: Something else can't be sent). */
    private readonly generalAudience: GeneralAudienceSource | null = null
  ) {
    this.repo = new BrokerRepo(pool);
  }

  /** Wire WhatsApp in after construction (it calls back into this service for button replies). */
  setAskChannel(channel: BrokerAskChannel | null): void {
    this.channel = channel;
  }

  /* ------------------------------ settings ------------------------------ */

  async whatsappEnabled(): Promise<boolean> {
    return (await this.repo.getSetting(BROKER_WHATSAPP_SETTING)) === true;
  }

  async setWhatsappEnabled(enabled: boolean, actorPersonId: string): Promise<boolean> {
    await this.repo.setSetting(BROKER_WHATSAPP_SETTING, enabled, actorPersonId);
    return enabled;
  }

  /* ------------------------------ asker side ------------------------------ */

  /** Company names for what the asker typed (nothing before they type; never alumni counts). */
  async referralCompanies(askerPersonId: string, askerIsDemo: boolean, query: string): Promise<string[]> {
    return this.repo.searchReferralCompanies(query, askerPersonId, askerIsDemo, BROKER_COMPANIES_MAX);
  }

  /** How many alumni would be asked for a referral at this company (told before sending). */
  async referralEligible(askerPersonId: string, askerIsDemo: boolean, company: string): Promise<{ company: string; count: number }> {
    const found = await this.repo.referralHelpers(company, askerPersonId, askerIsDemo);
    return { company: found.company ?? company.trim(), count: found.helperIds.length };
  }

  async hiringEligible(askerPersonId: string, askerIsDemo: boolean, jobFunction: JobFunction, band: ExperienceBand): Promise<{ count: number }> {
    return { count: (await this.repo.hiringHelpers(jobFunction, band, askerPersonId, askerIsDemo)).length };
  }

  async createReferralRequest(askerPersonId: string, askerIsDemo: boolean, input: CreateReferralRequestInput): Promise<AskerRequestView> {
    let details: ReferralDetails;
    try {
      const d = validateNoteDetails({ ...input.note, purpose: "referral" });
      if (d.purpose !== "referral") throw new NoteDetailsError("CONTACT_REQUEST_PURPOSE_REQUIRED", "This is a referral request.");
      details = d;
    } catch (err) {
      if (err instanceof NoteDetailsError) throw new AppError(400, err.code, err.message);
      throw err;
    }

    const open = await this.repo.openReferralRequests(askerPersonId);
    if (open.some((r) => r.company.toLowerCase() === details.company.toLowerCase())) {
      throw new AppError(409, "BROKER_DUPLICATE_OPEN", `You already have a referral request open for ${details.company}.`);
    }
    if (open.length >= BROKER_OPEN_REFERRALS_MAX) {
      throw new AppError(429, "BROKER_TOO_MANY_OPEN", `You have ${BROKER_OPEN_REFERRALS_MAX} referral requests open. Send more once they close.`);
    }

    const found = await this.repo.referralHelpers(details.company, askerPersonId, askerIsDemo);
    if (found.helperIds.length === 0) {
      throw new AppError(422, "BROKER_NO_ALUMNI", `No alumni at ${details.company} on Alma Mater yet.`);
    }
    const asker = await this.repo.person(askerPersonId);
    if (!asker) throw new AppError(404, "PROFILE_NOT_FOUND", "Profile not found.");
    const company = found.company ?? details.company;
    const created = await this.inTransaction((repo) =>
      repo.createWithAsks({
        kind: "referral",
        askerPersonId,
        intentcastId: null,
        company,
        jobFunction: input.jobFunction,
        experienceBand: experienceBandForBatchYear(asker.batch_year),
        roleTitle: details.role,
        jobUrl: details.jobUrl,
        message: composeNoteMessage({ ...details, company }),
        details: { ...details, company },
        expiresAt: new Date(Date.now() + BROKER_REQUEST_OPEN_HOURS * 3_600_000),
        helperIds: found.helperIds
      })
    );
    await this.deliver(created.request, created.asks, asker);
    return this.requestView(askerPersonId, created.request.id);
  }

  /**
   * Hiring (Career help → Hiring, or Ask's hiring choices): ask matching alumni privately. There is
   * no Wall post any more (approved).
   * No cap on how many are open; just not two open for the same function and experience level.
   */
  async createPrivateHiringRequest(askerPersonId: string, askerIsDemo: boolean, input: PrivateHiringInput): Promise<AskerRequestView> {
    const roleTitle = input.roleTitle?.replace(/\s+/g, " ").trim() || null;
    const message = input.message.trim();
    const open = await this.repo.openPrivateHiringRequests(askerPersonId);
    if (open.some((r) => r.job_function === input.jobFunction && r.experience_band === input.experience)) {
      throw new AppError(
        409,
        "BROKER_DUPLICATE_OPEN",
        `You already have a private ask open for ${JOB_FUNCTION_LABELS[input.jobFunction]} · ${EXPERIENCE_BAND_LABELS[input.experience]}.`
      );
    }
    const helperIds = await this.repo.hiringHelpers(input.jobFunction, input.experience, askerPersonId, askerIsDemo);
    if (helperIds.length === 0) {
      throw new AppError(
        422,
        "BROKER_NO_MATCHES",
        `No alumni match ${JOB_FUNCTION_LABELS[input.jobFunction]} · ${EXPERIENCE_BAND_LABELS[input.experience]} yet.`
      );
    }
    const asker = await this.repo.person(askerPersonId);
    if (!asker) throw new AppError(404, "PROFILE_NOT_FOUND", "Profile not found.");
    const company = input.company?.replace(/\s+/g, " ").trim() || "their company";
    const created = await this.inTransaction((repo) =>
      repo.createWithAsks({
        kind: "hiring",
        askerPersonId,
        intentcastId: null,
        company,
        jobFunction: input.jobFunction,
        experienceBand: input.experience,
        roleTitle,
        jobUrl: null,
        message,
        details: null,
        expiresAt: new Date(Date.now() + BROKER_REQUEST_OPEN_HOURS * 3_600_000),
        helperIds
      })
    );
    await this.deliver(created.request, created.asks, asker);
    return this.requestView(askerPersonId, created.request.id);
  }

  /* ------------------------------ shown requests ------------------------------ */

  /** Who a shown request reaches: Build a business by profile signals, Something else by Ask's matcher. */
  private async shownAudience(kind: ShownKind, askerPersonId: string, askerIsDemo: boolean, input: ShownRequestInput): Promise<{ ids: string[]; needsDetail: boolean; targeting: unknown }> {
    const text = shownText(input);
    if (kind === "startups") {
      const areas = areasNamedInText(text, await this.repo.areaKeysInText(text));
      const ids = await this.repo.startupsAudience(areas, askerPersonId, askerIsDemo);
      return { ids, needsDetail: false, targeting: { rule: "startups", openTo: ["advising", "collaboration"], founders: true, areas } };
    }
    if (!this.generalAudience) throw new AppError(503, "BROKER_AUDIENCE_UNAVAILABLE", "This can't be sent right now. Try again later.");
    const found = await this.generalAudience.audienceFor(text, { viewerPersonId: askerPersonId, viewerIsDemo: askerIsDemo });
    return { ids: found.personIds, needsDetail: found.needsDetail, targeting: { rule: "ask_match", intent: found.intent } };
  }

  /** Told before sending: "We'll show this to N", or that Ask needs a company, role or topic. */
  async shownAudiencePreview(kind: ShownKind, askerPersonId: string, askerIsDemo: boolean, input: ShownRequestInput): Promise<ShownAudiencePreview> {
    const found = await this.shownAudience(kind, askerPersonId, askerIsDemo, input);
    return { count: found.ids.length, needsDetail: found.needsDetail };
  }

  /**
   * Build a business / Something else: shown in the targeted alumni's Opportunities for you for 7 days
   * (or until the asker closes it). Refused when nobody matches, so nothing is sent to no one.
   */
  async createShownRequest(kind: ShownKind, askerPersonId: string, askerIsDemo: boolean, input: ShownRequestInput): Promise<AskerRequestView> {
    const title = input.title.replace(/\s+/g, " ").trim();
    const message = input.message.trim();
    const found = await this.shownAudience(kind, askerPersonId, askerIsDemo, { title, message });
    if (found.needsDetail) {
      throw new AppError(422, "BROKER_NEEDS_DETAIL", "Add a company, role or topic so we know who to show this to.");
    }
    if (found.ids.length === 0) {
      throw new AppError(422, "BROKER_NO_MATCHES", "No alumni on Alma Mater match this yet, so it wasn't sent.");
    }
    const request = await this.inTransaction((repo) =>
      repo.createShown({
        kind,
        askerPersonId,
        title,
        message,
        targeting: found.targeting,
        expiresAt: new Date(Date.now() + BROKER_SHOWN_OPEN_DAYS * 86_400_000),
        audienceIds: found.ids
      })
    );
    return this.requestView(askerPersonId, request.id);
  }

  /** The viewer's Opportunities for you: open shown requests targeted at them. */
  async opportunitiesFor(personId: string): Promise<ShownRequestView[]> {
    await this.expireDue();
    return this.repo.shownForViewer(personId, LIST_LIMIT);
  }

  /**
   * "I can help" with a first message: opens a private conversation between this helper and the asker,
   * tied to the request, with the message in it. Several helpers can respond, each in their own
   * conversation. The shipped conversation limits apply (length, and the per-sender rate limit).
   */
  async offerHelp(helperPersonId: string, requestId: string, rawMessage: unknown): Promise<{ requestId: string }> {
    const body = normalizeBrokerMessage(rawMessage);
    await this.expireDue();
    await this.inTransaction(async (repo, client) => {
      const req = await repo.shownRequestForHelp(requestId, helperPersonId, true);
      if (!req || !req.in_audience || req.asker_person_id === helperPersonId) {
        throw new AppError(404, "BROKER_REQUEST_NOT_FOUND", "Request not found.");
      }
      if (req.status !== "open" || req.expires_at.getTime() <= Date.now()) {
        throw new AppError(409, "BROKER_REQUEST_CLOSED", "This request has closed.");
      }
      if (req.already_responded) {
        throw new AppError(409, "BROKER_ALREADY_OFFERED", "You've already offered help. Continue in your conversation.");
      }
      const conversations = new BrokerConversationRepo(client);
      const windowMs = BROKER_MESSAGE_RATE_WINDOW_MINUTES * 60_000;
      const sent = await conversations.sentSince(helperPersonId, new Date(Date.now() - windowMs));
      if (sent.count >= BROKER_MESSAGES_PER_WINDOW) {
        const retryAfter = sent.oldest ? Math.max(1, Math.ceil((sent.oldest.getTime() + windowMs - Date.now()) / 1000)) : 60;
        throw new AppError(429, "BROKER_MESSAGE_RATE_LIMITED", "You're sending messages quickly. Try again in a few minutes.", true, retryAfter);
      }
      if (!(await repo.insertResponse(requestId, helperPersonId))) {
        throw new AppError(409, "BROKER_ALREADY_OFFERED", "You've already offered help. Continue in your conversation.");
      }
      const threadId = await conversations.create(requestId, req.asker_person_id, helperPersonId);
      await conversations.addMessage(threadId, helperPersonId, body);
      await conversations.markRead(threadId, helperPersonId);
    });
    return { requestId };
  }

  /** The asker closes their shown request: it leaves everyone's Opportunities; conversations stay. */
  async closeShownRequest(askerPersonId: string, requestId: string): Promise<AskerRequestView> {
    if (!(await this.repo.closeShown(requestId, askerPersonId))) {
      const r = await this.repo.request(requestId);
      if (!r || r.asker_person_id !== askerPersonId || r.delivery_mode !== "shown") {
        throw new AppError(404, "BROKER_REQUEST_NOT_FOUND", "Request not found.");
      }
      throw new AppError(409, "BROKER_REQUEST_CLOSED", "This request has already closed.");
    }
    return this.requestView(askerPersonId, requestId);
  }

  async listMine(askerPersonId: string): Promise<AskerRequestView[]> {
    await this.expireDue();
    return this.repo.listForAsker(askerPersonId, LIST_LIMIT);
  }

  private async requestView(askerPersonId: string, requestId: string): Promise<AskerRequestView> {
    const mine = await this.repo.listForAsker(askerPersonId, LIST_LIMIT);
    const view = mine.find((r) => r.id === requestId);
    if (!view) throw new AppError(500, "BROKER_CREATE_FAILED", "Could not load the request.");
    return view;
  }

  /* ------------------------------ helper side ------------------------------ */

  async listForHelper(helperPersonId: string): Promise<HelperAskView[]> {
    await this.expireDue();
    return this.repo.listForHelper(helperPersonId, LIST_LIMIT);
  }

  /** The helper opened the ask in the app. The asker hears the first time anyone sees it. */
  async markSeen(helperPersonId: string, askId: string): Promise<void> {
    const { firstForRequest } = await this.repo.markSeen(askId, helperPersonId);
    if (!firstForRequest) return;
    const asker = await this.repo.person(firstForRequest.asker_person_id);
    if (!asker) return;
    await this.email({
      to: asker.institutional_email,
      event: "asker_seen",
      subject: "Someone has seen your request",
      greetingName: firstName(asker.full_name),
      paragraphs: [
        firstForRequest.kind === "referral"
          ? `An alum at ${firstForRequest.company} has seen your referral request. We'll tell you as soon as someone says yes.`
          : `A matching alum has seen your hiring post. We'll tell you as soon as someone is interested.`
      ],
      ctaLabel: "See your request",
      ctaUrl: `${webAppUrl()}/notifications`
    });
  }

  /**
   * "Yes" or "Not this time". The first yes connects: a private conversation between the asker and the
   * helper, tied to the request (no contact is shared). Asks answered after that are told it's taken care of.
   */
  async respond(helperPersonId: string, askId: string, action: "accept" | "decline"): Promise<RespondResult> {
    await this.expireDue();
    const outcome = await this.inTransaction(async (repo, client) => {
      const ask = await repo.askForResponse(askId, true);
      if (!ask || ask.helper_person_id !== helperPersonId) {
        throw new AppError(404, "BROKER_ASK_NOT_FOUND", "Request not found.");
      }
      if (ask.ask_status === "withdrawn" || ask.request_status !== "open" || ask.expires_at.getTime() <= Date.now()) {
        throw ask.request_status === "connected"
          ? new AppError(409, "BROKER_ALREADY_HELPED", "Someone already helped with this one. Thank you!")
          : new AppError(409, "BROKER_REQUEST_CLOSED", "This request has closed.");
      }
      if (ask.ask_status !== "asked") {
        throw new AppError(409, "BROKER_ALREADY_ANSWERED", "You've already answered this request.");
      }
      if (action === "decline") {
        await repo.setAskAnswer(askId, "declined");
        return { status: "declined" as const };
      }
      const request = (await repo.request(ask.request_id))!;
      const [asker, helper] = await Promise.all([repo.person(request.asker_person_id), repo.person(helperPersonId)]);
      if (!asker || !helper) throw new AppError(404, "BROKER_ASK_NOT_FOUND", "Request not found.");
      if (request.delivery_mode !== "brokered") throw new AppError(404, "BROKER_ASK_NOT_FOUND", "Request not found.");
      await repo.setAskAnswer(askId, "accepted");
      const contactRequestId = await repo.insertAcceptedReachout({
        askerPersonId: asker.id,
        helperPersonId: helper.id,
        helperInstitutionalEmail: helper.institutional_email,
        message: request.message,
        details: request.details,
        source: request.kind === "referral" ? "referral_request" : "hiring_request",
        sourceCategory: request.kind === "referral" ? "referral" : "hiring"
      });
      if (!(await repo.markConnected(request.id, contactRequestId))) {
        throw new AppError(409, "BROKER_ALREADY_HELPED", "Someone already helped with this one. Thank you!");
      }
      await repo.withdrawOthers(request.id, askId);
      await new BrokerConversationRepo(client).create(request.id, asker.id, helper.id);
      return { status: "connected" as const, request, asker, helper };
    });

    if (outcome.status === "declined") return { status: "declined", requestId: null, askerName: null };

    const { request, asker, helper } = outcome;
    const conversationUrl = `${webAppUrl()}/requests/${request.id}/conversation`;
    const helperName = helper.full_name?.trim() || "An alum";
    const askerName = asker.full_name?.trim() || "The member";
    await this.email({
      to: asker.institutional_email,
      event: "asker_connected",
      subject: request.kind === "referral" ? `${helperName} can refer you at ${request.company}` : `${helperName} is interested in your role`,
      greetingName: firstName(asker.full_name),
      paragraphs: [
        request.kind === "referral"
          ? `${helperName} at ${request.company} said yes to your referral request.`
          : `${helperName} said they're interested in your hiring post (${hiringHeadline(request)}).`,
        "Message them on Alma Mater. Contact details stay private unless one of you shares them."
      ],
      ctaLabel: "Open the conversation",
      ctaUrl: conversationUrl
    });
    await this.email({
      to: helper.institutional_email,
      event: "helper_connected",
      subject: `You're connected with ${askerName}`,
      greetingName: firstName(helper.full_name),
      paragraphs: [`Thanks for saying yes. We've told ${askerName}. Message each other on Alma Mater; contact details stay private unless one of you shares them.`],
      ctaLabel: "Open the conversation",
      ctaUrl: conversationUrl
    });
    return { status: "connected", requestId: request.id, askerName };
  }

  /* ------------------------------ closing ------------------------------ */

  /** Closes requests past their 2 days (nobody said yes) and tells each asker. Safe to run often. */
  async expireDue(): Promise<number> {
    // Admin viewing as a member (read-only): don't close requests or email askers from their reads; the hourly job does it.
    if (isViewAsRequest()) return 0;
    const closed = await this.repo.expireDue(EXPIRE_BATCH);
    if (closed.length === 0) return 0;
    // Shown requests simply run out (whoever offered help is already in a conversation): no email.
    const brokered = closed.filter((r) => r.delivery_mode === "brokered");
    const askers = new Map((await this.repo.people([...new Set(brokered.map((r) => r.asker_person_id))])).map((p) => [p.id, p]));
    for (const r of brokered) {
      const asker = askers.get(r.asker_person_id);
      if (!asker) continue;
      await this.email({
        to: asker.institutional_email,
        event: "asker_expired",
        subject: "No one was available this time",
        greetingName: firstName(asker.full_name),
        paragraphs: [
          r.kind === "referral"
            ? `We asked ${r.asked_count} alumni at ${r.company}, and no one was able to refer you in the last 2 days. That says nothing about you: people are busy. You could try a related company.`
            : `We asked ${r.asked_count} matching alumni about your role, and no one said they were interested in the last 2 days.`
        ],
        ctaLabel: "Open Alma Mater",
        ctaUrl: `${webAppUrl()}/notifications`
      });
    }
    return closed.length;
  }

  /* ------------------------------ delivery ------------------------------ */

  private async deliver(
    request: BrokerRequestRow,
    asks: Array<{ id: string; helper_person_id: string }>,
    asker: { id: string; full_name: string | null; institutional_email: string; batch_year: number | null }
  ): Promise<void> {
    const askerName = asker.full_name?.trim() || "An alum";
    const line = helperAskLine(request.kind as BrokeredKind, askerName, request);

    // WhatsApp only when an admin has turned it on (and the helper opted in to WhatsApp notes).
    if (this.channel && asks.length > 0 && (await this.whatsappEnabled())) {
      for (const ask of asks) {
        try {
          const sent = await this.channel.trySendBrokerAsk({
            askId: ask.id,
            helperPersonId: ask.helper_person_id,
            askerName,
            askerBatchYear: asker.batch_year,
            message: `${line}\n\n${request.message}`
          });
          if (sent) await this.repo.setDeliveryChannel(ask.id, "whatsapp");
        } catch (err) {
          console.error("[broker] WhatsApp ask failed (still in the app):", err);
        }
      }
    }

    if (env.BROKER_EMAILS_ENABLED) {
      const helpers = await this.repo.people(asks.map((a) => a.helper_person_id));
      for (const h of helpers) {
        await this.email({
          to: h.institutional_email,
          event: "helper_asked",
          subject: request.kind === "referral" ? `Can you refer ${firstName(askerName)} at ${request.company}?` : `${firstName(askerName)} is hiring: are you interested?`,
          greetingName: firstName(h.full_name),
          paragraphs: [line, "Say yes and we'll connect you. Not this time? No one is told."],
          ctaLabel: "Answer in Alma Mater",
          ctaUrl: `${webAppUrl()}/notifications`
        });
      }
    }
    await this.email({
      to: asker.institutional_email,
      event: "asker_sent",
      subject: "We've sent your request",
      greetingName: firstName(asker.full_name),
      paragraphs: [
        request.kind === "referral"
          ? `We've asked ${asks.length} alumni at ${request.company} on your behalf. We'll tell you when someone says yes, within 2 days.`
          : `We've asked ${asks.length} matching alumni whether they're interested in your role. We'll tell you when someone says yes, within 2 days.`
      ],
      ctaLabel: "Track your request",
      ctaUrl: `${webAppUrl()}/notifications`
    });
  }

  /** Every broker email goes through here: off while automatic emails are paused (BROKER_EMAILS_ENABLED). */
  private async email(payload: BrokerEmailPayload): Promise<void> {
    if (!env.BROKER_EMAILS_ENABLED) return;
    try {
      await this.emailSender.sendBrokerEmail(payload);
    } catch (err) {
      console.error(`[broker] ${payload.event} email failed (the app still shows it):`, err);
    }
  }

  private async inTransaction<T>(work: (repo: BrokerRepo, client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const out = await work(new BrokerRepo(client), client);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
