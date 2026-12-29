import { flushSync } from "react-dom";

// Where the keyboard goes when what had it goes away (#794): the menu item
// that opened the layout editor or Customize went with the menu, and Done
// with what it closed, so the focus fell to the page with no ring anywhere.

// Focus handed over after an action: without moving the page, so a press or
// a tap leaves it where it was, and into view when the keyboard is in use,
// which the focus ring then shows.
export function handFocus(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  el.focus({ preventScroll: true });
  let keyboard = false;
  try {
    keyboard = el.matches(":focus-visible");
  } catch {
    // An engine that can't tell: the page stays put.
  }
  if (keyboard) el.scrollIntoView?.({ block: "nearest" });
  return document.activeElement === el;
}

// A press that may take away what was pressed, as Unpin does an app's card in
// Favorites: the keyboard goes to the next like it (`alike`, in the same list),
// or the one before at the end, and with none left to `or`, else to
// Customize's bar or the site's Menu.
export function pressAway(pressed: HTMLElement, alike: string, press: () => void, or?: () => HTMLElement | null | undefined): void {
  const list = pressed.closest<HTMLElement>("ul, ol, [data-rows]");
  const those = () => [...(list?.querySelectorAll<HTMLElement>(alike) ?? [])];
  const at = those().indexOf(pressed);
  flushSync(press);
  if (pressed.isConnected) return;
  const left = list?.isConnected ? those() : [];
  const next = left[Math.min(at, left.length - 1)] ?? or?.() ?? document.querySelector<HTMLElement>("[data-customize-banner]");
  if (!handFocus(next)) focusSiteMenu();
}

// Whether what had the keyboard went away with what it did: nothing has it,
// or what had it is gone from the page.
export function focusLost(): boolean {
  const at = document.activeElement;
  return !at || at === document.body || !at.isConnected;
}

// The site's Menu button on screen: the site bar's from md up, the bottom
// bar's below it (each marked data-site-menu). It opens Customize and the
// layout editor, and the keyboard goes back to it when either closes.
// Without a layout to read (a test's document), the first.
export function focusSiteMenu(): boolean {
  const buttons = [...document.querySelectorAll<HTMLElement>("[data-site-menu]")];
  return handFocus(buttons.find((b) => b.getClientRects().length > 0) ?? buttons[0]);
}
