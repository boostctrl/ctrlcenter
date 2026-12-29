import { describe, expect, it } from "vitest";
import { boardNote, nothingOnWall } from "./board-notes";
import type { Access } from "./permissions";
import { boardsSchema, configSchema, newInstance, type WidgetInstance } from "./schema";

// What an admin's menu says beside a board's name (#1343).
const widget = (type: WidgetInstance["type"], id: string, over: object = {}) => ({ ...newInstance(type, id), ...over }) as WidgetInstance;
const widgets = [
  widget("greeting", "hello"),
  widget("notes", "blank", { content: "  \n" }),
  widget("notes", "rules", { content: "Be kind." }),
  widget("favorites", "pins"),
  widget("apps", "all"),
  widget("apps", "none", { filter: { group: "nothing-here" } }),
  widget("calendar", "family", { url: "https://cal.example/a.ics" }),
  widget("calendar", "holidays", { sources: ["holidays"] }),
  widget("calendar", "blank-calendar", { sources: [] }),
  widget("feed", "news", { urls: ["https://news.example/feed"] }),
  widget("feed", "blank-news", { urls: [""] }),
  widget("integration", "unpicked"),
  widget("integration", "tile", { integration: "nas" }),
  widget("integration", "members-tile", { integration: "nas", visibility: "members" }),
  widget("api", "blank-api"),
  widget("api", "admin-api", { url: "https://api.example" }),
  widget("countdown", "no-dates", { items: [] }),
  widget("worldClocks", "no-zones", { items: [] }),
  widget("mediaAdded", "added"),
];
const app = (id: string, over: object = {}) => ({ id, name: id, url: `https://${id}.lan`, group: "media", ...over });
const appsOf = (...items: object[]) => configSchema.parse({ apps: items }).apps;
// What a member and a visitor may see.
const others: Access[] = [
  { who: "member", can: new Set(["counts", "mediaPage"]) },
  { who: "visitor", can: new Set(["counts"]) },
];
const apps = appsOf(app("plex"));
const board = (id: string, cards: string[], over: object = {}) => ({ id, name: id, layout: { sections: cards.map((widget) => ({ widget })) }, ...over });
const noteOf = (cards: string[], over: object = {}, { items = apps }: { items?: typeof apps } = {}) =>
  boardNote(boardsSchema.parse([board("it", cards, over)])[0], { widgets, apps: items, bookmarks: [], others, mediaCards: { mediaAdded: "members", mediaEpisodes: "off", mediaFilms: "off" } });

describe("boardNote", () => {
  it("says nothing of a board others open and find something on", () => {
    expect(noteOf(["rules", "blank"])).toBeUndefined();
    expect(noteOf(["hello"])).toBeUndefined();
    expect(noteOf(["pins", "all"])).toBeUndefined();
    // What a calendar or a feed has today isn't known from its settings.
    for (const card of ["family", "holidays", "news", "added", "members-tile"]) expect(noteOf([card]), card).toBeUndefined();
    expect(noteOf(["rules"], { visibility: "private", audience: { members: true } })).toBeUndefined();
  });

  it("marks one that only admins see, by who it's for or by its cards", () => {
    expect(noteOf(["rules"], { visibility: "private" })).toEqual({ note: "Only admins" });
    // One anyone may open, whose cards are all for admins.
    for (const cards of [["tile"], ["admin-api"], ["tile", "blank"]]) expect(noteOf(cards), String(cards)).toEqual({ note: "Only admins" });
    expect(noteOf(["all"], {}, { items: appsOf(app("nas", { private: true })) })).toEqual({ note: "Only admins" });
    expect(noteOf(["all"], {}, { items: appsOf(app("nas", { private: true, audience: { members: true } })) })).toBeUndefined();
    expect(noteOf(["tile", "rules"])).toBeUndefined();
  });

  // A new board is private too, and that it's empty is what there is to do
  // about it.
  it("marks one with nothing on it as empty first, whoever it's for", () => {
    for (const over of [{}, { visibility: "private" }, { visibility: "private", audience: { members: true } }]) {
      expect(noteOf([], over)).toEqual({ note: "Empty" });
      expect(noteOf(["blank"], over)).toEqual({ note: "Empty" });
    }
  });

  it("marks one whose cards have nothing in them", () => {
    for (const card of ["unpicked", "blank-api", "blank-news", "blank-calendar", "no-dates", "no-zones"]) expect(noteOf([card]), card).toEqual({ note: "Empty" });
    expect(noteOf(["blank", "none"])).toEqual({ note: "Empty" });
    expect(noteOf(["all"], {}, { items: [] })).toEqual({ note: "Empty" });
    // An app that's only checked is on no board.
    expect(noteOf(["all"], {}, { items: appsOf(app("nas", { onBoards: false })) })).toEqual({ note: "Empty" });
  });

  it("leaves one with nothing but Favorites to who has any pinned", () => {
    expect(noteOf(["pins", "blank"])).toEqual({ note: "Empty", unlessPinned: true });
    expect(noteOf(["pins"], { visibility: "private" })).toEqual({ note: "Empty", unlessPinned: true, pinned: "Only admins" });
    expect(noteOf(["pins"], {}, { items: [] })).toEqual({ note: "Empty" });
  });
});

// An ambient wall screen says so under its clock.
describe("nothingOnWall", () => {
  const none = (cards: string[], items = apps) =>
    nothingOnWall(
      cards.map((id) => ({ id: id.replace(/^-/, ""), hidden: id.startsWith("-") })),
      widgets,
      { apps: items, bookmarks: [] },
      others[1],
      { mediaAdded: "members", mediaEpisodes: "off", mediaFilms: "off" }
    );
  it("is a board with no card, or none with anything in it for a visitor", () => {
    for (const cards of [[], ["blank"], ["unpicked", "no-dates"], ["-rules"], ["tile"], ["added"]]) expect(none(cards), String(cards)).toBe(true);
    expect(none(["all"], [])).toBe(true);
    for (const cards of [["rules"], ["blank", "rules"], ["all"], ["news"], ["holidays"]]) expect(none(cards), String(cards)).toBe(false);
  });
});
