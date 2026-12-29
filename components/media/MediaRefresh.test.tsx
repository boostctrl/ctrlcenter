import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import MediaRefresh, { MEDIA_REDRAW_MS, SAVING_REDRAW_MS } from "./MediaRefresh";

// The Media page left open on a wall tablet (#840's second try-out): it
// never drew itself again, so a source back from failing still read as
// failing, and "Today" went stale overnight.
// One router for the page's life, as Next's is.
const { refresh, router } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { refresh, router: { refresh } };
});
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => router }));

const hide = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  refresh.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ started: 1 })));
  // 6 PM in New York.
  vi.useFakeTimers({ now: Date.parse("2026-12-17T23:00:00Z") });
});
afterEach(() => {
  cleanup();
  hide(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Media page left open", () => {
  it("draws itself again every couple of minutes while it's on show, and not before", async () => {
    render(<MediaRefresh zone="America/New_York" drawnAt={Date.now()} />);
    await pass(MEDIA_REDRAW_MS - 1_000);
    expect(refresh).not.toHaveBeenCalled();
    await pass(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    await pass(MEDIA_REDRAW_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it("asks for nothing in a background tab, and draws itself once on coming back", async () => {
    render(<MediaRefresh zone="America/New_York" drawnAt={Date.now()} />);
    hide(true);
    await pass(3 * MEDIA_REDRAW_MS);
    expect(refresh).not.toHaveBeenCalled();
    hide(false);
    await pass(0);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("draws itself again at the day's change in the site's zone, once", async () => {
    // Drawn at 11:59:30 PM in New York; its clock looks each minute.
    vi.setSystemTime(Date.parse("2026-12-18T04:59:30Z"));
    render(<MediaRefresh zone="America/New_York" drawnAt={Date.now()} />);
    await pass(30_000);
    expect(refresh).not.toHaveBeenCalled();
    // Past midnight: a new day there, though UTC's changed hours ago.
    await pass(30_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    // Once: the next minute's look, before the two minutes are up, asks
    // for nothing more.
    await pass(59_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("draws itself less often while the browser saves data", async () => {
    vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
    render(<MediaRefresh zone="America/New_York" drawnAt={Date.now()} />);
    await pass(MEDIA_REDRAW_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    await pass(SAVING_REDRAW_MS - MEDIA_REDRAW_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("leaves nothing running once it's gone", async () => {
    const { unmount } = render(<MediaRefresh zone="America/New_York" drawnAt={Date.now()} />);
    unmount();
    await pass(SAVING_REDRAW_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
