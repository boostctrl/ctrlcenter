"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { dayKeyAt } from "@/lib/calendar";
import {
  CALENDAR_VIEWS,
  canPage,
  clampDay,
  entriesByDay,
  formatDay,
  isDay,
  monthStart,
  pageDay,
  viewDay,
  viewLabel,
  weekOf,
  type CalendarEntry,
  type CalendarPageData,
  type CalendarSource,
  type CalendarViewId,
} from "@/lib/calendar-page";
import { buttonClasses } from "@/lib/buttons";
import { settingsCardId } from "@/lib/nav";
import { ChipGroup, ChipToggles } from "@/components/ChipGroup";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { useLiveForecast } from "@/components/useLiveWeather";
import { LIVE_CARD_MS, useLiveTiles } from "@/components/useLiveTiles";
import AddCalendar from "./AddCalendar";
import AgendaView from "./AgendaView";
import EntryDetails from "./EntryDetails";
import MonthView from "./MonthView";
import TodayHeader from "./TodayHeader";
import WeekView from "./WeekView";
import { CalendarProvider, SourceDot, bringIntoView, focusFirst, focusStill, type CalendarShared } from "./parts";
import { useCalendarMemory, usePhone } from "./useCalendarMemory";
import { useLateRedraw } from "../useLateRedraw";

const VIEW_NAMES: Record<CalendarViewId, string> = { month: "Month", week: "Week", agenda: "Agenda" };
const STEP_NAMES: Record<CalendarViewId, string> = { month: "month", week: "week", agenda: "week" };
const VIEWS_ID = "calendar-views";
const CHIPS_ID = "calendar-chips";
// The admin's card for this page's settings, on Admin → General
// (components/admin/settings/CalendarPageSettings.tsx names it the same).
const CALENDAR_SETTINGS_CARD = "Calendar page";
// The day the views are turned to, in the address: Back from an app opened
// in this tab forgot the month (#1244), and it can be sent to someone.
const DAY_PARAM = "day";
function sayDay(day: string | null) {
  const url = new URL(window.location.href);
  if (day) url.searchParams.set(DAY_PARAM, day);
  else url.searchParams.delete(DAY_PARAM);
  window.history.replaceState(null, "", url);
}

