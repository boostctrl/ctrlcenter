import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { useScratchConfig } from "@/lib/testing/routes";
import { integrationSchema, newInstance, type AppItem, type Settings, type WidgetInstance } from "@/lib/schema";
import type { LayoutWidget } from "@/lib/layout";

// The server's half of a kiosk's ambient view (#649, #847): only the parts
// the board shows are read, as a visitor reads them, and what they're
// fetched with stays on the server.
let loadAmbient: typeof import("./ambient-load").loadAmbient;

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
const instances: WidgetInstance[] = [home, work, down, unset, soon, notes, blank, news, dead, zones, server, tile, mine, power, secret, media];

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
  ({ loadAmbient } = await import("./ambient-load"));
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
const load = (widgets: LayoutWidget[], over: Partial<Parameters<typeof loadAmbient>[0]> = {}) =>
  loadAmbient({ settings, widgets, instances: instances.filter((w) => widgets.some((r) => r.id === w.id)), apps: APPS, statusEnabled: true, now: NOW, ...over });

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
    // A week with nothing known on it isn't called quiet then.
    expect(beside.eventsUnsure).toBe(true);
    expect(alone.eventsUnsure).toBeUndefined();
  });

  it("brings each feed's headlines, and says when one can't be read", async () => {
    stubSources();
    const data = await load([row("dead", "feed"), row("news", "feed"), row("notes", "notes")]);
    expect(data.panels).toEqual([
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
    // No panel, as no box is empty; and only the dead one can't be read.
    expect(data.panels).toEqual([]);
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
    expect(data.panels).toEqual([]);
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
      { name: "CPU", value: "12", unit: "%", detail: "of the processor" },
    ]);
    // The public view of the tile: counts, never a title from the service.
    expect(JSON.stringify(data)).not.toContain("private title");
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

  // #892: a favorite of an app that's down showed no sign of it, and a
  // tablet with nothing pinned dropped the board's apps without a word.
  it("says whether its favorites can be marked as down, and which cards for pressing it leaves out", async () => {
    stubSources();
    const board = [row("media", "apps"), row("links", "bookmarks"), row("f", "favorites")];
    expect(await load(board)).toMatchObject({ appStatus: true, leftOut: ["apps", "bookmarks"] });
    const unchecked = await load(board, { statusEnabled: false });
    expect(unchecked.appStatus).toBeUndefined();
    // With no favorites to show, there's nothing to mark, and nothing to say.
    const none = await load([row("links", "bookmarks"), row("notes", "notes")]);
    expect(none.favorites).toBe(false);
    expect(none.appStatus).toBeUndefined();
    expect(none.leftOut).toBeUndefined();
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
    // It's still being read, which the week says (#892).
    expect(first.eventsPending).toBe(true);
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
      },
      { timeout: 5_000 }
    );
  });

  it("goes without a lone calendar that's late, and doesn't call the week quiet", async () => {
    const data = await slowCalendar().alone();
    expect(data).toMatchObject({ late: true, events: null, eventsPending: true, troubles: [] });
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
    const cpu = [{ kind: "numbers", id: "ambient.numbers", items: [{ name: "CPU", value: "12", unit: "%", detail: "of the processor" }] }];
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
