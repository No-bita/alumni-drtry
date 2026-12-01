import { readFileSync } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessRequestRoutes } from "../src/routes/accessRequestRoutes.js";
import { resetIpHitsForTests } from "../src/lib/directoryAbuseLimiter.js";
import { ACCESS_REQUEST_INSTITUTES, IIM_NAMES, IIT_NAMES } from "../src/lib/instituteList.js";
import { isAppError } from "../src/lib/errors.js";

/** Access requests: public, storage only, validated, rate limited. */

async function build() {
  const submit = vi.fn(async () => ({ id: "req-1", createdAt: new Date("2026-12-01T00:00:00Z") }));
  const app = Fastify();
  app.decorate("accessRequestService", { submit } as never);
  app.setErrorHandler((err, _req, reply) => {
    if (isAppError(err)) return reply.code(err.statusCode).send({ code: err.code });
    return reply.code(500).send({ code: "ERR" });
  });
  await app.register(accessRequestRoutes);
  return { app, submit };
}

const post = (app: Awaited<ReturnType<typeof build>>["app"], payload: unknown) =>
  app.inject({ method: "POST", url: "/v1/access-requests", payload: payload as object });

beforeEach(() => resetIpHitsForTests());
afterEach(() => resetIpHitsForTests());

describe("access requests", () => {
  it("offers 23 IITs and 21 IIMs", () => {
    expect(IIT_NAMES).toHaveLength(23);
    expect(IIM_NAMES).toHaveLength(21);
    expect(ACCESS_REQUEST_INSTITUTES.size).toBe(44);
  });

  it("stores an institute-email issue and nothing else happens", async () => {
    const { app, submit } = await build();
    const res = await post(app, {
      kind: "institute_email_issue",
      instituteEmail: "Rahul09@IITB.ac.in",
      email: "rahul@gmail.com",
      fullName: " Rahul M ",
      graduationYear: "2009",
      linkedinUrl: "https://www.linkedin.com/in/rahul"
    });
    expect(res.statusCode).toBe(201);
    expect(submit).toHaveBeenCalledWith({
      kind: "institute_email_issue",
      email: "rahul@gmail.com",
      fullName: "Rahul M",
      instituteEmail: "rahul09@iitb.ac.in",
      institute: null,
      graduationYear: 2009,
      linkedinUrl: "https://www.linkedin.com/in/rahul",
      note: null
    });
  });

  it("stores an access request with an institute from the list and blank extras as null", async () => {
    const { app, submit } = await build();
    const res = await post(app, {
      kind: "access_request",
      email: "rahul@acme.com",
      fullName: "Rahul M",
      institute: "IIM Mumbai (formerly NITIE)",
      graduationYear: "",
      linkedinUrl: "",
      note: ""
    });
    expect(res.statusCode).toBe(201);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "access_request", institute: "IIM Mumbai (formerly NITIE)", graduationYear: null, linkedinUrl: null, note: null, instituteEmail: null })
    );
  });

  it.each([
    ["an institute not on the list", { kind: "access_request", email: "a@b.com", fullName: "A", institute: "IIT Atlantis" }],
    ["a missing name", { kind: "access_request", email: "a@b.com", fullName: " ", institute: "IIT Bombay" }],
    ["a missing institute email", { kind: "institute_email_issue", email: "a@b.com", fullName: "A" }],
    ["a non-LinkedIn link", { kind: "access_request", email: "a@b.com", fullName: "A", institute: "IIT Bombay", linkedinUrl: "https://example.com/in/a" }],
    ["a javascript link", { kind: "access_request", email: "a@b.com", fullName: "A", institute: "IIT Bombay", linkedinUrl: "javascript:alert(1)" }],
    ["an impossible graduation year", { kind: "access_request", email: "a@b.com", fullName: "A", institute: "IIT Bombay", graduationYear: "1800" }],
    ["an unknown kind", { kind: "other", email: "a@b.com", fullName: "A" }]
  ])("rejects %s", async (_label, body) => {
    const { app, submit } = await build();
    const res = await post(app, body);
    expect(res.statusCode).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });

  it("limits repeat submissions from one address", async () => {
    const { app } = await build();
    const body = { kind: "access_request", email: "a@b.com", fullName: "A", institute: "IIT Bombay" };
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post(app, body)).statusCode);
    expect(codes.slice(0, 5).every((c) => c === 201)).toBe(true);
    expect(codes[5]).toBe(429);
  });

  it("migration stores, never acts: one table, RLS on, no deletes", () => {
    const sql = readFileSync(path.resolve(__dirname, "../src/db/migrations/080_access_requests.sql"), "utf8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS access_requests");
    expect(sql).toContain("ALTER TABLE access_requests ENABLE ROW LEVEL SECURITY");
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE\b|\bTRUNCATE\b/i);
  });
});
