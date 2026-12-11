import { describe, it, expect } from "vitest";
import {
  AMBIENT_COMING_UP,
  AMBIENT_DAY_EVENTS,
  AMBIENT_FORMS,
  ageOf,
  ambientComingUp,
  ambientParts,
  ambientPlan,
  ambientWeek,
  apiNumbers,
  evenPages,
  inDays,
  inPages,
  nextTurn,
  panelColumns,
  panelName,
  panelPages,
  refitWeek,
  ringArcs,
  ringCounts,
  statNumbers,
  tileNumber,
  uniqueNames,
  weekAtMost,
  type WeekFit,
  type WeekSeen,
} from "./ambient";
import type { CalendarEvent } from "./calendar";
import { newInstance, type WidgetInstance } from "./schema";
import { WIDGET_DEFS } from "./widgets/defs";
import { instanceLabels } from "./widgets/labels";

// A kiosk's ambient view (#649, #847), built from the board's own parts.

const TZ = "America/Chicago";
// Saturday, December 5, 2026, 10:00 AM in Chicago.
const NOW = Date.parse("2026-12-05T16:00:00Z");
const at = (iso: string, summary: string, end?: string): CalendarEvent => ({
  summary,
  start: Date.parse(iso),
  ...(end ? { end: Date.parse(end) } : {}),
  allDay: false,
});
const allDay = (from: string, to: string, summary: string): CalendarEvent => ({
  summary,
  start: Date.parse(`${from}T00:00:00Z`),
  end: Date.parse(`${to}T00:00:00Z`),
  allDay: true,
});

describe("ambientParts", () => {
  it("takes each part from what the board shows, in its order", () => {
    expect(
      ambientParts([
        { id: "header", type: "headerCard" },
        { id: "fav", type: "favorites" },
        { id: "cal", type: "calendar" },
        { id: "news", type: "feed" },
        { id: "cal2", type: "calendar" },
        { id: "soon", type: "countdown" },
        { id: "rules", type: "notes" },
        { id: "zones", type: "worldClocks" },
        { id: "server", type: "systemStats" },
        { id: "sonarr", type: "integration" },
        { id: "power", type: "api" },
        { id: "apps", type: "apps" },
      ])
    ).toEqual({
      weather: true,
      status: true,
      calendars: ["cal", "cal2"],
      countdowns: ["soon"],
      feeds: ["news"],
      notes: ["rules"],
      worldClocks: ["zones"],
      systemStats: ["server"],
      integrations: ["sonarr"],
      apis: ["power"],
      favorites: true,
      standIn: null,
      leftOut: ["apps"],
    });
  });

  it("leaves out what the board doesn't show, or hides", () => {
    expect(
      ambientParts([
        { id: "w", type: "weather", hidden: true },
        { id: "s", type: "status" },
        { id: "cal", type: "calendar", hidden: true },
        { id: "notes", type: "notes", hidden: true },
        { id: "links", type: "bookmarks" },
      ])
    ).toMatchObject({ weather: false, status: true, calendars: [], notes: [], favorites: false });
  });

  it("has favorites stand in for the board's apps cards, where it has no favorites row", () => {
    const parts = ambientParts([
      { id: "media", type: "apps" },
      { id: "infra", type: "apps" },
      { id: "old", type: "apps", hidden: true },
    ]);
    expect(parts).toMatchObject({ favorites: true, standIn: ["media", "infra"] });
  });

  // #892: for the view to say so on a tablet with nothing pinned yet.
  it("says which cards for pressing the board has, that the view leaves out", () => {
    const of = (...types: ("apps" | "bookmarks" | "favorites" | "notes")[]) => ambientParts(types.map((type, i) => ({ id: `w${i}`, type }))).leftOut;
    expect(of("apps", "bookmarks")).toEqual(["apps", "bookmarks"]);
    expect(of("bookmarks", "favorites")).toEqual(["bookmarks"]);
    expect(of("favorites", "notes")).toEqual([]);
    expect(ambientParts([{ id: "links", type: "bookmarks", hidden: true }]).leftOut).toEqual([]);
  });
});

