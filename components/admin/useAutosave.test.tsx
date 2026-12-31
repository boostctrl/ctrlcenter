import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { Unreached, UNREACHED } from "./unreached";
import { useAutosave } from "./useAutosave";

// The admin forms' debounced autosave (#289): what it saves, when, and in
// what order.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(save: (v: string) => Promise<void>) {
  return renderHook(({ value }) => useAutosave(value, save, 600), {
    initialProps: { value: "initial" },
  });
}

describe("useAutosave", () => {
  it("never saves the initial value on mount", async () => {
    const save = vi.fn(async () => {});
    const { result } = setup(save);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(save).not.toHaveBeenCalled();
    expect(result.current.status).toBe("idle");
  });

  it("debounces a burst of edits into one save of the last value", async () => {
    const save = vi.fn(async () => {});
    const { result, rerender } = setup(save);
    rerender({ value: "a" });
    rerender({ value: "ab" });
    rerender({ value: "abc" });
    expect(result.current.status).toBe("saving");
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("abc");
    expect(result.current.status).toBe("saved");
  });

  it("keeps saves in order even when an earlier one is slower", async () => {
    const order: string[] = [];
    const save = vi.fn(async (v: string) => {
      await new Promise((r) => setTimeout(r, v === "first" ? 1000 : 10));
      order.push(v);
    });
    const { rerender } = setup(save);
    rerender({ value: "first" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    rerender({ value: "second" });
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(order).toEqual(["first", "second"]);
  });

  it("reports a failed save, and recovers on the next one", async () => {
    let fail = true;
    const save = vi.fn(async () => {
      if (fail) throw new Error("disk full");
    });
    const { result, rerender } = setup(save);
    rerender({ value: "x" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(result.current).toMatchObject({ status: "error", error: "disk full" });
    fail = false;
    rerender({ value: "y" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(result.current.status).toBe("saved");
  });

  it("flushes an edit still in its debounce window on unmount (#103)", async () => {
    const save = vi.fn(async () => {});
    const { rerender, unmount } = setup(save);
    rerender({ value: "unsaved" });
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    // A plain request: keepalive is for the page going away only (#399).
    expect(save).toHaveBeenCalledWith("unsaved", undefined);
  });
});

// The manual option beside every autosave (#589).
describe("useAutosave's Save now", () => {
  it("has nothing to do until something is waiting", async () => {
    const save = vi.fn(async () => {});
    const { result } = setup(save);
    expect(result.current.canSaveNow).toBe(false);
    act(() => result.current.saveNow());
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(save).not.toHaveBeenCalled();
  });

  it("sends an edit still waiting out the pause at once, and only once", async () => {
    const save = vi.fn(async () => {});
    const { result, rerender } = setup(save);
    rerender({ value: "typed" });
    expect(result.current.canSaveNow).toBe(true);
    act(() => result.current.saveNow());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("typed");
    expect(result.current).toMatchObject({ status: "saved", canSaveNow: false });
    // The pause it would have waited out sends nothing more.
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("tries a failed save again", async () => {
    let fail = true;
    const save = vi.fn(async () => {
      if (fail) throw new Error("disk full");
    });
    const { result, rerender } = setup(save);
    rerender({ value: "x" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(result.current).toMatchObject({ status: "error", canSaveNow: true });
    fail = false;
    act(() => result.current.saveNow());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("x");
    expect(result.current).toMatchObject({ status: "saved", error: null, canSaveNow: false });
  });

  it("sends one that never reached the server again once it answers", async () => {
    let up = false;
    vi.stubGlobal("fetch", async () => (up ? Response.json({ ok: true }) : Promise.reject(new TypeError("Failed to fetch"))));
    const save = vi.fn(async () => {
      if (!up) throw new Unreached("Failed to save layout");
    });
    const { result, rerender } = setup(save);
    rerender({ value: "x" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(result.current).toMatchObject({ status: "error", error: UNREACHED, canSaveNow: true });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(save).toHaveBeenCalledTimes(1);
    up = true;
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("x");
    expect(result.current).toMatchObject({ status: "saved", error: null });
    // One the server turned down waits to be asked for.
    save.mockRejectedValueOnce(new Error("Too long"));
    rerender({ value: "y" });
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(save).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ status: "error", error: "Too long" });
  });

  it("keeps a save it started ahead of the edit made after it", async () => {
    const order: string[] = [];
    const save = vi.fn(async (v: string) => {
      await new Promise((r) => setTimeout(r, v === "first" ? 1000 : 10));
      order.push(v);
    });
    const { result, rerender } = setup(save);
    rerender({ value: "first" });
    act(() => result.current.saveNow());
    rerender({ value: "second" });
    act(() => result.current.saveNow());
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(order).toEqual(["first", "second"]);
  });
});

describe("the flush's keepalive (#399)", () => {
  it("sets keepalive only when the page is going away, not on an in-app unmount", async () => {
    const calls: unknown[][] = [];
    const save = vi.fn(async (...args: unknown[]) => {
      calls.push(args);
    });
    const hook = () =>
      renderHook(({ value }) => useAutosave(value, save as (v: string, opts?: { keepalive?: boolean }) => Promise<void>, 600), {
        initialProps: { value: "initial" },
      });
    const a = hook();
    a.rerender({ value: "edited" });
    a.unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(calls).toEqual([["edited", undefined]]);

    const b = hook();
    b.rerender({ value: "leaving" });
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(calls[1]).toEqual(["leaving", { keepalive: true }]);
    b.unmount();
  });

  it("sends an edit before the next page is asked for, and once (#937)", async () => {
    const save = vi.fn(async () => undefined);
    const { rerender, unmount } = renderHook(({ value }) => useAutosave(value, save, 600), { initialProps: { value: "initial" } });
    rerender({ value: "edited" });
    act(() => void window.dispatchEvent(new Event("beforeunload")));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save.mock.calls).toEqual([["edited", { keepalive: true }]]);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledTimes(1);
    unmount();
  });
});
