import { describe, it, expect, vi, afterAll, afterEach, beforeEach } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { cloneElement } from "react";
import { PrefsProvider, type DefaultTheme } from "@/components/PrefsProvider";
import type { AccountView } from "./AccountPage";
import type { NotificationChoices } from "./NotificationsSection";
import { readLocalPrefs } from "@/lib/account-prefs-client";
import { fingerprint } from "@/lib/fingerprint";

// Your own settings in one place (#638), with the account page's tests
// (#423, #449, #578, #581) carried over.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  useSearchParams: () => query,
}));
// The address's query, as the router has it: another one at each move.
let query = new URLSearchParams();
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
  // Widgets on the site besides the usual ones.
  extraWidgets?: { id: string; name: string }[];
  notifications?: NotificationChoices;
  // There are stories they can read here.
  reads?: boolean;
  // The keys the page-load script found a change made here wasn't kept for.
  replaced?: string[];
  // Of those, which of the dashboard's single choices.
  replacedChoices?: { start?: string | null; mine?: boolean; prefs?: string[] };
  // The account's copy didn't come with the page, so it doesn't sync.
  unsynced?: boolean;
  // How the account answers a send of preferences, if not at once.
  prefsAnswer?: () => Promise<Response>;
  // What the account holds, if not what this browser does.
  accountValues?: Record<string, string>;
};
let sent: { url: string; method: string; body: unknown }[];

// The browser's zone, which is the process's: UTC, the site's here, as on
// CI's machines, wherever the tests run (a browser elsewhere is offered its
// own zone), unless a test sets another. Node takes a change to TZ at once,
// and each test file runs in a process of its own.
const machineZone = process.env.TZ;
const inZone = (zone: string) => {
  process.env.TZ = zone;
};
afterAll(() => {
  if (machineZone === undefined) delete process.env.TZ;
  else process.env.TZ = machineZone;
});

beforeEach(() => {
  inZone("UTC");
  localStorage.clear();
  window.history.replaceState(null, "", "/account");
  // jsdom has no matchMedia; the look asks it for the device's mode.
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__ccAccountPrefs;
});

// The page's one save line (#1043), at the foot of the open section; and what
// a screen reader is told as it changes (#1110).
const line = () => document.querySelector<HTMLElement>("[data-save-bar]")!;
const says = () => line().querySelector("span")!.textContent;
const heard = () => screen.getAllByRole("status").map((el) => el.textContent).join("");

const mount = ({ passkeys = [], extraWidgets = [], section, visitor, tokenList = [], notifications, replaced, replacedChoices, unsynced, prefsAnswer, accountValues, reads, ...over }: Options = {}) => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") sent.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/account/prefs" && prefsAnswer && init?.method && init.method !== "GET") return prefsAnswer();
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
  // The page-load script's word that this browser holds the account's
  // copy (#637), so the page syncs.
  if (!visitor && !unsynced) {
    localStorage.setItem("ctrlcenter:account", account.id);
    window.__ccAccountPrefs = { id: account.id, values: accountValues ?? readLocalPrefs(), state: "ok", ...(replaced ? { replaced: true, replacedKeys: replaced, replacedChoices } : {}) };
  }
  const page = (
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
        widgets={visitor ? [] : [...WIDGETS, ...extraWidgets]}
        notifications={notifications ?? null}
        reads={reads}
        theme={{ packs: [], policy: "all" }}
      />
    </PrefsProvider>
  );
  const shown = render(page);
  // The same page, drawn again.
  return { ...shown, again: () => shown.rerender(cloneElement(page)) };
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
  Notifications: "notifications",
};
const panel = (title: string) => {
  const el = document.getElementById(`you-panel-${IDS[title]}`) as HTMLElement;
  expect(el.getAttribute("role")).toBe("tabpanel");
  return el;
};

// Gone to while it's open: the site's search and a link in a section left the
// page on the section it had, as only the first address was read. And the
// keyboard stayed on the search (the keyboard-only persona, #1402).
describe("an address gone to", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  const page = (at: string) => {
    window.history.replaceState(null, "", at);
    query = new URLSearchParams(window.location.search);
  };
  it("opens the section it names, on the row a search was about, and says that once", async () => {
    page("/account?section=preferences&at=clock");
    mount({ section: "preferences" });
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("you-row-clock")));
    expect(window.location.search).toBe("?section=preferences");
  });

  it("goes to the section's title for one that isn't there", async () => {
    // No weather on this site.
    page("/account?section=preferences&at=weather");
    mount({ section: "preferences" });
    await waitFor(() => expect(document.activeElement).toBe(within(panel("Preferences")).getByRole("heading", { name: "Preferences" })));
  });

  it("follows one gone to while the page is open, and leaves a section chosen here alone", async () => {
    page("/account?section=look");
    const { again } = mount({ section: "look" });
    act(() => tab(/^Preferences/).click());
    expect(panel("Preferences").hidden).toBe(false);
    page("/account?section=look&at=motion");
    act(() => tab(/^Preferences/).focus());
    again();
    await waitFor(() => expect(panel("Look").hidden).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("you-row-motion")));
  });

  it("leaves an account held for a new password where it must sign in", () => {
    page("/account?section=look&at=motion");
    mount({ section: "look", mustChangePassword: true });
    expect(panel("Sign-in").hidden).toBe(false);
  });
});

