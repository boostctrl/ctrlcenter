import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";

// A new account's first steps (#644).
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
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

const mount = (over: { choosePassword?: boolean; policy?: "all" | "packs" | "none" } = {}) =>
  render(
    <PrefsProvider defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }} weatherEnabled={false} defaultTheme={THEME} account={{ id: "sam", name: "Sam" }}>
      <WelcomeFlow name="Sam" choosePassword={over.choosePassword ?? false} apps={APPS} theme={{ packs: [], policy: over.policy ?? "all" }} />
    </PrefsProvider>
  );
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("the welcome (#644)", () => {
  it("has a password set for the account replaced first, with no way past it", async () => {
    const user = userEvent.setup();
    mount({ choosePassword: true });
    expect(heading()).toBe("Choose your password");
    screen.getByText("Welcome, Sam · Step 1 of 3");
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    await user.type(screen.getByLabelText("The password you were given"), "given-password-1");
    await user.type(screen.getByLabelText("Your new password"), "my-own-password-1");
    await user.type(screen.getByLabelText("Your new password again"), "my-own-password-2");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    screen.getByText("The two new passwords don't match.");
    await user.clear(screen.getByLabelText("Your new password again"));
    await user.type(screen.getByLabelText("Your new password again"), "my-own-password-1");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(sent.find((s) => s.url === "/api/password")?.body).toEqual({ current: "given-password-1", next: "my-own-password-1" });
    expect(heading()).toBe("Pick a look");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("goes through a look and pins to the end, which ends the welcome", async () => {
    const user = userEvent.setup();
    mount();
    expect(heading()).toBe("Pick a look");
    screen.getByText("Welcome, Sam · Step 1 of 2");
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
    screen.getByText(/2 favorites first on every board/);
    expect(sent.some((s) => s.url === "/api/account/welcome")).toBe(true);
    expect(screen.getByRole("link", { name: "Go to your dashboard" }).getAttribute("href")).toBe("/");
  });

  it("skips the rest from any step after the password", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Skip the rest" }));
    expect(heading()).toBe("You're set, Sam");
    expect(sent.some((s) => s.url === "/api/account/welcome")).toBe(true);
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
    await screen.findByText("Welcome, Sam · Step 1 of 2");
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
    screen.getByText("Welcome, Sam · Step 1 of 1");
  });
});