describe("what the board's settings say it shows (#847)", () => {
  it("says what it makes of every kind of widget", () => {
    expect(Object.keys(AMBIENT_FORMS).sort()).toEqual(WIDGET_DEFS.map((d) => d.id).sort());
    for (const form of Object.values(AMBIENT_FORMS)) expect(("draws" in form ? form.draws : form.leavesOut).length).toBeGreaterThan(10);
  });

  const instances: WidgetInstance[] = [
    newInstance("greeting", "greeting"),
    newInstance("headerCard", "headerCard"),
    { ...newInstance("calendar", "family"), url: "https://cal.example.test/a.ics" },
    newInstance("calendar", "unset"),
    { ...newInstance("feed", "news"), title: "Local news", urls: ["https://news.example.test/rss"] },
    { ...newInstance("notes", "rules"), title: "House rules", content: "- Bins on Monday" },
    newInstance("notes", "blank"),
    { ...newInstance("integration", "sonarr"), integration: "sonarr", visibility: "public" as const },
    { ...newInstance("integration", "mine"), integration: "radarr" },
    { ...newInstance("api", "power"), title: "Power", url: "https://power.example.test/now", visibility: "public" as const },
    newInstance("apps", "apps"),
    newInstance("bookmarks", "bookmarks"),
    newInstance("favorites", "favorites"),
    newInstance("status", "status"),
  ];
  const rows = instances.map((w) => ({ id: w.id, type: w.type, hidden: false }));
  const labels = instanceLabels(instances);

  it("lists each widget on the board as drawn or left out, with why", () => {
    const plan = ambientPlan(rows, instances, labels, { weather: true, status: false });
    expect(plan.shows.map((s) => s.label)).toEqual(["Header card", "Calendar", "Local news", "House rules", "Integration", "Power", "Favorites"]);
    expect(plan.shows[0].how).toBe("The clock, large, with the weather beside it.");
    expect(plan.shows[2].how).toBe("Its headlines, large, a page at a time.");
    const out = Object.fromEntries(plan.leavesOut.map((o) => [o.id, o.why]));
    expect(Object.keys(out)).toEqual(["greeting", "unset", "blank", "mine", "apps", "bookmarks", "status"]);
    expect(out.unset).toBe("It has no calendar address yet.");
    expect(out.blank).toBe("The note is empty.");
    // A kiosk is signed out.
    expect(out.mine).toMatch(/^Only you see it/);
    expect(out.apps).toMatch(/favorites pinned on the tablet stand in/);
    expect(out.status).toBe("Status checks are off, or no app is checked.");
    // Every row is in one list or the other.
    expect(plan.shows.length + plan.leavesOut.length).toBe(rows.length);
    // Its header card says the clock is drawn.
    expect(plan.clockUnsaid).toBe(false);
  });

  // #892: the settings said "Integration", where the view says "Sonarr".
  it("names an integration's tile after its service, where it's told the names", () => {
    const plan = ambientPlan(rows, instances, labels, { weather: true, status: false }, { sonarr: "Sonarr 4K", radarr: "Radarr" });
    expect(plan.shows.map((s) => s.label)).toContain("Sonarr 4K");
    expect(plan.shows.map((s) => s.label)).not.toContain("Integration");
    expect(plan.leavesOut.find((o) => o.id === "mine")?.label).toBe("Radarr");
  });

  // The review of #892: two tiles of one integration both read "Sonarr 4K."
  it("tells apart two tiles of one integration, and a tile from a card titled as its service is", () => {
    const twice: WidgetInstance[] = [
      { ...newInstance("integration", "a"), integration: "sonarr", visibility: "public" as const },
      { ...newInstance("notes", "n"), title: "Sonarr 4K", content: "Ask before deleting." },
      { ...newInstance("integration", "b"), integration: "sonarr", visibility: "public" as const },
    ];
    const plan = ambientPlan(
      twice.map((w) => ({ id: w.id, type: w.type })),
      twice,
      instanceLabels(twice),
      { weather: true, status: true },
      { sonarr: "Sonarr 4K" }
    );
    expect(plan.shows.map((s) => s.label)).toEqual(["Sonarr 4K", "Sonarr 4K (2)", "Sonarr 4K (3)"]);
  });

  it("passes over what the board hides", () => {
    const plan = ambientPlan(
      rows.map((r) => ({ ...r, hidden: r.id !== "rules" })),
      instances,
      labels,
      { weather: true, status: true }
    );
    // What a note becomes is said (#905: "A card of its own." said
    // nothing), and so is the clock, which no card left on the board does.
    expect(plan).toEqual({ shows: [{ id: "rules", label: "House rules", how: "Its words, large, in a panel of their own." }], leavesOut: [], clockUnsaid: true });
  });

  // #905: a board with only a calendar listed it, and nothing of the clock
  // that takes the top of its screen.
  it("says the clock is always drawn where no card on the board does", () => {
    const of = (types: WidgetInstance["type"][], site = { weather: true, status: true }) => {
      const list = types.map((type) => newInstance(type, type));
      return ambientPlan(
        list.map((w) => ({ id: w.id, type: w.type })),
        list,
        instanceLabels(list),
        site
      ).clockUnsaid;
    };
    expect(of([])).toBe(true);
    expect(of(["favorites", "bookmarks"])).toBe(true);
    expect(of(["clock"])).toBe(false);
    expect(of(["favorites", "headerCard"])).toBe(false);
    // A weather card with the weather off is left out, and says nothing.
    expect(of(["weather"], { weather: false, status: false })).toBe(true);
  });
});

