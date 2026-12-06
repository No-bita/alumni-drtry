import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Login } from "../src/pages/Login";
import { IIM_NAMES, IIT_NAMES } from "../src/constants/institutes";

const apiPost = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../src/api/client", async (orig) => ({ ...(await orig<Record<string, unknown>>()), api: { post: apiPost, get: apiGet } }));
vi.mock("../src/contexts/AuthContext", () => ({ useAuth: () => ({ refetch: vi.fn().mockResolvedValue(null) }) }));
vi.mock("../src/components/Nav", () => ({ Nav: () => <nav /> }));

beforeEach(() => {
  apiGet.mockResolvedValue({ data: { enabled: false } });
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null,
  })) as never;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const mount = () => render(<MemoryRouter initialEntries={["/login"]}><Login /></MemoryRouter>);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("access requests from the login screen", () => {
  it("lists all 23 IITs and 21 IIMs", () => {
    expect(IIT_NAMES).toHaveLength(23);
    expect(IIM_NAMES).toHaveLength(21);
    expect(new Set([...IIT_NAMES, ...IIM_NAMES]).size).toBe(44);
  });

  it("consumer address: shows the can't-open form and stores it", async () => {
    apiPost.mockResolvedValue({ data: { request: { id: "r1" } } });
    mount();
    const input = await screen.findByPlaceholderText("Your institute email");
    fireEvent.change(input, { target: { value: "rahul@gmail.com" } });
    fireEvent.click(await screen.findByRole("button", { name: "Tell us" }));
    expect(screen.getByText("Can't open your institute email?")).toBeTruthy();
    type("Institute email", "rahul09@iitb.ac.in");
    type("Email we can reach you on", "rahul@gmail.com");
    type("Full name", "Rahul M");
    type("Graduation year", "2009");
    type("LinkedIn profile URL", "https://www.linkedin.com/in/rahul");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    expect(apiPost.mock.calls[0][0]).toBe("/v1/access-requests");
    expect(apiPost.mock.calls[0][1]).toEqual({
      kind: "institute_email_issue",
      instituteEmail: "rahul09@iitb.ac.in",
      email: "rahul@gmail.com",
      fullName: "Rahul M",
      graduationYear: "2009",
      linkedinUrl: "https://www.linkedin.com/in/rahul",
    });
    expect(await screen.findByText("Request sent")).toBeTruthy();
    expect(screen.getByText("Thanks, got it")).toBeTruthy();
  });

  it("other domain: server rejection shows the request-access form with the institute list", async () => {
    apiPost.mockResolvedValueOnce({ error: { code: "AUTH_DOMAIN_NOT_ALLOWED", message: "x" } });
    apiPost.mockResolvedValueOnce({ data: { request: { id: "r2" } } });
    mount();
    const input = await screen.findByPlaceholderText("Your institute email");
    fireEvent.change(input, { target: { value: "rahul@acme.com" } });
    fireEvent.submit(input.closest("form")!);
    fireEvent.click(await screen.findByRole("button", { name: "Not on the list yet? Request access" }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("rahul@acme.com");
    expect(screen.getAllByRole("option").length).toBe(1 + 44);
    type("Full name", "Rahul M");
    type("Institute", "IIM Mumbai (formerly NITIE)");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    expect(apiPost.mock.calls[1][1]).toMatchObject({
      kind: "access_request",
      institute: "IIM Mumbai (formerly NITIE)",
      email: "rahul@acme.com",
      note: "",
    });
    expect(await screen.findByText("Request sent")).toBeTruthy();
  });

  it("send stays off until the required fields are filled", async () => {
    mount();
    const input = await screen.findByPlaceholderText("Your institute email");
    fireEvent.change(input, { target: { value: "rahul@yahoo.com" } });
    fireEvent.click(await screen.findByRole("button", { name: "Tell us" }));
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
  });
});
