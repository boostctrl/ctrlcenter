"use client";

import { useEffect } from "react";

// How often a board with integration tiles, a card of sensors, one of what
// needs a look or a list someone else may be ticking is drawn again while it's open:
// the Monitor's pace, whose cache answers within it (lib/monitor.ts), so
// the services are asked no more often for it.
export const LIVE_TILE_MS = 30_000;
// How often a board whose cards read something on the server (the
// weather, the sky, a calendar, a feed, whether a page lets itself be framed, the
// server's own figures) is drawn again:
// each is cached there for longer, so this only shows what it already has
// (#822: a wall tablet's board stayed as it was when it was opened).
export const LIVE_CARD_MS = 60_000;

const TILE_TYPES = new Set(["integration", "sensors", "api", "attention", "todo"]);
const CARD_TYPES = new Set(["weather", "sky", "headerCard", "calendar", "feed", "embed", "systemStats", "mediaAdded", "mediaEpisodes", "mediaFilms"]);

// How often a board with these cards on it is drawn again, or null when
// nothing on it changes on the server. One with none yet is, for what's put
// on it: a wall screen can be waiting there for its board to be filled (#1193).
// `figures`: an app's card has its service's (#1231), which are a tile's.
export function livePace(types: readonly string[], figures = false): number | null {
  if (figures || types.some((t) => TILE_TYPES.has(t))) return LIVE_TILE_MS;
  if (types.length === 0 || types.some((t) => CARD_TYPES.has(t))) return LIVE_CARD_MS;
  return null;
}

// A board's integration tiles kept current while the page is open and
// seen (#1171: a phone or a wall screen left open showed what was playing
// when it was opened). Not while the tab is hidden; on coming back to it
// after a while, at once.
export function useLiveTiles(every: number | null, refresh: () => void): void {
  useEffect(() => {
    if (!every) return;
    let last = Date.now();
    const draw = () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      refresh();
    };
    const timer = setInterval(draw, every);
    const back = () => {
      if (Date.now() - last >= every) draw();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [every, refresh]);
}