describe("ambientWeek", () => {
  const events = [
    at("2026-12-05T14:00:00Z", "Already over", "2026-12-05T15:00:00Z"),
    allDay("2026-12-03", "2026-12-08", "Trip"),
    at("2026-12-05T18:00:00Z", "Lunch"),
    at("2026-12-06T21:00:00Z", "Recital"),
    at("2026-12-09T15:00:00Z", "One"),
    at("2026-12-09T16:30:00Z", "Two"),
    // 11:30 PM on Friday in Chicago, Saturday in UTC.
    at("2026-12-12T05:30:00Z", "Late show"),
    // A week from today: coming up, not this week.
    at("2026-12-12T18:00:00Z", "Party"),
  ];

  it("is the seven days from today, in the viewer's zone, quiet ones too", () => {
    const days = ambientWeek(events, NOW, TZ);
    expect(days.map((d) => [d.label, d.short, d.date, d.dayOfMonth])).toEqual([
      ["Today", "Today", "Dec 5", 5],
      // By its weekday, as the rest are (#905: "Tomorrow" in a row and
      // "Sun" in a column).
      ["Sunday", "Sun", "Dec 6", 6],
      ["Monday", "Mon", "Dec 7", 7],
      ["Tuesday", "Tue", "Dec 8", 8],
      ["Wednesday", "Wed", "Dec 9", 9],
      ["Thursday", "Thu", "Dec 10", 10],
      ["Friday", "Fri", "Dec 11", 11],
    ]);
    // What's over is gone; a trip that started before today takes each day
    // it covers, first, and is over before Tuesday.
    expect(days[0].events).toEqual([
      { summary: "Trip", time: "" },
      { summary: "Lunch", time: "12 PM" },
    ]);
    expect(days[1].events.map((e) => e.summary)).toEqual(["Trip", "Recital"]);
    expect(days[2].events).toEqual([{ summary: "Trip", time: "" }]);
    expect(days[3].events).toEqual([]);
    // On the hour, the hour is enough.
    expect(days[4].events).toEqual([
      { summary: "One", time: "9 AM" },
      { summary: "Two", time: "10:30 AM" },
    ]);
    expect(days[5].events).toEqual([]);
    expect(days[6].events).toEqual([{ summary: "Late show", time: "11:30 PM" }]);
  });

  // As many as a day could turn its pages through (#892: six, of which
  // an overfull day showed two and counted the rest for ever).
  it("carries a day's events, up to a few pages of them, and counts the rest", () => {
    const busy = Array.from({ length: AMBIENT_DAY_EVENTS + 2 }, (_, n) => at(`2026-12-09T14:${String(n).padStart(2, "0")}:00Z`, `Event ${n + 1}`));
    const wednesday = ambientWeek(busy, NOW, TZ)[4];
    expect(wednesday.events).toHaveLength(AMBIENT_DAY_EVENTS);
    expect(wednesday.events[0].summary).toBe("Event 1");
    expect(wednesday.more).toBe(2);
  });

  it("puts one a day long or more on each day it covers, with its time on the first", () => {
    // Monday noon to Wednesday 4 PM.
    const days = ambientWeek([at("2026-12-07T18:00:00Z", "Conference", "2026-12-09T22:00:00Z")], NOW, TZ);
    expect(days.map((d) => d.events)).toEqual([[], [], [{ summary: "Conference", time: "12 PM" }], [{ summary: "Conference", time: "" }], [{ summary: "Conference", time: "" }], [], []]);
  });

  it("keeps a short one that began last night under today while it's on", () => {
    // 10 PM on Friday to 11 AM today.
    const days = ambientWeek([at("2026-12-05T04:00:00Z", "Night shift", "2026-12-05T17:00:00Z")], NOW, TZ);
    // It says when it ends, not "All day" (review of #847).
    expect(days[0].events).toEqual([{ summary: "Night shift", time: "until 11 AM" }]);
    expect(days[1].events).toEqual([]);
  });

  it("counts days by the calendar across a change of clocks", () => {
    // Saturday, March 13, 2027, 11:30 PM in Chicago; the clocks go forward
    // that night.
    const now = Date.parse("2027-03-14T05:30:00Z");
    const days = ambientWeek(
      [at("2027-03-14T17:00:00Z", "Brunch"), at("2027-03-19T17:00:00Z", "Friday thing"), at("2027-03-20T17:00:00Z", "Next week")],
      now,
      TZ
    );
    expect(days.map((d) => d.date)).toEqual(["Mar 13", "Mar 14", "Mar 15", "Mar 16", "Mar 17", "Mar 18", "Mar 19"]);
    expect(days.map((d) => d.events.map((e) => e.summary))).toEqual([[], ["Brunch"], [], [], [], [], ["Friday thing"]]);
  });

  it("is seven quiet days when nothing is on", () => {
    const days = ambientWeek([], NOW, TZ);
    expect(days).toHaveLength(7);
    expect(days.every((d) => d.events.length === 0 && d.more === 0)).toBe(true);
  });
});

