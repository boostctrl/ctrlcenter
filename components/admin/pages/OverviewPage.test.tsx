import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AppVersion } from "@/lib/version";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import { buildOverview, type Overview, type OverviewFacts } from "@/lib/admin-overview";
import type { SecurityEvent } from "@/lib/security-events";

// The admin's own zone; one test moves them to Berlin, away from the site.
const locale = vi.hoisted(() => ({ value: { timezone: "UTC", zoneTag: "" } }));
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useLocalePrefs: () => locale.value,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: OverviewPage } = await import("./OverviewPage");

// The Overview (#591): what needs attention, worst first, each with a link
// to where it is fixed; "All clear" when nothing does.
const NOW = Date.parse("2026-07-10T12:00:00Z");
const config = configSchema.parse({});
const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({
  now: NOW,
  checksOn: true,
  apps: [{ app: { id: "plex", name: "Plex", url: "http://plex.lan" }, status: { up: true, status: 200, ms: 12 } }],
  integrations: [{ id: "sonarr", label: "Sonarr", error: null }],
  accounts: [{ id: "admin", name: "", enabled: true, requireTwoFactor: false, totp: true, passkeys: 0 }],
  checklist: [{ id: "https", level: "ok", title: "HTTPS", detail: "Every session signed in over HTTPS." }],
  announcements: [],
  timeZone: "UTC",
  ...over,
});
const troubled = facts({
  apps: [{ app: { id: "nas", name: "NAS", url: "http://nas.lan" }, status: { up: false, status: 503, ms: 4 } }],
  integrations: [{ id: "qb", label: "qBittorrent", error: "Timed out" }],
  accounts: [{ id: "sam", name: "Sam", enabled: true, requireTwoFactor: true, totp: false, passkeys: 0 }],
  checklist: [
    { id: "totp", level: "bad", title: "Two-factor authentication", detail: "Off." },
    { id: "provider", level: "warn", title: "Sign-in provider", detail: "Reached over plain http." },
    { id: "secret", level: "warn", title: "Session secret", detail: "Generated at start." },
  ],
});

function open(initial: Overview, events: SecurityEvent[] = [], shared?: Overview) {
  return render(
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations: [],
        themes: [],
        twoFactorEnabled: false,
        overview: shared ?? initial,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      <OverviewPage initial={initial} events={events} version={version} />
    </AdminShell>
  );
}
const main = () => within(screen.getByRole("main"));
const item = (id: string) => {
  const li = document.querySelector<HTMLElement>(`[data-attention="${id}"]`);
  if (!li) throw new Error(`nothing listed for ${id}`);
  return within(li);
};

let version: AppVersion;
beforeEach(() => {
  version = { version: "3.6.0", build: null };
  locale.value = { timezone: "UTC", zoneTag: "" };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
});
afterEach(() => vi.unstubAllGlobals());

