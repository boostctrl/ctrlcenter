import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { Suspense, isValidElement, type ReactElement } from "react";
import { useScratchConfig } from "@/lib/testing/routes";
import { newInstance, type AppItem, type InstanceOf, type WidgetInstance } from "@/lib/schema";
import { asWho } from "../testing/access";

// What a board's data carries for its widgets: a visitor gets what each one
// shows, never the settings behind it — an API widget's request (#302), a
// calendar's address, feed URLs, disk paths (#380) — while the server-side
// fetches still use them.
let loadHomeData: typeof import("./load").loadHomeData;

// The system stats collector, recording the disk rows it's asked to measure.
const collectSystemStats = vi.hoisted(() =>
  vi.fn(async (disks: { label: string; path: string }[]) => ({
    source: "container" as const,
    cpu: null,
    memory: null,
    disks: disks.map((d) => ({ label: d.label, usedBytes: 1, totalBytes: 2 })),
  }))
);
vi.mock("@/lib/system-stats", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/system-stats")>()),
  collectSystemStats,
}));

const api = {
  ...newInstance("api", "nas"),
  title: "NAS",
  url: "http://nas.lan/pool",
  headers: [{ name: "Authorization", value: "Bearer secret" }],
  fields: [{ label: "Used", path: "$.used", unit: "%" }],
  visibility: "public" as const,
};
// A Google "secret address in iCal format".
const CAL_URL = "https://calendar.google.test/calendar/ical/me/private-cal-token-1f2e/basic.ics";
const calendar = { ...newInstance("calendar", "cal"), url: CAL_URL };
const FEED_URL = "https://feeds.example.test/rss?key=feed-token-9c8b";
const feed = { ...newInstance("feed", "news"), title: "News", urls: [FEED_URL] };
const DISK_PATH = "/mnt/private-volume-7d6a";
const stats = { ...newInstance("systemStats", "stats"), title: "Server", disks: [{ label: "Media", path: DISK_PATH }] };
const SECRETS = [/nas\.lan/, /\$\.used/, /cal-token/, /feed-token/, /private-volume/];

const ICS = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:1",
  "SUMMARY:Standup",
  "DTSTART:20990101T120000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const RSS =
  '<?xml version="1.0"?><rss version="2.0"><channel><title>Wire</title>' +
  "<item><title>Headline</title><link>https://news.example.test/a</link></item></channel></rss>";

beforeAll(async () => {
  await useScratchConfig();
  const config = await import("@/lib/config");
  await config.replaceWidgets([api, calendar, feed, stats]);
  ({ loadHomeData } = await import("./load"));
});

afterEach(() => vi.unstubAllGlobals());

async function load(isAdmin: boolean) {
  // What a board loads from: readPublicConfig's redacted config.
  const { stripSecrets, readConfigInternal } = await import("@/lib/config");
  const config = stripSecrets(await readConfigInternal());
  // The calendar and the feed answer only at their stored addresses.
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(CAL_URL)) return new Response(ICS);
    if (url === FEED_URL) return new Response(RSS, { headers: { "content-type": "application/rss+xml" } });
    return Response.json({ used: 42 });
  });
  vi.stubGlobal("fetch", fetchMock);
  const data = await loadHomeData({
    settings: config.settings,
    instances: config.widgets,
    apps: [],
    bookmarks: [],
    groups: [],
    widgets: [
      { id: "nas", type: "api", span: 8, hidden: false },
      { id: "cal", type: "calendar", span: 8, hidden: false },
      { id: "news", type: "feed", span: 8, hidden: false },
      { id: "stats", type: "systemStats", span: 8, hidden: false },
    ],
    isAdmin,
    access: asWho(isAdmin ? "admin" : "visitor"),
    now: new Date(),
  });
  return { data, fetchMock };
}

const props = (node: unknown) => (isValidElement(node) ? (node as ReactElement<Record<string, unknown>>).props : {});

describe("loadHomeData: an embed card (#1439)", () => {
  it("names where its page sends the server on to for an admin alone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://inside.lan/login" } })));
    const embed = { ...newInstance("embed", "wiki"), url: "http://wiki.lan/" };
    const said = async (isAdmin: boolean) => {
      const { settings } = (await (await import("@/lib/config")).readConfigInternal());
      const data = await loadHomeData({ settings, instances: [embed], apps: [], bookmarks: [], groups: [], widgets: [{ id: "wiki", type: "embed", span: 8, hidden: false }], isAdmin, access: asWho(isAdmin ? "admin" : "visitor"), now: new Date() });
      return props(data.nodes.wiki).said;
    };
    expect(await said(true)).toMatchObject({ sentTo: "https://inside.lan" });
    expect(await said(false)).toMatchObject({ sentTo: null });
  });
});

describe("loadHomeData: API widgets", () => {
  it("gives a visitor the view but not the URL, headers or paths", async () => {
    const { data, fetchMock } = await load(false);
    expect(data.apiViews.nas.view).toMatchObject({ value: "42", unit: "%" });
    // The fetch used the stored header, not the page's blanked one.
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) => String(u).includes("nas.lan"));
    expect(new Headers(call?.[1].headers).get("Authorization")).toBe("Bearer secret");
    expect(data.instances.nas).toEqual({ id: "nas", type: "api", title: "NAS" });
  });

  it("gives the admin the whole widget", async () => {
    const { data } = await load(true);
    expect(data.instances.nas).toMatchObject({ url: "http://nas.lan/pool" });
  });
});

