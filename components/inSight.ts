import { isLargeNow } from "./useIsLarge";

// What the page itself keeps clear at its foot, for a phone's bottom bar or a
// save line that sticks (app/globals.css, useClearOfFocus): a margin of an
// element's own adds to it.
export const footPadding = (): number => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;

// Scroll a card to the top of what a sheet leaves of a small screen, under the
// tag on its frame (WidgetPanel): beneath the sheet, a card whose look was being
// chosen couldn't be seen (#1324).
export function showAbove(el: HTMLElement) {
  el.style.scrollMarginTop = "calc(1.5rem + env(safe-area-inset-top))";
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
}

// Said on the window once the board has been slid, or put back, or a card's
// settings have come beside it or gone: what's placed by hand on it goes by
// where it is now, and by the room there is.
export const BOARD_SHIFTED = "ctrlcenter:board-shifted";

// Slide the board left by as much as a card is under the panel on a large
// screen (WidgetPanel), so the one being changed is beside it, whole where it
// fits. The board itself stays as it's laid out: narrowed to what the panel
// leaves, its cards would be other widths than they'll have. Done again as the
// window changes, and with `again` as the card goes elsewhere on the board: one
// at the right, made wider, dropped to the left, off the screen (#1250). Undone
// by `putBack`.
export function keepBeside(find: () => HTMLElement | null, panel: HTMLElement): { again: () => void; putBack: () => void } {
  const root = document.documentElement.style;
  const gap = 24;
  let shift = 0;
  const slide = (by: number) => {
    if (by === shift) return;
    shift = by;
    if (by > 0) root.setProperty("--board-shift", `${by}px`);
    else root.removeProperty("--board-shift");
    window.dispatchEvent(new Event(BOARD_SHIFTED));
  };
  const again = () => {
    // Under it, below lg, the panel is a sheet (showAbove).
    if (!isLargeNow()) return slide(0);
    // Where the card is with the board not slid.
    const card = find()?.getBoundingClientRect();
    if (!card) return;
    const by = Math.min(card.right + shift + gap - panel.getBoundingClientRect().left, card.left + shift - gap);
    slide(Math.max(0, Math.round(by)));
  };
  again();
  window.addEventListener("resize", again);
  return {
    again,
    putBack: () => {
      window.removeEventListener("resize", again);
      slide(0);
    },
  };
}

// Scroll a card of the layout editor into sight. On a phone the editor's bar
// is docked at the foot of the screen and grows with the controls of the card
// picked, so the room it takes is measured rather than known (#1312).
export function bringIntoSight(el: HTMLElement, smooth = false) {
  const bar = document.querySelector("[data-editor-bar]")?.getBoundingClientRect();
  // With what the keys do under it, where that shows (#1355).
  const hint = el.querySelector<HTMLElement>(":scope > [data-key-hint]")?.offsetHeight ?? 0;
  el.style.scrollMarginBottom = bar ? `${Math.max(0, Math.round(window.innerHeight - bar.top + 16 + hint - footPadding()))}px` : "";
  const still = !smooth || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
}
