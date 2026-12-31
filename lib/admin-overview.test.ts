import { describe, it, expect } from "vitest";
import { buildOverview, deliveryTrouble, isOverview, type OverviewFacts } from "./admin-overview";
import type { DeliveryEntry } from "./delivery-log-shape";
import type { ChecklistRow } from "./security-checklist";

const NOW = Date.parse("2026-07-10T12:00:00Z");
const app = (id: string, name = id) => ({ id, name, url: `https://${id}.example.com` });
const up = { up: true, status: 200, ms: 20 };
const account = (id: string, over: Partial<OverviewFacts["accounts"][number]> = {}) => ({
  id,
  name: "",
  enabled: true,
  requireTwoFactor: false,
  totp: false,
  passkeys: 0,
  ...over,
});
const row = (id: string, level: ChecklistRow["level"], title = id): ChecklistRow => ({ id, level, title, detail: `${title} detail` }) as ChecklistRow;

const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({
  now: NOW,
  checksOn: true,
  apps: [
    { app: app("nas", "NAS"), status: up },
    { app: app("plex", "Plex"), status: up },
  ],
  integrations: [{ id: "sonarr", label: "Sonarr", error: null }],
  accounts: [account("admin"), account("sam")],
  checklist: [row("password", "ok"), row("https", "ok")],
  announcements: [],
  timeZone: "UTC",
  ...over,
});