describe("loadHomeData: what each card is called (#1220)", () => {
  it("is what it's headed", async () => {
    const { data } = await load(false);
    expect(data.names).toMatchObject({ nas: "NAS", cal: "Upcoming", news: "News", stats: "Server" });
  });

  // A card a template had just made was "Weather, 5 days 2" on its own board (#1294).
  it("gives a number to the one on another board, not this one's", async () => {
    const { stripSecrets, readConfigInternal } = await import("@/lib/config");
    const config = stripSecrets(await readConfigInternal());
    const row = (id: string, hidden: boolean) => ({ id, type: "notes" as const, span: 8, hidden });
    const data = await loadHomeData({
      settings: config.settings,
      instances: [newInstance("notes", "home"), newInstance("notes", "here")],
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: [row("home", true), row("here", false)],
      isAdmin: true,
      access: asWho("admin"),
      now: new Date(),
    });
    expect(data.names).toEqual({ here: "Notes", home: "Notes 2" });
  });
});

describe("loadHomeData: what a visitor's page carries (#380)", () => {
  it("renders the calendar, feed and stats from the stored settings, and sends none of them", async () => {
    const { data } = await load(false);
    // The server fetched with the stored address, URLs and paths (the events
    // and headlines come only from those), so the widgets render...
    expect(collectSystemStats).toHaveBeenCalledWith([{ label: "Media", path: DISK_PATH }]);
    expect((props(data.nodes.cal).entries as { title: string }[])[0].title).toBe("Standup");
    expect((props(data.nodes.news).feed as { items: { title: string }[] }).items[0].title).toBe("Headline");
    expect(data.systemStats.stats?.disks).toEqual([{ label: "Media", usedBytes: 1, totalBytes: 2 }]);

    // But each instance is only what its renderer reads.
    expect(data.instances).toEqual({
      nas: { id: "nas", type: "api", title: "NAS" },
      cal: { id: "cal", type: "calendar" },
      news: { id: "news", type: "feed" },
      stats: { id: "stats", type: "systemStats", title: "Server" },
    });
    // Nothing anywhere in the page's data names them.
    const sent = JSON.stringify(data);
    for (const secret of SECRETS) expect(sent).not.toMatch(secret);
  });

  it("gives the admin the instances whole", async () => {
    const { data } = await load(true);
    expect(data.instances.cal).toMatchObject({ url: CAL_URL, count: 5 });
    expect(data.instances.news).toMatchObject({ urls: [FEED_URL] });
    expect(data.instances.stats).toMatchObject({ disks: [{ label: "Media", path: DISK_PATH }] });
  });
});

// #1224: the card shows what the calendar page has beside its calendars.
// A status card can be about apps the viewer can't see (#1227): the page
// carries which of theirs it's about, and never its filter.
describe("loadHomeData: a status card's apps", () => {
  const card = { ...newInstance("status", "s"), title: "Servers", view: "list" as const, filter: { group: "", tag: "", apps: ["vault", "plex", "unwatched"] } };
  const app = (id: string, over = {}) => ({ id, name: id, url: `https://${id}.lan`, icon: "", group: "", tags: [], private: false, monitor: true, ...over }) as unknown as AppItem;
  const page = async (isAdmin: boolean, apps: AppItem[]) => {
    const { settings } = await (await import("@/lib/config")).readConfigInternal();
    return loadHomeData({
      // The weather off, or it asks for the real one.
      settings: { ...settings, statusChecks: true, weather: { ...settings.weather, enabled: false } },
      instances: [card],
      apps,
      bookmarks: [],
      groups: [],
      widgets: [{ id: "s", type: "status", span: 8, hidden: false }],
      isAdmin,
      access: asWho(isAdmin ? "admin" : "visitor"),
      now: new Date(),
    });
  };
  const theirs = [app("plex"), app("nas"), app("unwatched", { monitor: false })];

  it("are the viewer's own that are checked, and a visitor's page never names another", async () => {
    const visitor = await page(false, theirs);
    expect(visitor.statusApps).toEqual({ s: ["plex"] });
    expect(visitor.instances.s).toEqual({ id: "s", type: "status", title: "Servers", view: "list", range: "d1" });
    expect(JSON.stringify(visitor)).not.toContain("vault");
    expect((await page(true, [...theirs, app("vault", { private: true })])).statusApps).toEqual({ s: ["plex", "vault"] });
  });
});