describe("ambientComingUp", () => {
  const countdowns = [
    { label: "Domain renewal", date: "2026-12-12" },
    { label: "Gone by", date: "2026-12-01" },
    { label: "Not a date", date: "2026-02-30" },
    { label: "  ", date: "2026-12-20" },
    { label: "Recycling", date: "2026-12-05" },
  ];

  it("takes the countdowns ahead and the calendar past this week, soonest first", () => {
    const events = [
      at("2026-12-06T21:00:00Z", "Recital"),
      at("2026-12-12T18:00:00Z", "Party"),
      allDay("2026-12-24", "2026-12-26", "Holidays"),
      // Still on from before today: it's in the week.
      allDay("2026-12-03", "2026-12-20", "Sabbatical"),
    ];
    expect(ambientComingUp(events, countdowns, NOW, TZ)).toEqual([
      { label: "Recycling", days: 0, date: "Sat, Dec 5" },
      { label: "Domain renewal", days: 7, date: "Sat, Dec 12" },
      { label: "Party", days: 7, date: "Sat, Dec 12" },
      { label: "Holidays", days: 19, date: "Thu, Dec 24" },
    ]);
  });

  it("is the countdowns alone on a board with no calendar, a few at most", () => {
    const many = Array.from({ length: AMBIENT_COMING_UP + 1 }, (_, i) => ({ label: `Thing ${i}`, date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10) }));
    const list = ambientComingUp(null, many, NOW, TZ);
    expect(list).toHaveLength(AMBIENT_COMING_UP);
    expect(list[0]).toEqual({ label: "Thing 0", days: 27, date: "Fri, Jan 1" });
  });

  it("says how far off", () => {
    expect([0, 1, 12].map(inDays)).toEqual(["Today", "Tomorrow", "In 12 days"]);
  });
});

describe("a headline's age", () => {
  const ago = (ms: number) => ageOf(NOW - ms, NOW);
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  it("is said in words", () => {
    expect(ago(20_000)).toBe("Just now");
    expect(ago(MIN)).toBe("1 minute ago");
    expect(ago(20 * MIN)).toBe("20 minutes ago");
    expect(ago(HOUR)).toBe("1 hour ago");
    expect(ago(23 * HOUR + 59 * MIN)).toBe("23 hours ago");
    expect(ago(30 * HOUR)).toBe("Yesterday");
    expect(ago(4 * 24 * HOUR)).toBe("4 days ago");
    expect(ago(9 * 24 * HOUR)).toBe("Nov 26");
  });

  it("is nothing for one without a date, and now for one from a clock ahead", () => {
    expect(ageOf(null, NOW)).toBe("");
    expect(ago(-5 * MIN)).toBe("Just now");
  });
});

