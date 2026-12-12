import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BrokerService, BROKER_SHOWN_OPEN_DAYS, areasNamedInText, type GeneralAudienceSource } from "../src/services/brokerService.js";
import { BrokerConversationService } from "../src/services/brokerConversationService.js";
import { TestCaptureEmailSender } from "../src/services/emailSender.js";

/**
 * Routed requests (migration 081): no Wall posts. Build a business and Something else are shown to the
 * alumni the platform picks; "I can help" opens a conversation per helper; the asker can close it.
 */

const ASKER = "11111111-1111-4111-8111-111111111111";
const HELPER = "22222222-2222-4222-8222-222222222222";
const OTHER = "55555555-5555-4555-8555-555555555555";
const REQ = "44444444-4444-4444-8444-444444444444";

type Handler = (sql: string, params: unknown[]) => { rows: unknown[]; rowCount?: number } | undefined;

function fakePool(handler: Handler) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim())) return { rows: [], rowCount: 0 };
    const out = handler(sql, params) ?? { rows: [] };
    return { rows: out.rows, rowCount: out.rowCount ?? out.rows.length };
  });
  const client = { query, release: vi.fn() };
  return { pool: { query, connect: vi.fn(async () => client) }, calls };
}

const shownRow = (over: Record<string, unknown> = {}) => ({
  id: REQ,
  kind: "general",
  delivery_mode: "shown",
  asker_person_id: ASKER,
  intentcast_id: null,
  company: null,
  job_function: null,
  experience_band: null,
  role_title: null,
  job_url: null,
  title: "Intro to someone at Razorpay",
  message: "Looking to understand how their payments team is structured.",
  details: null,
  targeting: null,
  status: "open",
  asked_count: 3,
  expires_at: new Date(Date.now() + 86_400_000),
  contact_request_id: null,
  first_seen_at: null,
  connected_at: null,
  expired_at: null,
  closed_at: null,
  created_at: new Date(),
  seen_count: "0",
  connection_person_id: null,
  connection_full_name: null,
  responders: null,
  ...over
});

const audience = (out: { needsDetail: boolean; personIds: string[] }): GeneralAudienceSource & { audienceFor: ReturnType<typeof vi.fn> } => ({
  audienceFor: vi.fn(async () => ({ intent: { company: "Razorpay" }, ...out }))
});

describe("migration 081", () => {
  const sql = readFileSync(path.join(__dirname, "../src/db/migrations/081_routed_requests.sql"), "utf8");

  it("adds the shown kinds, a delivery mode, targeting, the shown-to record and I can help responses", () => {
    expect(sql).toContain("kind IN ('referral', 'hiring', 'startups', 'general')");
    expect(sql).toContain("delivery_mode IN ('brokered', 'shown')");
    expect(sql).toContain("(kind IN ('referral', 'hiring')) = (delivery_mode = 'brokered')");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS targeting JSONB");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS broker_request_audience");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS broker_request_responses");
    expect(sql).toContain("UNIQUE (request_id, helper_person_id)");
  });

  it("gives each helper their own conversation, and drops nothing from the Wall", () => {
    expect(sql).toContain("DROP INDEX IF EXISTS uq_connection_threads_broker_request;");
    expect(sql).toContain("ON connection_threads (broker_request_id, recipient_person_id)");
    expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/i);
    const statements = sql.replace(/--.*$/gm, "");
    expect(statements).not.toMatch(/intentcasts/i);
  });
});

describe("areas named in a Build a business request", () => {
  it("match whole words only, case-insensitively", () => {
    expect(areasNamedInText("Need help with Pricing and D2C growth.", ["pricing", "d2c growth", "growth", "price"])).toEqual([
      "pricing",
      "d2c growth",
      "growth"
    ]);
    expect(areasNamedInText("Repricing our plans", ["pricing"])).toEqual([]);
  });
});

