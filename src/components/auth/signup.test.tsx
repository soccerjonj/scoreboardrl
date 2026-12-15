import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A tiny Supabase: one account at a time, and a profiles table. */
const h = vi.hoisted(() => ({
  listeners: [] as Array<(event: string, session: unknown) => void>,
  session: null as null | { user: { id: string; email: string } },
  name: null as string | null,
  nameTaken: false,
  usernameTaken: false,
  auth: {} as Record<string, ReturnType<typeof import("vitest").vi.fn>>,
  saved: [] as Array<{ username: string; rl_account_name: string }>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: new Proxy({}, {
      get: (_, key: string) => (...args: unknown[]) => h.auth[key](...args),
    }),
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { rl_account_name: h.name }, error: null }) }),
        ilike: () => ({ neq: () => ({ limit: async () => ({ data: h.nameTaken ? [{ user_id: "other" }] : [] }) }) }),
      }),
      upsert: async (row: { username: string; rl_account_name: string }) => {
        if (h.usernameTaken && !row.username.startsWith("user_")) return { error: { code: "23505", message: "duplicate key value" } };
        h.saved.push(row);
        h.name = row.rl_account_name;
        return { error: null };
      },
    }),
  },
}));
vi.mock("@/components/layout/AppLayout", () => ({ AppShell: () => <p>The app</p> }));

import { AuthProvider } from "@/contexts/AuthContext";
import Auth from "@/pages/Auth";
import Index from "@/pages/Index";
import Onboarding from "@/pages/Onboarding";
import ResetPassword from "@/pages/ResetPassword";
import RequireRlName from "./RequireRlName";

const USER = { id: "11111111-aaaa", email: "me@site.com" };
const signInAs = (user = USER) => {
  h.session = { user };
  act(() => h.listeners.forEach((l) => l("SIGNED_IN", h.session)));
};

const open = async (path: string, state?: unknown) => {
  const [pathname, search = ""] = path.split("?");
  render(
    <MemoryRouter initialEntries={[{ pathname, search: search && `?${search}`, state }]}>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route element={<RequireRlName />}><Route path="/dashboard" element={null} /></Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  await act(async () => {});
};
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => {});
};

