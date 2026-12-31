"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// What Back and Forward are held by, while a page is.
let holding: ((e: PopStateEvent) => void) | null = null;

// Hears of Back and Forward before the router, which leaves the page as it
// hears. The browser tells `window`'s listeners in the order they were added,
// whether or not they capture, so a page's own came too late: this is in the
// root layout, whose effects run before the router's (#1392).
export function HeldBack(): null {
  useEffect(() => {
    const onPop = (e: PopStateEvent) => holding?.(e);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return null;
}

// The ways off a page that the router takes itself, so that the browser never
// asks as it does before a reload (#1392): a link to another page of the
// site, and Back or Forward (through HeldBack). While `held`, neither happens; `onLeave` is given
// what goes on there after all.
//
// A link that asks for itself, as View as a visitor's does, is left to it:
// `data-saves-first`.
export function useHeldPage(held: boolean, onLeave: (go: () => void) => void) {
  const router = useRouter();
  const onLeaveRef = useRef(onLeave);
  // This page as the browser's history has it, to put back after a Back.
  const here = useRef<{ state: unknown; url: string; scroll: number } | null>(null);
  useEffect(() => {
    onLeaveRef.current = onLeave;
    here.current = held ? { state: window.history.state, url: window.location.href, scroll: window.scrollY } : null;
  });
  useEffect(() => {
    if (!held) return;
    let letGo = false;
    const leave = (go: () => void) =>
      onLeaveRef.current(() => {
        letGo = true;
        go();
      });
    const onClick = (e: MouseEvent) => {
      // One with a key held, or not the main button, is the browser's: a new
      // tab leaves this page where it is.
      if (letGo || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download") || link.closest("[data-saves-first]")) return;
      const to = new URL(link.href, window.location.href);
      if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
      // The router's own link stands down for one prevented already.
      e.preventDefault();
      leave(() => router.push(`${to.pathname}${to.search}${to.hash}`));
    };
    const onScroll = () => {
      if (here.current) here.current.scroll = window.scrollY;
    };
    const onPop = (e: PopStateEvent) => {
      const at = here.current;
      if (letGo || !at) return;
      const [to, from] = [new URL(window.location.href), new URL(at.url)];
      if (to.pathname === from.pathname && to.search === from.search) return;
      // Before the router hears of it. The browser is there already: this
      // page goes back on top of it, from where going there is a step back.
      e.stopImmediatePropagation();
      const { scroll } = at;
      window.history.pushState(at.state, "", at.url);
      requestAnimationFrame(() => window.scrollTo(0, scroll));
      leave(() => window.history.back());
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    holding = onPop;
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("scroll", onScroll);
      if (holding === onPop) holding = null;
    };
  }, [held, router]);
}

// An overlay that's the whole screen, as a story's picture is (#1523): on a
// phone Back is how that's put away, and it left the story. So it has an entry
// of its own in the browser's history, over its page's, and closing it any way
// is a step back. The router never hears of that one, as the page is the same.
//
// A reload leaves the page on that entry with nothing open, and so does going
// Forward to it. Who counts the steps back from a page adds `stepsOver`.
const OVER = "overPage";
export const stepsOver = (): number => ((window.history.state as Record<string, unknown> | null)?.[OVER] ? 1 : 0);

export function useOverPage(): { isOpen: boolean; open: () => void; close: () => void } {
  const [isOpen, setOpen] = useState(false);
  // One step for one overlay, however often it's told to close.
  const closing = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    const { href } = window.location;
    const onPop = (e: PopStateEvent) => {
      // Further back than its page, which takes the overlay with it.
      if (window.location.href !== href) return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    closing.current = false;
    holding = onPop;
    return () => {
      if (holding === onPop) holding = null;
    };
  }, [isOpen]);
  return {
    isOpen,
    open: useCallback(() => {
      if (stepsOver() === 0) window.history.pushState({ ...window.history.state, [OVER]: true }, "");
      setOpen(true);
    }, []),
    close: useCallback(() => {
      if (closing.current) return;
      closing.current = true;
      window.history.back();
    }, []),
  };
}
