import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const getMock = vi.hoisted(() => vi.fn(async () => ({ data: { company: "Swiggy", count: 6 } })));
const postMock = vi.hoisted(() => vi.fn());
const assertGet = vi.hoisted(() => vi.fn());
vi.mock("../src/api/client", () => ({ api: { get: getMock, post: postMock } }));
vi.mock("../src/lib/assertApiGet", () => ({ assertApiGet: assertGet }));

import { RequestComposer, type RequestComposerHandle } from "../src/components/broker/RequestComposer";
import { ShownRequestComposer } from "../src/components/broker/ShownRequestComposer";
import { ReferralRequestFlow } from "../src/components/broker/ReferralRequestFlow";
import { BrokerRequestsSection } from "../src/components/broker/BrokerSections";
import { ChatsSection } from "../src/components/broker/ChatsSection";
import { brokerRequestTitle, conversationPath, shownProgressLabel, type BrokerRequest } from "../src/lib/broker";

/** Routed requests on the web: no Wall. Career help (Hiring, Referral), Build a business and Something else. */

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const now = new Date().toISOString();
const convo = (unread: number, last: string | null = now) => ({ state: "open" as const, readOnlyReason: null, unreadCount: unread, messageCount: 1, lastMessageAt: last });
const shown = (over: Partial<BrokerRequest> = {}): BrokerRequest => ({
  id: "s1", kind: "general", deliveryMode: "shown", company: null, jobFunction: null, experienceBand: null, roleTitle: null, jobUrl: null,
  title: "Intro at Razorpay", message: "How is the partnerships team set up?", status: "open", askedCount: 12, seenCount: 0, createdAt: now,
  expiresAt: now, firstSeenAt: null, connectedAt: null, expiredAt: null, closedAt: null, intentcastId: null, connection: null, conversation: null,
  responders: [], ...over,
});

