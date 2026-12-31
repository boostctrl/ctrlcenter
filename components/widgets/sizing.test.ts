import { describe, it, expect } from "vitest";
import { newInstance } from "@/lib/schema";
import { cellBleed, cellSizing, hasHeading, MAX_CELL_BLEED, sizedOnPhones } from "./sizing";

// How a grid cell takes a widget's explicit height (#353).
describe("cellSizing", () => {
  it("gives a content widget the scrolling cell and its exact height", () => {
    const { className, style, clip } = cellSizing({ type: "apps", height: 220 });
    expect(className).toBe("widget-sized");
    expect(style).toEqual({ height: 220 });
    expect(clip).toBeUndefined();
  });

  it("marks a very short one, which has less padding and fade (#1478)", () => {
    const low = (type: "apps" | "calendar" | "mediaAdded" | "weather" | "headerCard", height: number) => cellSizing({ type, height }).className.split(" ").includes("widget-low");
    expect([low("calendar", 80), low("calendar", 139), low("mediaAdded", 100)]).toEqual([true, true, true]);
    expect([low("calendar", 140), low("mediaAdded", 200), low("headerCard", 80)]).toEqual([false, false, false]);
    // The least of them have a heading of one line as well (#1500).
    const least = (height: number) => cellSizing({ type: "feed", height }).className.split(" ").includes("widget-least");
    expect([least(80), least(99), least(100)]).toEqual([true, true, false]);
    // Its height is a large screen's alone, and so it isn't one everywhere.
    expect(low("weather", 120)).toBe(false);
    expect(cellSizing({ type: "weather", height: 120 }).className).toMatch(/ widget-low-wide$/);
    expect(cellSizing({ type: "sky", height: 80 }).className).toMatch(/ widget-low-wide widget-least-wide$/);
  });

  // #1226: a height tuned on a desktop left a phone's with a gap, or cut it.
  it("gives a weather card the same on a large screen, and its content's height on a phone", () => {
    const { className, style, scrolls } = cellSizing({ type: "weather", height: 160 });
    expect(className).toBe("widget-sized lg:h-[var(--widget-height)]");
    expect(style).toEqual({ "--widget-height": "160px" });
    expect(scrolls).toBe(true);
  });

  // #1416: centered, it ran over the cards above and below it.
  it("gives an API card the same, so what doesn't fit is a scroll away", () => {
    expect(cellSizing({ type: "api", height: 80 })).toEqual({ className: "widget-sized lg:h-[var(--widget-height)] widget-low-wide widget-least-wide", style: { "--widget-height": "80px" }, scrolls: true });
  });

  it("centers the others in the height inside a clip box that stands off the cell (#354)", () => {
    const { className, style, clip } = cellSizing({ type: "headerCard", height: 160 });
    expect(className).toContain("widget-centered");
    expect(className).toContain("lg:h-[var(--widget-height)]");
    // The cell itself never clips: the box inside it does, in every engine.
    expect(className).not.toContain("overflow");
    expect(style).toEqual({ "--widget-height": "160px" });
    expect(clip).toBe(true);
  });

  // #1227: a status card is a line, or a list with a heading over it.
  it("scrolls a status card's list, and centers its line as before", () => {
    const line = newInstance("status", "s");
    const list = { ...line, view: "list" as const };
    expect(cellSizing({ type: "status", height: 160 }, line)).toMatchObject({ clip: true });
    expect(cellSizing({ type: "status", height: 160 }, list)).toEqual({ className: "widget-sized", style: { height: 160 }, scrolls: true });
    expect([line, list, { ...line, title: "Media" }].map((w) => hasHeading("status", w))).toEqual([false, true, true]);
    expect([hasHeading("notes"), hasHeading("clock")]).toEqual([true, false]);
  });

  // #1232: and an integration's is its tile, or a list where it's wide enough.
  it("scrolls an integration's list, and centers its tile", () => {
    const tile = newInstance("integration", "i");
    const list = { ...tile, view: "list" as const };
    const at = (span: number, w: typeof tile = list) => [cellSizing({ type: "integration", height: 160, span }, w).scrolls ?? false, hasHeading("integration", w, span), sizedOnPhones("integration", w, span)];
    expect(at(8)).toEqual([true, true, true]);
    expect(at(7)).toEqual([false, false, false]);
    expect(at(24, tile)).toEqual([false, false, false]);
    // Where nobody says how wide, as in its settings, it's what it's set to be.
    expect([hasHeading("integration", list), hasHeading("integration")]).toEqual([true, false]);
  });

  // #1211: the editor offers a height on a phone only where it's kept there.
  it("says which cards keep a height on a small screen", () => {
    const status = newInstance("status", "s");
    expect((["apps", "notes", "calendar"] as const).map((t) => sizedOnPhones(t))).toEqual([true, true, true]);
    expect((["greeting", "headerCard", "weather", "sky", "api"] as const).map((t) => sizedOnPhones(t))).toEqual([false, false, false, false, false]);
    expect([sizedOnPhones("status", status), sizedOnPhones("status", { ...status, view: "list" })]).toEqual([false, true]);
  });

  it("leaves a cell at auto height alone", () => {
    expect(cellSizing({ type: "apps" })).toEqual({ className: "" });
    expect(cellSizing({ type: "greeting", height: 0 })).toEqual({ className: "" });
  });
});

describe("cellBleed", () => {
  it("is the row gap, capped, as a plain px length (overflow-clip-margin takes no calc)", () => {
    expect(cellBleed(32)).toBe("32px");
    expect(cellBleed(64)).toBe(`${MAX_CELL_BLEED}px`);
    expect(cellBleed(0)).toBe("0px");
    for (const gap of [0, 4, 32, 96]) expect(cellBleed(gap)).toMatch(/^\d+px$/);
  });
});
