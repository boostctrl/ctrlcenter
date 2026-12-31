"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { dayKeyAt } from "@/lib/calendar";
import { buttonClasses } from "@/lib/buttons";
import {
  cappedWords,
  dayHeading,
  leadStories,
  leadTime,
  rowSpans,
  seenId,
  storiesByDay,
  storyTime,
  whatsNew,
  type Reading,
  type ReadingItem,
} from "@/lib/reading";
import { ChipToggles } from "@/components/ChipGroup";
import { EmptyState } from "@/components/kit/states";
import { useViewerZone } from "@/components/PrefsProvider";
import { useViewingAs } from "@/components/SiteHref";
import { StoriesInList } from "./cameFrom";
import { GroupHeading, Lead, Row } from "./Story";
import { usePictureLuck } from "./usePictureLuck";
import { markRead, readKeys, restoreRead, useLook, useMounted, usePickedFeeds, useReadBefore, useReadKeys } from "./store";

// The reading page under its heading (#841, #1147): what's new since the
// reader last looked, said up top; chips to show only some feeds; the day's
// lead stories, larger than the rest, with their pictures; and the rest
// under their days, each with its time, newest first, across the screen's
// whole width.
//
// What's read, what was here at the last look and the feeds picked are
// remembered on this device (./store.ts), and nothing about them reaches
// the server. Under View as (#786) they're neither person's: nothing is
// dimmed or new, nothing can be marked, and a feed picked isn't kept.

const NONE: string[] = [];
const SPAN_TWO = { 3: "md:col-span-3", 6: "md:col-span-6" };
const SPAN_THREE = { 2: "xl:col-span-2", 3: "xl:col-span-3", 6: "xl:col-span-6" };
// A finger's target on a tablet too, where the small button is compact.
const SMALL = `${buttonClasses("ghost", "sm")} pointer-coarse:min-h-11`;

