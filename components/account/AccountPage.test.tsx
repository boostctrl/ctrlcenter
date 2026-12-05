import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import type { AccountView } from "./AccountPage";

// Your own settings in one place (#638), with the account page's tests
// (#423, #449, #578, #581) carried over.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));
// The theme builder has its own tests.
vi.mock("@/components/ThemeBuilder", () => ({ default: () => <p>Theme builder</p> }));

const { default: AccountPage } = await import("./AccountPage");

const THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const APPS = [
  { id: "plex", name: "Plex", subtitle: "Movies", icon: "" },
  { id: "nas", name: "NAS", subtitle: "", icon: "" },
  { id: "wiki", name: "Wiki", subtitle: "", icon: "" },
];

// Each with the cards on it a member may hide on their home board (#716).
const BOARDS = [
  { id: "home", name: "Home", cards: [{ id: "clocks", name: "World clocks" }] },
  { id: "media", name: "Media", cards: [{ id: "notes", name: "This week" }] },
];
const GROUPS = [{ id: "tools", name: "Tools" }];
const WIDGETS = [
  { id: "media", name: "Media" },
  { id: "notes", name: "This week" },
  { id: "clocks", name: "World clocks" },
];

type Options = Partial<AccountView> & {
  passkeys?: { id: string; name: string }[];
  section?: string;
  visitor?: boolean;
  // The tokens /api/tokens lists.
  tokenList?: { id: string; name: string }[];
};
let sent: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/account");
  // jsdom has no matchMedia; the look asks it for the device's mode.
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});
afterEach(() => vi.unstubAllGlobals());

const mount = ({ passkeys = [], section, visitor, tokenList = [], ...over }: Options = {}) => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") sent.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/passkeys") {
        return Response.json({ host: "dash.test", passkeys: passkeys.map((p) => ({ ...p, rpId: "dash.test", createdAt: 1, lastUsedAt: null })) });
      }
      if (url.startsWith("/api/sessions")) return Response.json({ sessions: [{ id: "s1", current: true, userAgent: "", createdAt: 1, lastSeenAt: 1 }], idleHours: 24 });
      if (url.startsWith("/api/tokens")) {
        return Response.json({
          tokens: tokenList.map((t) => ({ ...t, account: "sam", scope: "read", createdAt: 1, expiresAt: null, lastUsedAt: null })),
        });
      }
      return Response.json({ ok: true });
    })
  );
  const account: AccountView = {
    id: "sam",
    name: "Sam",
    role: "member",
    groups: ["family"],
    isAdmin: false,
    twoFactorEnabled: false,
    twoFactorRequired: false,
    passkeyCount: passkeys.length,
    tokens: tokenList.length,
    envPassword: false,
    mustChangePassword: false,
    welcome: false,
    provider: null,
    ...over,
  };
  return render(
    <PrefsProvider
      defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric" }}
      weatherEnabled={false}
      defaultTheme={THEME}
      account={visitor ? null : { id: account.id, name: account.name }}
    >
      <AccountPage
        account={visitor ? null : account}
        section={section}
        apps={APPS}
        boards={visitor ? [] : BOARDS}
        groups={visitor ? [] : GROUPS}
        widgets={visitor ? [] : WIDGETS}
        theme={{ packs: [], policy: "all" }}
      />
    </PrefsProvider>
  );
};
const tab = (name: RegExp | string) => screen.getByRole("tab", { name });
// Every section is in the page; only the open one shows (and a hidden one
// has no name to find it by).
const IDS: Record<string, string> = {
  Profile: "profile",
  Look: "look",
  Preferences: "preferences",
  "Your dashboard": "dashboard",
  Favorites: "dashboard",
  "Sign-in": "sign-in",
  Sessions: "sessions",
  "API tokens": "tokens",
};
const panel = (title: string) => {
  const el = document.getElementById(`you-panel-${IDS[title]}`) as HTMLElement;
  expect(el.getAttribute("role")).toBe("tabpanel");
  return el;
};