describe("loadHomeData: what a calendar's card shows beside its calendar (#1224)", () => {
  const NOTHING_CAL = "https://calendar.quiet.test/basic.ics";
  const DAY = 86_400_000;
  let before: Awaited<ReturnType<typeof import("@/lib/config").readConfigInternal>>;
  const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const swap = (from: number) => ({ id: "swap", title: "Router swap", body: "", kind: "maintenance" as const, startsAt: at(from), endsAt: at(from + 0.05), apps: [] });
  beforeAll(async () => {
    before = await (await import("@/lib/config")).readConfigInternal();
  });
  afterAll(async () => {
    const { replaceWidgets, updateSettings } = await import("@/lib/config");
    await replaceWidgets(before.widgets);
    await updateSettings({ statusAnnouncements: before.settings.statusAnnouncements });
  });
  const draw = async (over: Partial<InstanceOf<"calendar">>, announcement: ReturnType<typeof swap>) => {
    const { replaceWidgets, updateSettings, stripSecrets, readConfigInternal } = await import("@/lib/config");
    await replaceWidgets([{ ...newInstance("calendar", "quiet"), url: NOTHING_CAL, ...over }]);
    await updateSettings({ statusAnnouncements: [announcement] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"))));
    const config = stripSecrets(await readConfigInternal());
    const data = await loadHomeData({
      settings: config.settings,
      instances: config.widgets,
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: [{ id: "quiet", type: "calendar", span: 24, hidden: false }],
      isAdmin: false,
      access: asWho("visitor"),
      now: new Date(),
    });
    return data.nodes.quiet === undefined ? null : props(data.nodes.quiet);
  };

  it("has the maintenance ahead beside a quiet calendar, under the calendar's name", async () => {
    const card = await draw({ name: " Family ", hideWhenEmpty: true }, swap(2));
    expect(card).toMatchObject({ title: "Family", unreadable: false });
    expect((card?.entries as { title: string }[]).map((e) => e.title)).toEqual(["Router swap"]);
    expect((card?.sources as { id: string }[]).map((s) => s.id)).toEqual(["calendar", "notices"]);
  });

  // Its try-out: with two calendars, the router swap was on the board twice.
  it("lists each thing once on a board, on the first card with room for it, and marks it on every month", async () => {
    const { replaceWidgets, updateSettings, stripSecrets, readConfigInternal } = await import("@/lib/config");
    const cal = (id: string, over: Partial<InstanceOf<"calendar">> = {}) => ({ ...newInstance("calendar", id), url: NOTHING_CAL, ...over });
    await replaceWidgets([cal("bins"), cal("family"), cal("work", { sources: [] }), cal("month", { homeView: "month" })]);
    await updateSettings({ statusAnnouncements: [swap(2)] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"))));
    const config = stripSecrets(await readConfigInternal());
    // The board's order, not the list's.
    const widgets = ["month", "work", "family", "bins"].map((id) => ({ id, type: "calendar" as const, span: 12, hidden: false }));
    const { nodes } = await loadHomeData({ settings: config.settings, instances: config.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin: false, access: asWho("visitor"), now: new Date() });
    const shown = Object.fromEntries(widgets.map(({ id }) => [id, (props(nodes[id])?.entries as unknown[]).length]));
    expect(shown).toEqual({ month: 1, work: 0, family: 1, bins: 0 });
    // A busy one with no room for it leaves it to the next: it was on neither.
    // One in the coming week has a place on the first, however busy (#1535).
    const busy = Array.from({ length: 6 }, (_, i) => ["BEGIN:VEVENT", `UID:b${i}`, `SUMMARY:Call ${i}`, `DTSTART:${at(0.1 + i / 100).replace(/[-:]|\.\d+/g, "")}`, "END:VEVENT"]).flat();
    const BUSY = "https://calendar.busy.test/basic.ics";
    await replaceWidgets([cal("busy", { url: BUSY }), cal("family")]);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => new Response(["BEGIN:VCALENDAR", ...(String(input).startsWith(BUSY) ? busy : []), "END:VCALENDAR"].join("\r\n"))));
    const pair = ["busy", "family"].map((id) => ({ id, type: "calendar" as const, span: 12, hidden: false }));
    const onNext = async (from: number) => {
      await updateSettings({ statusAnnouncements: [swap(from)] });
      const again = stripSecrets(await readConfigInternal());
      const next = await loadHomeData({ settings: again.settings, instances: again.widgets, apps: [], bookmarks: [], groups: [], widgets: pair, isAdmin: false, access: asWho("visitor"), now: new Date() });
      return (props(next.nodes.family)?.entries as { title: string }[]).map((e) => e.title);
    };
    expect(await onNext(9)).toEqual(["Router swap"]);
    expect(await onNext(2)).toEqual([]);
  });

  it("leaves out the kinds it isn't set to show, and itself when that leaves nothing", async () => {
    expect((await draw({ sources: [] }, swap(2)))?.entries).toEqual([]);
    expect(await draw({ sources: [], hideWhenEmpty: true }, swap(2))).toBeNull();
    // Weeks off, it doesn't hold open a card that hides when empty.
    expect(await draw({ hideWhenEmpty: true }, swap(20))).toBeNull();
    expect((await draw({}, swap(20)))?.entries).toHaveLength(1);
    // Over an hour ago: read for a zone behind, and nothing to show here.
    expect(await draw({ hideWhenEmpty: true }, swap(-0.1))).toBeNull();
    // A month shows its past days, but none of them holds it open.
    expect(await draw({ hideWhenEmpty: true, homeView: "month" }, swap(-20))).toBeNull();
    expect((await draw({ homeView: "month" }, swap(-20)))?.entries).toHaveLength(1);
  });

  // It stayed empty until it had an address, which none of these need (#1294).
  it("has them with no address yet, and isn't there with none of them", async () => {
    const card = await draw({ url: "" }, swap(2));
    expect(card).toMatchObject({ unreadable: false, hideWhenEmpty: false });
    expect((card?.entries as { title: string }[]).map((e) => e.title)).toEqual(["Router swap"]);
    // Nothing coming up within the month, or set to show none of it.
    expect(await draw({ url: "" }, swap(60))).toBeNull();
    expect(await draw({ url: "", sources: [] }, swap(2))).toBeNull();
    expect(await draw({ url: "", hideWhenEmpty: true }, swap(20))).toBeNull();
    // Nor for one that's over, still read for a zone behind, or for a month's
    // past days, unless they're this month's.
    expect(await draw({ url: "" }, swap(-0.1))).toBeNull();
    expect(await draw({ url: "", homeView: "month" }, swap(-32))).toBeNull();
    // Under way now: a moment from now can be next month's.
    expect(await draw({ url: "", homeView: "month" }, swap(-0.01))).not.toBeNull();
  });

  it("leads an admin to give one an address, where it's as it was made", async () => {
    const { replaceWidgets, updateSettings, stripSecrets, readConfigInternal } = await import("@/lib/config");
    await updateSettings({ statusAnnouncements: [swap(2)] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"))));
    const setUp = async (over: Partial<InstanceOf<"calendar">>, who: "admin" | "member" = "admin") => {
      await replaceWidgets([{ ...newInstance("calendar", "calendar-2"), ...over }]);
      const config = stripSecrets(await readConfigInternal());
      const widgets = [{ id: "calendar-2", type: "calendar" as const, span: 24, hidden: false }];
      return props((await loadHomeData({ settings: config.settings, instances: config.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin: who === "admin", access: asWho(who), now: new Date() })).nodes["calendar-2"])?.setUp;
    };
    expect(await setUp({})).toBe("/admin/boards?edit=calendar-2");
    expect(await setUp({}, "member")).toBeUndefined();
    // Not one that has one, nor one set up for the announcements alone.
    expect(await setUp({ url: NOTHING_CAL })).toBeUndefined();
    expect(await setUp({ name: "Notices" })).toBeUndefined();
    expect(await setUp({ sources: ["notices"] })).toBeUndefined();
  });

  // The stock card, never set up, was a second "Upcoming" over the calendar
  // added since, and had its holidays.
  it("leaves them to a calendar with an address on the same board", async () => {
    const { replaceWidgets, updateBoardLayout, updateSettings, stripSecrets, readConfigInternal } = await import("@/lib/config");
    await replaceWidgets([newInstance("calendar", "calendar"), { ...newInstance("calendar", "family"), url: NOTHING_CAL }]);
    await updateSettings({ statusAnnouncements: [swap(2)] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"))));
    const config = stripSecrets(await readConfigInternal());
    const load = async (hidden: boolean) => {
      const widgets = [
        { id: "calendar", type: "calendar" as const, span: 24, hidden: false },
        { id: "family", type: "calendar" as const, span: 24, hidden },
      ];
      return (await loadHomeData({ settings: config.settings, instances: config.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin: true, access: asWho("admin"), now: new Date() })).nodes;
    };
    const both = await load(false);
    expect(both.calendar).toBeUndefined();
    expect(props(both.family)?.entries).toHaveLength(1);
    expect(props((await load(true)).calendar)?.entries).toHaveLength(1);
    // Set to show something more, and with some of it to show, it has what the
    // other had no room for too.
    await updateSettings({ statusAnnouncements: [swap(9)] });
    const busy = Array.from({ length: 6 }, (_, i) => ["BEGIN:VEVENT", `UID:n${i}`, `SUMMARY:Call ${i}`, `DTSTART:${at(0.1 + i / 100).replace(/[-:]|\.\d+/g, "")}`, "END:VEVENT"]).flat();
    const list = async (events: string[], url: string, dates = [{ label: "Trip", date: at(3).slice(0, 10) }]) => {
      await replaceWidgets([{ ...newInstance("calendar", "more"), sources: ["holidays", "notices", "countdowns"] }, { ...newInstance("calendar", "family"), url }, { ...newInstance("countdown", "dates"), items: dates }]);
      await updateBoardLayout("home", { sections: [{ widget: "dates", span: 12 }] });
      vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", ...events, "END:VCALENDAR"].join("\r\n"))));
      const now = stripSecrets(await readConfigInternal());
      const widgets = ["family", "more"].map((id) => ({ id, type: "calendar" as const, span: 12, hidden: false }));
      const { nodes } = await loadHomeData({ settings: now.settings, instances: now.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin: true, access: asWho("admin"), now: new Date() });
      return nodes.more === undefined ? null : (props(nodes.more)?.entries as { title: string }[]).map((e) => e.title);
    };
    expect(await list(busy, "https://calendar.full.test/basic.ics")).toEqual(["Trip", "Router swap"]);
    expect(await list([], "https://calendar.free.test/basic.ics")).toEqual(["Trip"]);
    expect(await list(busy, "https://calendar.again.test/basic.ics", [])).toBeNull();
  });

  // Never set up, and first on the board, it isn't there for what the family's
  // shows, which stays on the family's, though only the stock one has holidays
  // ticked: they're its own, and none is coming.
  it("doesn't take what a calendar with an address shows, wherever it is", async () => {
    const { replaceWidgets, updateSettings, stripSecrets, readConfigInternal } = await import("@/lib/config");
    await replaceWidgets([newInstance("calendar", "calendar"), { ...newInstance("calendar", "family"), sources: ["notices"], url: NOTHING_CAL }]);
    await updateSettings({ statusAnnouncements: [swap(2)] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"))));
    const config = stripSecrets(await readConfigInternal());
    const widgets = ["calendar", "family"].map((id) => ({ id, type: "calendar" as const, span: 24, hidden: false }));
    const { nodes } = await loadHomeData({ settings: config.settings, instances: config.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin: true, access: asWho("admin"), now: new Date() });
    expect(nodes.calendar).toBeUndefined();
    expect(props(nodes.family)?.entries).toHaveLength(1);
  });
});

// Set to hide when nothing's coming up, one with a wrong address or its server
// down was gone from the board as if nothing were on (#1322).
describe("loadHomeData: a calendar set to hide that can't be read", () => {
  let before: WidgetInstance[];
  beforeAll(async () => {
    before = (await (await import("@/lib/config")).readConfigInternal()).widgets;
  });
  afterAll(async () => {
    await (await import("@/lib/config")).replaceWidgets(before);
  });
  const load = async (isAdmin: boolean, url: string, answer: () => Response) => {
    const { replaceWidgets, stripSecrets, readConfigInternal } = await import("@/lib/config");
    await replaceWidgets([{ ...newInstance("calendar", "hides"), url, hideWhenEmpty: true, sources: [] }]);
    // The weather, say, has its own answer.
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => (String(input instanceof Request ? input.url : input).startsWith(url) ? answer() : new Response("", { status: 503 }))));
    const config = stripSecrets(await readConfigInternal());
    const widgets = [{ id: "hides", type: "calendar" as const, span: 24, hidden: false }];
    return loadHomeData({ settings: config.settings, instances: config.widgets, apps: [], bookmarks: [], groups: [], widgets, isAdmin, access: asWho(isAdmin ? "admin" : "visitor"), now: new Date() });
  };
  const draw = async (...args: Parameters<typeof load>) => (await load(...args)).nodes.hides ?? null;

  it("says so to the admin, and stays hidden for everyone else", async () => {
    const gone = () => new Response("Not here", { status: 404 });
    expect(props(await draw(true, "https://calendar.gone.test/basic.ics", gone))).toMatchObject({ entries: [], unreadable: true });
    expect(await draw(false, "https://calendar.gone.test/basic.ics", gone)).toBeNull();
  });

  // A server that's off is slower to fail than a board waits for it.
  it("is there for the admin while it's slow, once it couldn't be read, however long ago", async () => {
    const url = "https://calendar.off.test/basic.ics";
    expect(await draw(true, url, () => new Response("", { status: 502 }))).not.toBeNull();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3 * 3600_000 });
    try {
      let release: (answer: Response) => void = () => {};
      const slow = new Promise<Response>((done) => (release = done));
      const node = (await draw(true, url, () => slow as unknown as Response)) as ReactElement | null;
      expect(node?.type).toBe(Suspense);
      expect(await draw(false, url, () => slow as unknown as Response)).toBeNull();
      // One it knows nothing of may have nothing coming up.
      expect(await draw(true, "https://calendar.new.test/basic.ics", () => slow as unknown as Response)).toBeNull();
      release(new Response("", { status: 502 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides from the admin too when it was read, with nothing coming up", async () => {
    const quiet = () => new Response(["BEGIN:VCALENDAR", "END:VCALENDAR"].join("\r\n"));
    const { nodes, unanswered } = await load(true, "https://calendar.nothing.test/basic.ics", quiet);
    expect(nodes.hides).toBeUndefined();
    expect(unanswered).toBeUndefined();
  });

  // The editor said nothing was coming up, which wasn't known (#1374).
  it("tells the admin alone which one hadn't answered yet", async () => {
    let release: (answer: Response) => void = () => {};
    const held = new Promise<Response>((done) => (release = done));
    const slow = () => held as unknown as Response;
    expect((await load(true, "https://calendar.unanswered.test/basic.ics", slow)).unanswered).toEqual(["hides"]);
    expect(await load(false, "https://calendar.unanswered.test/basic.ics", slow)).not.toHaveProperty("unanswered");
    release(new Response("", { status: 502 }));
  });
});

// #955: a slow calendar or feed held the whole board. Past a short wait the
// board is drawn without it, its card saying it's loading, and the card
// streams in when the source answers.
describe("loadHomeData: a slow calendar or feed (#955)", () => {
  // Addresses of their own: the ones above are cached by now, and a cached
  // source answers at once.
  const SLOW_CAL = "https://calendar.slow.test/basic.ics";
  const SLOW_FEED = "https://feeds.slow.test/rss";
  let before: WidgetInstance[];
  beforeAll(async () => {
    const { replaceWidgets, readConfigInternal } = await import("@/lib/config");
    before = (await readConfigInternal()).widgets;
    await replaceWidgets([
      ...before,
      { ...newInstance("calendar", "slowcal"), url: SLOW_CAL },
      { ...newInstance("calendar", "slowhide"), url: `${SLOW_CAL}?hide`, hideWhenEmpty: true },
      { ...newInstance("feed", "slownews"), title: "Town news", urls: [SLOW_FEED] },
    ]);
  });
  afterAll(async () => {
    await (await import("@/lib/config")).replaceWidgets(before);
  });

  // Fetches of these that answer only when let go.
  function slowSources() {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith(SLOW_CAL)) return gate.then(() => new Response(ICS));
        if (url === SLOW_FEED) return gate.then(() => new Response(RSS, { headers: { "content-type": "application/rss+xml" } }));
        return Response.json({ used: 42 });
      })
    );
    return release;
  }
  const loadWith = async (widgets: { id: string; type: "calendar" | "feed"; hideLabel?: boolean }[]) => {
    const { stripSecrets, readConfigInternal } = await import("@/lib/config");
    const config = stripSecrets(await readConfigInternal());
    return loadHomeData({
      settings: config.settings,
      instances: config.widgets,
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: widgets.map((w) => ({ span: 8, hidden: false, ...w })),
      isAdmin: false,
      access: asWho("visitor"),
      now: new Date(),
    });
  };
  // What a late card turns into once its source answers.
  const arrived = async (node: unknown) => {
    const late = node as ReactElement<{ fallback: ReactElement<{ title: string; showTitle: boolean; height: string }>; children: ReactElement<Record<string, unknown>> }>;
    const child = late.props.children;
    const out = (await (child.type as (p: unknown) => Promise<ReactElement<{ children: ReactElement<Record<string, unknown>> }>>)(child.props)).props.children;
    return { fallback: late.props.fallback.props, card: out.props };
  };

  it("draws the board without them, and streams each card in when it answers", async () => {
    const release = slowSources();
    const started = Date.now();
    const data = await loadWith([
      { id: "slowcal", type: "calendar" },
      { id: "slownews", type: "feed", hideLabel: true },
    ]);
    expect(Date.now() - started).toBeLessThan(3_000);
    for (const id of ["slowcal", "slownews"]) expect((data.nodes[id] as ReactElement).type).toBe(Suspense);
    release();
    const cal = await arrived(data.nodes.slowcal);
    // Its heading as the card's, and about its height: an agenda of five, or
    // a week side by side.
    expect(cal.fallback).toEqual({ title: "Upcoming", showTitle: true, height: "20rem", wide: "14rem" });
    expect((cal.card.entries as { title: string }[])[0].title).toBe("Standup");
    expect(cal.card.showTitle).toBe(true);
    const news = await arrived(data.nodes.slownews);
    // Its name as given, and its heading off as the layout has it.
    expect(news.fallback).toMatchObject({ title: "Town news", showTitle: false });
    expect((news.card.feed as { items: { title: string }[] }).items[0].title).toBe("Headline");
    expect(news.card.showTitle).toBe(false);
  });

  it("keeps a calendar set to hide when empty hidden while it's slow", async () => {
    const release = slowSources();
    const data = await loadWith([{ id: "slowhide", type: "calendar" }]);
    expect(data.nodes.slowhide).toBeUndefined();
    release();
  });
});

describe("loadHomeData: a slow integration's tile (#1171)", () => {
  // An address of its own, so nothing has it cached.
  const SLOW = "http://sonarr.slow.test";
  let before: { widgets: WidgetInstance[]; integrations: import("@/lib/schema").Integration[] };
  beforeAll(async () => {
    const config = await import("@/lib/config");
    const { integrationSchema } = await import("@/lib/schema");
    const now = await config.readConfigInternal();
    before = { widgets: now.widgets, integrations: now.integrations };
    await config.replaceIntegrations([
      ...now.integrations,
      integrationSchema.parse({ id: "slowarr", type: "sonarr", name: "Den Sonarr", url: SLOW, apiKey: "k" }),
    ]);
    await config.replaceWidgets([
      ...now.widgets,
      { ...newInstance("integration", "slowtile"), integration: "slowarr", visibility: "public" },
      { ...newInstance("integration", "admintile"), integration: "slowarr", visibility: "admin" },
    ]);
  });
  afterAll(async () => {
    const config = await import("@/lib/config");
    await config.replaceWidgets(before.widgets);
    await config.replaceIntegrations(before.integrations);
  });

  it("draws the board without it, its name in its place, and streams it in when it answers", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        return url.startsWith(SLOW) ? gate.then(() => Response.json([])) : Response.json({});
      })
    );
    const { stripSecrets, readConfigInternal } = await import("@/lib/config");
    const config = stripSecrets(await readConfigInternal());
    const started = Date.now();
    const data = await loadHomeData({
      settings: config.settings,
      instances: config.widgets,
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: [
        { id: "slowtile", type: "integration", span: 8, hidden: false },
        { id: "admintile", type: "integration", span: 8, hidden: false },
      ],
      isAdmin: false,
      access: asWho("visitor"),
      now: new Date(),
    });
    expect(Date.now() - started).toBeLessThan(3_000);
    const late = data.nodes.slowtile as ReactElement<{ fallback: ReactElement<{ label: string }>; children: ReactElement<Record<string, unknown>> }>;
    expect(late.type).toBe(Suspense);
    expect(late.props.fallback.props.label).toBe("Den Sonarr");
    expect(data.names.slowtile).toBe("Den Sonarr");
    expect(data.integrationTiles.slowtile).toBeUndefined();
    // A tile the visitor doesn't get has no place kept for it either.
    expect(data.nodes.admintile).toBeUndefined();
    release();
    const child = late.props.children;
    const out = await (child.type as (p: unknown) => Promise<ReactElement<{ children: ReactElement<{ tile: Record<string, unknown> }> }>>)(child.props);
    expect(out.props.children.props.tile).toMatchObject({ label: "Den Sonarr" });
    expect(typeof out.props.children.props.tile.state).toBe("string");
  });
});

