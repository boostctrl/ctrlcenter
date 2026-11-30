import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AccountPanels from "./AccountPanels";

// The account page (#423): the one home for anyone's own sign-in (#578).
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));

afterEach(() => vi.unstubAllGlobals());

type Options = { twoFactorEnabled?: boolean; twoFactorRequired?: boolean; passkeys?: { id: string; name: string }[]; envPassword?: boolean; welcome?: boolean; isAdmin?: boolean; name?: string };
let sent: { url: string; method: string; body: unknown }[];

const mount = ({ twoFactorEnabled = false, twoFactorRequired = false, passkeys = [], envPassword, welcome, isAdmin, name = "Sam" }: Options = {}) => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") sent.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/passkeys") {
        return Response.json({ host: "dash.test", passkeys: passkeys.map((p) => ({ ...p, rpId: "dash.test", createdAt: 1, lastUsedAt: null })) });
      }
      return Response.json({ sessions: [], tokens: [], current: null, ok: true });
    })
  );
  return render(
    <AccountPanels
      id="sam"
      name={name}
      twoFactorEnabled={twoFactorEnabled}
      twoFactorRequired={twoFactorRequired}
      passkeyCount={passkeys.length}
      envPassword={envPassword}
      welcome={welcome}
      isAdmin={isAdmin}
      mustChangePassword={false}
    />
  );
};
const card = (title: string) => screen.getByRole("heading", { name: title, level: 2 }).closest("section") as HTMLElement;

describe("AccountPanels: a required second factor (#449)", () => {
  it("asks for one until there is one, and says a passkey would do", () => {
    mount({ twoFactorRequired: true });
    expect(screen.getByText(/An admin requires two-factor authentication for your account\. Set up an authenticator app or add a passkey below/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Enable" })).toBeDefined();
  });

  it("offers no way to turn a required second factor off", () => {
    mount({ twoFactorEnabled: true, twoFactorRequired: true });
    expect(screen.queryByText(/An admin requires two-factor authentication/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    expect(screen.getByText(/required for your account by an admin/)).toBeDefined();
  });

  it("leaves an account without the requirement as it was", () => {
    mount({ twoFactorEnabled: true });
    expect(screen.getByRole("button", { name: "Disable" })).toBeDefined();
  });

  // #575: the passkey it already has counts; what's missing is a sign-in
  // made with it.
  it("tells an account that has a passkey to sign in with it, not to set two-factor up again", async () => {
    mount({ twoFactorRequired: true, passkeys: [{ id: "p1", name: "Phone" }] });
    expect(screen.queryByText(/Set up an authenticator app or add a passkey below/)).toBeNull();
    expect(screen.getByText(/your passkey counts\. You signed in with your password alone this time/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Sign in with your passkey" }).getAttribute("href")).toBe("/login");
    await waitFor(() => expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor on: a passkey"));
  });
});

describe("AccountPanels: one home for your own sign-in (#578)", () => {
  it("has a card each for the profile, sign-in, sessions and tokens, in order, under h2s (#582)", () => {
    mount();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Profile", "Sign-in", "Sessions", "API tokens"]);
    const signIn = within(card("Sign-in"));
    expect(signIn.getByText("Your password")).toBeDefined();
    expect(signIn.getByText("Two-factor authentication")).toBeDefined();
    expect(signIn.getByText("Passkeys")).toBeDefined();
  });

  it("sums the second factor up, and warns while there is none", () => {
    const { unmount } = mount();
    expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor off");
    unmount();
    mount({ twoFactorEnabled: true });
    expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor on: authenticator app");
  });

  it("mentions ADMIN_PASSWORD only to the account it stands in for (#576)", () => {
    const { unmount } = mount();
    expect(screen.queryByText("ADMIN_PASSWORD")).toBeNull();
    unmount();
    mount({ envPassword: true });
    expect(screen.getByText("ADMIN_PASSWORD")).toBeDefined();
  });

  it("welcomes someone who just chose a password from an invite, and nudges them to a second factor (#579)", () => {
    const { unmount } = mount({ welcome: true });
    expect(screen.getByText(/Your password is set, and you're signed in\. Add a passkey or an authenticator app below/)).toBeDefined();
    unmount();
    mount({ welcome: true, twoFactorEnabled: true });
    expect(screen.getByText("Your password is set, and you're signed in.")).toBeDefined();
  });

  it("tells an admin where everyone's sessions are", () => {
    const { unmount } = mount({ isAdmin: true });
    expect(within(card("Sessions")).getByText(/Only your own; Admin → Security lists everyone's/)).toBeDefined();
    unmount();
    mount();
    expect(within(card("Sessions")).queryByText(/Admin → Security/)).toBeNull();
  });
});

describe("AccountPanels: the profile (#581)", () => {
  it("shows the sign-in name as fixed, and saves the display name as it is typed", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    const profile = within(card("Profile"));
    expect(profile.getByText("sam")).toBeDefined();
    expect(profile.getByText(/It can't be changed/)).toBeDefined();
    const name = profile.getByRole("textbox", { name: /^Display name/ });
    await user.clear(name);
    await user.type(name, "Sam Patel");
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: "/api/account", method: "PATCH", body: { name: "Sam Patel" } }), { timeout: 2000 });
    await profile.findByText("Saved");
  });

  it("saves at once with Save now", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    const profile = within(card("Profile"));
    const saveNow = profile.getByRole("button", { name: "Save now" }) as HTMLButtonElement;
    expect(saveNow.disabled).toBe(true);
    await user.type(profile.getByRole("textbox", { name: /^Display name/ }), "!");
    await user.click(saveNow);
    await waitFor(() => expect(sent).toEqual([{ url: "/api/account", method: "PATCH", body: { name: "Sam!" } }]), { timeout: 300 });
  });
});
