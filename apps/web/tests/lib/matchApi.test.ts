import { describe, expect, it } from "vitest";
import {
  buildMatchSearch,
  matchHref,
  needsDetailPrompt,
  parseMatchUrlState,
  requestKindForMatch,
} from "../../src/lib/matchApi";

describe("match URL state", () => {
  it("round-trips the question and chip corrections", () => {
    const search = buildMatchSearch({
      question: "referral for PM at Razorpay",
      overrides: { company: "Cred", city: null, category: "referral" },
    });
    const state = parseMatchUrlState(new URLSearchParams(search));
    expect(state.question).toBe("referral for PM at Razorpay");
    expect(state.overrides).toEqual({ company: "Cred", city: null, category: "referral" });
  });

  it("treats a present-but-empty param as cleared and an absent one as untouched", () => {
    const state = parseMatchUrlState(new URLSearchParams("q=hello&role="));
    expect(state.overrides).toEqual({ role: null });
    expect("company" in state.overrides).toBe(false);
  });

  it("ignores unknown categories", () => {
    expect(parseMatchUrlState(new URLSearchParams("q=x&cat=supplier")).overrides.category).toBeNull();
  });

  it("matchHref starts without corrections", () => {
    expect(matchHref("Moving to Pune")).toBe("/match?q=Moving+to+Pune");
  });
});

describe("match helpers", () => {
  it("maps categories to the request Ask alumni for me opens (there is no Wall)", () => {
    expect(requestKindForMatch("referral")).toBe("referral");
    expect(requestKindForMatch("founder_advice")).toBe("startups");
    expect(requestKindForMatch("interview_prep")).toBe("general");
    expect(requestKindForMatch(null)).toBe("general");
  });

  it("asks for the missing field by category", () => {
    expect(needsDetailPrompt("referral")).toEqual({ title: "Which company do you want a referral at?", field: "company" });
    expect(needsDetailPrompt(null).field).toBeNull();
  });
});
