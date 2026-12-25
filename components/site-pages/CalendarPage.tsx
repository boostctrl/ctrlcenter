import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { loadCalendarPage } from "@/lib/calendar-page-load";
import CalendarPageView from "@/components/calendar/CalendarPageView";

// The calendar's own page, beside /weather and /status (#839). It's worth
// opening with no calendar at all: it has today's date, weather, sun and
// moon, and on their dates the site's announcements, countdowns and public
// holidays, and what Sonarr and Radarr have coming where an admin turned
// that on. Every calendar widget with a feed adds its events (#297).
// What each viewer is sent is lib/calendar-page-load.ts's to say.
// `bar` is the site bar, or View as's (#948) with `pub` read as the member.
export default async function CalendarPage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  const data = await loadCalendarPage(pub, new Date().getTime());
  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          <h1 className="on-page-plain mt-3 text-3xl font-bold">Calendar</h1>
        </div>
        <CalendarPageView data={data} admin={pub.isAdmin} />
      </main>
    </>
  );
}
