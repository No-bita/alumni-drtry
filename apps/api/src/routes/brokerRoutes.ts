import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { EXPERIENCE_BANDS, JOB_FUNCTIONS } from "../lib/jobFunctions.js";
import { noteInputSchema } from "../lib/noteDetails.js";
import type { AskerRequestView, HelperAskView, ShownRequestView } from "../repos/brokerRepo.js";
import { conversationKey, type BrokerConversationSummary } from "../services/brokerConversationService.js";

/** Build a business / Something else: a headline and the details (no Wall post: shown to who matches). */
const shownFields = {
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(1500)
};

const createSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("referral"),
    jobFunction: z.enum(JOB_FUNCTIONS),
    note: noteInputSchema
  }),
  // Hiring: asked privately of alumni with the function and experience (there is no Wall post).
  z.object({
    kind: z.literal("hiring"),
    role: z
      .object({
        jobFunction: z.enum(JOB_FUNCTIONS),
        experience: z.enum(EXPERIENCE_BANDS),
        roleTitle: z.string().trim().max(120).optional().nullable(),
        company: z.string().trim().max(120).optional().nullable(),
        message: z.string().trim().min(10).max(1500)
      })
      .strict()
  }),
  z.object({ kind: z.literal("startups"), ...shownFields }).strict(),
  z.object({ kind: z.literal("general"), ...shownFields }).strict()
]);

/** Before sending a shown request: who it would reach. Partial text is fine (the count updates as they type). */
const previewSchema = z
  .object({
    kind: z.enum(["startups", "general"]),
    title: z.string().max(120),
    message: z.string().max(1500)
  })
  .strict();
const helpSchema = z.object({ message: z.string().max(5000) }).strict();
const referralCompaniesQuery = z.object({ q: z.string().max(120).optional() });

const askParams = z.object({ id: z.string().uuid() });
const respondSchema = z.object({ action: z.enum(["accept", "decline"]) });
const referralEligibleQuery = z.object({ company: z.string().trim().min(1).max(120) });
const hiringEligibleQuery = z.object({ jobFunction: z.enum(JOB_FUNCTIONS), experience: z.enum(EXPERIENCE_BANDS) });
const whatsappSettingSchema = z.object({ enabled: z.boolean() });

function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}

/** Once connected, both sides get the way into their conversation (null before a yes). */
type WithConversation = { conversation?: BrokerConversationSummary | null };

/** The asker's view: a brokered request's one conversation, or each responder's on a shown request. */
function requestDto(r: AskerRequestView, conversations: Map<string, BrokerConversationSummary> = new Map()) {
  return {
    ...r,
    conversation: r.connection ? (conversations.get(conversationKey(r.id, r.connection.personId)) ?? null) : null,
    responders: r.responders.map((x) => ({
      ...x,
      respondedAt: x.respondedAt.toISOString(),
      conversation: conversations.get(conversationKey(r.id, x.personId)) ?? null
    })),
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    firstSeenAt: iso(r.firstSeenAt),
    connectedAt: iso(r.connectedAt),
    expiredAt: iso(r.expiredAt),
    closedAt: iso(r.closedAt)
  };
}

function opportunityDto(o: ShownRequestView & WithConversation) {
  return {
    ...o,
    conversation: o.conversation ?? null,
    shownAt: o.shownAt.toISOString(),
    expiresAt: o.expiresAt.toISOString(),
    respondedAt: iso(o.respondedAt)
  };
}

function askDto(a: HelperAskView & WithConversation) {
  return { ...a, conversation: a.conversation ?? null, askedAt: a.askedAt.toISOString(), expiresAt: a.expiresAt.toISOString(), seenAt: iso(a.seenAt) };
}

/**
 * Requests, routed by the platform (no Wall posts). Brokered (referral, hiring): the asker never learns
 * who was asked or who said no; helpers answer Yes / Not this time; the first yes connects. Shown (Build
 * a business, Something else): it appears in the matching alumni's Opportunities for you; anyone there
 * can tap "I can help", which opens a conversation with the asker.
 */
