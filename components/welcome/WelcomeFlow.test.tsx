import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";

// A new account's first steps (#644).
// The router's calls, in order: a refresh of /welcome once it's over sends
// the page home (#1062).
const routed = vi.hoisted(() => [] as string[]);
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: (href: string) => routed.push(`push ${href}`), refresh: () => routed.push("refresh"), replace: () => {} }),
}));
// The theme builder and the passkey list have their own tests.
vi.mock("@/components/ThemeBuilder", () => ({ default: () => <p>The site&apos;s themes</p> }));
vi.mock("@/components/admin/Passkeys", () => ({
  default: ({ onCount }: { onCount?: (n: number) => void }) => (
    <button type="button" onClick={() => onCount?.(1)}>
      Add a passkey
    </button>
  ),
}));
let webAuthn = false;
let passkeyHost = "dash.test";
vi.mock("@simplewebauthn/browser", async (original) => ({
  ...(await original<typeof import("@simplewebauthn/browser")>()),
  browserSupportsWebAuthn: () => webAuthn,
}));

const { default: WelcomeFlow } = await import("./WelcomeFlow");

const THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const APPS = [
  { id: "plex", name: "Plex", icon: "" },
  { id: "nas", name: "NAS", icon: "" },
  { id: "wiki", name: "Wiki", icon: "" },
];
let sent: { url: string; body: unknown }[];

beforeEach(() => {
  localStorage.clear();
  sent = [];
  routed.length = 0;
  webAuthn = false;
  passkeyHost = "dash.test";
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/passkeys") return Response.json({ passkeys: [], host: passkeyHost, origin: window.location.origin });
      if (url === "/api/password") {
        const { current } = JSON.parse(String(init!.body));
        return current === "given-password-1" ? Response.json({ ok: true }) : Response.json({ error: "Current password is incorrect" }, { status: 403 });
      }
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window, "isSecureContext", { value: undefined, configurable: true });
});

const tree = (over: { choosePassword?: boolean; policy?: "all" | "packs" | "none"; displayName?: string } = {}) => (
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={THEME} account={{ id: "sam", name: "Sam" }}>
      <WelcomeFlow
        name={over.displayName === "" ? "sam" : "Sam"}
        displayName={over.displayName ?? "Sam"}
        id="sam"
        choosePassword={over.choosePassword ?? false}
        apps={APPS}
        theme={{ packs: [], policy: over.policy ?? "all" }}
      />
    </PrefsProvider>
  );
const mount = (over: Parameters<typeof tree>[0] = {}) => render(tree(over));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

// The welcome's step line, as read: its name and its step (#1034).
const stepLine = () => document.querySelector("[data-welcome-step]")?.textContent?.replace(/\s+/g, " ") ?? null;