describe("the Overview (#591)", () => {
  it("is all clear when nothing is wrong", () => {
    const o = buildOverview(facts());
    expect(o.attention).toEqual([]);
    expect(o.upcoming).toEqual([]);
    expect(o.badges).toEqual({});
    expect(o.stats.map((s) => [s.id, s.value, s.level])).toEqual([
      ["apps", "2 of 2 up", "ok"],
      ["integrations", "1 of 1 healthy", "ok"],
      ["people", "2 accounts", "ok"],
      ["security", "Nothing to fix", "ok"],
    ]);
  });

  it("lists an app that is down, linking to its check", () => {
    const o = buildOverview(
      facts({
        apps: [
          { app: app("nas", "NAS"), status: { up: false, status: 502, ms: 9 } },
          { app: app("plex", "Plex"), status: up },
        ],
      })
    );
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "app:nas",
        level: "bad",
        title: "NAS is down",
        detail: "Its last check got HTTP 502.",
        // #742: it opens Apps, and says so, with the outage log beside it.
        where: "Apps",
        href: "/admin/apps?edit=nas&section=monitoring",
        more: { label: "Its outages", href: "/status/nas" },
      }),
    ]);
    expect(o.badges.checks).toEqual({ text: "1 down", level: "bad" });
    expect(o.badges.overview).toEqual({ text: "1", level: "bad" });
    expect(o.stats[0]).toMatchObject({ value: "1 of 2 up", detail: "NAS is down", level: "bad" });
  });

  // #742: how long it has been down, when the history knows.
  it("says how long an app has been down", () => {
    const o = buildOverview(
      facts({ apps: [{ app: app("nas", "NAS"), status: { up: false, status: null, ms: 0 }, downSince: NOW - 95 * 60_000 }] })
    );
    expect(o.attention[0].detail).toBe("Down for 1 hr 35 min. Its last check got no answer.");
    const fresh = buildOverview(facts({ apps: [{ app: app("nas", "NAS"), status: { up: false, status: 503, ms: 0 }, downSince: NOW - 20_000 }] }));
    expect(fresh.attention[0].detail).toBe("Down for 1 min. Its last check got HTTP 503.");
    // #666: and why it got no answer, when the check knows.
    const named = buildOverview(facts({ apps: [{ app: app("nas", "NAS"), status: { up: false, status: null, ms: 0, reason: "Name not found" } }] }));
    expect(named.attention[0].detail).toBe("Its last check got no answer: name not found.");
    // #873: a push check's reason alone, since it asks nothing.
    const job = { ...app("job", "Backups"), checkType: "push" as const };
    const late = buildOverview(facts({ apps: [{ app: job, status: { up: false, status: null, ms: 0, untimed: true, reason: "Ping overdue" } }] }));
    expect(late.attention[0].detail).toBe("Ping overdue.");
    // #1071: a keyword check that got its code but not its word says so.
    const miss = buildOverview(facts({ apps: [{ app: app("nas", "NAS"), status: { up: false, status: 200, ms: 0, reason: "Keyword not found" } }] }));
    expect(miss.attention[0].detail).toBe("Its last check got HTTP 200: keyword not found.");
  });

  it("leaves out an app that is down for maintenance, one never checked, and every app while checks are off", () => {
    const apps = [
      { app: app("nas"), status: { up: false, status: null, ms: 0, maintenance: true } },
      { app: app("plex"), status: null },
    ];
    const quiet = buildOverview(facts({ apps }));
    expect(quiet.attention).toEqual([]);
    // Neither counts as up: nothing has said so.
    expect(quiet.stats[0]).toMatchObject({ value: "0 of 2 up", detail: "1 under maintenance", level: "ok" });
    const fresh = buildOverview(facts({ apps: [{ app: app("nas"), status: null }] }));
    expect(fresh.stats[0]).toMatchObject({ value: "Checking", detail: "Waiting on the first checks.", level: "off" });
    const part = buildOverview(facts({ apps: [{ app: app("nas"), status: up }, { app: app("plex"), status: null }] }));
    expect(part.stats[0]).toMatchObject({ value: "1 of 2 up", detail: "1 not checked yet", level: "ok" });
    const down = [{ app: app("nas"), status: { up: false, status: null, ms: 0 } }];
    expect(buildOverview(facts({ apps: down })).attention).toHaveLength(1);
    const off = buildOverview(facts({ apps: down, checksOn: false }));
    expect(off.attention).toEqual([]);
    expect(off.stats[0]).toMatchObject({ value: "Checks are off", level: "off" });
  });

  it("lists an integration in error, linking to its settings", () => {
    const o = buildOverview(
      facts({
        integrations: [
          { id: "sonarr", label: "Sonarr", error: null },
          { id: "qb", label: "qBittorrent", error: "Couldn't connect" },
        ],
      })
    );
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "integration:qb",
        level: "bad",
        title: "qBittorrent can't be reached",
        detail: "Couldn't connect",
        where: "Integrations",
        href: "/admin/integrations?edit=qb",
      }),
    ]);
    expect(o.badges.integrations).toEqual({ text: "1 error", level: "bad" });
    expect(o.stats[1]).toMatchObject({ value: "1 of 2 healthy", level: "bad" });
  });

  // #704: a refused key read "can't be reached", though the service answered.
  it("says a service refused the sign-in, or isn't working, rather than that it can't be reached", () => {
    const o = buildOverview(
      facts({
        integrations: [
          { id: "sonarr", label: "Sonarr", error: "Invalid API key" },
          { id: "seerr", label: "Seerr", error: "HTTP 500" },
        ],
      })
    );
    expect(o.attention.map((a) => a.title)).toEqual(["Sonarr refused the sign-in", "Seerr isn't working"]);
    expect(o.stats[1]).toMatchObject({ detail: "2 aren't working" });
  });

  // #743: it said "14 of 14 healthy" while the Integrations deck's ring was
  // red for an expired certificate, an unhealthy container, AdGuard off.
  it("lists an integration whose deck tile is red, and counts it unhealthy", () => {
    const o = buildOverview(
      facts({
        integrations: [
          { id: "sonarr", label: "Sonarr", error: null, trouble: [] },
          {
            id: "npm",
            label: "Nginx Proxy Manager",
            error: null,
            trouble: [{ tone: "down", message: "A certificate has expired, and 2 proxy hosts are offline" }],
          },
        ],
      })
    );
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "integration:npm",
        level: "bad",
        title: "Nginx Proxy Manager needs attention",
        detail: "A certificate has expired, and 2 proxy hosts are offline.",
        // Its own page, as an app's or a channel's (#1400).
        action: "Open integration",
        href: "/admin/integrations/npm",
      }),
    ]);
    expect(o.stats[1]).toMatchObject({
      value: "1 of 2 healthy",
      detail: "Nginx Proxy Manager: A certificate has expired, and 2 proxy hosts are offline",
      level: "bad",
    });
    expect(o.badges.integrations).toEqual({ text: "1 problem", level: "bad" });
  });

  it("leads to the page of the one that says so", () => {
    const o = buildOverview(
      facts({ integrations: [{ id: "scrutiny", label: "Scrutiny", error: null, trouble: [{ tone: "down", message: "1 drive failed" }] }] })
    );
    expect(o.attention[0]).toMatchObject({ action: "Open integration", href: "/admin/integrations/scrutiny" });
  });

  it("puts every reason in one row, and an amber-only one as worth a look", () => {
    const o = buildOverview(
      facts({
        integrations: [
          {
            id: "truenas",
            label: "TrueNAS",
            error: null,
            trouble: [
              { tone: "down", message: "Pool 'tank' state is DEGRADED." },
              { tone: "down", message: "Pool tank is 93% full" },
            ],
          },
          { id: "qb", label: "qBittorrent", error: null, trouble: [{ tone: "warn", message: "A torrent errored: Big.iso" }] },
          { id: "seerr", label: "Seerr", error: "HTTP 500", trouble: [{ tone: "down", message: "Not working: HTTP 500" }] },
        ],
      })
    );
    expect(o.attention.map((a) => [a.level, a.title, a.detail])).toEqual([
      // One that can't be read is listed once, by its error.
      ["bad", "Seerr isn't working", "HTTP 500 — an error of its own, which its logs may explain"],
      ["bad", "TrueNAS needs attention", "Pool 'tank' state is DEGRADED. Pool tank is 93% full."],
      ["warn", "qBittorrent is worth a look", "A torrent errored: Big.iso."],
    ]);
    // Amber doesn't need attention, as the deck's verdict isn't "Attention
    // needed". #757: it said "1 of 3 healthy · 3 need a look"; the red and
    // the amber are counted apart, and neither is healthy, so they add up
    // (#804: "17 of 28 healthy, 11 need attention, 3 worth a look").
    expect(o.stats[1]).toMatchObject({ value: "0 of 3 healthy", detail: "2 need attention, 1 worth a look", level: "bad" });
    // Red and amber, as the Integrations page's Problems filter counts.
    expect(o.badges.integrations).toEqual({ text: "3 problems", level: "bad" });

    const amber = buildOverview(facts({ integrations: [{ id: "qb", label: "qBittorrent", error: null, trouble: [{ tone: "warn", message: "A torrent errored: Big.iso" }] }] }));
    expect(amber.stats[1]).toMatchObject({ value: "0 of 1 healthy", detail: "qBittorrent: A torrent errored: Big.iso", level: "warn" });
    expect(amber.badges.integrations).toEqual({ text: "1 problem", level: "warn" });

    const twoAmber = buildOverview(
      facts({
        integrations: [
          { id: "qb", label: "qBittorrent", error: null, trouble: [{ tone: "warn", message: "A torrent errored: Big.iso" }] },
          { id: "sab", label: "SABnzbd", error: null, trouble: [{ tone: "warn", message: "The queue is paused" }] },
          { id: "seerr", label: "Seerr", error: null, trouble: [] },
        ],
      })
    );
    expect(twoAmber.stats[1]).toMatchObject({ value: "1 of 3 healthy", detail: "2 worth a look", level: "warn" });
  });

  // #757: "9 of 15 healthy · 7 need a look" beside a sidebar saying 6.
  it("counts healthy and needing attention so they add up, and agree with the sidebar", () => {
    const ok = (n: number) => ({ id: `ok${n}`, label: `OK ${n}`, error: null, trouble: [] });
    const red = (n: number) => ({ id: `red${n}`, label: `Red ${n}`, error: null, trouble: [{ tone: "down" as const, message: "Down" }] });
    const o = buildOverview(
      facts({
        integrations: [
          ...[1, 2, 3, 4, 5, 6, 7, 8].map(ok),
          ...[1, 2, 3, 4, 5].map(red),
          { id: "seerr", label: "Seerr", error: "HTTP 500", trouble: [] },
          { id: "qb", label: "qBittorrent", error: null, trouble: [{ tone: "warn", message: "A torrent errored: Big.iso" }] },
        ],
      })
    );
    expect(o.stats[1]).toMatchObject({ value: "8 of 15 healthy", detail: "6 need attention, 1 worth a look" });
    expect(o.badges.integrations).toEqual({ text: "7 problems", level: "bad" });
  });

  it("says it is still checking while the integrations' first reading is out", () => {
    const o = buildOverview(facts({ integrations: null }));
    expect(o.attention).toEqual([]);
    expect(o.stats[1]).toMatchObject({ value: "Checking", level: "off" });
  });

  it("lists an account that must have a second factor and has none, a passkey counting as one", () => {
    const o = buildOverview(
      facts({
        accounts: [
          account("admin", { requireTwoFactor: true, totp: true }),
          account("sam", { name: "Sam", requireTwoFactor: true }),
          account("kit", { requireTwoFactor: true, passkeys: 1 }),
          account("gone", { requireTwoFactor: true, enabled: false }),
          account("free"),
        ],
      })
    );
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "account:sam",
        level: "warn",
        title: "Sam hasn't set up two-factor",
        where: "Accounts & groups",
        href: "/admin/people?edit=sam&section=sign-in",
      }),
    ]);
    expect(o.badges.people).toEqual({ text: "1", level: "warn" });
    // The count is of the accounts that can sign in.
    expect(o.stats[2]).toMatchObject({ value: "4 accounts", level: "warn" });
  });

  it("lists the checklist's red and amber rows, your own second factor on your account page", () => {
    const o = buildOverview(
      facts({
        checklist: [row("password", "ok"), row("totp", "warn", "Two-factor authentication is off"), row("https", "bad", "Served over plain HTTP")],
      })
    );
    expect(o.attention.map((a) => [a.id, a.level, a.where, a.href])).toEqual([
      // At its row (#960).
      ["security:https", "bad", "Security", "/admin/security#checklist-row-https"],
      ["security:totp", "warn", "My account → Sign-in", "/account?section=sign-in"],
    ]);
    expect(o.badges.security).toEqual({ text: "2", level: "bad" });
    expect(o.stats[3]).toMatchObject({ value: "1 to fix", detail: "and 1 worth a look", level: "bad" });
    const red = buildOverview(facts({ checklist: [row("https", "bad", "Served over plain HTTP")] }));
    expect(red.stats[3]).toMatchObject({ value: "1 to fix", detail: "Served over plain HTTP", level: "bad" });
    const amber = buildOverview(facts({ checklist: [row("totp", "warn", "Two-factor authentication is off")] }));
    expect(amber.stats[3]).toMatchObject({ value: "1 worth a look", level: "warn" });
    // #960: several old copies of the config are one row, so one item, which
    // opens at the row.
    const copies = buildOverview(facts({ checklist: [row("copies", "warn", "3 old copies of the config hold credentials in plain text")] }));
    expect(copies.attention.map((a) => [a.id, a.href])).toEqual([["security:copies", "/admin/security#checklist-row-copies"]]);
    expect(amber.badges.security).toEqual({ text: "1", level: "warn" });
    // The .env password is set on your account page, where its item says (#791).
    const env = buildOverview(facts({ checklist: [row("password", "warn", "The admin password is still the one from ADMIN_PASSWORD")] }));
    expect(env.attention.map((x) => [x.id, x.where, x.action, x.href])).toEqual([["security:password", "My account → Sign-in", "Set a password", "/account?section=sign-in"]]);
  });

  it("puts the worst first, and counts everything on the Overview's own badge", () => {
    const o = buildOverview(
      facts({
        apps: [{ app: app("nas", "NAS"), status: { up: false, status: null, ms: 0 } }],
        integrations: [{ id: "qb", label: "qBittorrent", error: "Timed out" }],
        accounts: [account("sam", { requireTwoFactor: true })],
        checklist: [row("totp", "warn"), row("https", "bad")],
      })
    );
    expect(o.attention.map((a) => a.level)).toEqual(["bad", "bad", "bad", "warn", "warn"]);
    expect(o.attention[0].detail).toBe("Its last check got no answer.");
    expect(o.badges.overview).toEqual({ text: "5", level: "bad" });
  });

  it("lists what is coming up: windows still to run, and certificates near their end", () => {
    const o = buildOverview(
      facts({
        apps: [{ app: app("nas", "NAS"), status: { ...up, warning: "Certificate expires in 9 days" } }],
        announcements: [
          { id: "a", kind: "maintenance", title: "NAS firmware", body: "", startsAt: "2026-07-11T08:00:00Z", endsAt: "2026-07-11T10:00:00Z", apps: ["nas"] },
          { id: "b", kind: "info", title: "", body: "Hello", startsAt: "", endsAt: "", apps: [] },
          { id: "d", kind: "maintenance", title: "Router", body: "", startsAt: "2026-07-12T08:00:00Z", endsAt: "2026-07-12T10:00:00Z", apps: [] },
          { id: "c", kind: "incident", title: "Old", body: "", startsAt: "", endsAt: "2026-07-01T00:00:00Z", apps: [] },
        ],
      })
    );
    // A warning is on its way, not broken: it isn't something to fix now.
    expect(o.attention).toEqual([]);
    expect(o.upcoming).toEqual([
      { id: "warning:nas", level: "warn", what: "NAS", detail: "Certificate expires in 9 days", when: "Soon" },
      {
        id: "announcement:b",
        level: "info",
        what: "Notice",
        detail: "Notice on the status page.",
        when: "Showing now",
        window: { startsAt: "", endsAt: "", state: "active" },
      },
      {
        id: "announcement:a",
        level: "info",
        what: "NAS firmware",
        detail: "Maintenance: holds alerts for 1 app while it runs.",
        when: expect.stringMatching(/Jul 11.*8:00.*10:00/),
        // For the page to word in the admin's own zone (#747).
        window: { startsAt: "2026-07-11T08:00:00Z", endsAt: "2026-07-11T10:00:00Z", state: "scheduled" },
      },
      // #1397: with no apps, it holds nothing, and says so.
      expect.objectContaining({ id: "announcement:d", detail: "Maintenance on the status page. No apps chosen, so no alerts are held." }),
    ]);
  });

  // #667: a proxy's error passing an "Any response" check is wrong now, not
  // on its way, and the fix is in the app's check.
  it("puts an app passing on a proxy's error under Attention, with its fix", () => {
    const gateway = { up: true, status: 502, ms: 9, warning: "Its proxy answered HTTP 502: the app behind it isn't responding" };
    const o = buildOverview(facts({ apps: [{ app: { ...app("sonarr", "Sonarr"), checkType: "http", expectStatus: "" }, status: gateway }] }));
    expect(o.upcoming).toEqual([]);
    expect(o.attention).toEqual([
      {
        id: "gateway:sonarr",
        level: "warn",
        area: "checks",
        title: "Sonarr's proxy answered HTTP 502",
        detail: "The app behind the proxy isn't responding, but its check counts any response as up. Choose 2xx & 3xx to count this as down.",
        where: "Apps",
        action: "Open its check",
        href: "/admin/apps?edit=sonarr&section=monitoring",
      },
    ]);
    // A host behind the proxy that stops takes every app on it: they fold.
    const many = Array.from({ length: 5 }, (_, i) => ({
      app: { ...app(`a${i + 1}`, `App ${i + 1}`), checkType: "http" as const, expectStatus: "" },
      status: gateway,
    }));
    const folded = buildOverview(facts({ apps: many })).attention;
    expect(folded.at(-1)).toMatchObject({ id: "checks:warn:more", level: "warn", title: "2 more apps pass on a proxy's error", detail: "App 4 and App 5." });
  });

  it("tells its own answers from anything else", () => {
    expect(isOverview(buildOverview(facts()))).toBe(true);
    for (const v of [null, undefined, [], {}, { attention: [] }, "x"]) expect(isOverview(v)).toBe(false);
  });
});

