"use client";

import { useState, type UIEvent } from "react";
import Link from "next/link";
import type { MediaCard, MediaTrouble } from "@/lib/media";
import type { MediaCardType } from "@/lib/media-access";
import SectionTitle from "../SectionTitle";
import { SiteLink } from "../SiteHref";
import CardScroll from "./CardScroll";
import LateRedraw from "../LateRedraw";
import { useNow } from "../useNow";
import { Poster, When, toEnds, useOverflows } from "../media/MediaShelf";
import { ROW_ANCHORS, mediaDetail, type ShelfKind } from "../media/when";

// One of the Media page's rows as a card on a board (#1202): a list with
// small posters where the card is narrow, a row of posters where it's wide,
// which scrolls sideways when it holds more than fit. Read only, as the
// page is.

const KINDS: Record<MediaCardType, { kind: ShelfKind; empty: string; feeds: string }> = {
  mediaAdded: { kind: "added", empty: "Nothing new yet.", feeds: "a Plex or Jellyfin" },
  mediaEpisodes: { kind: "airs", empty: "No episodes this week.", feeds: "a Sonarr" },
  mediaFilms: { kind: "out", empty: "No films on the way.", feeds: "a Radarr" },
};

// How many the narrow list holds; at a set height, where the card scrolls,
// it lists all it was given.
const LISTED = 5;

