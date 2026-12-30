import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { boardsSchema, integrationSchema, newInstance, settingsSchema, type Integration, type Settings, type WidgetInstance } from "./schema";
import { ADMIN_VIEW } from "./visibility";
import type { Viewer } from "./api-auth";

// The calendar page's loader (#839): what each viewer is sent, and what
// stays on the server.
const NOW = Date.parse("2026-12-17T18:00:00Z");
const DAY = 86_400_000;

const site = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("./config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./config")>()),
  getSiteConfig: async () => site.current,
}));
const fetchForecast = vi.hoisted(() => vi.fn());
vi.mock("./weather", async (importOriginal) => ({ ...(await importOriginal<typeof import("./weather")>()), fetchForecast }));

import { calendarColors, loadCalendarPage, readCalendarExtras, MAX_PAGE_ENTRIES, NOTES_BUDGET } from "./calendar-page-load";
import { dayKeyAt } from "./calendar";
import { FEED_COLORS, entriesByDay, entryOver } from "./calendar-page";
import { nextMoonPhase } from "./moon";
import { accessOf } from "./permissions";

const FAMILY = "https://cal.example.test/family-token-1f2e.ics";
const PRIVATE = "https://cal.example.test/private-token-77aa.ics";
const SONARR = "http://sonarr.calendar.test:8989";
const RADARR = "http://radarr.calendar.test:7878";
const SECRETS = [/token-/, /calendar\.test/, /sonarr-key/, /radarr-key/, /\/data\//, /hunter2/];

const vevent = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const ics = (name: string, ...events: string[][]) => ["BEGIN:VCALENDAR", ...(name ? [`X-WR-CALNAME:${name}`] : []), ...events.flat(), "END:VCALENDAR"].join("\r\n");
const FAMILY_ICS = ics(
  "Family",
  vevent("UID:1", "SUMMARY:Dentist", "DTSTART:20261218T150000Z", "DTEND:20261218T154500Z", "LOCATION:High Street", "DESCRIPTION:Bring the form"),
  vevent("UID:2", "SUMMARY:Bin day", "DTSTART;VALUE=DATE:20261217"),
  vevent("UID:3", "SUMMARY:Long ago", "DTSTART:20200101T100000Z")
);
const PRIVATE_ICS = ics("someone@example.com", vevent("UID:9", "SUMMARY:Payroll", "DTSTART:20261219T090000Z"));

const cal = (id: string, url: string, over: Partial<WidgetInstance> = {}) => ({ ...newInstance("calendar", id), url, ...over }) as WidgetInstance;
const countdown = (id: string, items: { label: string; date: string }[]) => ({ ...newInstance("countdown", id), items }) as WidgetInstance;
const integration = (id: string, type: "sonarr" | "radarr" | "plex", url: string, over: Partial<Integration> = {}) =>
  integrationSchema.parse({ id, type, url, apiKey: `${type}-key`, ...over });

function setSite(over: { settings?: Record<string, unknown>; widgets?: WidgetInstance[]; integrations?: Integration[]; sections?: { home?: string[]; infra?: string[] } } = {}) {
  const widgets = over.widgets ?? [cal("family", FAMILY), cal("ops", PRIVATE), countdown("dates", [{ label: "Domain renewal", date: "2026-12-24" }, { label: "", date: "not a date" }])];
  const sections = over.sections ?? { home: ["family", "dates"], infra: ["ops"] };
  site.current = {
    auth: {},
    settings: settingsSchema.parse({ timezone: "America/Chicago", weather: { enabled: false }, ...over.settings }) as Settings,
    boards: boardsSchema.parse([
      { id: "home", name: "Home", layout: { sections: (sections.home ?? []).map((widget) => ({ widget })) } },
      { id: "infra", name: "Infra", visibility: "private", layout: { sections: (sections.infra ?? []).map((widget) => ({ widget })) } },
    ]),
    widgets,
    integrations: over.integrations ?? [],
  };
}

const episode = { airDateUtc: "2026-12-19T02:00:00Z", seasonNumber: 2, episodeNumber: 3, title: "Who Is Alive?", series: { title: "Severance", path: "/data/tv/Severance" } };
const movie = { title: "Dune: Part Two", digitalRelease: "2026-12-26T00:00:00Z", path: "/data/movies/Dune" };

function stubFetch(over: { sonarr?: (url: string) => Promise<Response> } = {}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url.startsWith(FAMILY)) return new Response(FAMILY_ICS);
    if (url.startsWith(PRIVATE)) return new Response(PRIVATE_ICS);
    if (url.startsWith(SONARR)) return over.sonarr ? over.sonarr(url) : new Response(JSON.stringify([episode]));
    if (url.startsWith(RADARR)) return new Response(JSON.stringify([movie]));
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const member = { account: { id: "sam", groups: [] }, isAdmin: false } as unknown as Viewer;
const admin = ADMIN_VIEW as unknown as Viewer;
// Whoever's looking, with what the site's permission sets give them (#1183).
const as = async (viewer: Viewer | null) => ({ viewer, access: accessOf(site.current as Parameters<typeof accessOf>[0], viewer) });
const titles = (data: { entries: { title: string }[] }) => data.entries.map((e) => e.title);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  fetchForecast.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the calendar page with no feed (#839)", () => {
  it("still has every date's sun and moon, and the next full and new moons", async () => {
    setSite({ widgets: [], sections: {} });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.hasFeed).toBe(false);
    expect(data.entries).toEqual([]);
    expect(data.sources).toEqual([]);
    expect([data.from, data.to]).toEqual(["2026-10-08", "2027-04-26"]);
    expect(Object.keys(data.sun)).toHaveLength(201);
    expect(Object.keys(data.moon)).toHaveLength(201);
    // Washington in December: up about nine and a half hours.
    const [rise, set] = data.sun["2026-12-17"] as [number, number];
    expect((set - rise) / 3_600_000).toBeGreaterThan(9);
    expect((set - rise) / 3_600_000).toBeLessThan(10);
    expect(data.nextMoons.full).toBeGreaterThan(NOW);
    expect(data.nextMoons.new).toBeGreaterThan(NOW);
    expect(data.weather).toBeNull();
    expect(data.place).toBe("Washington, District of Columbia, US");
    expect(data.southern).toBe(false);
  });

  it("has the forecast on its days when the weather is on, and asks for none when it's off", async () => {
    setSite({ widgets: [], sections: {}, settings: { weather: { enabled: true, units: "metric" } } });
    stubFetch();
    fetchForecast.mockResolvedValue({
      current: { temperature: 4.2, code: 3, isDay: true },
      daily: [{ date: "2026-12-17", code: 3, max: 6.1, min: -1, precipProbabilityMax: 20 }, { date: "2026-12-18", code: 71, max: 1, min: -4, precipProbabilityMax: 80 }],
    });
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.weather).toEqual({
      units: "metric",
      now: { temperature: 4.2, code: 3, isDay: true },
      days: { "2026-12-17": { code: 3, max: 6.1, min: -1, precip: 20 }, "2026-12-18": { code: 71, max: 1, min: -4, precip: 80 } },
    });
    fetchForecast.mockClear();
    setSite({ widgets: [], sections: {} });
    await loadCalendarPage(await as(null), NOW);
    expect(fetchForecast).not.toHaveBeenCalled();
  });

  it("tells the sun's times by the place's own clock where the forecast names its zone", async () => {
    setSite({ widgets: [], sections: {}, settings: { timezone: "UTC", weather: { enabled: true } } });
    stubFetch();
    fetchForecast.mockResolvedValue({ current: { temperature: 40, code: 0, isDay: true }, daily: [], timeZone: "America/New_York" });
    expect((await loadCalendarPage(await as(null), NOW)).placeZone).toBe("America/New_York");
    // One it doesn't name, or names wrongly, falls back to the site's.
    fetchForecast.mockResolvedValue({ current: { temperature: 40, code: 0, isDay: true }, daily: [], timeZone: "Not/AZone" });
    expect((await loadCalendarPage(await as(null), NOW)).placeZone).toBe("UTC");
    setSite({ widgets: [], sections: {} });
    const page = await loadCalendarPage(await as(null), NOW);
    expect(page.placeZone).toBe("America/Chicago");
    // Its place is Washington, near enough for the clock to be its own (#1261).
    expect(page.otherClock).toBe(false);
  });

  it("puts a moon's quarter on its date by the place's clock, as the header names it", async () => {
    // A new install's zone is UTC, and its place's New York: a quarter
    // early in the morning, UTC, is on the day before there.
    setSite({ widgets: [], sections: {}, settings: { timezone: "UTC", weather: { enabled: true } } });
    stubFetch();
    fetchForecast.mockResolvedValue({ current: { temperature: 40, code: 0, isDay: true }, daily: [], timeZone: "America/New_York" });
    const data = await loadCalendarPage(await as(null), NOW);
    const quarters: { at: number; phase: number }[] = [];
    for (const quarter of [0, 1, 2, 3] as const) {
      for (let t = nextMoonPhase(Date.parse(`${data.from}T12:00:00Z`), quarter); t < Date.parse(`${data.to}T00:00:00Z`); t = nextMoonPhase(t + DAY, quarter)) {
        quarters.push({ at: t, phase: quarter * 2 });
      }
    }
    const early = quarters.filter((q) => dayKeyAt(q.at, "UTC") !== dayKeyAt(q.at, "America/New_York"));
    expect(early.length).toBeGreaterThan(0);
    for (const q of quarters) expect(data.moon[dayKeyAt(q.at, "America/New_York")][0]).toBe(q.phase);
    for (const q of early) expect(data.moon[dayKeyAt(q.at, "UTC")][0]).not.toBe(q.phase);
  });

  it("says the forecast couldn't be read as no weather", async () => {
    setSite({ widgets: [], sections: {}, settings: { weather: { enabled: true } } });
    stubFetch();
    fetchForecast.mockResolvedValue(null);
    expect((await loadCalendarPage(await as(null), NOW)).weather).toBeNull();
  });

  it("has the country's holidays once one is chosen", async () => {
    setSite({ widgets: [], sections: {}, settings: { calendarPage: { holidays: "us" } } });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([{ id: "holidays", kind: "holidays", label: "Holidays", color: 4 }]);
    expect(data.holidaysFor).toBe("United States");
    const christmas = data.entries.find((e) => e.title === "Christmas Day");
    expect(christmas).toMatchObject({ source: "holidays", start: Date.parse("2026-12-25T00:00:00Z"), allDay: true, detail: "Public holiday, United States" });
    expect(titles(data)).toContain("New Year's Day");
  });

  it("puts announcements on their windows, and one without a start that's up on today", async () => {
    setSite({
      widgets: [],
      sections: {},
      settings: {
        statusAnnouncements: [
          { id: "a", title: "Router swap", body: "Wi-Fi is **down** for an hour", kind: "maintenance", startsAt: "2026-12-20T03:00:00Z", endsAt: "2026-12-20T04:00:00Z", apps: [] },
          { id: "b", title: "", body: "", kind: "info", startsAt: "", endsAt: "", apps: [] },
          { id: "c", title: "Long over", body: "", kind: "incident", startsAt: "", endsAt: "2026-12-01T00:00:00Z", apps: [] },
          { id: "d", title: "Backwards", body: "", kind: "info", startsAt: "2026-12-21T10:00:00Z", endsAt: "2026-12-21T09:00:00Z", apps: [] },
          { id: "e", title: "Water off", body: "", kind: "info", startsAt: "2026-12-16T08:00:00Z", endsAt: "", apps: [] },
          // Begun long before the page's first day, and still on.
          { id: "g", title: "Quiet hours", body: "", kind: "info", startsAt: "2026-06-01T08:00:00Z", endsAt: "", apps: [] },
          // A window that holds apps is over once its end is broken.
          { id: "f", title: "Disk swap", body: "", kind: "maintenance", startsAt: "2026-12-15T08:00:00Z", endsAt: "2026-12-15T07:00:00Z", apps: ["plex"] },
        ],
      },
    });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([{ id: "notices", kind: "notices", label: "Announcements", color: 3 }]);
    expect(data.entries).toEqual([
      { id: "n4", source: "notices", title: "Quiet hours", detail: "Notice", start: Date.parse("2026-06-01T08:00:00Z"), allDay: false, untilRemoved: true },
      { id: "n5", source: "notices", title: "Disk swap", detail: "Maintenance", start: Date.parse("2026-12-15T08:00:00Z"), allDay: false },
      // From its start until it's taken down, as on the status page.
      { id: "n3", source: "notices", title: "Water off", detail: "Notice", start: Date.parse("2026-12-16T08:00:00Z"), allDay: false, untilRemoved: true },
      // Today in Chicago, as a date: today wherever it's read.
      { id: "n1", source: "notices", title: "Notice", detail: "Notice", start: Date.parse("2026-12-17T00:00:00Z"), allDay: true, untilRemoved: true },
      { id: "n0", source: "notices", title: "Router swap", detail: "Maintenance", notes: "Wi-Fi is **down** for an hour", markdown: true, start: Date.parse("2026-12-20T03:00:00Z"), end: Date.parse("2026-12-20T04:00:00Z"), allDay: false },
      { id: "n2", source: "notices", title: "Backwards", detail: "Notice", start: Date.parse("2026-12-21T10:00:00Z"), allDay: false, untilRemoved: true },
    ]);
  });
});

