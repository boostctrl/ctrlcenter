import { describe, it, expect } from "vitest";
import { configSchema, newInstance, type Board } from "@/lib/schema";
import { WIDTHS, boardRows, rowLine, shownElsewhere, typeLabel, widthLabel, withPlace, withShown, withSpan } from "./boardView";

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
  const shown = ["greeting", "favorites", "apps"];
  const order = (rows: Board["layout"]["sections"]) => rows.map((r) => r.widget);

  it("moves a widget among the shown ones, the hidden rows after them", () => {
    expect(order(withPlace(home.layout.sections, shown, "apps", 0))).toEqual(["apps", "greeting", "favorites", "clock"]);
    expect(order(withPlace(home.layout.sections, shown, "greeting", 2))).toEqual(["favorites", "apps", "greeting", "clock"]);
  });

  it("leaves the rows alone for a move that goes nowhere", () => {
    expect(withPlace(home.layout.sections, shown, "apps", 2)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "apps", 3)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "greeting", -1)).toBe(home.layout.sections);
    expect(withPlace(home.layout.sections, shown, "clock", 0)).toBe(home.layout.sections);
  });
});

describe("the words for a row", () => {
  const media = board("media", [{ widget: "apps", span: 12, hidden: false }], "Media");
  const rows = boardRows(home, widgets);
  const row = (id: string) => rows.find((r) => r.id === id)!;

  it("names the offered widths, and counts columns for any other", () => {
    expect(WIDTHS.map((w) => widthLabel(w.span))).toEqual(["A third", "Half", "Two thirds", "Full"]);
    expect(widthLabel(10)).toBe("10 of 24 columns");
  });

  it("says how a shown widget sits, and where else it is", () => {
    expect(rowLine(row("greeting"), "Greeting")).toBe("Two thirds width");
    expect(rowLine(row("apps"), "Applications", shownElsewhere("apps", [home, media], "home"))).toBe("Full width · also on Media");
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