export default function MediaWidget({
  type,
  title,
  cards,
  more = 0,
  unread = false,
  notes = [],
  trouble = [],
  late,
  drawnAt = 0,
  showTitle = true,
}: {
  type: MediaCardType;
  title: string;
  cards: MediaCard[];
  // How many the page has past those.
  more?: number;
  // No source could be read, and nothing is kept from before.
  unread?: boolean;
  // What it says of a source it couldn't read whole, as the page's row does.
  notes?: string[];
  // Which integration that was, and why, on an admin's page alone (#1246).
  trouble?: MediaTrouble[];
  // What's still being read, and when the board was drawn, to draw it again.
  late?: string;
  drawnAt?: number;
  // The layout editor's label toggle; without the heading there's no link
  // to the page, as on a feed card.
  showTitle?: boolean;
}) {
  const { kind, empty } = KINDS[type];
  const now = useNow(60_000);
  const [row, overflows] = useOverflows<HTMLDivElement>(cards.length);
  // Faded at its edge until it's scrolled to the end: posters that happened
  // to fit the card exactly looked like all there were (#1202's try-out).
  const [atEnd, setAtEnd] = useState(false);
  const onScroll = (e: UIEvent<HTMLElement>) => setAtEnd(e.currentTarget.scrollLeft + e.currentTarget.clientWidth >= e.currentTarget.scrollWidth - 8);
  const unlisted = Math.max(0, cards.length - LISTED) + more;
  // One or two on a wide card share its width, each with its words beside its
  // poster: a row of posters left most of it empty (#1478).
  const few = cards.length + more <= 2;
  // One by itself has the whole width: its name large beside the poster, and
  // when it airs at the other end. Not as large in a very short card
  // (.widget-low), which it filled.
  const alone = few && cards.length === 1 && more === 0;
  return (
    <section>
      {showTitle && (
        <SectionTitle
          action={
            <SiteLink
              href={`/media#${ROW_ANCHORS[kind]}`}
              aria-label={`View all: ${title}`}
              className="inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
            >
              View all
            </SiteLink>
          }
        >
          {title}
        </SectionTitle>
      )}
      <div className="glass-card @container p-6" data-media-widget={type}>
        <CardScroll>
          {late && <LateRedraw late={late} drawnAt={drawnAt} />}
          {/* An admin is told which and why, under it: twice was most of a
              short card. */}
          {trouble.length > 0 ? null : notes.length > 0 ? (
            <div className={`flex flex-col gap-1 ${cards.length > 0 ? "mb-4" : ""}`}>
              {notes.map((n) => (
                <p key={n} className="text-sm text-ink-60">
                  {n}
                </p>
              ))}
            </div>
          ) : (
            cards.length === 0 && <p className="text-sm text-ink-60">{unread ? "Can't be read just now. Try again later." : empty}</p>
          )}
          {trouble.length > 0 && <p className="text-xs text-ink-60">Seen by admins only:</p>}
          {trouble.length > 0 && (
            <ul className={`flex flex-col gap-1 text-xs text-ink-60 ${cards.length > 0 ? "mb-4" : ""}`}>
              {trouble.map((t) => (
                <li key={t.href} className="[overflow-wrap:anywhere]">
                  {t.name}: {t.line}.{" "}
                  <Link href={t.href} className="underline underline-offset-2 hover:text-ink-80 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                    Open it in Integrations
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {cards.length > 0 && (
            // A Tab stop when its row runs past the card, to scroll it from
            // the keyboard, as the page's row is on a phone. Its ring is on
            // the box round it, over the posters and clear of them, as the
            // row's own faded out with them (#1478).
            <div className="relative after:pointer-events-none after:absolute after:inset-x-1 after:-inset-y-2 after:rounded-[min(0.75rem,var(--control-radius))] after:outline-[color:var(--scene-from)] has-[>:focus-visible]:after:outline-2 @lg:mx-[calc(-1*var(--card-pad,1.5rem))]">
              <div
                ref={row}
                tabIndex={overflows ? 0 : undefined}
                onKeyDown={overflows ? toEnds : undefined}
                onScroll={onScroll}
                role={overflows ? "group" : undefined}
                aria-label={overflows ? title : undefined}
                className={`outline-none @lg:overflow-x-auto @lg:overscroll-x-contain @lg:scroll-px-[var(--card-pad,1.5rem)] @lg:pb-2 @lg:[scrollbar-color:color-mix(in_srgb,var(--fg)_35%,transparent)_transparent] @lg:[scrollbar-width:thin] ${overflows && !atEnd ? "@lg:[mask-image:linear-gradient(to_right,#000_calc(100%-4rem),transparent)]" : ""}`}
              >
                <ul data-rows className={`flex flex-col gap-3 @lg:flex-row @lg:px-[var(--card-pad,1.5rem)] ${few ? "@lg:items-center @lg:gap-6" : "@lg:w-max @lg:items-start @lg:gap-4"} @max-lg:[:not(.widget-sized)>section_&>li:nth-child(n+6)]:hidden`}>
                  {cards.map((c) => (
                    <Title key={c.key} card={c} kind={kind} now={now} few={few} alone={alone} />
                  ))}
                  {more > 0 && <li className="hidden w-24 shrink-0 self-center text-sm text-ink-60 @lg:block">And {more} more.</li>}
                </ul>
              </div>
            </div>
          )}
          {/* What the list leaves out, said, as the page's rows say it. */}
          {cards.length > 0 && unlisted > 0 && (
            <p className="mt-3 hidden text-sm text-ink-60 @max-lg:[:not(.widget-sized)>section_&]:block">And {unlisted} more.</p>
          )}
          {cards.length > 0 && more > 0 && <p className="mt-3 hidden text-sm text-ink-60 @max-lg:[.widget-sized>section_&]:block">And {more} more.</p>}
        </CardScroll>
      </div>
    </section>
  );
}

function Title({ card, kind, now, few, alone }: { card: MediaCard; kind: ShelfKind; now: number; few: boolean; alone: boolean }) {
  const sub = mediaDetail(card, kind);
  const wide = few ? "@lg:flex-1 @lg:gap-5" : "@lg:w-32 @lg:shrink-0 @lg:flex-col @lg:items-stretch @lg:gap-2 @lg:[.widget-short_&]:w-[calc(var(--short-poster)+10rem)]";
  return (
    // At a height with no room under a poster for its words, they're beside it,
    // and it's as tall as there is room for (--short-poster, #1246).
    <li className={`flex min-w-0 items-center gap-3 ${wide} @lg:[.widget-short_&]:flex-row @lg:[.widget-short_&]:items-center @lg:[.widget-short_&]:gap-3`}>
      {/* On the narrowest cards the words have the room. */}
      <div className={`w-12 shrink-0 @max-[11rem]:hidden ${few ? "@lg:w-28" : "@lg:w-auto"} @lg:[.widget-short_&]:w-[var(--short-poster)]`}>
        <Poster src={card.poster} name={card.name} />
      </div>
      <div className={`flex min-w-0 flex-col gap-0.5 ${alone ? "@lg:flex-1 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-8" : ""}`}>
        <div className={`flex min-w-0 flex-col gap-0.5 ${alone ? "@4xl:gap-1.5 @4xl:[.widget-low_&]:gap-0.5" : ""}`}>
          {/* No heading, as a feed card's headlines aren't: with the card's
              own off, a tall card took its name from the first (SizedCell). */}
          <p
            title={card.name}
            className={`line-clamp-2 text-sm leading-snug font-semibold [overflow-wrap:anywhere] pointer-coarse:line-clamp-none ${alone ? "@lg:text-xl @4xl:text-3xl @4xl:[.widget-low_&]:text-xl" : few ? "@lg:text-base" : ""}`}
          >
            {card.name}
          </p>
          {sub && (
            <p title={sub} className={`line-clamp-1 text-xs text-ink-70 [overflow-wrap:anywhere] @lg:line-clamp-2 ${alone ? "@lg:text-sm @4xl:text-base @4xl:[.widget-low_&]:text-sm" : ""}`}>
              {sub}
            </p>
          )}
        </div>
        <div className={`flex min-w-0 flex-col gap-0.5 empty:hidden ${alone ? "@lg:max-w-[45%] @lg:shrink-0 @lg:text-end" : ""}`}>
          <When card={card} kind={kind} now={now} className={alone ? "@lg:text-base @4xl:text-xl" : ""} />
          {card.on?.length ? <p className={`text-xs text-ink-60 ${alone ? "@4xl:text-sm" : ""}`}>On {card.on.join(" and ")}</p> : null}
        </div>
      </div>
    </li>
  );
}

// In the place of a card that's for nobody, for an admin alone: why, and
// where to change it. Everyone else's board leaves the card out.
export function MediaWidgetOff({ type, title, reason, showTitle = true }: { type: MediaCardType; title: string; reason: "off" | "unfed"; showTitle?: boolean }) {
  const general = (
    <Link href="/admin/general#settings-card-media-page" className="underline underline-offset-2 hover:text-ink-80">
      Admin → General
    </Link>
  );
  return (
    <section>
      {showTitle && <SectionTitle>{title}</SectionTitle>}
      <div className="glass-card p-6" data-media-widget={type}>
        <p className="text-sm text-ink-60">
          {reason === "off" ? (
            <>The Media page is off, so only admins see this card. Turn it on in {general}.</>
          ) : (
            <>
              Nothing feeds this card, so only admins see it. Choose {KINDS[type].feeds} under the Media page&apos;s What feeds it, in {general}, and
              check it&apos;s switched on in Integrations.
            </>
          )}
        </p>
      </div>
    </section>
  );
}
