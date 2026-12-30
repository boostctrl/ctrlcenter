import { useEffect, useRef, type RefObject } from "react";
import { placeAt, type StoryPlace } from "@/lib/story-place";
import { keepPlace, keptPlace } from "./store";

// The line that's being read, from the top of the window: where a reader puts
// the next paragraph, and where one is put back.
const LINE = 96;
// Less than this far down, the page is at its top.
const begun = () => window.scrollY >= window.innerHeight / 2;
// For how long after it's put back a story is held there, as pictures over it
// come. Most browsers hold a page still by themselves; Safari doesn't.
const SETTLE_MS = 3_000;

// Keeps where this device's reader is in a story as they read (#1433), and goes
// back there when they open it again, telling `onBack`. A story is opened at its
// top when they had barely begun it, or had read it to its end.
// `key` is the story's, and `on` false while there's no text, and under View as.
export function useStoryPlace(article: RefObject<HTMLElement | null>, key: string, on: boolean, onBack: () => void): void {
  // The page was open before its text came, so its reader may have moved it.
  const late = useRef(false);
  useEffect(() => {
    const el = article.current;
    if (!on) late.current = true;
    if (!on || !el) return;
    const line = (): StoryPlace | null => {
      const { bottom } = el.getBoundingClientRect();
      if (!begun() || bottom <= window.innerHeight) return null;
      return placeAt([...el.children].map((block) => block.getBoundingClientRect()), LINE);
    };

    const kept = late.current && begun() ? null : keptPlace(key);
    const block = kept && el.children[kept.block];
    let settling: ResizeObserver | null = null;
    const settled = () => settling?.disconnect();
    if (kept && block) {
      const off = () => {
        const { top, height } = block.getBoundingClientRect();
        return top + kept.into * height - LINE;
      };
      const go = () => window.scrollTo({ top: window.scrollY + off(), behavior: "instant" });
      // Back, Forward and a reload can have put it there already, and then
      // there's nothing to say.
      if (Math.abs(off()) > 8) onBack();
      go();
      settling = new ResizeObserver(go);
      settling.observe(el);
    }
    const settle = setTimeout(settled, SETTLE_MS);
    const hands = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const h of hands) window.addEventListener(h, settled, { passive: true });

    // Kept four times a second at the most while the page moves, not at every
    // step of a scroll.
    let due: ReturnType<typeof setTimeout> | undefined;
    const note = () => {
      due = undefined;
      if (el.isConnected) keepPlace(key, line());
    };
    const moved = () => void (due ??= setTimeout(note, 250));
    // The page is going, or the phone is put away: now or never.
    const last = () => {
      if (due === undefined) return;
      clearTimeout(due);
      note();
    };
    // Back and Forward: the browser moves the page to where the next one was
    // while this one still stands on it.
    const leaving = () => {
      window.removeEventListener("scroll", moved);
      clearTimeout(due);
      due = undefined;
    };
    window.addEventListener("scroll", moved, { passive: true });
    window.addEventListener("pagehide", last);
    document.addEventListener("visibilitychange", last);
    window.addEventListener("popstate", leaving);
    return () => {
      leaving();
      settled();
      clearTimeout(settle);
      for (const h of hands) window.removeEventListener(h, settled);
      window.removeEventListener("pagehide", last);
      document.removeEventListener("visibilitychange", last);
      window.removeEventListener("popstate", leaving);
    };
  }, [article, key, on, onBack]);
}