// #1232: the page draws the card by its `view`, so it says what it is for
// whoever's looking, and nobody without the list learns that there's one.
describe("loadHomeData: an integration's list", () => {
  let before: { widgets: WidgetInstance[]; integrations: import("@/lib/schema").Integration[] };
  beforeAll(async () => {
    const config = await import("@/lib/config");
    const { integrationSchema } = await import("@/lib/schema");
    const now = await config.readConfigInternal();
    before = { widgets: now.widgets, integrations: now.integrations };
    await config.replaceIntegrations([
      ...now.integrations,
      integrationSchema.parse({ id: "boxes", type: "docker", name: "Boxes", url: "http://docker.list.test" }),
      integrationSchema.parse({ id: "films", type: "emby", name: "Films", url: "http://emby.list.test", apiKey: "k" }),
    ]);
    await config.replaceWidgets([
      ...now.widgets,
      { ...newInstance("integration", "boxes-card"), integration: "boxes", visibility: "public", view: "list" },
      { ...newInstance("integration", "films-card"), integration: "films", visibility: "public", view: "list" },
    ]);
  });
  afterAll(async () => {
    const config = await import("@/lib/config");
    await config.replaceWidgets(before.widgets);
    await config.replaceIntegrations(before.integrations);
  });

  it("is one only for whoever gets it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
    const { stripSecrets, readConfigInternal } = await import("@/lib/config");
    const config = stripSecrets(await readConfigInternal());
    const seen = async (who: "admin" | "member" | "visitor") => {
      const data = await loadHomeData({
        settings: config.settings,
        instances: config.widgets,
        apps: [],
        bookmarks: [],
        groups: [],
        widgets: ["boxes-card", "films-card"].map((id) => ({ id, type: "integration", span: 8, hidden: false })),
        isAdmin: who === "admin",
        access: asWho(who),
        now: new Date(),
      });
      return ["boxes-card", "films-card"].map((id) => [(data.instances[id] as { view?: string }).view, "list" in (data.integrationTiles[id] ?? {})]);
    };
    expect(await seen("admin")).toEqual([["list", true], ["list", true]]);
    expect(await seen("member")).toEqual([["glance", false], ["list", true]]);
    expect(await seen("visitor")).toEqual([["glance", false], ["glance", false]]);
  });
});

