import { describe, expect, it } from "vitest";
import { boardNote } from "./board-notes";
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
  widget("calendar", "family"),
];
const app = (id: string, over: object = {}) => ({ id, name: id, url: `https://${id}.lan`, group: "media", ...over });
const appsOf = (...items: object[]) => configSchema.parse({ apps: items }).apps;
const apps = appsOf(app("plex"));
const board = (id: string, cards: string[], over: object = {}) => ({ id, name: id, layout: { sections: cards.map((widget) => ({ widget })) }, ...over });
const noteOf = (cards: string[], over: object = {}, { others = [board("home", ["rules"])], items = apps }: { others?: object[]; items?: typeof apps } = {}) => {
  const boards = boardsSchema.parse([...others, board("it", cards, over)]);
  return boardNote(boards.at(-1)!, { boards, widgets, apps: items, bookmarks: [] });
};

describe("boardNote", () => {
  it("says nothing of a board others open and find something on", () => {
    expect(noteOf(["rules", "blank"])).toBeUndefined();
    expect(noteOf(["hello"])).toBeUndefined();
    expect(noteOf(["pins", "all"])).toBeUndefined();
    // What a calendar or a feed has today isn't known from its settings.
    expect(noteOf(["family"])).toBeUndefined();
    expect(noteOf(["rules"], { visibility: "private", audience: { members: true } })).toBeUndefined();
  });

  it("marks one that only admins see, for now or by who it's for", () => {
    expect(noteOf([])).toEqual({ note: "Only admins" });
    expect(noteOf([], { visibility: "private", audience: { members: true } })).toEqual({ note: "Only admins" });
    expect(noteOf(["rules"], { visibility: "private" })).toEqual({ note: "Only admins" });
    // Not the one a visitor opens while none of theirs has anything.
    expect(noteOf([], {}, { others: [] })).toEqual({ note: "Empty" });
  });

  it("marks one whose cards have nothing in them", () => {
    expect(noteOf(["blank", "none"])).toEqual({ note: "Empty" });
    expect(noteOf(["all"], {}, { items: [] })).toEqual({ note: "Empty" });
    // An app that's only checked is on no board.
    expect(noteOf(["all"], {}, { items: appsOf(app("nas", { onBoards: false })) })).toEqual({ note: "Empty" });
  });

  it("leaves one with nothing but Favorites to who has any pinned", () => {
    expect(noteOf(["pins", "blank"])).toEqual({ note: "Empty", unlessPinned: true });
    expect(noteOf(["pins"], {}, { items: [] })).toEqual({ note: "Empty" });
  });
});