// #603: one failure that takes many things with it folds past the first few
// of each kind, so the rows still worth reading stay near the top.
describe("the Overview folds a long run of one kind (#603)", () => {
  const downApps = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ app: app(`a${i + 1}`, `App ${i + 1}`), status: { up: false, status: 502, ms: 20 } }));
  const failing = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, label: `Service ${i + 1}`, error: "Couldn't connect" }));

  it("keeps the first three of each kind and folds the rest into one row that names them", () => {
    const o = buildOverview(facts({ apps: downApps(8), integrations: failing(10), checklist: [row("totp", "bad", "Turn on two-factor")] }));
    expect(o.attention.map((a) => a.id)).toEqual([
      "app:a1",
      "app:a2",
      "app:a3",
      "apps:more",
      "integration:i1",
      "integration:i2",
      "integration:i3",
      "integrations:more",
      "security:totp",
    ]);
    const apps = o.attention[3];
    expect(apps).toMatchObject({
      level: "bad",
      title: "5 more apps are down",
      detail: "App 4, App 5, App 6, App 7 and App 8.",
      where: "Monitors",
      action: "Open Monitors",
      href: "/admin/checks",
    });
    expect(apps.folded!.map((a) => a.id)).toEqual(["app:a4", "app:a5", "app:a6", "app:a7", "app:a8"]);
    expect(o.attention[7]).toMatchObject({
      title: "7 more integrations aren't working",
      detail: "Service 4, Service 5, Service 6, Service 7 and 3 more.",
      href: "/admin/integrations?show=problems",
    });
    // The counts still count every item: 8 + 10 + 1.
    expect(o.badges.overview).toEqual({ text: "19", level: "bad" });
    expect(o.badges.checks).toEqual({ text: "8 down", level: "bad" });
  });

  // #743: a service that answers with a problem isn't "not working".
  it("says folded integrations need attention when any of them answers", () => {
    const red = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `r${i + 1}`,
        label: `Red ${i + 1}`,
        error: null,
        trouble: [{ tone: "down" as const, message: "A container is unhealthy" }],
      }));
    const o = buildOverview(facts({ integrations: [...failing(3), ...red(2)] }));
    expect(o.attention.at(-1)).toMatchObject({ id: "integrations:more", title: "2 more integrations need attention", detail: "Red 1 and Red 2." });
  });

  // #804: what was worth a look sat inside "Needs fixing: 11 more integrations".
  it("folds what's worth a look apart from what needs fixing, and whole beside it", () => {
    const answering = (tone: "down" | "warn", n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `${tone}${i + 1}`,
        label: `${tone === "down" ? "Red" : "Amber"} ${i + 1}`,
        error: null,
        trouble: [{ tone, message: tone === "down" ? "A container is unhealthy" : "Indexer Nyaa is unavailable" }],
      }));
    const o = buildOverview(facts({ integrations: [...answering("down", 5), ...answering("warn", 5)] }));
    expect(o.attention.map((a) => [a.id, a.level])).toEqual([
      ["integration:down1", "bad"],
      ["integration:down2", "bad"],
      ["integration:down3", "bad"],
      ["integrations:more", "bad"],
      ["integrations:warn:more", "warn"],
    ]);
    expect(o.attention[3]).toMatchObject({ title: "2 more integrations need attention", detail: "Red 4 and Red 5." });
    expect(o.attention[4]).toMatchObject({ title: "5 more integrations are worth a look" });
    // Without red, what's worth a look keeps its rows.
    const calm = buildOverview(facts({ integrations: answering("warn", 5) }));
    expect(calm.attention.map((a) => a.id)).toEqual(["integration:warn1", "integration:warn2", "integration:warn3", "integrations:warn:more"]);
    expect(o.stats[1]).toMatchObject({ value: "0 of 10 healthy", detail: "5 need attention, 5 worth a look", level: "bad" });
  });

  it("doesn't fold one more than it keeps: a fold of one saves nothing", () => {
    const o = buildOverview(facts({ apps: downApps(4) }));
    expect(o.attention.map((a) => a.id)).toEqual(["app:a1", "app:a2", "app:a3", "app:a4"]);
    expect(buildOverview(facts({ apps: downApps(5) })).attention.map((a) => a.title).at(-1)).toBe("2 more apps are down");
  });
});