describe("My account: one page for your own settings (#638)", () => {
  it("lists an account's sections down the side, each saying where it stands, and opens one at a time", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.getAllByRole("tab").map((t) => t.firstChild!.textContent)).toEqual([
      "Profile",
      "Look",
      "Preferences",
      "Your dashboard",
      "Sign-in",
      "Sessions",
    ]);
    expect(tab(/^Profile/).textContent).toBe("ProfileSam");
    expect(tab(/^Sign-in/).textContent).toBe("Sign-inPassword only");
    await waitFor(() => expect(tab(/^Sessions/).textContent).toBe("Sessions1 signed in"));
    expect(tab(/^Profile/).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: "Sam", level: 1 })).toBeDefined();
    screen.getByText("Synced to your account");

    await user.click(tab(/^Preferences/));
    expect(panel("Preferences").hidden).toBe(false);
    expect(panel("Profile").hidden).toBe(true);
    expect(window.location.search).toBe("?section=preferences");
    // Up and down the list from the keyboard.
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(tab(/^Your dashboard/));
    expect(panel("Your dashboard").hidden).toBe(false);
  });

  it("opens on the section the address names", () => {
    mount({ section: "sessions" });
    expect(panel("Sessions").hidden).toBe(false);
  });

  // #718: API tokens are for whoever runs the install.
  it("gives an admin API tokens, to make and revoke", async () => {
    mount({ role: "admin", isAdmin: true, section: "tokens" });
    await waitFor(() => expect(tab(/^API tokens/).textContent).toBe("API tokensNone yet"));
    expect(panel("API tokens").hidden).toBe(false);
    within(panel("API tokens")).getByRole("button", { name: "Make token" });
  });

  it("gives a member no API tokens, and opens the first section for a link to them", () => {
    mount({ section: "tokens" });
    expect(screen.queryByRole("tab", { name: /^API tokens/ })).toBeNull();
    expect(panel("Profile").hidden).toBe(false);
  });

  it("lets a member see and revoke the tokens they made before, and make no more", async () => {
    mount({ section: "tokens", tokenList: [{ id: "t1", name: "Home Assistant" }] });
    await waitFor(() => expect(tab(/^API tokens/).textContent).toBe("API tokens1 token"));
    const tokens = panel("API tokens");
    expect(tokens.textContent).toContain("only an admin can make one");
    await within(tokens).findByRole("button", { name: "Revoke" });
    expect(within(tokens).queryByRole("button", { name: "Make token" })).toBeNull();
  });

  it("shows a visitor Settings: the look, preferences and favorites, kept in this browser, and a way to sign in", () => {
    mount({ visitor: true });
    expect(screen.getAllByRole("tab").map((t) => t.firstChild!.textContent)).toEqual(["Look", "Preferences", "Favorites"]);
    expect(screen.getByRole("heading", { name: "Your settings", level: 1 })).toBeDefined();
    screen.getByText("Saved in this browser only. Sign in to keep them on every device.");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=/account");
    expect(within(panel("Look")).getByText("Saved in this browser")).toBeDefined();
    expect(within(panel("Look")).queryByRole("button", { name: "Save now" })).toBeNull();
    // A visitor names their own greeting.
    within(panel("Preferences")).getByRole("textbox", { name: "Greeting name", hidden: true });
  });

  it("points a signed-in account's greeting at its profile", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    expect(prefs.queryByRole("textbox", { name: "Greeting name" })).toBeNull();
    prefs.getByText(/Uses your display name/);
    await user.click(prefs.getByRole("button", { name: "Profile" }));
    expect(panel("Profile").hidden).toBe(false);
  });

  // #727: the browser's zone was shown in the field as if it had been typed.
  it("keeps only a chosen time zone in the field", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const field = within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }) as HTMLInputElement;
    expect(field.value).toBe("");
    await waitFor(() => expect(field.placeholder).not.toBe(""));
    await user.type(field, "Asia/Tokyo");
    expect(field.value).toBe("Asia/Tokyo");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!).timezone).toBe("Asia/Tokyo");
    expect(within(panel("Preferences")).queryByRole("button", { name: "Keep this browser's" })).toBeNull();
  });

  it("orders, unpins and adds favorites", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex", "nas", "gone"]));
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    const names = () => dash.getAllByRole("listitem").map((li) => li.querySelector(".font-medium")!.textContent);
    await waitFor(() => expect(names()).toEqual(["Plex", "NAS"]));
    expect(tab(/^Your dashboard/).textContent).toBe("Your dashboard2 favorites");
    await user.click(dash.getByRole("button", { name: "Move NAS up" }));
    expect(names()).toEqual(["NAS", "Plex"]);
    // A pin for an app that's gone keeps its place, out of sight.
    expect(JSON.parse(localStorage.getItem("ctrlcenter:favorites")!)).toEqual(["nas", "plex", "gone"]);
    await user.click(dash.getByRole("button", { name: "Unpin Plex" }));
    await user.selectOptions(dash.getByRole("combobox", { name: "App to add to your favorites" }), "Wiki");
    await user.click(dash.getByRole("button", { name: "Add" }));
    expect(names()).toEqual(["NAS", "Wiki"]);
  });

  it("chooses a start board, and shows again what was hidden (#643)", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["nas"], hiddenGroups: ["tools"] }));
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    await waitFor(() => dash.getByRole("button", { name: "Show NAS" }));
    expect(tab(/^Your dashboard/).textContent).toBe("Your dashboardNo favorites · 2 hidden");
    dash.getByRole("button", { name: "Show Tools" });
    await user.selectOptions(dash.getByRole("combobox", { name: "Start board" }), "Media");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!).start).toBe("media");
    await user.click(dash.getByRole("button", { name: "Show NAS" }));
    expect(dash.queryByRole("button", { name: "Show NAS" })).toBeNull();
    await user.click(dash.getByRole("button", { name: "Back to the site's layout" }));
    dash.getByText(/Nothing hidden/);
    await user.selectOptions(dash.getByRole("combobox", { name: "Start board" }), "Home (the site's first)");
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBeNull();
  });

  // #716: the cards hidden from the board this account's / opens.
  it("shows again a card hidden from the home board, whichever board that is", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: [], hiddenGroups: ["clocks", "notes"] }));
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    await waitFor(() => dash.getByRole("button", { name: "Show World clocks" }));
    expect(dash.queryByRole("button", { name: "Show This week" })).toBeNull();
    expect(tab(/^Your dashboard/).textContent).toBe("Your dashboardNo favorites · 1 hidden");
    await user.selectOptions(dash.getByRole("combobox", { name: "Start board" }), "Media");
    dash.getByRole("button", { name: "Show This week" });
    expect(dash.queryByRole("button", { name: "Show World clocks" })).toBeNull();
    await user.click(dash.getByRole("button", { name: "Show This week" }));
    expect(JSON.parse(localStorage.getItem("ctrlcenter:dashboard")!).hiddenGroups).toEqual(["clocks"]);
  });

  it("makes My board, fills it with the site's widgets in order, and removes it (#643)", async () => {
    const user = userEvent.setup();
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    const stored = () => JSON.parse(localStorage.getItem("ctrlcenter:dashboard") ?? "{}").mine;
    await user.click(dash.getByRole("button", { name: "Make my board" }));
    expect(stored()).toEqual([]);
    const add = async (name: string) => {
      await user.selectOptions(dash.getByRole("combobox", { name: "Widget to add to My board" }), name);
      await user.click(dash.getAllByRole("button", { name: "Add" }).at(-1)!);
    };
    await add("World clocks");
    await add("Media");
    expect(stored()).toEqual(["clocks", "media"]);
    await user.click(dash.getByRole("button", { name: "Move Media up" }));
    expect(stored()).toEqual(["media", "clocks"]);
    await user.click(dash.getByRole("button", { name: "Take World clocks off My board" }));
    expect(stored()).toEqual(["media"]);
    expect(dash.getByRole("link", { name: "Open My board" }).getAttribute("href")).toBe("/mine");
    await user.click(dash.getByRole("button", { name: "Remove my board" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove my board" }));
    expect(stored()).toBeUndefined();
    dash.getByRole("button", { name: "Make my board" });
  });

  it("sends My board to the account even when the page isn't syncing, and says when it couldn't (#654)", async () => {
    const user = userEvent.setup();
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    // The page isn't syncing (no account copy came with it): the key goes
    // on its own.
    await user.click(dash.getByRole("button", { name: "Make my board" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/account/prefs", method: "PATCH", body: { values: { "ctrlcenter:dashboard": expect.stringContaining('"mine":[]') } } });
    expect(dash.queryByRole("alert")).toBeNull();
    // The account can't be reached: it says so.
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "down" }, { status: 503 }));
    await user.selectOptions(dash.getByRole("combobox", { name: "Widget to add to My board" }), "Media");
    await user.click(dash.getAllByRole("button", { name: "Add" }).at(-1)!);
    expect(dash.getByRole("alert").textContent).toBe("Couldn't save that to your account. Try again in a moment.");
  });

  it("offers a visitor no My board, start board or hidden list", () => {
    mount({ visitor: true, section: "dashboard" });
    const favorites = within(panel("Favorites"));
    expect(favorites.queryByRole("button", { name: "Make my board" })).toBeNull();
    expect(favorites.queryByRole("combobox", { name: "Start board" })).toBeNull();
    expect(favorites.queryByText("Hidden")).toBeNull();
  });

  it("sends a new account on to its welcome once a required second factor is set up (#644)", () => {
    mount({ welcomePending: true, section: "sign-in" });
    const signIn = within(panel("Sign-in"));
    expect(signIn.getByRole("link", { name: "Continue" }).getAttribute("href")).toBe("/welcome");
  });

  it("shows the account's role and groups as set by an admin", () => {
    mount({ groups: ["family", "media"] });
    const profile = within(panel("Profile"));
    for (const chip of ["Member", "family", "media"]) profile.getByText(chip);
  });
});

describe("My account: sign-in (#449, #578)", () => {
  it("opens on Sign-in for an account held for a second factor, and says a passkey would do", () => {
    mount({ twoFactorRequired: true });
    expect(panel("Sign-in").hidden).toBe(false);
    expect(screen.getByText(/An admin requires two-factor authentication for your account\. Set up an authenticator app or add a passkey below/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Enable" })).toBeDefined();
  });

  it("offers no way to turn a required second factor off", () => {
    mount({ twoFactorEnabled: true, twoFactorRequired: true, section: "sign-in" });
    expect(screen.queryByText(/An admin requires two-factor authentication/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    expect(screen.getByText(/required for your account by an admin/)).toBeDefined();
  });

  it("leaves an account without the requirement as it was", () => {
    mount({ twoFactorEnabled: true, section: "sign-in" });
    expect(screen.getByRole("button", { name: "Disable" })).toBeDefined();
  });

  // #575: the passkey it already has counts; what's missing is a sign-in
  // made with it.
  it("tells an account that has a passkey to sign in with it, not to set two-factor up again", async () => {
    mount({ twoFactorRequired: true, passkeys: [{ id: "p1", name: "Phone" }], section: "sign-in" });
    expect(screen.queryByText(/Set up an authenticator app or add a passkey below/)).toBeNull();
    expect(screen.getByText(/your passkey counts\. You signed in with your password alone this time/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Sign in with your passkey" }).getAttribute("href")).toBe("/login");
    await waitFor(() => expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor on: a passkey"));
  });

  it("holds the password, authenticator app and passkeys, and sums the second factor up", () => {
    const { unmount } = mount({ section: "sign-in" });
    const signIn = within(panel("Sign-in"));
    signIn.getByText("Your password");
    signIn.getByText("Two-factor authentication");
    signIn.getByText("Passkeys");
    expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor off");
    unmount();
    mount({ twoFactorEnabled: true, section: "sign-in" });
    expect(document.querySelector("[data-second-factor]")!.textContent).toBe("Two-factor on: authenticator app");
    expect(tab(/^Sign-in/).textContent).toBe("Sign-inTwo-factor on: authenticator app");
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
    expect(screen.getByText(/Your password is set, and you're signed in\. Add an authenticator app below/)).toBeDefined();
    unmount();
    mount({ welcome: true, twoFactorEnabled: true });
    expect(screen.getByText("Your password is set, and you're signed in.")).toBeDefined();
  });

  it("tells an admin where everyone's sessions are, and every session's button says Sign out", async () => {
    const { unmount } = mount({ isAdmin: true, role: "admin", section: "sessions" });
    expect(within(panel("Sessions")).getByText(/Only your own; Admin → Security lists everyone's/)).toBeDefined();
    unmount();
    mount({ section: "sessions" });
    expect(within(panel("Sessions")).queryByText(/Admin → Security/)).toBeNull();
    await waitFor(() => expect(within(panel("Sessions")).getAllByRole("button", { name: "Sign out" }).length).toBeGreaterThan(0));
  });
});

describe("My account: the profile (#581)", () => {
  it("shows the sign-in name as fixed, and saves the display name as it is typed", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    const profile = within(panel("Profile"));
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
    const profile = within(panel("Profile"));
    const saveNow = profile.getByRole("button", { name: "Save now" }) as HTMLButtonElement;
    expect(saveNow.disabled).toBe(true);
    await user.type(profile.getByRole("textbox", { name: /^Display name/ }), "!");
    await user.click(saveNow);
    await waitFor(() => expect(sent.filter((s) => s.url === "/api/account")).toEqual([{ url: "/api/account", method: "PATCH", body: { name: "Sam!" } }]), {
      timeout: 300,
    });
  });
});
