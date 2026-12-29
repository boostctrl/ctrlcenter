import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { SAY_AFTER_MS, SHOW_FOR_MS, useAnnouncer } from "./useAnnouncer";

// What the layout editor says, and when (#1211).
describe("useAnnouncer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const setup = () => {
    const { result } = renderHook(() => useAnnouncer());
    const now = (text: string, of?: string) => {
      act(() => result.current.announce(text, of));
      return result.current.said.text;
    };
    const later = () => {
      act(() => vi.advanceTimersByTime(SAY_AFTER_MS));
      return result.current.said.text;
    };
    return { result, now, later };
  };

  it("says what a held button did once, when it stops", () => {
    const { result, now, later } = setup();
    for (const h of [220, 240, 260]) expect(now(`Notes height ${h} pixels`, "height")).toBe("");
    expect(later()).toBe("Notes height 260 pixels");
    expect(result.current.said.n).toBe(1);
  });

  it("says what's held before anything else, and in its order", () => {
    const { now, later } = setup();
    now("Notes width 9 of 24 columns", "width");
    expect(now("Notes height 220 pixels", "height")).toBe("Notes width 9 of 24 columns");
    expect(now("Notes moved to position 2 of 2")).toBe("Notes height 220 pixels. Notes moved to position 2 of 2");
    expect(later()).toBe("Notes height 220 pixels. Notes moved to position 2 of 2");
  });

  // #1259: only a screen reader had what Undo took back.
  it("keeps what's shown in sight for a while, and starts again with the next", () => {
    const { result } = setup();
    const show = (text: string) => act(() => result.current.show(text));
    show("Undid: Notes hidden");
    expect([result.current.said.text, result.current.shown?.text]).toEqual(["Undid: Notes hidden", "Undid: Notes hidden"]);
    act(() => vi.advanceTimersByTime(SHOW_FOR_MS - 1));
    show("Undid: Notes hidden");
    act(() => vi.advanceTimersByTime(SHOW_FOR_MS - 1));
    expect(result.current.shown?.text).toBe("Undid: Notes hidden");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.shown).toBeNull();
  });

  // #1250: it lay over the corner a card is sized by, and outlasted what was
  // done next.
  it("takes what's shown away when something else is done", () => {
    const { result } = setup();
    document.body.innerHTML = `<button data-history="undo"></button><i></i>`;
    const [undo, card] = document.body.children;
    const still = (done: () => void) => {
      act(() => result.current.show("Undid: Notes hidden"));
      act(done);
      return result.current.shown !== null;
    };
    expect(still(() => card.dispatchEvent(new Event("pointerdown", { bubbles: true })))).toBe(false);
    expect(still(() => card.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })))).toBe(false);
    expect(still(() => result.current.announce("Notes width 9 of 24 columns", "width"))).toBe(false);
    // Another step back puts its own there, and so do its keys.
    expect(still(() => undo.dispatchEvent(new Event("pointerdown", { bubbles: true })))).toBe(true);
    for (const how of [{ key: "Control", ctrlKey: true }, { key: "z", ctrlKey: true }, { key: "Tab" }])
      expect(still(() => card.dispatchEvent(new KeyboardEvent("keydown", { ...how, bubbles: true })))).toBe(true);
    document.body.innerHTML = "";
  });

  // "Undid: Notes height 200 pixels", then "Notes height 220 pixels".
  it("says nothing held after an undo", () => {
    const { result, now, later } = setup();
    now("Notes height 220 pixels", "height");
    act(() => result.current.hush());
    now("Undid: Notes height 200 pixels");
    expect(later()).toBe("Undid: Notes height 200 pixels");
  });
});
