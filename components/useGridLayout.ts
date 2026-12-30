"use client";

import { useEffect, useLayoutEffect } from "react";
import { gridCells, packGrid, type Prepacked } from "./packGrid";
import { LARGE_QUERY, TABLET_QUERY } from "./useIsLarge";

const packHere = (grid: HTMLElement, gap: number, linear: boolean) =>
  packGrid(grid, gap, window.matchMedia(TABLET_QUERY).matches && !linear, !window.matchMedia(LARGE_QUERY).matches);

// The grids PackFirst has just laid out.
const packed = new WeakSet<HTMLElement>();

// Lays the grid out when what it's drawn from changes, before anything on a
// card measures where it is now: rendered over the cards, its effect runs
// before theirs. Each card has a place of its own, so until then a card that
// moved is still where it was, and its toolbar, or the page scrolling along
// with it, went by that. `drawn`: the hook's signature and the order.
export function PackFirst({ grid, gap, drawn, linear }: { grid: React.RefObject<HTMLDivElement | null>; gap: number; drawn: string; linear: boolean }) {
  useLayoutEffect(() => {
    // Not there yet the first time: the hook does it.
    if (!grid.current || typeof ResizeObserver === "undefined") return;
    packHere(grid.current, gap, linear);
    packed.add(grid.current);
  }, [grid, gap, drawn, linear]);
  return null;
}

// Owns the dashboard grid's vertical layout so React and this effect never
// fight over the same inline style. React sets each cell's explicit height
// (style.height) and data-space-* attributes; this effect sets everything else
// — the grid's auto-rows and row-gap, and each cell's place, row-span and
// margins.
//
// Two modes, by viewport (identical in the editor and the live page, so the
// editor previews exactly what ships):
//  • pack (md+): masonry. Rows become a fine track (4px) with no row-gap,
//    and each cell gets a row-span from its measured height plus the grid gap
//    and its own top/bottom space, so cards pack up the columns yet keep an
//    even, tunable gap. Each is given its place too, so cards stay in the
//    order they're in whichever is a little taller (#1187). On a tablet held
//    upright (md to lg) a card is half the board or all of it (#1173).
//  • linear (below md): a plain single-column grid — row-gap provides the
//    spacing and a cell's space is applied as margins.
//
// Explicit heights work in both modes: React sizes the cell, we just measure it
// (pack) or leave it (linear). A cell taller than its content gives the card
// presence; the header widgets center their content in it (see Dashboard).
// Each pass is packGrid's, which the board also runs as an inline script
// before this has loaded (#957).
export function useGridLayout(
  ref: React.RefObject<HTMLDivElement | null>,
  gap: number,
  // Bumps whenever gap / widths / heights / per-side space / the order / edit
  // mode / the cell set change, so the layout is recomputed for the new values.
  signature: string,
  // One column, whatever the screen: the editor's picture of a phone (#828).
  linear = false
) {
  // Before the paint: a card made wider kept the place its old width had
  // until this ran.
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || typeof ResizeObserver === "undefined") return;
    const sizes = [window.matchMedia(TABLET_QUERY), window.matchMedia(LARGE_QUERY)];
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    let frame = 0;

    const layout = () => packHere(grid, gap, linear);
    // The inline script's passes before this took over (#957) stop here.
    (grid as Prepacked).__prepack?.disconnect();

    // What everything measured once a changed card had its room.
    let laid = "";
    const measured = () =>
      [grid.clientWidth, ...gridCells(grid).map((cell) => { const { width, height } = cell.getBoundingClientRect(); return `${width}x${height}`; })].join();
    // A card that grows has its room before the paint, which an observer is
    // told ahead of: a frame later, it was painted over the card under it
    // (#1490). What that moves is left until the next frame, as a browser
    // reports a size changed again in the same one as an error, and what's
    // observed anew is told of whether it changed or not.
    const resized = () => {
      if (measured() === laid) return;
      layout();
      laid = measured();
      ro?.disconnect();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(watch);
    };

    const watch = () => {
      ro?.disconnect();
      ro = new ResizeObserver(resized);
      ro.observe(grid);
      for (const cell of gridCells(grid)) ro.observe(cell);
    };
    const observe = () => {
      watch();
      layout();
    };

    watch();
    if (!packed.delete(grid)) layout();
    mo = new MutationObserver(observe); // cells come and go (shown/hidden/filtered)
    mo.observe(grid, { childList: true });
    for (const inner of grid.querySelectorAll("[data-area-grid]")) mo.observe(inner, { childList: true });
    for (const mq of sizes) mq.addEventListener("change", observe);

    // Only the observers stop here. The inline styles stay until the next
    // pass rewrites them (a signature change re-runs this effect, and its
    // layout() resets every one of them): stripping them between the two
    // would collapse the grid exactly as described above, before the lock
    // in layout() is in place. The unmount effect below takes them off.
    return () => {
      for (const mq of sizes) mq.removeEventListener("change", observe);
      ro?.disconnect();
      mo?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, gap, signature, linear]);

  // Leave the grid as React rendered it once this hook is gone.
  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    return () => {
      for (const el of [grid, ...grid.querySelectorAll<HTMLElement>("[data-area-grid]")])
        for (const prop of ["grid-auto-rows", "row-gap", "min-height", "margin-bottom"]) el.style.removeProperty(prop);
      for (const cell of gridCells(grid))
        for (const prop of ["margin-top", "margin-right", "margin-bottom", "margin-left", "grid-row-start", "grid-row-end", "grid-column-start", "grid-column-end", "position"])
          cell.style.removeProperty(prop);
    };
  }, [ref]);
}