describe("the calendar page's feeds and who sees them (#839)", () => {
  it("gives a visitor the calendars and countdowns on the boards they can open, and no more", async () => {
    setSite();
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.hasFeed).toBe(true);
    expect(data.sources).toEqual([
      { id: "feed:family", kind: "feed", label: "Family", color: 1 },
      { id: "countdowns", kind: "countdowns", label: "Countdowns", color: 5 },
    ]);
    expect(titles(data)).toEqual(["Bin day", "Dentist", "Domain renewal"]);
    expect(data.entries[1]).toEqual({
      id: "f0-1",
      source: "feed:family",
      title: "Dentist",
      start: Date.parse("2026-12-18T15:00:00Z"),
      end: Date.parse("2026-12-18T15:45:00Z"),
      allDay: false,
      where: "High Street",
      notes: "Bring the form",
    });
    expect(JSON.stringify(data)).not.toContain("Payroll");
  });

  it("gives an admin the private board's calendar too, named as its card when its feed names a person", async () => {
    setSite();
    stubFetch();
    const data = await loadCalendarPage(await as(admin), NOW);
    expect(data.sources.map((s) => [s.id, s.label])).toEqual([
      ["feed:family", "Family"],
      ["feed:ops", "Calendar"],
      ["countdowns", "Countdowns"],
    ]);
    expect(titles(data)).toContain("Payroll");
    expect(JSON.stringify(data)).not.toContain("someone@example.com");
  });

  it("names a calendar as its settings say, over what its feed calls itself", async () => {
    setSite({ widgets: [cal("family", FAMILY, { name: "  Home  " } as Partial<WidgetInstance>)], sections: { home: ["family"] } });
    stubFetch();
    expect((await loadCalendarPage(await as(null), NOW)).sources[0].label).toBe("Home");
  });

  it("reads one address once, however many cards show it, and tells two alike apart", async () => {
    setSite({
      widgets: [cal("agenda", `${FAMILY}?a`), cal("month", `${FAMILY}?a`), cal("other", `${FAMILY}?b`)],
      sections: { home: ["agenda", "month", "other"] },
    });
    const fetchMock = stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources.map((s) => [s.id, s.label, s.color])).toEqual([
      ["feed:agenda", "Family", 1],
      ["feed:other", "Family 2", 2],
    ]);
    expect(titles(data).filter((t) => t === "Dentist")).toHaveLength(2);
    expect(fetchMock.mock.calls.filter(([u]) => String(u) === `${FAMILY}?a`)).toHaveLength(1);
  });

  it("reads a calendar on two cards with the environment's password when one is 2.x's", async () => {
    // The calendar 2.x had (id "calendar") takes its password from the
    // environment; a second card for it, listed first, has none stored.
    const feed = "https://cal.example.test/env-token-5c.ics";
    vi.stubEnv("CTRLCENTER_CALDAV_PASS", "env-secret");
    setSite({
      widgets: [cal("family-copy", feed, { username: "alice" } as Partial<WidgetInstance>), cal("calendar", feed, { username: "alice" } as Partial<WidgetInstance>)],
      sections: { home: ["family-copy", "calendar"] },
    });
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) =>
      new Headers(init?.headers).get("authorization") === `Basic ${Buffer.from("alice:env-secret").toString("base64")}` ? new Response(FAMILY_ICS) : new Response("no", { status: 401 })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const data = await loadCalendarPage(await as(null), NOW);
      expect(data.sources).toEqual([{ id: "feed:family-copy", kind: "feed", label: "Family", color: 1 }]);
      expect(titles(data)).toContain("Dentist");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("doesn't wait for a slow calendar: the page goes without it this once, and says it's loading", async () => {
    setSite({ widgets: [cal("family", FAMILY), cal("slow", "https://cal.example.test/slow-token-9.ics")], sections: { home: ["family", "slow"] } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => (String(input).includes("slow-token") ? new Promise<Response>(() => {}) : new Response(FAMILY_ICS)))
    );
    vi.useRealTimers();
    const started = Date.now();
    const data = await loadCalendarPage(await as(null), NOW, { waitMs: 50 });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(data.sources).toEqual([
      { id: "feed:family", kind: "feed", label: "Family", color: 1 },
      { id: "feed:slow", kind: "feed", label: "Calendar", color: 2, late: true },
    ]);
    expect(titles(data)).toContain("Dentist");
  });

  it("leaves out an event its calendar has cancelled", async () => {
    const feed = "https://cal.example.test/cancelled-token-3.ics";
    setSite({ widgets: [cal("family", feed)], sections: { home: ["family"] } });
    const withCancelled = ics("Family", vevent("UID:1", "SUMMARY:Lunch", "STATUS:CANCELLED", "DTSTART:20261218T120000Z"), vevent("UID:2", "SUMMARY:Dentist", "DTSTART:20261218T150000Z"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(withCancelled)));
    expect(titles(await loadCalendarPage(await as(null), NOW))).toEqual(["Dentist"]);
  });

  it("marks a calendar that can't be read, and keeps the rest", async () => {
    setSite({ widgets: [cal("family", FAMILY), cal("gone", "https://cal.example.test/gone-token-1.ics")], sections: { home: ["family", "gone"] } });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([
      { id: "feed:family", kind: "feed", label: "Family", color: 1 },
      { id: "feed:gone", kind: "feed", label: "Calendar", color: 2, unread: true },
    ]);
    expect(titles(data)).toContain("Dentist");
  });

  it("gives an admin with no calendar the boards to add one to, with who can open each, and nobody else", async () => {
    setSite({ widgets: [cal("stock", ""), cal("ops", "")], sections: { home: ["stock"], infra: ["ops"] } });
    stubFetch();
    const data = await loadCalendarPage(await as(admin), NOW);
    expect(data.addTo).toEqual({
      boards: [
        { id: "home", name: "Home", who: { level: "everyone", named: 0 } },
        { id: "infra", name: "Infra", who: { level: "admins", named: 0 } },
      ],
      // Where the stock card waits.
      chosen: "home",
    });
    for (const viewer of [null, member]) expect((await loadCalendarPage(await as(viewer), NOW)).addTo).toBeUndefined();
    // Nor once there's a calendar.
    setSite();
    expect((await loadCalendarPage(await as(admin), NOW)).addTo).toBeUndefined();
  });

  it("leaves a hidden card's calendar and countdown off the page", async () => {
    setSite();
    const s = site.current as { boards: { layout: { sections: { widget: string; hidden?: boolean }[] } }[] };
    s.boards[0].layout.sections = s.boards[0].layout.sections.map((r) => ({ ...r, hidden: true }));
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.hasFeed).toBe(false);
    expect(data.entries).toEqual([]);
  });

  it("sends nothing a source is read with", async () => {
    setSite({
      widgets: [cal("family", FAMILY, { username: "alice", password: "hunter2" } as Partial<WidgetInstance>), cal("ops", PRIVATE)],
      sections: { home: ["family"], infra: ["ops"] },
      settings: { media: { enabled: true, who: "everyone", integrations: ["sonarr", "radarr"] } },
      integrations: [integration("sonarr", "sonarr", SONARR), integration("radarr", "radarr", RADARR)],
    });
    stubFetch();
    for (const viewer of [null, member, admin]) {
      const sent = JSON.stringify(await loadCalendarPage(await as(viewer), NOW));
      for (const secret of SECRETS) expect(sent).not.toMatch(secret);
    }
  });

  it("carries the nearest when a calendar has more than the page holds", async () => {
    const many = ics("Busy", ...Array.from({ length: MAX_PAGE_ENTRIES + 300 }, (_, i) => vevent(`UID:m${i}`, `SUMMARY:Slot ${i}`, `DTSTART:${new Date(NOW - 40 * DAY + i * 3_600_000).toISOString().replace(/[-:]|\.\d+/g, "")}`)));
    setSite({ widgets: [cal("busy", "https://cal.example.test/busy.ics")], sections: { home: ["busy"] } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(many)));
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.entries).toHaveLength(MAX_PAGE_ENTRIES);
    // In order, and today's are among them.
    expect(data.entries.every((e, i, all) => i === 0 || all[i - 1].start <= e.start)).toBe(true);
    expect(data.entries.some((e) => Math.abs(e.start - NOW) < 3_600_000)).toBe(true);
  });

  it("gives the notes to what's on now and soon first, not the weeks behind", async () => {
    // Every twelve hours from 70 days back, each with a page of notes: more
    // than the page carries of them.
    const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
    const note = (i: number) => `Agenda ${i}: ${"x".repeat(990)}`.slice(0, 1000);
    const at = (i: number) => NOW - 70 * DAY + i * DAY / 2;
    const many = ics("Club", ...Array.from({ length: 300 }, (_, i) => vevent(`UID:n${i}`, `SUMMARY:Meeting ${i}`, `DTSTART:${stamp(at(i))}`, `DESCRIPTION:${note(i)}`)));
    // And one that began months ago and runs on past today.
    const term = vevent("UID:term", "SUMMARY:Term", "DTSTART;VALUE=DATE:20260901", "DTEND;VALUE=DATE:20270201", `DESCRIPTION:${note(999)}`);
    setSite({ widgets: [cal("club", "https://cal.example.test/club.ics")], sections: { home: ["club"] } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(many.replace("END:VCALENDAR", [...term, "END:VCALENDAR"].join("\r\n")))));
    const data = await loadCalendarPage(await as(null), NOW);
    expect(300 * 1000).toBeGreaterThan(NOTES_BUDGET);
    const told = data.entries.filter((e) => e.notes);
    expect(told.reduce((n, e) => n + e.notes!.length, 0)).toBeLessThanOrEqual(NOTES_BUDGET);
    const away = (e: { start: number; end?: number }) => (e.start > NOW ? e.start - NOW : Math.max(0, NOW - (e.end ?? e.start)));
    const farthestTold = Math.max(...told.map(away));
    expect(data.entries.filter((e) => !e.notes).every((e) => away(e) >= farthestTold)).toBe(true);
    // Today's and the next days' have theirs; the oldest go without.
    const byTitle = (t: string) => data.entries.find((e) => e.title === t)!;
    expect(byTitle("Term").notes).toContain("Agenda 999");
    expect(byTitle("Meeting 140").notes).toContain("Agenda 140");
    expect(byTitle("Meeting 160").notes).toContain("Agenda 160");
    expect(byTitle("Meeting 0").notes).toBeUndefined();
  });
});

