"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

// What Tab stops on: not what's taken out of the Tab order, such as the
// choices of a group with one Tab stop (useRovingFocus, #795), where the
// last of them is no Tab stop and Tab went on out of the dialog.
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]",
]
  .map((s) => `${s}:not([tabindex="-1"])`)
  .join(", ");

// What's open now, the last on top: a question asked over an icon picker.
const open: RefObject<HTMLElement | null>[] = [];
export const isOnTop = (ref: RefObject<HTMLElement | null>): boolean => open.at(-1) === ref;

// Keep Tab / Shift+Tab cycling inside an open dialog, and put focus back on
// the element that opened it when it closes. Overlays here are plain fixed
// divs, not <dialog>, so without this the tab order walks out into the page
// behind the backdrop, and closing would drop focus to <body> (#132). Attach
// the returned ref to the dialog's root; `active` follows the open state.
// Seeding focus on open stays with the dialog (an autoFocus on its natural
// first control), since only it knows which control that is. Of two that are
// open, the one on top has Tab: the one under it took each press back to its
// own first control, and a question's second button couldn't be reached.
export function useFocusTrap<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null);
  // What had the focus as it opened, taken while it's drawn: by the time an
  // effect runs, a dialog's own `autoFocus` has taken it.
  const [was, setWas] = useState(false);
  const [opener, setOpener] = useState<Element | null>(null);
  if (active !== was) {
    setWas(active);
    if (active) setOpener(typeof document === "undefined" ? null : document.activeElement);
  }
  useEffect(() => {
    if (!active) return;
    open.push(ref);
    function onKey(e: KeyboardEvent) {
      const node = ref.current;
      if (e.key !== "Tab" || !node || !isOnTop(ref)) return;
      const items = Array.from(
        node.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey) {
        if (current === first || !node.contains(current)) {
          e.preventDefault();
          last.focus();
        }
      } else if (current === last || !node.contains(current)) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(ref), 1);
      // Focusing a detached node is a harmless no-op, so this is safe even
      // when the opener was removed while the dialog was up.
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [active, opener]);
  return ref;
}
