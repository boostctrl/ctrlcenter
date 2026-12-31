import { describe, it, expect } from "vitest";
import { configSchema, type Board } from "@/lib/schema";
import { boardRows } from "./boardView";
import { placeAtEnd, placeBeside, placeOver, sectionsShown, withPlaced, withSectionBack, withSection, withoutSection, type Place } from "./sections";

// A board's sections as Boards & widgets changes them (#1313).
const { widgets, boards } = configSchema.parse({});
type Layout = Board["layout"];
const row = (widget: string, area?: string, hidden = false) => ({ widget, span: 8, hidden, ...(area ? { area } : {}) });
const board = (sections: Layout["sections"], ...areas: string[]): Layout => ({ sections, ...(areas.length > 0 ? { areas: areas.map((id) => ({ id, title: id.toUpperCase() })) } : {}) });
const shownOn = (layout: Layout) => boardRows({ ...boards[0], layout }, widgets).filter((w) => !w.hidden);
// The rows on show, with their sections: "greeting s:favorites s:apps notes".
const read = (layout: Layout) => shownOn(layout).map((w) => (w.area ? `${w.area}:${w.id}` : w.id)).join(" ");

// greeting [favorites apps] notes
const layout = board([row("greeting"), row("favorites", "s"), row("apps", "s"), row("notes")], "s");
const shown = shownOn(layout);
const [GREETING, FAVORITES, APPS, NOTES] = [0, 1, 2, 3];
const put = (from: number, place: Place | null) => place && read(withPlaced(layout, shown, shown[from].id, place));

describe("a row's place by what it's held over", () => {
  it("is in the section of the row it's held over, on the side of it the pointer is", () => {
    expect(put(GREETING, placeOver(shown, GREETING, { row: FAVORITES, half: "top" }))).toBe("s:greeting s:favorites s:apps notes");
    expect(put(GREETING, placeOver(shown, GREETING, { row: FAVORITES, half: "bottom" }))).toBe("s:favorites s:greeting s:apps notes");
    expect(put(NOTES, placeOver(shown, NOTES, { row: APPS, half: "bottom" }))).toBe("greeting s:favorites s:apps s:notes");
    expect(put(APPS, placeOver(shown, APPS, { row: FAVORITES, half: "top" }))).toBe("greeting s:apps s:favorites notes");
  });

  it("is in none over a row that's in none, and beside a section over its title's top or the row next to it", () => {
    expect(put(FAVORITES, placeOver(shown, FAVORITES, { row: GREETING, half: "bottom" }))).toBe("greeting favorites s:apps notes");
    expect(put(APPS, placeOver(shown, APPS, { row: NOTES, half: "top" }))).toBe("greeting s:favorites apps notes");
    expect(put(APPS, placeOver(shown, APPS, { row: NOTES, half: "bottom" }))).toBe("greeting s:favorites notes apps");
    expect(put(NOTES, placeOver(shown, NOTES, { title: "s" }))).toBe("greeting notes s:favorites s:apps");
    expect(put(GREETING, placeOver(shown, GREETING, { row: NOTES, half: "top" }))).toBe("s:favorites s:apps greeting notes");
    expect(put(GREETING, placeOver(shown, GREETING, "end"))).toBe("s:favorites s:apps notes greeting");
  });

  it("is none where the row already is", () => {
    expect(placeOver(shown, APPS, { row: APPS, half: "top" })).toBeNull();
    expect(placeOver(shown, APPS, { row: FAVORITES, half: "bottom" })).toBeNull();
    expect(placeOver(shown, GREETING, { title: "s" })).toBeNull();
    expect(placeOver(shown, NOTES, "end")).toBeNull();
  });
});

