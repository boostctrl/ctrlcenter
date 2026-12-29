"use client";

import { useLocalePrefs } from "./PrefsProvider";
import { aheadRows, listPicks, rowWords, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";
import { SourceDot } from "./calendar/SourceDot";

// The next `count` things on a calendar's card, each with its day and time.
// Times are the visitor's own zone's (it starts as the admin default so
// hydration matches SSR, then switches on mount, like TimeWeather), and so
// is the last cut: an all-day event stays until its day ends here, which
// the server can't know (#849). `now` is passed in (computed at the request
// boundary) so the first render is pure.
export default function AgendaList({
  entries,
  sources,
  now,
  count,
  quiet = true,
}: {
  entries: CalendarEntry[];
  sources: CalendarSource[];
  now: number;
  count: number;
  // Everything it shows was read, so nothing on it is nothing on.
  quiet?: boolean;
}) {
  const { timezone, timeFormat } = useLocalePrefs();
  const by = new Map(sources.map((s) => [s.id, s]));
  const { rows, more } = listPicks(aheadRows(entries, now, timezone), count);
  if (rows.length === 0) return <NothingUpcoming quiet={quiet} />;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => {
          const e = row.entry;
          const { day, time } = rowWords(row, now, timezone, timeFormat);
          const said = [e.detail, e.where].filter(Boolean).join(" · ");
          return (
            <li key={e.id} className="flex items-baseline gap-4">
              <div className="w-24 shrink-0">
                <span className="block text-sm font-medium text-ink-80" suppressHydrationWarning>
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
            </li>
          );
        })}
      </ul>
      {/* Those passed over for the calendar's own: see listPicks. */}
      {more > 0 && (
        <p className="mt-3 text-xs text-ink-60" suppressHydrationWarning>
          {more === 1 ? "1 episode or film in between isn't listed." : `${more} episodes and films in between aren't listed.`}
        </p>
      )}
    </>
  );
}

// Said in place of a list with nothing on it, but not beside a calendar that
// couldn't be read (`quiet` false): the card says that instead (#954).
export function NothingUpcoming({ quiet }: { quiet: boolean }) {
  return quiet ? <p className="text-sm text-ink-60">No upcoming events.</p> : null;
}