describe("OverviewPage", () => {
  // #815: the version at the foot, and a nightly's build with it.
  it("says which version is running, and which nightly", () => {
    const { unmount } = open(buildOverview(facts({})));
    expect(main().getByText("CtrlCenter 3.6.0")).toBeTruthy();
    unmount();
    version = { version: "3.6.0", build: { tag: "nightly-20261208", commit: "1a2b3c4" } };
    open(buildOverview(facts({})));
    expect(main().getByText("CtrlCenter nightly-20261208 (1a2b3c4), after 3.6.0")).toBeTruthy();
  });

  // #915: on a phone it was at the end of a long page, with nothing beside it.
  it("copies the version, and opens the bug report form with it filled in", async () => {
    const user = userEvent.setup();
    open(buildOverview(facts({})));
    await user.click(main().getByRole("button", { name: "Copy the version" }));
    expect(await main().findByText("Copied")).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe("CtrlCenter 3.6.0");
    const report = main().getByRole("link", { name: /^Report a bug/ });
    expect(report.getAttribute("href")).toBe("https://github.com/boostctrl/ctrlcenter/issues/new?template=bug.yml&version=3.6.0");
    expect(report.getAttribute("target")).toBe("_blank");
    // Said for a moment, then cleared, so a second Copy is said again.
    await waitFor(() => expect(main().queryByText("Copied")).toBeNull(), { timeout: 5000 });
    await user.click(main().getByRole("button", { name: "Copy the version" }));
    expect(await main().findByText("Copied")).toBeTruthy();
  });

  // Over plain http a browser gives the page no clipboard: the version is
  // selected for Ctrl+C instead, and the page says so.
  it("selects the version when there's no clipboard to copy it to", async () => {
    const user = userEvent.setup();
    open(buildOverview(facts({})));
    const was = Object.getOwnPropertyDescriptor(window.navigator, "clipboard");
    Object.defineProperty(window.navigator, "clipboard", { value: undefined, configurable: true });
    try {
      await user.click(main().getByRole("button", { name: "Copy the version" }));
      expect(await main().findByText(/^Selected: copy it with Ctrl\+C/)).toBeTruthy();
      expect(window.getSelection()?.toString()).toBe("CtrlCenter 3.6.0");
    } finally {
      if (was) Object.defineProperty(window.navigator, "clipboard", was);
      else delete (window.navigator as { clipboard?: unknown }).clipboard;
    }
  });

  // #747: the site's zone is UTC here; an admin in Berlin reads Berlin's
  // times, named.
  it("words what's coming up in the admin's own zone, and names it", () => {
    const windowed = facts({
      announcements: [
        { id: "a", kind: "maintenance", title: "NAS firmware", body: "", startsAt: "2026-07-11T08:00:00Z", endsAt: "2026-07-11T10:00:00Z", apps: [] },
      ],
    });
    const { unmount } = open(buildOverview(windowed));
    expect(main().getByText("NAS firmware").closest("li")?.textContent).toContain("Sat, Jul 11, 8:00 – 10:00 AM");
    unmount();
    locale.value = { timezone: "Europe/Berlin", zoneTag: "Berlin" };
    open(buildOverview(windowed));
    expect(main().getByText("NAS firmware").closest("li")?.textContent).toContain("Sat, Jul 11, 10:00 AM – 12:00 PM Berlin");
  });

  // #824's try-out: "healthy" and "accounts" were set in the theme's font
  // for numbers. They're words with figures in them, in the text's font.
  it("keeps a stat's words out of the font for numbers", () => {
    open(buildOverview(facts()));
    const value = [...document.querySelectorAll<HTMLElement>("[data-stat] span")].find((s) => s.textContent === "1 of 1 healthy")!;
    expect(value.className).toMatch(/\beven-figures\b/);
    expect(value.className).not.toMatch(/(^|\s)(numbers|tabular-nums)(\s|$)/);
  });

  it("says all is clear when nothing needs attention", () => {
    open(buildOverview(facts()));
    main().getByRole("heading", { level: 1, name: "Overview" });
    main().getByText("All clear");
    main().getByText("Nothing needs you right now.");
    expect(document.querySelector("[data-attention]")).toBeNull();
    // The four areas, each a link to its page.
    expect(
      [...document.querySelectorAll<HTMLAnchorElement>("[data-stat]")].map((a) => [a.dataset.stat, a.getAttribute("href"), a.textContent])
    ).toEqual([
      ["apps", "/admin/checks", "Apps1 of 1 upEverything is answering."],
      ["integrations", "/admin/integrations", "Integrations1 of 1 healthyEvery service is answering."],
      ["people", "/admin/people", "People1 accountNobody is waiting on anything."],
      ["security", "/admin/security", "SecurityNothing to fixThe checklist is all green."],
    ]);
    main().getByText(/Nothing scheduled/);
    main().getByText(/Nothing yet/);
  });

  it("lists each thing that needs attention with where it is fixed, worst first", () => {
    open(buildOverview(troubled));
    expect(main().queryByText("All clear")).toBeNull();
    main().getByText("6 items");
    expect([...document.querySelectorAll<HTMLElement>("[data-attention]")].map((li) => li.dataset.attention)).toEqual([
      "app:nas",
      "integration:qb",
      "security:totp",
      "account:sam",
      "security:provider",
      "security:secret",
    ]);

    // An app that is down: its check, in its editor.
    item("app:nas").getByText("NAS is down");
    item("app:nas").getByText("Its last check got HTTP 503.");
    expect(item("app:nas").getByRole("link", { name: "Open its check: NAS is down" }).getAttribute("href")).toBe("/admin/apps?edit=nas&section=monitoring");
    // And its outage history (#742).
    expect(item("app:nas").getByRole("link", { name: "Its outages: NAS is down" }).getAttribute("href")).toBe("/status/nas");
    item("app:nas").getByText("Apps");
    // An integration in error: its settings.
    item("integration:qb").getByText("qBittorrent took too long to answer");
    item("integration:qb").getByText("It may be busy, or not running");
    expect(item("integration:qb").getByRole("link", { name: /^Configure/ }).getAttribute("href")).toBe("/admin/integrations?edit=qb");
    // An account required to have a second factor, without one.
    expect(item("account:sam").getByRole("link", { name: /^Open account/ }).getAttribute("href")).toBe("/admin/people?edit=sam&section=sign-in");
    // The checklist's rows: your own second factor on your account page, a
    // sign-in method on its page, the rest on Security.
    expect(item("security:totp").getByRole("link", { name: /^Set up/ }).getAttribute("href")).toBe("/account?section=sign-in");
    expect(item("security:provider").getByRole("link", { name: /^Open/ }).getAttribute("href")).toBe("/admin/sign-in");
    expect(item("security:secret").getByRole("link", { name: /^Open checklist/ }).getAttribute("href")).toBe("/admin/security#checklist-row-secret");
    // A screen reader hears how bad each is, which the dot only shows.
    item("app:nas").getByText("Needs fixing:");
    item("account:sam").getByText("Worth a look:");
  });

  it("lists the latest security activity and what is coming up", () => {
    const events: SecurityEvent[] = [
      { at: NOW - 60_000, kind: "signin.fail", ip: "203.0.113.9", userAgent: "curl", account: "admin", count: 3 },
      { at: NOW - 120_000, kind: "account.created", ip: null, userAgent: "", detail: "sam" },
    ];
    open(
      buildOverview(
        facts({
          apps: [{ app: { id: "plex", name: "Plex", url: "https://plex.lan" }, status: { up: true, status: 200, ms: 9, warning: "Certificate expires in 6 days" } }],
          announcements: [{ id: "w", kind: "maintenance", title: "Router swap", body: "", startsAt: "2026-07-11T08:00:00Z", endsAt: "2026-07-11T09:00:00Z", apps: [] }],
        })
      ),
      events
    );
    main().getByText("Failed sign-in × 3");
    main().getByText("admin · 203.0.113.9");
    main().getByText("Account added: sam");
    main().getByText("Unknown address");
    expect(main().getByRole("link", { name: "All activity" }).getAttribute("href")).toBe("/admin/security");
    main().getByText("Plex");
    main().getByText("Certificate expires in 6 days");
    main().getByText("Router swap");
    main().getByText("Maintenance on the status page. No apps chosen, so no alerts are held.");
    expect(main().getByRole("link", { name: "Announcements" }).getAttribute("href")).toBe("/admin/announcements");
    // A certificate near its end is on its way, not something broken.
    main().getByText("All clear");
  });

  it("shows the frame's reading once it is the newer one, so the page and the sidebar agree", () => {
    const first = buildOverview(facts());
    const later = buildOverview({ ...troubled, now: NOW + 60_000 });
    open(first, [], later);
    item("app:nas").getByText("NAS is down");
    expect(screen.getByRole("complementary").querySelector('[data-nav-badge="checks"]')?.textContent).toBe("1 down");
  });

  it("keeps its own reading while the frame's is the older one", () => {
    const stale = buildOverview({ ...troubled, now: NOW - 60_000 });
    open(buildOverview(facts()), [], stale);
    main().getByText("All clear");
  });
});

