import fs from "node:fs/promises";
import path from "node:path";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { useScratchConfig } from "@/lib/testing/routes";
import { integrationSchema, newInstance, type AppItem, type Settings, type WidgetInstance } from "@/lib/schema";
import type { LayoutWidget } from "@/lib/layout";
import { accessOf, type Permission } from "../permissions";
import { LITE_CATALOG } from "../services/catalog";
import { mapLiteSnapshot } from "../services/lite";

// The server's half of a kiosk's ambient view (#649, #847): only the parts
// the board shows are read, as a visitor reads them, and what they're
// fetched with stays on the server.
let loadAmbient: typeof import("./ambient-load").loadAmbient;
let ambientOffered: typeof import("./ambient-load").ambientOffered;

const fetchForecast = vi.hoisted(() =>
  vi.fn(async () => ({
    current: { temperature: 21, humidity: 40, code: 1, isDay: true, feelsLike: 20, windSpeed: 5 },
    hourly: [],
    daily: [
      { date: "2098-12-31", code: 3, max: 9.4, min: 1.2, sunrise: "2098-12-31T07:12", uvIndexMax: 2 },
      { date: "2099-01-01", code: 61, max: 7, min: 0, sunrise: "2099-01-01T07:12", uvIndexMax: 1 },
    ],
    utcOffsetSeconds: 0,
  }))
);
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  fetchForecast,
}));
const collectSystemStats = vi.hoisted(() =>
  vi.fn(async () => ({ source: "container" as const, cpu: { percent: 12.3, cores: 4 }, memory: null, disks: [] }))
);
vi.mock("@/lib/system-stats", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/system-stats")>()),
  collectSystemStats,
}));
// The Monitor's snapshot of an integration: Sonarr with one episode ahead.
const getMonitorSnapshot = vi.hoisted(() => vi.fn());
vi.mock("@/lib/monitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/monitor")>()),
  getMonitorSnapshot,
}));

const HOME_URL = "https://cal.example.test/home-cal-token-1f2e.ics";
const WORK_URL = "https://cal.example.test/work.ics";
const DOWN_URL = "https://cal.example.test/down.ics";
const FEED_URL = "https://feeds.example.test/rss?key=feed-token-9c8b";
const DEAD_FEED = "https://feeds.example.test/gone";
const API_URL = "http://power.lan/now";
const SECRETS = [/cal-token/, /feed-token/, /power\.lan/, /\$\.watts/, /private-volume/];

const vevent = (uid: string, summary: string, start: string) =>
  ["BEGIN:VEVENT", `UID:${uid}`, `SUMMARY:${summary}`, `DTSTART:${start}`, "LOCATION:12 Private Road", "END:VEVENT"];
const ics = (...events: string[][]) => ["BEGIN:VCALENDAR", ...events.flat(), "END:VCALENDAR"].join("\r\n");
const RSS =
  '<?xml version="1.0"?><rss version="2.0"><channel><title>Wire</title>' +
  "<item><title>First headline</title><link>https://news.example.test/a</link><pubDate>Wed, 31 Dec 2098 09:00:00 GMT</pubDate></item>" +
  "<item><title>Second headline</title><link>https://news.example.test/b</link></item></channel></rss>";

const home = { ...newInstance("calendar", "home-cal"), url: HOME_URL };
const work = { ...newInstance("calendar", "work-cal"), url: WORK_URL };
const down = { ...newInstance("calendar", "down-cal"), url: DOWN_URL };
const unset = { ...newInstance("calendar", "unset-cal"), url: "" };
const soon = { ...newInstance("countdown", "soon"), items: [{ label: "Domain renewal", date: "2099-01-01" }] };
const notes = { ...newInstance("notes", "notes"), title: "House rules", content: "- Bins on **Monday**" };
const blank = newInstance("notes", "blank");
const news = { ...newInstance("feed", "news"), urls: [FEED_URL], count: 5 };
const dead = { ...newInstance("feed", "dead"), title: "Local news", urls: [DEAD_FEED] };
const zones = {
  ...newInstance("worldClocks", "zones"),
  items: [
    { label: "", timeZone: "Europe/London" },
    { label: "Head office", timeZone: "Asia/Tokyo" },
    { label: "Nowhere", timeZone: "Not/AZone" },
  ],
};
const server = { ...newInstance("systemStats", "server"), title: "This server", disks: [{ label: "Media", path: "/mnt/private-volume-7d6a" }] };
const tile = { ...newInstance("integration", "tile"), integration: "sonarr", visibility: "public" as const };
const mine = { ...newInstance("integration", "mine"), integration: "sonarr" };
const power = {
  ...newInstance("api", "power"),
  title: "Power",
  url: API_URL,
  fields: [{ label: "Now", path: "$.watts", unit: "W" }],
  visibility: "public" as const,
};
const secret = { ...power, id: "secret", title: "Secret", visibility: "admin" as const };
const media = { ...newInstance("apps", "media"), filter: { group: "media", tag: "", private: "any" as const } };
const mediaStatus = { ...newInstance("status", "media-status"), filter: { group: "media", tag: "", apps: [] } };
const hiddenStatus = { ...newInstance("status", "hidden-status"), filter: { group: "", tag: "", apps: ["vault"] } };
const instances: WidgetInstance[] = [mediaStatus, hiddenStatus, newInstance("status", "s"), home, work, down, unset, soon, notes, blank, news, dead, zones, server, tile, mine, power, secret, media];

