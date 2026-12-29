"use client";

import { useId, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from "react";

// One Tab stop for a set of choices, and the arrow keys within it (#795): a
// roving tabindex. Each of the group's items is a button marked
// `data-rove-item`; the one with the keyboard holds the group's Tab stop,
// and when the keyboard is elsewhere the chosen one (aria-pressed,
// aria-checked or a tab's aria-selected) holds it, else the one last used,
// else the current one (today, in a month), else the first. Tiles,
// swatches and segmented choices were a Tab stop each, so getting past a
// gallery of 25 scenes took 25 presses.
//
// `grid`: the items are laid out in rows, and Up and Down go to the item
// drawn above or below rather than the previous or next one. `select`: the
// radio pattern, where the arrows choose as they move (a role="radiogroup"
// promises it). Without it the arrows only move, and Enter or Space
// chooses, as for any button: a choice that applies at once (a theme, a
// palette) mustn't be applied by passing over it.
//
// A group of plain buttons doesn't promise arrow keys the way a radio group
// does, so unless the group is one, it says so in its description: spread
// `props` on the group's element and render `hint` inside it.

const ITEM = "[data-rove-item]";
const GROUP = "[data-rove-group]";

// The group's own items, not those of a group inside it (a theme's editor
// open in the gallery holds groups of its own), and none that's disabled.
export function roveItems(group: HTMLElement): HTMLElement[] {
  return [...group.querySelectorAll<HTMLElement>(ITEM)].filter(
    (el) => el.closest(GROUP) === group && !el.matches(":disabled")
  );
}

const chosen = (el: HTMLElement) => ["aria-pressed", "aria-checked", "aria-selected"].some((a) => el.getAttribute(a) === "true");

// Which item holds the Tab stop: the focused one, else the chosen one, else
// the last one used, else the current one, else the first.
function sync(group: HTMLElement, last: HTMLElement | null, active: Element | null) {
  const items = roveItems(group);
  if (items.length === 0) return;
  const stop =
    items.find((el) => el === active) ??
    items.find(chosen) ??
    (last && items.includes(last) ? last : undefined) ??
    items.find((el) => el.hasAttribute("aria-current")) ??
    items[0];
  for (const el of items) el.tabIndex = el === stop ? 0 : -1;
}

// The item drawn above (dir -1) or below (dir 1): in the nearest row that
// way, the one whose middle is nearest across. A row is what starts within
// half this item's height of the nearest, so a small item set a little
// lower in a tile (an uploaded icon's Delete) is in its tile's row, not a
// row of its own. From one that spans a row of others, the first of them.
// Without a layout to read (a test's document), the
// previous or next one.
function vertical(items: HTMLElement[], from: HTMLElement, dir: 1 | -1): HTMLElement | undefined {
  const r = from.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return items[items.indexOf(from) + dir];
  const middle = r.left + r.width / 2;
  const that = items
    .filter((el) => el !== from)
    .map((el) => {
      const b = el.getBoundingClientRect();
      const across = r.width > b.width * 1.5 ? Math.abs(b.left - r.left) : Math.abs(b.left + b.width / 2 - middle);
      return { el, drawn: b.width > 0 || b.height > 0, down: (b.top - r.top) * dir, across };
    })
    // Drawn, and not in this row or the other way.
    .filter((c) => c.drawn && c.down >= r.height / 2);
  if (that.length === 0) return undefined;
  const nearest = Math.min(...that.map((c) => c.down));
  return that
    .filter((c) => c.down < nearest + r.height / 2)
    .reduce((best, c) => (c.across < best.across ? c : best)).el;
}

export function useRovingFocus<T extends HTMLElement = HTMLDivElement>({
  grid = false,
  select = false,
  hint = "Arrow keys move between them.",
}: { grid?: boolean; select?: boolean; hint?: string | false } = {}) {
  const ref = useRef<T>(null);
  const last = useRef<HTMLElement | null>(null);
  const hintId = useId();

  // After every render: an item may have come, gone or been chosen.
  useLayoutEffect(() => {
    if (ref.current) sync(ref.current, last.current, document.activeElement);
  });

  const onKeyDown = (e: KeyboardEvent<T>) => {
    // A group inside this one has already moved; a modifier is someone
    // else's shortcut.
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const group = ref.current;
    if (!group) return;
    const items = roveItems(group);
    const from = e.target as HTMLElement;
    const at = items.indexOf(from);
    if (at < 0) return;
    // A single row (a segmented control, a radio group) goes round; a grid
    // stops at its ends, which Home and End reach.
    const step = (by: 1 | -1) => (grid ? items[at + by] : items[(at + by + items.length) % items.length]);
    let to: HTMLElement | undefined;
    switch (e.key) {
      case "ArrowRight":
        to = step(1);
        break;
      case "ArrowLeft":
        to = step(-1);
        break;
      case "ArrowDown":
        to = grid ? vertical(items, from, 1) : step(1);
        break;
      case "ArrowUp":
        to = grid ? vertical(items, from, -1) : step(-1);
        break;
      case "Home":
        to = items[0];
        break;
      case "End":
        to = items[items.length - 1];
        break;
      default:
        return;
    }
    // Held even at an end, so the page doesn't scroll instead.
    e.preventDefault();
    if (!to || to === from) return;
    to.focus();
    if (select) to.click();
  };

  const onFocus = (e: FocusEvent<T>) => {
    const group = ref.current;
    const target = e.target as HTMLElement;
    if (!group || !roveItems(group).includes(target)) return;
    last.current = target;
    sync(group, target, target);
  };

  // Leaving the group, the stop goes back to the chosen one.
  const onBlur = (e: FocusEvent<T>) => {
    const group = ref.current;
    if (!group || group.contains(e.relatedTarget as Node | null)) return;
    sync(group, last.current, null);
  };

  return {
    props: {
      ref,
      "data-rove-group": "",
      "aria-describedby": hint ? hintId : undefined,
      onKeyDown,
      onFocus,
      onBlur,
    },
    // Hidden, but still the group's description.
    hint: hint ? (
      <span id={hintId} hidden>
        {hint}
      </span>
    ) : null,
  };
}
