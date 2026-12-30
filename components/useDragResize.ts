"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useUndoGesture } from "./useUndoHistory";
import {
  GRID_COLUMNS,
  MIN_WIDGET_HEIGHT,
  MAX_WIDGET_HEIGHT,
  WIDGET_HEIGHT_STEP,
  spanWithin,
} from "@/lib/layout";

// Direct-manipulation resize for a widget cell in the layout editor (#312):
// the right edge drags the column span, the bottom edge the height, and any
// of the four corners both (#343). Pointer-based (mouse/pen/touch); the steppers and
// the arrow keys remain the keyboard/precise path. Start values are captured
// on pointerdown and the pointer is captured, so a re-render mid-drag (each
// onSpan/onHeight fires one) never drops the gesture. One drag is one undo
// step, and the autosave waits for it to end (#314).
//
// A height drag snaps to the stepper's step, and back to automatic when it
// comes near the content's own height — the way out of an explicit height
// that used to need the Auto button.

export type ResizeKind = "width" | "height" | "corner";
// Which corner a diagonal drag holds. Pulling a corner away from the card
// grows it, so the left corners read the pointer's x mirrored and the top
// corners its y — the card itself still grows from its place in the grid.
export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export const CORNERS: Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
export type ResizeDrag = {
  kind: ResizeKind;
  span: number;
  // undefined = automatic.
  height: number | undefined;
  // Where the card ends, on screen, while that's level with one beside it.
  levelAt: number | undefined;
  // The pointer, for the value badge that follows it.
  x: number;
  y: number;
  // For the column guides: the first column the card starts in, and the
  // grid's left edge, width and column gap on screen.
  startColumn: number;
  grid: { left: number; width: number; gap: number };
} | null;

// How close to the content's own height snaps back to automatic.
export const AUTO_SNAP_PX = 12;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// How close to a card beside it a height drag comes level with it (#1211).
export const LEVEL_SNAP_PX = 6;

// The height a drag lands on: within AUTO_SNAP_PX of the content's own
// height is automatic, near one that's level with a card beside it is that,
// otherwise the nearest step, inside the range. A card shorter by itself
// than the least height that can be set is automatic to halfway there.
export function snapHeight(raw: number, natural: number, level: readonly number[] = []): number | undefined {
  if (Math.abs(raw - natural) <= AUTO_SNAP_PX || (natural < MIN_WIDGET_HEIGHT && raw < (natural + MIN_WIDGET_HEIGHT) / 2)) return undefined;
  const beside = level.find((h) => Math.abs(raw - h) <= LEVEL_SNAP_PX);
  if (beside !== undefined) return beside;
  return clamp(Math.round(raw / WIDGET_HEIGHT_STEP) * WIDGET_HEIGHT_STEP, MIN_WIDGET_HEIGHT, MAX_WIDGET_HEIGHT);
}

// The next height one step up or down from what's on screen (#1211): the next
// 20px step, or a card's beside it where that comes first, so a clock can be
// made level with the 145px header card it's next to. None past the range:
// a 48px clock can't be made shorter.
export function stepHeight(from: number, dir: 1 | -1, level: readonly number[] = []): number | undefined {
  const steps = [...level];
  // One that near a level height isn't a step of its own: 618px, then 620.
  for (let h = MIN_WIDGET_HEIGHT; h <= MAX_WIDGET_HEIGHT; h += WIDGET_HEIGHT_STEP) if (!level.some((l) => Math.abs(l - h) <= LEVEL_SNAP_PX)) steps.push(h);
  // Past a pixel, as a measured height isn't whole.
  const past = steps.filter((h) => (dir > 0 ? h > from + 1 : h < from - 1));
  return past.length === 0 ? undefined : dir > 0 ? Math.min(...past) : Math.max(...past);
}

