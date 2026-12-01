import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import {
  assertGeneralIntentcastHeadlineDetails,
  splitBulletinHeadlineAndDetails
} from "../src/services/intentcastService.js";
import { OccupationService, validateDateFormat } from "../src/services/occupationService.js";
import { LinkService } from "../src/services/linkService.js";

/**
 * BUG-007 / BUG-015 / BUG-016: server-side Wall validation counts the hidden category tag as
 * metadata (not the headline), retried onboarding saves stay idempotent, and impossible calendar
 * dates fail with a clean 400 instead of a database 500.
 */

describe("BUG-007: hidden category tag is not the headline", () => {
  it("splits the visible headline after the tag", () => {
    const { headline, details } = splitBulletinHeadlineAndDetails("[[cat:careers]]\nNeed a referral at Meesho\nTwo years on the payments team.");
    expect(headline).toBe("Need a referral at Meesho");
    expect(details).toBe("Two years on the payments team.");
  });

  it("rejects a 121-character visible headline behind the tag, on every non-hiring category", () => {
    const longHeadline = "a".repeat(121);
    for (const category of ["mentorship", "collaboration", "guidance"] as const) {
      expect(() => assertGeneralIntentcastHeadlineDetails(`[[cat:careers]]\n${longHeadline}\ndetails`, category)).toThrowError(
        expect.objectContaining({ statusCode: 400, code: "INTENTCAST_TITLE_TOO_LONG" })
      );
    }
  });

  it("still accepts an untagged valid post and still rejects an untagged long headline", () => {
    expect(() => assertGeneralIntentcastHeadlineDetails("Short headline\nSome details", "mentorship")).not.toThrow();
    expect(() => assertGeneralIntentcastHeadlineDetails(`${"a".repeat(121)}\ndetails`, "mentorship")).toThrowError(
      expect.objectContaining({ code: "INTENTCAST_TITLE_TOO_LONG" })
    );
  });

  it("measures details without counting the tag or the visible headline", () => {
    const details = "d".repeat(1801);
    expect(() => assertGeneralIntentcastHeadlineDetails(`[[cat:general]]\nHeadline\n${details}`, "guidance")).toThrowError(
      expect.objectContaining({ code: "INTENTCAST_DESCRIPTION_TOO_LONG" })
    );
    expect(() => assertGeneralIntentcastHeadlineDetails(`[[cat:general]]\nHeadline\n${"d".repeat(1800)}`, "guidance")).not.toThrow();
  });
});

describe("BUG-016: impossible calendar dates are a 400", () => {
  it.each(["2026-13-40", "2026-02-30", "2026-00-10", "2026-01-00", "2026-04-31"])("refuses %s", (value) => {
    expect(() => validateDateFormat(value)).toThrowError(
      expect.objectContaining({ statusCode: 400, code: "OCCUPATION_BAD_DATE" })
    );
  });

  it.each(["2026-02-28", "2024-02-29", "2026-12-31"])("accepts %s", (value) => {
    expect(() => validateDateFormat(value)).not.toThrow();
  });

  it("still refuses bad shapes and ignores empty values", () => {
    expect(() => validateDateFormat("12-01-2026")).toThrowError(expect.objectContaining({ code: "OCCUPATION_BAD_DATE" }));
    expect(() => validateDateFormat(null)).not.toThrow();
  });
});

function makeOccupationService(existing: Record<string, unknown> | null) {
  const svc = new OccupationService({} as Pool);
  const occupationRepo = {
    findOccupationTypeByCode: vi.fn(async () => ({ id: "t1", code: "founder", name: "Founder" })),
    findIdentical: vi.fn(async () => existing),
    create: vi.fn(async (input: Record<string, unknown>) => ({ id: "o-new", ...input }))
  };
  const organizationRepo = { findById: vi.fn(async () => null) };
  (svc as unknown as { occupationRepo: typeof occupationRepo }).occupationRepo = occupationRepo;
  (svc as unknown as { organizationRepo: typeof organizationRepo }).organizationRepo = organizationRepo;
  return { svc, occupationRepo };
}

describe("BUG-015a: retried occupation save does not duplicate", () => {
  const input = { occupationTypeCode: "founder", roleTitle: "Founder", startDate: "2024-01-01", isCurrent: true };

  it("returns the identical existing row instead of creating a second one", async () => {
    const saved = { id: "o1", roleTitle: "Founder" };
    const { svc, occupationRepo } = makeOccupationService(saved);
    const result = await svc.createMyOccupation("p1", input);
    expect(result).toBe(saved);
    expect(occupationRepo.create).not.toHaveBeenCalled();
  });

  it("creates when no identical row exists", async () => {
    const { svc, occupationRepo } = makeOccupationService(null);
    await svc.createMyOccupation("p1", input);
    expect(occupationRepo.create).toHaveBeenCalledOnce();
  });
});

describe("BUG-015b: retried link save returns the saved link", () => {
  function makeLinkService() {
    const svc = new LinkService({} as Pool);
    const saved = { id: "l1", platform: "Website", url: "https://example.com/me", label: null };
    const repo = {
      create: vi.fn(async () => {
        const err = new Error("duplicate") as Error & { code: string };
        err.code = "23505";
        throw err;
      }),
      findByPersonPlatformUrl: vi.fn(async () => saved)
    };
    (svc as unknown as { linkRepo: typeof repo }).linkRepo = repo;
    return { svc, repo, saved };
  }

  it("returns the existing link with created=false instead of throwing 409", async () => {
    const { svc, saved } = makeLinkService();
    const result = await svc.createMyLink("p1", { platform: "Website", url: "https://example.com/me" });
    expect(result).toEqual({ link: saved, created: false });
  });
});
