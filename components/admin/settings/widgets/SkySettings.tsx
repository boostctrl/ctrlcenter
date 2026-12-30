"use client";

import Link from "next/link";
import { Hint, TextField, ToggleRow } from "../../ui";
import { DEFAULT_WEATHER_PLACE, SKY_PARTS, type SkyPart } from "@/lib/schema";
import { skyTitle } from "@/lib/sky";
import type { InstanceEditorProps } from "./index";

const PARTS: Record<SkyPart, { label: string; hint: string }> = {
  sun: { label: "Sunrise and sunset", hint: "With how long the day is." },
  moon: { label: "The moon", hint: "Its phase, how much of it is lit, and the next full or new moon." },
  holidays: { label: "Public holidays", hint: "The next three, or more on a card made taller, of the country chosen for the calendar page." },
};
const link = "underline underline-offset-2 hover:text-ink-80";

// The fields of a card for the sky and the days in its editor (Admin →
// Boards & widgets) (#1229). The place and the country are the site's.
export default function SkySettings({ w, onChange, holidaysOn = true, placeOn = true }: InstanceEditorProps<"sky">) {
  const nothing = !w.parts.some((p) => p !== "holidays" || holidaysOn);
  const country = (
    <Link href="/admin/general#settings-card-calendar-page" className={link}>
      Calendar page
    </Link>
  );
  const weather = (
    <Link href="/admin/general#settings-card-weather" className={link}>
      Weather
    </Link>
  );
  return (
    <>
      <TextField label="Card title" placeholder={skyTitle(w.parts)} maxLength={60} value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-ink-70">Shows</legend>
        {SKY_PARTS.map((part) => (
          <ToggleRow
            key={part}
            label={PARTS[part].label}
            hint={PARTS[part].hint}
            checked={w.parts.includes(part)}
            onChange={(on) => onChange({ parts: SKY_PARTS.filter((p) => (p === part ? on : w.parts.includes(p))) })}
          />
        ))}
      </fieldset>
      <p role="status" className="text-sm text-ink-70 empty:hidden">
        {w.parts.length === 0 ? (
          "Nothing is on, so the card doesn’t show."
        ) : w.parts.includes("holidays") && !holidaysOn ? (
          <>
            {nothing ? "The card doesn’t show until its holidays have a country. " : "The holidays wait for a country. "}
            Choose one under {country} on General.
          </>
        ) : (
          ""
        )}
      </p>
      {!placeOn && w.parts.includes("sun") && (
        <p className="text-sm text-ink-70">No place is chosen, so the sun is {DEFAULT_WEATHER_PLACE.name.split(",")[0]}&apos;s. Choose yours under {weather} on General.</p>
      )}
      <Hint>
        The place is the site&apos;s, under {weather} on General, with the weather on or off{holidaysOn && <>, and the holidays&apos; country is under {country} there</>}. All of this is worked out on your server; with the weather on, its forecast says the place&apos;s time zone. Without one the times are by the site&apos;s, which the card names where it can&apos;t be the place&apos;s.
      </Hint>
    </>
  );
}
