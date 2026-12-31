// A kiosk's ways (#548): a board on a wall tablet, as a visitor sees it, with
// no page chrome. Pure, for the client component and its tests.

// The night dims the screen: from 22:00 to 07:00 on the tablet's own clock.
export const NIGHT_FROM = 22;
export const NIGHT_TO = 7;
export const isNight = (hour: number): boolean => hour >= NIGHT_FROM || hour < NIGHT_TO;

// The slow drift that keeps a fixed layout from burning in: a few pixels
// around a small square, a step every few minutes.
export const DRIFT = [
  [0, 0],
  [6, 0],
  [6, 6],
  [0, 6],
  [-6, 6],
  [-6, 0],
  [-6, -6],
  [0, -6],
  [6, -6],
] as const;
// How far the drift moves the page at the most, in any direction.
export const DRIFT_MOST = 6;
export const driftAt = (step: number): readonly [number, number] => DRIFT[((step % DRIFT.length) + DRIFT.length) % DRIFT.length];

// How long a corner is held to leave, and how long the pointer rests before
// it hides.
export const HOLD_MS = 3000;
export const IDLE_MS = 3000;

// Each corner a hold there leaves by reaches this far in from its edges.
// What can be pressed on a kiosk's own view stands clear of them by the
// drift and a little more (--kiosk-clear): a hold on the Hold button, in
// a corner, left the wall screen (#819).
export const CORNER_PX = 80;
export const CORNER_CLEAR_PX = CORNER_PX + DRIFT_MOST + 8;

// The board this browser last showed as a wall screen (#819): its id. On
// every board, the way back to it is offered, and taken by itself after
// RETURN_MS untouched. Only a family member who left the wall screen by
// holding a corner, by chance or to look at the board, is to find it as it
// was without retyping the address. LEFT_WALL_KEY, for this tab alone:
// it was just left, so the board's notice takes the keyboard.
export const WALL_KEY = "ctrlcenter:wall-screen";
export const LEFT_WALL_KEY = "ctrlcenter:left-wall-screen";
export const RETURN_MS = 10 * 60_000;

// The same, for a link on the wall followed before the page's own code has
// come, which a tablet takes a few seconds over (#1477): it left with nothing
// remembered, and stayed where it went. An inline script, so it says for
// itself which links leave (leavesBy, in Kiosk). It outlasts the wall it came
// with, so it reads which one is on show, if any, from the page.
export const WALL_ATTR = "data-wall";
export const EARLY_LEAVE_SCRIPT =
  `document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]"),w=document.querySelector("[${WALL_ATTR}]");` +
  `if(!w||!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey||(a.target&&a.target!=="_self")||a.origin!==location.origin)return;` +
  `try{localStorage.setItem(${JSON.stringify(WALL_KEY)},w.getAttribute("${WALL_ATTR}"))}catch(_){}},true)`;

// Whether this browser goes back to a wall screen: read in the browser, and
// said again when it's forgotten or kept (forgetWall, keepWall), in this tab
// or another.
export const hasWall = (): boolean => {
  try {
    return window.localStorage.getItem(WALL_KEY) !== null;
  } catch {
    return false;
  }
};
const WALL_CHANGED = "ctrlcenter:wall-changed";
export function onWallChange(told: () => void): () => void {
  window.addEventListener("storage", told);
  window.addEventListener(WALL_CHANGED, told);
  return () => {
    window.removeEventListener("storage", told);
    window.removeEventListener(WALL_CHANGED, told);
  };
}
export function forgetWall(): void {
  try {
    window.localStorage.removeItem(WALL_KEY);
  } catch {
    // Storage refused: nothing was kept.
  }
  window.dispatchEvent(new Event(WALL_CHANGED));
}
export function keepWall(board: string): void {
  try {
    window.localStorage.setItem(WALL_KEY, board);
  } catch {
    // Storage refused: nothing offers the way back.
  }
  window.dispatchEvent(new Event(WALL_CHANGED));
}

// The board id kept under WALL_KEY, or null. Before the way back was on
// every board, it kept the board's address: `/b/<id>`, or `/` for the home
// board a visitor opens, the first wall address the Help gives (`/?kiosk`),
// which is `home` (the review of #819: it was let go).
export function wallBoardId(kept: string | null, home: string | null = null): string | null {
  if (!kept) return null;
  if (kept === "/") return home;
  if (!kept.startsWith("/")) return kept;
  const m = /^\/b\/([^/?#]+)$/.exec(kept);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}
