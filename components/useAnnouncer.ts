"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// How long after a button's last step what it did is said: one held down
// steps some ten times a second (#1211).
export const SAY_AFTER_MS = 400;
// How long what Undo, Redo, Revert or Reset did stays in sight (#1259).
export const SHOW_FOR_MS = 5000;

// What the layout editor's live region says (#313). `n` changes with every
// announcement, so a repeat of the same words is said again.
export function useAnnouncer() {
  const [said, setSaid] = useState({ text: "", n: 0 });
  // Waiting to be said, and of what: a card's height, say.
  const held = useRef<{ of: string; text: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const say = useCallback((text: string) => setSaid((a) => ({ text, n: a.n + 1 })), []);
  // Nothing held is said after all: it's been undone.
  const hush = useCallback(() => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
  }, []);
  // Said, and in sight for a while too, over the editor's bar.
  const [shown, setShown] = useState<{ text: string; n: number } | null>(null);
  // Now, after anything held; or, with what it's of, once that has stopped
  // changing. What's held of something else is said first.
  const announce = useCallback(
    (text: string, of?: string) => {
      setShown(null);
      const before = held.current;
      hush();
      if (of === undefined) return say(before ? `${before.text}. ${text}` : text);
      if (before && before.of !== of) say(before.text);
      held.current = {
        of,
        text,
        timer: setTimeout(() => {
          held.current = null;
          say(text);
        }, SAY_AFTER_MS),
      };
    },
    [say, hush]
  );
  const show = useCallback(
    (text: string) => {
      announce(text);
      setShown((s) => ({ text, n: (s?.n ?? 0) + 1 }));
    },
    [announce]
  );
  useEffect(() => {
    if (!shown) return;
    const gone = () => setShown(null);
    const timer = setTimeout(gone, SHOW_FOR_MS);
    // Or until something else is done (#1250): it's over the corner a card at
    // the foot of the screen is sized by. Another Undo or Redo has words of
    // its own to put in their place.
    const other = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-history]")) return;
      if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || ["Control", "Meta", "Shift", "Alt", "Tab"].includes(e.key))) return;
      gone();
    };
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, other, true);
    return () => {
      clearTimeout(timer);
      for (const type of ["pointerdown", "keydown"]) window.removeEventListener(type, other, true);
    };
  }, [shown]);
  const clear = useCallback(() => setSaid((a) => ({ ...a, text: "" })), []);
  useEffect(() => hush, [hush]);
  return { said, shown, say, announce, show, hush, clear };
}
