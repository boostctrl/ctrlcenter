"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ComponentProps, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { BackLink } from "@/components/kit/SitePage";
import { SiteLink, useSiteHref } from "@/components/SiteHref";
import { stepsOver } from "@/components/useHeldPage";
import OnItsWay from "./OnItsWay";

// Where a story was opened from (#1431), for the link at its top to lead back
// there and not always to Reading: a board, by its name, or Reading as it was
// left, so many steps back in the browser's history. A step back is also what
// puts the reader where they were on it.
//
// It's kept with the story's own entry in that history, so it's still known
// after a reload, or a step back or forward, and a story opened from a link
// somebody sent has none.
export type CameFrom = {
  // The site's address of it, and what it's called.
  href: string;
  name: string;
  back: number;
};

const READING = { href: "/reading", name: "Reading" };

// The board a card's stories are on.
const BoardContext = createContext<Omit<CameFrom, "back"> | null>(null);
export function StoriesOnBoard({ href, name, children }: Omit<CameFrom, "back"> & { children: ReactNode }) {
  const board = useMemo(() => ({ href, name }), [href, name]);
  return <BoardContext value={board}>{children}</BoardContext>;
}

// The story being gone to, from the press until its page is up.
let going: { to: string; from: CameFrom } | null = null;
const pathOf = (href: string) => new URL(href, window.location.href).pathname;

// What this page's entry in the browser's history has by `key`, as the text of
// it, and putting something there beside what the router keeps in it.
const kept = (key: string): string => JSON.stringify((window.history.state as Record<string, unknown> | null)?.[key] ?? null);
const keep = (key: string, value: unknown) => window.history.replaceState({ ...window.history.state, [key]: value }, "");
const FROM = "storyFrom";
const LEFT = "storyLeft";
const never = () => () => {};

// Where this page's story was opened from; null for one opened by its address.
function useCameFrom(): CameFrom | null {
  const here = usePathname();
  const raw = useSyncExternalStore(
    never,
    // As the page first draws, the history isn't at it yet.
    () => (going?.to === here ? JSON.stringify(going.from) : kept(FROM)),
    () => "null"
  );
  useEffect(() => {
    if (going?.to === here) going = null;
    // The router writes an entry afresh when the page is asked for again, and
    // leaves this out.
    if (raw !== "null" && kept(FROM) !== raw) keep(FROM, JSON.parse(raw));
  });
  return useMemo(() => JSON.parse(raw) as CameFrom | null, [raw]);
}

// For a story's link in a list, by its page here: what's done as it's followed,
// and the link itself. Back on the list, it's where it was on the screen when it
// was pressed, with the keyboard on it. The browser sees to the place while the
// list is still in memory, and not once the story has been reloaded, as a phone
// does with a page that was put away.
export function useSetsOff(page: string | undefined): { ref: RefObject<HTMLAnchorElement | null>; onNavigate: () => void } {
  const board = useContext(BoardContext);
  const siteHref = useSiteHref();
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const left = JSON.parse(kept(LEFT)) as { page: string; top: number } | null;
    if (!ref.current || !left || left.page !== page) return;
    keep(LEFT, undefined);
    const off = ref.current.getBoundingClientRect().top - left.top;
    if (Math.abs(off) > 8) window.scrollBy({ top: off, behavior: "instant" });
    ref.current.focus({ preventScroll: true });
  }, [page]);
  return {
    ref,
    onNavigate: () => {
      if (!page || !ref.current) return;
      going = { to: pathOf(siteHref(page)), from: { ...(board ?? { ...READING, href: `${READING.href}${window.location.search}` }), back: 1 } };
      keep(LEFT, { page, top: Math.round(ref.current.getBoundingClientRect().top) });
    },
  };
}

// The way back from a story: to where it was opened from, or to Reading.
export function StoryBack() {
  const from = useCameFrom();
  return (
    <BackLink
      href={(from ?? READING).href}
      // Not told of a press with a key held, whose new tab is opened at the
      // address. So is this one, when its history doesn't go that far back.
      onNavigate={(e) => {
        const back = from && from.back + stepsOver();
        if (!back || back >= window.history.length) return;
        e.preventDefault();
        window.history.go(-back);
      }}
    >
      {(from ?? READING).name}
    </BackLink>
  );
}

// The next story's link, and the one before's: a step further from where the
// first was opened.
export function StoryHop({ href, children, ...props }: ComponentProps<typeof SiteLink>) {
  const from = useCameFrom();
  const siteHref = useSiteHref();
  return (
    <SiteLink href={href} {...props} onNavigate={() => void (from && (going = { to: pathOf(siteHref(href)), from: { ...from, back: from.back + stepsOver() + 1 } }))}>
      {children}
      <OnItsWay />
    </SiteLink>
  );
}
