import { describe, it, expect } from "vitest";
import { configSchema, newInstance, type Board, type WidgetInstance } from "@/lib/schema";
import { NO_MEDIA_CARDS } from "@/lib/media-access";
import type { ResolvedSets } from "@/lib/permissions";
import type { Audience } from "@/lib/schema/audience";
import type { Openers } from "@/lib/visibility";
import { WIDTHS, boardRows, boardsNow, landing, listShows, rowLine, shownElsewhere, statusShows, typeLabel, visibilityOf, weatherAhead, widthLabel, withHeading, withPlace, withShown, withSpan, forWhom, keptBack, reaches, visitorsHome } from "./boardView";

// A board as the Boards & widgets page lists it (#588).
const config = configSchema.parse({});
const widgets = [...config.widgets, { ...newInstance("notes", "rules"), title: "House rules" }];
const board = (id: string, sections: Board["layout"]["sections"], name = ""): Board => ({ ...config.boards[0], id, name, layout: { sections } });
const home = board("home", [
  { widget: "greeting", span: 16, hidden: false },
  { widget: "clock", span: 8, hidden: true },
  { widget: "favorites", span: 24, hidden: false },
  { widget: "apps", span: 24, hidden: false },
]);
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("boardRows", () => {
  it("lists what the board shows in page order, then what it hides, then what it never placed", () => {
    const rows = boardRows(home, widgets);
    expect(ids(rows).slice(0, 4)).toEqual(["greeting", "favorites", "apps", "clock"]);
    expect(rows.slice(0, 3).every((r) => !r.hidden)).toBe(true);
    // Every widget of the site has a row, the unplaced ones hidden.
    expect(new Set(ids(rows))).toEqual(new Set(widgets.map((w) => w.id)));
    expect(rows.find((r) => r.id === "rules")?.hidden).toBe(true);
  });
});

describe("withShown", () => {
  it("flips a placed widget where it sits", () => {
    const next = withShown(home.layout.sections, "clock", "clock", true);
    expect(next.map((r) => [r.widget, r.hidden])).toEqual([
      ["greeting", false],
      ["clock", false],
      ["favorites", false],
      ["apps", false],
    ]);
  });

  it("puts one the board never placed at the end, at its type's usual width", () => {
    const next = withShown(home.layout.sections, "rules", "notes", true);
    expect(next.at(-1)).toEqual({ widget: "rules", span: 8, hidden: false });
    expect(next).toHaveLength(5);
  });
});

// A card's Look offers it beside the heading's sizes (#831).
describe("withHeading", () => {
  it("hides one widget's heading, and keeps nothing once it's shown again", () => {
    const hidden = withHeading(home.layout.sections, "apps", false);
    expect(hidden.find((r) => r.widget === "apps")).toEqual({ widget: "apps", span: 24, hidden: false, hideLabel: true });
    expect(hidden.filter((r) => r.widget !== "apps")).toEqual(home.layout.sections.filter((r) => r.widget !== "apps"));
    expect(withHeading(hidden, "apps", true)).toEqual(home.layout.sections);
  });
});

describe("withSpan", () => {
  it("changes the width and nothing else", () => {
    const next = withSpan(home.layout.sections, "apps", "apps", 12);
    expect(next.find((r) => r.widget === "apps")).toEqual({ widget: "apps", span: 12, hidden: false });
    expect(next.filter((r) => r.widget !== "apps")).toEqual(home.layout.sections.filter((r) => r.widget !== "apps"));
  });

  it("remembers a width for a widget the board doesn't show yet, without showing it", () => {
    expect(withSpan(home.layout.sections, "rules", "notes", 24).at(-1)).toEqual({ widget: "rules", span: 24, hidden: true });
  });
});

