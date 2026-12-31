"use client";

import Link from "next/link";
import { Card, Hint, SelectField } from "../ui";
import { HOLIDAY_COUNTRIES, type HolidayCountry } from "@/lib/holiday-countries";
import { settingsCardId } from "@/lib/nav";
import type { SettingsDraft } from "./useSettingsDraft";

// The Media page's card (#840), whose setting the releases go by.
const MEDIA_CARD = "Media page";

// The Calendar page card on Admin → General (#839): what the calendar page
// shows beside the calendars on the boards. Public holidays are its own
// setting. What Sonarr and Radarr have coming is the Media page's (#840),
// the one setting for showing the household what the integrations know, so
// it's said here and set there.
// `members`: whether they have the Media page's permission (#1183).
export default function CalendarPageSettings({ d, members = true }: { d: SettingsDraft; members?: boolean }) {
  const { settings, setSettings } = d;
  const page = settings.calendarPage;
  const media = settings.media;
  return (
    <Card
      // The calendar page links an admin here by this title
      // (components/calendar/CalendarPageView.tsx).
      title="Calendar page"
      intro={
        <>
          What the{" "}
          <Link href="/calendar" className="underline underline-offset-2 hover:text-ink-80">
            calendar page
          </Link>{" "}
          shows beside the calendars on your boards. Each date&apos;s weather, sun and moon, your countdowns and your announcements are
          always on it. A Calendar card can show the holidays, episodes and films too: its settings say which. A Sun, moon &amp; holidays card lists the next three holidays, or up to six where it&apos;s made taller.
        </>
      }
    >
      <SelectField
        label="Public holidays"
        value={page.holidays}
        onChange={(e) => setSettings((s) => ({ ...s, calendarPage: { ...s.calendarPage, holidays: e.target.value as HolidayCountry | "" } }))}
        hint="A country's national days off, with the day a weekend holiday is observed on. Worked out on your server, with no request."
      >
        <option value="">None</option>
        {HOLIDAY_COUNTRIES.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <Hint>
        Upcoming episodes and movies from Sonarr and Radarr are on the calendar {media.enabled ? (media.who === "everyone" ? "for everyone" : members ? "for members" : "for those given the Media page under Permissions") : "once the Media page is on"}
        , each as its title and its time, with an episode&apos;s number and name or how a film comes out: the{" "}
        <a href={`#${settingsCardId(MEDIA_CARD)}`} className="underline underline-offset-2 hover:text-ink-80">
          Media page
        </a>{" "}
        card below says who sees them and which integrations feed them.
      </Hint>
    </Card>
  );
}
