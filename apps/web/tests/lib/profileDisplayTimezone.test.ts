import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatOccupationDuration, formatOccupationPeriod } from "../../src/lib/profileDisplay";
import type { OccupationView } from "../../src/api/client";

const base: OccupationView = {
  id: "o1",
  occupationTypeCode: "full_time_employment",
  occupationTypeName: "Full-time",
  organizationId: null,
  organizationName: null,
  roleTitle: "Engineer",
  description: null,
  startDate: null,
  endDate: null,
  isCurrent: false,
};

describe("occupation dates in a timezone behind UTC", () => {
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("keeps the stored month", () => {
    const occ = { ...base, startDate: "2019-02-01T00:00:00.000Z", endDate: "2021-03-01T00:00:00.000Z" };
    expect(formatOccupationPeriod(occ)).toBe("Feb 2019 – Mar 2021");
  });

  it("counts months from the stored month", () => {
    const occ = { ...base, startDate: "2025-03-01T00:00:00.000Z", isCurrent: true };
    expect(formatOccupationDuration(occ, new Date("2026-03-10T12:00:00Z"))).toBe("1 yr");
  });
});