// #663: services found on the admin's servers that wait in the Apps page's
// inbox, the ignored ones already left out by the caller.
describe("the Overview counts services found (#663)", () => {
  it("says what waits, as news below anything wrong, and beside the sidebar's Apps", () => {
    const o = buildOverview(facts({ found: ["Sonarr", "Radarr", "Immich"], checklist: [row("totp", "warn", "Turn on two-factor")] }));
    expect(o.attention.map((a) => a.id)).toEqual(["security:totp", "discovery:new"]);
    expect(o.attention[1]).toEqual({
      id: "discovery:new",
      level: "info",
      area: "discovery",
      title: "3 services were found on your servers",
      detail: "Sonarr, Radarr and Immich are waiting under Found on your servers, on the Apps page.",
      where: "Apps",
      action: "Review",
      href: "/admin/apps#found",
    });
    expect(o.badges.apps).toEqual({ text: "3 new", level: "info" });
    expect(o.badges.overview).toEqual({ text: "2", level: "warn" });
    const one = buildOverview(facts({ found: ["Sonarr"] }));
    expect(one.attention[0]).toMatchObject({ title: "Sonarr was found on your servers", detail: "It's waiting under Found on your servers, on the Apps page." });
    expect(one.badges.overview).toEqual({ text: "1", level: "info" });
  });

  it("says nothing with nothing waiting, or nothing read", () => {
    for (const found of [[], null, undefined]) {
      const o = buildOverview(facts({ found }));
      expect(o.attention).toEqual([]);
      expect(o.badges).toEqual({});
    }
  });

  it("isn't folded in with the apps that are down", () => {
    const down = Array.from({ length: 5 }, (_, i) => ({ app: app(`a${i + 1}`), status: { up: false, status: 502, ms: 20 } }));
    const o = buildOverview(facts({ apps: down, found: ["Sonarr"] }));
    expect(o.attention.map((a) => a.id)).toEqual(["app:a1", "app:a2", "app:a3", "apps:more", "discovery:new"]);
  });
});

