import { forwardRef, useImperativeHandle } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const post = vi.hoisted(() => vi.fn());
const getJson = vi.hoisted(() => vi.fn());
const bulletinOpen = vi.hoisted(() => vi.fn());

vi.mock("../src/api/client", () => ({ api: { post } }));
vi.mock("../src/lib/assertApiGet", () => ({ assertApiGet: getJson }));
vi.mock("../src/components/Nav", () => ({ Nav: () => <nav /> }));
vi.mock("../src/contexts/AuthContext", () => ({
  useAuth: () => ({ status: "authenticated", myProfile: { fullName: "Viewer Person" } }),
}));
vi.mock("../src/components/broker/RequestComposer", () => ({
  RequestComposer: forwardRef(function MockComposer(_props, ref) {
    useImperativeHandle(ref, () => ({ open: bulletinOpen, close: vi.fn() }));
    return null;
  }),
}));

import { AskMode } from "../src/pages/AskMode";

const intent = {
  category: "referral",
  company: "Razorpay",
  role: "Product Manager",
  fromRole: null,
  city: null,
  country: null,
  studyPrograms: [],
  keywords: [],
  source: "rules",
};

const result = {
  id: "11111111-1111-1111-1111-111111111111",
  fullName: "Ananya Rao",
  batchYear: 2016,
  departmentCode: "eee",
  departmentName: "Electrical Engineering",
  headlineRoleTitle: "Senior Product Manager",
  headlineOrganizationName: "Razorpay",
  residenceCity: "Bengaluru",
  residenceCountry: "India",
  whyThem: "Currently Senior Product Manager at Razorpay · Open to referrals",
  reasons: [
    { key: "current_company", text: "Currently Senior Product Manager at Razorpay" },
    { key: "open_to", text: "Open to referrals" },
  ],
  openTo: ["referrals", "coffee"],
  relevantOpenTo: ["referrals"],
};

function LocationProbe() {
  return <output data-testid="search">{useLocation().search}</output>;
}

const FIT = "Two years as a product analyst on the payments team, where I shipped the refunds flow end to end.";
const JOB = "https://jobs.razorpay.com/pm-123";
const referralNote = { purpose: "referral", jobUrl: JOB, role: "Product Manager", company: "Razorpay", fit: FIT, resumeUrl: null };

