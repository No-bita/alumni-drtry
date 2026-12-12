import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const apiGet = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("../src/lib/assertApiGet", () => ({ assertApiGet: apiGet }));
vi.mock("../src/contexts/AuthContext", () => ({ useAuth: () => authState.value }));

import { HomeAskBox } from "../src/components/HomeAskBox";
import { ReachoutsWaitingCard } from "../src/components/ReachoutsWaitingCard";
import { YourReachoutsCard } from "../src/components/YourReachoutsCard";

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </MemoryRouter>,
  );
}

function signedIn(openTo: string[] = []) {
  authState.value = {
    status: "authenticated",
    person: { personId: "p1", institutionalEmail: "a@iitbhu.ac.in", role: "alumni" },
    myProfile: { id: "me1", fullName: "Me", openToPreferences: { selected: openTo } },
  };
}

beforeEach(() => {
  apiGet.mockReset();
  signedIn();
});
afterEach(cleanup);

describe("Home search box (Careers style)", () => {
  it("has a search icon, a placeholder and an arrow button that keeps the name Find alumni", () => {
    wrap(<HomeAskBox />);
    const input = screen.getByLabelText("How can Alma Mater help you?");
    expect(input.getAttribute("placeholder")).toBe("Ask for a referral, advice, or an intro…");
    const go = screen.getByRole("button", { name: "Find alumni" });
    expect(go.textContent).toBe("");
    expect(go.querySelector("svg")).toBeTruthy();
    expect(screen.getByText("Try:")).toBeTruthy();
  });
});

describe("Reachout cards", () => {
  it("Reachouts waiting for you: count (0 included), searches for your company, no 'asks' wording", async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === "/v1/contact-requests/inbox") return { requests: [] };
      if (path === "/v1/careers/my-company-demand") return { demand: { company: "Meesho", asks: 18, days: 30 } };
      throw new Error(path);
    });
    signedIn(["referrals"]);
    wrap(<ReachoutsWaitingCard />);
    const section = (await screen.findByRole("heading", { name: "Reachouts waiting for you" })).closest("section")!;
    expect((await within(section).findByRole("link", { name: "0 waiting for your reply" })).getAttribute("href")).toBe("/notifications");
    expect(await within(section).findByText("18 searches for Meesho in the last 30 days")).toBeTruthy();
    expect(within(section).getByText("You're open to referrals, so you can show up in those searches.")).toBeTruthy();
    expect(section.textContent).not.toMatch(/\basks?\b/i);
  });

  it("Reachouts waiting for you stays hidden for someone who can't help yet", async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === "/v1/contact-requests/inbox") return { requests: [] };
      if (path === "/v1/careers/my-company-demand") return { demand: null };
      throw new Error(path);
    });
    const { container } = wrap(<ReachoutsWaitingCard />);
    await vi.waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(container.textContent).toBe("");
  });

  it("Your reachouts: last three with status; hidden when none were sent", async () => {
    const now = new Date().toISOString();
    const notes = [1, 2, 3, 4].map((i) => ({ id: `n${i}`, recipientFullName: `Alum ${i}`, status: i === 1 ? "accepted" : "pending", createdAt: now }));
    apiGet.mockImplementation(async (path: string) => (path === "/v1/broker-requests" ? { requests: [] } : { requests: notes }));
    wrap(<YourReachoutsCard />);
    const section = (await screen.findByRole("heading", { name: "Your reachouts" })).closest("section")!;
    expect(within(section).getAllByRole("listitem")).toHaveLength(3);
    expect(within(section).getByRole("link", { name: "All" }).getAttribute("href")).toBe("/notifications");
    cleanup();
    apiGet.mockReset();
    apiGet.mockResolvedValue({ requests: [] });
    const { container } = wrap(<YourReachoutsCard />);
    await vi.waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(container.textContent).toBe("");
  });

  it("Your reachouts: requests we're asking around for come first, with where they stand; connected ones show as the accepted note", async () => {
    const now = new Date().toISOString();
    const req = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
      id, kind: "referral", deliveryMode: "brokered", company: `Co ${id}`, jobFunction: "product", experienceBand: null, roleTitle: null, jobUrl: null,
      title: null, message: "", status, askedCount: 6, seenCount: 2, createdAt: now, expiresAt: now, firstSeenAt: now, connectedAt: null, expiredAt: null,
      closedAt: null, intentcastId: null, connection: null, conversation: null, responders: [], ...extra,
    });
    apiGet.mockImplementation(async (path: string) =>
      path === "/v1/broker-requests"
        ? { requests: [req("a", "open"), req("b", "connected"), req("c", "expired")] }
        : { requests: [{ id: "n1", recipientFullName: "Alum 1", status: "accepted", createdAt: now }] },
    );
    wrap(<YourReachoutsCard />);
    const section = (await screen.findByRole("heading", { name: "Your reachouts" })).closest("section")!;
    const items = await within(section).findAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Referral at Co a2 have seen itAsking"),
      expect.stringContaining("Referral at Co cClosed: no one was available this timeClosed"),
      expect.stringContaining("Alum 1"),
    ]);
  });

  it("Your reachouts: a shown request says who it reached, and each alum who offered help opens their own chat", async () => {
    const now = new Date().toISOString();
    const convo = (unread: number) => ({ state: "open", readOnlyReason: null, unreadCount: unread, messageCount: 1, lastMessageAt: now });
    const shown = {
      id: "s1", kind: "general", deliveryMode: "shown", company: null, jobFunction: null, experienceBand: null, roleTitle: null, jobUrl: null,
      title: "Intro at Razorpay", message: "Context", status: "open", askedCount: 12, seenCount: 0, createdAt: now, expiresAt: now, firstSeenAt: null,
      connectedAt: null, expiredAt: null, closedAt: null, intentcastId: null, connection: null, conversation: null,
      responders: [
        { personId: "h1", fullName: "Neha Iyer", respondedAt: now, conversation: convo(1) },
        { personId: "h2", fullName: "Rahul Das", respondedAt: new Date(Date.now() - 60_000).toISOString(), conversation: convo(0) },
      ],
    };
    apiGet.mockImplementation(async (path: string) => (path === "/v1/broker-requests" ? { requests: [shown] } : { requests: [] }));
    wrap(<YourReachoutsCard />);
    const section = (await screen.findByRole("heading", { name: "Your reachouts" })).closest("section")!;
    const items = await within(section).findAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("Intro at RazorpayShown to 12 alumni · 2 offered helpShowing"),
      expect.stringContaining("Neha IyerOffered help · Intro at Razorpay1 new"),
      expect.stringContaining("Rahul DasOffered help · Intro at RazorpayOpen chat"),
    ]);
    expect(within(items[1]!).getByRole("link").getAttribute("href")).toBe("/requests/s1/conversation?with=h1");
  });
});

