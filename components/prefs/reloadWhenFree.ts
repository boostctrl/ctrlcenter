// The one way a page signed in to an account loads again on its own, to show
// what the account holds (#1057): when a look at the account finds a change
// from another device, and when a send's answer says the account kept a
// change of its own over one made here (#1024) or merged them (#1056). A
// load under someone's hands loses what they're doing: the try-out saw one
// over an open "Reset all settings?", over half a search, and mid-word in
// Display name. So it waits until nobody's using the page: out of sight, or
// nothing pressed, typed or scrolled for a minute; and never while a text
// field typed into still holds its text, or a modal dialog is open, or the
// page is about to go or load again by itself (sign-out, a switch under On
// this browser), which a load would cut short.
import { pageIsLeaving } from "@/lib/account-prefs-client";

const IDLE_MS = 60_000;
// Typing, pressing and scrolling with a wheel, a trackpad or a finger, which
// presses nothing.
const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchmove", "scroll"] as const;

export type FreeReload = {
  // Load again once the page is free: at once if it is.
  request: () => void;
  // Whether a load is waiting for the page to be free.
  waiting: () => boolean;
  stop: () => void;
};

// Watches the page from now on for someone using it: call when the page
// starts syncing, so what was typed before a load is asked for is known.
export function watchForUse(): FreeReload {
  let waiting = false;
  let lastPress = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // What a load would lose: text typed into a field that still holds it (a
  // search cleared, or a sheet closed, holds nothing), or a dialog open.
  // A field whose text is already kept as it stands says so with
  // data-text-kept (Display name and the greeting save as they're typed, a
  // time zone once it is one, a city once it's picked): a load loses
  // nothing of it, so it holds the load only while it has the keyboard.
  // Counted always, they held My account's every load after one edit, as
  // its sections all stay in the page.
  const typedIn = new Set<HTMLElement>();
  const holdsText = (el: HTMLElement) =>
    el.isConnected &&
    (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value !== "" : (el.textContent ?? "") !== "") &&
    (el.getAttribute("data-text-kept") !== "true" || el === document.activeElement);
  const busy = () => {
    for (const el of typedIn) if (!holdsText(el)) typedIn.delete(el);
    return typedIn.size > 0 || document.querySelector('dialog[open], [aria-modal="true"]') !== null || pageIsLeaving();
  };
  const request = () => {
    const since = Date.now() - lastPress;
    clearTimeout(timer);
    if (!busy() && (document.hidden || since >= IDLE_MS)) {
      waiting = false;
      window.location.reload();
      return;
    }
    waiting = true;
    timer = setTimeout(request, Math.max(IDLE_MS - since, 1000));
  };
  const onPress = () => {
    lastPress = Date.now();
  };
  // Typed text, not a switch or a choice, which saves as it's made.
  const onInput = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) typedIn.add(el);
    else if (el instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file|button|submit|reset)$/.test(el.type)) typedIn.add(el);
  };
  const onVisibility = () => {
    if (!document.hidden) return;
    if (waiting) request();
    // Coming back, nothing has been pressed yet.
    lastPress = 0;
  };
  for (const type of ACTIVITY) document.addEventListener(type, onPress, { capture: true, passive: true });
  document.addEventListener("input", onInput, true);
  document.addEventListener("visibilitychange", onVisibility);
  return {
    request,
    waiting: () => waiting,
    stop: () => {
      clearTimeout(timer);
      for (const type of ACTIVITY) document.removeEventListener(type, onPress, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