/** Fill the referral form (role and company come prefilled), preview, send. */
async function sendReferral() {
  fireEvent.change(await screen.findByLabelText("Topic"), { target: { value: "referral" } });
  fireEvent.change(await screen.findByLabelText("Job link"), { target: { value: JOB } });
  fireEvent.change(screen.getByLabelText("Why you’re a fit"), { target: { value: FIT } });
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function mount(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route
            path="/search"
            element={
              <>
                <AskMode />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  post.mockReset();
  getJson.mockReset();
  bulletinOpen.mockReset();
});
afterEach(cleanup);

describe("Ask mode", () => {
  it("a name shows the alumni it matches, without the empty state", async () => {
    const named = { ...result, whyThem: "", reasons: [], relevantOpenTo: [] };
    post.mockResolvedValue({
      data: { intent: { ...intent, category: null, company: null, role: null }, needsDetail: false, results: [], people: [named], fallback: null },
    });
    mount("/search?ask=Ananya+Rao");
    expect(await screen.findByRole("heading", { name: "1 alum whose name matches" })).toBeTruthy();
    expect(screen.getByRole("article", { name: "Ananya Rao" })).toBeTruthy();
    expect(screen.queryByText("No alum on Alma Mater matches this yet.")).toBeNull();
  });

  it("shows name matches above the alumni who can help", async () => {
    const named = { ...result, id: "22222222-2222-2222-2222-222222222222", fullName: "Razor Pai", whyThem: "", reasons: [] };
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], people: [named], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    const byName = await screen.findByRole("heading", { name: "1 alum whose name matches" });
    const canHelp = screen.getByRole("heading", { name: "1 alum who can help" });
    expect(byName.compareDocumentPosition(canHelp) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("still shows the empty state when neither help nor a name matches", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [], people: [], fallback: "post_bulletin" } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    expect(await screen.findByText("No alum on Alma Mater matches this yet.")).toBeTruthy();
  });

  it("sends the question and renders the factual why-them", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    expect(await screen.findByText("Ananya Rao", { selector: "a" })).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/match", { question: "referral for PM at Razorpay" }, expect.anything());
    expect(screen.getByText("Currently Senior Product Manager at Razorpay")).toBeTruthy();
    expect(screen.getByText("1 alum who can help")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Looking for" })).toHaveProperty("value", "referral");
  });

  it("shows results on the directory card: reasons as pills, Reach out, View profile", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    const card = (await screen.findByRole("article", { name: "Ananya Rao" })) as HTMLElement;
    const pills = card.querySelectorAll(".search-card__pill");
    expect(Array.from(pills).map((p) => p.textContent)).toEqual([
      "Currently Senior Product Manager at Razorpay",
      "Open to referrals",
    ]);
    expect(screen.getByRole("button", { name: "Reach out" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "View Ananya Rao's profile" })).toBeTruthy();
  });

  it("shows no open-to chip row on the result cards", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    expect(await screen.findByText("Ananya Rao", { selector: "a" })).toBeTruthy();
    // Willingness stays once, inside Why them; the separate chip row is gone.
    expect(screen.getByText("Open to referrals")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Open to" })).toBeNull();
  });

  it("shows what-we-understood below the results", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    const resultsHeading = await screen.findByRole("heading", { name: /who can help/ });
    const understood = screen.getByRole("heading", { name: "What we understood" });
    const pos = resultsHeading.compareDocumentPosition(understood);
    expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("has no back-to-home button on the results page", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    expect(await screen.findByText("Ananya Rao", { selector: "a" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /back to home/i })).toBeNull();
  });

  it("clearing a chip puts the correction in the URL and re-asks", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    fireEvent.click(await screen.findByRole("button", { name: "Remove company" }));
    await waitFor(() => expect(screen.getByTestId("search").textContent).toContain("company="));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith(
        "/v1/match",
        { question: "referral for PM at Razorpay", overrides: { company: null } },
        expect.anything(),
      ),
    );
  });

  it("nobody matches: Ask alumni for me turns a referral question into a referral request (no Wall)", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [], fallback: "post_bulletin" } });
    mount("/search?ask=referral+for+PM+at+Razorpay");
    expect(screen.queryByRole("button", { name: /bulletin/i })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Ask alumni for me" }));
    expect(bulletinOpen).toHaveBeenCalledWith({ category: "referral", company: intent.company });
  });

  it("Ask alumni for me sends founder advice to Build a business and anything else to Something else", async () => {
    post.mockResolvedValue({ data: { intent: { ...intent, category: "founder_advice" }, needsDetail: false, results: [], fallback: "post_bulletin" } });
    mount("/search?ask=advice+on+raising+a+seed+round");
    fireEvent.click(await screen.findByRole("button", { name: "Ask alumni for me" }));
    expect(bulletinOpen).toHaveBeenCalledWith({ category: "startups", title: "advice on raising a seed round" });
    cleanup();
    bulletinOpen.mockReset();
    post.mockResolvedValue({ data: { intent: { ...intent, category: "interview_prep" }, needsDetail: false, results: [], fallback: "post_bulletin" } });
    mount("/search?ask=interview+prep+for+Razorpay");
    fireEvent.click(await screen.findByRole("button", { name: "Ask alumni for me" }));
    expect(bulletinOpen).toHaveBeenCalledWith({ category: "general", title: "interview prep for Razorpay" });
  });

  it("asks for the missing company on a vague referral question", async () => {
    post.mockResolvedValue({
      data: { intent: { ...intent, company: null, role: null }, needsDetail: true, results: [], fallback: null },
    });
    mount("/search?ask=need+a+referral");
    expect(await screen.findByText("Which company do you want a referral at?")).toBeTruthy();
    expect(screen.getByLabelText("Company")).toBeTruthy();
  });

  it("a question with no kind of help and nothing named asks for more, generally (Moving cities is gone)", async () => {
    post.mockResolvedValue({
      data: { intent: { ...intent, category: null, company: null, role: null }, needsDetail: true, results: [], fallback: null },
    });
    mount("/search?ask=Moving+to+a+new+city");
    expect(await screen.findByText("Tell us a bit more: what kind of help, and a company, role or city.")).toBeTruthy();
    expect(screen.queryByText("Which city are you moving to?")).toBeNull();
  });

  it("reach out on a referral question opens the referral form, prefilled, then previews and sends the fields", async () => {
    post.mockImplementation(async (path: string) =>
      path === "/v1/match"
        ? { data: { intent, needsDetail: false, results: [result], fallback: null } }
        : { data: { contactRequest: { id: "x" } } },
    );
    mount("/search?ask=Need+a+referral+at+Razorpay");
    fireEvent.click(await screen.findByRole("button", { name: "Reach out" }));
    expect(screen.getByRole("heading", { name: "Reach out to Ananya" })).toBeTruthy();
    // No topic is preselected, even though the question reads as a referral.
    const topic = screen.getByLabelText("Topic") as HTMLSelectElement;
    expect(topic.value).toBe("");
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(topic, { target: { value: "referral" } });
    expect((screen.getByLabelText("Role") as HTMLInputElement).value).toBe("Product Manager");
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe("Razorpay");
    const preview = screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement;
    expect(preview.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Job link"), { target: { value: JOB } });
    fireEvent.change(screen.getByLabelText("Why you’re a fit"), { target: { value: "pls refer" } });
    expect(screen.getByText("9 / 80 characters minimum")).toBeTruthy();
    expect(preview.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Why you’re a fit"), { target: { value: FIT } });
    fireEvent.click(preview);
    expect(screen.getByRole("heading", { name: "Reach out to Ananya" })).toBeTruthy();
    expect(screen.getByText("Referral request")).toBeTruthy();
    expect(screen.getByText("Viewer Person")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Reachout sent to Ananya")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/contact-requests", {
      recipientPersonId: result.id,
      note: referralNote,
      source: "match",
      // Top result: position 1, for ranking-quality analytics.
      sourceRank: 1,
    });
  });

  it("Enter advances to Preview from single-line fields and the message textarea; Shift+Enter stays a newline", async () => {
    post.mockResolvedValue({
      data: { intent, needsDetail: false, results: [result], fallback: null },
    });
    mount("/search?ask=Need+a+referral+at+Razorpay");
    fireEvent.click(await screen.findByRole("button", { name: "Reach out" }));
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "referral" } });
    fireEvent.change(screen.getByLabelText("Job link"), { target: { value: JOB } });
    const fit = screen.getByLabelText("Why you’re a fit") as HTMLTextAreaElement;

    // Enter while the note is still invalid does nothing - no preview, no send.
    fireEvent.keyDown(fit, { key: "Enter" });
    expect(screen.queryByText("Referral request")).toBeNull();

    fireEvent.change(fit, { target: { value: FIT } });

    // Shift+Enter in the message textarea stays a native newline, no preview.
    fireEvent.keyDown(fit, { key: "Enter", shiftKey: true });
    expect(screen.queryByText("Referral request")).toBeNull();
    expect(screen.getByLabelText("Why you’re a fit")).toBeTruthy();

    // Enter in a single-line field advances to Preview.
    fireEvent.keyDown(screen.getByLabelText("Role"), { key: "Enter" });
    expect(screen.getByText("Referral request")).toBeTruthy();

    // Back on the fields, Enter in the message textarea also advances to Preview.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.keyDown(screen.getByLabelText("Why you’re a fit"), { key: "Enter" });
    expect(screen.getByText("Referral request")).toBeTruthy();

    // Enter can never send: no post happened, only the preview card.
    expect(post).not.toHaveBeenCalledWith("/v1/contact-requests", expect.anything());
  });

  it("an advice question opens the advice form with its topic and the question to start from", async () => {
    post.mockImplementation(async (path: string) =>
      path === "/v1/match"
        ? { data: { intent: { ...intent, category: "interview_prep" }, needsDetail: false, results: [result], fallback: null } }
        : { data: { contactRequest: { id: "x" } } },
    );
    mount("/search?ask=Google+PM+interview+next+week");
    fireEvent.click(await screen.findByRole("button", { name: "Reach out" }));
    expect(screen.getByRole("heading", { name: "Reach out to Ananya" })).toBeTruthy();
    // The question is kept, but the topic is not preselected.
    const topic = screen.getByLabelText("Topic") as HTMLSelectElement;
    expect(topic.value).toBe("");
    fireEvent.change(topic, { target: { value: "interview_prep" } });
    const q = screen.getAllByLabelText("Your question").find((el) => el.tagName === "TEXTAREA") as HTMLTextAreaElement;
    expect(q.value).toBe("Google PM interview next week");
    const longer = `${q.value}. What does the product round focus on, and how did you prepare for it?`;
    fireEvent.change(q, { target: { value: longer } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Reachout sent to Ananya")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/contact-requests", {
      recipientPersonId: result.id,
      note: { purpose: "advice", topic: "interview_prep", question: longer },
      source: "match",
      sourceRank: 1,
    });
  });

  it("no clear kind of question: they choose referral or advice first; no 'say hi'", async () => {
    post.mockResolvedValue({ data: { intent: { ...intent, category: null }, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=Razorpay+people");
    fireEvent.click(await screen.findByRole("button", { name: "Reach out" }));
    expect(screen.getByRole("heading", { name: "Reach out to Ananya" })).toBeTruthy();
    expect(screen.queryByText(/say hi/i)).toBeNull();
    const topic = screen.getByLabelText("Topic") as HTMLSelectElement;
    expect(topic.value).toBe("");
    fireEvent.change(topic, { target: { value: "referral" } });
    expect(screen.getByLabelText("Job link")).toBeTruthy();
    fireEvent.change(topic, { target: { value: "interview_prep" } });
    expect(screen.getAllByLabelText("Your question").some((el) => el.tagName === "TEXTAREA")).toBe(true);
  });

  it("shows a friendly message when rate limited", async () => {
    post.mockResolvedValue({ error: { code: "DISCOVERY_RATE_LIMITED", message: "x" }, retryAfterSeconds: 30 });
    mount("/search?ask=referral+at+Razorpay");
    expect(await screen.findByText("Too many searches in a short time. Try again in a minute.")).toBeTruthy();
  });
});

describe("MatchPage — filling a missing field", () => {
  it("after saving a company, the chip shows the company instead of reopening empty", async () => {
    const vague = { ...intent, company: null, role: null };
    let resolveSecond: (v: unknown) => void = () => {};
    post
      .mockResolvedValueOnce({ data: { intent: vague, needsDetail: true, results: [], fallback: null } })
      .mockImplementationOnce(() => new Promise((r) => (resolveSecond = r)));
    mount("/search?ask=need+a+referral");
    const companyInput = await screen.findByLabelText("Company");
    fireEvent.change(companyInput, { target: { value: "Swiggy" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // While the new request is in flight, the old needsDetail response must not reopen the chip.
    await waitFor(() => expect(screen.getByTestId("search").textContent).toContain("company=Swiggy"));
    expect(screen.queryByLabelText("Company")).toBeNull();
    resolveSecond({
      data: { intent: { ...vague, company: "Swiggy" }, needsDetail: false, results: [], fallback: "post_bulletin" },
    });
    expect(await screen.findByRole("button", { name: "Company: Swiggy. Edit" })).toBeTruthy();
    expect(screen.queryByLabelText("Company")).toBeNull();
  });
});

describe("MatchPage — reach-out loop", () => {
  it("shows 'Reachout sent' instead of Reach out when a reachout is pending, and the reply line when present", async () => {
    post.mockResolvedValue({
      data: {
        intent,
        needsDetail: false,
        results: [{ ...result, yourNote: "pending", replyStats: { total: 5, replied: 4, medianDays: 2 } }],
        fallback: null,
      },
    });
    mount("/search?ask=referral+at+Razorpay");
    expect(await screen.findByText(/Reachout sent · waiting for reply/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reach out" })).toBeNull();
    expect(screen.getByText("Replied to 4 of 5 reachouts · usually within 2 days")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See your reachouts" }).getAttribute("href")).toBe("/notifications");
  });

  it("shows no reply line without enough data, and the server's duplicate message on 409", async () => {
    post.mockImplementation(async (path: string) =>
      path === "/v1/match"
        ? { data: { intent, needsDetail: false, results: [{ ...result, yourNote: null, replyStats: null }], fallback: null } }
        : { error: { code: "CONTACT_REQUEST_DUPLICATE_PENDING", message: "You already have a note waiting for Ananya Rao." } },
    );
    mount("/search?ask=referral+at+Razorpay");
    fireEvent.click(await screen.findByRole("button", { name: "Reach out" }));
    expect(screen.queryByText(/Replied to/)).toBeNull();
    await sendReferral();
    expect(await screen.findByText("You already have a note waiting for Ananya Rao.")).toBeTruthy();
  });
});

describe("MatchPage — from the WhatsApp bot", () => {
  it("opens the note box for the linked person and records the note as coming from WhatsApp", async () => {
    post.mockImplementation(async (path: string) =>
      path === "/v1/match"
        ? { data: { intent, needsDetail: false, results: [result], fallback: null } }
        : { data: { contactRequest: { id: "x" } } },
    );
    mount(`/search?ask=Referral+at+Razorpay&reach=${result.id}&via=whatsapp`);
    await sendReferral();
    expect(await screen.findByText("Reachout sent to Ananya")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/contact-requests", {
      recipientPersonId: result.id,
      note: referralNote,
      source: "whatsapp",
      sourceRank: 1,
    });
  });

  it("uses the bot's reading of the question (company, referral) so the website shows the same list", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [result], fallback: null } });
    mount(`/search?ask=Referral+at+razorpay%2C+pm&cat=referral&company=Razorpay&reach=${result.id}&via=whatsapp`);
    // Even from the bot's referral link, the topic is not preselected.
    const topic = (await screen.findByLabelText("Topic")) as HTMLSelectElement;
    expect(topic.value).toBe("");
    fireEvent.change(topic, { target: { value: "referral" } });
    await screen.findByLabelText("Job link");
    expect(post).toHaveBeenCalledWith(
      "/v1/match",
      { question: "Referral at razorpay, pm", overrides: { category: "referral", company: "Razorpay" } },
      expect.anything(),
    );
  });

  it("they tapped Send a note for someone who's no longer in the list: their note box still opens", async () => {
    const priya = "22222222-2222-2222-2222-222222222222";
    getJson.mockResolvedValue({ profile: { id: priya, fullName: "Priya Sharma" }, occupations: [], links: [] });
    post.mockImplementation(async (path: string) =>
      path === "/v1/match"
        ? { data: { intent, needsDetail: false, results: [result], fallback: null } }
        : { data: { contactRequest: { id: "x" } } },
    );
    mount(`/search?ask=Referral+at+Razorpay&cat=referral&company=Razorpay&reach=${priya}&via=whatsapp`);
    expect(((await screen.findByLabelText("Topic")) as HTMLSelectElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "referral" } });
    await screen.findByLabelText("Job link");
    expect(getJson).toHaveBeenCalledWith(`/v1/profiles/${priya}`, expect.anything());
    await sendReferral();
    expect(await screen.findByText("Reachout sent to Priya")).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/contact-requests", {
      recipientPersonId: priya,
      note: referralNote,
      source: "whatsapp",
    });
  });

  it("doesn't reopen the note box for someone they've already sent a note to", async () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [{ ...result, yourNote: "pending" }], fallback: null } });
    mount(`/search?ask=Referral+at+Razorpay&reach=${result.id}&via=whatsapp`);
    expect(await screen.findByText("Ananya Rao", { selector: "a" })).toBeTruthy();
    expect(screen.queryByLabelText("Job link")).toBeNull();
    expect(getJson).not.toHaveBeenCalled();
  });
});

