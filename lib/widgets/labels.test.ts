import { describe, it, expect } from "vitest";
import { cardNames, instanceLabels, shownFirst } from "./labels";
import { newInstance, type WidgetInstance } from "../schema";

describe("instanceLabels (#297)", () => {
  it("uses the instance's title, else the type's label, numbering repeats", () => {
    const labels = instanceLabels([
      newInstance("notes", "n1"),
      { ...newInstance("notes", "n2"), title: "" },
      { ...newInstance("notes", "n3"), title: "Shopping" },
      newInstance("apps", "apps"),
      newInstance("feed", "f1"),
    ]);
    expect(labels).toEqual({
      n1: "Notes",
      n2: "Notes 2",
      n3: "Shopping",
      apps: "Applications",
      f1: "RSS feed",
    });
  });

  it("numbers the second and later of a shared label", () => {
    const labels = instanceLabels([
      { ...newInstance("notes", "a"), title: "Todo" },
      { ...newInstance("notes", "b"), title: "Todo" },
      { ...newInstance("countdown", "c"), title: "Todo" },
    ]);
    expect(labels).toEqual({ a: "Todo", b: "Todo 2", c: "Todo 3" });
  });

  it("calls a calendar by its name, which its card is headed with (#1224)", () => {
    const labels = instanceLabels([{ ...newInstance("calendar", "a"), name: "Family" }, { ...newInstance("calendar", "b"), name: "" }, newInstance("calendar", "c")]);
    expect(labels).toEqual({ a: "Family", b: "Calendar", c: "Calendar 2" });
  });

  // #484: numbering repeats of "Notes" gave the second one "Notes 2", the
  // title a third instance already had.
  it("skips a number another instance's title already has", () => {
    const labels = instanceLabels([
      { ...newInstance("notes", "a"), title: "Notes" },
      { ...newInstance("notes", "b"), title: "Notes" },
      { ...newInstance("notes", "c"), title: "Notes 2" },
      newInstance("notes", "d"),
    ]);
    expect(labels).toEqual({ a: "Notes", b: "Notes 3", c: "Notes 2", d: "Notes 4" });
    expect(new Set(Object.values(labels)).size).toBe(4);
  });

  it("skips a number an earlier numbered label already has", () => {
    const labels = instanceLabels([
      { ...newInstance("notes", "a"), title: "Notes 2" },
      { ...newInstance("notes", "b"), title: "Notes 2" },
      { ...newInstance("notes", "c"), title: "Notes 2 2" },
      { ...newInstance("notes", "d"), title: "Notes 2 2" },
    ]);
    expect(new Set(Object.values(labels)).size).toBe(4);
  });

  // #916: a dozen read "Integration 4" to "Integration 12".
  it("names an integration's tile for the integration, given their names", () => {
    const tiles = [
      { ...newInstance("integration", "t1"), integration: "sonarr" },
      { ...newInstance("integration", "t2"), integration: "sonarr-4k" },
      { ...newInstance("integration", "t3"), integration: "gone" },
      newInstance("integration", "t4"),
    ];
    expect(instanceLabels(tiles, { sonarr: "Sonarr", "sonarr-4k": "Sonarr 4K" })).toEqual({
      t1: "Sonarr",
      t2: "Sonarr 4K",
      t3: "Integration",
      t4: "Integration 2",
    });
    expect(instanceLabels(tiles).t1).toBe("Integration");
  });

  // "Weather" and "Weather 2" here, where the board said which.
  it("tells two of a type apart by what they show, and leaves a typed name as it is", () => {
    const of = <T extends WidgetInstance["type"]>(type: T, id: string, over: object = {}) => ({ ...newInstance(type, id), ...over }) as WidgetInstance;
    expect(instanceLabels([of("weather", "a"), of("weather", "b", { show: "days", days: 5 }), of("calendar", "c"), of("calendar", "d", { homeView: "month" })])).toEqual({
      a: "Weather, now",
      b: "Weather, 5 days",
      c: "Calendar",
      d: "Calendar, as a month",
    });
    expect(instanceLabels([of("weather", "a", { title: "Weather" }), of("weather", "b", { show: "days", days: 5 })])).toEqual({ a: "Weather", b: "Weather, 5 days" });
    expect(instanceLabels([of("status", "a", { title: "Uptime" }), of("status", "b", { title: "Uptime", view: "list" })])).toEqual({ a: "Uptime", b: "Uptime 2" });
  });

  // The cards a template made were "Plex 2" on the one board they're on.
  it("numbers the one that's on another board", () => {
    const plex = (id: string) => ({ ...newInstance("integration", id), integration: "plex" }) as WidgetInstance;
    const row = (id: string, hidden: boolean) => ({ id, type: "integration" as const, span: 8, hidden });
    const cards = [plex("home"), plex("media"), plex("spare")];
    expect(instanceLabels(shownFirst(cards, [row("home", true), row("media", false)]), { plex: "Plex" })).toEqual({ media: "Plex", home: "Plex 2", spare: "Plex 3" });
    expect(shownFirst(cards, []).map((w) => w.id)).toEqual(["home", "media", "spare"]);
  });
});