// The calendar page (#839), under its heading: today's header, then the
// month, the week or the agenda of everything the page was sent, with a
// chip for each source to show or hide it. The view picked and the sources
// hidden are remembered on the device. A phone opens on the agenda, a wider
// screen on the month: until the page is up and knows which it's on, both
// are laid out and the stylesheet shows one.
export default function CalendarPageView({ data: sent, admin }: { data: CalendarPageData; admin: boolean }) {
  const { timezone, timeFormat, weekStart, units, location } = useLocalePrefs();
  // Someone's own place has its own forecast, as a weather card's does
  // (#1476). Until it's in, or where it can't be had, it's the site's, and the
  // page says which.
  const { forecast: own } = useLiveForecast(null, sent.weather !== null && !location.isDefault);
  const data = useMemo<CalendarPageData>(
    () =>
      own && !location.isDefault
        ? {
            ...sent,
            weather: {
              units,
              now: { temperature: own.current.temperature, code: own.current.code, isDay: own.current.isDay },
              days: Object.fromEntries(own.daily.map((d) => [d.date, { code: d.code, max: d.max, min: d.min, precip: d.precipProbabilityMax ?? null }])),
            },
          }
        : sent,
    [sent, own, location.isDefault, units]
  );
  const weatherFor = data === sent ? undefined : location.label || "Your location";
  const router = useRouter();
  const [memory, remember] = useCalendarMemory();
  const phone = usePhone();
  // The page's clock: the server's to start with, so the first draw matches
  // what it sent, then the device's, so a page left open moves on to tomorrow.
  const [now, setNow] = useState(data.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const today = clampDay(dayKeyAt(now, timezone), data.from, data.to);
  const late = data.sources
    .filter((s) => s.late)
    .map((s) => s.id)
    .join(" ");
  useLateRedraw(late, data.now);
  // Left open, it's drawn again as a board with a calendar on it is: it kept
  // the events, and the site's settings, it was opened with (#1244).
  useLiveTiles(LIVE_CARD_MS, useCallback(() => router.refresh(), [router]));

  // The day the views are turned to (today until they're paged), the day
  // picked in the month, and the entry whose details are open.
  const asked = useSearchParams().get(DAY_PARAM);
  const [turned, setTurnedTo] = useState<string | null>(asked && isDay(asked) ? clampDay(asked, data.from, data.to) : null);
  const setTurned = (day: string | null) => {
    setTurnedTo(day);
    sayDay(day);
  };
  const [picked, setPicked] = useState<string | null>(turned);
  const pick = (day: string) => {
    setPicked(day);
    sayDay(day);
  };
  const [opened, setOpened] = useState<CalendarEntry | null>(null);
  const turnedTo = turned ?? today;
  // An admin with no calendar is offered to add one, onto a board they
  // choose; the offer stays once one is added, to say where it went.
  const [chipsOpen, setChipsOpen] = useState(false);
  const [addTo] = useState(admin ? data.addTo : undefined);

  const hidden = useMemo(() => new Set(memory.hidden), [memory.hidden]);
  const sources = useMemo(() => new Map(data.sources.map((s) => [s.id, s])), [data.sources]);
  const byDay = useMemo(
    () => entriesByDay(data.entries.filter((e) => !hidden.has(e.source)), data.sources, timezone, data.from, data.to, now),
    [data.entries, data.sources, data.from, data.to, hidden, timezone, now]
  );
  // What had the focus when an entry's details opened, to give it back to:
  // the dialog's own trap can't, as its Close button takes the focus before
  // the trap looks.
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((entry: CalendarEntry) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpened(entry);
  }, []);
  const close = useCallback(() => {
    // What opened it can be gone: over since, and no longer one of today's
    // the header lists.
    if (opener.current?.isConnected) opener.current.focus();
    else focusFirst(`#${VIEWS_ID} [data-view-heading]`);
    opener.current = null;
    setOpened(null);
  }, []);
  const hiding = data.sources.some((s) => hidden.has(s.id));
  const shared: CalendarShared = useMemo(
    () => ({ data, sources, byDay, timezone, timeFormat, today, now, units, open, hiding, weatherFor }),
    [data, sources, byDay, timezone, timeFormat, today, now, units, open, hiding, weatherFor]
  );
  // What the chips leave out of the day someone asked for (#1476): opened from
  // a card on a board, which has everything, it said nothing of the rest.
  const left = useMemo(() => {
    if (!picked) return null;
    const off = data.entries.filter((e) => hidden.has(e.source) && sources.has(e.source));
    const there = entriesByDay(off, data.sources, timezone, picked, picked, now).get(picked) ?? [];
    return there.length > 0 ? { count: there.length, from: data.sources.filter((s) => there.some((e) => e.source === s.id)) } : null;
  }, [picked, data.entries, data.sources, hidden, sources, timezone, now]);

  const chosen: CalendarViewId | null = memory.view ?? (phone === null ? null : phone ? "agenda" : "month");
  // Opened on a day, from a card on a board or from the address, it has that
  // day on the screen: under today and the sources it was a phone's screen
  // and a half down, and a tablet's month has it under the grid.
  const opening = useRef(turned);
  useEffect(() => {
    const day = opening.current;
    if (!day || !chosen) return;
    opening.current = null;
    // The view's own bar at the top, then as much further as the day needs.
    const views = document.getElementById(VIEWS_ID);
    const card = views?.querySelector<HTMLElement>(`[data-day-card="${day}"]`);
    if (!views || !card) return;
    // The keyboard goes on from the day, not from the top of the page (#1476).
    focusStill(card.querySelector<HTMLElement>("[data-day-heading]") ?? views.querySelector<HTMLElement>(`[data-day-heading="${day}"]`));
    const box = card.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    views.scrollIntoView({ block: "start", behavior: "instant" });
    bringIntoView(card, true);
  }, [chosen]);
  const setView = (view: CalendarViewId) => remember({ ...memory, view });
  // From the month's keyboard, over its edge: that day, in its month. Or
  // picked there, from the day's "+2 more".
  const turnTo = (day: string, pick = false) => {
    flushSync(() => {
      setTurned(day);
      setPicked(pick ? day : null);
    });
    focusFirst(`#${VIEWS_ID} ${pick ? `[data-day-heading="${day}"]` : `[data-calendar-day="${day}"]:not([disabled])`}`);
  };
  // From the header's "and 2 more today": the views turn to today, where
  // the month lists all of it and the others at least what the header
  // doesn't, and come into sight, with the focus on today's heading there.
  const seeToday = () => {
    flushSync(() => {
      setTurned(null);
      setPicked(today);
    });
    document.getElementById(VIEWS_ID)?.scrollIntoView({ block: "start" });
    focusFirst(`#${VIEWS_ID} [data-day-heading="${today}"]`);
  };

  const shown = data.sources.filter((s) => !hidden.has(s.id)).map((s) => s.id);
  const unread = data.sources.filter((s) => s.unread).length;
  const chips = data.sources.map((s) => ({
    value: s.id,
    label: (
      <>
        <SourceDot source={s} className="mr-0.5 h-2.5 w-2.5" />
        {s.label}
        {s.unread && <span className="font-normal text-ink-60">{" "}can&apos;t be read</span>}
        {s.late && <span className="font-normal text-ink-60">{" "}loading…</span>}
      </>
    ),
  }));

  const toggles = (
    <ChipToggles
      label="Show on the calendar"
      size="sm"
      onPage
      options={chips}
      selected={shown}
      onChange={(next) => {
        // The header's list above can grow or shrink with it: the chip
        // stays under the finger that pressed it (#1150).
        // Not the focus's place: Safari gives a pressed button none.
        const chips = document.getElementById(CHIPS_ID);
        const was = chips?.getBoundingClientRect().top ?? 0;
        flushSync(() =>
          remember({
            ...memory,
            // One hidden that isn't on the page just now (a service that
            // answered late) stays hidden when it's back.
            hidden: [...memory.hidden.filter((id) => !sources.has(id)), ...data.sources.map((s) => s.id).filter((id) => !next.includes(id))],
          })
        );
        if (chips) window.scrollBy(0, chips.getBoundingClientRect().top - was);
      }}
    />
  );

  const body = (view: CalendarViewId) => {
    // The day the views are turned to, as this one can show it.
    const day = viewDay(view, turnedTo, data.from, data.to, weekStart);
    // The bar's own heading and buttons: until the page knows its screen,
    // it lays out two bars, one for a phone.
    const inBar = (e: MouseEvent<HTMLElement>, selector: string) => e.currentTarget.parentElement?.querySelector<HTMLElement>(selector)?.focus();
    // Paged as far as it goes, the button disables itself: the focus goes
    // to the one back, not to the page.
    const step = (dir: -1 | 1, e: MouseEvent<HTMLElement>) => {
      const next = pageDay(view, day, dir, data.from, data.to, weekStart);
      flushSync(() => {
        setTurned(next);
        setPicked(null);
      });
      if (!canPage(view, next, dir, data.from, data.to, weekStart)) inBar(e, `[data-page="${dir < 0 ? "next" : "prev"}"]`);
    };
    // As tall as the buttons beside them under a mouse, and a finger's size
    // under one (#1308).
    const nav = `${buttonClasses("ghost", "icon", { onPage: true })} text-lg leading-none md:pointer-fine:h-auto md:pointer-fine:w-10 md:pointer-fine:self-stretch`;
    return (
      <div className="flex flex-col gap-4">
        {/* A phone's bar is two rows: the views across it, then what's
            showing with the buttons that page it. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="sm:w-fit">
            <ChipGroup label="Calendar view" size="lg" equal onPage options={CALENDAR_VIEWS.map((v) => ({ value: v, label: VIEW_NAMES[v] }))} value={view} onChange={setView} />
          </div>
          {/* On a phone the buttons go under what's showing once its
              longest word has no room beside them (320px with a theme's
              large text, #824: "December" ran into the first button). */}
          <div className="flex min-w-0 items-center gap-2 max-sm:flex-wrap">
            <h2
              data-view-heading
              tabIndex={-1}
              className="on-page min-w-0 flex-1 text-base leading-tight font-semibold max-sm:min-w-min sm:flex-none sm:text-lg"
              aria-live="polite"
              suppressHydrationWarning
            >
              {viewLabel(view, view === "month" ? monthStart(day) : day, weekStart)}
            </h2>
            <button
              type="button"
              data-page="prev"
              aria-label={`Previous ${STEP_NAMES[view]}`}
              disabled={!canPage(view, day, -1, data.from, data.to, weekStart)}
              onClick={(e) => step(-1, e)}
              className={nav}
            >
              ‹
            </button>
            <button
              type="button"
              data-page="next"
              aria-label={`Next ${STEP_NAMES[view]}`}
              disabled={!canPage(view, day, 1, data.from, data.to, weekStart)}
              onClick={(e) => step(1, e)}
              className={nav}
            >
              ›
            </button>
            <button
              type="button"
              disabled={
                view === "month"
                  ? monthStart(day) === monthStart(today) && (picked === null || picked === today)
                  : view === "week"
                    ? weekOf(day, weekStart)[0] === weekOf(today, weekStart)[0]
                    : day === today
              }
              // Back at today, the button disables itself: the focus goes to
              // what the view now shows.
              onClick={(e) => {
                flushSync(() => {
                  setTurned(null);
                  setPicked(null);
                });
                inBar(e, "[data-view-heading]");
              }}
              className={buttonClasses("ghost", "md", { onPage: true })}
            >
              Today
            </button>
          </div>
        </div>

        {/* Why a button to page it is off. The agenda says so at its end. */}
        {view !== "agenda" && !canPage(view, day, 1, data.from, data.to, weekStart) && <p className="on-page text-sm text-ink-60">The calendar goes no further than this {view}.</p>}
        {view !== "agenda" && !canPage(view, day, -1, data.from, data.to, weekStart) && <p className="on-page text-sm text-ink-60">The calendar goes no further back than this {view}.</p>}

        {picked && left && <LeftOut day={picked} count={left.count} from={left.from} onShow={() => remember({ ...memory, hidden: memory.hidden.filter((id) => !left.from.some((s) => s.id === id)) })} />}

        {view === "month" ? <MonthView month={monthStart(day)} picked={picked} onPick={pick} onTurn={turnTo} /> : view === "week" ? <WeekView key={weekOf(day, weekStart)[0]} day={day} picked={picked} /> : <AgendaView key={day} from={day} picked={picked} />}
      </div>
    );
  };

  return (
    <CalendarProvider value={shared}>
      <div className="flex flex-col gap-6">
        <TodayHeader onSeeToday={seeToday} />
        {addTo && <AddCalendar boards={addTo.boards} chosen={addTo.chosen} />}

        {data.sources.length > 1 && (
          <div className="flex flex-col gap-2">
            {/* On a phone the chips fold away under one line, so the
                views start on the first screen rather than three rows of
                chips down (#1150). */}
            <button
              type="button"
              aria-expanded={chipsOpen}
              aria-controls={CHIPS_ID}
              onClick={() => setChipsOpen((o) => !o)}
              className={`${buttonClasses("ghost", "md", { onPage: true })} self-start sm:hidden`}
            >
              {shown.length === data.sources.length ? `Showing all ${shown.length}` : `Showing ${shown.length} of ${data.sources.length}`}
              {unread > 0 && <span className="font-normal text-ink-60">{unread === 1 ? " · 1 can't be read" : ` · ${unread} can't be read`}</span>}
            </button>
            <div id={CHIPS_ID} className={chipsOpen ? "" : "max-sm:hidden"}>
              {toggles}
            </div>
          </div>
        )}

        <div id={VIEWS_ID} className="scroll-mt-20">
          {chosen ? (
            body(chosen)
          ) : (
            <>
              <div className="sm:hidden">{body("agenda")}</div>
              <div className="max-sm:hidden">{body("month")}</div>
            </>
          )}
        </div>

        {admin && (
          <p className="text-sm text-ink-60">
            Public holidays, and who sees what Sonarr and Radarr have coming, are set in{" "}
            <Link href={`/admin/general#${settingsCardId(CALENDAR_SETTINGS_CARD)}`} className="underline underline-offset-2 hover:text-ink-90">
              Admin → General
            </Link>
            .
          </p>
        )}
      </div>
      {opened && <EntryDetails entry={opened} onClose={close} />}
    </CalendarProvider>
  );
}

// "2 more on Thursday, December 31, from Bins, which is switched off."
function LeftOut({ day, count, from, onShow }: { day: string; count: number; from: CalendarSource[]; onShow: () => void }) {
  const names = from.map((s) => s.label);
  const listed = names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return (
    <p className="on-page flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-70" suppressHydrationWarning>
      <span>
        {count} more on {formatDay(day)} from {listed}, which {names.length === 1 ? "is" : "are"} switched off here.
      </span>
      <button type="button" onClick={onShow} className="font-medium text-ink-90 underline underline-offset-2 hover:text-ink-70 on-phone:min-h-11 pointer-coarse:min-h-11">
        Show {names.length === 1 ? "it" : "them"}
      </button>
    </p>
  );
}
