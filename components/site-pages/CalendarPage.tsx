import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { getSiteConfig } from "@/lib/config";
import { asCalendar, fetchCalendar, fetchCalendarRange } from "@/lib/calendar-fetch";
import CalendarView from "@/components/CalendarView";
import { activeCalendars } from "@/lib/nav";

const DAY = 86_400_000;
// The month view can page one month back and three forward; fetch a range that
// safely covers those months (plus each grid's neighbouring days) so navigation
// never lands on stale-empty data. minOffset/maxOffset below match this window.
const RANGE_BACK = 70 * DAY;
const RANGE_FWD = 130 * DAY;

// How many upcoming events the agenda view lists.
const AGENDA_COUNT = 20;

// The calendar's own page, mirroring /weather and /status. Defaults to a month
// grid (the home widget defaults to the agenda) with an Agenda toggle. Every
// calendar widget with a feed contributes (#297), merged by start time.
// `bar` is the site bar, or View as's (#948) with `pub` read as the member.
export default async function CalendarPage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  const { viewer } = pub;
  // The full config: each calendar's credentials go into its fetch.
  const site = await getSiteConfig();
  const calendars = activeCalendars(site, viewer);
  const enabled = calendars.length > 0;
  const now = new Date().getTime();
  const perCalendar = await Promise.all(
    calendars.map((c) =>
      asCalendar(c.id, () => {
        const auth = { username: c.username, password: c.password };
        return Promise.all([
          fetchCalendarRange(c.url, now - RANGE_BACK, now + RANGE_FWD, auth),
          fetchCalendar(c.url, AGENDA_COUNT, auth),
        ]);
      })
    )
  );
  const byStart = (a: { start: number }, b: { start: number }) => a.start - b.start;
  const monthEvents = perCalendar.flatMap(([month]) => month).sort(byStart);
  const agendaEvents = perCalendar
    .flatMap(([, agenda]) => agenda)
    .sort(byStart)
    .slice(0, AGENDA_COUNT);

  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          <h1 className="mt-3 text-3xl font-bold">Calendar</h1>
        </div>

        {!enabled ? (
          // What turns it on is an admin's to do; a visitor is told only
          // that there's nothing here.
          <p className="text-ink-60">
            There&apos;s no calendar here yet.
            {pub.isAdmin && (
              <>
                {" "}
                Put a Calendar widget with a feed on a board, in{" "}
                <Link href="/admin/boards" className="underline hover:text-ink-80">
                  Boards &amp; widgets
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <CalendarView
            monthEvents={monthEvents}
            agendaEvents={agendaEvents}
            now={now}
            minOffset={-1}
            maxOffset={3}
          />
        )}
      </main>
    </>
  );
}