export default function ReadingList({ reading, now: drawn, admin = false }: { reading: Reading; now: number; admin?: boolean }) {
  const { feeds, cards, items, notes, capped } = reading;
  const viewingAs = useViewingAs() !== null;
  const { timezone, timeFormat } = useViewerZone();
  const mounted = useMounted();
  const leadsId = useId();
  const daysId = useId();
  const chipsId = useId();
  const [chipsOpen, setChipsOpen] = useState(false);
  // The page's clock: the server's to start with, so the first draw matches
  // what it sent, then the device's, so a page left open moves on a day.
  const [now, setNow] = useState(drawn);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const today = dayKeyAt(now, timezone);

  const stored = useReadKeys();
  const read = viewingAs ? NONE : stored;
  const readSet = useMemo(() => new Set(read), [read]);
  const readBefore = useReadBefore(items, viewingAs);
  const look = useLook(items, feeds, viewingAs);
  const fresh = useMemo(() => new Set(look?.fresh ?? NONE), [look]);
  const isFresh = (item: ReadingItem) => fresh.has(seenId(item.key));

  // No chip on means every feed. One remembered that isn't on the page now
  // (its feed is quiet, or gone) picks nothing.
  const [remembered, remember] = usePickedFeeds();
  const [unkept, setUnkept] = useState<string[]>(NONE);
  // Opened from a feed card (/reading?card=<id>), the page shows that card's
  // feeds, over what's remembered, until a chip is pressed. Every feed on
  // the page picked is the same as none, and so is a card with nothing here.
  // Read from the address, not kept, so Back shows what the address says.
  const card = useSearchParams().get("card");
  const opened = useMemo(() => {
    if (card === null) return null;
    const its = Object.hasOwn(cards, card) ? cards[card] : NONE;
    return its.length === feeds.length ? NONE : its;
  }, [card, cards, feeds]);
  const picked = useMemo(() => (opened ?? (viewingAs ? unkept : remembered)).filter((id) => feeds.some((f) => f.id === id)), [opened, viewingAs, unkept, remembered, feeds]);
  const pick = (next: string[]) => {
    (viewingAs ? setUnkept : remember)(next);
    // The address stops naming the card, so a reload keeps this choice.
    if (card !== null) window.history.replaceState(null, "", window.location.pathname);
  };
  // "Show every feed" goes once it's pressed: the focus moves to the chips,
  // or on a phone to the button they're folded under.
  const chipsRow = useRef<HTMLDivElement>(null);
  const showAll = () => {
    pick([]);
    [...(chipsRow.current?.querySelectorAll("button") ?? [])].find((b) => b.checkVisibility?.() ?? true)?.focus();
  };
  const names = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);
  const shown = useMemo(() => (picked.length === 0 ? items : items.filter((i) => i.feeds.some((f) => picked.includes(f)))), [items, picked]);
  const leads = useMemo(() => leadStories(shown, timezone, readBefore), [shown, timezone, readBefore]);
  const pictured = leads[0]?.picture !== undefined;
  const days = useMemo(() => {
    const leading = new Set(leads.map((i) => i.key));
    return storiesByDay(shown.filter((i) => !leading.has(i.key)), timezone);
  }, [shown, leads, timezone]);

  // What a story opened from here goes on through (#1501): these, in the order
  // they stand on the page.
  const inOrder = useMemo(
    () => [...leads, ...days.flatMap((d) => d.items)].flatMap(({ page, brief, title, feeds: [feed] }) => (page || brief ? [{ href: (page ?? brief)!, title, from: feeds.length > 1 ? names.get(feed) : undefined }] : [])),
    [leads, days, feeds, names]
  );

  // What was read before the last Mark all as read, to put back with Undo:
  // the button doesn't turn into its opposite under the pointer, where a
  // second press would have unmarked every story, those read one by one
  // before too (#841's try-out).
  const [before, setBefore] = useState<string[] | null>(null);
  const mark = (keys: string[], on: boolean) => {
    if (viewingAs) return;
    setBefore(null);
    markRead(keys, on);
  };
  const markAll = () => {
    if (viewingAs) return;
    const had = readKeys();
    markRead(shown.map((i) => i.key), true);
    setBefore(had);
  };
  const undo = () => {
    if (viewingAs || before === null) return;
    restoreRead(before);
    setBefore(null);
  };

  const unread = shown.filter((i) => !readSet.has(i.key)).length;
  // New and not read yet: what a story's "New" mark says, and what a
  // feed's chip and the headline count.
  const freshUnread = (item: ReadingItem) => isFresh(item) && !readSet.has(item.key);
  const said = whatsNew(
    {
      stories: shown.length,
      unread,
      arrived: shown.filter(isFresh).length,
      fresh: shown.filter(freshUnread).length,
      feeds: picked.length || feeds.length,
      since: look?.since ?? null,
      latest: shown.find((i) => i.at !== null)?.at ?? null,
    },
    now,
    timezone,
    timeFormat
  );
  // How many of each feed's stories are new, for its chip.
  const freshIn = new Map<string, number>();
  for (const item of items) if (freshUnread(item)) for (const f of item.feeds) freshIn.set(f, (freshIn.get(f) ?? 0) + 1);

  const { without, onPicture } = usePictureLuck(items);
  const story = (item: ReadingItem) => {
    const isRead = readSet.has(item.key);
    return {
      item,
      from: item.feeds.map((f) => names.get(f) ?? "").filter(Boolean).join(", "),
      feed: names.get(item.feeds[0] ?? "") ?? "",
      read: isRead,
      fresh: freshUnread(item),
      onMark: viewingAs ? undefined : (on: boolean) => mark([item.key], on),
      onPicture: (came: boolean) => onPicture(item, came),
      noGap: without.has(item.feeds[0]),
    };
  };
  // With some feeds picked, only what's about their cards is said.
  const about = ({ card: id }: { card: string }) => picked.length === 0 || (cards[id] ?? NONE).some((f) => picked.includes(f));
  const noted = notes.filter(about);
  const more = cappedWords([...new Set(capped.filter(about).map((c) => c.name))]);
  const foot = (more || admin) && (
    <div className="on-page flex flex-col gap-1 text-sm text-ink-60">
      {more && <p>{more}</p>}
      {admin && (
        <p>
          These are the RSS feed cards on your boards. Add one, or change a card&apos;s feeds, in{" "}
          <Link href="/admin/boards" className="underline underline-offset-2 hover:text-ink-90">
            Boards &amp; widgets
          </Link>
          .
        </p>
      )}
    </div>
  );

  if (items.length === 0) {
    // Under a feed that's slow or can't be read, that line says it all.
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          title={notes.length > 0 ? "Nothing to read just now" : "Nothing in the feeds yet"}
          action={
            admin && (
              <Link href="/admin/boards" className={buttonClasses("primary", "sm")}>
                Open Boards &amp; widgets
              </Link>
            )
          }
        >
          {notes.map((note) => (
            <p key={note.card}>{note.text}</p>
          ))}
          {notes.length === 0 && (admin ? "Your RSS feed cards have no stories just now. What each reads is in its settings." : "A story shows here once one of its feeds has one.")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <section aria-label="What's new" className="glass-card relative overflow-hidden px-5 py-4 sm:px-6 sm:py-5">
        {/* A wash of the theme's accent behind the words, as the calendar
            page's header has behind the date. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(70% 180% at 0% 0%, color-mix(in srgb, var(--accent-from) 18%, transparent), transparent 62%)" }}
        />
        {/* What it says depends on what this device remembers, which the
            server can't know: it's shown once the page is up, so the words
            don't change under the reader. The button stands beside them:
            on a phone beside the smaller line, so the lead story's
            headline is on the first screen. */}
        <div className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 sm:gap-x-8">
          <p
            role="status"
            className={`col-span-2 text-2xl leading-tight font-semibold tracking-tight transition-opacity duration-200 motion-reduce:transition-none sm:col-span-1 sm:text-3xl ${mounted ? "" : "opacity-0"}`}
            suppressHydrationWarning
          >
            {said.headline}
          </p>
          <p className={`col-start-1 mt-1 text-sm text-ink-70 transition-opacity duration-200 motion-reduce:transition-none ${mounted ? "" : "opacity-0"}`} suppressHydrationWarning>
            {said.detail}
          </p>
          {/* Undo stands beside Mark all as read once other feeds' stories
              are on show, still unread, and instead of it until then. */}
          {!viewingAs && (before !== null || unread > 0) && (
            <div className="col-start-2 row-start-2 flex shrink-0 flex-wrap justify-end gap-2 sm:row-span-2 sm:row-start-1">
              {before !== null && (
                <button type="button" className={SMALL} onClick={undo}>
                  Undo
                </button>
              )}
              {unread > 0 && (
                <button type="button" className={SMALL} onClick={markAll}>
                  Mark all as read
                </button>
              )}
            </div>
          )}
        </div>
        {noted.length > 0 && (
          <div className="relative mt-3 flex flex-col gap-1 border-t border-fg/10 pt-3 text-sm text-ink-70">
            {noted.map((note) => (
              <p key={note.card}>{note.text}</p>
            ))}
          </div>
        )}
      </section>

      {feeds.length > 1 && (
        <div ref={chipsRow} className="flex flex-wrap items-center gap-2">
          {/* On a phone, more than a row of chips waits under one button,
              as the calendar page's do, so the lead story stays on the
              first screen. */}
          {feeds.length > 2 && (
            <button
              type="button"
              aria-expanded={chipsOpen}
              aria-controls={chipsId}
              onClick={() => setChipsOpen((o) => !o)}
              className={`${buttonClasses("ghost", "md", { onPage: true })} sm:hidden`}
            >
              {picked.length === 0 ? `All ${feeds.length} feeds` : `Showing ${picked.length} of ${feeds.length} feeds`}
            </button>
          )}
          <div id={chipsId} className={feeds.length > 2 ? `max-sm:order-last max-sm:w-full ${chipsOpen ? "" : "max-sm:hidden"}` : ""}>
            <ChipToggles
              label="Show only these feeds"
              size="sm"
              onPage
              options={feeds.map((f) => ({
                value: f.id,
                label: (
                  <>
                    <span className="line-clamp-2 min-w-0 text-left [overflow-wrap:anywhere] whitespace-normal sm:max-w-64">{f.name}</span>
                    {(freshIn.get(f.id) ?? 0) > 0 && (
                      <>
                        <span className="sr-only">, </span>
                        <span className="shrink-0 rounded-full bg-fg/10 px-1.5 text-[11px] leading-4 font-medium text-ink-80 even-figures">{freshIn.get(f.id)} new</span>
                      </>
                    )}
                  </>
                ),
              }))}
              selected={picked}
              onChange={pick}
            />
          </div>
          {/* One press back to everything, on a phone beside the button the
              chips are folded under. */}
          {picked.length > 0 && (
            <button type="button" onClick={showAll} className={`${SMALL} page-control`}>
              Show every feed
            </button>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <EmptyState title="Nothing in these feeds yet" />
      ) : (
        <StoriesInList stories={inOrder}>
          {leads.length > 0 && (
            <section aria-labelledby={leadsId}>
              <h2 id={leadsId} className="sr-only">
                Lead stories
              </h2>
              {/* The first across two thirds of a wide screen, the others
                  stacked beside it; on a tablet the others side by side
                  under it; on a phone one under the other. With no
                  pictures (pictures lead, so the first has none), they
                  stand side by side on a wide screen, where the first
                  alone beside two was a card mostly empty. */}
              <ul
                className={`grid grid-cols-1 gap-4 ${leads.length === 1 ? "" : pictured ? "md:grid-cols-2 lg:grid-cols-3" : leads.length === 2 ? "md:grid-cols-2" : "md:grid-cols-2 lg:grid-cols-3"}`}
              >
                {leads.map((item, n) => (
                  <li
                    key={item.key}
                    data-read={readSet.has(item.key) || undefined}
                    className={`group glass-card relative min-w-0 ${
                      !pictured
                        ? n === 0 && leads.length === 3
                          ? "md:col-span-2 lg:col-span-1"
                          : ""
                        : n === 0
                          ? `md:col-span-2 ${leads.length === 3 ? "lg:row-span-2" : ""}`
                          : leads.length === 2
                            ? "md:col-span-2 lg:col-span-1"
                            : ""
                    }`}
                  >
                    <Lead {...story(item)} time={item.at === null ? storyTime(item, now, timezone, timeFormat) : leadTime(item.at, now, timezone, timeFormat)} big={n === 0} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {days.map(({ day, items: stories }, n) => {
            const heading = day === null ? null : dayHeading(day, today);
            const id = `${daysId}-${n}`;
            // Its lead stories are above, so the count is of the others.
            const more = leads.some((i) => i.when !== null && dayKeyAt(i.when, timezone) === day) ? "more " : "";
            return (
              <section key={day ?? "undated"} aria-labelledby={id} className="glass-card px-5 pt-4 sm:px-6">
                <GroupHeading id={id} aside={`${stories.length} ${more}${stories.length === 1 ? "story" : "stories"}`}>
                  {heading === null ? (
                    "No date"
                  ) : (
                    <>
                      <span>
                        {heading.name}
                        {heading.date && <span className="sr-only">,</span>}
                      </span>
                      {/* As wide as it is whole (w-max), which is what the heading counts
                          as its narrowest, and broken only when that's wider than the card
                          (max-w-full): large text in a wide font ran it past a 320px
                          card's edge (#824). */}
                      {heading.date && <span className="w-max max-w-full font-normal text-ink-60">{heading.date}</span>}
                    </>
                  )}
                </GroupHeading>
                {/* Read row by row, newest first, every row full. */}
                <ul className="-mx-5 grid grid-cols-1 sm:-mx-6 md:grid-cols-6">
                  {stories.map((item, i) => {
                    const span = rowSpans(i, stories.length);
                    return (
                      <li
                        key={item.key}
                        data-read={readSet.has(item.key) || undefined}
                        className={`group relative min-w-0 border-t border-fg/10 px-5 py-4 sm:px-6 ${SPAN_TWO[span.two]} ${SPAN_THREE[span.three]}`}
                      >
                        <Row {...story(item)} time={day === null && item.ahead === undefined ? "" : storyTime(item, now, timezone, timeFormat)} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </StoriesInList>
      )}

      {foot}
    </div>
  );
}
