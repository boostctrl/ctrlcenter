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

  // "Undid: Notes height 200 pixels", then "Notes height 220 pixels".
  it("says nothing held after an undo", () => {
    const { result, now, later } = setup();
    now("Notes height 220 pixels", "height");
    act(() => result.current.hush());
    now("Undid: Notes height 200 pixels");
    expect(later()).toBe("Undid: Notes height 200 pixels");
  });
});