export const brokerRoutes: FastifyPluginAsync = async (app) => {
  const isDemo = (request: { actor: { isDemo?: boolean } }) => Boolean(request.actor.isDemo);

  /** Company names for what the asker typed in the referral flow (empty until they type; no counts). */
  app.get("/v1/broker-requests/referral-companies", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = referralCompaniesQuery.safeParse(request.query);
    if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid search.");
    const companies = await app.brokerService.referralCompanies(request.actor.personId, isDemo(request), parsed.data.q ?? "");
    return reply.code(200).send({ companies });
  });

  /** Told before sending a shown request: "We'll show this to N" (or what Ask still needs). */
  app.post("/v1/broker-requests/audience-preview", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = previewSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid request.");
    const { kind, title, message } = parsed.data;
    return reply.code(200).send(await app.brokerService.shownAudiencePreview(kind, request.actor.personId, isDemo(request), { title, message }));
  });

  /** Told before sending: how many alumni at this company would be asked. */
  app.get("/v1/broker-requests/referral-eligible", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = referralEligibleQuery.safeParse(request.query);
    if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Add a company.");
    return reply.code(200).send(await app.brokerService.referralEligible(request.actor.personId, isDemo(request), parsed.data.company));
  });

  /** For the hiring composer's "Also ask matching alumni privately". */
  app.get("/v1/broker-requests/hiring-eligible", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = hiringEligibleQuery.safeParse(request.query);
    if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Pick a function and experience.");
    return reply
      .code(200)
      .send(await app.brokerService.hiringEligible(request.actor.personId, isDemo(request), parsed.data.jobFunction, parsed.data.experience));
  });

  /** The viewer's own requests, with progress (never who was asked) and, once connected, the conversation. */
  app.get("/v1/broker-requests", { preHandler: app.authenticate }, async (request, reply) => {
    const requests = await app.brokerService.listMine(request.actor.personId);
    const conversations = await app.brokerConversationService.summaries(
      request.actor.personId,
      requests.filter((r) => r.status === "connected" || r.responders.length > 0).map((r) => r.id)
    );
    return reply.code(200).send({ requests: requests.map((r) => requestDto(r, conversations)) });
  });

  app.post(
    "/v1/broker-requests",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid request.");
      const body = parsed.data;
      const asker = request.actor.personId;
      const created =
        body.kind === "referral"
          ? await app.brokerService.createReferralRequest(asker, isDemo(request), { jobFunction: body.jobFunction, note: body.note })
          : body.kind === "hiring"
            ? await app.brokerService.createPrivateHiringRequest(asker, isDemo(request), {
                jobFunction: body.role.jobFunction,
                experience: body.role.experience,
                roleTitle: body.role.roleTitle ?? null,
                company: body.role.company ?? null,
                message: body.role.message
              })
            : await app.brokerService.createShownRequest(body.kind, asker, isDemo(request), { title: body.title, message: body.message });
      return reply.code(201).send({ request: requestDto(created) });
    }
  );

  /** Opportunities for you: open shown requests the platform targeted at the viewer. */
  app.get("/v1/broker-requests/for-you", { preHandler: app.authenticate }, async (request, reply) => {
    const viewer = request.actor.personId;
    const items = await app.brokerService.opportunitiesFor(viewer);
    const conversations = await app.brokerConversationService.summaries(
      viewer,
      items.filter((o) => o.respondedAt).map((o) => o.requestId)
    );
    return reply
      .code(200)
      .send({ opportunities: items.map((o) => opportunityDto({ ...o, conversation: conversations.get(conversationKey(o.requestId, viewer)) ?? null })) });
  });

  /** "I can help" on a shown request, with a first message: opens the viewer's conversation with the asker. */
  app.post(
    "/v1/broker-requests/:id/help",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = askParams.safeParse(request.params);
      const body = helpSchema.safeParse(request.body);
      if (!params.success || !body.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Write a message first.");
      return reply.code(201).send(await app.brokerService.offerHelp(request.actor.personId, params.data.id, body.data.message));
    }
  );

  /** The asker closes their shown request (it leaves Opportunities for you; conversations stay). */
  app.post(
    "/v1/broker-requests/:id/close",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = askParams.safeParse(request.params);
      if (!params.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid request id.");
      const closed = await app.brokerService.closeShownRequest(request.actor.personId, params.data.id);
      return reply.code(200).send({ request: requestDto(closed) });
    }
  );

  /** Asks waiting for the viewer's answer, and the ones they said yes to (with their conversation). */
  app.get("/v1/broker-asks", { preHandler: app.authenticate }, async (request, reply) => {
    const viewer = request.actor.personId;
    const asks = await app.brokerService.listForHelper(viewer);
    const conversations = await app.brokerConversationService.summaries(
      viewer,
      asks.filter((a) => a.status === "accepted").map((a) => a.requestId)
    );
    return reply.code(200).send({ asks: asks.map((a) => askDto({ ...a, conversation: conversations.get(conversationKey(a.requestId, viewer)) ?? null })) });
  });

  app.post("/v1/broker-asks/:id/seen", { preHandler: app.authenticate }, async (request, reply) => {
    const params = askParams.safeParse(request.params);
    if (!params.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid request id.");
    await app.brokerService.markSeen(request.actor.personId, params.data.id);
    return reply.code(204).send();
  });

  app.post(
    "/v1/broker-asks/:id/respond",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = askParams.safeParse(request.params);
      const body = respondSchema.safeParse(request.body);
      if (!params.success || !body.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Invalid answer.");
      const result = await app.brokerService.respond(request.actor.personId, params.data.id, body.data.action);
      return reply.code(200).send(result);
    }
  );

  /** Admin switch: also send brokered asks on WhatsApp (off by default). */
  app.get("/v1/admin/settings/broker-whatsapp", { preHandler: [app.authenticate, app.requireAdmin] }, async (_request, reply) => {
    return reply.code(200).send({ enabled: await app.brokerService.whatsappEnabled() });
  });

  app.put("/v1/admin/settings/broker-whatsapp", { preHandler: [app.authenticate, app.requireAdmin] }, async (request, reply) => {
    const parsed = whatsappSettingSchema.safeParse(request.body);
    if (!parsed.success) throw new AppError(400, "BROKER_BAD_REQUEST", "Send enabled: true or false.");
    const enabled = await app.brokerService.setWhatsappEnabled(parsed.data.enabled, request.actor.personId);
    return reply.code(200).send({ enabled });
  });
};