// The weather cards' forecast and the header card's reading (#1226).
describe("loadHomeData: the weather", () => {
  const answer = {
    utc_offset_seconds: -21600,
    current: { time: "2026-12-22T10:15", temperature_2m: 54, relative_humidity_2m: 62, apparent_temperature: 51, weather_code: 3, is_day: 1, pressure_msl: 1016 },
    hourly: { time: ["2026-12-22T10:00", "2026-12-22T11:00"], temperature_2m: [54, 55], weather_code: [3, 3], precipitation_probability: [0, 5], is_day: [1, 1], uv_index: [1, 1] },
    daily: { time: ["2026-12-22"], weather_code: [3], temperature_2m_max: [58], temperature_2m_min: [41] },
  };
  const read = async (rows: { id: string; type: "weather" | "headerCard" | "sky"; hidden?: boolean }[], enabled = true) => {
    const { stripSecrets, readConfigInternal } = await import("@/lib/config");
    const { settings } = stripSecrets(await readConfigInternal());
    const fetchMock = vi.fn<(url: string | URL | Request) => Promise<Response>>(async () => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);
    const data = await loadHomeData({
      settings: { ...settings, weather: { ...settings.weather, enabled } },
      instances: [{ ...newInstance("weather", "sky"), show: "days", days: 7 }, newInstance("headerCard", "top"), newInstance("sky", "day")],
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: rows.map((r) => ({ span: 8, hidden: false, ...r })),
      isAdmin: false,
      access: asWho("visitor"),
      now: new Date(),
    });
    return { data, asked: fetchMock.mock.calls.map(([u]) => new URL(String(u))) };
  };
  const current = { temperature: 54, humidity: 62, code: 3, isDay: true };

  it("is one forecast for a weather card and the header card beside it", async () => {
    const { data, asked } = await read([{ id: "sky", type: "weather" }, { id: "top", type: "headerCard" }]);
    expect(asked).toHaveLength(1);
    expect(asked[0].searchParams.get("forecast_days")).toBe("7");
    expect(data.initialForecast).toEqual({
      current: { ...current, time: "2026-12-22T10:15", feelsLike: 51 },
      hourly: [
        { time: "2026-12-22T10:00", temperature: 54, code: 3, precipProbability: 0, isDay: true },
        { time: "2026-12-22T11:00", temperature: 55, code: 3, precipProbability: 5, isDay: true },
      ],
      daily: [{ date: "2026-12-22", code: 3, max: 58, min: 41, precipProbabilityMax: null }],
      utcOffsetSeconds: -21600,
    });
    expect(data.initialWeather).toEqual(current);
    // A visitor's card knows what it's set to.
    expect(data.instances.sky).toEqual({ id: "sky", type: "weather", show: "days", hours: 6, days: 7 });
  });

  it("is only the weather now for a board whose weather card is off", async () => {
    const { data, asked } = await read([{ id: "sky", type: "weather", hidden: true }, { id: "top", type: "headerCard" }]);
    expect(asked).toHaveLength(1);
    expect(asked[0].searchParams.has("daily")).toBe(false);
    expect(data.initialForecast).toBeNull();
    expect(data.initialWeather).toEqual(current);
  });

  // #1229: the sun's times are by the clock of the site's place.
  it("tells a card for the sky the place's clock, in the header card's one request", async () => {
    Object.assign(answer, { timezone: "America/Chicago" });
    const { data, asked } = await read([{ id: "day", type: "sky" }, { id: "top", type: "headerCard" }]);
    expect(asked).toHaveLength(1);
    expect(data.sky?.placeZone).toBe("America/Chicago");
    expect(data.initialWeather).toEqual(current);
    expect(data.initialForecast).toBeNull();
    expect(data.instances.day).toEqual({ id: "day", type: "sky", title: "", parts: ["sun", "moon", "holidays"] });
    // And with the weather off, asks nobody.
    const off = await read([{ id: "day", type: "sky" }], false);
    expect(off.asked).toHaveLength(0);
    expect(off.data.sky?.placeZone).toBe("UTC");
    expect((await read([{ id: "day", type: "sky", hidden: true }])).data.sky).toBeNull();
  });

  it("asks for nothing with the weather off", async () => {
    const { data, asked } = await read([{ id: "sky", type: "weather" }], false);
    expect(asked).toHaveLength(0);
    expect([data.initialForecast, data.initialWeather]).toEqual([null, null]);
  });
});

