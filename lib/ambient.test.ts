import { describe, it, expect } from "vitest";
import {
  attentionNumber,
  AMBIENT_COMING_UP,
  AMBIENT_DAY_EVENTS,
  AMBIENT_FORMS,
  ageOf,
  ambientComingUp,
  ambientParts,
  ambientPlan,
  ambientWeek,
  apiNumbers,
  apiTexts,
  evenPages,
  inDays,
  inPages,
  nextTurn,
  panelColumns,
  columnEnds,
  groupColumns,
  panelName,
  panelPages,
  refitWeek,
  ringArcs,
  ringCounts,
  sensorNumbers,
  statNumbers,
  tileNumber,
  uniqueNames,
  weekAtMost,
  type WeekFit,
  type WeekSeen,
} from "./ambient";
import type { CalendarEvent } from "./calendar";
import { newInstance, type CalendarExtra, type WidgetInstance } from "./schema";
import { WIDGET_DEFS } from "./widgets/defs";
import { instanceLabels } from "./widgets/labels";

// A kiosk's ambient view (#649, #847), built from the board's own parts.

// A checked app a visitor sees, for a plan's status.
const CHECKED = [{ id: "plex", group: "media", tags: [] }];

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
      // The header card has every app's.
      statusCards: null,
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
    const plan = ambientPlan(rows, instances, labels, { weather: true, status: [] });
    expect(plan.shows.map((s) => s.label)).toEqual(["Header card", "Calendar", "Local news", "House rules", "Integration", "Power", "Favorites"]);
    expect(plan.shows[0].how).toBe("The clock, large, with the weather beside it.");
    expect(plan.shows[2].how).toBe("Its headlines, large, a page at a time.");
    const out = Object.fromEntries(plan.leavesOut.map((o) => [o.id, o.why]));
    expect(Object.keys(out)).toEqual(["greeting", "unset", "blank", "mine", "apps", "bookmarks", "status"]);
    expect(out.unset).toBe("It has no calendar address yet.");
    expect(out.blank).toBe("The note is empty.");
    // A kiosk is signed out.
    expect(out.mine).toMatch(/^Only admins see it/);
    expect(out.apps).toMatch(/favorites pinned on the tablet stand in/);
    expect(out.status).toBe("Status checks are off, or no app is checked.");
    // Every row is in one list or the other.
    expect(plan.shows.length + plan.leavesOut.length).toBe(rows.length);
    // Without another calendar on the board to show them, one with no address
    // has what it's set to show beside its events (#1294).
    const alone = (sources: CalendarExtra[], holidays?: boolean) =>
      ambientPlan([{ id: "unset", type: "calendar", hidden: false }], [{ ...newInstance("calendar", "unset"), sources }], labels, { weather: true, status: [], holidays }).shows[0]?.how;
    expect(alone(["holidays", "notices"], true)).toBe("While there are any, public holidays and announcements on the week's seven days. Later ones are listed under Coming up. It has no calendar address yet.");
    expect(alone(["holidays", "notices", "movies"])).toMatch(/^While there are any, announcements and films on/);
    expect(alone(["holidays"])).toBeUndefined();
    // Its header card says the clock is drawn.
    expect(plan.clockUnsaid).toBe(false);
  });

  // #892: the settings said "Integration", where the view says "Sonarr".
  it("names an integration's tile after its service, where it's told the names", () => {
    const plan = ambientPlan(rows, instances, labels, { weather: true, status: [] }, { sonarr: "Sonarr 4K", radarr: "Radarr" });
    expect(plan.shows.map((s) => s.label)).toContain("Sonarr 4K");
    expect(plan.shows.map((s) => s.label)).not.toContain("Integration");
    expect(plan.leavesOut.find((o) => o.id === "mine")?.label).toBe("Radarr");
  });

  // #1419: a board without the UPS's card says nothing of a cut, and nothing
  // said that it was the card.
  it("says of a UPS's tile that a power cut is under the clock", () => {
    const tiles = ["ups", "tv"].map((id) => ({ ...newInstance("integration", `${id}-card`), integration: id, visibility: "public" as const }));
    const plan = ambientPlan(tiles.map((w) => ({ id: w.id, type: "integration", hidden: false })), tiles, instanceLabels(tiles), { weather: true, status: [], cuts: ["ups"] }, { ups: "PeaNUT", tv: "Sonarr" });
    expect(plan.shows.map((s) => [s.label, s.how])).toEqual([
      ["PeaNUT", "Its headline as a large number, and a power cut in red under the clock."],
      ["Sonarr", "Its headline as a large number."],
    ]);
  });

  // #1165: a tile for members isn't on a kiosk either, and says so.
  it("leaves out a members' tile, saying who sees it", () => {
    const media: WidgetInstance[] = [{ ...newInstance("integration", "media"), integration: "plex", visibility: "members" as const }];
    const plan = ambientPlan([{ id: "media", type: "integration", hidden: false }], media, instanceLabels(media), { weather: true, status: [] });
    // Its try-out: admins see it too, and Everyone shows a kiosk less.
    expect(plan.leavesOut[0].why).toBe("Only those signed in see it, and a kiosk is signed out. Set it to Everyone to show its counts there.");
    // Nor any other card that's set for some (#1235).
    const notes: WidgetInstance[] = [{ ...newInstance("notes", "rules"), content: "Shoes off", visibility: "admin" as const }];
    expect(ambientPlan([{ id: "rules", type: "notes", hidden: false }], notes, instanceLabels(notes), { weather: true, status: [] })).toMatchObject({
      shows: [],
      leavesOut: [{ why: "Only admins see it, and a kiosk is signed out. Set it to Everyone to show it there." }],
    });
  });

  // #1183: one for everyone takes Counts and states to see.
  it("leaves out a service's tile when visitors don't have its counts", () => {
    const media: WidgetInstance[] = [{ ...newInstance("integration", "media"), integration: "plex", visibility: "public" as const }];
    const why = (counts?: boolean) => ambientPlan([{ id: "media", type: "integration", hidden: false }], media, instanceLabels(media), { weather: true, status: [], counts }).leavesOut.map((o) => o.why);
    expect(why(false)).toEqual(["Visitors don't have Counts and states, under Permissions, and a kiosk is signed out."]);
    expect([why(true), why()]).toEqual([[], []]);
  });

  // #1490: nothing stood in for the integrations there.
  it("counts a Needs a look card's integrations, where it's for everyone", () => {
    const plan = (visibility: "admin" | "public") => ambientPlan([{ id: "a", type: "attention", hidden: false }], [{ ...newInstance("attention", "a"), visibility }], {}, { weather: true, status: [] });
    expect(plan("admin").leavesOut[0].why).toBe("Only admins see it, and a kiosk is signed out. Set it to Everyone to show it there.");
    expect(plan("public").shows[0].how).toMatch(/^How many integrations need a look/);
    const line = (level: "down" | "warn", name: string) => ({ level, name, says: "x" });
    expect(attentionNumber("", { lines: [line("down", "Sonarr"), line("warn", "NAS")], beyond: 0, of: 9 })).toEqual([{ name: "Needs a look", value: "2", unit: "of 9", detail: "Sonarr, NAS", tone: "critical" }]);
    expect(attentionNumber("Trouble", { lines: [line("warn", "NAS")], beyond: 0, of: 9 })).toMatchObject([{ name: "Trouble", value: "1", tone: "warn" }]);
    expect(attentionNumber("", { lines: [], beyond: 0, of: 9 })).toEqual([{ name: "Needs a look", value: "0", detail: "All 9 integrations are fine" }]);
    expect(attentionNumber("", { lines: [], beyond: 0, of: 0 })).toEqual([]);
  });

  // #1233: as a tile is, one for members (as it's added) isn't on a kiosk.
  it("draws a card of sensors that's for everyone, once some are picked", () => {
    const rows = [{ id: "house", type: "sensors" as const, hidden: false }];
    const plan = (more: object, counts?: boolean) => ambientPlan(rows, [{ ...newInstance("sensors", "house"), ...more }], {}, { weather: true, status: [], counts });
    const picked = { integration: "ha", entities: [{ id: "sensor.hall", name: "" }] };
    expect(plan({ ...picked, visibility: "public" }).shows.map((s) => s.how)).toEqual(["Each state as a large number or word."]);
    expect(plan(picked).leavesOut[0].why).toBe("Only admins see it, and a kiosk is signed out. Set it to Everyone to show it there.");
    expect(plan({ ...picked, visibility: "public" }, false).leavesOut[0].why).toMatch(/^Visitors don't have Counts and states/);
    expect(plan({ visibility: "public" }).shows).toEqual([]);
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
      { weather: true, status: CHECKED },
      { sonarr: "Sonarr 4K" }
    );
    expect(plan.shows.map((s) => s.label)).toEqual(["Sonarr 4K", "Sonarr 4K (2)", "Sonarr 4K (3)"]);
  });

  // #1202: a kiosk is signed out, and the Media page may not be for visitors.
  it("says why a card of the Media page's isn't drawn", () => {
    const films = [newInstance("mediaFilms", "films")];
    const plan = (audience?: "off" | "unfed" | "members" | "everyone") =>
      ambientPlan([{ id: "films", type: "mediaFilms" }], films, instanceLabels(films), {
        weather: true,
        status: CHECKED,
        ...(audience ? { media: { mediaAdded: "off", mediaEpisodes: "off", mediaFilms: audience } } : {}),
      });
    expect(plan("everyone").shows.map((s) => s.label)).toEqual(["Films coming"]);
    expect(plan("members").leavesOut[0].why).toMatch(/signed in/);
    expect(plan("unfed").leavesOut[0].why).toMatch(/feeds it/);
    expect(plan("off").leavesOut[0].why).toMatch(/page is off/);
    expect(plan().shows).toEqual([]);
  });

  it("passes over what the board hides", () => {
    const plan = ambientPlan(
      rows.map((r) => ({ ...r, hidden: r.id !== "rules" })),
      instances,
      labels,
      { weather: true, status: CHECKED }
    );
    // What a note becomes is said (#905: "A card of its own." said
    // nothing), and so is the clock, which no card left on the board does.
    expect(plan).toEqual({ shows: [{ id: "rules", label: "House rules", how: "Its words, large, in a panel of their own." }], leavesOut: [], clockUnsaid: true });
  });

  // #905: a board with only a calendar listed it, and nothing of the clock
  // that takes the top of its screen.
  it("says why a card for the sky and the days isn't drawn", () => {
    const sky = (parts: ("sun" | "holidays")[]) => {
      const w = { ...newInstance("sky", "sky"), parts };
      const plan = ambientPlan([{ id: "sky", type: "sky" }], [w], instanceLabels([w]), { weather: true, status: [], holidays: false });
      return [...plan.shows.map((x) => `${x.label}: ${x.how}`), ...plan.leavesOut.map((x) => `${x.label}: ${x.why}`)];
    };
    expect(sky(["sun", "holidays"])).toEqual(["Sun & holidays: Sunrise and sunset, the moon and the next holidays, large, in a panel of their own."]);
    expect(sky(["holidays"])).toEqual(["Holidays: No country is chosen for its holidays, on General."]);
    // Beside a calendar that shows the holidays, only the rest of it.
    const both = [newInstance("sky", "sky"), { ...newInstance("calendar", "cal"), url: "https://cal.test/a.ics" }];
    const rows = [{ id: "sky", type: "sky" as const }, { id: "cal", type: "calendar" as const }];
    expect(ambientPlan(rows, both, instanceLabels(both), { weather: true, status: [], holidays: true }).shows[0].how).toBe(
      "Sunrise and sunset and the moon, large, in a panel of their own, with the holidays while the board's calendar has none coming up."
    );
    expect(sky([])).toEqual(["Sun, moon & holidays: Nothing on it is switched on."]);
  });

  it("says the clock is always drawn where no card on the board does", () => {
    const of = (types: WidgetInstance["type"][], site = { weather: true, status: CHECKED }) => {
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
    expect(of(["weather"], { weather: false, status: [] })).toBe(true);
  });

  // #1227: a card can be about apps a kiosk, signed out, doesn't see.
  it("draws a status card about an app a visitor sees, and says why not of another", () => {
    const plan = (group: string, status = CHECKED) => {
      const card = { ...newInstance("status", "s"), filter: { group, tag: "", apps: [] } };
      return ambientPlan([{ id: "s", type: "status" }], [card], instanceLabels([card]), { weather: true, status });
    };
    expect(plan("").shows).toHaveLength(1);
    expect(plan("media").shows).toHaveLength(1);
    expect(plan("infra").leavesOut[0].why).toMatch(/Visitors don't see/);
    expect(plan("", []).leavesOut[0].why).toMatch(/checks are off/);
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
    expect(days.map((d) => d.events)).toEqual([[], [], [{ summary: "Conference", time: "12 PM" }], [{ summary: "Conference", time: "" }], [{ summary: "Conference", time: "until 4 PM" }], [], []]);
    // Over at midnight, it takes its last day.
    const whole = ambientWeek([at("2026-12-07T18:00:00Z", "Conference", "2026-12-09T06:00:00Z")], NOW, TZ);
    expect(whole.map((d) => d.events.map((e) => e.time))).toEqual([[], [], ["12 PM"], [""], [], [], []]);
  });

  it("keeps a short one that began last night under today while it's on", () => {
    // 10 PM on Friday to 11 AM today.
    const days = ambientWeek([at("2026-12-05T04:00:00Z", "Night shift", "2026-12-05T17:00:00Z")], NOW, TZ);
    // It says when it ends, not "All day" (review of #847).
    expect(days[0].events).toEqual([{ summary: "Night shift", time: "until 11 AM" }]);
    expect(days[1].events).toEqual([]);
  });

  // #1224: it was the site's today, over by a tablet's further east.
  it("has an announcement that's on until it's taken down on today alone, wherever the tablet is", () => {
    const undated = { summary: "Slow uploads", start: Date.parse("2026-12-05T00:00:00Z"), allDay: true, untilRemoved: true };
    const since = { summary: "Water off", start: Date.parse("2026-11-20T09:00:00Z"), allDay: false, untilRemoved: true };
    const ahead = { summary: "Moving host", start: Date.parse("2026-12-08T16:00:00Z"), allDay: false, untilRemoved: true };
    for (const zone of [TZ, "Pacific/Auckland", "Pacific/Honolulu"]) {
      const days = ambientWeek([undated, since, ahead], NOW, zone);
      expect(days[0].events).toEqual([{ summary: "Water off", time: "" }, { summary: "Slow uploads", time: "" }]);
      expect(days.slice(1).flatMap((d) => d.events).map((e) => e.summary)).toEqual(["Moving host"]);
    }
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

  // #1224: a calendar set to show the countdowns has the board's own too.
  it("has a countdown its calendar shows as well once, on the week where it's in it", () => {
    const events = [allDay("2026-12-12", "2026-12-13", "Domain renewal"), allDay("2026-12-12", "2026-12-13", "Party")];
    expect(ambientComingUp(events, countdowns, NOW, TZ).map((c) => c.label)).toEqual(["Recycling", "Domain renewal", "Party"]);
    expect(ambientComingUp([...events, allDay("2026-12-05", "2026-12-06", "Recycling")], countdowns, NOW, TZ).map((c) => c.label)).toEqual(["Domain renewal", "Party"]);
  });

  it("says what something is, on the week and in Coming up", () => {
    const film = (day: string, detail: string) => ({ summary: "Paper Harbour", start: Date.parse(`${day}T00:00:00Z`), allDay: true, detail });
    const events = [film("2026-12-06", "digital release"), film("2027-01-21", "physical release")];
    expect(ambientWeek(events, NOW, TZ)[1].events).toEqual([{ summary: "Paper Harbour", time: "", detail: "digital release" }]);
    expect(ambientComingUp(events, [], NOW, TZ)).toEqual([{ label: "Paper Harbour", days: 47, date: "Thu, Jan 21", detail: "physical release" }]);
  });

  // A Sonarr's month of episodes, say: a trip further off was gone.
  it("keeps every countdown, however much the calendar holds", () => {
    const busy = Array.from({ length: AMBIENT_COMING_UP + 10 }, (_, i) => at(new Date(Date.UTC(2026, 11, 13, i)).toISOString(), `Event ${i}`));
    const list = ambientComingUp(busy, [...countdowns, { label: "Trip to Rome", date: "2027-01-20" }], NOW, TZ);
    expect(list).toHaveLength(AMBIENT_COMING_UP);
    expect(list.at(-1)?.label).toBe("Trip to Rome");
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
  // #1233
  it("says each sensor's state, and when it's from while it can't be read", () => {
    const clock = { now: NOW, timeZone: TZ };
    const rows = [{ name: "Hall", says: { value: "21.3", unit: "°C" } }, { name: "Front door", says: { value: "Locked" } }, { name: "Bins", says: { at: Date.parse("2026-12-05T18:00:00Z") } }];
    expect(sensorNumbers("House", { rows }, clock)).toEqual([
      { name: "Hall", value: "21.3", unit: "°C" },
      { name: "Front door", value: "Locked" },
      { name: "Bins", value: "12:00 PM" },
    ]);
    expect(sensorNumbers("House", { rows: rows.slice(1, 2), note: { says: "Can’t be read right now", from: NOW - 5 * 60_000 } }, clock)).toEqual([{ name: "Front door", value: "Locked", detail: "From 9:55 AM" }]);
    // With none known, once for the card.
    expect(sensorNumbers(" ", { rows, note: { says: "Can’t be read right now" } }, clock)).toEqual([expect.objectContaining({ name: "Home Assistant" })]);
  });

  it("doesn't repeat a headline of one, said in the singular", () => {
    expect(tileNumber({ label: "Plex", center: "1", caption: "streams", lines: ["1 stream active", "Direct play"] }).detail).toBe("Direct play");
    // With no line but what its ring's arc is.
    expect(tileNumber({ label: "Plex", center: "3", caption: "streams", lines: [], arc: "1 of 3 transcoding" }).detail).toBe("1 of 3 transcoding");
  });

  it("takes an integration tile's headline, caption and a line that says more", () => {
    expect(tileNumber({ label: "Portainer", center: "5", caption: "running", lines: ["2 stopped", "1 unhealthy"] })).toEqual({
      name: "Portainer",
      value: "5",
      unit: "running",
      detail: "2 stopped",
    });
    expect(tileNumber({ label: "Sonarr 4K", center: "!", caption: "out of reach", alert: true, lines: ["CtrlCenter can’t reach it"] })).toEqual({
      name: "Sonarr 4K",
      value: "!",
      unit: "out of reach",
      detail: "CtrlCenter can’t reach it",
      tone: "critical",
    });
  });

  // #1138: "5 guests running" large, "5 problems" in grey, nothing red.
  it("says what's wrong in red beside a headline that's fine, and before what it counts", () => {
    const proxmox = { label: "Proxmox VE", center: "5", caption: "guests running", alert: true, calm: true, lines: ["5 problems", "2 of 3 nodes online"], wrong: "5 problems" };
    expect(tileNumber(proxmox)).toEqual({ name: "Proxmox VE", value: "5", unit: "guests running", detail: "5 problems", detailTone: "critical" });
    const unifi = { label: "UniFi", center: "20", caption: "clients", alert: true, calm: true, lines: ["Internet up", "1 device down"], counts: "15 wifi · 5 wired", wrong: "1 device down" };
    expect(tileNumber(unifi)).toMatchObject({ detail: "1 device down", detailTone: "critical" });
    expect(tileNumber({ ...unifi, alert: false, calm: undefined, wrong: undefined })).toEqual({ name: "UniFi", value: "20", unit: "clients", detail: "15 wifi · 5 wired" });
    // Red on the board, where a visitor isn't told by what.
    const sonarr = { label: "Sonarr", center: "20", caption: "this week", alert: true, calm: true, lines: ["6 upcoming"], counts: "grabbed or imported" };
    // As its tile has it for whoever isn't an admin (#1535).
    expect(tileNumber({ ...sonarr, needs: "Needs an admin" })).toMatchObject({ detail: "Needs an admin" });
    expect(tileNumber(sonarr)).toMatchObject({
      detail: "Something needs fixing",
      detailTone: "critical",
    });
    // The headline itself red: once is enough.
    const npm = tileNumber({ label: "Proxy", center: "5", caption: "proxy hosts", alert: true, lines: ["Certificates valid", "1 host offline"], wrong: "1 host offline" });
    expect(npm).toMatchObject({ detail: "1 host offline", tone: "critical" });
    expect(npm.detailTone).toBeUndefined();
  });

  // #1419: a battery at 12% stood in white over what was wrong, and the wall
  // said the power was out where that panel's turn came.
  it("draws a low battery in its color, and passes on what can't wait for its turn", () => {
    const ups = { label: "PeaNUT", center: "12%", caption: "battery", lines: ["Load 8%"], low: true };
    expect(tileNumber(ups)).toMatchObject({ value: "12%", tone: "warn" });
    expect(tileNumber({ ...ups, alert: true, calm: true, wrong: "1 UPS is on battery", outages: ["On battery power: 12% full"] })).toMatchObject({
      tone: "critical",
      detail: "1 UPS is on battery",
      outages: ["On battery power: 12% full"],
    });
    expect(tileNumber({ ...ups, low: undefined, alert: true, calm: true }).tone).toBeUndefined();
  });

  // #883: Sonarr's read "20 this week" beside "20 grabbed or imported".
  it("doesn't say a tile's headline twice", () => {
    // What the headline counts, where the tile says, without the figure.
    expect(tileNumber({ label: "Sonarr", center: "20", caption: "this week", lines: ["12 imported · 8 grabbed", "6 upcoming"], counts: "grabbed or imported" })).toEqual({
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
      // And how many more there are (#1416): four of nine looked like all.
      [...rows.slice(0, 4).map((r) => ({ name: "Health", value: r.value, detail: r.label })), { name: "Health", value: "2", unit: "more" }]
    );
    // One more has the room of the word for it.
    expect(apiNumbers("Health", { view: { display: "kv", rows: rows.slice(0, 5) }, error: null }).map((n) => n.value)).toEqual(["0", "1", "2", "3", "4"]);
    // Those the card itself has no row for are among them.
    expect(apiNumbers("Health", { view: { display: "list", rows, more: 30 }, error: null }).at(-1)).toEqual({ name: "Health", value: "32", unit: "more" });
    const names = ["Ubuntu", "Debian", "Fedora", "Arch"].map((label) => ({ label, value: "" }));
    expect(apiNumbers("Downloads", { view: { display: "list", rows: names }, error: null })).toEqual([
      { name: "Downloads", value: "4", detail: "Ubuntu, Debian, Fedora…" },
    ]);
    // Those the card has no row for are counted too (#1416): 30 read 10.
    expect(apiNumbers("Downloads", { view: { display: "list", rows: names, more: 26 }, error: null })[0].value).toBe("30");
    // A long name is short there, among others.
    const long = "x".repeat(300);
    expect(apiNumbers("Last", { view: { display: "list", rows: [{ label: long, value: "" }, { label: "b", value: "" }] }, error: null })[0].detail).toBe(`${"x".repeat(79)}…, b`);
    expect(apiNumbers("Downloads", { view: { display: "list", rows: [] }, error: null })).toEqual([{ name: "Downloads", value: "0", detail: "Nothing to list" }]);
  });

  // #1416: a job's last message was a large number cut to five words, over an
  // empty screen, and nine of them four, with no word of the rest.
  it("takes an API card's texts apart from its numbers, whole", () => {
    const text = "The boiler was serviced on Tuesday. ".repeat(8).trim();
    const stat = { view: { display: "stat" as const, label: "Note", value: text, unit: "", tone: "ok" as const }, error: null };
    expect(apiTexts(stat)).toEqual({ items: [{ text, label: "Note" }] });
    expect(apiNumbers("Boiler", stat)).toEqual([]);
    expect(apiTexts({ ...stat, view: { ...stat.view, label: "", unit: "today" } })).toEqual({ items: [{ text: `${text} today` }] });

    // Of a card's fields, each is what it is.
    const fields = { view: { display: "kv" as const, rows: [{ label: "State", value: "Running" }, { label: "Last message", value: text }] }, error: null };
    expect(apiTexts(fields)).toEqual({ items: [{ text, label: "Last message" }] });
    expect(apiNumbers("Boiler", fields)).toEqual([{ name: "Boiler", value: "Running", detail: "State" }]);

    // A list is one thing: all of it is read where one of it is a text.
    const rows = [{ label: "Photos", value: text }, { label: "Music", value: "Done" }, { label: "Mail", value: "" }];
    const list = { view: { display: "list" as const, rows, more: 6 }, error: null };
    expect(apiTexts(list)).toEqual({ items: [{ text, label: "Photos" }, { text: "Done", label: "Music" }, { text: "—", label: "Mail" }], more: 6 });
    expect(apiNumbers("Jobs", list)).toEqual([]);

    // A figure, a word, and a day with its year and time stay large.
    for (const value of ["412", "Running", "Dec 30, 2025, 10:23 PM"]) expect(apiTexts({ ...stat, view: { ...stat.view, value } })).toBeNull();
    expect(apiTexts({ view: { display: "list", rows: [{ label: text, value: "" }] }, error: null })).toBeNull();
    expect(apiTexts({ view: null, error: "Unavailable" })).toBeNull();
  });

  it("says when an API card or the system stats can't be read", () => {
    expect(apiNumbers("", { view: null, error: "Unavailable" })).toEqual([{ name: "API", value: "!", detail: "Can't read it", tone: "warn" }]);
    expect(statNumbers("This server", null, "metric")).toEqual([{ name: "This server", value: "!", detail: "Can't read it", tone: "warn" }]);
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
      }, "metric")
    ).toEqual([
      // Each with what it's a share of (#905: the CPU alone said its
      // card's title there).
      { name: "CPU", value: "37", unit: "%", detail: "in use" },
      { name: "Memory", value: "25", unit: "%", detail: "4.0 GiB of 16 GiB" },
      { name: "Data", value: "25", unit: "%", detail: "50 GiB of 200 GiB" },
    ]);
    // And the rest of its rows, where it has them (#1234).
    const more = { load: { one: 0.5, five: 1, fifteen: 2, host: true }, temperature: { celsius: 51.6 }, network: { inPerSecond: 1.5 * 1024 ** 2, outPerSecond: 0, host: true } };
    const numbers = (seconds: number, units: "metric" | "imperial" = "metric") => statNumbers("", { source: "host", cpu: null, memory: null, disks: [], ...more, uptime: { seconds, host: true } }, units);
    expect(numbers(3 * 86_400 + 5)).toEqual([
      { name: "Load", value: "0.50", detail: "over the last minute" },
      { name: "CPU temperature", value: "52", unit: "°C" },
      { name: "Network in", value: "1.5", unit: "MiB/s" },
      { name: "Network out", value: "0", unit: "B/s" },
      { name: "Uptime", value: "3", unit: "days" },
    ]);
    expect([numbers(3700), numbers(59)].map((n) => `${n.at(-1)!.value} ${n.at(-1)!.unit}`)).toEqual(["1 hour", "0 minutes"]);
    // Being measured, its place is kept.
    expect(statNumbers("", { source: "host", cpu: null, memory: null, disks: [], network: { measuring: true, host: true } }, "metric")).toEqual([
      { name: "Network in", value: "…" },
      { name: "Network out", value: "…" },
    ]);
    // In the site's units, as the sensors beside it.
    expect(numbers(59, "imperial")[1]).toEqual({ name: "CPU temperature", value: "125", unit: "°F" });
    // Not how many cores: a signed-out kiosk isn't told the server's size.
    const cpu = (cores: number) => statNumbers("This server", { source: "container", cpu: { percent: 5, cores }, memory: null, disks: [] }, "metric")[0].detail;
    expect(cpu(1.5)).toBe("in use");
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

  it("gives a list's two groups columns of their own (#1229)", () => {
    // The sun and the moon, and three holidays: a column each, or of three
    // columns, two for the holidays.
    expect(groupColumns(2, 3, 2)).toEqual([1]);
    expect(groupColumns(2, 3, 3)).toEqual([1, 2]);
    expect(groupColumns(2, 3, 4)).toEqual([1, 2, 3]);
    // Two pages of two: a page each.
    expect(groupColumns(2, 3, 4, 2)).toEqual([2, 1, 3]);
    expect(groupColumns(4, 1, 3)).toEqual([2, 1]);
    expect(columnEnds(3, 1)).toEqual([3]);
    expect(columnEnds(3, 2)).toEqual([2, 3]);
    expect(columnEnds(5, 2)).toEqual([3, 5]);
    expect(columnEnds(2, 3)).toEqual([1, 2]);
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