describe("large numbers", () => {
  it("doesn't repeat a headline of one, said in the singular", () => {
    expect(tileNumber({ label: "Plex", center: "1", caption: "streams", lines: ["1 stream active", "Direct play"] }).detail).toBe("Direct play");
  });

  it("takes an integration tile's headline, caption and a line that says more", () => {
    expect(tileNumber({ label: "Portainer", center: "5", caption: "running", lines: ["2 stopped", "1 unhealthy"] })).toEqual({
      name: "Portainer",
      value: "5",
      unit: "running",
      detail: "2 stopped",
    });
    expect(tileNumber({ label: "Sonarr 4K", center: "!", caption: "offline", alert: true, lines: ["Can’t reach"] })).toEqual({
      name: "Sonarr 4K",
      value: "!",
      unit: "offline",
      detail: "Can’t reach",
      tone: "critical",
    });
  });

  // #883: Sonarr's read "20 this week" beside "20 grabbed or imported".
  it("doesn't say a tile's headline twice", () => {
    // What the headline counts, where the tile says, without the figure.
    expect(tileNumber({ label: "Sonarr", center: "20", caption: "this week", lines: ["20 grabbed or imported", "6 upcoming"], counts: "grabbed or imported" })).toEqual({
      name: "Sonarr",
      value: "20",
      unit: "this week",
      detail: "Grabbed or imported",
    });
    // A line that opens with the headline gives way to the next.
    expect(tileNumber({ label: "Plex", center: "3", caption: "streams", lines: ["3 streams active", "Direct play"] }).detail).toBe("Direct play");
    expect(tileNumber({ label: "Sonarr", center: "6", caption: "upcoming", lines: ["6 upcoming"] })).toEqual({ name: "Sonarr", value: "6", unit: "upcoming" });
    // The same figure counting something else is another thing to say.
    expect(tileNumber({ label: "Portainer", center: "5", caption: "running", lines: ["5 stopped"] }).detail).toBe("5 stopped");
    // A headline with no caption is no headline to repeat.
    expect(tileNumber({ label: "Seerr", center: "Off", caption: "", lines: ["Off for now"] }).detail).toBe("Off for now");
  });

  it("takes an API card's stat or gauge, each of its rows, or how many a list of names holds", () => {
    expect(apiNumbers("Power", { view: { display: "stat", label: "Now", value: "412", unit: "W", tone: "warn" }, error: null })).toEqual([
      { name: "Power", value: "412", unit: "W", detail: "Now", tone: "warn" },
    ]);
    expect(apiNumbers("Disk", { view: { display: "gauge", label: "", value: "71", unit: "%", ratio: 0.71, tone: "ok" }, error: null })).toEqual([
      { name: "Disk", value: "71", unit: "%" },
    ]);
    const rows = Array.from({ length: 6 }, (_, i) => ({ label: `Row ${i + 1}`, value: String(i) }));
    expect(apiNumbers("Health", { view: { display: "kv", rows }, error: null })).toEqual(
      rows.slice(0, 4).map((r) => ({ name: "Health", value: r.value, detail: r.label }))
    );
    const names = ["Ubuntu", "Debian", "Fedora", "Arch"].map((label) => ({ label, value: "" }));
    expect(apiNumbers("Downloads", { view: { display: "list", rows: names }, error: null })).toEqual([
      { name: "Downloads", value: "4", detail: "Ubuntu, Debian, Fedora…" },
    ]);
    expect(apiNumbers("Downloads", { view: { display: "list", rows: [] }, error: null })).toEqual([{ name: "Downloads", value: "0", detail: "Nothing to list" }]);
  });

  it("says when an API card or the system stats can't be read", () => {
    expect(apiNumbers("", { view: null, error: "Unavailable" })).toEqual([{ name: "API", value: "!", detail: "Can't read it", tone: "warn" }]);
    expect(statNumbers("This server", null)).toEqual([{ name: "This server", value: "!", detail: "Can't read it", tone: "warn" }]);
  });

  it("takes the system stats as shares in use", () => {
    const GB = 1024 ** 3;
    expect(
      statNumbers("This server", {
        source: "container",
        cpu: { percent: 37.4, cores: 4 },
        memory: { usedBytes: 4 * GB, totalBytes: 16 * GB },
        disks: [
          { label: "Data", usedBytes: 50 * GB, totalBytes: 200 * GB },
          { label: "Gone", usedBytes: 0, totalBytes: 0 },
        ],
      })
    ).toEqual([
      // Each with what it's a share of (#905: the CPU alone said its
      // card's title there).
      { name: "CPU", value: "37", unit: "%", detail: "of the processor" },
      { name: "Memory", value: "25", unit: "%", detail: "4.0 GB of 16 GB" },
      { name: "Data", value: "25", unit: "%", detail: "50 GB of 200 GB" },
    ]);
    // Not how many cores: a signed-out kiosk isn't told the server's size.
    const cpu = (cores: number) => statNumbers("This server", { source: "container", cpu: { percent: 5, cores }, memory: null, disks: [] })[0].detail;
    expect(cpu(1.5)).toBe("of the processor");
  });
});

describe("how the panels share the screen", () => {
  it("gives one the width, two or three a share", () => {
    expect(panelPages(0, 3, 1)).toEqual([]);
    expect(panelPages(1, 3, 1)).toEqual([[1]]);
    expect(panelPages(2, 3, 1)).toEqual([[2]]);
    expect(panelPages(3, 3, 1)).toEqual([[3]]);
  });

  it("has more than fit take turns, in pages as even as they come", () => {
    expect(panelPages(4, 3, 1)).toEqual([[2], [2]]);
    expect(panelPages(5, 3, 1)).toEqual([[3], [2]]);
    expect(panelPages(7, 3, 1)).toEqual([[3], [2], [2]]);
    expect(panelPages(3, 1, 1)).toEqual([[1], [1], [1]]);
  });

  it("uses a second row where there's one, the last of a page filling its row", () => {
    expect(panelPages(3, 2, 2)).toEqual([[2, 1]]);
    expect(panelPages(4, 2, 2)).toEqual([[2, 2]]);
    expect(panelPages(5, 2, 2)).toEqual([[2, 1], [2]]);
    expect(panelPages(3, 1, 2)).toEqual([[1, 1], [1]]);
  });

  it("puts the panels themselves in those pages, in order", () => {
    expect(inPages(["a", "b", "c", "d", "e"], 2, 2)).toEqual([[["a", "b"], ["c"]], [["d", "e"]]]);
    expect(inPages([], 3, 1)).toEqual([]);
  });
});