describe("withPlace", () => {
  const shown = ["greeting", "favorites", "apps"].map((id) => ({ id }));
  const order = (rows: Board["layout"]["sections"]) => rows.map((r) => r.widget);

  it("moves a widget among the shown ones, the hidden rows after them", () => {
    expect(order(withPlace(home.layout.sections, shown, "apps", 0))).toEqual(["apps", "greeting", "favorites", "clock"]);
    expect(order(withPlace(home.layout.sections, shown, "greeting", 2))).toEqual(["favorites", "apps", "greeting", "clock"]);
  });

  // #1374: taken in from a save's answer, it went to the end of the board.
  it("leaves a widget this page doesn't have where it is", () => {
    const [greeting, clock, favorites, apps] = home.layout.sections;
    const made = { widget: "made-since", span: 8, hidden: false };
    const rows = [greeting, made, clock, favorites, apps];
    expect(order(withPlace(rows, shown, "apps", 0))).toEqual(["apps", "greeting", "made-since", "favorites", "clock"]);
    expect(order(withPlace(rows, shown, "greeting", 2))).toEqual(["made-since", "favorites", "apps", "greeting", "clock"]);
  });

  it("leaves the rows alone for a move that goes nowhere", () => {
    expect(withPlace(home.layout.sections, shown, "apps", 2)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "apps", 3)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "greeting", -1)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "clock", 0)).toBe(home.layout.sections);
  });

  it("keeps a section's widgets together, and steps any other over it (#829)", () => {
    // a [b c d] e
    const list = [{}, { area: "s" }, { area: "s" }, { area: "s" }, {}];
    expect([1, 2, 3, 4].map((to) => landing(list, 0, to))).toEqual([3, 3, 3, 4]);
    expect([3, 2, 1, 0].map((to) => landing(list, 4, to))).toEqual([1, 1, 1, 0]);
    // One in it stops at its ends.
    expect([0, 1, 3, 4].map((to) => landing(list, 2, to))).toEqual([1, 1, 3, 3]);
    const rows = home.layout.sections.map((r) => (r.widget === "favorites" || r.widget === "apps" ? { ...r, area: "s" } : r));
    const placed = boardRows({ ...home, layout: { sections: rows, areas: [{ id: "s", title: "Start here" }] } }, widgets).filter((w) => !w.hidden);
    expect(order(withPlace(rows, placed, "greeting", 1))).toEqual(["favorites", "apps", "greeting", "clock"]);
    expect(withPlace(rows, placed, "favorites", 0)).toBe(rows);
    expect(order(withPlace(rows, placed, "favorites", 2))).toEqual(["greeting", "apps", "favorites", "clock"]);
  });
});

