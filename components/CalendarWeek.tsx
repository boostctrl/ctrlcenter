"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { CARD_CALENDAR, WEEK_LISTED, aheadRows, cardDetail, cardTime, dayHref, formatDay, rowWords, weekPicks, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";
import { NothingOwn, NothingUpcoming } from "./AgendaList";
import { SourceDot } from "./calendar/SourceDot";
import { SiteLink } from "./SiteHref";

// A calendar's card where it's wide (#1224): the seven days from today, and
// what's next after them. A column each where words fit one, else two rows
// of four with what's later in the eighth place, by the card's own width.
// Read only, as the list is; each thing opens its day on the calendar page,
// which has its details.

// A cell's line on its left, on all but a row's first: every fourth cell
// begins a row, or the first alone where the seven are side by side.
const cell = (i: number) =>
  i === 0 ? "pr-3" : i === 4 ? "pr-3 @5xl:border-l @5xl:border-fg/10 @5xl:pl-3" : "border-l border-fg/10 px-3";

// How many things a day lists: four, or as many as a card that was given a
// height has room for, where its fullest day has `most` (#1248: "+2 more"
// stayed over an empty half of a tall one). One more at a time, each drawn
// and measured before the screen is painted.
function useListed(list: RefObject<HTMLElement | null>, key: string, most: number): number {
  const [fit, setFit] = useState({ key, listed: WEEK_LISTED, settled: false });
  if (fit.key !== key) setFit({ key, listed: WEEK_LISTED, settled: false });
  useLayoutEffect(() => {
    const box = boxOf(list.current);
    // Not on show: a narrow card has the list instead.
    if (!box || fit.settled || fit.key !== key || list.current?.getClientRects().length === 0) return;
    const measure = () => {
      const over = box.scrollHeight > box.clientHeight + 1;
      if (over) setFit({ key, listed: Math.max(WEEK_LISTED, fit.listed - 1), settled: true });
      else setFit({ key, listed: Math.min(most, fit.listed + 1), settled: fit.listed >= most });
    };
    measure();
  }, [list, key, most, fit]);
  useLayoutEffect(() => {
    const box = boxOf(list.current);
    if (!box || typeof ResizeObserver === "undefined") return;
    let size = `${box.clientWidth} ${box.clientHeight}`;
    const observer = new ResizeObserver(() => {
      const next = `${box.clientWidth} ${box.clientHeight}`;
      if (next === size) return;
      size = next;
      setFit((was) => ({ key: was.key, listed: WEEK_LISTED, settled: false }));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [list]);
  return fit.key === key ? fit.listed : WEEK_LISTED;
}

// What scrolls in a card that was given a height, as SizedCell finds it: its
// inner box, or the card where it has neither fill nor border.
function boxOf(el: HTMLElement | null): HTMLElement | null {
  const inner = el?.closest<HTMLElement>(".widget-sized .card-scroll");
  return !inner ? null : getComputedStyle(inner).display === "contents" ? inner.closest<HTMLElement>(".glass-card") : inner;
}

export default function CalendarWeek({
  entries,
  sources,
  now,
  quiet = true,
  own = "",
  pageOpen = false,
}: {
  entries: CalendarEntry[];
  sources: CalendarSource[];
  now: number;
  quiet?: boolean;
  // As AgendaList's.
  own?: string;
  pageOpen?: boolean;
}) {
  const { timezone, timeFormat } = useLocalePrefs();
  const by = new Map(sources.map((s) => [s.id, s]));
  const list = useRef<HTMLOListElement>(null);
  const { days: least } = weekPicks(entries, sources, now, timezone);
  const counts = least.map((d) => d.picks.length + d.more);
  const listed = useListed(list, counts.join(), Math.max(...counts));
  const { days, later } = weekPicks(entries, sources, now, timezone, listed);
  if (later.length === 0 && days.every((d) => d.picks.length === 0)) return <NothingUpcoming quiet={quiet} />;
  // Any of its own ahead, listed here or not, as the narrow card has it.
  const theirs = [...days.flatMap((d) => d.picks), ...aheadRows(entries, now, timezone).map((r) => r.entry)].some((e) => e.source === CARD_CALENDAR);
  // `alone`: the one thing on its day, with the column to itself.
  const item = (e: CalendarEntry, day: string, said: string[], alone = false) => {
    const inside = (
      <>
        <SourceDot source={by.get(e.source)} className="mt-1.5 h-2 w-2" />
        <div className="min-w-0">
          <p title={e.title} className={`text-sm leading-snug [overflow-wrap:anywhere] text-ink-90 ${alone ? "line-clamp-5" : "line-clamp-2"}`}>
            {e.title}
          </p>
          <p className="line-clamp-2 text-xs text-pretty text-ink-55" suppressHydrationWarning>
            {said.filter(Boolean).join(" · ")}
          </p>
        </div>
      </>
    );
    return (
      <li key={e.id} className={pageOpen ? "min-w-0" : "flex min-w-0 gap-1.5"}>
        {pageOpen ? (
          <SiteLink href={dayHref(day)} className="accent-focus -mx-1.5 -my-1 flex min-w-0 gap-1.5 rounded-lg px-1.5 py-1 outline-none hover:bg-fg/[0.04]">
            {inside}
          </SiteLink>
        ) : (
          inside
        )}
      </li>
    );
  };
  const heading = (day: string, i: number) => (
    <>
      <span className={`text-sm font-semibold ${i === 0 ? "text-ink-90" : "text-ink-70"}`} suppressHydrationWarning>
        {i === 0 ? "Today" : formatDay(day, { weekday: "short" })}
      </span>
      <span className="text-xs text-ink-55 even-figures" suppressHydrationWarning>
        {formatDay(day, { month: "short", day: "numeric" })}
      </span>
    </>
  );
  return (
    <>
      {own && !theirs && <NothingOwn name={own} />}
      <ol ref={list} className="grid grid-cols-4 gap-y-6 @5xl:grid-cols-7">
        {days.map(({ day, picks, more }, i) => (
          <li key={day} className={`flex min-w-0 flex-col gap-2.5 ${cell(i)}`} suppressHydrationWarning>
            {pageOpen ? (
              // A Tab stop only on a day with nothing else to press.
              <SiteLink
                href={dayHref(day)}
                tabIndex={picks.length > 0 ? -1 : undefined}
                className="accent-focus -mx-1.5 -my-1 flex flex-wrap items-baseline gap-x-1.5 rounded-lg px-1.5 py-1 outline-none hover:bg-fg/[0.04]"
                suppressHydrationWarning
              >
                {heading(day, i)}
              </SiteLink>
            ) : (
              <p className="flex flex-wrap items-baseline gap-x-1.5" suppressHydrationWarning>
                {heading(day, i)}
              </p>
            )}
            {picks.length > 0 && (
              <ul className="flex flex-col gap-2">
                {picks.map((e) => {
                  const time = cardTime(e, day, timezone, now, timeFormat);
                  const what = [cardDetail(e) ?? "", e.where ?? ""];
                  // What takes the day says what or where it is, in place of a time.
                  return item(e, day, e.allDay && time !== "Now" && what.some(Boolean) ? what : [time, ...what], picks.length + more === 1);
                })}
              </ul>
            )}
            {more > 0 &&
              (pageOpen ? (
                <SiteLink href={dayHref(day)} className="accent-focus -my-1 flex items-center rounded-lg py-1 pl-3.5 text-xs text-ink-60 outline-none hover:text-ink-90 pointer-coarse:min-h-11">
                  +{more} more <span className="sr-only">on {formatDay(day)}</span>
                </SiteLink>
              ) : (
                <p className="pl-3.5 text-xs text-ink-60">+{more} more</p>
              ))}
          </li>
        ))}
        {later.length > 0 && (
          <li className="flex min-w-0 flex-col gap-2.5 border-l border-fg/10 pl-3 @5xl:col-span-7 @5xl:flex-row @5xl:gap-6 @5xl:border-t @5xl:border-l-0 @5xl:pt-4 @5xl:pl-0">
            <p className="text-sm leading-snug font-semibold text-ink-70">Later</p>
            <ul className="flex min-w-0 flex-col gap-2 @5xl:grid @5xl:flex-1 @5xl:grid-cols-3 @5xl:gap-6">
              {later.map((row) => {
                const { day, time } = rowWords(row, now, timezone, timeFormat);
                return item(row.entry, row.iso, [day, row.entry.allDay ? "" : time, cardDetail(row.entry) ?? "", row.entry.where ?? ""]);
              })}
            </ul>
          </li>
        )}
      </ol>
    </>
  );
}
