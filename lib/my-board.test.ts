import { describe, it, expect } from "vitest";
import { myBoardChoices, myBoardSections } from "./my-board";
import { boardsSchema, newInstance } from "./schema";
import { ADMIN_VIEW } from "./visibility";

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
    const choices = myBoardChoices(source, null, [], false);
    expect(choices.map((w) => [w.id, w.span])).toEqual([
      ["media", 12],
      ["notes", 8],
    ]);
  });

  it("offers an admin what's on their private boards too, but never a hidden or unplaced widget", () => {
    const ids = myBoardChoices(source, ADMIN_VIEW, [], true).map((w) => w.id);
    expect(ids).toEqual(["media", "notes", "secret-notes"]);
  });
});

describe("myBoardSections", () => {
  it("leads with the greeting and favorites across the top, then the chosen widgets in order", () => {
    const choices = myBoardChoices(source, null, [], false);
    expect(myBoardSections(widgets, ["notes", "media"], choices)).toEqual([
      { widget: "greeting", span: 24, hidden: false },
      { widget: "favorites", span: 24, hidden: false },
      { widget: "notes", span: 8, hidden: false },
      { widget: "media", span: 12, hidden: false },
    ]);
  });

  it("leaves out a chosen widget they can no longer see", () => {
    const choices = myBoardChoices(source, null, [], false);
    expect(myBoardSections(widgets, ["secret-notes", "gone"], choices).map((r) => r.widget)).toEqual(["greeting", "favorites"]);
  });
});