beforeEach(() => {
  postMock.mockReset();
  assertGet.mockReset();
  assertGet.mockResolvedValue({ occupations: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Career help", () => {
  it("asks Hiring or Referral (Guidance is paused), then opens that form", async () => {
    const ref = createRef<RequestComposerHandle>();
    wrap(<RequestComposer ref={ref} />);
    act(() => ref.current!.open({ category: "careers" }));
    const dialog = screen.getByRole("dialog", { name: "Career help" });
    expect(within(dialog).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Hiring", "Referral"]);
    const next = within(dialog).getByRole("button", { name: "Next" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Hiring" }));
    fireEvent.click(next);
    expect(await screen.findByRole("dialog", { name: "Ask matching alumni privately" })).toBeTruthy();

    act(() => ref.current!.open({ category: "careers" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Career help" })).getByRole("radio", { name: "Referral" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("dialog", { name: "Get a referral" })).toBeTruthy();
  });
});

describe("Referral: company search", () => {
  it("shows no companies until something is typed, then names only, never alumni counts", async () => {
    assertGet.mockImplementation(async (path: string) => {
      if (path.startsWith("/v1/broker-requests/referral-companies?q=")) return { companies: ["Swiggy", "Swiggy Instamart"] };
      return { occupations: [] };
    });
    wrap(<ReferralRequestFlow onClose={vi.fn()} />);
    const box = screen.getByRole("combobox");
    fireEvent.focus(box);
    expect(screen.queryByRole("option")).toBeNull();
    expect(assertGet.mock.calls.some((c) => String(c[0]).includes("referral-companies"))).toBe(false);
    fireEvent.change(box, { target: { value: "swi" } });
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Swiggy", "Swiggy Instamart"]);
    expect(assertGet).toHaveBeenCalledWith("/v1/broker-requests/referral-companies?q=swi", expect.anything());
    expect(screen.getByRole("listbox").textContent).not.toMatch(/alum/);
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.queryByRole("option")).toBeNull();
  });
});

describe("Build a business / Something else", () => {
  it("says who it will reach before sending, and sends to them", async () => {
    postMock.mockImplementation(async (path: string) => {
      if (path === "/v1/broker-requests/audience-preview") return { data: { count: 14, needsDetail: false } };
      return { data: { request: shown({ askedCount: 14 }) } };
    });
    wrap(<ShownRequestComposer kind="general" initialTitle="Intro at Razorpay" onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Something else" });
    fireEvent.change(within(dialog).getByLabelText(/^Details/), { target: { value: "How is the partnerships team set up?" } });
    expect(await within(dialog).findByText("We'll show this to 14 alumni.", undefined, { timeout: 2000 })).toBeTruthy();
    expect(postMock).toHaveBeenCalledWith(
      "/v1/broker-requests/audience-preview",
      { kind: "general", title: "Intro at Razorpay", message: "How is the partnerships team set up?" },
      expect.anything(),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Show to 14 alumni" }));
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/v1/broker-requests", { kind: "general", title: "Intro at Razorpay", message: "How is the partnerships team set up?" }),
    );
    expect(await screen.findByRole("heading", { name: "Request sent" })).toBeTruthy();
    expect(screen.getByText(/shown your request to 14 alumni for the next 7 days/)).toBeTruthy();
  });

  it("asks for a company, role or topic when Ask can't tell, and won't send to no one", async () => {
    let answer = { count: 0, needsDetail: true };
    postMock.mockImplementation(async () => ({ data: answer }));
    wrap(<ShownRequestComposer kind="general" onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Something else" });
    fireEvent.change(within(dialog).getByLabelText(/^What do you need/), { target: { value: "Need some help" } });
    expect(await within(dialog).findByText("Add a company, role or topic so we know who to show this to.", undefined, { timeout: 2000 })).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    answer = { count: 0, needsDetail: false };
    fireEvent.change(within(dialog).getByLabelText(/^What do you need/), { target: { value: "Need help at Nobodyco" } });
    expect(await within(dialog).findByText(/No alumni on Alma Mater match this yet/, undefined, { timeout: 2000 })).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(postMock.mock.calls.some((c) => c[0] === "/v1/broker-requests")).toBe(false);
  });

  it("Build a business explains who sees it", () => {
    postMock.mockResolvedValue({ data: { count: 3, needsDetail: false } });
    wrap(<ShownRequestComposer kind="startups" onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Build a business" }).textContent).toContain("advise or collaborate with founders");
  });
});

describe("Your requests (shown)", () => {
  it("shows who it reached and who offered help, each with their own conversation, and the asker can close it", async () => {
    const r = shown({ responders: [{ personId: "h1", fullName: "Neha Iyer", respondedAt: now, conversation: convo(1) }] });
    assertGet.mockImplementation(async () => ({ requests: [r] }));
    postMock.mockResolvedValue({ data: { request: { ...r, status: "closed" } } });
    wrap(<BrokerRequestsSection enabled />);
    const card = await screen.findByRole("article", { name: "Something else · Intro at Razorpay" });
    expect(within(card).getByText("Shown to 12 alumni · 1 offered help")).toBeTruthy();
    expect(within(card).getByRole("link", { name: /1 new message/ }).getAttribute("href")).toBe("/requests/s1/conversation?with=h1");
    fireEvent.click(within(card).getByRole("button", { name: "Close request" }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/v1/broker-requests/s1/close", {}));
  });
});

describe("Notifications → Chats", () => {
  it("lists every conversation from a request, unread first, with the right way in", async () => {
    assertGet.mockImplementation(async (path: string) => {
      if (path === "/v1/broker-requests")
        return { requests: [shown({ responders: [{ personId: "h1", fullName: "Neha Iyer", respondedAt: now, conversation: convo(0, "2026-01-01T00:00:00Z") }] })] };
      if (path === "/v1/broker-asks") return { asks: [] };
      if (path === "/v1/broker-requests/for-you")
        return {
          opportunities: [
            {
              requestId: "o1", kind: "startups", title: "Pricing advice", message: "x", shownAt: now, expiresAt: now, respondedAt: now, conversation: convo(2),
              asker: { personId: "p2", fullName: "Kiran Mehta", institutionName: null, batchYear: null, departmentCode: null },
            },
          ],
        };
      throw new Error(path);
    });
    wrap(<ChatsSection enabled />);
    const list = await screen.findByRole("list", { name: "Chats" });
    const links = within(list).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      expect.stringContaining("Kiran MehtaBuild a business · Pricing advice2 new"),
      expect.stringContaining("Neha IyerSomething else · Intro at Razorpay"),
    ]);
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/requests/o1/conversation", "/requests/s1/conversation?with=h1"]);
  });
});

describe("helpers", () => {
  it("titles, progress and conversation paths for shown requests", () => {
    expect(brokerRequestTitle(shown({ kind: "startups", title: "Pricing advice" }))).toBe("Build a business · Pricing advice");
    expect(shownProgressLabel(shown())).toBe("Shown to 12 alumni · no one has offered help yet");
    expect(shownProgressLabel(shown({ status: "closed", responders: [{ personId: "a", fullName: null, respondedAt: now, conversation: null }] }))).toBe(
      "Closed · 1 offered help",
    );
    expect(conversationPath("r1")).toBe("/requests/r1/conversation");
    expect(conversationPath("r1", "h 1")).toBe("/requests/r1/conversation?with=h%201");
  });
});