beforeEach(() => {
  localStorage.clear();
  Object.assign(h, { listeners: [], session: null, name: null, nameTaken: false, usernameTaken: false, saved: [] });
  h.auth = {
    onAuthStateChange: vi.fn((l) => { h.listeners.push(l); return { data: { subscription: { unsubscribe: () => {} } } }; }),
    getSession: vi.fn(async () => ({ data: { session: h.session } })),
    signUp: vi.fn(async () => ({ data: { user: { identities: [{}] }, session: null }, error: null })),
    signInWithPassword: vi.fn(async () => { signInAs(); return { error: null }; }),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    resend: vi.fn(async () => ({ error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
  };
});
afterEach(cleanup);

describe("signing up", () => {
  it("shows the password rule up front and stops bad input at the field", async () => {
    await open("/auth?mode=signup");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("At least 8 characters.");
    type("Email", "nope");
    type("Password", "short");
    await press("Create account");
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(/doesn't look right/);
    expect(screen.getByLabelText("Password")).toBeInvalid();
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(h.auth.signUp).not.toHaveBeenCalled();
  });

  it("submits once however often it's pressed, then asks to confirm the email", async () => {
    await open("/auth?mode=signup");
    type("Email", " me@site.com ");
    type("Password", "password1");
    const form = screen.getByRole("button", { name: "Create account" }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await act(async () => {});
    expect(h.auth.signUp).toHaveBeenCalledTimes(1);
    expect(h.auth.signUp.mock.calls[0][0]).toMatchObject({ email: "me@site.com", password: "password1" });
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resend email in/ })).toBeDisabled();
  });

  it("goes straight to the name step if confirmation is switched off", async () => {
    h.auth.signUp = vi.fn(async () => { signInAs(); return { data: { user: { identities: [{}] }, session: h.session }, error: null }; });
    await open("/auth?mode=signup");
    type("Email", "me@site.com");
    type("Password", "password1");
    await press("Create account");
    expect(await screen.findByLabelText("Rocket League name")).toBeInTheDocument();
  });

  it("says so when the email already has an account", async () => {
    h.auth.signUp = vi.fn(async () => ({ data: { user: { identities: [] }, session: null }, error: null }));
    await open("/auth?mode=signup");
    type("Email", "me@site.com");
    type("Password", "password1");
    await press("Create account");
    expect(screen.getByRole("alert")).toHaveTextContent("already an account");
    fireEvent.click(screen.getByRole("link", { name: "Sign in instead" }));
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("me@site.com");
  });

  it("keeps the confirm screen after a refresh", async () => {
    await open("/auth?mode=confirm", { email: "me@site.com" });
    expect(screen.getByText("me@site.com")).toBeInTheDocument();
  });
});

describe("signing in", () => {
  it("shows a wrong password under the field and lets you see what you typed", async () => {
    h.auth.signInWithPassword = vi.fn(async () => ({ error: { code: "invalid_credentials", message: "Invalid login credentials" } }));
    await open("/auth");
    type("Email", "me@site.com");
    type("Password", "wrong");
    await press("Sign in");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(/don't match/);
    await press("Show password");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  });

  it("offers a new link to someone who never confirmed", async () => {
    h.auth.signInWithPassword = vi.fn(async () => ({ error: { code: "email_not_confirmed" } }));
    await open("/auth");
    type("Email", "me@site.com");
    type("Password", "password1");
    await press("Sign in");
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  });

  it("takes a returning player to the app", async () => {
    h.name = "Jstn";
    await open("/auth");
    type("Email", "me@site.com");
    type("Password", "password1");
    await press("Sign in");
    expect(await screen.findByText("The app")).toBeInTheDocument();
  });
});

describe("the in-game name step", () => {
  it("can't be skipped by arriving from the confirmation email or going to the app", async () => {
    h.session = { user: USER };
    await open("/");
    expect(await screen.findByLabelText("Rocket League name")).toBeInTheDocument();
    cleanup();
    await open("/dashboard");
    expect(await screen.findByLabelText("Rocket League name")).toBeInTheDocument();
  });

  it("saves the name and opens the app", async () => {
    h.session = { user: USER };
    await open("/onboarding");
    type("Rocket League name", "  Jstn ");
    await press("Continue");
    expect(h.saved).toEqual([{ user_id: USER.id, username: "Jstn", rl_account_name: "Jstn" }]);
    expect(await screen.findByText("The app")).toBeInTheDocument();
  });

  it("warns about a name in use but doesn't lock its owner out", async () => {
    Object.assign(h, { session: { user: USER }, nameTaken: true, usernameTaken: true });
    await open("/onboarding");
    type("Rocket League name", "Jstn");
    await press("Continue");
    expect(screen.getByRole("alert")).toHaveTextContent("already uses Jstn");
    expect(h.saved).toEqual([]);
    await press("Use it anyway");
    await waitFor(() => expect(h.saved).toEqual([{ user_id: USER.id, username: "user_11111111", rl_account_name: "Jstn" }]));
  });
});

describe("resetting a password", () => {
  it("confirms the email was sent without revealing whether the account exists", async () => {
    await open("/auth?mode=forgot");
    type("Email", "me@site.com");
    await press("Send reset link");
    expect(screen.getByText(/If there's an account for/)).toBeInTheDocument();
  });

  it("shows the form from the session, so a cleared URL or refresh still works", async () => {
    Object.assign(h, { session: { user: USER }, name: "Jstn" });
    await open("/reset-password");
    type("New password", "password2");
    await press("Save new password");
    expect(h.auth.updateUser).toHaveBeenCalledWith({ password: "password2" });
    expect(await screen.findByText("The app")).toBeInTheDocument();
  });

  it("offers a new link when the old one didn't sign them in", async () => {
    await open("/reset-password");
    expect(screen.getByRole("link", { name: "Send a new link" })).toBeInTheDocument();
  });
});