describe("loadHomeData: apps and bookmarks", () => {
  it("gives the whole record to an admin alone", async () => {
    const { appItemSchema, bookmarkItemSchema } = await import("@/lib/schema");
    const { readConfigInternal } = await import("@/lib/config");
    const audience = { users: ["alex"], groups: [] };
    const apps = [
      appItemSchema.parse({ id: "check", name: "Backups", url: "http://10.0.0.5:9000", checkType: "keyword", keyword: "hidden-word", onBoards: false }),
      appItemSchema.parse({ id: "wiki", name: "Wiki", url: "https://wiki.example", private: true, audience }),
    ];
    const bookmarks = [bookmarkItemSchema.parse({ id: "b", name: "Docs", url: "https://docs.example", private: true, audience })];
    const { settings } = await readConfigInternal();
    const as = (isAdmin: boolean) => loadHomeData({ settings, instances: [], apps, bookmarks, groups: [], widgets: [], isAdmin, access: asWho(isAdmin ? "admin" : "visitor"), now: new Date() });
    const theirs = await as(false);
    expect(theirs.apps.map((a) => [a.id, a.url])).toEqual([["check", ""], ["wiki", "https://wiki.example"]]);
    expect(JSON.stringify([theirs.apps, theirs.bookmarks])).not.toMatch(/10\.0\.0\.5|hidden-word|alex/);
    expect((await as(true)).apps).toEqual(apps);
  });
});