// #753: an alert channel whose alerts aren't getting through, read from its
// delivery log as the Alerts page keeps it.
describe("the Overview names an alert channel that isn't getting through (#753)", () => {
  const MIN = 60_000;
  const line = (outcome: DeliveryEntry["outcome"], detail: string, ago = 5): DeliveryEntry => ({
    at: NOW - ago * MIN,
    what: "🔴 Plex is down",
    outcome,
    detail,
  });
  const phone = (recent: DeliveryEntry[], missing: string[] = []) => ({ id: "phone", name: "Phone", missing, recent });

  it("lists one whose latest delivery failed, linking to its editor, and counts it beside Alerts", () => {
    const o = buildOverview(facts({ channels: [phone([line("failed", "HTTP 401", 125), line("sent", "HTTP 204", 600)])] }));
    expect(o.attention).toEqual([
      {
        id: "alert:phone",
        level: "bad",
        area: "alerts",
        title: "Alerts to Phone aren't getting through",
        detail: "The last one failed 2 hr 5 min ago: HTTP 401. Fix the channel, then send it a test.",
        where: "Alerts",
        action: "Open channel",
        href: "/admin/alerts?edit=phone",
      },
    ]);
    expect(o.badges.alerts).toEqual({ text: "1", level: "bad" });
    expect(o.badges.overview).toEqual({ text: "1", level: "bad" });
  });

  it("lists one given up on after an hour, or dropped for too many waiting", () => {
    const gaveUp = buildOverview(facts({ channels: [phone([line("dropped", "after an hour: HTTP 500")])] }));
    expect(gaveUp.attention[0]).toMatchObject({
      level: "bad",
      detail: "The last one was given up on 5 min ago, after an hour of tries: HTTP 500. Fix the channel, then send it a test.",
    });
    const tooMany = buildOverview(facts({ channels: [phone([line("dropped", "too many waiting to be tried again")])] }));
    expect(tooMany.attention[0].detail).toBe("Alerts were dropped 5 min ago: too many were waiting to be tried again. Fix the channel, then send it a test.");
    // A test that failed a moment ago.
    const test = buildOverview(facts({ channels: [phone([{ ...line("failed", "HTTP 404"), at: NOW - 20_000, what: "Test alert" }])] }));
    expect(test.attention[0].detail).toBe("The last one failed just now: HTTP 404. Fix the channel, then send it a test.");
    expect(tooMany.attention[0]).toMatchObject({ level: "bad", title: "Alerts to Phone aren't getting through" });
    // One that's kept (#875).
    const kept = (at: number) => buildOverview(facts({ channels: [phone([{ ...line("failed", "HTTP 404"), at, ref: "1-1", kept: true }])] })).attention[0].detail;
    expect(kept(NOW - 5 * 60_000)).toBe(
      "The last one failed 5 min ago: HTTP 404. Fix the channel, then send it a test: what it missed goes out once that gets through."
    );
    const hour = buildOverview(facts({ channels: [phone([{ ...line("failed", "after an hour: HTTP 503"), ref: "1-1", kept: true }])] }));
    expect(hour.attention[0].detail).toBe(
      "The last one was given up on 5 min ago, after an hour of tries: HTTP 503. Fix the channel, then send it a test: what it missed goes out once that gets through."
    );
  });

  it("says one is being tried again, as worth a look, even with a later one waiting behind it", () => {
    const retrying = [line("retrying", "HTTP 503 on try 2; trying again", 3)];
    for (const recent of [retrying, [line("waiting", "behind earlier ones the channel hasn't taken yet", 1), ...retrying]]) {
      const o = buildOverview(facts({ channels: [phone(recent)] }));
      expect(o.attention).toEqual([
        expect.objectContaining({
          level: "warn",
          title: "Alerts to Phone are being tried again",
          detail: "The last try failed 3 min ago: HTTP 503 on try 2. It's tried again for up to an hour.",
        }),
      ]);
      expect(o.badges.alerts).toEqual({ text: "1", level: "warn" });
    }
  });

  it("reads past held lines, and drops the channel no longer wanted, to the latest try", () => {
    const held = line("held", "quiet hours, in the summary at 7:00 AM", 1);
    expect(deliveryTrouble([held, line("failed", "HTTP 404", 30)])).toMatchObject({ level: "bad", entry: { detail: "HTTP 404" } });
    expect(deliveryTrouble([held, line("sent", "HTTP 204", 30), line("failed", "HTTP 404", 60)])).toBeNull();
    expect(deliveryTrouble([line("dropped", "alerts were switched off"), line("sent", "HTTP 204", 30)])).toBeNull();
    // A note waiting in a down's place, with no try beneath it to read.
    expect(deliveryTrouble([line("waiting", "one note in place of its down alert", 2), line("sent", "HTTP 204", 30)])).toMatchObject({
      level: "warn",
    });
    expect(deliveryTrouble([])).toBeNull();
  });

  it("clears once a later delivery, or a test, gets through", () => {
    const o = buildOverview(facts({ channels: [phone([{ ...line("sent", "HTTP 204", 1), what: "Test alert" }, line("failed", "HTTP 401", 60)])] }));
    expect(o.attention).toEqual([]);
    expect(o.badges).toEqual({});
  });

  it("lists one that can't send for want of a field, whatever its log says", () => {
    const o = buildOverview(facts({ channels: [phone([line("sent", "HTTP 204")], ["a chat ID"])] }));
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "alert:phone",
        level: "bad",
        title: "Alerts to Phone can't be sent",
        detail: "It needs a chat ID before it can send anything.",
      }),
    ]);
  });

  it("puts them with the other red rows, worst first", () => {
    const o = buildOverview(
      facts({
        channels: [phone([line("retrying", "HTTP 503; trying again for up to an hour")]), { ...phone([line("failed", "HTTP 404")]), id: "mail", name: "Mail" }],
        checklist: [row("https", "warn", "Not on HTTPS")],
      })
    );
    expect(o.attention.map((a) => [a.id, a.level])).toEqual([
      ["alert:mail", "bad"],
      ["alert:phone", "warn"],
      ["security:https", "warn"],
    ]);
    expect(o.badges.alerts).toEqual({ text: "2", level: "bad" });
  });
});

