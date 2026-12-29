"use client";

import { useEffect, type RefObject } from "react";
import { gridCells } from "./packGrid";

// The card being read, and where it was: how far its top was from the top of
// the screen, or for one scrolled into, how much of it was above the line.
type Place = { cell: HTMLElement } & ({ top: number } | { into: number });

// Where on the screen reading is taken to be: a third of the way down.
const readingLine = () => window.innerHeight / 3;

// How long after the last scroll the place is noted, and how long after a turn
// the page may still be settling into its other columns.
const RESTED_MS = 150;
const SETTLED_MS = 400;

// Keeps the card being read where it was as a tablet or a phone is turned
// (#1355): the board has other columns then, and the card was off the screen.
// Only a turn: a window being resized is watched as it goes.
export function useKeepPlace(grid: RefObject<HTMLElement | null>, off = false): void {
  useEffect(() => {
    if (off || typeof window.matchMedia !== "function") return;
    const upright = window.matchMedia("(orientation: portrait)");
    const touched = window.matchMedia("(pointer: coarse)");
    let place: Place | null = null;
    let resting: ReturnType<typeof setTimeout> | undefined;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const note = () => {
      place = null;
      // At the top there's nothing to keep.
      if (!grid.current || window.scrollY < 1) return;
      const rows = gridCells(grid.current)
        .map((cell) => ({ cell, box: cell.getBoundingClientRect() }))
        .filter(({ box }) => box.height > 0);
      const line = readingLine();
      const across = rows.filter(({ box }) => box.top <= line && box.bottom > line);
      // Of those across the line, side by side, the one with the most of the
      // screen: a small card beside a big one was kept in its place. A
      // section's card before the section, whose top is further.
      const seen = ({ box }: (typeof rows)[number]) => (Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0)) * box.width;
      const [first, ...others] = across.filter(({ cell }) => !across.some((r) => r.cell !== cell && cell.contains(r.cell)));
      const at = first ? others.reduce((most, r) => (seen(r) > seen(most) ? r : most), first) : rows.find(({ box }) => box.top > line);
      if (at) place = { cell: at.cell, ...(at.box.top < 0 ? { into: (line - at.box.top) / at.box.height } : { top: at.box.top }) };
    };
    const onScroll = () => {
      clearTimeout(resting);
      // The turn scrolls the page too, before it's put back.
      if (settling === undefined) resting = setTimeout(note, RESTED_MS);
    };
    const back = () => {
      if (!place?.cell.isConnected) return;
      const { top, height } = place.cell.getBoundingClientRect();
      window.scrollBy({ top: "into" in place ? top + place.into * height - readingLine() : top - place.top, behavior: "instant" });
    };
    const onTurn = () => {
      if (!touched.matches || !place) return;
      clearTimeout(resting);
      clearTimeout(settling);
      // Once it's laid out, and again when what's in the cards has settled.
      requestAnimationFrame(() => requestAnimationFrame(back));
      settling = setTimeout(() => {
        settling = undefined;
        back();
        note();
      }, SETTLED_MS);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    upright.addEventListener("change", onTurn);
    return () => {
      window.removeEventListener("scroll", onScroll);
      upright.removeEventListener("change", onTurn);
      clearTimeout(resting);
      clearTimeout(settling);
    };
  }, [grid, off]);
}
