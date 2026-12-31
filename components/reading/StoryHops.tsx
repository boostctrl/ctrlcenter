"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { PrevNext, type Beside } from "@/components/kit/SitePage";
import { StoryHop, useBeside } from "./cameFrom";

type Feed = { previous?: Beside | null; next?: Beside | null };

// The stories before and after this one (#1430), at its foot: in the list it
// was opened from, when that was Reading's, and else in its feed, as given.
//
// J is the next and K the one before (#1501), from anywhere in the story. Not
// while something's typed or a dialog is open, and not with a key held, whose
// shortcuts are the browser's and the search's.
const KEYS: Record<string, string | undefined> = { j: "next", k: "prev" };
const Hop = (props: ComponentProps<typeof StoryHop>) => <StoryHop {...props} aria-keyshortcuts={props.rel === "next" ? "J" : "K"} />;

export default function StoryHops(feed: Feed) {
  const place = useRef<HTMLDivElement>(null);
  const beside = useBeside(feed);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const rel = KEYS[e.key.toLowerCase()];
      if (!rel || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])") || document.querySelector('[aria-modal="true"]')) return;
      // Its own link, so it's gone to as by a press on it.
      const link = place.current?.querySelector<HTMLElement>(`a[rel="${rel}"]`);
      if (!link) return;
      e.preventDefault();
      link.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div ref={place} className="contents">
      <PrevNext label="Next and previous stories" {...beside} as={Hop} />
    </div>
  );
}

// The next one at a story's top too, on the line of the way back: a long story
// that isn't for its reader is some thirty screens of a phone from its foot.
export function NextAtTop(feed: Feed) {
  const { next } = useBeside(feed);
  return next ? (
    <StoryHop href={next.href} aria-label={`Next story: ${next.title}`} title={next.title} className="on-page inline-flex min-h-11 shrink-0 items-center pl-4 text-sm text-ink-60 hover:text-ink-90 md:not-pointer-coarse:min-h-0">
      Next
    </StoryHop>
  ) : null;
}