describe("what Sonarr and Radarr have coming, on #840's terms and its one setting (#839)", () => {
  const integrations = [integration("sonarr", "sonarr", SONARR), integration("radarr", "radarr", RADARR), integration("sonarr-4k", "sonarr", `${SONARR}/4k`)];
  const media = (who: "members" | "everyone", ids: string[], enabled = true) => ({ media: { enabled, who, integrations: ids } });

  it("is off until an admin turns the household's media on, for an admin too", async () => {
    setSite({ widgets: [], sections: {}, integrations });
    const fetchMock = stubFetch();
    for (const viewer of [null, member, admin]) {
      const data = await loadCalendarPage(await as(viewer), NOW);
      expect(data.sources).toEqual([]);
      expect(data.entries).toEqual([]);
    }
    // Chosen, but switched off: still nothing, and nothing asked.
    setSite({ widgets: [], sections: {}, integrations, settings: media("everyone", ["sonarr", "radarr"], false) });
    for (const viewer of [null, member, admin]) expect((await loadCalendarPage(await as(viewer), NOW)).entries).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows signed-in people only, when it's for members", async () => {
    setSite({ widgets: [], sections: {}, integrations, settings: media("members", ["sonarr", "radarr"]) });
    const fetchMock = stubFetch();
    expect((await loadCalendarPage(await as(null), NOW)).entries).toEqual([]);
    expect((await loadCalendarPage(await as(null), NOW)).sources).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    for (const viewer of [member, admin]) expect(titles(await loadCalendarPage(await as(viewer), NOW))).toEqual(["Severance", "Dune: Part Two"]);
  });

  it("shows everyone a title, a time and what it is, and no more, when it's for everyone", async () => {
    setSite({ widgets: [], sections: {}, integrations, settings: media("everyone", ["sonarr", "radarr"]) });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([
      { id: "episodes", kind: "episodes", label: "Episodes", color: 7 },
      { id: "movies", kind: "movies", label: "Films", color: 8 },
    ]);
    expect(data.entries).toEqual([
      { id: "e0", source: "episodes", title: "Severance", start: Date.parse("2026-12-19T02:00:00Z"), allDay: false, detail: "S02E03 · Who Is Alive?", show: 0, season: 2, episode: 3 },
      { id: "m0", source: "movies", title: "Dune: Part Two", start: Date.parse("2026-12-26T00:00:00Z"), allDay: true, detail: "Digital release" },
    ]);
  });

  it("reads only the integrations picked, and only Sonarr and Radarr, switched on", async () => {
    setSite({
      widgets: [],
      sections: {},
      integrations: [integration("sonarr", "sonarr", SONARR, { enabled: false }), integration("radarr", "radarr", RADARR), integration("plex", "plex", "http://plex.calendar.test:32400")],
      settings: media("everyone", ["sonarr", "plex", "gone"]),
    });
    const fetchMock = stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists an episode two Sonarrs both have once", async () => {
    setSite({ widgets: [], sections: {}, integrations, settings: media("everyone", ["sonarr", "sonarr-4k"]) });
    stubFetch();
    const data = await loadCalendarPage(await as(null), NOW);
    expect(titles(data)).toEqual(["Severance"]);
    expect(data.sources.map((s) => s.id)).toEqual(["episodes"]);
  });

  it("groups one show's same-day episodes like the Media page, but not other shows or days", async () => {
    const burst = `${SONARR}/same-day-burst`;
    setSite({ widgets: [], sections: {}, integrations: [integration("burst", "sonarr", burst)], settings: media("everyone", ["burst"]) });
    stubFetch({
      sonarr: async () =>
        new Response(
          JSON.stringify([
            // E06 airs first, so the grouped range must order episode numbers rather than input or air-time order.
            { airDateUtc: "2026-12-19T18:00:00Z", seasonNumber: 1, episodeNumber: 6, title: "First airing", series: { title: "Shōgun" } },
            // Past midnight UTC, still the same evening in Chicago.
            { airDateUtc: "2026-12-20T01:30:00Z", seasonNumber: 1, episodeNumber: 7, title: "Third airing", series: { title: "Shōgun" } },
            { airDateUtc: "2026-12-19T17:00:00Z", seasonNumber: 2, episodeNumber: 1, title: "Pilot", series: { title: "Other Show" } },
            { airDateUtc: "2026-12-19T19:00:00Z", seasonNumber: 1, episodeNumber: 5, title: "Second airing", series: { title: "Shōgun" } },
            { airDateUtc: "2026-12-20T18:00:00Z", seasonNumber: 1, episodeNumber: 8, title: "The Abyss of Life", series: { title: "Shōgun" } },
          ])
        ),
    });

    const data = await loadCalendarPage(await as(null), NOW);
    const byDay = (zone: string) => entriesByDay(data.entries, data.sources, zone, data.from, data.to);
    const local = byDay("America/Chicago");
    expect(local.get("2026-12-19")).toMatchObject([
      { title: "Other Show", detail: "S02E01 · Pilot" },
      { title: "Shōgun", start: Date.parse("2026-12-19T18:00:00Z"), detail: "3 episodes · S01E05–\u2060E07" },
    ]);
    expect(local.get("2026-12-20")).toMatchObject([{ title: "Shōgun", detail: "S01E08 · The Abyss of Life" }]);
    // In UTC the same episodes fall on two days, two on each.
    const utc = byDay("UTC");
    expect(utc.get("2026-12-19")?.map((e) => e.detail)).toEqual(["S02E01 · Pilot", "2 episodes · S01E05–\u2060E06"]);
    expect(utc.get("2026-12-20")?.map((e) => e.detail)).toEqual(["2 episodes · S01E07–\u2060E08"]);
  });

  it("keeps a day's episodes ahead until the last has aired", async () => {
    setSite({ widgets: [], sections: {}, integrations: [integration("evening", "sonarr", `${SONARR}/evening`)], settings: media("everyone", ["evening"]) });
    stubFetch({
      sonarr: async () => new Response(JSON.stringify([
        { ...episode, airDateUtc: "2026-12-19T18:00:00Z", episodeNumber: 5 },
        { ...episode, airDateUtc: "2026-12-19T21:00:00Z", episodeNumber: 6 },
      ])),
    });
    const data = await loadCalendarPage(await as(null), NOW);
    const [row] = entriesByDay(data.entries, data.sources, "UTC", data.from, data.to).get("2026-12-19")!;
    expect(row).toMatchObject({ detail: "2 episodes · S02E05–\u2060E06", start: Date.parse("2026-12-19T18:00:00Z") });
    expect(entryOver(row, Date.parse("2026-12-19T18:01:00Z"), "UTC")).toBe(false);
    expect(entryOver(row, Date.parse("2026-12-19T21:00:00Z"), "UTC")).toBe(true);
  });

  it("keeps an episode's new date when another Sonarr still has the old one", async () => {
    const feeds = ["old", "new"].map((id) => integration(id, "sonarr", `${SONARR}/moved-${id}`));
    setSite({ widgets: [], sections: {}, integrations: feeds, settings: media("everyone", ["old", "new"]) });
    stubFetch({
      sonarr: async (url) => new Response(JSON.stringify([{ ...episode, airDateUtc: url.includes("moved-old") ? "2026-12-15T02:00:00Z" : "2026-12-18T02:00:00Z" }])),
    });
    const { entries } = await readCalendarExtras(["episodes"], await as(null), NOW);
    expect(entries.map((e) => e.start)).toEqual([Date.parse("2026-12-18T02:00:00Z")]);
  });

  it("counts a number once across feeds, keeps namesakes apart and sends no series identifiers", async () => {
    const feeds = ["one", "two"].map((id) => integration(id, "sonarr", `${SONARR}/overlap-${id}`));
    setSite({ widgets: [], sections: {}, integrations: feeds, settings: media("everyone", ["one", "two"]) });
    const show = { title: "The Bridge", tvdbId: 7654321 };
    const same = { ...episode, series: show, title: "TBA" };
    stubFetch({
      sonarr: async (url) => new Response(JSON.stringify(url.includes("overlap-one")
        ? [same, { ...same, series: { title: show.title, tvdbId: 8765432 }, title: "Namesake" }]
        : [{ ...same, title: "Crossing", airDateUtc: "2026-12-19T03:00:00Z" }])),
    });
    const data = await loadCalendarPage(await as(null), NOW);
    const days = entriesByDay(data.entries, data.sources, "UTC", data.from, data.to);
    expect(days.get("2026-12-19")).toMatchObject([
      { title: show.title, start: Date.parse(episode.airDateUtc), detail: "S02E03 · Crossing" },
      { title: show.title, detail: "S02E03 · Namesake" },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/7654321|8765432|tvdb:/);
  });

  it("doesn't wait for a slow service: the page goes without it this once", async () => {
    setSite({ widgets: [], sections: {}, integrations: [integration("slow", "sonarr", `${SONARR}/slow`)], settings: media("everyone", ["slow"]) });
    stubFetch({ sonarr: () => new Promise(() => {}) });
    // Timed by the real clock: the fake one stands still at NOW.
    vi.useRealTimers();
    const started = Date.now();
    const data = await loadCalendarPage(await as(null), NOW, { waitMs: 30 });
    expect(Date.now() - started).toBeLessThan(2_000);
    // Said: not an empty list, and not one that can't be read.
    expect(data.sources).toEqual([{ id: "episodes", kind: "episodes", label: "Episodes", color: 7, late: true }]);
    expect(data.entries).toEqual([]);
  });

  it("says one that failed slowly can't be read, the next time, without asking it again", async () => {
    // A host that's off: the connection fails after the page's wait.
    setSite({ widgets: [], sections: {}, integrations: [integration("off", "sonarr", `${SONARR}/off`)], settings: media("everyone", ["off"]) });
    const fetchMock = vi.fn(() => new Promise<Response>((_, reject) => setTimeout(() => reject(new TypeError("fetch failed")), 80)));
    vi.stubGlobal("fetch", fetchMock);
    vi.useRealTimers();
    expect((await loadCalendarPage(await as(null), NOW, { waitMs: 20 })).sources).toEqual([{ id: "episodes", kind: "episodes", label: "Episodes", color: 7, late: true }]);
    await new Promise((r) => setTimeout(r, 150));
    const asked = fetchMock.mock.calls.length;
    // Drawn again: not still loading, for good, but can't be read.
    expect((await loadCalendarPage(await as(null), NOW, { waitMs: 20 })).sources).toEqual([{ id: "episodes", kind: "episodes", label: "Episodes", color: 7, unread: true }]);
    expect(fetchMock).toHaveBeenCalledTimes(asked);
  });

  it("marks one that can't be read, and keeps what the others answered", async () => {
    // Addresses of their own: a read is kept a while (lib/swr-cache.ts).
    const own = [integration("sonarr", "sonarr", SONARR), integration("broken", "sonarr", `${SONARR}/broken`), integration("quiet", "radarr", `${RADARR}/quiet`)];
    setSite({ widgets: [], sections: {}, integrations: own, settings: media("everyone", ["sonarr", "broken", "quiet"]) });
    // One Sonarr fails; the other has the episode.
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith(`${SONARR}/broken`)) return new Response("down", { status: 500 });
      if (url.startsWith(SONARR)) return new Response(JSON.stringify([episode]));
      if (url.startsWith(`${RADARR}/quiet`)) return new Response(JSON.stringify([]));
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const data = await loadCalendarPage(await as(null), NOW);
    expect(data.sources).toEqual([
      { id: "episodes", kind: "episodes", label: "Episodes", color: 7, unread: true },
      // One that answered with nothing coming has nothing to say.
      { id: "movies", kind: "movies", label: "Films", color: 8 },
    ]);
    expect(titles(data)).toEqual(["Severance"]);
  });
});

