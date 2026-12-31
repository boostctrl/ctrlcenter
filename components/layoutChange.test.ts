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
    expect(describeChange(base, at([w("clock"), w("news"), w("media"), w("notes", { hidden: true })]), name)).toBe("News and Media have swapped back");
    expect(describeChange(base, at([w("news"), w("clock"), w("media"), w("notes", { hidden: true })]), name)).toBe("News is at position 1 of 3 again");
    // Redone, on a phone too (#1250).
    const redone = at([w("clock"), w("news"), w("media"), w("notes", { hidden: true })]);
    const phone = ["clock", "news", "media"].map((widget) => ({ widget, hidden: false }));
    expect(describeChange(base, redone, name, undefined, [], true)).toBe("News and Media have swapped again");
    expect(describeChange(base, { ...base, phone }, name, undefined, [], true)).toBe("on phones, News and Media have swapped again");
    // Counted as the live page counts: an empty card isn't on it.
    const empty = (x: LayoutWidget) => !x.hidden && x.id !== "clock";
    expect(describeChange(base, at([w("clock"), w("news"), w("notes", { hidden: true }), w("media")]), name, empty)).toBe("News and Media have swapped back");
    expect(describeChange(at([w("clock"), w("a"), w("b"), w("c")]), at([w("clock"), w("b"), w("c"), w("a")]), name, empty)).toBe("A is at position 3 of 3 again");
  });
  it("names a resize, a card shown or hidden, added or removed", () => {
    expect(describeChange(base, at([w("clock", { span: 8 }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock is 8 of 24 columns wide again");
    expect(describeChange(base, at([w("clock", { height: 160 }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock is 160 pixels tall again");
    expect(describeChange(base, at([w("clock"), w("media"), w("news"), w("notes")]), name)).toBe("Notes shown again");
    expect(describeChange(base, at([w("clock", { hidden: true }), w("media"), w("news"), w("notes", { hidden: true })]), name)).toBe("Clock is hidden now");
    expect(describeChange(base, at([...base.sections, w("todo")]), name)).toBe("Todo is back");
    expect(describeChange(base, at(base.sections.slice(1)), name)).toBe("Clock is gone");
  });
  it("counts what was done to several at once (#830)", () => {
    const four = at([w("a"), w("b"), w("c"), w("d")]);
    expect(describeChange(four, at([w("a", { hidden: true }), w("b", { hidden: true }), w("c"), w("d")]), name)).toBe("2 cards are hidden now");
    expect(describeChange(four, at([w("a", { span: 8 }), w("b", { span: 8 }), w("c"), w("d")]), name)).toBe("2 cards are as wide as they were");
    expect(describeChange(four, at([w("c"), w("d"), w("a"), w("b")]), name)).toBe("several cards are where they were");
    // Three past one reads as the one's move, unless they're known to be selected.
    expect(describeChange(four, at([w("b"), w("c"), w("d"), w("a")]), name)).toBe("A is at position 4 of 4 again");
    expect(describeChange(four, at([w("b"), w("c"), w("d"), w("a")]), name, undefined, ["b", "c", "d"])).toBe("3 cards are where they were");
    // Several copied at once (#1313), taken back and made again.
    const seven = at([...four.sections, w("e"), w("f"), w("g")]);
    expect(describeChange(seven, four, name)).toBe("3 cards are gone");
    expect(describeChange(four, seven, name, undefined, [], true)).toBe("3 cards are back");
  });
  it("says a change to phones alone is on phones (#828)", () => {
    const on = (phone?: EditableLayout["phone"]) => at(base.sections, { phone });
    expect(describeChange(on(), on([{ widget: "clock", hidden: true }, { widget: "media" }, { widget: "news" }]), name)).toBe("on phones, Clock is hidden now");
    expect(describeChange(on([{ widget: "clock", hidden: true }]), on([{ widget: "clock" }, { widget: "news" }]), name)).toBe("on phones, Clock shown again");
    expect(describeChange(on([{ widget: "news" }]), on(), name)).toBe("phones follow the wide screen again");
    // A whole arrangement, back by undoing its reset.
    expect(describeChange(on(), on([{ widget: "news" }, { widget: "clock", hidden: true }]), name)).toBe("phones have their own arrangement again");
  });
  it("names a section, and its cards in and out of it (#829)", () => {
    const areas = [{ id: "s", title: "Films" }];
    const none = at([w("a"), w("b"), w("c"), w("d")]);
    const some = at([w("a"), w("b", { area: "s" }), w("c", { area: "s" }), w("d")], { areas });
    expect(describeChange(none, some, name)).toBe("Films is a section again");
    expect(describeChange(some, none, name)).toBe("Films is no longer a section");
    // Two of them, back with the rest of what Reset had changed.
    const two = at([w("a", { area: "t" }), w("b", { area: "s", height: 300 }), w("c", { area: "s" }), w("d")], { areas: [...areas, { id: "t", title: "News" }] });
    expect(describeChange(none, two, name)).toBe("Films and News are sections again, and more changed with it");
    // Hidden or shown whole.
    const away = at([w("a"), w("b", { area: "s", hidden: true }), w("c", { area: "s", hidden: true }), w("d")], { areas });
    expect(describeChange(away, some, name)).toBe("Films shown again, with its 2 cards");
    expect(describeChange(some, away, name)).toBe("Films is hidden now, with its 2 cards");
    expect(describeChange(away, at([w("a"), w("b", { area: "s" }), w("c", { area: "s", hidden: true }), w("d")], { areas }), name)).toBe("B shown again");
    expect(describeChange(some, { ...some, areas: [{ id: "s", title: "Cinema" }] }, name)).toBe("the section is named Cinema again");
    expect(describeChange(some, { ...some, areas: [{ ...areas[0], collapsed: true }] }, name)).toBe("Films starts closed again");
    expect(describeChange(some, at([w("a"), w("b", { area: "s" }), w("c"), w("d")], { areas }), name)).toBe("C is out of Films again");
    expect(describeChange(some, at([w("b", { area: "s" }), w("c", { area: "s" }), w("a", { area: "s" }), w("d", { area: "s" })], { areas }), name)).toBe("2 cards are in Films again");
    // Its place among what's beside it, and a card's within it.
    expect(describeChange(some, at([w("a"), w("c", { area: "s" }), w("b", { area: "s" }), w("d")], { areas }), name)).toBe("C and B have swapped back");
    expect(describeChange(some, at([w("b", { area: "s" }), w("c", { area: "s" }), w("a"), w("d")], { areas }), name)).toBe("Films and A have swapped back");
    expect(describeChange(some, at([w("a"), w("d"), w("b", { area: "s" }), w("c", { area: "s" })], { areas }), name)).toBe("D and Films have swapped back");
    const five = at([w("b", { area: "s" }), w("c", { area: "s" }), w("a"), w("d")], { areas });
    expect(describeChange(five, at([w("a"), w("d"), w("b", { area: "s" }), w("c", { area: "s" })], { areas }), name)).toBe("Films is at position 3 of 3 again");
    expect(describeChange(five, at([w("d"), w("b", { area: "s" }), w("c", { area: "s" }), w("a")], { areas }), name)).toBe("D is at position 1 of 3 again");
  });
  it("names a spacing or a scale, and says plainly what it can't name", () => {
    expect(describeChange(base, at(base.sections, { gap: 36 }), name)).toBe("the card gap is 36px again");
    expect(describeChange(base, at(base.sections, { topGap: 48 }), name)).toBe("the top gap is 48px again");
    expect(describeChange(base, at(base.sections, { scale: 110 }), name)).toBe("the scale is 110% again");
    expect(describeChange(base, base, name)).toBe("the last change");
  });
});