describe("referral company search", () => {
  it("returns nothing before the asker types, without asking the database", async () => {
    const { pool, calls } = fakePool(() => undefined);
    expect(await new BrokerService(pool as never, new TestCaptureEmailSender()).referralCompanies(ASKER, false, "   ")).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("returns names only (no counts) and leaves out the asker's own company", async () => {
    const { pool, calls } = fakePool((sql) => (sql.includes("strpos(lower(") ? { rows: [{ company: "Razorpay" }] } : undefined));
    expect(await new BrokerService(pool as never, new TestCaptureEmailSender()).referralCompanies(ASKER, false, "Raz")).toEqual(["Razorpay"]);
    const sql = calls[0]!.sql;
    expect(sql).not.toMatch(/COUNT\(/);
    expect(sql).toContain("aocc.person_id = $1::uuid AND aocc.is_current");
    expect(calls[0]!.params[2]).toBe("raz");
  });
});

describe("shown requests", () => {
  it("Something else is targeted with Ask's matcher and shown to everyone it qualifies, for 7 days", async () => {
    const source = audience({ needsDetail: false, personIds: [HELPER, OTHER] });
    const { pool, calls } = fakePool((sql) => {
      if (sql.includes("INSERT INTO broker_requests")) return { rows: [shownRow({ asked_count: 2 })] };
      if (sql.includes("FROM broker_requests br")) return { rows: [shownRow({ asked_count: 2 })] };
      return undefined;
    });
    const view = await new BrokerService(pool as never, new TestCaptureEmailSender(), source).createShownRequest("general", ASKER, false, {
      title: "Intro  to someone at Razorpay ",
      message: "Looking to understand how their payments team is structured."
    });
    expect(source.audienceFor).toHaveBeenCalledWith("Intro to someone at Razorpay. Looking to understand how their payments team is structured.", {
      viewerPersonId: ASKER,
      viewerIsDemo: false
    });
    const insert = calls.find((c) => c.sql.includes("INSERT INTO broker_requests"))!;
    expect(insert.sql).toContain("'shown'");
    expect(insert.params[2]).toBe("Intro to someone at Razorpay");
    expect(JSON.parse(insert.params[4] as string)).toMatchObject({ rule: "ask_match" });
    expect(Math.round(((insert.params[5] as Date).getTime() - Date.now()) / 86_400_000)).toBe(BROKER_SHOWN_OPEN_DAYS);
    expect(insert.params[6]).toBe(2);
    expect(calls.find((c) => c.sql.includes("INSERT INTO broker_request_audience"))!.params[1]).toEqual([HELPER, OTHER]);
    expect(view).toMatchObject({ kind: "general", deliveryMode: "shown", title: "Intro to someone at Razorpay", responders: [] });
  });

  it("asks for a company, role or topic when Ask can't tell, and never sends to no one", async () => {
    const { pool, calls } = fakePool(() => undefined);
    const vague = new BrokerService(pool as never, new TestCaptureEmailSender(), audience({ needsDetail: true, personIds: [] }));
    await expect(vague.createShownRequest("general", ASKER, false, { title: "Need help", message: "Anyone around to help me out?" })).rejects.toMatchObject({
      statusCode: 422,
      code: "BROKER_NEEDS_DETAIL"
    });
    const nobody = new BrokerService(pool as never, new TestCaptureEmailSender(), audience({ needsDetail: false, personIds: [] }));
    await expect(nobody.createShownRequest("general", ASKER, false, { title: "Intro at Acme", message: "Anyone at Acme Corp please?" })).rejects.toMatchObject({
      statusCode: 422,
      code: "BROKER_NO_MATCHES"
    });
    expect(calls.some((c) => c.sql.includes("INSERT INTO broker_requests"))).toBe(false);
  });

  it("previews the audience before sending", async () => {
    const { pool } = fakePool(() => undefined);
    const svc = new BrokerService(pool as never, new TestCaptureEmailSender(), audience({ needsDetail: false, personIds: [HELPER, OTHER] }));
    expect(await svc.shownAudiencePreview("general", ASKER, false, { title: "Intro", message: "Razorpay payments" })).toEqual({ count: 2, needsDetail: false });
  });

  it("Build a business reaches Advising or Collaboration, founders, and members with an area named", async () => {
    const { pool, calls } = fakePool((sql) => {
      if (sql.includes("FROM person_areas WHERE")) return { rows: [{ label_key: "pricing" }, { label_key: "price" }] };
      if (sql.includes("?| ARRAY['advising', 'collaboration']")) return { rows: [{ id: HELPER }] };
      return undefined;
    });
    const svc = new BrokerService(pool as never, new TestCaptureEmailSender());
    expect(await svc.shownAudiencePreview("startups", ASKER, false, { title: "Pricing for our SaaS", message: "Early stage, need a sanity check." })).toEqual({
      count: 1,
      needsDetail: false
    });
    const q = calls.find((c) => c.sql.includes("?| ARRAY['advising', 'collaboration']"))!;
    expect(q.sql).toContain("founded_venture");
    expect(q.params).toEqual([ASKER, ["pricing"]]);
  });
});

describe("I can help", () => {
  const helpRow = (over: Record<string, unknown> = {}) => ({
    id: REQ,
    kind: "general",
    asker_person_id: ASKER,
    status: "open",
    expires_at: new Date(Date.now() + 86_400_000),
    in_audience: true,
    already_responded: false,
    ...over
  });

  function helpPool(row: Record<string, unknown> | null, sentInWindow = 0) {
    return fakePool((sql, params) => {
      if (sql.includes("WITH due AS")) return { rows: [] };
      if (sql.includes("AS in_audience")) return { rows: row ? [row] : [] };
      if (sql.includes("min(m.created_at) AS oldest")) return { rows: [{ n: sentInWindow, oldest: new Date() }] };
      if (sql.includes("INSERT INTO broker_request_responses")) return { rows: [], rowCount: 1 };
      if (sql.includes("INSERT INTO connection_threads")) return { rows: [{ id: "t1" }] };
      if (sql.includes("INSERT INTO connection_messages")) return { rows: [{ id: "m1", author_person_id: HELPER, body: params[2], created_at: new Date() }] };
      return undefined;
    });
  }

  it("records the response and opens this helper's conversation with their first message", async () => {
    const { pool, calls } = helpPool(helpRow());
    expect(await new BrokerService(pool as never, new TestCaptureEmailSender()).offerHelp(HELPER, REQ, "  Happy to help, I lead payments there. ")).toEqual({
      requestId: REQ
    });
    expect(calls.find((c) => c.sql.includes("FOR UPDATE OF br"))).toBeTruthy();
    expect(calls.find((c) => c.sql.includes("INSERT INTO broker_request_responses"))!.params).toEqual([REQ, HELPER]);
    expect(calls.find((c) => c.sql.includes("INSERT INTO connection_threads"))!.params).toEqual([ASKER, HELPER, REQ]);
    expect(calls.find((c) => c.sql.includes("INSERT INTO connection_messages"))!.params).toEqual(["t1", HELPER, "Happy to help, I lead payments there."]);
    expect(calls.at(-2)!.sql).toContain("connection_thread_reads");
    expect(calls.at(-1)!.sql).toBe("COMMIT");
  });

  it("needs a first message, within the shipped length limit", async () => {
    const { pool } = helpPool(helpRow());
    const svc = new BrokerService(pool as never, new TestCaptureEmailSender());
    await expect(svc.offerHelp(HELPER, REQ, "   ")).rejects.toMatchObject({ code: "BROKER_MESSAGE_EMPTY" });
    await expect(svc.offerHelp(HELPER, REQ, "x".repeat(1001))).rejects.toMatchObject({ code: "BROKER_MESSAGE_TOO_LONG" });
  });

  it("is only for the targeted alumni, while it's open, once each, and within the rate limit", async () => {
    const cases: Array<[Record<string, unknown> | null, number, string]> = [
      [null, 0, "BROKER_REQUEST_NOT_FOUND"],
      [helpRow({ in_audience: false }), 0, "BROKER_REQUEST_NOT_FOUND"],
      [helpRow({ asker_person_id: HELPER }), 0, "BROKER_REQUEST_NOT_FOUND"],
      [helpRow({ status: "closed" }), 0, "BROKER_REQUEST_CLOSED"],
      [helpRow({ expires_at: new Date(Date.now() - 1000) }), 0, "BROKER_REQUEST_CLOSED"],
      [helpRow({ already_responded: true }), 0, "BROKER_ALREADY_OFFERED"],
      [helpRow(), 10, "BROKER_MESSAGE_RATE_LIMITED"]
    ];
    for (const [row, sent, code] of cases) {
      const { pool, calls } = helpPool(row, sent);
      await expect(new BrokerService(pool as never, new TestCaptureEmailSender()).offerHelp(HELPER, REQ, "Happy to help")).rejects.toMatchObject({ code });
      expect(calls.some((c) => c.sql.includes("INSERT INTO connection_messages"))).toBe(false);
      expect(calls.at(-1)!.sql).toBe("ROLLBACK");
    }
  });
});

describe("closing a shown request", () => {
  it("only the asker can close an open shown request", async () => {
    const { pool, calls } = fakePool((sql) => {
      if (sql.includes("SET status = 'closed'")) return { rows: [], rowCount: 1 };
      if (sql.includes("FROM broker_requests br")) return { rows: [shownRow({ status: "closed", closed_at: new Date() })] };
      return undefined;
    });
    const view = await new BrokerService(pool as never, new TestCaptureEmailSender()).closeShownRequest(ASKER, REQ);
    expect(view.status).toBe("closed");
    const update = calls.find((c) => c.sql.includes("SET status = 'closed'"))!;
    expect(update.sql).toContain("delivery_mode = 'shown' AND status = 'open'");
    expect(update.params).toEqual([REQ, ASKER]);

    const { pool: other } = fakePool((sql) => (sql.includes("SELECT * FROM broker_requests WHERE id") ? { rows: [shownRow()] } : undefined));
    await expect(new BrokerService(other as never, new TestCaptureEmailSender()).closeShownRequest(HELPER, REQ)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("conversations per helper", () => {
  const thread = (recipient: string) => ({
    id: `t-${recipient}`,
    broker_request_id: REQ,
    initiator_person_id: ASKER,
    recipient_person_id: recipient,
    status: "open",
    closed_by_person_id: null,
    closed_at: null,
    created_at: new Date(),
    last_message_at: null,
    message_count: 1
  });

  it("asks the asker which helper when several offered help, and opens the one named", async () => {
    const pool = fakePool((sql, params) => {
      if (sql.includes("FROM connection_threads t") && sql.includes("LIMIT 2")) {
        return { rows: params[2] ? [thread(params[2] as string)] : [thread(HELPER), thread(OTHER)] };
      }
      return undefined;
    }).pool;
    const svc = new BrokerConversationService(pool as never, new TestCaptureEmailSender());
    await expect(svc.markRead(ASKER, REQ)).rejects.toMatchObject({ statusCode: 400, code: "BROKER_CONVERSATION_HELPER_REQUIRED" });
    await expect(svc.markRead(ASKER, REQ, OTHER)).resolves.toBeUndefined();
  });
});
