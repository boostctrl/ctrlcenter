"use client";

import { useId, useState } from "react";
import { isValidTimeZone } from "@/lib/datetime";
import { controlClasses, fieldLabelClasses } from "../ui";

// The site's time zone, typed or picked from the list the admin shell keeps
// (settings-tz). It's stored once it's a zone there is: saved as it was typed,
// "Asia/Tok" put the site's clocks and schedules on UTC until the rest was in,
// and a zone that moves a channel's quiet hours asked for a password with the
// name half written. Left empty, it goes back to the one it had.
export function TimeZoneField({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const errorId = useId();
  const unknown = left && typed !== null;
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className={fieldLabelClasses}>Default time zone</span>
      <input
        list="settings-tz"
        value={typed ?? value}
        onChange={(e) => {
          const zone = e.target.value.trim();
          setLeft(false);
          if (zone !== "" && isValidTimeZone(zone)) {
            setTyped(null);
            onChange(zone);
          } else setTyped(e.target.value);
        }}
        onBlur={() => {
          if (typed?.trim() === "") setTyped(null);
          else setLeft(true);
        }}
        aria-invalid={unknown || undefined}
        aria-describedby={unknown ? errorId : undefined}
        placeholder="Search a time zone…"
        className={controlClasses}
      />
      {unknown && (
        <span id={errorId} role="alert" className="text-xs text-status-down">
          There&apos;s no time zone called that, so it&apos;s still {value || "UTC"}. Pick one from the list.
        </span>
      )}
    </label>
  );
}