describe("loadHomeData: a card with nothing on it for the viewer", () => {
  it("doesn't name its group, tag or title", async () => {
    const { appItemSchema } = await import("@/lib/schema");
    const { readConfigInternal } = await import("@/lib/config");
    const { settings } = await readConfigInternal();
    const instances = [
      { ...newInstance("apps", "a"), title: "Therapy", filter: { group: "therapy", tag: "clinic", private: "any" as const } },
      { ...newInstance("bookmarks", "b"), title: "Therapy links", filter: { group: "therapy" } },
      { ...newInstance("status", "s"), title: "Therapy status", filter: { group: "therapy", tag: "", apps: [] } },
      { ...newInstance("apps", "m"), title: "Media", filter: { group: "media", tag: "", private: "any" as const } },
    ] as WidgetInstance[];
    // Theirs is one public app, and it's in none of the three.
    const apps = [appItemSchema.parse({ id: "x", name: "Jellyfin", url: "https://x.example", group: "media" })];
    const as = (isAdmin: boolean) => loadHomeData({ settings, instances, apps, bookmarks: [], groups: [], widgets: [], isAdmin, access: asWho(isAdmin ? "admin" : "visitor"), now: new Date() });
    const data = await as(false);
    expect(JSON.stringify([data.instances, data.names])).not.toMatch(/therapy|clinic/i);
    expect(data.instances.m).toMatchObject({ title: "Media", filter: { group: "media" } });
    // And it still shows nothing, rather than everything.
    const { appMatches } = await import("@/lib/groups");
    expect(apps.some((a) => appMatches(a, (data.instances.a as InstanceOf<"apps">).filter))).toBe(false);
    expect((await as(true)).instances.a).toMatchObject({ title: "Therapy" });
  });
});