const app = (id: string, group: string) => ({ id, name: id, url: `https://${id}.lan`, icon: id, group, tags: [], private: false }) as unknown as AppItem;
const APPS = [app("plex", "media"), app("nas", "infra")];

const row = (id: string, type: LayoutWidget["type"], hidden = false): LayoutWidget => ({ id, type, span: 8, hidden });
let settings: Settings;

beforeAll(async () => {
  await useScratchConfig();
  const config = await import("@/lib/config");
  await config.replaceWidgets(instances);
  await config.replaceIntegrations([integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.lan", apiKey: "k" })]);
  settings = (await config.readConfigInternal()).settings;
  settings = { ...settings, timezone: "UTC", weather: { ...settings.weather, enabled: true } };
  ({ loadAmbient, ambientOffered } = await import("./ambient-load"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchForecast.mockClear();
  collectSystemStats.mockClear();
  getMonitorSnapshot.mockReset();
  // What each source last answered (#883) is one test's, not the next's.
  (globalThis as unknown as Record<string, Map<string, unknown> | undefined>).__ctrlcenterAmbientSources?.clear();
});

function stubSources() {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(HOME_URL))
      return new Response(ics(vevent("1", "Dinner", "20990101T180000Z"), vevent("2", "Shared", "20990102T180000Z")));
    if (url.startsWith(WORK_URL))
      return new Response(ics(vevent("3", "Standup", "20990101T150000Z"), vevent("4", "Shared", "20990102T180000Z")));
    if (url === FEED_URL) return new Response(RSS, { headers: { "content-type": "application/rss+xml" } });
    if (url === API_URL) return Response.json({ watts: 412 });
    return new Response("", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  getMonitorSnapshot.mockImplementation(async (list: { id: string; type: string }[]) =>
    list.map((i) => ({
      id: i.id,
      type: i.type,
      label: "x",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      data: { upcoming: [{ title: "A private title", subtitle: "S01E01", at: NOW.getTime() + 3_600_000 }], recent: [], health: [] },
      error: null,
      at: NOW.getTime(),
    }))
  );
  return fetchMock;
}

const NOW = new Date("2098-12-31T12:00:00Z");
const load = async (widgets: LayoutWidget[], over: Partial<Parameters<typeof loadAmbient>[0]> = {}) =>
  loadAmbient({ settings, widgets, instances: instances.filter((w) => widgets.some((r) => r.id === w.id)), apps: APPS, statusEnabled: true, access: accessOf(await (await import("@/lib/config")).readConfigInternal(), null), now: NOW, ...over });

// #1227: a status card can be about some of the apps, and the ring says
// what it does.
describe("loadAmbient: the status ring", () => {
  it("is about the apps the board's status cards are", async () => {
    stubSources();
    expect((await load([row("s", "status")])).statusApps).toBeUndefined();
    expect(await load([row("media-status", "status")])).toMatchObject({ status: true, statusApps: ["plex"] });
    // Any card about every app, or the header card, is about every one.
    expect((await load([row("media-status", "status"), row("s", "status")])).statusApps).toBeUndefined();
    expect((await load([row("media-status", "status"), row("h", "headerCard")])).statusApps).toBeUndefined();
  });

  it("isn't drawn for a card about an app visitors don't see, and never names it", async () => {
    stubSources();
    const data = await load([row("hidden-status", "status")]);
    expect(data.status).toBe(false);
    expect(JSON.stringify(data)).not.toContain("vault");
  });
});

describe("loadAmbient", () => {
  it("reads the board's calendars as one, the forecast, its countdowns and clocks", async () => {
    stubSources();
    const data = await load([
      row("home-cal", "calendar"),
      row("work-cal", "calendar"),
      row("soon", "countdown"),
      row("zones", "worldClocks"),
      row("w", "weather"),
      row("s", "status"),
      row("f", "favorites"),
    ]);
    // In order, an event both calendars carry listed once, and only what
    // the view draws of each.
    expect(data.events).toEqual([
      { summary: "Standup", start: Date.parse("2099-01-01T15:00:00Z"), allDay: false },
      { summary: "Dinner", start: Date.parse("2099-01-01T18:00:00Z"), allDay: false },
      { summary: "Shared", start: Date.parse("2099-01-02T18:00:00Z"), allDay: false },
    ]);
    expect(data.troubles).toEqual([]);
    expect(data.countdowns).toEqual([{ label: "Domain renewal", date: "2099-01-01" }]);
    // A clock without a name goes by its city; a zone that isn't one is gone.
    expect(data.clocks).toEqual([
      { label: "London", timeZone: "Europe/London" },
      { label: "Head office", timeZone: "Asia/Tokyo" },
    ]);
    expect(fetchForecast).toHaveBeenCalledOnce();
    expect(data.initialForecast).toEqual({
      current: { temperature: 21, humidity: 40, code: 1, isDay: true },
      daily: [
        { date: "2098-12-31", code: 3, max: 9.4, min: 1.2 },
        { date: "2099-01-01", code: 61, max: 7, min: 0 },
      ],
    });
    expect(data.panels).toEqual([{ kind: "comingUp", id: "ambient.coming-up" }]);
    expect(data).toMatchObject({ now: NOW.getTime(), weather: true, status: true, favorites: true });
    expect(data.favoriteIds).toBeUndefined();
  });

  it("reads nothing the board doesn't show", async () => {
    const fetchMock = stubSources();
    const data = await load(
      // A hidden calendar, one with no address yet, and an empty note.
      [row("home-cal", "calendar", true), row("unset-cal", "calendar"), row("blank", "notes"), row("news", "feed", true), row("server", "systemStats", true)]
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchForecast).not.toHaveBeenCalled();
    expect(collectSystemStats).not.toHaveBeenCalled();
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
    expect(data).toMatchObject({ weather: false, initialForecast: null, status: false, events: null, troubles: [], countdowns: [], clocks: [], panels: [], favorites: false });
  });

  it("has the sky and the days as a panel, with no week of weather for it", async () => {
    stubSources();
    const sky = newInstance("sky", "sky");
    const data = await load([row("sky", "sky")], { instances: [sky] });
    expect(data).toMatchObject({ weather: false, initialForecast: null });
    // No country is chosen here, so no holidays.
    expect(data.panels).toEqual([{ kind: "sky", id: "sky", title: "Sun & moon", parts: ["sun", "moon"], sky: expect.objectContaining({ holidays: [] }) }]);
    // Only the sun's and the moon's days need the place's clock, which the
    // forecast says.
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    fetchForecast.mockClear();
    expect((await load([row("sky", "sky")], { instances: [{ ...sky, parts: ["holidays"] }] })).panels).toEqual([]);
    expect(fetchForecast).not.toHaveBeenCalled();
  });

  // A calendar on the board that shows the holidays has them on the week and
  // in Coming up.
  it("has what's still to do on a to-do list, for as long as there's anything (#1438)", async () => {
    stubSources();
    const { changeTodoList } = await import("../todo-lists");
    const list = newInstance("todo", "shopping");
    const read = () => load([row("shopping", "todo")], { instances: [list] });
    expect(await read()).toMatchObject({ panels: [], troubles: [] });
    await changeTodoList("shopping", { do: "add", id: "a", text: "Milk" });
    await changeTodoList("shopping", { do: "add", id: "b", text: "Eggs" });
    await changeTodoList("shopping", { do: "tick", id: "a", done: true });
    expect((await read()).panels).toEqual([{ kind: "todo", id: "shopping", title: "To-do list", items: ["Eggs"] }]);
    await fs.writeFile(path.join(path.dirname(process.env.CONFIG_PATH!), "todo", "shopping.json"), "{");
    expect(await read()).toMatchObject({ panels: [], troubles: ["Can't read the to-do list"] });
  });

  it("leaves the holidays to a calendar that shows them, unless the card has nothing else", async () => {
    stubSources();
    const us = { ...settings, calendarPage: { ...settings.calendarPage, holidays: "us" as const } };
    const sky = newInstance("sky", "sky");
    const parts = async (sources: ("holidays" | "notices")[], own = sky, now = NOW) => {
      const data = await load([row("sky", "sky"), row("home-cal", "calendar")], { settings: us, instances: [own, { ...home, sources }], now });
      const panel = data.panels.find((p) => p.kind === "sky");
      return panel?.kind === "sky" ? [panel.title, ...panel.parts] : null;
    };
    expect(await parts([])).toEqual(["Sun, moon & holidays", "sun", "moon", "holidays"]);
    expect(await parts(["holidays"])).toEqual(["Sun & moon", "sun", "moon"]);
    expect(await parts(["holidays"], { ...sky, parts: ["holidays"] })).toEqual(["Holidays", "holidays"]);
    // The calendar looks 30 days ahead, and spring's next is further off: the
    // wall had no holiday at all for weeks.
    expect(await parts(["holidays"], sky, new Date("2098-03-15T12:00:00Z"))).toEqual(["Sun, moon & holidays", "sun", "moon", "holidays"]);
  });

  it("leaves out the weather and status when they're off for the site", async () => {
    stubSources();
    const data = await load([row("h", "headerCard")], { settings: { ...settings, weather: { ...settings.weather, enabled: false } }, statusEnabled: false });
    expect(fetchForecast).not.toHaveBeenCalled();
    expect(data).toMatchObject({ weather: false, status: false });
  });

  it("says when a calendar can't be read, in place of a quiet week", async () => {
    stubSources();
    const alone = await load([row("down-cal", "calendar")]);
    expect(alone.events).toBeNull();
    expect(alone.troubles).toEqual(["Can't read the calendar"]);
    // Beside one that can be, its events are still shown.
    const beside = await load([row("home-cal", "calendar"), row("down-cal", "calendar")]);
    expect(beside.events?.map((e) => e.summary)).toEqual(["Dinner", "Shared"]);
    expect(beside.troubles).toEqual(["Can't read one of the calendars"]);
    // By its name, where it has one (#1248).
    const named = await load([row("home-cal", "calendar"), row("down-cal", "calendar")], { instances: [home, { ...down, name: "Bins" }] });
    expect(named.troubles).toEqual(["Can't read Bins"]);
    // And several, each by its name (#1476).
    const all = ["Bins", "Family", "School", "Work"].map((name, i) => ({ ...down, id: `down-${i}`, name }));
    const four = await load([row("home-cal", "calendar"), ...all.map((c) => row(c.id, "calendar"))], { instances: [home, ...all] });
    expect(four.troubles).toEqual(["Can't read Bins, Family, School and Work"]);
    // A week with nothing known on it isn't called quiet then.
    expect(beside.eventsUnsure).toBe(true);
    expect(alone.eventsUnsure).toBeUndefined();
  });

  // Its try-out: three at once were one, and the count said none was missing.
  it("has a show's episodes that air together as one, saying how many", async () => {
    const config = await import("@/lib/config");
    const before = await config.readConfigInternal();
    await config.replaceIntegrations([integrationSchema.parse({ id: "tv", type: "sonarr", url: "http://sonarr.together.test:8989", apiKey: "k" })]);
    await config.updateSettings({ media: { enabled: true, who: "everyone", integrations: ["tv"] } });
    const episode = (n: number, airDateUtc: string, title = "Shōgun") => ({ airDateUtc, seasonNumber: 1, episodeNumber: n, title: `Part ${n}`, series: { title } });
    const airing = [episode(5, "2099-01-02T09:30:00Z"), episode(6, "2099-01-02T09:30:00Z"), episode(7, "2099-01-02T09:30:00Z"), episode(1, "2099-01-02T09:30:00Z", "Andor")];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => (String(input).startsWith(HOME_URL) ? new Response(ics()) : new Response(JSON.stringify(airing)))));
    try {
      const data = await load([row("home-cal", "calendar")], { instances: [{ ...home, url: `${HOME_URL}?together`, sources: ["episodes"] }] });
      expect(data.events?.map((e) => [e.summary, e.detail]).sort()).toEqual([["Andor", "S01E01"], ["Shōgun", "3 episodes"]]);
    } finally {
      await config.replaceIntegrations(before.integrations);
      await config.updateSettings({ media: before.settings.media });
    }
  });

  // #1224: with Sonarr down, the week may hold more than is known.
  it("doesn't call a quiet week quiet while what a calendar shows beside its own can't be read", async () => {
    const config = await import("@/lib/config");
    const before = await config.readConfigInternal();
    await config.replaceIntegrations([integrationSchema.parse({ id: "tv", type: "sonarr", url: "http://sonarr.week.test:8989", apiKey: "k" })]);
    await config.updateSettings({ media: { enabled: true, who: "everyone", integrations: ["tv"] } });
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => (String(input).startsWith(HOME_URL) ? new Response(ics()) : new Response("", { status: 500 }))));
    try {
      const data = await load([row("home-cal", "calendar")], { instances: [{ ...home, url: `${HOME_URL}?quiet`, sources: ["episodes"] }] });
      expect(data).toMatchObject({ events: [], eventsUnsure: true, troubles: ["Can't read the episodes coming"] });
    } finally {
      await config.replaceIntegrations(before.integrations);
      await config.updateSettings({ media: before.settings.media });
    }
  });

  // #1246: the board's card says so, and the wall said nothing.
  it("says when one of a media card's sources can't be read, beside what the other has", async () => {
    const config = await import("@/lib/config");
    const before = await config.readConfigInternal();
    const sonarr = (id: string) => integrationSchema.parse({ id, type: "sonarr", url: `http://${id}.half.test:8989`, apiKey: "k" });
    await config.replaceIntegrations([sonarr("up"), sonarr("down")]);
    await config.updateSettings({ media: { enabled: true, who: "everyone", integrations: ["up", "down"] } });
    const airing = [{ id: 1, seriesId: 1, airDateUtc: new Date(Date.now() + 86_400_000).toISOString(), seasonNumber: 1, episodeNumber: 5, title: "Part 5", series: { id: 1, title: "Shōgun" } }];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => (String(input).startsWith("http://up.") ? new Response(JSON.stringify(airing)) : new Response("", { status: 500 }))));
    try {
      const data = await load([row("ep", "mediaEpisodes")], { instances: [newInstance("mediaEpisodes", "ep")] });
      expect(data.panels).toEqual([expect.objectContaining({ kind: "media", items: [expect.objectContaining({ name: "Shōgun" })] })]);
      expect(data.panels[0]).not.toHaveProperty("unread");
      expect(data.troubles).toEqual(["Can't read some of this week's episodes"]);
    } finally {
      await config.replaceIntegrations(before.integrations);
      await config.updateSettings({ media: before.settings.media });
    }
  });

  // #1224: the calendar page's announcements, for a visitor, on the week.
  it("has what a calendar shows beside its own on the week, and none for one that shows nothing", async () => {
    stubSources();
    const config = await import("@/lib/config");
    const announce = (over: object) => ({ id: "a", title: "", body: "", kind: "maintenance" as const, startsAt: "", endsAt: "", apps: [], ...over });
    await config.updateSettings({
      statusAnnouncements: [
        announce({ id: "swap", title: "Router swap", startsAt: "2099-01-01T09:00:00Z", endsAt: "2099-01-01T10:00:00Z" }),
        announce({ id: "slow", title: "Slow uploads", kind: "incident", startsAt: "2098-12-01T09:00:00Z" }),
      ],
    });
    try {
      const data = await load([row("home-cal", "calendar")]);
      expect(data.events).toEqual([
        // On until it's taken down, so on today wherever the tablet is.
        { summary: "Slow uploads", start: Date.parse("2098-12-01T09:00:00Z"), allDay: false, untilRemoved: true, detail: "incident", color: 3 },
        { summary: "Router swap", start: Date.parse("2099-01-01T09:00:00Z"), allDay: false, end: Date.parse("2099-01-01T10:00:00Z"), detail: "maintenance", color: 3 },
        { summary: "Dinner", start: Date.parse("2099-01-01T18:00:00Z"), allDay: false },
        { summary: "Shared", start: Date.parse("2099-01-02T18:00:00Z"), allDay: false },
      ]);
      const own = await load([row("home-cal", "calendar")], { instances: [{ ...home, sources: [] }] });
      expect(own.events?.map((e) => e.summary)).toEqual(["Dinner", "Shared"]);
      // Beside a calendar that can't be read, they're still shown, and the
      // week isn't called quiet.
      const alone = await load([row("down-cal", "calendar")]);
      expect(alone.events?.map((e) => e.summary)).toEqual(["Slow uploads", "Router swap"]);
      expect(alone).toMatchObject({ eventsUnsure: true, troubles: ["Can't read the calendar"] });
      // Nor do they need a calendar with an address (#1294).
      const unaddressed = await load([row("unset-cal", "calendar")]);
      expect(unaddressed.events?.map((e) => e.summary)).toEqual(["Slow uploads", "Router swap"]);
      expect(unaddressed.panels).toEqual([{ kind: "comingUp", id: "ambient.coming-up" }]);
      expect(unaddressed).toMatchObject({ troubles: [] });
      expect(unaddressed.eventsUnsure).toBeUndefined();
    } finally {
      await config.updateSettings({ statusAnnouncements: [] });
    }
  });

  it("brings each feed's headlines, and says when one can't be read", async () => {
    stubSources();
    const data = await load([row("dead", "feed"), row("news", "feed"), row("notes", "notes")]);
    expect(data.panels).toEqual([
      // With nothing to show: the view draws it only where it stood while
      // it was being read, until the next turn (#903).
      { kind: "news", id: "dead", title: "Local news", items: [], unread: true },
      {
        kind: "news",
        id: "news",
        // The feed's own name, where the card has none.
        title: "Wire",
        // Each headline says where it's from, a single feed's too (#883).
        items: [
          { title: "First headline", at: Date.parse("2098-12-31T09:00:00Z"), source: "Wire" },
          { title: "Second headline", at: null, source: "Wire" },
        ],
      },
      { kind: "note", id: "notes", title: "House rules", content: "- Bins on **Monday**" },
    ]);
    expect(data.troubles).toEqual(["Can't read Local news"]);
  });

  // #883: "Can't read Local news" for a feed that answered with no entries.
  it("says nothing of a feed that answers with no entries: it was read, and has nothing to show", async () => {
    const EMPTY_FEED = "https://feeds.example.test/quiet";
    const quiet = { ...newInstance("feed", "quiet"), title: "Village news", urls: [EMPTY_FEED] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input instanceof Request ? input.url : input) === EMPTY_FEED
          ? new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>Quiet</title></channel></rss>', { headers: { "content-type": "application/rss+xml" } })
          : new Response("", { status: 500 })
      )
    );
    const data = await load([row("quiet", "feed"), row("dead", "feed")], { instances: [quiet, dead] });
    // Nothing to show, which the view draws only where it stood while it
    // was being read (#903); and only the dead one can't be read.
    expect(data.panels).toEqual([
      { kind: "news", id: "quiet", title: "Village news", items: [] },
      { kind: "news", id: "dead", title: "Local news", items: [], unread: true },
    ]);
    expect(data.troubles).toEqual(["Can't read Local news"]);
  });

  it("says a feed can't be read when the address with entries failed beside an empty one", async () => {
    const EMPTY_FEED = "https://feeds.example.test/quiet-too";
    const mixed = { ...newInstance("feed", "mixed"), title: "Mixed news", urls: [DEAD_FEED, EMPTY_FEED] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input instanceof Request ? input.url : input) === EMPTY_FEED
          ? new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>Quiet</title></channel></rss>', { headers: { "content-type": "application/rss+xml" } })
          : new Response("", { status: 500 })
      )
    );
    const data = await load([row("mixed", "feed")], { instances: [mixed] });
    expect(data.panels).toEqual([{ kind: "news", id: "mixed", title: "Mixed news", items: [], unread: true }]);
    expect(data.troubles).toEqual(["Can't read Mixed news"]);
  });

  it("gathers the numbers together where the first sits, as a visitor gets them", async () => {
    stubSources();
    const data = await load([row("notes", "notes"), row("tile", "integration"), row("power", "api"), row("server", "systemStats")]);
    expect(data.panels.map((p) => p.kind)).toEqual(["note", "numbers"]);
    const numbers = data.panels[1];
    expect(numbers.kind === "numbers" && numbers.items).toEqual([
      // The tile's own headline, as the board's tile has it, and what it
      // counts, once (#883: "0 this week" beside "0 grabbed or imported").
      { name: "Sonarr", value: "0", unit: "this week", detail: "Grabbed or imported" },
      { name: "Power", value: "412", unit: "W", detail: "Now" },
      { name: "CPU", value: "12", unit: "%", detail: "in use" },
    ]);
    // The public view of the tile: counts, never a title from the service.
    expect(JSON.stringify(data)).not.toContain("private title");
  });

  // #1416: a text was cut to five words among them.
  it("gives an API card's text a panel of its own, where the card sits, and leaves its figures with the numbers", async () => {
    stubSources();
    const text = "The boiler was serviced on Tuesday. ".repeat(8).trim();
    const answers = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => (String(input) === "http://boiler.lan/last" ? Promise.resolve(Response.json({ text, degrees: 61 })) : answers(input, init)));
    const boiler = { ...power, id: "boiler", title: "Boiler", url: "http://boiler.lan/last", display: "kv" as const, fields: [{ label: "Note", path: "$.text", unit: "" }, { label: "Water", path: "$.degrees", unit: "°C" }] };
    const only = { ...boiler, id: "only", title: "", fields: [boiler.fields[0]] };
    const data = await load([row("power", "api"), row("only", "api"), row("notes", "notes"), row("boiler", "api")], { instances: [power, only, notes, boiler] });
    expect(data.panels.map((p) => p.id)).toEqual(["ambient.numbers", "only", "notes", "boiler"]);
    expect(data.panels[1]).toEqual({ kind: "texts", id: "only", title: "API", items: [{ text, label: "Note" }] });
    expect(data.panels[3]).toMatchObject({ kind: "texts", title: "Boiler" });
    expect(data.panels[0]).toMatchObject({ items: [{ name: "Power" }, { name: "Boiler", value: "61 °C", detail: "Water" }] });
  });

  // #1419: only where the board has the UPS's card, and in that card's words
  // for whoever is looking.
  it("says a power cut its own card has, with no UPS's name for a visitor", async () => {
    stubSources();
    const ups = (id: string, status: string, charge: number, left: number) => ({ "peanut.device_id": id, "ups.status": status, "battery.charge": charge, "ups.load": 20, "battery.runtime": left });
    const answers = (...devices: object[]) =>
      getMonitorSnapshot.mockImplementation(async (list: { id: string }[]) =>
        list.map((i) => ({ id: i.id, type: "peanut", label: "PeaNUT", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: mapLiteSnapshot(LITE_CATALOG.peanut, { devices }), error: null, at: NOW.getTime() }))
      );
    const card = (visibility: "public" | "admin", id = "power-card") => ({ ...newInstance("integration", id), integration: "sonarr", visibility });
    const read = (widgets: ReturnType<typeof card>[], over = {}) => load(widgets.map((w) => row(w.id, "integration")), { instances: widgets, ...over });

    answers(ups("ups-cellar", "OB DISCHRG", 62, 860));
    const seen = await read([card("public"), card("public", "again")]);
    expect(seen.outages).toEqual(["1 UPS is on battery: 62% full, about 14 minutes left"]);
    expect(JSON.stringify(seen)).not.toContain("cellar");
    // Its number is as it was, and carries nothing of it besides.
    expect(seen.panels).toEqual([{ kind: "numbers", id: "ambient.numbers", items: [expect.not.objectContaining({ outages: expect.anything() }), expect.anything()] }]);
    // An admin's wall says which, as an admin's card does.
    const admin = { access: { who: "admin" as const, can: new Set<Permission>() } };
    expect((await read([card("public", "named")], admin)).outages).toEqual(["ups-cellar is on battery: 62% full, about 14 minutes left"]);
    // Nor for a card that isn't theirs, nor where the board has none.
    expect((await read([card("admin", "own")])).outages).toBeUndefined();
    expect((await load([row("notes", "notes")])).outages).toBeUndefined();
    // What's only worth a look isn't one, nor is a UPS that's well.
    answers(ups("ups-cellar", "OL RB", 100, 2_400));
    expect((await read([card("public", "well")])).outages).toBeUndefined();
  });

  // #1490: of the integrations a visitor has a tile of on a board, and none
  // for a card that isn't theirs.
  it("counts what needs a look, as a visitor's card would", async () => {
    stubSources();
    const { replaceBoards, replaceWidgets, readConfigInternal } = await import("@/lib/config");
    await replaceWidgets(instances);
    const { boards } = await readConfigInternal();
    await replaceBoards([{ ...boards[0], visibility: "public", layout: { ...boards[0].layout, sections: [{ widget: "tile", span: 8 }] } } as (typeof boards)[number]]);
    getMonitorSnapshot.mockImplementation(async (list: { id: string }[]) => list.map((i) => ({ id: i.id, type: "sonarr", label: "Sonarr", configured: true, enabled: true, urlSet: true, data: null, error: "connect ECONNREFUSED sonarr.lan", at: null })));
    const look = (visibility: "admin" | "public") => ({ ...newInstance("attention", "look"), visibility });
    const of = async (visibility: "admin" | "public") => (await load([row("look", "attention")], { instances: [look(visibility)] })).panels.flatMap((p) => (p.kind === "numbers" ? p.items : []));
    expect(await of("public")).toEqual([{ name: "Needs a look", value: "1", unit: "of 1", detail: "Sonarr", tone: "critical" }]);
    expect(await of("admin")).toEqual([]);
    await replaceBoards(boards);
  });

  // #1183: what a source last answered is kept, and it was a set's answer.
  it("reads a tile afresh for another permission set, and not at all without counts", async () => {
    stubSources();
    const shown = async (...can: Permission[]) => (await load([row("tile", "integration")], { access: { who: "visitor", can: new Set(can) } })).panels.length;
    expect(await shown("counts", "health")).toBe(1);
    expect(await shown("counts", "health")).toBe(1);
    const asked = getMonitorSnapshot.mock.calls.length;
    expect(await shown("counts")).toBe(1);
    expect(getMonitorSnapshot.mock.calls.length).toBeGreaterThan(asked);
    const before = getMonitorSnapshot.mock.calls.length;
    expect(await shown()).toBe(0);
    expect(getMonitorSnapshot.mock.calls.length).toBe(before);
  });

  it("doesn't wait for ever on a source whose read throws", async () => {
    stubSources();
    getMonitorSnapshot.mockRejectedValue(new Error("boom"));
    const first = await load([row("notes", "notes"), row("tile", "integration")]);
    const again = await load([row("notes", "notes"), row("tile", "integration")]);
    // Answered (as nothing), so not asked for again as late.
    expect(first.late ?? false).toBe(false);
    expect(again.late ?? false).toBe(false);
    expect(again.panels.map((p) => p.kind)).toEqual(["note"]);
  });

  it("never carries what only the admin sees, even handed its rows", async () => {
    stubSources();
    // The board's rows for a visitor leave these out (lib/board-rows.ts);
    // the loader doesn't rely on it.
    const data = await load([row("mine", "integration"), row("secret", "api")]);
    expect(data.panels).toEqual([]);
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("keeps what the widgets are fetched with off the page", async () => {
    stubSources();
    const data = await load(instances.map((w) => row(w.id, w.type)));
    const page = JSON.stringify(data);
    for (const secretPart of SECRETS) expect(page).not.toMatch(secretPart);
    // An event's place isn't drawn, so it isn't sent.
    expect(page).not.toContain("Private Road");
    expect(page).not.toContain("news.example.test");
  });

  it("offers as favorites only the apps the board's cards show, where it has no favorites row", async () => {
    stubSources();
    const standIn = await load([row("media", "apps")]);
    expect(standIn).toMatchObject({ favorites: true, favoriteIds: ["plex"] });
    const withRow = await load([row("media", "apps"), row("f", "favorites")]);
    expect(withRow.favorites).toBe(true);
    expect(withRow.favoriteIds).toBeUndefined();
  });

  // The review of #819: the board said how to pin one only on a tablet
  // with nothing pinned anywhere, whatever its wall screen offered.
  it("names the apps its wall screen offers to pin, for the board", () => {
    expect(ambientOffered([row("media", "apps")], instances, APPS)).toEqual(["plex"]);
    expect(ambientOffered([row("media", "apps"), row("f", "favorites")], instances, APPS)).toEqual(["plex", "nas"]);
    expect(ambientOffered([row("f", "favorites", true), row("notes", "notes")], instances, APPS)).toEqual([]);
  });

  // #892: a favorite of an app that's down showed no sign of it.
  it("says whether its favorites can be marked as down", async () => {
    stubSources();
    const board = [row("media", "apps"), row("links", "bookmarks"), row("f", "favorites")];
    expect(await load(board)).toMatchObject({ appStatus: true });
    const unchecked = await load(board, { statusEnabled: false });
    expect(unchecked.appStatus).toBeUndefined();
    // With no favorites to show, there's nothing to mark.
    const none = await load([row("links", "bookmarks"), row("notes", "notes")]);
    expect(none.favorites).toBe(false);
    expect(none.appStatus).toBeUndefined();
  });

  // The review of #892 (#903): a kiosk with a favorites row polled status
  // whenever checks were on, though no app it could show was checked.
  it("marks its favorites only where one of the apps they could be is checked", async () => {
    stubSources();
    const unwatched = (a: AppItem) => ({ ...a, monitor: false }) as AppItem;
    const nas = { ...app("nas", "infra"), onBoards: false } as AppItem;
    // Plex isn't checked, and the NAS, which is, is never on a board.
    expect((await load([row("f", "favorites")], { apps: [unwatched(APPS[0]), nas] })).appStatus).toBeUndefined();
    expect((await load([row("f", "favorites")], { apps: [APPS[0], nas] })).appStatus).toBe(true);
    // Standing in for an apps card, only that card's apps count: the NAS
    // is checked, and isn't one of them.
    const standIn = await load([row("media", "apps")], { apps: [unwatched(APPS[0]), APPS[1]] });
    expect(standIn).toMatchObject({ favorites: true, favoriteIds: ["plex"] });
    expect(standIn.appStatus).toBeUndefined();
  });
});