// #1224: what a calendar's card and a kiosk's week show beside their
// calendar, to the people the page shows it to.
describe("what a calendar's card shows beside its calendar (#1224)", () => {
  const ALL = ["holidays", "notices", "countdowns", "episodes", "movies"] as const;
  const kinds = (data: { sources: { id: string }[] }) => data.sources.map((s) => s.id);
  const feeds = [integration("tv", "sonarr", SONARR), integration("films", "radarr", RADARR)];
  const mediaOn = (who: "members" | "everyone") => ({ media: { enabled: true, who, integrations: ["tv", "films"] } });

  it("brings the page's holidays, announcements and countdowns ahead, and only the kinds asked for", async () => {
    stubFetch();
    setSite({
      settings: {
        calendarPage: { holidays: "us" },
        statusAnnouncements: [
          { id: "m", title: "Router swap", body: "Mind the **Wi-Fi**", kind: "maintenance", startsAt: "2026-12-19T18:00:00Z", endsAt: "2026-12-19T19:00:00Z", apps: [] },
          { id: "old", title: "Last month's", body: "", kind: "maintenance", startsAt: "2026-11-19T18:00:00Z", endsAt: "2026-11-19T19:00:00Z", apps: [] },
        ],
      },
    });
    const all = await readCalendarExtras(ALL, await as(null), NOW);
    expect(kinds(all)).toEqual(["holidays", "notices", "countdowns"]);
    expect(titles(all)).toEqual(expect.arrayContaining(["Christmas Day", "Router swap", "Domain renewal"]));
    expect(titles(all)).not.toContain("Last month's");
    // Its words are the page's to show, not the card's to carry.
    expect(JSON.stringify(all)).not.toContain("Wi-Fi");
    // In words, where the page has a chip.
    expect(all.entries.find((e) => e.title === "Domain renewal")?.detail).toBe("Countdown");
    expect(kinds(await readCalendarExtras(["notices"], await as(null), NOW))).toEqual(["notices"]);
    expect(await readCalendarExtras([], await as(null), NOW)).toEqual({ sources: [], entries: [] });
  });

  it("has a countdown only for those who can open a board it's on", async () => {
    stubFetch();
    setSite({
      widgets: [countdown("dates", [{ label: "Domain renewal", date: "2026-12-24" }]), countdown("ops", [{ label: "Layoffs", date: "2026-12-26" }])],
      sections: { home: ["dates"], infra: ["ops"] },
    });
    expect(titles(await readCalendarExtras(ALL, await as(null), NOW))).toEqual(["Domain renewal"]);
    expect(titles(await readCalendarExtras(ALL, await as(member), NOW))).toEqual(["Domain renewal"]);
    expect(titles(await readCalendarExtras(ALL, await as(admin), NOW))).toEqual(["Domain renewal", "Layoffs"]);
  });

  it("has episodes and films only for the people the Media page is for, and asks for none for anyone else", async () => {
    const fetchMock = stubFetch();
    setSite({ widgets: [], sections: {}, integrations: feeds, settings: mediaOn("members") });
    expect((await readCalendarExtras(ALL, await as(null), NOW)).entries).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(kinds(await readCalendarExtras(ALL, await as(member), NOW))).toEqual(["episodes", "movies"]);
    setSite({ widgets: [], sections: {}, integrations: feeds, settings: { media: { ...mediaOn("members").media, enabled: false } } });
    expect((await readCalendarExtras(ALL, await as(admin), NOW)).entries).toEqual([]);
    setSite({ widgets: [], sections: {}, integrations: feeds, settings: mediaOn("everyone") });
    const visitor = await readCalendarExtras(ALL, await as(null), NOW);
    expect(titles(visitor)).toEqual(expect.arrayContaining(["Severance", "Dune: Part Two"]));
    for (const secret of SECRETS) expect(JSON.stringify(visitor)).not.toMatch(secret);
  });

  it("has a film that comes out two ways on a day once on the page too, and each day it comes out on others", async () => {
    const films = [
      { title: "Dune: Part Two", inCinemas: "2026-12-26T00:00:00Z", digitalRelease: "2026-12-26T00:00:00Z" },
      { title: "Flow", inCinemas: "2026-12-26T00:00:00Z", digitalRelease: "2026-12-30T00:00:00Z" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(films))));
    setSite({ widgets: [], sections: {}, integrations: [integration("films", "radarr", "http://radarr-page.calendar.test:7878")], settings: { media: { enabled: true, who: "everyone", integrations: ["films"] } } });
    const { entries } = await loadCalendarPage(await as(null), NOW);
    expect(entries.filter((e) => e.source === "movies").map((e) => [e.title, e.detail, new Date(e.start).toISOString().slice(0, 10)])).toEqual([
      ["Dune: Part Two", "In cinemas, digital release", "2026-12-26"],
      ["Flow", "In cinemas", "2026-12-26"],
      ["Flow", "Digital release", "2026-12-30"],
    ]);
  });

  it("has a film that comes out two ways on a day once, and nothing past a month", async () => {
    const both = { title: "Dune: Part Two", inCinemas: "2026-12-26T00:00:00Z", digitalRelease: "2026-12-26T00:00:00Z", physicalRelease: "2027-02-01T00:00:00Z" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([both]))));
    setSite({ widgets: [], sections: {}, integrations: [integration("films", "radarr", "http://radarr-both.calendar.test:7878")], settings: { calendarPage: { holidays: "us" }, media: { enabled: true, who: "everyone", integrations: ["films"] } } });
    const { entries } = await readCalendarExtras(["holidays", "movies"], await as(null), NOW);
    expect(entries.filter((e) => e.source === "movies").map((e) => [e.title, e.detail])).toEqual([["Dune: Part Two", "In cinemas, digital release"]]);
    expect(entries.map((e) => e.title)).not.toContain("Presidents' Day");
  });

  it("goes further back for a month, which shows its past days", async () => {
    stubFetch();
    setSite({ widgets: [], sections: {}, settings: { calendarPage: { holidays: "us" } } });
    expect(titles(await readCalendarExtras(["holidays"], await as(null), NOW))).not.toContain("Thanksgiving Day");
    expect(titles(await readCalendarExtras(["holidays"], await as(null), NOW, { backDays: 40 })).some((t) => t.startsWith("Thanksgiving"))).toBe(true);
  });
});