// The heights that would end this card level with each one to its side,
// wherever that starts: where it starts level with this one, give or take
// one of the board's 4px tracks (packGrid; the header row's cards are
// centred in theirs), its own height. None on a phone, where cards stack.
export function levelHeights(frame: HTMLElement): number[] {
  const f = frame.getBoundingClientRect();
  const heights = [...(frame.parentElement?.querySelectorAll<HTMLElement>(":scope > [data-widget-id]") ?? [])].flatMap((card) => {
    if (card === frame) return [];
    const b = card.getBoundingClientRect();
    if (b.left < f.right && b.right > f.left) return [];
    const h = Math.round(Math.abs(b.top - f.top) <= 4 ? b.height : b.bottom - f.top);
    return h >= MIN_WIDGET_HEIGHT && h <= MAX_WIDGET_HEIGHT ? [h] : [];
  });
  return [...new Set(heights)];
}

// The width, in columns, that takes all the empty space to a card's right
// (#1259): up to the next card there, or the board's edge. By the places the
// board gave its cards (packGrid): it packs them up the columns, and going by
// their order as if each row wrapped left space beside a card, or saw none.
// One that's beside it for no more than the 48px packGrid levels a row by isn't
// in the way, as it's as good as over or under it, unless it starts level: a
// greeting's whole height is no more than that.
export function fillSpan(frame: HTMLElement): number {
  const TRACKS = 48 / 4;
  const placed = (el: HTMLElement) => {
    const [col, row] = [Number(el.style.gridColumnStart), Number(el.style.gridRowStart)];
    const [span, rows] = [getComputedStyle(el).gridColumnEnd, el.style.gridRowEnd].map((s) => Number(/span (\d+)/.exec(s)?.[1]));
    return { col, row, end: col + span, foot: row + rows };
  };
  const at = placed(frame);
  const beside = [...((frame.parentElement?.children ?? []) as HTMLCollectionOf<HTMLElement>)].flatMap((el) => {
    const other = placed(el);
    return el !== frame && other.col >= at.end && Math.min(at.foot, other.foot) - Math.max(at.row, other.row) > (other.row === at.row ? 0 : TRACKS) ? [other.col] : [];
  });
  return Math.min(GRID_COLUMNS + 1, ...beside) - at.col;
}

// The content's own height, measured by lifting the explicit height for a
// moment (synchronously, so nothing paints in between).
export function naturalHeight(el: HTMLElement): number {
  const height = el.style.height;
  const variable = el.style.getPropertyValue("--widget-height");
  // What a card of that height is drawn with, its padding among it.
  const cut = ["widget-short", "widget-low", "widget-least", "widget-low-wide", "widget-least-wide"].filter((c) => el.classList.contains(c));
  el.style.height = "";
  el.style.removeProperty("--widget-height");
  el.classList.remove(...cut);
  const natural = el.getBoundingClientRect().height;
  el.style.height = height;
  if (variable) el.style.setProperty("--widget-height", variable);
  el.classList.add(...cut);
  return natural;
}

