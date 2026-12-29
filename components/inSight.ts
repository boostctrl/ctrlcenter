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

// Said on the window once the board has been slid, or put back: what's placed
// by hand on it goes by where it is now.
export const BOARD_SHIFTED = "ctrlcenter:board-shifted";

// Slide the board left by as much as a card is under the panel on a large
// screen (WidgetPanel), so the one being changed is beside it, whole where it
// fits. The board itself stays as it's laid out: narrowed to what the panel
// leaves, its cards would be other widths than they'll have. Done again as the
// window changes, and undone by what this returns.
export function keepBeside(el: HTMLElement, panel: HTMLElement): () => void {
  const root = document.documentElement.style;
  const gap = 24;
  const place = () => {
    root.removeProperty("--board-shift");
    // Under it, below lg, the panel is a sheet (showAbove).
    if (!isLargeNow()) return;
    const card = el.getBoundingClientRect();
    const by = Math.min(card.right + gap - panel.getBoundingClientRect().left, card.left - gap);
    if (by > 0) root.setProperty("--board-shift", `${Math.round(by)}px`);
    window.dispatchEvent(new Event(BOARD_SHIFTED));
  };
  place();
  window.addEventListener("resize", place);
  return () => {
    window.removeEventListener("resize", place);
    root.removeProperty("--board-shift");
    window.dispatchEvent(new Event(BOARD_SHIFTED));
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