describe("a calendar's colour (#1243)", () => {
  const feedOf = (id: string) => `https://cal.example.test/${id}.ics`;
  // Boards by who they're for, each with the calendars named.
  const boards = (on: { everyone?: string[]; members?: string[]; sam?: string[]; admins?: string[] }) => {
    const ids = Object.values(on).flat();
    setSite({ widgets: [...new Set(ids)].map((id) => cal(id, feedOf(id))) });
    const board = (id: string, widgets: string[] = [], over = {}) => ({ id, name: id, visibility: "private", ...over, layout: { sections: widgets.map((widget) => ({ widget })) } });
    (site.current as { boards: unknown }).boards = boardsSchema.parse([
      board("sams", on.sam, { audience: { users: ["sam"] } }),
      board("admins", on.admins),
      board("members", on.members, { audience: { members: true } }),
      board("everyone", on.everyone, { visibility: "public" }),
    ]);
  };
  const other = { account: { id: "alex", groups: [] }, isAdmin: false } as unknown as Viewer;
  const seen = async (viewer: Viewer | null) => Object.fromEntries(await calendarColors(viewer));

  it("is the same for everyone who sees it, on the cards and the page", async () => {
    boards({ sam: ["sams"], admins: ["ops", "work"], members: ["house"], everyone: ["family", "school"] });
    stubFetch();
    const all = await seen(admin);
    expect(new Set(Object.values(all)).size).toBe(6);
    for (const viewer of [null, other, member]) expect(all).toMatchObject(await seen(viewer));
    expect(Object.keys(await seen(member)).sort()).toEqual(["family", "house", "sams", "school"]);
    const page = await loadCalendarPage(await as(member), NOW);
    expect(Object.fromEntries(page.sources.map((s) => [s.id.slice("feed:".length), s.color]))).toEqual(await seen(member));
  });

  it("skips none of the colours for a visitor or a member, whatever they can't see", async () => {
    boards({ sam: ["sams"], admins: ["ops", "work"], members: ["house"], everyone: ["family", "school"] });
    expect(await seen(null)).toEqual({ family: FEED_COLORS[0], school: FEED_COLORS[1] });
    expect(await seen(other)).toEqual({ family: FEED_COLORS[0], school: FEED_COLORS[1], house: FEED_COLORS[2] });
  });

  it("isn't changed for someone by a calendar added later that they can't see", async () => {
    boards({ sam: ["sams"], everyone: ["family"] });
    const before = await seen(member);
    for (const more of [["a"], ["a", "b", "c"], ["a", "b", "c", "d", "e", "f", "g", "h", "i"]]) {
      boards({ sam: ["sams"], admins: more, everyone: ["family"] });
      expect(await seen(member)).toEqual(before);
    }
  });

  it("is the same with a new password", async () => {
    const signedIn = (password: string) => {
      boards({ sam: ["sams", "band"], everyone: ["family"] });
      const { widgets } = site.current as unknown as { widgets: { id: string }[] };
      Object.assign(widgets.find((w) => w.id === "sams")!, { username: "sam", password });
    };
    signedIn("first");
    const before = await seen(member);
    for (const password of ["second", "third", "fourth", "fifth"]) {
      signedIn(password);
      expect(await seen(member)).toEqual(before);
    }
  });

  it("isn't another's on a page of eight or fewer, however many the site has", async () => {
    const many = Array.from({ length: 12 }, (_, i) => `ops${i}`);
    const sams = ["one", "two", "three", "four", "five", "six"];
    boards({ admins: many, sam: sams, everyone: ["family", "school"] });
    expect(new Set(Object.values(await seen(member))).size).toBe(8);
    // Every colour is used twice, or three times, before one is a fourth.
    const count = Object.values(await seen(admin)).reduce((n, c) => n.set(c, (n.get(c) ?? 0) + 1), new Map<number, number>());
    expect([...count.values()].sort()).toEqual([2, 2, 2, 2, 3, 3, 3, 3]);
  });
});
