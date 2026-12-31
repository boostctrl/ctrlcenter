import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { LIVE_CARD_MS, LIVE_TILE_MS, livePace, useLiveTiles } from "./useLiveTiles";

// #1171: a board's tiles stayed as they were when it was opened.
describe("useLiveTiles", () => {
  let state: DocumentVisibilityState = "visible";
  beforeEach(() => {
    vi.useFakeTimers();
    state = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("draws the board again at the Monitor's pace while it's seen", () => {
    const refresh = vi.fn();
    renderHook(() => useLiveTiles(LIVE_TILE_MS, refresh));
    vi.advanceTimersByTime(LIVE_TILE_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("waits while the tab is hidden, and draws it at once on coming back", () => {
    const refresh = vi.fn();
    renderHook(() => useLiveTiles(LIVE_TILE_MS, refresh));
    state = "hidden";
    vi.advanceTimersByTime(LIVE_TILE_MS * 3);
    expect(refresh).not.toHaveBeenCalled();
    state = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  // #1231: a board of apps alone, one of them with its service's figures.
  it("goes at the Monitor's pace for an app's figures too", () => {
    expect(livePace(["apps"])).toBeNull();
    expect(livePace(["apps"], true)).toBe(LIVE_TILE_MS);
  });

  it("does nothing when it's off: no tiles, or the editor open", () => {
    const refresh = vi.fn();
    const { rerender, unmount } = renderHook(({ every }) => useLiveTiles(every, refresh), { initialProps: { every: null as number | null } });
    vi.advanceTimersByTime(LIVE_TILE_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    rerender({ every: LIVE_TILE_MS });
    unmount();
    vi.advanceTimersByTime(LIVE_TILE_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("goes at the tiles' pace with a tile, a minute's with a card that reads the server, and not at all without (#822)", () => {
    expect(livePace(["clock", "integration", "weather"])).toBe(LIVE_TILE_MS);
    expect(livePace(["api"])).toBe(LIVE_TILE_MS);
    expect(livePace(["attention"])).toBe(LIVE_TILE_MS);
    expect(livePace(["sensors"])).toBe(LIVE_TILE_MS);
    expect(livePace(["todo"])).toBe(LIVE_TILE_MS);
    for (const t of ["weather", "headerCard", "calendar", "feed", "embed", "systemStats", "mediaAdded", "mediaEpisodes", "mediaFilms"]) expect(livePace(["notes", t])).toBe(LIVE_CARD_MS);
    expect(livePace(["clock", "notes", "apps", "bookmarks", "favorites", "countdown", "worldClocks", "greeting", "status"])).toBeNull();
    // Nothing on it yet: a wall screen can be waiting for its first card.
    expect(livePace([])).toBe(LIVE_CARD_MS);
  });
});
