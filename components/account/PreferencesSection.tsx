"use client";

import { useEffect, useState } from "react";
import { useVisitorPrefs } from "@/components/PrefsProvider";
import { ChipGroup } from "@/components/ChipGroup";
import CitySearch from "@/components/admin/CitySearch";
import { useConfirm } from "@/components/admin/Confirm";
import { supportedTimezones } from "@/lib/prefs";
import { buttonClasses } from "@/lib/buttons";
import { placeLine } from "@/lib/weather";
import { Row } from "./Row";

const FIELD =
  "accent-focus w-full min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none transition-colors sm:w-72";

// Your preferences (#638): the greeting, time zone, units and weather
// place, and a way back to the site's defaults.
export default function PreferencesSection({ signedIn, onProfile }: { signedIn: boolean; onProfile: () => void }) {
  const {
    timezone,
    chosenTimezone,
    browserTimezone,
    siteTimezone,
    units,
    location,
    detecting,
    locationError,
    weatherEnabled,
    greetingName,
    accountName,
    setTimezone,
    setUnits,
    setGreetingName,
    useMyLocation,
    setManualLocation,
    clearLocation,
    reset,
  } = useVisitorPrefs();
  const confirm = useConfirm();
  // Filled after mount: the zone list differs between the server's runtime
  // and the browser's, so rendering it during SSR would mismatch (#49).
  const [zones, setZones] = useState<string[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setZones(supportedTimezones());
  }, []);

  // The site's place, named when it has a name (#741); the visitor's own,
  // a guess from their connection said to be one; else its coordinates.
  const place = location.isDefault
    ? location.label
      ? `The site's: ${location.label}`
      : "The site's"
    : placeLine(location) || `${location.latitude.toFixed(2)}, ${location.longitude.toFixed(2)}`;

  return (
    <>
      {signedIn ? (
        // Signed in (#637): the greeting is the account's display name.
        <Row
          label="Greeting"
          hint={
            <>
              {accountName ? `Uses your display name: “Good evening, ${accountName}!”. ` : "Uses your display name, once you set one. "}
              Change it under{" "}
              <button type="button" onClick={onProfile} className="underline underline-offset-2 hover:text-ink-80">
                Profile
              </button>
              .
            </>
          }
        />
      ) : (
        <Row label="Greeting name" hint={`Shown as “Good evening, ${greetingName || "…"}!”`}>
          {/* Trim on blur: the field shows the stored value, so trimming as
              it's typed would eat the space in a two-word name. */}
          <input
            aria-label="Greeting name"
            value={greetingName}
            onChange={(e) => setGreetingName(e.target.value)}
            onBlur={() => setGreetingName(greetingName.trim())}
            placeholder="Your name"
            maxLength={60}
            className={FIELD}
          />
        </Row>
      )}
      {/* Only a zone chosen here is in the field (#727): the browser's own
          is shown as what's used, not as if it had been typed, since it's
          never kept, and what's sent to an account goes by the site's
          until one is chosen. */}
      <Row label="Time zone" hint={zoneHint({ chosen: chosenTimezone, browser: browserTimezone, site: siteTimezone, signedIn })}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Time zone"
            list="you-tz-options"
            value={chosenTimezone}
            placeholder={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className={FIELD}
          />
          {!chosenTimezone && browserTimezone && (
            <button type="button" onClick={() => setTimezone(browserTimezone)} className={buttonClasses("ghost", "sm")}>
              Keep this browser&apos;s
            </button>
          )}
        </div>
        <datalist id="you-tz-options">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </Row>
      {weatherEnabled && (
        <>
          <Row label="Units">
            <ChipGroup
              label="Units"
              size="md"
              fit
              options={(["imperial", "metric"] as const).map((u) => ({ value: u, label: u === "imperial" ? "°F" : "°C" }))}
              value={units}
              onChange={setUnits}
            />
          </Row>
          <Row label="Weather location" hint="Search a city, or use your device's location." stacked>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm">
                <span className="truncate text-ink-80">{place}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!location.isDefault && (
                    <button type="button" onClick={clearLocation} className={buttonClasses("ghost", "sm")}>
                      Use the site&apos;s
                    </button>
                  )}
                  <button type="button" onClick={useMyLocation} disabled={detecting} className={buttonClasses("ghost", "sm")}>
                    {detecting ? "Locating…" : "Use my location"}
                  </button>
                </div>
              </div>
              {/* The manual path: device location needs HTTPS, and this app is
                  often self-hosted over plain HTTP (#122). */}
              <CitySearch
                label="Weather location"
                onSelect={(latitude, longitude, label) => setManualLocation(latitude, longitude, label)}
                zone={{ current: timezone, onUse: setTimezone }}
              />
              {locationError && <p className="text-xs text-status-down">{locationError}</p>}
            </div>
          </Row>
        </>
      )}
      <Row
        label="Start over"
        hint={`Back to the site's look and settings${signedIn ? ", on every device" : ""}. Your saved themes and favorites are kept.`}
      >
        <button
          type="button"
          onClick={async () => {
            // Instant and irreversible without this, and it also drops a
            // look being built in the theme editor (#121).
            if (
              await confirm({
                title: "Reset all settings?",
                message:
                  "Clears your greeting, time zone, units, weather location, mode, and any theme changes, including one not saved as a theme. Your saved themes and favorites are kept.",
                confirmLabel: "Reset everything",
                danger: true,
              })
            )
              reset();
          }}
          className={buttonClasses("ghost", "sm")}
        >
          Reset all settings
        </button>
      </Row>
    </>
  );
}

// What the time zone is for, and, with none chosen, which is used instead:
// this browser's on this screen, and the site's for what's sent.
export function zoneHint({ chosen, browser, site, signedIn }: { chosen: string; browser: string; site: string; signedIn: boolean }): string {
  const what = "For the clocks, the greeting and the calendar.";
  if (chosen) return what;
  if (!browser || browser === site) return `${what} None chosen, so the site's, ${site}, is used.`;
  return signedIn
    ? `${what} None chosen, so this browser's, ${browser}, is used here, and the site's, ${site}, for anything sent to you.`
    : `${what} None chosen, so this browser's, ${browser}, is used.`;
}