// #603: a long run of one kind folds, and opens in place.
describe("OverviewPage: a fold (#603)", () => {
  it("counts every item, and opens the rows a fold stands for in place", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 6 }, (_, i) => ({
      app: { id: `a${i + 1}`, name: `App ${i + 1}`, url: "https://a.example.com" },
      status: { up: false, status: 502, ms: 20 },
    }));
    open(buildOverview(facts({ apps: many })));
    main().getByText("6 items");
    expect([...document.querySelectorAll<HTMLElement>("[data-attention]")].map((li) => li.dataset.attention)).toEqual([
      "app:a1",
      "app:a2",
      "app:a3",
      "apps:more",
    ]);
    const fold = item("apps:more");
    fold.getByText("3 more apps are down");
    fold.getByText("App 4, App 5 and App 6.");
    expect(fold.getByRole("link", { name: /^Open Monitors/ }).getAttribute("href")).toBe("/admin/checks");
    const toggle = fold.getByRole("button", { name: "Show them" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const list = fold.getByRole("list", { name: "3 more apps are down" });
    expect(within(list).getAllByRole("listitem").map((li) => li.dataset.attention)).toEqual(["app:a4", "app:a5", "app:a6"]);
    await user.click(fold.getByRole("button", { name: "Hide them" }));
    expect(fold.queryByRole("list")).toBeNull();
  });

  it("names the first of many settings this version doesn't know, and all of them when asked (#1459)", async () => {
    const user = userEvent.setup();
    const keys = (n: number) => Array.from({ length: n }, (_, i) => ({ what: `settings.new${i + 1}` }));
    open(buildOverview(facts({ unknownKeys: keys(12) })));
    const row = item("config:unknown");
    const names = () => row.getAllByRole("listitem").map((li) => li.textContent);
    expect(names()).toHaveLength(5);
    const all = row.getByRole("button", { name: "Show all 12" });
    expect(all.getAttribute("aria-expanded")).toBe("false");
    await user.click(all);
    expect(names().at(-1)).toBe("settings.new12");
    // The button can be a screen away now: on from the first that's new.
    expect(document.activeElement?.textContent).toBe("settings.new6");
    const fewer = row.getByRole("button", { name: "Show fewer" });
    await user.click(fewer);
    expect(names()).toHaveLength(5);
    expect(document.activeElement).toBe(fewer);
  });
});
