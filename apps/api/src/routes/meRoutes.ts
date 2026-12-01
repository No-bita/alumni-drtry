import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import type { UpdateMyProfileInput } from "../services/profileService.js";
import { COFFEE_LIMIT_OPTIONS, OPEN_TO_MAX_SELECTED, OPEN_TO_OPTION_IDS } from "../lib/openToPreferences.js";
import { JOB_FUNCTIONS } from "../lib/jobFunctions.js";
import { PROFILE_LINK_URL_MAX, isWebUrl } from "../lib/webUrl.js";

const maxProfileBatchYear = new Date().getUTCFullYear() + 5;
const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const openToOptionIdSchema = z.enum(OPEN_TO_OPTION_IDS);

const invitedBySchema = z.object({
  ref: z.string().uuid(),
  channel: z.enum(["copy", "whatsapp"])
});

const jobFunctionSchema = z.object({ jobFunction: z.enum(JOB_FUNCTIONS).nullable() });

const openToPreferencesSchema = z
  .object({
    selected: z.array(openToOptionIdSchema).max(OPEN_TO_MAX_SELECTED),
    // The per-tag lines were removed. Older app versions still send `descriptions`; zod drops unknown keys.
    /** Cities v1: coffee asks a week (1, 2, 3 or 5). Required when coffee is turned on. */
    limits: z
      .object({
        coffee: z
          .number()
          .int()
          .refine((n) => (COFFEE_LIMIT_OPTIONS as readonly number[]).includes(n), "Coffee limit must be 1, 2, 3 or 5.")
          .optional()
      })
      .optional()
  })
  .superRefine((value, ctx) => {
    const unique = new Set(value.selected);
    if (unique.size !== value.selected.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Open-to selections must be unique.",
        path: ["selected"],
      });
    }
  });

const patchProfileSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120).optional(),
    departmentCode: z.string().trim().min(2).max(16).regex(/^[a-zA-Z0-9]+$/).optional(),
    departmentOtherText: z.string().trim().min(1).max(80).nullable().optional(),
    batchYear: z.union([z.number().int().min(1960).max(maxProfileBatchYear), z.null()]).optional(),
    degreeCode: z.string().trim().min(2).max(24).regex(/^[a-zA-Z0-9_]+$/).nullable().optional(),
    institutionalEmail: z.string().trim().optional(),
    institutional_email: z.string().trim().optional(),
    instituteEmail: z.string().trim().optional(),
    institute_email: z.string().trim().optional(),
    personalEmail: z.string().trim().email().nullable().optional(),
    // The bio was removed (migration 075). Older app versions may still send it; zod drops unknown keys.
    mobilePhone: z.string().trim().max(40).nullable().optional(),
    residenceCountry: z.string().trim().max(120).nullable().optional(),
    residenceCity: z.string().trim().max(120).nullable().optional(),
    openToPreferences: openToPreferencesSchema.nullable().optional(),
    markMinimumProfileComplete: z.literal(true).optional(),
    markOnboardingComplete: z.literal(true).optional()
  })
  .superRefine((value, ctx) => {
    if (Object.keys(value).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide at least one profile field to update."
      });
    }
  });

const occupationCreateSchema = z.object({
  occupationTypeCode: z.string().trim().min(2).max(64),
  organizationId: z.string().uuid().nullable().optional(),
  roleTitle: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  startDate: dateStringSchema.nullable().optional(),
  endDate: dateStringSchema.nullable().optional(),
  isCurrent: z.boolean().optional()
});

const occupationPatchSchema = z
  .object({
    occupationTypeCode: z.string().trim().min(2).max(64).optional(),
    organizationId: z.string().uuid().nullable().optional(),
    roleTitle: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).nullable().optional(),
    startDate: dateStringSchema.nullable().optional(),
    endDate: dateStringSchema.nullable().optional(),
    isCurrent: z.boolean().optional()
  })
  .superRefine((value, ctx) => {
    if (Object.keys(value).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide at least one occupation field to update."
      });
    }
  });

/** Only http(s) web links: anything else (javascript:, data:, …) is refused. */
const webLinkSchema = z
  .string()
  .max(PROFILE_LINK_URL_MAX)
  .refine((value) => isWebUrl(value.trim(), PROFILE_LINK_URL_MAX), { message: "not_web" });

const createLinkSchema = z.object({
  platform: z.string().trim().min(1).max(80),
  url: webLinkSchema,
  label: z.string().max(120).nullable().optional()
});

const patchLinkSchema = z
  .object({
    platform: z.string().trim().min(1).max(80).optional(),
    url: webLinkSchema.optional(),
    label: z.string().max(120).nullable().optional()
  })
  .superRefine((value, ctx) => {
    if (Object.keys(value).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide at least one link field to update."
      });
    }
  });

function linkPayloadError(error: z.ZodError): AppError {
  return error.issues.some((issue) => issue.path[0] === "url" && issue.message === "not_web")
    ? new AppError(400, "LINK_NOT_WEB", "Use a web link that starts with http:// or https://.")
    : new AppError(400, "LINK_BAD_REQUEST", "Invalid link payload.");
}

const uuidParamSchema = z.object({
  id: z.string().uuid()
});