// #1231: which integration an app names, and what it says, for each viewer.
describe("loadHomeData: an app's figures", () => {
  it("reach whoever they're for, as words, and leave no trace in anyone else's page", async () => {
    const config = await import("@/lib/config");
    const { appItemSchema, integrationSchema } = await import("@/lib/schema");
    await config.replaceIntegrations([integrationSchema.parse({ id: "holiday-photos", type: "immich", url: "http://10.9.8.7:2283", apiKey: "key-5e1f" })]);
    const made = await config.createApp({ ...appItemSchema.parse({ id: "x", name: "Photos", url: "https://photos.example", integration: "holiday-photos", figures: ["photos"], figuresFor: "members" }), groupName: "", private: false });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(String(url).includes("statistics") ? { photos: 48211, videos: 3, usage: 1, usageByUser: [] } : { version: "v1" })));
    const stored = config.stripSecrets(await config.readConfigInternal());
    // The page's own copy of the config names no integration, the admin's too.
    expect(JSON.stringify(stored.apps)).not.toContain("holiday-photos");
    const as = async (who: "admin" | "member" | "visitor") => {
      const data = await loadHomeData({
        settings: { ...stored.settings, weather: { ...stored.settings.weather, enabled: false } },
        instances: [newInstance("apps", "apps")],
        apps: stored.apps,
        bookmarks: [],
        groups: [],
        widgets: [{ id: "apps", type: "apps", span: 24, hidden: false }],
        isAdmin: who === "admin",
        access: asWho(who),
        now: new Date(),
      });
      const text = JSON.stringify(data);
      expect(text, who).not.toMatch(/holiday-photos|10\.9\.8\.7|key-5e1f/);
      return { read: data.appFigures[made.id], text };
    };
    for (const who of ["admin", "member"] as const) expect((await as(who)).read.figures).toEqual([{ key: "photos", label: "photos", value: "48k" }]);
    const visitor = await as("visitor");
    expect(visitor.read).toBeUndefined();
    expect(visitor.text).not.toMatch(/48k|immich|figuresFor/i);
    // Cleared, there's nothing left of them in the file.
    await config.updateApp(made.id, { integration: null, figures: null, figuresFor: null });
    expect(JSON.stringify((await config.readConfigInternal()).apps)).not.toMatch(/integration|figures/);
  });
});
