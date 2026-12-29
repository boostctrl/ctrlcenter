"use client";

import Link from "next/link";
import { Hint, SelectField } from "../../ui";
import { WEATHER_DAYS, WEATHER_HOURS, type InstanceOf } from "@/lib/schema";
import type { InstanceEditorProps } from "./index";

type Show = InstanceOf<"weather">["show"];
const SHOWS: Record<Show, string> = { now: "The weather now", hours: "Now and the next hours", days: "Now and the next days" };

// A weather card's fields in its editor (Admin → Boards & widgets) (#1226).
// The place and units are the site's (WeatherSettings.tsx).
export default function WeatherCardSettings({ w, onChange }: InstanceEditorProps<"weather">) {
  return (
    <>
      <SelectField
        label="Shows"
        value={w.show}
        onChange={(e) => onChange({ show: e.target.value as Show })}
        hint={
          w.show === "now"
            ? "With today's high and low, what it feels like and the humidity."
            : "Each with its chance of rain or snow. With room for the hours and the days, it shows both: at two thirds of the board or more on a large screen, and on most tablets."
        }
      >
        {Object.entries(SHOWS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {w.show !== "now" && (
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Hours ahead" value={w.hours} onChange={(e) => onChange({ hours: Number(e.target.value) as typeof w.hours })}>
            {WEATHER_HOURS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </SelectField>
          <SelectField label="Days, with today" value={w.days} onChange={(e) => onChange({ days: Number(e.target.value) as typeof w.days })}>
            {WEATHER_DAYS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      <Hint>
        The place and units are the site&apos;s, on{" "}
        <Link href="/admin/general" className="underline underline-offset-2 hover:text-ink-80">
          General
        </Link>
        , until someone sets their own in Preferences.
      </Hint>
    </>
  );
}