describe("the words for a row", () => {
  const media = board("media", [{ widget: "apps", span: 12, hidden: false }], "Media");
  const rows = boardRows(home, widgets);
  const row = (id: string) => rows.find((r) => r.id === id)!;

  it("names the offered widths, and counts columns for any other", () => {
    expect(WIDTHS.map((w) => widthLabel(w.span))).toEqual(["A quarter", "A third", "Half", "Two thirds", "Full"]);
    expect(widthLabel(10)).toBe("10 of 24 columns");
  });

  it("says how a shown widget sits, and where else it is", () => {
    expect(rowLine(row("greeting"), "Greeting")).toBe("Two thirds width");
    expect(rowLine(row("apps"), "Applications", shownElsewhere("apps", [home, media], "home"))).toBe("Full width · also on Media");
    // Left out on phones alone (#828).
    expect(rowLine(row("greeting"), "Greeting", [], undefined, null, true)).toBe("Two thirds width · not on phones");
    // And its section (#829).
    expect(rowLine(row("apps"), "Applications", ["Media"], undefined, null, false, "Start here")).toBe("Full width · in Start here · also on Media");
  });

  // #1165's try-out: "Plex 2" and "Plex 3" read the same until opened.
  it("says who an integration or API tile is for, and nothing of it for other kinds", () => {
    const tile = { ...row("rules"), type: "integration" as const, hidden: false };
    expect(rowLine(tile, "Plex 2", [], "members")).toBe("Integration · for members · a third width");
    expect(rowLine({ ...tile, hidden: true }, "Plex 2", ["Media"], "public")).toBe("Integration · for everyone · on Media");
    // Admins only, the default, too: unsaid, it read as everyone's (#1491).
    expect(rowLine(tile, "Plex 3", [], "admin")).toBe("Integration · for admins · a third width");
    // #1491: on the board by its switch, and not there to see.
    expect(rowLine(tile, "Plex 3", [], "admin", null, false, undefined, true)).toBe("Integration · nothing to show yet · for admins · a third width");
    // #1232: and that it's a list, or would be with room for one.
    const list = { ...newInstance("integration", "p"), view: "list" as const };
    expect([8, 6].map((span) => listShows(list, { ...tile, span }))).toEqual(["list", "too narrow for its list"]);
    expect([listShows(newInstance("integration", "p"), tile), listShows(newInstance("status", "s"), tile), listShows(undefined, tile)]).toEqual([null, null, null]);
    expect(visibilityOf({ ...newInstance("integration", "p"), visibility: "public" })).toBe("public");
    expect(visibilityOf({ ...newInstance("api", "a"), visibility: "admin" })).toBe("admin");
    expect(visibilityOf({ ...newInstance("attention", "l"), visibility: "members" })).toBe("members");
    expect(visibilityOf(newInstance("notes", "n"))).toBeUndefined();
    // #1235: any card can be set to fewer, and is said to be where it is.
    expect((["admin", "members", "public"] as const).map((visibility) => visibilityOf({ ...newInstance("notes", "n"), visibility }))).toEqual(["admin", "members", undefined]);
    expect((["admin", "members", "public"] as const).map((visibility) => forWhom({ type: "notes", visibility }))).toEqual(["for admins", "for members", null]);
    expect([forWhom(newInstance("integration", "p")), forWhom({ type: "integration", visibility: "public" }), forWhom(undefined)]).toEqual(["for admins", "for everyone", null]);
    expect(visibilityOf(undefined)).toBeUndefined();
    // The Media page's cards go by the page's audience (#1202).
    const media = { mediaAdded: "members", mediaEpisodes: "unfed", mediaFilms: "everyone" } as const;
    expect((["mediaAdded", "mediaEpisodes", "mediaFilms"] as const).map((t) => visibilityOf(newInstance(t, t), media))).toEqual(["members", "nobody", "public"]);
    // And, of those, the card's own.
    const films = (visibility: "admin" | "members" | "public") => visibilityOf({ ...newInstance("mediaFilms", "f"), visibility }, media);
    expect([films("admin"), films("members"), films("public")]).toEqual(["admin", "members", "public"]);
    expect(visibilityOf({ ...newInstance("mediaAdded", "a"), visibility: "public" }, media)).toBe("members");
  });

  // #1250: in the layout editor an app only for members looked like any other.
  it("says what of a card isn't for those the board is open to", () => {
    const app = (id: string, group: string, more: { private?: boolean; onBoards?: boolean; audience?: Audience } = {}) => ({ id, name: id.toUpperCase(), group, tags: [], private: false, url: "http://a.lan", onBoards: true, ...more });
    const items = {
      apps: [app("a", "media"), app("b", "media", { private: true, audience: { members: true, users: [], groups: [] } }), app("c", "lab", { private: true, audience: { members: false, users: [], groups: ["ops"] } }), app("d", "media", { private: true, onBoards: false })],
      bookmarks: [{ name: "Router", group: "", private: true }, { name: "Docs", group: "docs", private: false }],
    };
    const apps = (filter: object) => ({ ...newInstance("apps", "apps"), filter: { group: "", tag: "", private: "any" as const, ...filter } });
    const kept = (w: WidgetInstance | undefined, level: Openers["level"] = "everyone") => keptBack(w, { ...items, checked: ["a", "c", "d"] }, { level, named: 0 })?.tag ?? null;
    // One that's only checked is on no card, so it isn't counted.
    expect(kept(apps({}))).toBe("2 not for visitors");
    expect(kept(apps({ group: "media" }))).toBe("B not for visitors");
    expect(kept(apps({ group: "lab" }))).toBe("not for visitors");
    expect(kept(apps({ group: "media", private: "only" }))).toBe("not for visitors");
    // Nobody but an admin gets any of it.
    expect(keptBack(apps({}), { ...items, apps: [app("d", "media", { private: true })] }, { level: "everyone", named: 0 })?.tag).toBe("for admins");
    expect(kept(apps({ private: "hide" }))).toBeNull();
    expect(kept(newInstance("bookmarks", "b"))).toBe("Router not for visitors");
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...newInstance("integration", "p"), visibility }))).toEqual(["for admins", "for members", null]);
    // A Needs a look card goes by its own Who sees it (#1230).
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...newInstance("attention", "l"), visibility }))).toEqual(["for admins", "for members", null]);
    // And one of Home Assistant's sensors (#1233).
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...newInstance("sensors", "s"), visibility }))).toEqual(["for admins", "for members", null]);
    expect([kept(newInstance("notes", "n")), kept(undefined)]).toEqual([null, null]);
    // Nor any card that's set for fewer (#1235); one for everyone still says what of it isn't theirs.
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...newInstance("notes", "n"), visibility }))).toEqual(["for admins", "for members", null]);
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...apps({}), visibility }, "members"))).toEqual(["for admins", "C not for members", "C not for members"]);
    // The others that list apps: a status card's are checked alone too.
    const status = (view: "list" | "summary") => ({ ...newInstance("status", "s"), view });
    expect([kept(status("list")), kept(status("summary")), kept(newInstance("favorites", "f"))]).toEqual(["2 not for visitors", null, null]);
    // On a board of members', what they miss; nothing on one that's private.
    expect([kept(apps({}), "members"), kept(apps({ group: "media" }), "members"), kept(apps({ group: "lab" }), "members")]).toEqual(["C not for members", null, "not for members"]);
    expect((["admin", "members", "public"] as const).map((visibility) => kept({ ...newInstance("integration", "p"), visibility }, "members"))).toEqual(["for admins", null, null]);
    expect((["admin", "public"] as const).map((visibility) => kept({ ...newInstance("api", "a"), visibility }))).toEqual(["for admins", null]);
    // On one for admins and a few more, whether the card is for them; nothing
    // on one that only admins open.
    const tile = (visibility: "admin" | "members") => ({ ...newInstance("integration", "p"), visibility });
    expect([kept(apps({}), "some"), kept(tile("admin"), "some"), kept(tile("members"), "some")]).toEqual([null, "for admins", null]);
    expect([kept(apps({}), "admins"), kept(tile("admin"), "admins")]).toEqual([null, null]);
    // Which they are, in its settings (#1481), as far as they can be read.
    const all = (many: number, w = apps({})) => keptBack(w, { ...items, apps: [app("a", ""), ...Array.from({ length: many }, (_, i) => app(`s${i + 1}`, "", { private: true }))] }, { level: "everyone", named: 0 })?.all;
    expect([all(2), all(10)]).toEqual(["not for visitors: S1, S2", "not for visitors: S1, S2, S3, S4, S5, S6, S7, S8 and 2 more"]);
  });

  // By their permissions too, as Boards & widgets says it.
  it("says who gets a tile for everyone that takes a permission to see", () => {
    const tile = { ...newInstance("integration", "p"), visibility: "public" as const };
    const on = (level: Openers["level"], sets: Partial<ResolvedSets>) =>
      keptBack(tile, { apps: [], bookmarks: [], reach: reaches([tile, newInstance("notes", "n")], NO_MEDIA_CARDS, { everyone: [], members: [], groups: {}, ...sets }) }, { level, named: 0 })?.tag ?? null;
    const counts = ["counts" as const];
    expect((["everyone", "members", "some", "admins"] as const).map((l) => on(l, { members: counts }))).toEqual(["for members", null, null, null]);
    expect((["everyone", "members", "some"] as const).map((l) => on(l, { groups: { ops: counts } }))).toEqual(Array(3).fill("for some groups"));
    expect(on("everyone", { everyone: counts })).toBeNull();
    expect(reaches([tile, newInstance("notes", "n")], NO_MEDIA_CARDS, { everyone: [], members: [], groups: {} })).toEqual({ p: "admins" });
  });

  // #1250: with no board open to everyone, they get none.
  it("says where a visitor lands instead of a home board that's private", () => {
    const at = (visibility: "public" | "private") => ({ visibility });
    expect(visitorsHome([at("private"), at("public")])).toContain("get the first board open to everyone instead");
    expect(visitorsHome([at("private"), at("private")])).toContain("get the sign-in page");
  });

  // #1183: set to Everyone, a tile still takes Counts and states to see.
  it("says who really gets one, by the permission sets", () => {
    const sets = { everyone: [], members: ["mediaPage"], groups: { ops: ["counts"] } } satisfies ResolvedSets;
    const tile = (visibility: "admin" | "members" | "public") => ({ ...newInstance("integration", "p"), visibility });
    const media = { mediaAdded: "members", mediaEpisodes: "unfed", mediaFilms: "members" } as const;
    const line = (w: WidgetInstance, s: ResolvedSets) => rowLine({ ...row("rules"), type: w.type, hidden: false }, "Mine", [], visibilityOf(w, media, s)).split(" · ").slice(1, -1).join();
    expect([tile("public"), tile("members"), tile("admin")].map((w) => line(w, sets))).toEqual(["for some groups", "for some groups", "for admins"]);
    expect(line(tile("public"), { ...sets, groups: {} })).toBe("for admins");
    expect(line(tile("public"), { ...sets, members: ["counts"] })).toBe("for members");
    expect(line(tile("members"), { ...sets, everyone: ["counts"], members: ["counts"] })).toBe("for members");
    expect(line(newInstance("mediaAdded", "m"), sets)).toBe("for members");
    expect(line(newInstance("mediaAdded", "m"), { ...sets, members: [] })).toBe("for admins");
    expect(line(newInstance("mediaEpisodes", "m"), sets)).toBe("for nobody yet");
    // An API tile's values are its own: no permission hides them.
    expect(line({ ...newInstance("api", "a"), visibility: "public" }, sets)).toBe("for everyone");
  });

  it("says what kind a renamed widget is", () => {
    const shown = { ...row("rules"), hidden: false };
    expect(typeLabel("notes")).toBe("Notes");
    expect(rowLine(shown, "House rules")).toBe("Notes · a third width");
  });

  it("says where a widget the board doesn't show is shown, or what it is", () => {
    expect(rowLine(row("clock"), "Clock")).toBe("The time and date.");
    expect(rowLine(row("rules"), "House rules")).toBe("Notes · A card of notes, written in markdown.");
    const hidden = boardRows(media, widgets).find((r) => r.id === "favorites")!;
    expect(rowLine(hidden, "Favorites", shownElsewhere("favorites", [home, media], "media"))).toBe("On home");
  });

  it("counts only the boards that show a widget, not ones that hide it", () => {
    expect(shownElsewhere("clock", [home, media], "media")).toEqual([]);
    expect(shownElsewhere("apps", [home, media], "media")).toEqual(["home"]);
  });
});

