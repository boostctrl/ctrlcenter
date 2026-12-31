"use client";

import type { CSSProperties } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { dayKeyAt } from "@/lib/calendar";
import { CARD_CALENDAR, aheadRows, dayHref, listPicks, rowWords, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";
import { SourceDot } from "./calendar/SourceDot";
import { SiteLink } from "./SiteHref";

const ROW = "flex items-baseline gap-4 @max-[13rem]:flex-col @max-[13rem]:items-stretch @max-[13rem]:gap-0.5";

// The next `count` things on a calendar's card, each with its day and time.
// Times are the visitor's own zone's (it starts as the admin default so
// hydration matches SSR, then switches on mount, like TimeWeather), and so
// is the last cut: an all-day event stays until its day ends here, which
// the server can't know (#849). `now` is passed in (computed at the request
// boundary) so the first render is pure. Each opens its day on the calendar
// page, where that's theirs to open: its details are there, and its name in
// full (#1248).
export default function AgendaList({
  entries,
  sources,
  now,
  count,
  columns = false,
  quiet = true,
  own = "",
  pageOpen = false,
}: {
  entries: CalendarEntry[];
  sources: CalendarSource[];
  now: number;
  count: number;
  // Two columns of that many, the soonest down the first.
  columns?: boolean;
  // Everything it shows was read, so nothing on it is nothing on.
  quiet?: boolean;
  // The calendar's name, when it's to say so with none of its own coming.
  own?: string;
  pageOpen?: boolean;
}) {
  const { timezone, timeFormat } = useLocalePrefs();
  const by = new Map(sources.map((s) => [s.id, s]));
  const ahead = aheadRows(entries, now, timezone);
  const { rows, more, moreOf, moreFrom } = listPicks(ahead, columns ? 2 * count : count, dayKeyAt(now, timezone));
  const unlisted = `And ${more} more${moreOf && ` ${moreOf}`} in between.`;
  if (rows.length === 0) return <NothingUpcoming quiet={quiet} />;
  return (
    <>
      {own && !ahead.some((r) => r.entry.source === CARD_CALENDAR) && <NothingOwn name={own} />}
      <ul
        className={columns ? "grid grid-flow-col grid-cols-2 grid-rows-[repeat(var(--rows),auto)] gap-x-8 gap-y-3" : "flex flex-col gap-3"}
        style={columns ? ({ "--rows": Math.min(count, rows.length) } as CSSProperties) : undefined}
        data-rows
      >
        {rows.map((row) => {
          const e = row.entry;
          const { day, time } = rowWords(row, now, timezone, timeFormat);
          const said = [e.detail, e.where].filter(Boolean).join(" · ");
          const inside = (
            <>
              {/* On the narrowest card the day and time go over the title,
                  which was down to a letter or two beside them (#1386). */}
              <div className="w-24 shrink-0 @max-[13rem]:w-auto">
                <span className="block text-sm font-medium text-ink-80 @max-[13rem]:mr-2 @max-[13rem]:inline" suppressHydrationWarning>
                  {day}
                </span>
                <span className="text-xs text-ink-45" suppressHydrationWarning>
                  {time}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-ink-90">
                  {/* Which it's from, where there's more than the calendar:
                      beside the title's first line, which the day beside it
                      is level with, where large text gives it two. */}
                  {sources.length > 1 && <SourceDot source={by.get(e.source)} className="mt-[calc(0.5lh-0.25rem)] h-2 w-2 self-start" />}
                  <span className="line-clamp-2 min-w-0 self-baseline [overflow-wrap:anywhere] type-wrap">{e.title}</span>
                </p>
                {said && <p className={`truncate text-xs text-ink-45 type-wrap ${sources.length > 1 ? "pl-4" : ""}`}>{said}</p>}
              </div>
            </>
          );
          return (
            <li key={e.id} className={pageOpen ? "" : ROW}>
              {pageOpen ? (
                // Its room reaches half of the gap to the next, for a finger.
                <SiteLink href={dayHref(row.iso)} className={`accent-focus -mx-2 -my-1.5 min-h-11 rounded-lg px-2 py-1.5 outline-none hover:bg-fg/[0.04] ${ROW}`}>
                  {inside}
                </SiteLink>
              ) : (
                inside
              )}
            </li>
          );
        })}
      </ul>
      {/* Those passed over for the calendar's own, or for an announcement: see
          listPicks. */}
      {more > 0 && (
        <p className="mt-3 text-xs text-ink-60" suppressHydrationWarning>
          {pageOpen && moreFrom ? (
            <SiteLink
              href={dayHref(moreFrom)}
              suppressHydrationWarning
              className="accent-focus rounded underline underline-offset-2 outline-none hover:text-ink-90 on-phone:-my-3 on-phone:flex on-phone:min-h-11 on-phone:items-center pointer-coarse:-my-3 pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center"
            >
              {unlisted}
            </SiteLink>
          ) : (
            unlisted
          )}
        </p>
      )}
    </>
  );
}

// Over a list of nothing but holidays and the like, on a card headed "Bins".
export function NothingOwn({ name }: { name: string }) {
  return <p className="mb-4 text-sm text-ink-60 [overflow-wrap:anywhere]">Nothing coming up on {name} itself.</p>;
}

// Said in place of a list with nothing on it, but not beside a calendar that
// couldn't be read (`quiet` false): the card says that instead (#954).
export function NothingUpcoming({ quiet }: { quiet: boolean }) {
  return quiet ? <p className="text-sm text-ink-60">No upcoming events.</p> : null;
}