describe("the welcome (#644)", () => {
  it("has a password set for the account replaced first, with no way past it", async () => {
    const user = userEvent.setup();
    mount({ choosePassword: true });
    expect(heading()).toBe("Choose your password");
    // The password comes before the steps, which are counted the same
    // when the welcome opens again after it (#1062).
    expect(stepLine()).toBe("Welcome, Sam · Before you start");
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    await user.type(screen.getByLabelText("The password you were given"), "given-password");
    await user.type(screen.getByLabelText("Your new password"), "my-own-password-1");
    await user.type(screen.getByLabelText("Your new password again"), "my-own-password-1");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    // The server's words, where any refusal read "Couldn't change the password".
    await screen.findByText("Current password is incorrect");
    await user.type(screen.getByLabelText("The password you were given"), "-1");
    await user.clear(screen.getByLabelText("Your new password again"));
    await user.type(screen.getByLabelText("Your new password again"), "my-own-password-2");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    screen.getByText("The two new passwords don't match.");
    await user.clear(screen.getByLabelText("Your new password again"));
    await user.type(screen.getByLabelText("Your new password again"), "my-own-password-1");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(sent.findLast((s) => s.url === "/api/password")?.body).toEqual({ current: "given-password-1", next: "my-own-password-1" });
    expect(heading()).toBe("Pick a look");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(stepLine()).toBe("Welcome, Sam · Step 1 of 2");
  });

  it("goes through a look and pins to the end, which ends the welcome", async () => {
    const user = userEvent.setup();
    mount();
    expect(heading()).toBe("Pick a look");
    expect(stepLine()).toBe("Welcome, Sam · Step 1 of 2");
    // The mode is named on screen, apart from the themes' own switch (#730).
    screen.getByRole("heading", { level: 2, name: "Light or dark" });
    screen.getByRole("group", { name: "Light or dark" });
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(heading()).toBe("Pin what you use");
    // Nothing pinned yet: the way on is Skip.
    screen.getByRole("button", { name: "Skip" });
    await user.click(screen.getByRole("button", { name: "Plex" }));
    await user.click(screen.getByRole("button", { name: "Wiki" }));
    expect(screen.getByRole("button", { name: "Plex" }).getAttribute("aria-pressed")).toBe("true");
    screen.getByText("2 apps pinned.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual(["plex", "wiki"]);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(heading()).toBe("You're set, Sam");
    screen.getByText(/2 favorites pinned\./);
    expect(sent.some((s) => s.url === "/api/account/welcome")).toBe(true);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
  });

  it("skips the rest from any step after the password", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    expect(heading()).toBe("You're set, Sam");
    expect(sent.some((s) => s.url === "/api/account/welcome")).toBe(true);
    // Nothing was chosen, so it doesn't say "everything you chose" (#1035).
    expect(screen.getByText(/What you skipped, and more, is on the My account page/)).toBeTruthy();
    expect(screen.queryByText(/Everything you chose here/)).toBeNull();
  });

  // #1062: signed in, the greeting uses the display name alone, and the
  // welcome never asked for one.
  it("asks an account with no display name for one at the end, if it likes", async () => {
    const user = userEvent.setup();
    mount({ displayName: "" });
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    expect(heading()).toBe("You're set, sam");
    await user.type(screen.getByRole("textbox", { name: /^Your name, if you like/ }), "Sam");
    await waitFor(() => expect(sent.filter((r) => r.url === "/api/account")).toEqual([{ url: "/api/account", body: { name: "Sam" } }]), { timeout: 2000 });
    await screen.findByText("Saved to your account · follows you to every device");
  });

  // #1062: a saved name refreshed /welcome, over by then, which sent the
  // page home mid-name; and the page rendered again with the name took the
  // field away.
  it("keeps the welcome where it is as the name saves, and renders the next page again for it", async () => {
    const user = userEvent.setup();
    const { rerender } = mount({ displayName: "" });
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    await user.type(screen.getByRole("textbox", { name: /^Your name, if you like/ }), "Sam");
    await screen.findByText("Saved to your account · follows you to every device", undefined, { timeout: 2000 });
    expect(routed).toEqual([]);
    // As a render of the page with the account's new name would give it.
    rerender(tree({ displayName: "Sam" }));
    expect((screen.getByRole("textbox", { name: /^Your name, if you like/ }) as HTMLInputElement).value).toBe("Sam");
    await user.click(screen.getByRole("link", { name: "Go to your dashboard" }));
    await waitFor(() => expect(routed).toEqual(["push /", "refresh"]));
  });

  it("sends a name still waiting out its pause before leaving", async () => {
    const user = userEvent.setup();
    mount({ displayName: "" });
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    await user.type(screen.getByRole("textbox", { name: /^Your name, if you like/ }), "Sam");
    await user.click(screen.getByRole("link", { name: "Open My account" }));
    await waitFor(() => expect(routed).toEqual(["push /account", "refresh"]));
    expect(sent.filter((r) => r.url === "/api/account")).toEqual([{ url: "/api/account", body: { name: "Sam" } }]);
  });

  it("doesn't ask an account that has a display name", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    expect(heading()).toBe("You're set, Sam");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("leaves the look out where the site's theme is fixed", () => {
    mount({ policy: "none" });
    expect(heading()).toBe("Pin what you use");
  });

  // #709: on a phone's two columns the names broke mid-word ("Prowlar/r").
  // jsdom lays nothing out, so this holds the rule the grid's names follow:
  // two lines at most, broken only between words, an ellipsis on a line
  // that runs over.
  it("wraps a pin's name between words only, with an ellipsis where it runs over", () => {
    mount({ policy: "none" });
    const name = screen.getByRole("button", { name: APPS[0].name }).querySelector("span:not([aria-hidden])")!;
    expect(name.textContent).toBe(APPS[0].name);
    const classes = name.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["line-clamp-2", "text-ellipsis"]));
    expect(classes.filter((c) => /break-(words|all)/.test(c))).toEqual([]);
  });

  it("offers a passkey where one can be made, or Not now", async () => {
    const user = userEvent.setup();
    webAuthn = true;
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    mount({ policy: "none" });
    // Not counted until it's known whether a passkey is a step, so the
    // count doesn't change as it's read (#1062).
    expect(stepLine()).toBe("Welcome, Sam");
    await waitFor(() => expect(stepLine()).toBe("Welcome, Sam · Step 1 of 2"));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(heading()).toBe("Add a passkey");
    screen.getByRole("button", { name: "Not now" });
    await user.click(screen.getByRole("button", { name: "Add a passkey" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    screen.getByText(/Your passkey signs you in/);
  });

  it("leaves the passkey out where one can't work, as at an IP address", async () => {
    webAuthn = true;
    passkeyHost = "192.168.1.20";
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    mount({ policy: "none" });
    await new Promise((r) => setTimeout(r, 20));
    expect(stepLine()).toBe("Welcome, Sam · Step 1 of 1");
  });

  // #1047: left part-way, it came back on every new browser.
  it("is set aside when it's left part-way, but not at its password", () => {
    const left = mount();
    expect(sent.filter((r) => r.url === "/api/account/welcome")).toHaveLength(0);
    left.unmount();
    expect(sent.filter((r) => r.url === "/api/account/welcome")).toHaveLength(1);

    sent = [];
    const atPassword = mount({ choosePassword: true });
    atPassword.unmount();
    expect(sent.filter((r) => r.url === "/api/account/welcome")).toHaveLength(0);
  });

  // A phone may close a page it has put away without another word.
  it("is set aside once it's out of sight, too", () => {
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      mount();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(sent.filter((r) => r.url === "/api/account/welcome")).toHaveLength(0);
      state.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      expect(sent.filter((r) => r.url === "/api/account/welcome")).toHaveLength(1);
    } finally {
      state.mockRestore();
    }
  });
});
