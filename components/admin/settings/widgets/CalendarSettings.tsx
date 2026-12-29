"use client";

import Link from "next/link";
import { Hint, NumberRow, SelectField, TextField, ToggleRow } from "../../ui";
import CalendarTest from "../../CalendarTest";
import { CALENDAR_EXTRAS, type CalendarExtra } from "@/lib/schema";
import type { InstanceEditorProps } from "./index";

// What it can show beside its calendar (#1224): what the calendar page has.
const EXTRAS: Record<CalendarExtra, { label: string; hint: string }> = {
  holidays: { label: "Public holidays", hint: "Of the country chosen for the calendar page." },
  notices: { label: "Announcements and maintenance", hint: "While they're on, and ahead of time once they have a date." },
  countdowns: { label: "Countdowns", hint: "The dates of the countdown cards on boards each person can open." },
  episodes: { label: "Episodes from Sonarr", hint: "This week's, while the Media page is on and for the people it's for." },
  movies: { label: "Films from Radarr", hint: "While the Media page is on, and for the people it's for." },
};

// A Calendar widget's fields in its editor (Admin → Boards & widgets) (#285, #297).
export default function CalendarSettings({ w, onChange, holidaysOn = true, mediaOn = true }: InstanceEditorProps<"calendar">) {
  // Those that are on and show nothing until something on General is set
  // (#1248: they looked as they do when all is well).
  const waiting = [
    w.sources.includes("holidays") && !holidaysOn && "The holidays wait for a country.",
    !mediaOn && w.sources.includes("episodes") && w.sources.includes("movies") && "The episodes and films wait for the Media page, which is off.",
    !mediaOn && w.sources.includes("episodes") !== w.sources.includes("movies") && `The ${w.sources.includes("episodes") ? "episodes" : "films"} wait for the Media page, which is off.`,
  ].filter(Boolean);
  return (
    <>
      <TextField
        label="Calendar URL (.ics or CalDAV/WebDAV)"
        placeholder="https://calendar.google.com/…/basic.ics"
        value={w.url}
        onChange={(e) => onChange({ url: e.target.value })}
      />
      <TextField
        label="Name (optional)"
        placeholder="Family"
        maxLength={40}
        value={w.name ?? ""}
        onChange={(e) => onChange({ name: e.target.value })}
        hint="The card's heading, and its name on the calendar page. Up to 40 characters. Left blank, the card says Upcoming and the page uses the feed's own name."
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Username (optional)"
          autoComplete="off"
          value={w.username}
          onChange={(e) => onChange({ username: e.target.value })}
        />
        <TextField
          label="Password (optional)"
          type="password"
          autoComplete="new-password"
          value={w.password}
          onChange={(e) => onChange({ password: e.target.value })}
        />
      </div>
      <SelectField
        label="Home widget view"
        value={w.homeView}
        onChange={(e) => onChange({ homeView: e.target.value as "agenda" | "month" })}
        hint="Agenda lists upcoming events, or shows the next seven days where the card is wide; Month shows a mini calendar that links through. The calendar page has its own views."
      >
        <option value="agenda">Agenda</option>
        <option value="month">Month</option>
      </SelectField>
      {w.homeView === "agenda" && (
        <NumberRow
          label="Events to show"
          min={1}
          max={20}
          value={w.count}
          onChange={(count) => onChange({ count })}
          hint="In the list, which a wide card is too on a phone. Wide, it shows seven days, four things to each or as many as a taller card has room for, whatever you choose here."
        />
      )}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-ink-70">Shown beside its events</legend>
        {CALENDAR_EXTRAS.map((k) => (
          <ToggleRow
            key={k}
            label={EXTRAS[k].label}
            hint={EXTRAS[k].hint}
            checked={w.sources.includes(k)}
            onChange={(on) => onChange({ sources: CALENDAR_EXTRAS.filter((s) => (s === k ? on : w.sources.includes(s))) })}
          />
        ))}
        <p role="status" className="text-sm text-ink-70 empty:hidden">
          {waiting.join(" ")}
        </p>
        <Hint>
          The holidays&apos; country and the Media page are set on{" "}
          <Link href="/admin/general#settings-card-calendar-page" className="underline underline-offset-2 hover:text-ink-80">
            General
          </Link>
          . With several calendars on a board, each of these is listed once, on the first card with room for it.
        </Hint>
      </fieldset>
      <ToggleRow
        label="Hide when no upcoming events"
        hint={
          <>
            Drop the home-page card while its calendar has none and
            there&apos;s nothing beside them this week. The calendar page is
            unaffected.
          </>
        }
        checked={w.hideWhenEmpty}
        onChange={(hideWhenEmpty) => onChange({ hideWhenEmpty })}
      />
      <CalendarTest url={w.url} username={w.username} password={w.password} />
      {w.username.trim() !== "" && /^http:\/\//i.test(w.url.trim()) && (
        <p className="text-xs text-status-warning">
          This URL is plain http, so the credentials are sent in cleartext.
          Use https where possible.
        </p>
      )}
      <Hint>
        For a private calendar, paste its CalDAV/WebDAV collection URL and
        credentials (a Nextcloud app password is recommended); the events are
        fetched server-side. Times show in each visitor&apos;s time zone;
        repeating events expand for common rules (daily/weekly/monthly). Every
        calendar shown on a board also appears on the calendar page, for the
        people who can open that board.
      </Hint>
    </>
  );
}
