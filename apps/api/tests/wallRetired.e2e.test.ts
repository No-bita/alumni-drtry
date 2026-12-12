import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createApp } from "../src/app.js";
import { loginForTest } from "./helpers/login.js";
import { TEST_IDENTITY_SET } from "./helpers/identity.js";

type App = Awaited<ReturnType<typeof createApp>>;
type Who = { cookie: string; personId: string };
const run = Date.now();

/**
 * Posting to the Wall is scrapped (routed requests): creating, editing, pinning and replying answer 410
 * and change nothing; reading and closing existing posts still work. Replaces the old Wall pin tests.
 */
describe("Wall writes are retired (local database only)", () => {
  let app: App;
  let db: Pool;
  let admin: Who, member: Who;
  let postId: string;
  const req = (method: "GET" | "POST" | "PATCH", url: string, who?: Who, payload?: object) =>
    app.inject({ method, url, headers: who ? { cookie: who.cookie } : {}, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "postgres://localhost/alumni_test");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Wall tests require a local database.");
    app = await createApp();
    db = new Pool({ connectionString: process.env.DATABASE_URL });
    const person = async (suffix: string, role: string) => {
      const who = await loginForTest(app, `wall-${run}-${suffix}@iitbhu.ac.in`);
      await db.query(`UPDATE people SET ${TEST_IDENTITY_SET}, batch_year = 2019, role = $2, full_name = $3, profile_completed_at = now() WHERE id = $1`, [who.personId, role, `Wall ${suffix}`]);
      return who;
    };
    admin = await person("admin", "admin");
    member = await person("member", "alumni");
    const row = await db.query<{ id: string }>(`INSERT INTO intentcasts (author_person_id, content, category, status, expires_at, editable_until)
      VALUES ($1, 'An older post\nFrom before the Wall closed.', 'guidance', 'open', now() + interval '7 days', now() + interval '5 minutes') RETURNING id`, [member.personId]);
    postId = row.rows[0]!.id;
  });

  afterAll(async () => { await db?.end(); await app?.close(); });

  it("refuses new posts, edits, replies and pins with 410, for members and admins alike", async () => {
    const before = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM intentcasts")).rows[0]!.n;
    const writes: Array<[method: "POST" | "PATCH", url: string, who: Who, payload: object]> = [
      ["POST", "/v1/intentcasts", member, { category: "guidance", kind: "ask", content: "Can anyone help with this?" }],
      ["PATCH", `/v1/intentcasts/${postId}`, member, { content: "Edited after the Wall closed" }],
      ["POST", `/v1/intentcasts/${postId}/respond`, admin, { message: "Happy to help with this" }],
      ["PATCH", `/v1/admin/intentcasts/${postId}/pin`, admin, { pinned: true }]
    ];
    for (const [method, url, who, payload] of writes) {
      const res = await req(method, url, who, payload);
      expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(410);
      expect(res.json().code).toBe("WALL_RETIRED");
    }
    expect((await req("POST", "/v1/intentcasts", undefined, {})).statusCode).toBe(401);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM intentcasts")).rows[0]!.n).toBe(before);
    expect((await db.query("SELECT content FROM intentcasts WHERE id = $1", [postId])).rows[0].content).toContain("An older post");
  });

  it("existing posts can still be read and closed by their author", async () => {
    expect((await req("GET", `/v1/intentcasts/${postId}`, admin)).statusCode).toBe(200);
    expect((await req("PATCH", `/v1/intentcasts/${postId}/close`, member)).statusCode).toBe(204);
  });
});
