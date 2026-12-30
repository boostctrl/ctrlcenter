"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BackLink } from "@/components/kit/SitePage";
import { SiteLink, useSiteHref } from "@/components/SiteHref";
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

const KEY = "storyFrom";
const kept = (): string => JSON.stringify((window.history.state as Record<string, unknown> | null)?.[KEY] ?? null);
const never = () => () => {};

// Where this page's story was opened from; null for one opened by its address.
function useCameFrom(): CameFrom | null {
  const here = usePathname();
  const raw = useSyncExternalStore(
    never,
    // As the page first draws, the history isn't at it yet.
    () => (going?.to === here ? JSON.stringify(going.from) : kept()),
    () => "null"
  );
  useEffect(() => {
    if (going?.to === here) going = null;
    // The router writes an entry afresh when the page is asked for again, and
    // leaves this out.
    if (raw !== "null" && kept() !== raw) window.history.replaceState({ ...window.history.state, [KEY]: JSON.parse(raw) }, "");
  });
  return useMemo(() => JSON.parse(raw) as CameFrom | null, [raw]);
}

// For a story's link in a list: what's done as it's followed here.
export function useSetsOff(page: string | undefined): () => void {
  const board = useContext(BoardContext);
  const siteHref = useSiteHref();
  return () => {
    if (page) going = { to: pathOf(siteHref(page)), from: { ...(board ?? { ...READING, href: `${READING.href}${window.location.search}` }), back: 1 } };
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
        if (!from || from.back >= window.history.length) return;
        e.preventDefault();
        window.history.go(-from.back);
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
    <SiteLink href={href} {...props} onNavigate={() => void (from && (going = { to: pathOf(siteHref(href)), from: { ...from, back: from.back + 1 } }))}>
      {children}
      <OnItsWay />
    </SiteLink>
  );
}
