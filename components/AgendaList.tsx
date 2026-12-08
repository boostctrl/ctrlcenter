"use client";

import { useLocalePrefs } from "./PrefsProvider";
import { eventOverAt, eventWhen, type CalendarEvent } from "@/lib/calendar";

// The list of agenda rows, shared by the home "Upcoming" card and the /calendar
// page. Times render in the visitor's effective time zone (it starts as the admin
// default so hydration matches SSR, then switches on mount — like TimeWeather).
// `now` is passed in (computed at the request boundary) so the first render is pure.
export default function AgendaList({
  events,
  now,
}: {
  events: CalendarEvent[];
  now: number;
}) {
  const { timezone } = useLocalePrefs();
  return (
    <ul className="flex flex-col gap-3">
      {/* The last cut, in the reader's zone (#849): an all-day event stays
          until its day ends here, which the server can't know. */}
      {events.filter((e) => eventOverAt(e, timezone) > now).map((e, i) => {
        const { day, time } = eventWhen(e, timezone, now);
        return (
          <li key={i} className="flex items-baseline gap-4">
            <div className="w-24 shrink-0">
              <span
                className="block text-sm font-medium text-ink-80"
                suppressHydrationWarning
              >
                {day}
              </span>
              <span className="text-xs text-ink-45" suppressHydrationWarning>
                {time}
              </span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-ink-90">{e.summary}</p>
              {e.location && (
                <p className="truncate text-xs text-ink-45">{e.location}</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