// #892: two panels on an upright tablet stood side by side, a third full.
describe("how the panels are laid out where there's room for two rows", () => {
  it("lays two over each other on an upright stage, and side by side on one on its side", () => {
    // Upright: 760 wide, 800 high. Side by side they'd be towers.
    expect(panelColumns(2, 2, 2, 760, 800, 20)).toBe(1);
    expect(panelPages(2, 1, 2)).toEqual([[1, 1]]);
    // On its side: over each other they'd be strips.
    expect(panelPages(2, panelColumns(2, 3, 2, 1030, 600, 20), 2)).toEqual([[2]]);
    expect(panelPages(2, panelColumns(2, 3, 2, 1850, 770, 27), 2)).toEqual([[2]]);
  });

  it("never takes more pages for a better shape", () => {
    // Three, upright: one across would be two pages of them.
    expect(panelColumns(3, 2, 2, 760, 800, 20)).toBe(2);
    // Three on its side: two over one, not three towers.
    expect(panelColumns(3, 3, 2, 1030, 600, 20)).toBe(2);
    expect(panelPages(3, 2, 2)).toEqual([[2, 1]]);
  });

  it("is as many across as fit where there's one row, or nothing to go by", () => {
    expect(panelColumns(2, 3, 1, 1030, 200, 20)).toBe(3);
    expect(panelColumns(4, 3, 2, 0, 0)).toBe(3);
    expect(panelColumns(0, 3, 2, 1030, 600)).toBe(3);
  });
});

