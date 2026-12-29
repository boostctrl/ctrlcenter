"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import type { SaveState } from "./admin/useAutosave";

// What the layout editor's bar and a card's settings say of a change that
// couldn't be saved (#1392): a way to try it again, and, on the way out, the
// question whether to go without it.

// Whether what's here has failed to save, until it's saved: through each try,
// and what's typed since, so what says so doesn't come and go.
export function useFailing(status: SaveState): boolean {
  const [failing, setFailing] = useState(false);
  const now = status === "error" || (failing && status === "saving");
  if (now !== failing) setFailing(now);
  return now;
}

// Done, beside either of the two, where the keyboard goes when one that had it
// goes away.
const doneOf = (el: Element | null) => el?.closest("[data-saves-here]")?.querySelector<HTMLElement>("[data-done]") ?? null;

export function TryAgain({ saveNow, className = "" }: { saveNow: () => void; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  // Saved, it goes, and the focus would fall to the page.
  useLayoutEffect(() => {
    const [button, done] = [ref.current, doneOf(ref.current)];
    return () => {
      if (button && document.activeElement === button) done?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <button ref={ref} type="button" onClick={saveNow} className={`${buttonClasses("ghost", "sm")} shrink-0 ${className}`}>
      Try again
    </button>
  );
}

// Whether to leave without what couldn't be saved. The keyboard goes to its
// first button as it's asked, or it was easy to miss, and with Keep editing,
// or Escape there, back to where it was.
export function LeaveWithout({ onStay, onLeave, leaveTitle, className }: { onStay: () => void; onLeave: () => void; leaveTitle: string; className: string }) {
  const says = useId();
  const ref = useRef<HTMLDivElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const was = useRef<Element | null>(null);
  useLayoutEffect(() => {
    was.current = document.activeElement;
    stay.current?.focus({ preventScroll: true });
    // Before the settings' own Escape, and the Board menu's, on the document.
    const el = ref.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      stay.current?.click();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div ref={ref} role="alert" data-unsaved className={className}>
      <p id={says} className="min-w-0 basis-full lg:basis-auto">
        Your last changes couldn&apos;t be saved. Leaving now loses them.
      </p>
      <button
        ref={stay}
        type="button"
        aria-describedby={says}
        onClick={() => {
          const back = was.current instanceof HTMLElement && was.current.isConnected && was.current !== document.body ? was.current : doneOf(stay.current);
          onStay();
          back?.focus({ preventScroll: true });
        }}
        className={buttonClasses("primary", "sm")}
      >
        Keep editing
      </button>
      <button type="button" onClick={onLeave} title={leaveTitle} className={buttonClasses("ghost", "sm")}>
        Leave without them
      </button>
    </div>
  );
}
