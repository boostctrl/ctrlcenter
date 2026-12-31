// When a page signed in to an account may change under the person using it,
// to show what another device changed. Settings, favorites and the look
// change in place (#1110), so they wait only for a few seconds' quiet, not
// to move under a finger. But a first pin brings the Favorites card, and
// moves the cards under it, so it waits as a new board does (#1362). The
// start board and My board are drawn by the server, so the page is drawn
// again for them, which can swap the whole board (#1057): that waits until
// nobody's using the page, out of sight, or nothing pressed, typed or
// scrolled, and no mouse moved, for a minute; and never while text typed is
// still to be kept, or a modal dialog is open, or the page is about to go or
// load again by itself (sign-out, a switch under On this browser).
import { pageIsLeaving } from "@/lib/account-prefs-client";

const IDLE_MS = 60_000;
export const QUIET_MS = 3000;
// Typing, pressing and scrolling with a wheel, a trackpad or a finger, which
// presses nothing.
const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchmove", "scroll"] as const;
// The browser's own menu takes the press that opened it: on Linux and a Mac
// its release never comes, and the page seemed held for good.
const RELEASE = ["pointerup", "pointercancel", "contextmenu"] as const;
// How far a mouse goes before it has been moved, in pixels: one that's resting
// can tremble by one or two, on a desk someone leans on.
const MOVED_PX = 4;

export type PageUse = {
  // Draw the page again once it's free: at once if it is. `soon`: after a
  // few seconds' quiet, not a minute's, for a page that's no longer its
  // account's.
  request: (soon?: boolean) => void;
  // Whether nobody has touched the page, or moved a mouse over it, for a few
  // seconds, or can see it.
  quiet: () => boolean;
  // Whether nobody's using it, as a request waits for.
  free: () => boolean;
  stop: () => void;
};

// Watches the page from now on for someone using it: call when the page
// starts syncing, so what was typed before it's drawn again is known.
// `redraw` draws it again.
export function watchForUse(redraw: () => void): PageUse {
  let waiting = false;
  let soon = false;
  let lastPress = 0;
  // When a mouse last moved over the page, and where it was then. Someone on
  // their way to a card has pressed nothing yet, and the board dropped under
  // them just before they did (#1362).
  let lastMove = 0;
  let mouse: { x: number; y: number } | null = null;
  // A finger or a mouse button held: a slider mid-drag.
  let held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // What drawing it again could lose: text typed into a field that still holds it (a
  // search cleared, or a sheet closed, holds nothing), or a dialog open. It
  // holds it back unless what's typed there is kept as it's typed, which
  // the field, or a section it's in, says with data-text-kept="true" (the
  // nearest mark counts, so an editor inside a kept section can say "false"
  // while it holds a draft); even then, while it has the keyboard, and for
  // a minute after its last input. A field of a form that's submitted, or a
  // search, or one marked data-text-draft="true", is never kept, wherever
  // it is; a list box's field only if it says so itself (My account's city,
  // once picked). Fields that save as they change held it for good on My
  // account after one edit, as its sections all stay in the page; one that
  // saves only on a button (a file pasted to import, a new item, a theme's
  // name) must hold it, or its draft can go.
  const typedIn = new Map<HTMLElement, number>();
  const holdsText = (el: HTMLElement) =>
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value !== "" : (el.textContent ?? "") !== "";
  const kept = (el: HTMLElement) => {
    const role = el.getAttribute("role");
    if (
      el.closest("form") !== null ||
      el.closest('[data-text-draft="true"]') !== null ||
      (el instanceof HTMLInputElement && el.type === "search") ||
      role === "searchbox"
    ) {
      return false;
    }
    if (role === "combobox") return el.getAttribute("data-text-kept") === "true";
    return el.closest("[data-text-kept]")?.getAttribute("data-text-kept") === "true";
  };
  const holds = (el: HTMLElement, at: number) =>
    el.isConnected && holdsText(el) && (el === document.activeElement || Date.now() - at < IDLE_MS || !kept(el));
  const busy = () => {
    for (const [el, at] of typedIn) if (!holds(el, at)) typedIn.delete(el);
    return typedIn.size > 0 || document.querySelector('dialog[open], [aria-modal="true"]') !== null || pageIsLeaving();
  };
  const lastUse = () => Math.max(lastPress, lastMove);
  const letGo = () => document.hidden || (!held && Date.now() - lastPress >= QUIET_MS);
  const quiet = () => letGo() && (document.hidden || Date.now() - lastMove >= QUIET_MS);
  const free = () => !busy() && (document.hidden || Date.now() - lastUse() >= IDLE_MS);
  const attempt = () => {
    // A page that's no longer its account's doesn't wait for a mouse.
    const left = soon ? QUIET_MS - (Date.now() - lastPress) : IDLE_MS - (Date.now() - lastUse());
    clearTimeout(timer);
    if (!busy() && (document.hidden || (soon ? letGo() : left <= 0))) {
      waiting = false;
      redraw();
      return;
    }
    waiting = true;
    timer = setTimeout(attempt, Math.max(left, 1000));
  };
  const request = (now = false) => {
    soon ||= now;
    attempt();
  };
  const onPress = (e: Event) => {
    lastPress = Date.now();
    // The main button, or a finger.
    if (e.type === "pointerdown") held = !((e as PointerEvent).button > 0);
  };
  const onRelease = () => {
    lastPress = Date.now();
    held = false;
  };
  // Only where it is on the screen says it moved: a browser reports a move as
  // well when the page scrolls or changes under a mouse that's resting.
  const onMove = (e: MouseEvent) => {
    const from = mouse;
    if (from && Math.abs(e.screenX - from.x) + Math.abs(e.screenY - from.y) < MOVED_PX) return;
    mouse = { x: e.screenX, y: e.screenY };
    // The first says where it rests, not that it came there.
    if (from) lastMove = Date.now();
  };
  // Let go of outside the window.
  const onBlur = () => {
    held = false;
  };
  // Typed text, not a switch or a choice, which saves as it's made.
  const onInput = (e: Event) => {
    lastPress = Date.now();
    const el = e.target;
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) typedIn.set(el, Date.now());
    else if (el instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file|button|submit|reset)$/.test(el.type)) typedIn.set(el, Date.now());
  };
  const onVisibility = () => {
    if (!document.hidden) return;
    if (waiting) attempt();
    // Coming back, nothing has been pressed yet.
    lastPress = 0;
    lastMove = 0;
    held = false;
  };
  for (const type of ACTIVITY) document.addEventListener(type, onPress, { capture: true, passive: true });
  for (const type of RELEASE) document.addEventListener(type, onRelease, { capture: true, passive: true });
  document.addEventListener("mousemove", onMove, { capture: true, passive: true });
  document.addEventListener("input", onInput, true);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("blur", onBlur);
  return {
    request,
    quiet,
    free,
    stop: () => {
      clearTimeout(timer);
      for (const type of ACTIVITY) document.removeEventListener(type, onPress, true);
      for (const type of RELEASE) document.removeEventListener(type, onRelease, true);
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    },
  };
}