// A link with a theme in it (#329) opened Profile, or on a phone the list,
// with what came of it said in Look, unseen (#1353).
describe("a link that carries a theme", () => {
  it.each([[false], [true]])("opens Look, which answers it (a visitor: %s)", (visitor) => {
    window.history.replaceState(null, "", "/account#theme=ctc1.cut");
    mount({ visitor });
    expect(panel("Look").hidden).toBe(false);
    // Full screen on a phone, as any link to a section is.
    expect(tab(/^Look/).parentElement!.className).toContain("max-md:hidden");
    expect(window.location.search).toBe("?section=look");
    // The code's still there for the theme builder to read.
    expect(window.location.hash).toBe("#theme=ctc1.cut");
  });

  // #1371: only loading the page read it, and pasting one over the address of
  // the page that's open doesn't load it again.
  it("opens Look when it's pasted while the page is open, whether or not the theme builder has read it by then", async () => {
    window.history.replaceState(null, "", "/account?section=preferences");
    const read = () => window.history.replaceState(null, "", window.location.pathname + window.location.search);
    window.addEventListener("hashchange", read);
    mount();
    for (const code of ["ctc1.cut", "ctc1.cut", "ctc1.other"]) {
      act(() => tab(/^Profile/).click());
      expect(panel("Look").hidden).toBe(true);
      window.location.hash = `#theme=${code}`;
      await waitFor(() => expect(panel("Look").hidden).toBe(false));
      expect(window.location.hash).toBe("");
      expect(window.location.search).toBe("?section=look");
    }
    window.removeEventListener("hashchange", read);
  });

  it("leaves an account held for two-factor where it must sign in", async () => {
    window.history.replaceState(null, "", "/account#theme=ctc1.cut");
    mount({ mustChangePassword: true });
    expect(panel("Sign-in").hidden).toBe(false);
    window.location.hash = "#theme=ctc1.other";
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
    expect(panel("Sign-in").hidden).toBe(false);
  });
});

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
    screen.getByText("Saved to your account");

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

  // #1225: with only 12-hour and 24-hour, pressing the site's own made it
  // yours, and nothing but Reset all settings went back.
  it("keeps the site's clock until one is chosen, and goes back to it", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    const pressed = () => within(prefs.getAllByRole("group", { name: "Clock" })[0]).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true")!.textContent;
    const kept = () => (JSON.parse(localStorage.getItem("ctrlcenter:prefs") ?? "{}") as { timeFormat?: string }).timeFormat;
    expect(pressed()).toBe("As the site");
    prefs.getByText("The site has it as 9:00 PM.");
    await user.click(prefs.getByRole("button", { name: "24-hour" }));
    expect(pressed()).toBe("24-hour");
    expect(kept()).toBe("24h");
    await user.click(within(prefs.getAllByRole("group", { name: "Clock" })[0]).getByRole("button", { name: "As the site" }));
    expect(pressed()).toBe("As the site");
    expect(kept()).toBeUndefined();
  });

  it("keeps the site's weeks and where it opens apps until one is chosen (#1407, #1408)", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    const kept = () => JSON.parse(localStorage.getItem("ctrlcenter:prefs") ?? "{}") as { weekStart?: string; openApps?: string };
    prefs.getByText("The site has them start on Sunday.");
    prefs.getByText(/The site opens them in a new tab\.$/);
    await user.click(prefs.getByRole("button", { name: "Monday" }));
    await user.click(prefs.getByRole("button", { name: "The same tab" }));
    expect(kept()).toMatchObject({ weekStart: "monday", openApps: "same-tab" });
    for (const name of ["Weeks start on", "Open apps in"]) await user.click(within(prefs.getAllByRole("group", { name })[0]).getByRole("button", { name: "As the site" }));
    expect(kept()).not.toHaveProperty("weekStart");
    expect(kept()).not.toHaveProperty("openApps");
  });

  it("asks where stories open once there are some, and keeps it (#1431)", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    expect(within(panel("Preferences")).queryByRole("group", { name: "Open stories" })).toBeNull();
    cleanup();
    mount({ section: "preferences", reads: true });
    const row = within(within(panel("Preferences")).getAllByRole("group", { name: "Open stories" })[0]);
    expect(row.getByRole("button", { name: "Here" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(row.getByRole("button", { name: "On their sites" }));
    expect(row.getByRole("button", { name: "On their sites" }).getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs") ?? "{}")).toMatchObject({ openStories: "site" });
  });

  it("gives the Look Mode buttons capitalized accessible names matching what is shown", () => {
    mount({ section: "look" });
    const look = within(panel("Look"));
    expect(look.getByRole("button", { name: "System" })).toBeDefined();
    expect(look.getByRole("button", { name: "Light" })).toBeDefined();
    expect(look.getByRole("button", { name: "Dark" })).toBeDefined();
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

  it("leaves the synced preferences' save line off Notifications, which saves on its own", () => {
    mount({
      section: "notifications",
      notifications: {
        apps: [{ id: "plex", name: "Plex" }],
        following: [],
        announcements: false,
        checks: true,
        emailOffered: false,
        email: { address: "", confirmed: false, on: false, pending: false },
        quiet: { enabled: false, start: "22:00", end: "07:00" },
        zone: "UTC",
        ownZone: true,
      },
    });
    const notifications = panel("Notifications");
    expect(notifications.textContent).toContain("each change is saved as you make it");
    expect(within(notifications).queryByRole("button", { name: "Save now" })).toBeNull();
    expect(notifications.textContent).not.toContain("Saved to your account");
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

  // #1480: on a phone nothing said so, and elsewhere only the section's foot.
  it("tells a visitor a change is kept, for a moment, in sight", async () => {
    const user = userEvent.setup();
    mount({ visitor: true, section: "look" });
    const strip = () => document.querySelector<HTMLElement>("[data-save-strip]");
    const bar = () => document.querySelector("#you-panel-look [data-save-bar]")!;
    await act(() => new Promise((r) => setTimeout(r, 50)));
    // Not as the page comes.
    expect(strip()).toBeNull();
    expect(bar().className).not.toContain("sticky");
    await user.click(panel("Look").querySelector<HTMLElement>("button[aria-pressed='false']")!);
    await waitFor(() => expect(strip()?.textContent).toBe("Saved in this browser"));
    expect(within(strip()!).queryByRole("button")).toBeNull();
    expect(bar().className).toContain("sticky");
    expect(within(bar() as HTMLElement).queryByRole("button")).toBeNull();
    screen.getByText("Saved in this browser", { selector: "[role=status]" });
    await waitFor(() => expect(strip()).toBeNull(), { timeout: 6000 });
    expect(bar().textContent).toBe("Saved in this browser");
  }, 15_000);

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
    // A browser in another zone than the site's (UTC).
    inZone("Europe/Berlin");
    mount({ section: "preferences" });
    const field = within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }) as HTMLInputElement;
    expect(field.value).toBe("");
    await waitFor(() => expect(field.placeholder).not.toBe(""));
    // The browser's own zone, offered by name (#1020: "Keep this browser's"
    // read as the choice of what this browser keeps).
    const own = "Use Europe/Berlin";
    await waitFor(() => within(panel("Preferences")).getByRole("button", { name: own }));
    await user.type(field, "Asia/Tokyo");
    expect(field.value).toBe("Asia/Tokyo");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!).timezone).toBe("Asia/Tokyo");
    expect(within(panel("Preferences")).queryByRole("button", { name: own })).toBeNull();
  });

  // #1038: "Berlin", typed and not picked, showed in the summary as chosen.
  // whenFree.ts: past a minute after its last input, a field holds a
  // load of the page only while it holds a draft a load would lose.
  it("marks what's kept as it's typed: a display name once saved, a time zone once it's one, quiet hours", async () => {
    const user = userEvent.setup();
    mount({
      section: "profile",
      notifications: {
        apps: [],
        following: [],
        announcements: false,
        checks: true,
        emailOffered: true,
        email: { address: "sam@example.com", confirmed: true, on: true, pending: false },
        quiet: { enabled: true, start: "22:00", end: "07:00" },
        zone: "UTC",
        ownZone: true,
      },
    });
    const name = within(panel("Profile")).getByRole("textbox", { name: /^Display name/ });
    expect(name.getAttribute("data-text-kept")).toBe("true");
    await user.type(name, "!");
    // Waiting out its pause, or on its way: a load would lose it.
    expect(name.getAttribute("data-text-kept")).toBe("false");
    await waitFor(() => expect(name.getAttribute("data-text-kept")).toBe("true"), { timeout: 3000 });
    // One the account refused is still to keep.
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "Too long" }, { status: 400 }));
    await user.type(name, "?");
    await waitFor(() => within(panel("Profile")).getByText("Too long"), { timeout: 3000 });
    expect(name.getAttribute("data-text-kept")).toBe("false");
    await user.click(tab(/^Preferences/));
    const zone = within(panel("Preferences")).getByRole("combobox", { name: "Time zone" });
    await user.type(zone, "Asia/Tok");
    expect(zone.hasAttribute("data-text-kept")).toBe(false);
    await user.type(zone, "yo");
    await waitFor(() => expect(zone.getAttribute("data-text-kept")).toBe("true"));
    const quiet = document.getElementById("you-panel-notifications")!;
    for (const label of [/^From/, /^Until/]) expect(within(quiet).getByLabelText(label).getAttribute("data-text-kept")).toBe("true");
  });

  it("marks a visitor's greeting name kept as it's typed", () => {
    mount({ section: "preferences", visitor: true });
    expect(within(panel("Preferences")).getByRole("textbox", { name: "Greeting name" }).getAttribute("data-text-kept")).toBe("true");
  });

  it("keeps a time zone typed but not picked as a draft, and says which it may mean", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    const field = prefs.getByRole("combobox", { name: "Time zone" }) as HTMLInputElement;
    await user.type(field, "Berlin");
    expect(field.value).toBe("Berlin");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => prefs.getByText(/"Berlin" isn't a time zone yet: pick one from the list, such as Europe\/Berlin\. Until then, UTC is used\./));
    expect(localStorage.getItem("ctrlcenter:prefs")).toBeNull();
    expect(tab(/^Preferences/).textContent).not.toContain("Berlin");
    // A whole zone is chosen.
    await user.clear(field);
    await user.type(field, "Europe/Berlin");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!).timezone).toBe("Europe/Berlin");
    expect(prefs.queryByText(/isn't a time zone yet/)).toBeNull();
  });

  it("doesn't offer the browser's zone when it's the site's", async () => {
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    await waitFor(() => prefs.getByText(/None chosen, so the site's, UTC, is used/));
    expect(prefs.queryByRole("button", { name: /^Use UTC/ })).toBeNull();
  });

  // #1020: signed in, an account's look and settings follow it to this
  // browser, unless this browser keeps its own.
  it("lets this browser keep its own settings instead of the account's, and follow it again", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    localStorage.setItem("ctrlcenter:account", "sam");
    localStorage.setItem("ctrlcenter:visitor", JSON.stringify({ "ctrlcenter:theme": "light" }));
    const { unmount } = mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    expect(prefs.getByRole("button", { name: "Follow my account" }).getAttribute("aria-pressed")).toBe("true");
    prefs.getByText(/as on every device you sign in on/);
    within(document.getElementById("you-panel-preferences")!).getByText("Saved to your account · follows you to every device");
    screen.getByText("Saved to your account");

    await user.click(prefs.getByRole("button", { name: "Use this browser's own" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Use this browser's own" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(localStorage.getItem("ctrlcenter:prefs-own")).toBe("sam");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:account")).toBe("sam");

    // After the reload: this browser keeps its own, and says so.
    unmount();
    reload.mockClear();
    mount({ section: "preferences" });
    let own = within(panel("Preferences"));
    await waitFor(() => expect(own.getByRole("button", { name: "Use this browser's own" }).getAttribute("aria-pressed")).toBe("true"));
    // Focus comes back to the choice, not the top of the page.
    await waitFor(() => expect(document.activeElement).toBe(own.getByRole("button", { name: "Use this browser's own" })));
    own.getByText(/What you change here stays here/);
    within(document.getElementById("you-panel-preferences")!).getByText("Saved in this browser only · it keeps its own settings");
    screen.getByText("This browser's own settings");
    expect(screen.queryByText("Saved to your account")).toBeNull();
    expect(own.queryByRole("button", { name: "Save now" })).toBeNull();
    // The dashboard still follows the account.
    await user.click(tab(/^Your dashboard/));
    expect(says()).toBe("Saved to your account · follows you to every device");
    await user.click(tab(/^Preferences/));
    own = within(panel("Preferences"));
    await user.click(own.getByRole("button", { name: "Follow my account" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Follow my account" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(localStorage.getItem("ctrlcenter:prefs-own")).toBeNull();
  });

  // #1031: an account held to Sign-in opened there after the switch, where
  // the choice wasn't shown, and focus started at the top of the page.
  it("opens on the choice after a switch, though the account would open on Sign-in", async () => {
    sessionStorage.setItem("ctrlcenter:switched-here", "account");
    mount({ section: "preferences", mustChangePassword: true });
    await waitFor(() => expect(panel("Preferences").hidden).toBe(false));
    expect(panel("Sign-in").hidden).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(within(panel("Preferences")).getByRole("button", { name: "Follow my account" })));
    expect(sessionStorage.getItem("ctrlcenter:switched-here")).toBeNull();
  });

  it("opens on Sign-in for an account held there, without a switch", () => {
    mount({ section: "preferences", mustChangePassword: true });
    expect(panel("Sign-in").hidden).toBe(false);
  });

  // The switch loads the page again; offline, that was the browser's error page.
  it("leaves this browser as it is when switching offline", async () => {
    const user = userEvent.setup();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    localStorage.setItem("ctrlcenter:account", "sam");
    mount({ section: "preferences" });
    const prefs = within(panel("Preferences"));
    await user.click(prefs.getByRole("button", { name: "Use this browser's own" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    prefs.getByText(/so nothing changed/);
    expect(localStorage.getItem("ctrlcenter:prefs-own")).toBeNull();
    onLine.mockRestore();
  });

  // #1022: it said "Saved to your account" whatever happened.
  it("says when a change couldn't be saved to the account", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const bar = within(document.getElementById("you-panel-preferences")!);
    bar.getByText("Saved to your account · follows you to every device");
    screen.getByText("Saved to your account");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "down" }, { status: 503 })));
    await user.type(within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    // On its way, the badge says so too.
    await waitFor(() => screen.getByText("Saving…"));
    // Naming where the change is (#1043), and beside it in the list.
    await waitFor(() => expect(says()).toBe("Not saved to your account yet: a change to Preferences, kept in this browser, and sent when it can be."), { timeout: 3000 });
    expect(heard()).toBe(says());
    screen.getByText("Not saved to your account yet");
    expect(tab(/^Preferences/).textContent).toContain(", a change not saved to your account yet");
    // In one piece of text with the summary, not a part of its own, which
    // a browser read with a space before its comma.
    expect(within(tab(/^Preferences/)).getByText(/^\S.*, a change not saved to your account yet$/).className).toContain("sr-only");
    expect(tab(/^Look/).textContent).not.toContain("not saved");
    // With a cloud, not the dot Sign-in's warning has (#1102).
    expect(tab(/^Preferences/).querySelector("[data-waiting]")).toBeTruthy();
    expect(tab(/^Look/).querySelector("[data-waiting]")).toBeNull();
    // Offline, that's said plainly, not as a fault.
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const zone = within(panel("Preferences")).getByRole("combobox", { name: "Time zone" });
    await user.clear(zone);
    await user.type(zone, "Europe/Berlin");
    await waitFor(() => expect(says()).toBe("You're offline: a change to Preferences is kept in this browser, and sent when you're back."), { timeout: 3000 });
    screen.getByText("Offline · kept here for now");
    onLine.mockRestore();
  });

  // The try-out of #1043: the line stood over the page whatever it said,
  // see-through, 106px over a phone's bottom bar and over half of Make my
  // board; and Save now said nothing when the account answered an error.
  it("stays in sight only while there's something to see, opaque, and says when Save now couldn't save", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    // In step: at the section's foot, covering nothing.
    expect(line().className).not.toMatch(/\bsticky\b/);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "down" }, { status: 503 })));
    await user.type(within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    await waitFor(() => expect(says()).toMatch(/^Not saved to your account yet: a change to Preferences/), { timeout: 3000 });
    // Waiting: in sight as the page scrolls, and nothing shows through it.
    expect(line().className).toMatch(/\bsticky\b/);
    expect(line().className).toContain("glass-card-solid");
    expect(line().className).not.toMatch(/backdrop-blur|_88%/);
    // Its words wrap evenly.
    expect(line().querySelector("span")!.className).toContain("text-balance");
    // Save now, while the account answers with an error, says so.
    await user.click(within(line()).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(says()).toBe("Couldn't save just now: a change to Preferences is kept in this browser, and sent when it can be."));
    expect(heard()).toBe(says());
    // Once it's saved, a moment's word, and back to the foot.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    await user.click(within(line()).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(says()).toBe("Saved to your account just now"));
    expect(line().className).toMatch(/\bsticky\b/);
    await waitFor(() => expect(line().className).not.toMatch(/\bsticky\b/), { timeout: 6000 });
    expect(says()).toBe("Saved to your account · follows you to every device");
    // In step, there's nothing to read out.
    expect(heard()).toBe("");
  }, 15_000);

  // #1110: it was worked out in each section, and one opened just after a
  // change had forgotten it.
  it("says it in whichever section is opened, a press away from the one it's in", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences", prefsAnswer: async () => Response.json({ error: "down" }, { status: 503 }) });
    await user.type(within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    await waitFor(() => expect(says()).toMatch(/^Not saved to your account yet: a change to Preferences/), { timeout: 3000 });
    // Where it is already, the section's name is only words.
    expect(within(line()).queryByRole("button", { name: "Preferences" })).toBeNull();
    // Look, and Sessions, which saves nothing itself.
    for (const other of [/^Look/, /^Sessions/]) {
      await user.click(tab(other));
      expect(says()).toMatch(/^Not saved to your account yet: a change to Preferences/);
    }
    expect(document.querySelectorAll("[data-save-bar]")).toHaveLength(1);
    await user.click(within(line()).getByRole("button", { name: "Preferences" }));
    expect(tab(/^Preferences/).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("you-title-preferences")));
  });

  // A re-review of the try-out's fixes: the band painted the design's
  // texture across its own height, so Aero's gloss and Frost's sheen made a
  // stripe of their own on it, and the card's fill at full strength.
  it("paints the stuck line opaque, with the card's fill at its opacity and no texture of its own", async () => {
    const fs = await import("node:fs/promises");
    const css = await fs.readFile(`${process.cwd()}/app/globals.css`, "utf8");
    const band = css.match(/\.glass-card-solid \{([^}]*)\}/)?.[1] ?? "";
    expect(band).toContain("background-color: var(--background)");
    expect(band).toContain("var(--surface-under)");
    expect(band).toContain("calc(100% * var(--fill-share))");
    expect(band).not.toContain("--surface-bg-image");
    // A design whose texture a band can take gives it: Console's scanlines,
    // Gradient's end; none by default.
    expect(band).toContain("var(--surface-band-image)");
    // Each block's selectors are a list (#831: a card with a look of its own).
    const token = (selector: string) =>
      css.match(new RegExp(`${selector}(?:,[^{}]*)? \\{[^}]*?--surface-band-image: ([^;]*);`))?.[1];
    expect(token(":root,\\n\\.design-preview")).toBe("none");
    expect(token("\\.design-console")).toBe("var(--surface-bg-image)");
    expect(token("\\.design-gradient")).toContain("var(--accent-to)");
  });

  // WCAG 2.4.11: on Your dashboard, 14 of 53 Tab stops ended partly under
  // the line, and 6 entirely.
  it("keeps what the keyboard reaches clear of the line while it's in sight", async () => {
    const user = userEvent.setup();
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { height: this.hidden || this.closest("[hidden]") ? 0 : 60 } as DOMRect;
    });
    // As the page's own styles have it, which jsdom hasn't.
    const css = document.head.appendChild(document.createElement("style"));
    css.textContent = ".sticky { position: sticky }";
    mount({ section: "preferences" });
    expect(document.documentElement.style.scrollPaddingBottom).toBe("");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "down" }, { status: 503 })));
    await user.type(within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    await waitFor(() => expect(document.documentElement.style.scrollPaddingBottom).toBe("68px"), { timeout: 3000 });
    // Saved, the line goes back to the section's foot, and so does the room kept for it.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(document.documentElement.style.scrollPaddingBottom).toBe(""), { timeout: 6000 });
    rect.mockRestore();
    css.remove();
  }, 15_000);

  it("says it's signed out when the session ended elsewhere, not that it'll send", async () => {
    const user = userEvent.setup();
    mount({ section: "preferences" });
    const bar = within(document.getElementById("you-panel-preferences")!);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Unauthorized" }, { status: 401 })));
    await user.type(within(panel("Preferences")).getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    await waitFor(() => expect(says()).toBe("Not saved: you've been signed out here. Sign in again, and it's sent."), { timeout: 3000 });
    expect(bar.getByRole("link", { name: "Sign in again" }).getAttribute("href")).toBe("/login");
    screen.getByText("Signed out");
  });

  // The try-out: Density set offline on a desktop 3.5 s after a phone set it
  // stayed the phone's, as the phone's reached the account first, but the
  // page said "a newer change from another device was kept".
  it("names what another device changed while a change made here waited, without calling it newer", async () => {
    mount({ section: "look", replaced: ["ctrlcenter:density"] });
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's change to Density reached your account first, so it was kept."
      )
    );
    screen.getByText("Another device's change was kept");
    expect(document.body.textContent).not.toMatch(/newer/);
  });

  // A review of the try-out's fixes: with a change on its way, the line
  // said "Saved to your account · …" and Save now was held.
  it("says a change is on its way, and what wasn't kept with it, until it's saved", async () => {
    let answered: (r: Response) => void = () => {};
    localStorage.setItem("ctrlcenter:motion", "reduce");
    localStorage.setItem("ctrlcenter:prefs-pending", JSON.stringify({ id: "sam", keys: ["ctrlcenter:motion"], base: { "ctrlcenter:motion": "theme" }, at: {} }));
    // Motion changed here, still to go as the page loads.
    mount({ section: "look", replaced: ["ctrlcenter:density"], accountValues: { "ctrlcenter:motion": "theme" }, prefsAnswer: () => new Promise((r) => (answered = r)) });
    const bar = within(document.getElementById("you-panel-look")!);
    await waitFor(() =>
      expect(says()).toBe(
        "Saving to your account… · another device's change to Density reached your account first, so it was kept."
      )
    );
    expect(bar.getByRole("button", { name: "Save now" }).getAttribute("aria-disabled")).toBe("false");
    answered(Response.json({ ok: true }));
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's change to Density reached your account first, so it was kept."
      )
    );
  });

  // The second try-out: Motion still showed the choice made here pressed
  // right above the line saying another device's was kept, for a minute and
  // more. It shows at once now (#1110).
  it("shows what the account kept at once, and puts the line away on Got it", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    mount({
      section: "look",
      // The phone left Motion as themed.
      prefsAnswer: async () => Response.json({ ok: true, conflicts: { "ctrlcenter:motion": null }, changed: {} }),
    });
    const bar = within(document.getElementById("you-panel-look")!);
    await user.click(bar.getByRole("button", { name: "Reduced" }));
    await waitFor(() => expect(says()).toBe("Another device's change to Motion reached your account first, so it was kept."), { timeout: 3000 });
    expect(bar.getByRole("button", { name: "Reduced" }).getAttribute("aria-pressed")).toBe("false");
    expect(reload).not.toHaveBeenCalled();
    // Nothing waits to be sent, so there's nothing to save.
    expect(within(line()).queryByRole("button", { name: "Save now" })).toBeNull();
    await user.click(within(line()).getByRole("button", { name: "Got it" }));
    expect(says()).toBe("Saved to your account · follows you to every device");
  });

  // The review of #1110: something too big to keep can last for weeks, and
  // over it the line never said what wasn't kept, nor let it be put away.
  it("says what wasn't kept beside something too big to keep, with Got it", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:themes", "[1]");
    localStorage.setItem("ctrlcenter:prefs-too-large", JSON.stringify({ id: "sam", key: "ctrlcenter:themes", hash: fingerprint("[1]"), message: "It came to 300 KB." }));
    mount({ section: "sessions", accountValues: {}, replaced: ["ctrlcenter:motion"] });
    const tooBig = "Saved to your account, all but a change to Look, which is too big and stays in this browser. It came to 300 KB.";
    await waitFor(() => expect(says()).toBe(`Another device's change to Motion reached your account first, so it was kept. ${tooBig}`));
    // Read here, so the other pages needn't.
    expect(localStorage.getItem("ctrlcenter:prefs-not-kept")).toBeNull();
    await user.click(within(line()).getByRole("button", { name: "Got it" }));
    expect(document.querySelector("[data-save-bar]")).toBeNull();
    await user.click(tab(/^Look/));
    expect(says()).toBe(tooBig);
  });

  it("isn't read in a tab nobody's looking at, until someone does", async () => {
    let hidden = true;
    const spy = vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    mount({ section: "look", replaced: ["ctrlcenter:motion"] });
    await waitFor(() => expect(says()).toMatch(/^Another device's change to Motion/));
    expect(localStorage.getItem("ctrlcenter:prefs-not-kept")).not.toBeNull();
    hidden = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(localStorage.getItem("ctrlcenter:prefs-not-kept")).toBeNull();
    spy.mockRestore();
  });

  // The review of #1110: the strip went from under a screen reader, which
  // started again at the top of the page; and a second Enter on Save now,
  // by then Got it, put the note away unread.
  it("keeps the keyboard's place when what held it on the line goes", async () => {
    const user = userEvent.setup();
    const scrolls: (FocusOptions | undefined)[] = [];
    const focus = HTMLElement.prototype.focus;
    const spy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, o?: FocusOptions) {
      if (this.hasAttribute("data-save-words") || this.tagName === "H2") scrolls.push(o);
      focus.call(this, o);
    });
    let answer = async () => Response.json({ error: "down" }, { status: 503 });
    mount({ section: "look", prefsAnswer: () => answer() });
    const strip = () => document.querySelector<HTMLElement>("[data-save-strip]");
    await user.click(within(document.getElementById("you-panel-look")!).getByRole("button", { name: "Reduced" }));
    await waitFor(() => expect(strip()?.textContent).toMatch(/^Not saved to your account yet/), { timeout: 3000 });
    answer = async () => Response.json({ ok: true, conflicts: { "ctrlcenter:motion": null }, changed: {} });
    within(strip()!).getByRole("button", { name: "Save now" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(strip()?.textContent).toMatch(/^Another device's change to Motion/));
    // On the words (the bar's here, where nothing is out of sight), and a
    // second Enter does nothing.
    expect(document.activeElement?.matches("[data-save-words]")).toBe(true);
    expect(document.activeElement?.textContent).toMatch(/^Another device's change to Motion/);
    await user.keyboard("{Enter}");
    expect(strip()?.textContent).toMatch(/^Another device's change to Motion/);
    // Put away, the strip goes: to the line at the section's foot.
    within(strip()!).getByRole("button", { name: "Got it" }).focus();
    await user.keyboard("{Enter}");
    expect(strip()).toBeNull();
    expect(document.activeElement).toBe(line().querySelector("[data-save-words]"));
    expect(scrolls).toEqual([{ preventScroll: true }, { preventScroll: true }]);
    spy.mockRestore();
  });

  // #1347: beside the theme builder's own bar, two of them and the menu bar
  // were 44% of a phone's screen. The class is what hides it, as jsdom
  // doesn't draw.
  it("gives way on a phone to the theme builder's bar while there's nothing to see to, with no Save now that does nothing", async () => {
    const user = userEvent.setup();
    let answer: () => Promise<Response> = async () => Response.json({ ok: true });
    mount({ section: "look", prefsAnswer: () => answer() });
    const strip = () => document.querySelector<HTMLElement>("[data-save-strip]")!;
    // On a desktop, the line at the section's foot (#1371).
    const givesWay = () => {
      const [onPhone, onDesktop] = [strip(), document.querySelector("#you-panel-look [data-save-bar]")!].map((el) => el.className.includes("[data-changed-bar]"));
      expect(onDesktop).toBe(onPhone);
      return onPhone;
    };
    const look = within(document.getElementById("you-panel-look")!);
    await user.click(look.getByRole("button", { name: "Reduced" }));
    await waitFor(() => expect(strip().textContent).toBe("Saved to your account · follows you to every device"), { timeout: 3000 });
    expect(givesWay()).toBe(true);
    answer = async () => Response.json({ error: "down" }, { status: 503 });
    await user.click(look.getAllByRole("button", { name: "As themed" })[0]);
    await waitFor(() => expect(strip().textContent).toMatch(/^Not saved to your account yet.*Save now$/), { timeout: 3000 });
    expect(givesWay()).toBe(false);
    // Asked for, what it did stays in sight, with the button that did it.
    answer = async () => Response.json({ ok: true });
    await user.click(within(strip()).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(strip().textContent).toBe("Saved to your account just nowSave now"));
    expect(givesWay()).toBe(false);
  }, 15_000);

  it("goes to the section's title, in a section with no line of its own", async () => {
    const user = userEvent.setup();
    mount({ section: "sessions", replaced: ["ctrlcenter:motion"] });
    await waitFor(() => expect(says()).toMatch(/^Another device's change/));
    within(line()).getByRole("button", { name: "Got it" }).focus();
    await user.keyboard("{Enter}");
    expect(document.querySelector("[data-save-bar]")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("you-title-sessions"));
  });

  it("names the parts of the page when several changes weren't kept, and says what it can when it can't name one", async () => {
    mount({ section: "dashboard", replaced: ["ctrlcenter:accent", "ctrlcenter:dashboard", "ctrlcenter:motion", "ctrlcenter:design"] });
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's changes to Motion, your theme and your dashboard reached your account first, so they were kept."
      )
    );
  });

  // The second try-out: "a change to your dashboard" said nothing of which.
  it("names a start board or My board another device's choice was kept over, and the start board kept", async () => {
    const { unmount } = mount({ section: "dashboard", replaced: ["ctrlcenter:dashboard"], replacedChoices: { start: "media" } });
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's change to your start board (Media) reached your account first, so it was kept."
      )
    );
    unmount();
    mount({ section: "dashboard", replaced: ["ctrlcenter:dashboard"], replacedChoices: { start: "media", mine: true } });
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's changes to your start board (Media) and My board reached your account first, so they were kept."
      )
    );
  });

  // #1110: the units, the clock and the zone are one value.
  it("names which of the preferences another device's choice was kept over", async () => {
    mount({ section: "preferences", replaced: ["ctrlcenter:prefs"], replacedChoices: { prefs: ["units", "timeFormat"] } });
    await waitFor(() => expect(says()).toBe("Another device's changes to Units and Clock reached your account first, so they were kept."));
  });

  it("says a change from another device was kept where the load couldn't say which", async () => {
    mount({ section: "look", replaced: [] });
    await waitFor(() =>
      expect(says()).toBe(
        "Another device's change reached your account first, so it was kept."
      )
    );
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

  // #1056: an app pinned on another device as it was hidden here was listed
  // under Favorites and under Hidden.
  it("leaves an app hidden from the dashboard out of its favorites, and doesn't offer it to add", () => {
    localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex", "nas"]));
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["nas"], hiddenGroups: [] }));
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    expect(within(dash.getByRole("list", { name: "Your favorites" })).getAllByRole("listitem").map((li) => li.querySelector(".font-medium")!.textContent)).toEqual([
      "Plex",
    ]);
    const add = dash.getByRole("combobox", { name: "App to add to your favorites" });
    expect(within(add).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose an app", "Wiki"]);
    within(dash.getByRole("list", { name: "Hidden from your dashboard" })).getByText("NAS");
    expect(tab(/^Your dashboard/).textContent).toBe("Your dashboard1 favorite · 1 hidden");
    // Its pin isn't gone, which nothing said.
    expect(dash.getByText("Hidden, and still pinned: NAS. It has its place back once you show it.")).toBeTruthy();
  });

  // As the Help says: the pin stays, out of sight, and the app is a
  // favorite again once it's shown.
  it("brings a pinned app that was hidden back among the favorites once it's shown", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex", "nas"]));
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: ["nas"], hiddenGroups: [] }));
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    const names = () => within(dash.getByRole("list", { name: "Your favorites" })).getAllByRole("listitem").map((li) => li.querySelector(".font-medium")!.textContent);
    expect(names()).toEqual(["Plex"]);
    await user.click(dash.getByRole("button", { name: "Show NAS" }));
    expect(names()).toEqual(["Plex", "NAS"]);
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
    await user.click(dash.getByRole("button", { name: "Back to the site's layout, on every board" }));
    dash.getByText("Everything you'd hidden is back, on every board.");
    // And its Undo (#1392).
    await user.click(dash.getByRole("button", { name: "Undo" }));
    await user.click(dash.getByRole("button", { name: "Show Tools" }));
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
    // The button goes once pressed; the keyboard goes to what takes its
    // place (#1102).
    expect(document.activeElement).toBe(dash.getByRole("combobox", { name: "Widget to add to My board" }));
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
    await user.click(dash.getByRole("button", { name: "Remove My board" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove My board" }));
    expect(stored()).toBeUndefined();
    await waitFor(() => expect(document.activeElement).toBe(dash.getByRole("button", { name: "Make my board" })));
  });

  // #1219: the board they arranged wasn't one they could start on.
  it("offers My board as the start board while there is one", async () => {
    const user = userEvent.setup();
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    const start = () => dash.getByRole("combobox", { name: "Start board" });
    const stored = () => JSON.parse(localStorage.getItem("ctrlcenter:dashboard") ?? "{}").start;
    expect(within(start()).queryByRole("option", { name: /My board/ })).toBeNull();
    await user.click(dash.getByRole("button", { name: "Make my board" }));
    await user.selectOptions(start(), "My board (only you)");
    expect(stored()).toBe("@mine");
    await user.click(dash.getByRole("button", { name: "Remove My board" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("It's your start board, so the site's first opens for you instead.");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove My board" }));
    expect(stored()).toBeUndefined();
    expect((start() as HTMLSelectElement).value).toBe("");
  });

  // #1102: a group they've hidden shows nothing on My board either.
  it("leaves a hidden group out of what My board can add", async () => {
    localStorage.setItem("ctrlcenter:dashboard", JSON.stringify({ hiddenApps: [], hiddenGroups: ["tools"], mine: [] }));
    mount({ section: "dashboard", extraWidgets: [{ id: "tools", name: "Tools" }] });
    const picker = within(panel("Your dashboard")).getByRole("combobox", { name: "Widget to add to My board" });
    await waitFor(() => expect(within(picker).queryByRole("option", { name: "Tools" })).toBeNull());
    expect(within(picker).getByRole("option", { name: "Media" })).toBeTruthy();
  });

  // #1102: every load of My account read out "Your name saves as you type".
  it("shows how the name saves without reading it out, and reads out what becomes of it", async () => {
    const user = userEvent.setup();
    mount({ section: "profile" });
    const profile = within(panel("Profile"));
    const said = () => profile.getAllByRole("status").map((el) => el.textContent).join("");
    profile.getByText("Your name saves as you type");
    expect(said()).toBe("");
    await user.type(profile.getByRole("textbox", { name: "Display name" }), "x");
    await waitFor(() => expect(said()).toBe("Saved to your account · follows you to every device"), { timeout: 3000 });
  });

  it("sends My board to the account, and leaves a change that waits to the save line (#654, #1058)", async () => {
    const user = userEvent.setup();
    mount({ section: "dashboard" });
    const dash = within(panel("Your dashboard"));
    await user.click(dash.getByRole("button", { name: "Make my board" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/account/prefs", method: "PATCH", body: { values: { "ctrlcenter:dashboard": expect.stringContaining('"mine":[]') } } });
    expect(dash.queryByRole("alert")).toBeNull();
    // The account can't be reached: it's sent again with the rest, and the
    // save line says so. The try-out found a second red line under the row
    // saying the same in more alarming words.
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "down" }, { status: 503 }));
    await user.selectOptions(dash.getByRole("combobox", { name: "Widget to add to My board" }), "Media");
    await user.click(dash.getAllByRole("button", { name: "Add" }).at(-1)!);
    await waitFor(() =>
      expect(says()).toBe("Not saved to your account yet: a change to your dashboard, kept in this browser, and sent when it can be.")
    );
    expect(dash.queryByRole("alert")).toBeNull();
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ok: true }));
    const saveNow = within(document.getElementById("you-panel-dashboard")!).getByRole("button", { name: "Save now" });
    // Offered while a change waits, and held once it's sent (#1049).
    expect(saveNow.getAttribute("aria-disabled")).toBe("false");
    await user.click(saveNow);
    await waitFor(() => expect(saveNow.getAttribute("aria-disabled")).toBe("true"));
  });

  it("sends My board on its own when the page isn't syncing, and says when it couldn't (#654)", async () => {
    const user = userEvent.setup();
    mount({ section: "dashboard", unsynced: true });
    const dash = within(panel("Your dashboard"));
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "down" }, { status: 503 }));
    await user.click(dash.getByRole("button", { name: "Make my board" }));
    // Nothing sends it again from this page: the row says so.
    await waitFor(() => expect(dash.getByRole("alert").textContent).toBe("Couldn't save that to your account. Try again in a moment."));
  });

  it("gives a favorite's description two lines on a phone (#984)", () => {
    // 44px buttons take the row's width; a one-line cut left "Movies and s…".
    localStorage.setItem("ctrlcenter:favorites", JSON.stringify(["plex"]));
    mount({ section: "preferences" });
    const favorites = within(panel("Favorites"));
    const subtitle = favorites.getByText("Movies");
    expect(subtitle.className).toContain("line-clamp-2");
    expect(subtitle.className).not.toContain("truncate");
  });

  it("offers a visitor no My board, start board or hidden list", () => {
    mount({ visitor: true, section: "dashboard" });
    const favorites = within(panel("Favorites"));
    expect(favorites.queryByRole("button", { name: "Make my board" })).toBeNull();
    expect(favorites.queryByRole("combobox", { name: "Start board" })).toBeNull();
    expect(favorites.queryByText("Hidden")).toBeNull();
    // Its section is Favorites, so its row isn't Favorites again (#1066).
    expect(favorites.getByRole("group", { name: "Pinned apps" })).toBeTruthy();
    expect(favorites.queryByRole("group", { name: "Favorites" })).toBeNull();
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

  // #909: after "Password changed" the section still spoke of
  // ADMIN_PASSWORD, or of a password set for you, until a reload.
  it("updates in place once a password is set", async () => {
    const user = userEvent.setup();
    mount({ section: "sign-in", envPassword: true, mustChangePassword: true });
    const signIn = within(panel("Sign-in"));
    signIn.getByText(/was set for you/);
    await user.click(signIn.getByRole("button", { name: "Set a password" }));
    await user.type(screen.getByLabelText("Current password"), "from-the-env-file");
    await user.type(screen.getByLabelText("New password (min 12 characters)"), "my-own-password-1");
    await user.type(screen.getByLabelText("Confirm new password"), "my-own-password-1");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    await waitFor(() => expect(signIn.queryByText(/environment variable for now/)).toBeNull());
    expect(signIn.queryByText(/was set for you/)).toBeNull();
    signIn.getByRole("button", { name: "Change password" });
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
    // In the words the other sections use (#1052).
    await profile.findByText("Saved to your account · follows you to every device");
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

// #1052: offline, the name said "Couldn't save — Failed to fetch" beside a
// badge saying "Saved to your account", and was never sent.
describe("My account: a display name that can't reach the account", () => {
  const online = (on: boolean) => Object.defineProperty(window.navigator, "onLine", { value: on, configurable: true });
  afterEach(() => online(true));

  // The page's fetch, with /api/account out of reach while `down`.
  const cutOff = () => {
    const state = { down: true };
    const pageFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/account" && state.down) throw new TypeError("Failed to fetch");
        return pageFetch(url, init);
      })
    );
    return state;
  };

  it("says it's offline in plain words, keeps the name, and sends it once back", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    const net = cutOff();
    online(false);
    const profile = within(panel("Profile"));
    await user.type(profile.getByRole("textbox", { name: /^Display name/ }), " P");
    await profile.findByText("You're offline: your name is kept in this browser, and sent when you're back.", undefined, { timeout: 2000 });
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    // The badge by the name says so too, where it said "Saved to your account".
    await screen.findByText("Offline · kept here for now");
    expect(screen.queryByText("Saved to your account")).toBeNull();
    expect(JSON.parse(localStorage.getItem("ctrlcenter:pending-name:sam")!)).toEqual({ name: "Sam P", from: "Sam" });

    net.down = false;
    online(true);
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(sent.filter((r) => r.url === "/api/account").at(-1)?.body).toEqual({ name: "Sam P" }));
    await profile.findByText("Saved to your account · follows you to every device");
    await screen.findByText("Saved to your account");
    expect(localStorage.getItem("ctrlcenter:pending-name:sam")).toBeNull();
  });

  // It said "Unauthorized", with no way to sign in.
  it("asks to sign in again once the session is over, and keeps the name if they don't", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "Unauthorized" }, { status: 401 }));
    const profile = within(panel("Profile"));
    await user.type(profile.getByRole("textbox", { name: /^Display name/ }), " P");
    const dialog = await screen.findByRole("dialog", { name: "Your session ended" }, { timeout: 3000 });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await profile.findByText(/You've been signed out\. Sign in again to save your changes\./);
    expect(screen.queryByText(/Unauthorized/)).toBeNull();
    expect(JSON.parse(localStorage.getItem("ctrlcenter:pending-name:sam")!)).toEqual({ name: "Sam P", from: "Sam" });
  });

  // #1102: CtrlCenter restarting behind a proxy answers 502 for a moment. The
  // name was dropped as refused, under a badge saying it was saved.
  it("keeps a name the server couldn't take, and marks Profile and says so until it goes", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    vi.mocked(fetch).mockImplementation(async () => new Response("Bad Gateway", { status: 502 }));
    const profile = within(panel("Profile"));
    await user.type(profile.getByRole("textbox", { name: /^Display name/ }), " P");
    await waitFor(() => expect(tab(/^Profile/).querySelector("[data-waiting]")).toBeTruthy(), { timeout: 3000 });
    await screen.findByText("Not saved to your account yet");
    expect(profile.getAllByRole("status").map((el) => el.textContent).join("")).toBe("Not saved to your account yet: your name is kept in this browser, and sent when it can be.");
    expect(JSON.parse(localStorage.getItem("ctrlcenter:pending-name:sam")!)).toEqual({ name: "Sam P", from: "Sam" });
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ok: true }));
    await user.click(profile.getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(tab(/^Profile/).querySelector("[data-waiting]")).toBeNull());
    expect(localStorage.getItem("ctrlcenter:pending-name:sam")).toBeNull();
  });

  // #1074: on its way, the badge still said "Saved to your account".
  it("says Saving… on the badge while a name is on its way", async () => {
    const user = userEvent.setup();
    mount({ name: "Sam" });
    screen.getByText("Saved to your account");
    await user.type(within(panel("Profile")).getByRole("textbox", { name: /^Display name/ }), " P");
    await screen.findByText("Saving…");
    expect(screen.queryByText("Saved to your account")).toBeNull();
    await waitFor(() => expect(sent.filter((r) => r.url === "/api/account").at(-1)?.body).toEqual({ name: "Sam P" }), { timeout: 2000 });
    await screen.findByText("Saved to your account");
  });

  it("sends a name left unsent when the page opens again", async () => {
    localStorage.setItem("ctrlcenter:pending-name:sam", JSON.stringify({ name: "Sam P", from: "Sam" }));
    mount({ name: "Sam" });
    expect((within(panel("Profile")).getByRole("textbox", { name: /^Display name/ }) as HTMLInputElement).value).toBe("Sam P");
    await waitFor(() => expect(sent.filter((r) => r.url === "/api/account")).toEqual([{ url: "/api/account", method: "PATCH", body: { name: "Sam P" } }]), {
      timeout: 2000,
    });
  });

  it("drops a name left unsent once the account's name has changed since", async () => {
    localStorage.setItem("ctrlcenter:pending-name:sam", JSON.stringify({ name: "Sam P", from: "Sam" }));
    mount({ name: "Samantha" });
    expect((within(panel("Profile")).getByRole("textbox", { name: /^Display name/ }) as HTMLInputElement).value).toBe("Samantha");
    expect(localStorage.getItem("ctrlcenter:pending-name:sam")).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(sent.filter((r) => r.url === "/api/account")).toEqual([]);
  });
});
