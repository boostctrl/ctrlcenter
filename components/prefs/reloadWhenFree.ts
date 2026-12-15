// The one way a page signed in to an account loads again on its own, to show
// what the account holds (#1057): when a look at the account finds a change
// from another device, and when a send's answer says the account kept a
// change of its own over one made here (#1024) or merged them (#1056). A
// load under someone's hands loses what they're doing: the try-out saw one
// over an open "Reset all settings?", over half a search, and mid-word in
// Display name. So it waits until nobody's using the page: out of sight, or
// nothing pressed, typed or scrolled for a minute; and never while text is
// being typed, or a draft typed is still to be kept, or a modal dialog is
// open, or the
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
  // What a load would lose: text being typed, or a draft typed and not yet
  // kept, or a dialog open. A field typed into holds the load while it has
  // the keyboard, and for a minute after its last input; past that, only
  // while it holds a draft a load would lose: a search, a field of a form
  // that's submitted, one marked not valid yet (a time zone half typed), or
  // one marked data-text-draft="true". Most fields save as they change
  // (Display name, quiet hours, the admin's settings), and holding the load
  // for any text left My account, whose sections all stay in the page, never
  // loading again after one edit. data-text-draft="false" says a field that
  // looks like a draft isn't one (My account's city search, once a city is
  // picked and so saved).
  const typedIn = new Map<HTMLElement, number>();
  const holdsText = (el: HTMLElement) =>
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value !== "" : (el.textContent ?? "") !== "";
  const draft = (el: HTMLElement) => {
    const said = el.getAttribute("data-text-draft");
    if (said === "true" || said === "false") return said === "true";
    const role = el.getAttribute("role");
    return (
      el.closest("form") !== null ||
      (el instanceof HTMLInputElement && el.type === "search") ||
      role === "combobox" ||
      role === "searchbox" ||
      el.getAttribute("aria-invalid") === "true"
    );
  };
  const holds = (el: HTMLElement, at: number) =>
    el.isConnected && holdsText(el) && (el === document.activeElement || Date.now() - at < IDLE_MS || draft(el));
  const busy = () => {
    for (const [el, at] of typedIn) if (!holds(el, at)) typedIn.delete(el);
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
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) typedIn.set(el, Date.now());
    else if (el instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file|button|submit|reset)$/.test(el.type)) typedIn.set(el, Date.now());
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