describe("what config.yaml holds that can't be read (#885)", () => {
  it("says what, and why, and where the file is explained", () => {
    const o = buildOverview(
      facts({ unread: [{ what: 'app "two"', why: "name: Invalid input" }, { what: "settings.statusInterval", why: "Too big" }] })
    );
    expect(o.attention).toEqual([
      expect.objectContaining({
        id: "config:unread",
        level: "warn",
        title: "2 entries in config.yaml can't be read",
        detail: expect.stringMatching(/^app "two": name: Invalid input; settings\.statusInterval: Too big\. They're left out/),
        href: expect.stringContaining("reference/config/"),
      }),
    ]);
  });

  it("doesn't ask for a newer version's card to be fixed", () => {
    const unread = [{ what: 'card "fish"', why: "this version doesn't know this kind of card", kind: true as const }];
    expect(buildOverview(facts({ unread })).attention[0].detail).toBe(
      'card "fish": this version doesn\'t know this kind of card. It\'s left out of the site by this version, and saving here keeps it there as written.'
    );
  });

  it("says nothing when the file reads whole", () => {
    expect(buildOverview(facts({ unread: [], unknownKeys: [] })).attention).toEqual([]);
  });

  it("names a card that isn't there and an app id used twice, with where they are (#1525)", () => {
    const app = { of: "app" as const, line: 'app "plex" is at positions 1 and 4 of apps', rows: 2 };
    const left = { of: "card" as const, card: "old", line: 'board "home" names a card "old", at position 2 of layout.sections' };
    const slip = { of: "card" as const, card: "wether", line: 'board "home" names a card "wether", at position 3 of layout.sections: did you mean weather?', like: true as const };
    const [ids, card, ...more] = buildOverview(facts({ mismatched: [app, left] })).attention;
    expect(more).toEqual([]);
    expect(ids).toMatchObject({ id: "config:app-ids", level: "warn", title: "Two apps in config.yaml have the same id", where: "config.yaml" });
    expect(ids.detail).toBe('App "plex" is at positions 1 and 4 of apps. Both show, but an edit changes the first, and deleting either deletes both. Give one an id of its own in the file.');
    // It may only be left from a card that was removed.
    expect(card).toMatchObject({ id: "config:no-card", level: "info", title: "A board in config.yaml names a card that isn't there" });
    expect(card.detail).toBe('Board "home" names a card "old", at position 2 of layout.sections. Nothing shows in its place. Correct the name in the file, or take the row out if the card was removed.');
    // One that's a slip away from a card there is was meant for it.
    const both = buildOverview(facts({ mismatched: [left, slip] })).attention[0];
    expect(both).toMatchObject({ level: "warn", title: "Boards in config.yaml name 2 cards that aren't there", names: [left.line, slip.line] });
    expect(buildOverview(facts({ mismatched: [slip] })).attention[0].detail).toMatch(/: did you mean weather\? Nothing shows/);
    expect(buildOverview(facts({ mismatched: [] })).attention).toEqual([]);
    // One card on three boards is one card.
    const boards = ["home", "wall", "phone"].map((b) => ({ ...left, line: `board "${b}" names a card "old", at position 2 of layout.sections` }));
    expect(buildOverview(facts({ mismatched: boards })).attention[0]).toMatchObject({ title: "Boards in config.yaml name a card that isn't there", names: boards.map((b) => b.line) });
  });

  it("names cards and bookmarks that have the same id too, with what comes of it", () => {
    const cards = { of: "widget" as const, line: 'card "clock" is at positions 2 and 9 of widgets', rows: 2 };
    const links = { of: "bookmark" as const, line: 'bookmark "news" is at positions 1, 2 and 3 of bookmarks', rows: 3 };
    const [a, b] = buildOverview(facts({ mismatched: [links, cards] })).attention;
    expect(a).toMatchObject({ id: "config:bookmark-ids", level: "warn", title: "3 bookmarks in config.yaml have the same id" });
    expect(b).toMatchObject({ id: "config:widget-ids", level: "warn", title: "Two cards in config.yaml have the same id" });
    expect(b.detail).toBe('Card "clock" is at positions 2 and 9 of widgets. Boards show only the last with an id, and an edit is written over both. Give each an id of its own in the file, and name it on its board.');
  });

  it("asks what a kind was meant to be in one sentence", () => {
    const unread = [{ what: 'card "list"', why: "its type isn't one this version knows: did you mean todo?" }];
    expect(buildOverview(facts({ unread })).attention[0].detail).toMatch(/did you mean todo\? It's left out/);
  });

  it("says a newer version ran here before this one, with what to read (#1458)", () => {
    const [item, ...more] = buildOverview(facts({ wentBack: { newer: "3.11.0", here: "3.10.0" }, unknownKeys: [{ what: "settings.later" }] })).attention;
    expect(item).toMatchObject({ id: "config:newer", level: "warn", title: "A newer CtrlCenter ran here before this one", href: expect.stringMatching(/start\/upgrading\/#going-back$/) });
    expect(item.detail).toMatch(/^It was 3\.11\.0, and this is 3\.10\.0\. What the newer one added .+ stays in config\.yaml .+start 3\.11\.0 again\.$/);
    expect(more.map((m) => m.id)).toEqual(["config:unknown"]);
    // With nothing of the newer one's there, it doesn't say there is; and it
    // comes before advice that was there already.
    const o = buildOverview(facts({ wentBack: { newer: "3.11.0", here: "3.10.0" }, accounts: [account("sam", { requireTwoFactor: true })] }));
    expect(o.attention.map((a) => a.id)).toEqual(["config:newer", "account:sam"]);
    expect(o.attention[0].detail).toBe("It was 3.11.0, and this is 3.10.0. If you didn't mean to go back, start 3.11.0 again.");
    expect(buildOverview(facts({ wentBack: null })).attention).toEqual([]);
  });

  it("names the settings this version doesn't know, as news and not a fault (#1459)", () => {
    const [item] = buildOverview(facts({ unknownKeys: [{ what: "settings.later" }] })).attention;
    expect(item).toMatchObject({ id: "config:unknown", level: "info", title: "A setting in config.yaml isn't one this version knows" });
    expect(item.detail).toBe("settings.later. A newer version may have written it, or its name is misspelled. It does nothing here, and saving keeps it in the file.");
    // Each of them, however many there are.
    const seven = ["a", "b", "c", "d", "e", "f", "g"];
    const many = buildOverview(facts({ unknownKeys: seven.map((what) => ({ what })) })).attention[0];
    expect(many.title).toBe("7 settings in config.yaml aren't ones this version knows");
    expect(many.names).toEqual(seven);
    expect(many.detail).toMatch(/^A newer version may have written them, or their names are misspelled\. They do/);
  });

  // A misspelled setting is easier to miss than one that isn't valid.
  it("says what a misspelled setting was probably meant to be, and some before other advice (#1459)", () => {
    const o = buildOverview(
      facts({
        accounts: [{ id: "sam", name: "Sam", enabled: true, requireTwoFactor: true, totp: false, passkeys: 0 }],
        unknownKeys: [{ what: "settings.tittle", like: "title" }, { what: 'board "home".visibilty', like: "visibility", first: true }],
      })
    );
    expect(o.attention.map((a) => [a.id, a.level])).toEqual([
      ["config:misspelled", "warn"],
      ["account:sam", "warn"],
      ["config:unknown", "info"],
    ]);
    expect(o.attention[0]).toMatchObject({ title: "A setting in config.yaml looks misspelled", detail: 'board "home".visibilty: did you mean visibility? As written, it does nothing here, and saving keeps it in the file.' });
    expect(o.attention[2].detail).toMatch(/^settings\.tittle: did you mean title\? As written, it/);
  });

  it("says who can see what a misspelled setting is on, where that's known (#1459)", () => {
    const board = { what: 'board "home".visibilty', like: "visibility", first: true as const, seen: "everyone can see this board" };
    const line = 'board "home".visibilty: did you mean visibility? As written it does nothing, so everyone can see this board';
    const one = buildOverview(facts({ unknownKeys: [board] })).attention[0];
    expect(one).toMatchObject({ detail: `${line}. Saving keeps it in the file.` });
    expect(one.names).toBeUndefined();
    const app = { what: 'app "nas".privat', like: "private", first: true as const };
    expect(buildOverview(facts({ unknownKeys: [board, app] })).attention[0]).toMatchObject({
      detail: "Each does nothing until its name is fixed in the file. Saving keeps them there as they are.",
      names: [line, 'app "nas".privat: did you mean private?'],
    });
  });
});