describe("MatchPage — from a Careers topic shortcut", () => {
  it("shows the topic's prompt and keeps the topic on the first question", async () => {
    post.mockResolvedValue({ data: { intent: { ...intent, category: "interview_prep" }, needsDetail: false, results: [result], fallback: null } });
    mount("/search?ask=&cat=interview_prep");
    expect(screen.getByText(/Which company or role are you interviewing for\?/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Google SDE interview next month" } });
    fireEvent.click(screen.getByRole("button", { name: "Find alumni" }));
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("?ask=Google+SDE+interview+next+month&cat=interview_prep"));
    // A later new question starts fresh, as before.
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Moving to Pune for work" } });
    fireEvent.click(screen.getByRole("button", { name: "Find alumni" }));
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("?ask=Moving+to+Pune+for+work"));
  });
});

describe("MatchPage starter sentence (?draft=, from Business shortcuts)", () => {
  it("fills the box without searching, then searches the finished question on its topic", async () => {
    post.mockResolvedValue({ data: { intent: { ...intent, category: "founder_advice", company: null, role: null }, needsDetail: false, results: [], fallback: null } });
    mount("/search?ask=&draft=I%27m+looking+for+a+co-founder+or+early+hire+for+&cat=founder_advice");
    const box = screen.getByLabelText("Your question") as HTMLInputElement;
    expect(box.value).toBe("I'm looking for a co-founder or early hire for ");
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "I'm looking for a co-founder or early hire for a D2C snacks brand" } });
    fireEvent.click(screen.getByRole("button", { name: "Find alumni" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]![1]).toEqual({
      question: "I'm looking for a co-founder or early hire for a D2C snacks brand",
      overrides: { category: "founder_advice" },
    });
    expect(screen.getByTestId("search").textContent).not.toContain("draft=");
  });

  it("a real question in the link wins over a starter", () => {
    post.mockResolvedValue({ data: { intent, needsDetail: false, results: [], fallback: null } });
    mount("/search?ask=Referral+at+Razorpay&draft=ignored");
    expect((screen.getByLabelText("Your question") as HTMLInputElement).value).toBe("Referral at Razorpay");
  });
});
