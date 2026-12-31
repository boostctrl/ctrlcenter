import { describe, expect, it } from "vitest";
import { offBoards, offBoardsWords, showsGroup, type Placed } from "./on-boards";
import { boardSchema, widgetInstanceSchema, type Board, type WidgetInstance } from "./schema";
import { MEMBERS } from "./schema/audience";

// #1521: which apps and bookmarks no card shows.
const card = (id: string, over: object = {}): WidgetInstance => widgetInstanceSchema.parse({ id, type: "apps", ...over });
const board = (id: string, widgets: (string | { widget: string; hidden: boolean })[], over: object = {}): Board =>
  boardSchema.parse({ id, ...over, layout: { sections: widgets.map((w) => (typeof w === "string" ? { widget: w } : w)) } });
const app = (over: Partial<Placed> = {}): Placed => ({ group: "", private: true, audience: MEMBERS, tags: [], url: "https://a.example.com", ...over });

const media = card("media", { filter: { group: "media" } });
const books = card("books", { type: "bookmarks", filter: { group: "media" } });

describe("offBoards", () => {
  const why = (item: Placed, boards: Board[], widgets: WidgetInstance[]) => offBoards("apps", item, { boards, widgets });

  it("finds a card for its group, or for every group, on any board", () => {
    const boards = [board("home", ["media"]), board("lab", ["all"])];
    expect(why(app({ group: "media" }), boards.slice(0, 1), [media])).toBeNull();
    expect(why(app(), boards.slice(0, 1), [media])).toBe("group");
    expect(why(app({ group: "lab" }), boards.slice(0, 1), [media])).toBe("group");
    expect(why(app(), boards, [media, card("all")])).toBeNull();
  });

  it("counts neither a card switched off nor one that's on no board", () => {
    const all = card("all");
    expect(why(app(), [board("home", ["media", { widget: "all", hidden: true }])], [media, all])).toBe("group");
    expect(why(app(), [board("home", ["media"])], [media, all])).toBe("group");
    expect(why(app(), [board("home", [{ widget: "all", hidden: true }])], [all])).toBe("cards");
    expect(why(app(), [board("home", ["books"])], [books])).toBe("cards");
  });

  it("says when a card for its group leaves it out", () => {
    const boards = [board("home", ["one"])];
    const with1 = (filter: object, item: Partial<Placed> = {}) => why(app({ group: "media", ...item }), boards, [card("one", { filter })]);
    expect(with1({ group: "media", tag: "video" })).toBe("filters");
    expect(with1({ group: "media", tag: "video" }, { tags: ["Video"] })).toBeNull();
    expect(with1({ private: "hide" })).toBe("filters");
    expect(with1({ private: "hide" }, { private: false })).toBeNull();
    expect(with1({ private: "only" }, { private: false })).toBe("filters");
    // A tag's card is for no group.
    expect(with1({ tag: "video" })).toBe("group");
  });

  it("says when only admins get the card, by the card's own setting or the board's", () => {
    const all = card("all");
    const admins = card("all", { visibility: "admin" });
    const open = board("home", []);
    const closed = board("lab", ["all"], { visibility: "private" });
    expect(why(app(), [board("home", ["all"])], [admins])).toBe("admins");
    expect(why(app(), [open, closed], [all])).toBe("admins");
    // One for admins alone is where it should be.
    expect(why(app({ audience: undefined }), [open, closed], [all])).toBeNull();
    // With every board theirs, there's none for anyone else.
    expect(why(app(), [closed], [all])).toBeNull();
    // For some of those it's for is enough.
    expect(why(app({ private: false }), [open, board("lab", ["all"], { visibility: "private", audience: MEMBERS })], [all])).toBeNull();
    expect(why(app({ private: false }), [board("home", ["all"])], [card("all", { visibility: "members" })])).toBeNull();
  });

  it("leaves out an app that's off the boards by choice, one with nothing to open, and boards not known", () => {
    const boards = [board("home", ["media"])];
    expect(why(app({ onBoards: false }), boards, [media])).toBeNull();
    expect(why(app({ url: "" }), boards, [media])).toBeNull();
    // A draft doesn't say, while its address is still to be typed.
    expect(why(app({ url: undefined }), boards, [media])).toBe("group");
    expect(why(app(), [], [media])).toBeNull();
  });

  it("goes by a bookmarks card for a bookmark", () => {
    const site = { boards: [board("home", ["media", "books"])], widgets: [media, books] };
    expect(offBoards("bookmarks", { group: "media", private: false }, site)).toBeNull();
    expect(offBoards("bookmarks", { group: "news", private: false }, site)).toBe("group");
    expect(offBoards("bookmarks", { group: "news", private: false }, { ...site, widgets: [media] })).toBe("cards");
  });
});

describe("showsGroup", () => {
  it("is a card for the group or for every group, whatever else each is set to leave out", () => {
    const shows = (group: string, filter: object) => showsGroup(group, { boards: [board("home", ["one"])], widgets: [card("one", { filter })] });
    expect(shows("media", { group: "media" })).toBe(true);
    expect(shows("", { group: "media" })).toBe(false);
    expect(shows("", {})).toBe(true);
    expect(shows("media", { private: "hide" })).toBe(true);
    expect(shows("media", { private: "only" })).toBe(false);
    expect(shows("media", { tag: "video" })).toBe(false);
  });
});

describe("offBoardsWords", () => {
  it("says which card is missing, as an import does", () => {
    expect(offBoardsWords("group", "apps", "Media")).toBe("on no board: no card shows the group Media");
    expect(offBoardsWords("group", "apps", "")).toBe("on no board: no card shows apps in no group");
    expect(offBoardsWords("cards", "bookmarks", "News")).toBe("on no board: none has a Bookmarks card");
  });
});
