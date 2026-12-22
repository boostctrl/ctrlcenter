"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { dayKeyAt } from "@/lib/calendar";
import {
  missingWords,
  CALENDAR_VIEWS,
  canPage,
  clampDay,
  entriesByDay,
  monthStart,
  pageDay,
  viewDay,
  viewLabel,
  weekOf,
  type CalendarEntry,
  type CalendarPageData,
  type CalendarViewId,
} from "@/lib/calendar-page";
import { buttonClasses } from "@/lib/buttons";
import { settingsCardId } from "@/lib/nav";
import { ChipGroup, ChipToggles } from "@/components/ChipGroup";
import { useLocalePrefs } from "@/components/PrefsProvider";
import AddCalendar from "./AddCalendar";
import AgendaView from "./AgendaView";
import EntryDetails from "./EntryDetails";
import MonthView from "./MonthView";
import TodayHeader from "./TodayHeader";
import WeekView from "./WeekView";
import { CalendarProvider, SourceDot, focusFirst, type CalendarShared } from "./parts";
import { useCalendarMemory, usePhone } from "./useCalendarMemory";

const VIEW_NAMES: Record<CalendarViewId, string> = { month: "Month", week: "Week", agenda: "Agenda" };
const STEP_NAMES: Record<CalendarViewId, string> = { month: "month", week: "week", agenda: "week" };
const VIEWS_ID = "calendar-views";
const CHIPS_ID = "calendar-chips";
// The admin's card for this page's settings, on Admin → General
// (components/admin/settings/CalendarPageSettings.tsx names it the same).
const CALENDAR_SETTINGS_CARD = "Calendar page";
// A source that hadn't answered when the page was drawn is still being read
// on the server: the page is drawn again a few seconds on to show it, a few
// times at most for the same ones late (a calendar that hangs is given up on
// after twelve). Others late later, such as one just added, get as many.
const LATE_REDRAW_MS = 3_000;
const LATE_REDRAWS = 4;

// The calendar page (#839), under its heading: today's header, then the
// month, the week or the agenda of everything the page was sent, with a
// chip for each source to show or hide it. The view picked and the sources
// hidden are remembered on the device. A phone opens on the agenda, a wider
// screen on the month: until the page is up and knows which it's on, both
// are laid out and the stylesheet shows one.
export default function CalendarPageView({ data, admin }: { data: CalendarPageData; admin: boolean }) {
  const { timezone, units } = useLocalePrefs();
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
  const redraws = useRef({ late: "", count: 0 });
  useEffect(() => {
    if (redraws.current.late !== late) redraws.current = { late, count: 0 };
    if (!late || redraws.current.count >= LATE_REDRAWS) return;
    const timer = setTimeout(() => {
      redraws.current.count += 1;
      router.refresh();
    }, LATE_REDRAW_MS);
    return () => clearTimeout(timer);
  }, [late, data.now, router]);

  // The day the views are turned to (today until they're paged), the day
  // picked in the month, and the entry whose details are open.
  const [turned, setTurned] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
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
    opener.current?.focus();
    opener.current = null;
    setOpened(null);
  }, []);
  const hiding = data.sources.some((s) => hidden.has(s.id));
  const shared: CalendarShared = useMemo(
    () => ({ data, sources, byDay, timezone, today, now, units, open, hiding }),
    [data, sources, byDay, timezone, today, now, units, open, hiding]
  );

  const chosen: CalendarViewId | null = memory.view ?? (phone === null ? null : phone ? "agenda" : "month");
  const setView = (view: CalendarViewId) => remember({ ...memory, view });
  // From the header's "and 2 more today": the views turn to today, where
  // each lists all of it, and come into sight, with the focus on today's
  // heading there.
  const seeToday = () => {
    flushSync(() => {
      setTurned(null);
      setPicked(today);
    });
    document.getElementById(VIEWS_ID)?.scrollIntoView({ block: "start" });
    focusFirst(`#${VIEWS_ID} [data-day-heading="${today}"]`);
  };

  const shown = data.sources.filter((s) => !hidden.has(s.id)).map((s) => s.id);
  const missing = missingWords(data.sources);
  const chips = data.sources.map((s) => ({
    value: s.id,
    label: (
      <>
        <SourceDot source={s} className="h-2.5 w-2.5" />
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
      options={chips}
      selected={shown}
      onChange={(next) =>
        remember({
          ...memory,
          // One hidden that isn't on the page just now (a service that
          // answered late) stays hidden when it's back.
          hidden: [...memory.hidden.filter((id) => !sources.has(id)), ...data.sources.map((s) => s.id).filter((id) => !next.includes(id))],
        })
      }
    />
  );

  const body = (view: CalendarViewId) => {
    // The day the views are turned to, as this one can show it.
    const day = viewDay(view, turnedTo, data.from, data.to);
    // The bar's own heading and buttons: until the page knows its screen,
    // it lays out two bars, one for a phone.
    const inBar = (e: MouseEvent<HTMLElement>, selector: string) => e.currentTarget.parentElement?.querySelector<HTMLElement>(selector)?.focus();
    // Paged as far as it goes, the button disables itself: the focus goes
    // to the one back, not to the page.
    const step = (dir: -1 | 1, e: MouseEvent<HTMLElement>) => {
      const next = pageDay(view, day, dir, data.from, data.to);
      flushSync(() => {
        setTurned(next);
        setPicked(null);
      });
      if (!canPage(view, next, dir, data.from, data.to)) inBar(e, `[data-page="${dir < 0 ? "next" : "prev"}"]`);
    };
    const nav = `${buttonClasses("ghost", "icon")} text-lg leading-none`;
    return (
      <div className="flex flex-col gap-4">
        {/* A phone's bar is two rows: the views across it, then what's
            showing with the buttons that page it. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="sm:w-fit">
            <ChipGroup label="Calendar view" size="lg" equal options={CALENDAR_VIEWS.map((v) => ({ value: v, label: VIEW_NAMES[v] }))} value={view} onChange={setView} />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <h2
              data-view-heading
              tabIndex={-1}
              className="on-page min-w-0 flex-1 text-base leading-tight font-semibold sm:flex-none sm:text-lg"
              aria-live="polite"
              suppressHydrationWarning
            >
              {viewLabel(view, view === "month" ? monthStart(day) : day)}
            </h2>
            <button
              type="button"
              data-page="prev"
              aria-label={`Previous ${STEP_NAMES[view]}`}
              disabled={!canPage(view, day, -1, data.from, data.to)}
              onClick={(e) => step(-1, e)}
              className={nav}
            >
              ‹
            </button>
            <button
              type="button"
              data-page="next"
              aria-label={`Next ${STEP_NAMES[view]}`}
              disabled={!canPage(view, day, 1, data.from, data.to)}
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
                    ? weekOf(day)[0] === weekOf(today)[0]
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
              className={buttonClasses("ghost", "md", { tall: true })}
            >
              Today
            </button>
          </div>
        </div>

        {view === "month" ? <MonthView month={monthStart(day)} picked={picked} onPick={setPicked} /> : view === "week" ? <WeekView day={day} /> : <AgendaView key={day} from={day} />}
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
              className={`${buttonClasses("ghost", "md", { tall: true })} self-start sm:hidden`}
            >
              {shown.length === data.sources.length ? `Calendars: all ${shown.length} shown` : `Calendars: ${shown.length} of ${data.sources.length} shown`}
            </button>
            <div id={CHIPS_ID} className={chipsOpen ? "" : "max-sm:hidden"}>
              {toggles}
            </div>
          </div>
        )}
        {missing && (
          <p role="status" className="text-sm text-ink-70">
            {missing}
          </p>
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