// #883: a slow API card held the whole kiosk, the clock included, for six
// seconds, and a slow calendar for twelve.
describe("loadAmbient: a deadline for each source", () => {
  // Long enough for what's cached to answer on a busy machine, and far
  // short of what a test waits for.
  const DEADLINE = 100;
  // A calendar of each test's own (the calendars' cache outlives a test)
  // beside the home one. Its first request waits to be answered; any other
  // of its requests (the `?export` tried after a failure, a second read)
  // fails at once.
  let made = 0;
  function slowCalendar() {
    const url = `https://cal.example.test/slow-${++made}.ics`;
    const slow = { ...newInstance("calendar", `slow-cal-${made}`), url };
    let answer!: (res: Response) => void;
    const first = new Promise<Response>((resolve) => (answer = resolve));
    let asked = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const target = String(input instanceof Request ? input.url : input);
        if (target.startsWith(url)) return asked++ === 0 ? first : new Response("", { status: 500 });
        if (target.startsWith(HOME_URL)) return new Response(ics(vevent("1", "Dinner", "20990101T180000Z"), vevent("2", "Shared", "20990102T180000Z")));
        return new Response("", { status: 500 });
      })
    );
    return {
      answer,
      asked: () => asked,
      alone: () => load([row(slow.id, "calendar")], { instances: [slow], deadlineMs: DEADLINE }),
      page: () => load([row("home-cal", "calendar"), row(slow.id, "calendar"), row("notes", "notes")], { instances: [home, slow, notes], deadlineMs: DEADLINE }),
    };
  }

  it("draws the page without what's late, and has it on the next once it has answered", async () => {
    const source = slowCalendar();
    const { page } = source;
    const first = await page();
    // The rest is all there, and nothing is said to be wrong, or quiet.
    expect(first.late).toBe(true);
    expect(first.events?.map((e) => e.summary)).toEqual(["Dinner", "Shared"]);
    expect(first.eventsUnsure).toBe(true);
    // It's still being read, which the week says (#892): one of the two,
    // whose other's events are there (#903).
    expect(first.eventsPending).toBe(true);
    expect(first.eventsReading).toBe("one of the calendars");
    expect(first.troubles).toEqual([]);
    expect(first.panels.map((p) => p.kind)).toEqual(["comingUp", "note"]);
    // The read went on. Still out, the next page joins it and asks no twice.
    expect((await page()).late).toBe(true);
    expect(source.asked()).toBe(1);
    source.answer(new Response(ics(vevent("9", "Late lunch", "20990101T120000Z"))));
    await vi.waitFor(
      async () => {
        const next = await page();
        expect(next.late).toBeUndefined();
        expect(next.events?.map((e) => e.summary)).toEqual(["Late lunch", "Dinner", "Shared"]);
        expect(next.eventsUnsure).toBeUndefined();
        expect(next.eventsPending).toBeUndefined();
        expect(next.eventsReading).toBeUndefined();
      },
      { timeout: 5_000 }
    );
  });

  it("goes without a lone calendar that's late, and doesn't call the week quiet", async () => {
    const data = await slowCalendar().alone();
    expect(data).toMatchObject({ late: true, events: null, eventsPending: true, eventsReading: "the calendar", troubles: [] });
    // Coming up keeps its place for what the calendar will bring.
    expect(data.panels).toEqual([{ kind: "comingUp", id: "ambient.coming-up" }]);
  });

  // #892: it came later, a panel more, and everything beside it moved.
  it("keeps a late feed's place, and says nothing of whether it can be read", async () => {
    let answer!: (res: Response) => void;
    const first = new Promise<Response>((resolve) => (answer = resolve));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => first)
    );
    const late = { ...newInstance("feed", "late-news"), title: "Late news", urls: ["https://feeds.example.test/late"], count: 5 };
    const page = () => load([row("late-news", "feed"), row("notes", "notes")], { instances: [late, notes], deadlineMs: DEADLINE });
    const waiting = await page();
    expect(waiting.late).toBe(true);
    expect(waiting.troubles).toEqual([]);
    expect(waiting.panels[0]).toEqual({ kind: "news", id: "late-news", title: "Late news", items: [], pending: true });
    answer(new Response(RSS, { headers: { "content-type": "application/rss+xml" } }));
    await vi.waitFor(
      async () => {
        const next = await page();
        expect(next.late).toBeUndefined();
        expect(next.panels[0]).toMatchObject({ kind: "news", id: "late-news", title: "Late news" });
        expect(next.panels[0]).not.toHaveProperty("pending");
        expect((next.panels[0] as { items: unknown[] }).items).toHaveLength(2);
      },
      { timeout: 5_000 }
    );
  });

  it("says so once a source that was late turns out unreadable", async () => {
    const source = slowCalendar();
    expect((await source.page()).troubles).toEqual([]);
    source.answer(new Response("", { status: 500 }));
    await vi.waitFor(
      async () => {
        const next = await source.page();
        expect(next.late).toBeUndefined();
        expect(next.eventsPending).toBeUndefined();
        expect(next.troubles).toEqual(["Can't read one of the calendars"]);
      },
      { timeout: 5_000 }
    );
  });

  it("keeps what a source last said while it's slow to say it again", async () => {
    stubSources();
    const board = [row("server", "systemStats")];
    const before = await load(board, { deadlineMs: DEADLINE });
    expect(before.late).toBeUndefined();
    const cpu = [{ kind: "numbers", id: "ambient.numbers", items: [{ name: "CPU", value: "12", unit: "%", detail: "in use" }] }];
    expect(before.panels).toEqual(cpu);
    // The next reading hangs: the last one stands, and the page says it's waiting.
    let done!: () => void;
    collectSystemStats.mockImplementationOnce(
      () => new Promise((resolve) => (done = () => resolve({ source: "container" as const, cpu: { percent: 40, cores: 4 }, memory: null, disks: [] })))
    );
    const during = await load(board, { deadlineMs: DEADLINE });
    expect(during.late).toBe(true);
    expect(during.panels).toEqual(cpu);
    done();
    await vi.waitFor(
      async () => {
        const after = await load(board, { deadlineMs: DEADLINE });
        expect(after.late).toBeUndefined();
      },
      { timeout: 5_000 }
    );
  });

  it("is never late for what the board doesn't read", async () => {
    stubSources();
    const data = await load([row("notes", "notes"), row("soon", "countdown"), row("zones", "worldClocks")], { deadlineMs: 0 });
    expect(data.late).toBeUndefined();
  });
});
