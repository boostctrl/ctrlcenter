"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import type { MediaCard, MediaTrouble } from "@/lib/media";
import { useViewerZone } from "@/components/PrefsProvider";
import { useMounted } from "@/components/monitor/kit/time";
import { ROW_ANCHORS, mediaDetail, mediaWhen, releaseWords, type ShelfKind } from "./when";
import { useNow } from "@/components/useNow";
import { usePolling } from "@/components/usePolling";

// A row of the Media page (#840): posters with their titles, as streaming
// apps show them. On a phone or a tablet held upright it scrolls sideways,
// each poster snapping to the edge; on a wider screen the posters wrap. Read only: nothing in it
// opens or changes anything.
export type { ShelfKind };

export default function MediaShelf({
  title,
  kind,
  cards,
  empty,
  more = null,
  notes = [],
  trouble = [],
}: {
  title: string;
  kind: ShelfKind;
  cards: MediaCard[];
  // What it says when there's nothing in it.
  empty: string;
  // What it says of what's past its cards: "And 12 more episodes this
  // week."
  more?: string | null;
  // What it says of a source it couldn't read whole ("Jellyfin can't be
  // read just now…"), and, on an admin's page alone, which integration and
  // why.
  notes?: string[];
  trouble?: MediaTrouble[];
}) {
  const heading = useId();
  // One clock for the row, for its "tomorrow" and "yesterday".
  const now = useNow(60_000);
  const [row, overflows] = useOverflows<HTMLDivElement>(cards.length);
  return (
    <section id={ROW_ANCHORS[kind]} aria-labelledby={heading} className="flex scroll-mt-24 flex-col gap-3">
      <h2 id={heading} className="on-page text-xl font-semibold">
        {title}
      </h2>
      {/* What everyone is told first: what it couldn't read, or, with no
          cards and nothing to say of that, why it's empty. A source that's
          slow or can't be read: its line says it all. */}
      {notes.length > 0 ? (
        <div className="on-page flex flex-col gap-1">
          {notes.map((n) => (
            <p key={n} className="text-sm text-ink-60">
              {n}
            </p>
          ))}
        </div>
      ) : (
        cards.length === 0 && <p className="on-page text-ink-60">{empty}</p>
      )}
      {/* Then, on an admin's page alone, which integration and why (#840's
          second try-out: it came before the row's own words, under a line
          that said only admins saw which, where the kind was everyone's). */}
      {trouble.length > 0 && (
        <div className="on-page text-xs text-ink-60">
          <p id={`${heading}-trouble`}>Seen by admins only:</p>
          <ul aria-labelledby={`${heading}-trouble`} className="flex flex-col">
            {/* The link is the words after it, as wide as a finger at the
                least: a short name ("Plex") was 26px wide. */}
            {trouble.map((t) => (
              <li key={t.href}>
                {t.name}: {t.line}.{" "}
                <Link href={t.href} className="underline underline-offset-2 hover:text-ink-80 max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center">
                  Open it in Integrations
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {cards.length > 0 && (
        // A Tab stop when it runs past the screen, so it can be scrolled
        // from the keyboard; one that doesn't, as the wider screens' grid
        // never does, is none (#840's try-out). Below lg it runs to the
        // screen's edges, its list as wide as its cards with the page's
        // margin at both ends: the scroller's own end padding was left out,
        // and the last card sat against the edge.
        <div
          ref={row}
          tabIndex={overflows ? 0 : undefined}
          onKeyDown={overflows ? toEnds : undefined}
          role="group"
          aria-labelledby={heading}
          data-media-row={kind}
          className="-mx-6 snap-x snap-mandatory scroll-px-6 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-color:color-mix(in_srgb,var(--fg)_35%,transparent)_transparent] [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 sm:max-lg:-mx-10 sm:max-lg:scroll-px-10 lg:mx-0 lg:snap-none lg:overflow-visible lg:focus-visible:outline-offset-2"
        >
          <ul className="flex w-max gap-4 px-6 sm:max-lg:px-10 lg:grid lg:w-auto lg:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] lg:gap-x-5 lg:gap-y-6 lg:px-0">
            {cards.map((c) => (
              <li key={c.key} className="w-32 shrink-0 snap-start sm:max-lg:w-36 lg:w-auto">
                <Card card={c} kind={kind} now={now} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {more && <p className="on-page text-sm text-ink-60">{more}</p>}
    </section>
  );
}

// Home and End go to a row's ends, as in a list.
export function toEnds(e: KeyboardEvent<HTMLElement>) {
  if ((e.key !== "Home" && e.key !== "End") || e.target !== e.currentTarget) return;
  e.preventDefault();
  e.currentTarget.scrollTo({ left: e.key === "Home" ? 0 : e.currentTarget.scrollWidth });
}

// Whether the element's content runs past it sideways, as it's laid out
// now: measured once the page is up, and again as it or its list resizes.
// `count`: what it holds, which may bring it or take it away.
export function useOverflows<T extends HTMLElement>(count: number) {
  const ref = useRef<T>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // A ResizeObserver reports each element once on observing it, so this
    // measures at once too.
    const observer = new ResizeObserver(() => setOverflows(el.scrollWidth > el.clientWidth + 1));
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [count]);
  return [ref, overflows] as const;
}

function Card({ card, kind, now }: { card: MediaCard; kind: ShelfKind; now: number }) {
  const sub = mediaDetail(card, kind);
  return (
    // Its name and what's under it in full on hover, as two lines may cut
    // them short (a card can't be pressed, so there's nothing else to hover
    // for). On the lines themselves, not the card: a title on the card
    // became its name, which a screen reader read before the heading's
    // same words. A word too long for the card breaks, and the "…" ends it. A
    // finger can't hover, so there they're whole (#1151). What's cut has room
    // at its sides and over it, or the shadow that lifts it off the page was
    // cut to a box.
    <article className="flex flex-col gap-2" data-media-card>
      <Poster src={card.poster} name={card.name} />
      <div className="on-page flex min-w-0 flex-col gap-0.5">
        <h3 title={card.name} className="-mx-2 -mt-2 line-clamp-2 px-2 pt-2 text-sm leading-snug font-semibold [overflow-wrap:anywhere] pointer-coarse:line-clamp-none">
          {card.name}
        </h3>
        {sub && (
          <p title={sub} className="-mx-2 -mt-1 line-clamp-2 px-2 pt-1 text-xs text-ink-70 [overflow-wrap:anywhere] pointer-coarse:line-clamp-none">
            {sub}
          </p>
        )}
        <When card={card} kind={kind} now={now} />
        {/* Where to watch it. */}
        {card.on?.length ? <p className="text-xs text-ink-60">On {card.on.join(" and ")}</p> : null}
      </div>
    </article>
  );
}

// The poster, through CtrlCenter (lib/media.ts), or the title's first
// letter when there's none or it can't be had: gone, not an image, or too
// big, which the route answers with an error, never the browser's broken
// picture (#840's try-out).
export function Poster({ src, name }: { src: string | null; name: string }) {
  // Which one failed: another takes its place as the page draws itself again.
  const [failed, setFailed] = useState<string | null>(null);
  // It's asked for again while the page is open, out of sight, so the letter
  // stays until there's a poster to draw (#1478): soon after the first
  // failure, then a little less often than the server asks its service, which
  // it doesn't for five minutes from the last answer.
  const [tried, setTried] = useState(0);
  const again = useCallback(
    () => {
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        setFailed(null);
        setTried(0);
      };
      img.onerror = () => setTried((n) => n + 1);
      img.src = src;
    },
    [src]
  );
  usePolling(again, tried === 0 ? 45_000 : 5.5 * 60_000, { enabled: src !== null && failed === src, immediate: false });
  return (
    <div className="flex aspect-[2/3] w-full items-center justify-center overflow-hidden poster-frame bg-fg/[0.08] shadow-sm ring-1 ring-fg/10">
      {src && failed !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a poster from the site's own route, sized by the server
        <img
          // One that failed before the page came to life fired its error
          // with nobody listening: it's found here, as the reading page's
          // pictures are.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(src);
          }}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(src)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden className="text-3xl font-semibold text-ink-50">
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
    </div>
  );
}

// When (./when), in the viewer's zone, so nothing until the page is up
// (#752) but how a film comes out.
export function When({ card, kind, now, className = "" }: { card: MediaCard; kind: ShelfKind; now: number; className?: string }) {
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  const mounted = useMounted();
  // No date yet, as an episode not given an air date: no line for it.
  const text = mounted ? mediaWhen(card, kind, now, timezone, zoneTag, timeFormat) : releaseWords(card.release ?? []);
  if (card.at === null && !text) return null;
  return <p className={`text-xs text-ink-60 ${className}`}>{text || "\u00a0"}</p>;
}
