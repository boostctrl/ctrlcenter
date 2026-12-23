import { describe, expect, it } from "vitest";
import type { LayoutWidget } from "@/lib/layout";
import { describeChange } from "./layoutChange";
import type { EditableLayout } from "./useLayoutEditor";

// #1209: Undo and Redo said only "Saving… Saved".
const w = (id: string, over: Partial<LayoutWidget> = {}): LayoutWidget => ({ id, type: "notes", span: 12, hidden: false, ...over });
const at = (sections: LayoutWidget[], over: Partial<EditableLayout> = {}): EditableLayout => ({ sections, scale: 100, gap: 32, topGap: 64, ...over });
const name = (x: LayoutWidget) => x.id[0].toUpperCase() + x.id.slice(1);

describe("describeChange", () => {
  const base = at([w("clock"), w("media"), w("news"), w("notes", { hidden: true })]);
  it("names a move by where the moved card is now", () => {
    expect(describeChange(base, at([w("clock"), w("news"), w("media"), w("notes", { hidden: true })]), name)).toBe("News and Media swapped");
    expect(describeChange(base, at([w("news"), w("clock"), w("media"), w("notes", { hidden: true })]), name)).toBe("News at position 1 of 3");
    // Counted as the live page counts: an empty card isn't on it.
    const empty = (x: LayoutWidget) => !x.hidden && x.id !== "clock";
    expect(describeChange(base, at([w("clock"), w("news"), w("notes", { hidden: true }), w("media")]), name, empty)).toBe("News and Media swapped");
    expect(describeChange(at([w("clock"), w("a"), w("b"), w("c")]), at([w("clock"), w("b"), w("c"), w("a")]), name, empty)).toBe("A at position 3 of 3");
  });
  it("names a resize, a card shown or hidden, added or removed", () => {
    expect(describeChange(base, at([w("clock", { span: 8 }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock width 8 of 24 columns");
    expect(describeChange(base, at([w("clock", { height: 160 }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock height 160 pixels");
    expect(describeChange(base, at([w("clock"), w("media"), w("news"), w("notes")]), name)).toBe("Notes shown");
    expect(describeChange(base, at([w("clock", { hidden: true }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock hidden");
    expect(describeChange(base, at([...base.sections, w("todo")]), name)).toBe("Todo added");
    expect(describeChange(base, at(base.sections.slice(1)), name)).toBe("Clock removed");
  });
  it("counts what was done to several at once (#830)", () => {
    const four = at([w("a"), w("b"), w("c"), w("d")]);
    expect(describeChange(four, at([w("a", { hidden: true }), w("b", { hidden: true }), w("c"), w("d")]), name)).toBe("2 cards hidden");
    expect(describeChange(four, at([w("a", { span: 8 }), w("b", { span: 8 }), w("c"), w("d")]), name)).toBe("2 cards' width");
    expect(describeChange(four, at([w("c"), w("d"), w("a"), w("b")]), name)).toBe("several cards' places");
    // Three past one reads as the one's move, unless they're known to be selected.
    expect(describeChange(four, at([w("b"), w("c"), w("d"), w("a")]), name)).toBe("A at position 4 of 4");
    expect(describeChange(four, at([w("b"), w("c"), w("d"), w("a")]), name, undefined, ["b", "c", "d"])).toBe("3 cards' places");
  });
  it("names a spacing or a scale, and says plainly what it can't name", () => {
    expect(describeChange(base, at(base.sections, { gap: 36 }), name)).toBe("card gap 36px");
    expect(describeChange(base, at(base.sections, { topGap: 48 }), name)).toBe("top gap 48px");
    expect(describeChange(base, at(base.sections, { scale: 110 }), name)).toBe("scale 110%");
    expect(describeChange(base, base, name)).toBe("the last change");
  });
});
