import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOnceBack } from "./unreached";

let up = false;
let asked = 0;
beforeEach(() => {
  vi.useFakeTimers();
  up = false;
  asked = 0;
  vi.stubGlobal("fetch", async () => {
    asked++;
    return up ? Response.json({ ok: true }) : new Response("", { status: 502 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useOnceBack", () => {
  it("runs once the server answers, and asks nothing with nothing waiting", async () => {
    const again = vi.fn();
    const { rerender } = renderHook(({ waiting }) => useOnceBack(waiting, again), { initialProps: { waiting: false } });
    await pass(20_000);
    expect(asked).toBe(0);
    rerender({ waiting: true });
    await pass(20_000);
    expect(asked).toBe(4);
    expect(again).not.toHaveBeenCalled();
    up = true;
    await pass(5_000);
    expect(again).toHaveBeenCalledTimes(1);
    rerender({ waiting: false });
    await pass(60_000);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("asks at once as the browser is back online or in sight, and not while it's neither", async () => {
    const again = vi.fn();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderHook(() => useOnceBack(true, again));
    up = true;
    await pass(20_000);
    expect(asked).toBe(0);
    online.mockReturnValue(true);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await pass(20_000);
    expect(asked).toBe(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await pass(0);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("waits longer each time where the server answers and the save still doesn't get there", async () => {
    up = true;
    const again = vi.fn();
    const { rerender } = renderHook(({ waiting }) => useOnceBack(waiting, again), { initialProps: { waiting: true } });
    const start = Date.now();
    const at: number[] = [];
    again.mockImplementation(() => at.push((Date.now() - start) / 1000));
    for (let i = 0; i < 60; i++) {
      await pass(5_000);
      // Each try is on its way for a moment.
      rerender({ waiting: false });
      rerender({ waiting: true });
    }
    expect(at.slice(0, 6)).toEqual([5, 15, 35, 75, 135, 195]);
    // Seen away since, it isn't held back.
    up = false;
    await pass(5_000);
    up = true;
    at.length = 0;
    await pass(5_000);
    expect(at).toHaveLength(1);
  });
});
