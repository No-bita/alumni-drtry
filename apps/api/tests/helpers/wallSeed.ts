import type { FastifyInstance } from "fastify";
import { AppError } from "../../src/lib/errors.js";

/**
 * Posting to the Wall over HTTP is retired (410 WALL_RETIRED, migration 081 build). Tests that still need
 * Wall posts (reading, closing, audiences of existing posts) seed them through the service, and get an
 * inject-like answer back so their assertions read the same as before.
 */
export type SeedResult = { statusCode: number; body: string; json: () => any };

async function asResult(statusCode: number, work: () => Promise<unknown>): Promise<SeedResult> {
  try {
    const out = await work();
    const body = JSON.stringify(out);
    return { statusCode, body, json: () => JSON.parse(body) };
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    const body = JSON.stringify({ code: err.code, message: err.message });
    return { statusCode: err.statusCode, body, json: () => JSON.parse(body) };
  }
}

/** What POST /v1/intentcasts used to do (minus the HTTP payload check). */
export function seedWallPost(app: FastifyInstance, authorPersonId: string, payload: Record<string, unknown>): Promise<SeedResult> {
  return asResult(201, async () => ({ intentcast: await app.intentcastService.createIntentcast(authorPersonId, payload as never) }));
}

/** What POST /v1/intentcasts/:id/respond used to do. */
export function seedWallReply(app: FastifyInstance, responderPersonId: string, intentcastId: string, message: string): Promise<SeedResult> {
  return asResult(201, async () => ({ response: await app.intentcastService.respondToIntentcast(responderPersonId, intentcastId, { message } as never) }));
}