// #1220: members read "Header card" and "Calendar" over cards headed
// otherwise, and "Integration 2" for Plex.
describe("cardNames", () => {
  const none = { weather: true, holidays: true, tile: () => undefined, feed: () => undefined };

  it("calls a card what it's headed", () => {
    const names = cardNames(
      [
        newInstance("headerCard", "head"),
        newInstance("calendar", "next"),
        { ...newInstance("calendar", "month"), homeView: "month" },
        { ...newInstance("calendar", "family"), name: "Family" },
        newInstance("feed", "wire"),
        { ...newInstance("feed", "local"), title: "Local news" },
        newInstance("feed", "unread"),
        { ...newInstance("integration", "tile"), integration: "plex" },
        newInstance("notes", "notes"),
        newInstance("mediaFilms", "films"),
      ],
      { ...none, tile: (w) => (w.integration === "plex" ? "Plex" : undefined), feed: (w) => (w.id === "wire" ? " The Wire " : "") }
    );
    expect(names).toEqual({
      head: "Weather and clock",
      next: "Upcoming",
      month: "Calendar",
      family: "Family",
      wire: "The Wire",
      local: "Local news",
      unread: "Feed",
      tile: "Plex",
      notes: "Notes",
      films: "Films coming",
    });
  });

  it("calls the header card what's on it", () => {
    const head = (showClock: boolean, weather: boolean) => cardNames([{ ...newInstance("headerCard", "h"), showClock }], { ...none, weather }).h;
    expect([head(true, true), head(true, false), head(false, true), head(false, false)]).toEqual(["Weather and clock", "Clock", "Weather", "Status"]);
  });

  // #1479: My board's list had "Weather" and "Weather 2".
  it("tells cards of a name apart by what they show, where that differs", () => {
    const weather = (id: string, over: object = {}) => ({ ...newInstance("weather", id), ...over }) as WidgetInstance;
    const status = (id: string, view: "summary" | "list", title = "") => ({ ...newInstance("status", id), view, title }) as WidgetInstance;
    expect(cardNames([weather("a"), weather("b", { show: "days", days: 7 }), weather("c", { show: "hours" }), weather("d")], none)).toEqual({
      a: "Weather, now",
      b: "Weather, 7 days",
      c: "Weather, by the hour",
      d: "Weather, now 2",
    });
    expect(cardNames([status("a", "summary"), status("b", "list"), status("c", "list", "Uptime")], none)).toEqual({ a: "Status, in one line", b: "Status, as a list", c: "Uptime" });
    // One of a name, or two just alike, need no more than that.
    expect(cardNames([weather("a", { show: "days" })], none)).toEqual({ a: "Weather" });
    expect(cardNames([weather("a"), weather("b")], none)).toEqual({ a: "Weather", b: "Weather 2" });
  });

  // "Sonarr" and "Sonarr 2" were its figures and a list of what's coming, and
  // "Upcoming 2" the one with the episodes.
  it("tells an integration's list from its tile, and calendars by what they have that another hasn't", () => {
    const sonarr = (id: string, view: "glance" | "list") => ({ ...newInstance("integration", id), integration: "sonarr", view }) as WidgetInstance;
    const cal = (id: string, sources: string[], over: object = {}) => ({ ...newInstance("calendar", id), sources, ...over }) as WidgetInstance;
    const tile = () => "Sonarr";
    expect(cardNames([sonarr("a", "glance"), sonarr("b", "list")], { ...none, tile })).toEqual({ a: "Sonarr", b: "Sonarr, as a list" });
    expect(cardNames([sonarr("a", "list")], { ...none, tile })).toEqual({ a: "Sonarr" });
    expect(
      cardNames([cal("a", ["holidays", "notices"]), cal("b", ["holidays", "notices", "episodes", "movies"]), cal("c", ["holidays", "notices"], { homeView: "month" }), cal("d", ["holidays", "episodes", "movies"])], none)
    ).toEqual({ a: "Upcoming, with announcements", b: "Upcoming, with announcements, episodes and films", c: "Calendar", d: "Upcoming, with episodes and films" });
    expect(cardNames([cal("a", ["holidays"]), cal("b", ["holidays", "episodes"]), cal("c", ["holidays"])], none)).toEqual({ a: "Upcoming", b: "Upcoming, with episodes", c: "Upcoming 2" });
  });

  it("calls a card for the sky what's on it (#1229)", () => {
    const sky = (parts: ("sun" | "moon" | "holidays")[], holidays: boolean) => cardNames([{ ...newInstance("sky", "s"), parts }], { ...none, holidays }).s;
    expect([sky(["sun", "moon", "holidays"], true), sky(["sun", "moon", "holidays"], false), sky(["moon"], true)]).toEqual(["Sun, moon & holidays", "Sun & moon", "Moon"]);
  });

  it("tells apart two headed the same", () => {
    expect(cardNames([newInstance("calendar", "a"), newInstance("calendar", "b"), newInstance("integration", "c")], none)).toEqual({ a: "Upcoming", b: "Upcoming 2", c: "Integration" });
  });
});