describe("a list in even pages (#892)", () => {
  it("shares its items over as few pages as hold them, as evenly as they come", () => {
    expect(evenPages(10, 4)).toEqual([
      [0, 4],
      [4, 7],
      [7, 10],
    ]);
    expect(evenPages(17, 8)).toEqual([
      [0, 6],
      [6, 12],
      [12, 17],
    ]);
    expect(evenPages(3, 6)).toEqual([[0, 3]]);
    expect(evenPages(2, 1)).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("is one empty page for nothing", () => {
    expect(evenPages(0, 6)).toEqual([[0, 0]]);
  });
});

describe("how the week is set to fit its box (#892)", () => {
  const most = weekAtMost(3);
  const fits = [false, false, false];
  // What's seen of a week of three days with two, ten and no events.
  const seen = (over: boolean[], more: Partial<WeekSeen> = {}): WeekSeen => ({ counts: [2, 10, 0], over, across: true, large: false, ...more });
  // Drawn again and again until it's settled, `over` saying what runs past
  // the box as it's then set.
  const settle = (start: WeekFit, over: (fit: WeekFit) => boolean[], more: Partial<WeekSeen> = {}): WeekFit => {
    let fit = start;
    for (let i = 0; i < 40; i++) {
      const next = refitWeek(fit, seen(over(fit), more));
      if (!next) return fit;
      fit = next;
    }
    throw new Error("the week never settled");
  };

  it("starts with every event and three lines to each, and stays there when that fits", () => {
    expect(most.days).toEqual([
      { listed: 6, lines: 3 },
      { listed: 6, lines: 3 },
      { listed: 6, lines: 3 },
    ]);
    expect(refitWeek(most, seen(fits))).toBeNull();
  });

  it("has a column that runs over page its events before it cuts their names to a line", () => {
    // The second day fits four events at three lines each.
    const fit = settle(most, (f) => [false, f.days[1].listed > 4, false]);
    expect(fit.days[1]).toEqual({ listed: 4, lines: 3, full: true });
    // The other days gave up nothing.
    expect(fit.days[0]).toEqual({ listed: 6, lines: 3 });
    expect(fit.paged).toBe(true);
    // Only a column too short for one event at three lines cuts its name.
    const tight = settle(most, (f) => [false, f.days[1].lines > 1, false]);
    expect(tight.days[1]).toEqual({ listed: 1, lines: 1, full: true });
  });

  it("gives a long name a line more in a column with room under it, and no more than fits", () => {
    // The first day's two events have two lines of room under them.
    const grown = refitWeek(most, seen(fits, { room: [2, 0, 0] }));
    expect(grown?.days.map((d) => d.lines)).toEqual([4, 3, 3]);
    // One line of room isn't one for each of two events.
    expect(refitWeek(most, seen(fits, { room: [1, 0, 0] }))).toBeNull();
    // Nor does a day with nothing on take any.
    expect(refitWeek(most, seen(fits, { room: [0, 0, 5] }))).toBeNull();
  });

  // The review of #892: what's seen is measured, and a measure can be a
  // pixel out. Told there was room for a line that then ran over, the fit
  // took it back and gave it again for ever ("Maximum update depth
  // exceeded"); and once the larger print had been kept, anything running
  // over started the whole fit again.
  it("takes back a line that doesn't fit after all, and doesn't try it again", () => {
    // The first day is said to have two lines of room, and runs over with a
    // fourth line all the same.
    const fit = settle(most, (f) => [f.days[0].lines > 3, false, false], { room: [2, 0, 0] });
    expect(fit.days[0]).toEqual({ listed: 6, lines: 3, full: true });
    // Settled: the same measure again changes nothing.
    expect(refitWeek(fit, seen(fits, { room: [2, 0, 0] }))).toBeNull();
  });

  it("keeps what it has tried when something runs over after the larger print came back", () => {
    // Its second day fits three events; the first is said to have room for
    // a line it hasn't.
    const fit = settle(most, (f) => [f.days[0].lines > 3, f.days[1].listed > 3, false], { large: true, room: [2, 0, 0] });
    expect(fit.dense).toBe(false);
    expect(fit.eased).toEqual(["print"]);
    expect(fit.paged).toBe(true);
    expect(fit.days.map((d) => `${d.listed}x${d.lines}`)).toEqual(["6x3", "3x3", "6x3"]);
  });

  it("settles whatever it's told of itself", () => {
    // Measures that agree with nothing, a few hundred ways: each fit comes
    // to rest well inside what React allows in one go.
    let seed = 892;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 300; run++) {
      const across = random() < 0.5;
      const large = random() < 0.5;
      const counts = Array.from({ length: 3 }, () => Math.floor(random() * 12));
      let fit: WeekFit | null = most;
      let rounds = 0;
      while (fit && rounds < 45) {
        const over = across ? counts.map(() => random() < 0.4) : counts.map(() => random() < 0.5).fill(random() < 0.5);
        const room = over.some(Boolean) ? undefined : counts.map(() => Math.floor(random() * 4));
        fit = refitWeek(fit, { counts, over, room, across, large });
        rounds++;
      }
      expect(fit, `run ${run} was still changing after ${rounds} rounds`).toBeNull();
    }
    // And told that it never fits, it stops when there's nothing left to give.
    for (const [across, large] of [
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ]) {
      let fit: WeekFit | null = most;
      let last = most;
      let rounds = 0;
      while (fit && rounds < 45) {
        last = fit;
        fit = refitWeek(fit, seen([true, true, true], { across, large }));
        rounds++;
      }
      expect(fit).toBeNull();
      expect(last.days.map((d) => Math.min(d.listed, 2))).toEqual([1, 1, 2]);
    }
  });

  it("gives up the room between rows, then every name's lines, then an event from the fullest day", () => {
    const rows = { across: false };
    const steps: WeekFit[] = [];
    let fit: WeekFit | null = most;
    while (fit && steps.length < 12) {
      steps.push(fit);
      fit = refitWeek(fit, seen([true, true, true], rows));
    }
    expect(steps.map((s) => `${s.snug ? "snug" : "roomy"} ${s.days.map((d) => `${d.listed}x${d.lines}`).join(" ")}`).slice(0, 6)).toEqual([
      "roomy 6x3 6x3 6x3",
      "snug 6x3 6x3 6x3",
      "snug 6x2 6x2 6x2",
      "snug 6x1 6x1 6x1",
      // The day with ten lists six: one fewer, then another.
      "snug 6x1 5x1 6x1",
      "snug 6x1 4x1 6x1",
    ]);
    // Down to the first day's two, they give up one together; at one each
    // there's nothing left.
    expect(steps.at(-1)?.days.map((d) => d.listed)).toEqual([1, 1, 6]);
  });

  it("tries back what it gave up before its events were paged, and keeps what then fits", () => {
    // Rows that fit with two events a day at a line each, whatever the room
    // between them, and at no more lines than that.
    const fit = settle(most, (f) => f.days.map(() => f.days[1].listed > 2 || f.days[1].lines > 1), { across: false });
    expect(fit.days[1]).toEqual({ listed: 2, lines: 1 });
    // The room between rows came back; a second line didn't fit, and went.
    expect(fit.snug).toBe(false);
    expect(fit.eased).toEqual(["room", "lines"]);
    expect(fit.trial).toBeUndefined();
  });

  it("sets a week with the stage to itself in the larger print again once paging has made room for it", () => {
    const large = { large: true };
    // Too tall in the larger print until its second day pages down to three.
    const fit = settle(most, (f) => [false, f.days[1].listed > 3, false], large);
    expect(fit.dense).toBe(false);
    expect(fit.days[1].listed).toBe(3);
    // Where the larger print never fits, the ordinary one stays.
    const small = settle(most, (f) => [false, !f.dense || f.days[1].listed > 5, false], large);
    expect(small.dense).toBe(true);
    expect(small.days[1].listed).toBe(5);
  });
});

describe("what a screen reader calls each panel", () => {
  it("is its heading, or what it is where it has none", () => {
    expect(panelName({ kind: "news", id: "n", title: "Local news", items: [] })).toBe("Local news");
    expect(panelName({ kind: "note", id: "a", title: "", content: "x" })).toBe("Note");
    expect(panelName({ kind: "comingUp", id: "c" })).toBe("Coming up");
    // The numbers' heading too (#905: their card had none).
    expect(panelName({ kind: "numbers", id: "x", items: [] })).toBe("At a glance");
  });

  it("tells apart two that share a name, and one named as the week is", () => {
    expect(uniqueNames(["Notes", "Local news", "notes", "Notes", "The week ahead"], ["The week ahead"])).toEqual([
      "Notes",
      "Local news",
      "notes (2)",
      "Notes (3)",
      "The week ahead (2)",
    ]);
  });
});

describe("whose turn it is", () => {
  const start = { tick: 0, page: 0, since: 0 };

  it("only counts while there's one page", () => {
    expect(nextTurn(start, 1, () => 2)).toEqual({ tick: 1, page: 0, since: 0 });
    expect(nextTurn({ tick: 9, page: 0, since: 0 }, 1, () => 2)).toEqual({ tick: 10, page: 0, since: 0 });
  });

  it("moves on once a page has stayed as long as it asks, and comes round again", () => {
    const stay = (page: number) => (page === 1 ? 3 : 2);
    let turn = start;
    const seen: number[] = [];
    for (let i = 0; i < 9; i++) {
      turn = nextTurn(turn, 3, stay);
      seen.push(turn.page);
    }
    // Page 0 for two ticks, page 1 for three, page 2 for two, then round.
    expect(seen).toEqual([0, 1, 1, 1, 2, 2, 0, 0, 1]);
  });

  it("falls back onto a page that's there when there are fewer than before", () => {
    expect(nextTurn({ tick: 5, page: 4, since: 5 }, 2, () => 2)).toEqual({ tick: 6, page: 0, since: 5 });
  });
});

describe("the status ring", () => {
  it("counts up, warnings, maintenance and down", () => {
    expect(
      ringCounts([
        { up: true, status: 200, ms: 1 },
        { up: true, status: 200, ms: 1, warning: "Certificate expires in 5 days" },
        { up: false, status: null, ms: 0, maintenance: true },
        { up: false, status: null, ms: 0 },
        { up: true, status: 200, ms: 1 },
      ])
    ).toEqual({ up: 2, warning: 1, maintenance: 1, down: 1, total: 5 });
  });

  it("draws each state its share, down first, with gaps between", () => {
    const arcs = ringArcs({ up: 6, warning: 0, maintenance: 0, down: 2, total: 8 }, 100, 2);
    expect(arcs).toEqual([
      { tone: "down", length: 23, offset: 0 },
      { tone: "up", length: 73, offset: 25 },
    ]);
  });

  it("draws one state whole, and nothing for nothing", () => {
    expect(ringArcs({ up: 3, warning: 0, maintenance: 0, down: 0, total: 3 }, 100, 2)).toEqual([{ tone: "up", length: 100, offset: 0 }]);
    expect(ringArcs({ up: 0, warning: 0, maintenance: 0, down: 0, total: 0 }, 100, 2)).toEqual([]);
  });
});

// #849: bin day is still on the wall at 7 PM in Chicago.
describe("an all-day event on the ambient week", () => {
  it("stays until its day ends in the board's zone", () => {
    const bins = { summary: "Bins", start: Date.UTC(2026, 11, 7), allDay: true } as CalendarEvent;
    const at7pm = Date.parse("2026-12-08T01:00:00Z");
    const week = ambientWeek([bins], at7pm, "America/Chicago");
    expect(week[0].events.map((e) => e.summary)).toEqual(["Bins"]);
  });
});
