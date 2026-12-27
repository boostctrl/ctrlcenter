import { describe, it, expect } from "vitest";
import { myBoardChoices, myBoardSections, shownOn } from "./my-board";
import { boardsSchema, newInstance } from "./schema";
import { ADMIN_VIEW } from "./visibility";
import { asWho } from "./testing/access";

// My board (#643): the site's widgets a member may put on a board of their
// own, and the rows it gets.
const widgets = [
  newInstance("greeting", "greeting"),
  newInstance("favorites", "favorites"),
  { ...newInstance("apps", "media"), title: "Media" },
  { ...newInstance("notes", "notes"), title: "Notes" },
  { ...newInstance("notes", "secret-notes"), title: "Secret" },
  { ...newInstance("notes", "unplaced"), title: "Unplaced" },
  { ...newInstance("notes", "hidden-notes"), title: "Hidden" },
];
const boards = boardsSchema.parse([
  {
    id: "home",
    layout: {
      sections: [
        { widget: "greeting", span: 16 },
        { widget: "favorites", span: 24 },
        { widget: "media", span: 12 },
        { widget: "hidden-notes", hidden: true },
      ],
    },
  },
  { id: "more", layout: { sections: [{ widget: "media", span: 24 }, { widget: "notes", span: 8 }] } },
  { id: "infra", visibility: "private", layout: { sections: [{ widget: "secret-notes" }] } },
]);
const source = { boards, widgets };

describe("myBoardChoices", () => {
  it("offers what's on show on the boards they can open, as first placed, less the greeting and favorites", () => {
    const choices = myBoardChoices(source, null, [], asWho("visitor"));
    expect(choices.map((w) => [w.id, w.span])).toEqual([
      ["media", 12],
      ["notes", 8],
    ]);
  });

  it("offers an admin what's on their private boards too, but never a hidden or unplaced widget", () => {
    const ids = myBoardChoices(source, ADMIN_VIEW, [], asWho("admin")).map((w) => w.id);
    expect(ids).toEqual(["media", "notes", "secret-notes"]);
  });

  // #1165: what the boards would show them, as `who` says.
  it("offers a members' integration tile to a member, and not as a visitor", () => {
    const tile = { ...newInstance("integration", "plex-tile"), integration: "plex", visibility: "members" as const };
    const withTile = { boards: boardsSchema.parse([{ id: "home", layout: { sections: [{ widget: "plex-tile", span: 8 }] } }]), widgets: [tile] };
    expect(myBoardChoices(withTile, null, [], asWho("member")).map((w) => w.id)).toEqual(["plex-tile"]);
    expect(myBoardChoices(withTile, null, [], asWho("visitor"))).toEqual([]);
  });
});

// What My account may name of a board: a card set for others was among it.
describe("shownOn", () => {
  it("is what the board shows this person, and nothing that's for others", () => {
    const [board] = boardsSchema.parse([
      { id: "home", layout: { sections: [{ widget: "notes" }, { widget: "plex-tile" }, { widget: "tools" }, { widget: "films" }, { widget: "hidden-notes", hidden: true }] } },
    ]);
    const tools = newInstance("apps", "tools") as Extract<(typeof widgets)[number], { type: "apps" }>;
    const some = {
      widgets: [
        ...widgets,
        { ...newInstance("integration", "plex-tile"), integration: "plex", visibility: "admin" as const },
        { ...tools, filter: { ...tools.filter, private: "only" as const } },
        newInstance("mediaFilms", "films"),
      ],
      mediaCards: { mediaAdded: "off", mediaEpisodes: "off", mediaFilms: "members" } as const,
    };
    const ids = (who: "admin" | "member" | "visitor") => shownOn(board, some, [], asWho(who)).map((w) => w.id);
    expect(ids("admin")).toEqual(["notes", "plex-tile", "tools", "films"]);
    expect(ids("member")).toEqual(["notes", "films"]);
    expect(ids("visitor")).toEqual(["notes"]);
  });
});

describe("myBoardSections", () => {
  it("leads with the greeting and favorites across the top, then the chosen widgets in order", () => {
    const choices = myBoardChoices(source, null, [], asWho("visitor"));
    expect(myBoardSections(widgets, ["notes", "media"], choices)).toEqual([
      { widget: "greeting", span: 24, hidden: false },
      { widget: "favorites", span: 24, hidden: false },
      { widget: "notes", span: 8, hidden: false },
      { widget: "media", span: 12, hidden: false },
    ]);
  });

  it("leaves out a chosen widget they can no longer see", () => {
    const choices = myBoardChoices(source, null, [], asWho("visitor"));
    expect(myBoardSections(widgets, ["secret-notes", "gone"], choices).map((r) => r.widget)).toEqual(["greeting", "favorites"]);
  });
});