// #1226's try-out: "Weather", "Weather 2" and "Weather 3" read the same
// until each was opened.
describe("a weather card's line", () => {
  const card = (patch: object) => ({ ...newInstance("weather", "sky"), ...patch });
  it("says what it has ahead, and nothing more of one with the weather now", () => {
    expect(weatherAhead(card({ show: "hours", hours: 12 }))).toBe("next 12 hours, and 5 days where wide");
    expect(weatherAhead(card({ show: "days", days: 7 }))).toBe("7 days, and the next 6 hours where wide");
    expect(weatherAhead(card({}))).toBeNull();
    expect(weatherAhead(newInstance("notes", "n"))).toBeNull();
    const row = { id: "sky", type: "weather" as const, span: 8, hidden: false };
    expect(rowLine(row, "Weather 2", [], undefined, "next 12 hours")).toBe("Weather · next 12 hours · a third width");
    // One told apart by name says what it is there.
    expect(rowLine(row, "Weather, by the hour", [], undefined, "next 12 hours")).toBe("Next 12 hours · a third width");
    expect(rowLine(row, "Weather", [], undefined, null)).toBe("A third width");
  });
});

// #1227: so can two status cards.
describe("statusShows", () => {
  const card = (patch: object) => ({ ...newInstance("status", "s"), ...patch });
  it("says when it's a list, and when it's about some apps", () => {
    expect(statusShows(card({}))).toBeNull();
    expect(statusShows(card({ view: "list", range: "d7" }))).toBe("list, uptime over 7 days");
    expect(statusShows(card({ filter: { group: "media", tag: "hd", apps: [] } }), [{ id: "media", name: "Media" }])).toBe("Media · #hd");
    expect(statusShows(card({ view: "list", filter: { group: "", tag: "", apps: ["plex"] } }))).toBe("list, uptime over 24 hours · one app");
    expect(statusShows(newInstance("notes", "n"))).toBeNull();
  });
});

// #1374: what a save answers with, on the page that sent it.
describe("the boards once a save is stored", () => {
  const at = (id: string, more: Partial<Board> = {}): Board => ({ ...board(id, []), ...more });

  it("have what was changed elsewhere, and what's typed here as it was typed", () => {
    const was = [at("home", { name: "Home" }), at("media", { name: "Media" }), at("gone")];
    const sent = [at("home", { name: "Our home " }), at("media", { name: "Media" }), at("gone")];
    // The name was trimmed as it was stored, and its icon chosen elsewhere.
    const stored = [at("made"), at("media", { name: "Films" }), at("home", { name: "Our home", icon: "plex" })];
    expect(boardsNow(was, sent, stored)).toEqual([at("made"), at("media", { name: "Films" }), at("home", { name: "Our home ", icon: "plex" })]);
  });
});