describe("a row's place by its menu", () => {
  it("goes a step at a time, into a section and out of it", () => {
    let now = layout;
    const steps = [read(now)];
    for (;;) {
      const list = shownOn(now);
      const at = list.findIndex((w) => w.id === "greeting");
      const next = placeBeside(list, at, 1);
      if (!next) break;
      now = withPlaced(now, list, "greeting", next);
      steps.push(read(now));
    }
    const there = [
      "greeting s:favorites s:apps notes",
      "s:greeting s:favorites s:apps notes",
      "s:favorites s:greeting s:apps notes",
      "s:favorites s:apps s:greeting notes",
      "s:favorites s:apps greeting notes",
      "s:favorites s:apps notes greeting",
    ];
    expect(steps).toEqual(there);
    // And back the way it came.
    const back = [read(now)];
    for (;;) {
      const list = shownOn(now);
      const next = placeBeside(list, list.findIndex((w) => w.id === "greeting"), -1);
      if (!next) break;
      now = withPlaced(now, list, "greeting", next);
      back.push(read(now));
    }
    expect(back).toEqual(there.toReversed());
  });

  // Out is the one step it has, and the section goes with it.
  it("takes the only one its section shows out of it, either way", () => {
    const one = shownOn(board([row("greeting"), row("favorites", "s"), row("notes")], "s"));
    expect([placeBeside(one, 1, -1), placeBeside(one, 1, 1)]).toEqual([{ at: 1, area: null }, { at: 1, area: null }]);
    expect([placeAtEnd(one, 1, "top"), placeAtEnd(one, 1, "end")]).toEqual([null, null]);
  });

  it("goes to the top or the end, of its section for one in one", () => {
    expect(put(APPS, placeAtEnd(shown, APPS, "top"))).toBe("greeting s:apps s:favorites notes");
    expect(put(FAVORITES, placeAtEnd(shown, FAVORITES, "end"))).toBe("greeting s:apps s:favorites notes");
    expect(put(NOTES, placeAtEnd(shown, NOTES, "top"))).toBe("notes greeting s:favorites s:apps");
    expect(put(GREETING, placeAtEnd(shown, GREETING, "end"))).toBe("s:favorites s:apps notes greeting");
    expect([placeAtEnd(shown, FAVORITES, "top"), placeAtEnd(shown, APPS, "end"), placeAtEnd(shown, GREETING, "top"), placeAtEnd(shown, NOTES, "end")]).toEqual([null, null, null, null]);
  });
});

describe("withPlaced", () => {
  const order = (l: Layout) => l.sections.map((r) => r.widget);

  // #1374: taken in from a save's answer, it went to the end of the board.
  it("leaves a widget this page doesn't have where it is, and hidden ones after the rest", () => {
    const now = board([row("greeting"), row("made-since"), row("clock", undefined, true), row("favorites"), row("apps")]);
    const list = shownOn(now);
    expect(order(withPlaced(now, list, "apps", { at: 0, area: null }))).toEqual(["apps", "greeting", "made-since", "favorites", "clock"]);
    expect(order(withPlaced(now, list, "greeting", { at: 2, area: null }))).toEqual(["made-since", "favorites", "apps", "greeting", "clock"]);
  });

  it("keeps a section that still has a hidden widget, and drops one left with none", () => {
    const [one, two] = [[row("favorites", "s"), row("notes")], [row("favorites", "s"), row("apps", "s", true), row("notes")]].map((rows) => board(rows, "s"));
    expect(withPlaced(one, shownOn(one), "favorites", { at: 1, area: null }).areas).toBeUndefined();
    expect(withPlaced(two, shownOn(two), "favorites", { at: 1, area: null }).areas).toHaveLength(1);
  });
});

describe("withSectionBack", () => {
  const two = board([row("greeting"), row("favorites", "s"), row("apps", "s"), row("notes", "t"), row("clock")], "s", "t");

  it("has a section taken apart back as it was", () => {
    expect(withSectionBack(withoutSection(two, "s"), two, "s")).toEqual(two);
    expect(withSectionBack(withoutSection(two, "t"), two, "t")).toEqual(two);
  });

  it("puts back the one it went with, wherever that has gone since", () => {
    const gone = withPlaced(two, shownOn(two), "notes", { at: 0, area: null });
    expect([read(gone), gone.areas?.map((a) => a.id)]).toEqual(["notes greeting s:favorites s:apps clock", ["s"]]);
    expect(withSectionBack(gone, two, "t")).toEqual(two);
  });

  it("leaves what else has changed since, and a section that's there", () => {
    const since = withSection(withoutSection(two, "s"), "greeting", "t");
    expect(read(withSectionBack(since, two, "s"))).toBe("t:notes t:greeting s:favorites s:apps clock");
    expect(withSectionBack(two, two, "s")).toEqual(two);
  });

  it("puts one back that was left with only what the board doesn't show", () => {
    const was = board([row("greeting"), row("favorites", "s"), row("apps", "s", true), row("notes")], "s");
    const left = withPlaced(was, shownOn(was), "favorites", { at: 0, area: null });
    expect([read(left), sectionsShown(left).length, left.areas?.length]).toEqual(["favorites greeting notes", 0, 1]);
    expect(read(withSectionBack(left, was, "s"))).toBe("greeting s:favorites notes");
  });
});