export function useDragResize({
  span,
  height,
  onSpan,
  onHeight,
}: {
  span: number;
  height: number | undefined;
  // `from`: how wide it was as the drag began.
  onSpan: (span: number, from: number) => void;
  onHeight: (height: number | undefined) => void;
}) {
  // The cell's root (its parent is the grid — used to size a column) and the
  // live preview (measured for the content's own height).
  const frameRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<ResizeDrag>(null);
  const gesture = useUndoGesture();
  // How to end the drag in progress, if any. A handle that unmounts mid-drag
  // never gets its pointerup, so the drag ends here instead — else its undo
  // gesture would stay open and the editor's autosave, which waits for it,
  // would stop following edits (#400).
  const endRef = useRef<(() => void) | null>(null);
  useEffect(() => () => endRef.current?.(), []);

  function begin(kind: ResizeKind, e: React.PointerEvent<HTMLElement>, corner: Corner = "bottom-right") {
    const frame = frameRef.current;
    const grid = frame?.parentElement;
    const preview = previewRef.current;
    if (!frame || !grid || !preview || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    // Capture is a nicety: a pointer that isn't active (a synthetic press)
    // makes it throw, and the drag still works without it.
    try {
      handle.setPointerCapture?.(e.pointerId);
    } catch {}
    const colGap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const gridRect = grid.getBoundingClientRect();
    // Stride = one column plus one gap, so a full-width drag walks all 24.
    const stride = (gridRect.width - (GRID_COLUMNS - 1) * colGap) / GRID_COLUMNS + colGap || 1;
    const startColumn = clamp(Math.round((frame.getBoundingClientRect().left - gridRect.left) / stride), 0, GRID_COLUMNS - 1);
    const natural = naturalHeight(preview);
    // The heights it would end level at, and those let go of for this drag.
    let level = levelHeights(frame);
    const gone = new Set<number>();
    // From what's on screen, so the edge stays under the pointer: a 48px
    // greeting taken from the least height ran 32px ahead of it.
    const startHeight = height ?? natural;
    const gridBox = { left: gridRect.left, width: gridRect.width, gap: colGap };
    const startX = e.clientX;
    const startY = e.clientY;
    const signX = corner.endsWith("left") ? -1 : 1;
    const signY = corner.startsWith("top") ? -1 : 1;
    let curSpan = span;
    let curHeight = height;

    // The size for the pointer's place, on the board as that size leaves it.
    // A card grown or widened moves the ones after it, so one it was level
    // with can be gone: then that height's let go of, and it's sized again.
    const size = (ev: PointerEvent, tries = 8) => {
      const nextSpan = kind === "height" ? curSpan : spanWithin(span + Math.round((signX * (ev.clientX - startX)) / stride), span);
      const nextHeight = kind === "width" ? curHeight : snapHeight(startHeight + signY * (ev.clientY - startY), natural, level);
      if (nextSpan === curSpan && nextHeight === curHeight) return;
      // Drawn and laid out at once (useGridLayout), to be measured.
      flushSync(() => {
        if (nextSpan !== curSpan) onSpan(nextSpan, span);
        if (nextHeight !== curHeight) onHeight(nextHeight);
      });
      [curSpan, curHeight] = [nextSpan, nextHeight];
      if (kind === "width") return;
      const now = levelHeights(frame);
      const was = curHeight;
      if (was !== undefined && level.includes(was) && !now.some((h) => Math.abs(h - was) <= 1)) gone.add(was);
      level = now.filter((h) => !gone.has(h));
      if (tries > 0) size(ev, tries - 1);
    };
    const move = (ev: PointerEvent) => {
      size(ev);
      const levelAt =
        kind !== "width" && curHeight !== undefined && level.includes(curHeight) ? frame.getBoundingClientRect().top + curHeight : undefined;
      setDrag({ kind, span: curSpan, height: curHeight, levelAt, x: ev.clientX, y: ev.clientY, startColumn, grid: gridBox });
    };
    // Escape puts the card back as it was. The editor's own Escape stands
    // down meanwhile (data-editor-resizing, useLayoutEditor).
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      // Each card its own size, where several were sized together (#830).
      if (gesture.restore) gesture.restore();
      else {
        if (curSpan !== span) onSpan(span, span);
        if (curHeight !== height) onHeight(height);
      }
      up();
    };
    const up = () => {
      if (endRef.current === up) endRef.current = null;
      window.removeEventListener("keydown", key, true);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      handle.removeEventListener("lostpointercapture", up);
      setDrag(null);
      gesture.end();
    };
    gesture.begin();
    endRef.current = up;
    setDrag({ kind, span, height, levelAt: undefined, x: e.clientX, y: e.clientY, startColumn, grid: gridBox });
    // The pointer is captured by the handle, so its events keep coming here
    // wherever the pointer goes — and losing the capture (the handle taken
    // out of the document, say) ends the drag like a release would (#400).
    window.addEventListener("keydown", key, true);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
    handle.addEventListener("lostpointercapture", up);
  }

  return {
    frameRef,
    previewRef,
    drag,
    widthHandle: { onPointerDown: (e: React.PointerEvent<HTMLElement>) => begin("width", e) },
    heightHandle: { onPointerDown: (e: React.PointerEvent<HTMLElement>) => begin("height", e) },
    cornerHandle: (corner: Corner) => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => begin("corner", e, corner),
    }),
  };
}
