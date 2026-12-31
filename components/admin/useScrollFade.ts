"use client";

import { useEffect, type RefObject } from "react";

// How much of a list's edge fades.
const FADE = 40;

// The fade for a list `above` pixels into its scroll with `below` left to go,
// whose last `cut` pixels are under the window's foot; null when all of it is
// in sight.
export function scrollFade(above: number, below: number, cut: number): string | null {
  // A pixel or two is rounding.
  const top = above > 2;
  const bottom = below > 2 || cut > 2;
  if (!top && !bottom) return null;
  const end = Math.max(0, Math.round(cut));
  return `linear-gradient(to bottom, ${top ? `transparent, #000 ${FADE}px` : "#000"}, ${bottom ? `#000 calc(100% - ${end + FADE}px), transparent calc(100% - ${end}px)` : "#000"})`;
}

// Fades a list that scrolls at the edges it goes on past (#1268): with large
// text the sidebar's last page was out of sight, and nothing said so. The
// window counts as an edge too, as the sidebar starts under the site bar and
// can reach below the screen until the page is scrolled.
//
// Set on the element, not drawn: it changes with every pixel scrolled. Only for
// a list that scrolls itself (`on`): one inside something that scrolls would
// keep the fade it had at the start.
export function useScrollFade(ref: RefObject<HTMLElement | null>, on = true) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const fade = () => {
      const box = el.getBoundingClientRect();
      // Not on screen, as the sidebar isn't on a phone.
      if (box.height === 0) return;
      const mask = scrollFade(el.scrollTop, el.scrollHeight - el.clientHeight - el.scrollTop, box.bottom - window.innerHeight) ?? "";
      el.style.maskImage = mask;
    };
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fade);
    sizes?.observe(el);
    // What's in it growing, as counts come in beside the pages, or giving way
    // to something else, as the pages do to what a search finds.
    const inside = () => {
      for (const child of el.children) sizes?.observe(child);
      fade();
    };
    inside();
    const swaps = new MutationObserver(inside);
    swaps.observe(el, { childList: true });
    el.addEventListener("scroll", fade, { passive: true });
    window.addEventListener("scroll", fade, { passive: true });
    window.addEventListener("resize", fade);
    return () => {
      sizes?.disconnect();
      swaps.disconnect();
      el.removeEventListener("scroll", fade);
      window.removeEventListener("scroll", fade);
      window.removeEventListener("resize", fade);
    };
  }, [ref, on]);
}

// The same for one the keyboard is on, and the page with it where the list
// itself goes on past the window's foot and has no more to scroll: the last
// page in the sidebar was in the fade, its ring cut off.
export function showFocused(list: HTMLElement, item: Element) {
  showIn(list, item);
  const under = item.getBoundingClientRect().bottom - window.innerHeight + FADE;
  if (under > 0 && list.getBoundingClientRect().bottom > window.innerHeight) window.scrollBy(0, under);
}

// Scrolls a list to show `item` whole, clear of the fade, and nothing else on
// the page with it. Its foot is the window's where it goes on below that.
export function showIn(list: HTMLElement, item: Element) {
  const box = list.getBoundingClientRect();
  const at = item.getBoundingClientRect();
  const foot = Math.min(box.bottom, window.innerHeight);
  if (at.bottom > foot - FADE) list.scrollTop += at.bottom - foot + FADE;
  else if (at.top < box.top + FADE) list.scrollTop -= box.top + FADE - at.top;
}
