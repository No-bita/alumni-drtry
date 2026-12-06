import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { assertSameSiteAuthRequest } from "../lib/csrfProtection.js";
import { assertIpAllowed } from "../lib/directoryAbuseLimiter.js";
import { ACCESS_REQUEST_INSTITUTES } from "../lib/instituteList.js";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const email = z.string().trim().toLowerCase().email().max(254);

const graduationYear = z
  .union([z.number(), z.string().trim()])
  .optional()
  .transform((v) => (v === undefined || v === "" ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 1950 && v <= new Date().getFullYear() + 8), {
    message: "Graduation year looks off."
  });

/** LinkedIn profile links only: https on linkedin.com. Blank is fine. */
const linkedinUrl = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v) => (v ? v : null))
  .refine(
    (v) => {
      if (v === null) return true;
      try {
        const u = new URL(v);
        const host = u.hostname.toLowerCase();
        return u.protocol === "https:" && (host === "linkedin.com" || host.endsWith(".linkedin.com"));
      } catch {
        return false;
      }
    },
    { message: "Use your LinkedIn profile link." }
  );

const submitSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("institute_email_issue"),
    instituteEmail: email,
    email,
    fullName: text(120),
    graduationYear,
    linkedinUrl
  }),
  z.object({
    kind: z.literal("access_request"),
    email,
    fullName: text(120),
    institute: text(120).refine((v) => ACCESS_REQUEST_INSTITUTES.has(v), { message: "Pick your institute." }),
    graduationYear,
    linkedinUrl,
    note: optionalText(1000)
  })
]);

export const accessRequestRoutes: FastifyPluginAsync = async (app) => {
  /** Signed-out visitors leave their details; stored for later reading, nothing else happens. */
  app.post("/v1/access-requests", async (request, reply) => {
    assertSameSiteAuthRequest(request);
    assertIpAllowed(
      "access-request",
      request.ip,
      5,
      30,
      "ACCESS_REQUEST_RATE_LIMITED",
      "That's a lot of requests. Try again in a little while."
    );

    const parsed = submitSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, "ACCESS_REQUEST_BAD_REQUEST", "Some details need another look.");
    }
    const body = parsed.data;

    const entry = await app.accessRequestService.submit({
      kind: body.kind,
      email: body.email,
      fullName: body.fullName,
      instituteEmail: body.kind === "institute_email_issue" ? body.instituteEmail : null,
      institute: body.kind === "access_request" ? body.institute : null,
      graduationYear: body.graduationYear,
      linkedinUrl: body.linkedinUrl,
      note: body.kind === "access_request" ? body.note : null
    });
    return reply.code(201).send({ request: { id: entry.id, createdAt: entry.createdAt.toISOString() } });
  });
};