export const meRoutes: FastifyPluginAsync = async (app) => {
  app.get("/v1/me", { preHandler: app.authenticate }, async (request, reply) => {
    // While an admin views as a member, `person` is that member and `viewAs` says so (read-only).
    const { viewAs: _viewAsMarker, ...person } = request.actor;
    return reply.code(200).send({
      person,
      viewAs: request.viewAs ?? null,
      // Whether the signed-in admin (themselves) may use "view as member": admin AND on the allowlist.
      canViewAs: request.viewAs ? true : app.viewAsService.canUse(request.actor)
    });
  });

  app.get("/v1/me/profile", { preHandler: app.authenticate }, async (request, reply) => {
    const profile = await app.profileService.getMyProfile(request.actor.personId);
    return reply.code(200).send({ profile });
  });

  app.patch(
    "/v1/me/profile",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = patchProfileSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, "PROFILE_BAD_REQUEST", "Invalid profile update payload.");
      }

      const { profile, arrivalPrompt } = await app.profileService.updateMyProfileWithCity(
        request.actor.personId,
        parsed.data as UpdateMyProfileInput
      );
      return reply.code(200).send({ profile, arrivalPrompt });
    }
  );

  /** Rejected companies on the caller's own job entries, for the own-profile "company needs updating" flag. */
  /** One tap on the profile: the member's job function (or null to clear it). */
  app.put(
    "/v1/me/job-function",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = jobFunctionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, "PROFILE_BAD_REQUEST", "Pick one of the listed functions.");
      }
      await app.profileService.setJobFunction(request.actor.personId, parsed.data.jobFunction);
      return reply.code(200).send({ jobFunction: parsed.data.jobFunction });
    }
  );

  app.get("/v1/me/rejected-organizations", { preHandler: app.authenticate }, async (request, reply) => {
    const organizations = await app.organizationService.listRejectedForPerson(request.actor.personId);
    return reply.code(200).send({ organizations });
  });

  app.get("/v1/me/occupations", { preHandler: app.authenticate }, async (request, reply) => {
    const occupations = await app.occupationService.listMyOccupations(request.actor.personId);
    return reply.code(200).send({ occupations });
  });

  app.post(
    "/v1/me/occupations",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = occupationCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(400, "OCCUPATION_BAD_REQUEST", "Invalid occupation payload.");
      }

      const occupation = await app.occupationService.createMyOccupation(
        request.actor.personId,
        parsed.data
      );
      return reply.code(201).send({ occupation });
    }
  );

  app.patch(
    "/v1/me/occupations/:id",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = uuidParamSchema.safeParse(request.params);
      const parsed = occupationPatchSchema.safeParse(request.body);
      if (!params.success || !parsed.success) {
        throw new AppError(400, "OCCUPATION_BAD_REQUEST", "Invalid occupation update payload.");
      }

      const occupation = await app.occupationService.updateMyOccupation(
        request.actor.personId,
        params.data.id,
        parsed.data
      );
      return reply.code(200).send({ occupation });
    }
  );

  app.delete(
    "/v1/me/occupations/:id",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = uuidParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new AppError(400, "OCCUPATION_BAD_REQUEST", "Invalid occupation id.");
      }
      await app.occupationService.deleteMyOccupation(request.actor.personId, params.data.id);
      return reply.code(204).send();
    }
  );

  app.get("/v1/me/links", { preHandler: app.authenticate }, async (request, reply) => {
    const links = await app.linkService.listMyLinks(request.actor.personId);
    return reply.code(200).send({ links });
  });

  app.post(
    "/v1/me/links",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = createLinkSchema.safeParse(request.body);
      if (!parsed.success) throw linkPayloadError(parsed.error);

      const { link, created } = await app.linkService.createMyLink(request.actor.personId, parsed.data);
      return reply.code(created ? 201 : 200).send({ link });
    }
  );

  app.patch(
    "/v1/me/links/:id",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = uuidParamSchema.safeParse(request.params);
      const parsed = patchLinkSchema.safeParse(request.body);
      if (!params.success) throw new AppError(400, "LINK_BAD_REQUEST", "Invalid link update payload.");
      if (!parsed.success) throw linkPayloadError(parsed.error);

      const link = await app.linkService.updateMyLink(request.actor.personId, params.data.id, parsed.data);
      return reply.code(200).send({ link });
    }
  );

  app.delete(
    "/v1/me/links/:id",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const params = uuidParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new AppError(400, "LINK_BAD_REQUEST", "Invalid link id.");
      }
      await app.linkService.deleteMyLink(request.actor.personId, params.data.id);
      return reply.code(204).send();
    }
  );

  /**
   * Invite attribution: the web app sends the invite link's ref once, right after a new member's
   * first sign-in (works for email and Google). Always 204, so it reveals nothing about people.
   */
  app.post(
    "/v1/me/invited-by",
    { preHandler: [app.authenticate, app.requireNonDemoMutation] },
    async (request, reply) => {
      const parsed = invitedBySchema.safeParse(request.body);
      if (parsed.success) {
        await app.profileService.claimInvite(request.actor.personId, parsed.data.ref, parsed.data.channel);
      }
      return reply.code(204).send();
    }
  );
};
