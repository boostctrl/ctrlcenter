// Where a row's menu goes (#846), from where it opened: under its button and
// in line with the button's edge. It stays on the part of the screen that can
// be seen and tapped (`view`: between a phone's two bars).
type Box = { top: number; bottom: number; left: number; right: number };

// Between the menu and its button, and the edge of the screen.
const GAP = 4;
const EDGE = 8;
// However little room there is, two lines and the top of a third.
const MIN_HEIGHT = 96;

export type MenuPlacement = {
  // Over the button, not under it.
  up: boolean;
  // Sideways, in pixels.
  shift: number;
  // Shorter than it opened, and scrolling, when neither side holds all of it.
  maxHeight: number | null;
};

export function menuPlacement(button: Pick<Box, "top" | "bottom">, menu: Box, view: Box): MenuPlacement {
  const height = menu.bottom - menu.top;
  const below = view.bottom - EDGE - (button.bottom + GAP);
  const above = button.top - GAP - (view.top + EDGE);
  const up = height > below && above > below;
  const room = up ? above : below;
  const left = view.left + EDGE;
  const right = view.right - EDGE;
  return {
    up,
    shift: menu.left < left ? left - menu.left : menu.right > right ? Math.max(right - menu.right, left - menu.left) : 0,
    maxHeight: height > room ? Math.max(room, MIN_HEIGHT) : null,
  };
}

// The part of the screen a menu can use: not under the admin's bar along the
// top on a phone, nor the bottom bar (neither has a size where it's hidden).
function menuView(): Box {
  const box = (selector: string) => {
    const b = document.querySelector(selector)?.getBoundingClientRect();
    return b && b.height > 0 ? b : null;
  };
  return {
    top: Math.max(0, box("[data-admin-bar]")?.bottom ?? 0),
    bottom: box("[data-bottom-bar]")?.top ?? window.innerHeight,
    left: 0,
    right: document.documentElement.clientWidth,
  };
}

// Puts an opened menu in its place, before it's painted.
export function placeMenu(button: HTMLElement, menu: HTMLElement) {
  const { up, shift, maxHeight } = menuPlacement(button.getBoundingClientRect(), menu.getBoundingClientRect(), menuView());
  if (up) Object.assign(menu.style, { top: "auto", bottom: "100%", marginTop: "0", marginBottom: `${GAP}px` });
  if (shift !== 0) menu.style.translate = `${shift}px 0`;
  if (maxHeight !== null) menu.style.maxHeight = `${maxHeight}px`;
}
