"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useVisitorPrefs } from "./PrefsProvider";
import { ChipGroup } from "./ChipGroup";
import CitySearch from "./admin/CitySearch";
import { useConfirm } from "./admin/Confirm";
import { supportedTimezones } from "@/lib/prefs";

// The per-visitor preference controls (greeting name, time zone, weather
// location/units, reset) plus the admin link. Theme/design live in the theme
// builder. Rendered on the /settings page; reads/writes the shared PrefsProvider.
export default function SettingsControls() {
  const {
    theme,
    setTheme,
    reduceMotion,
    setReduceMotion,
    visitorTheming,
    themeSchedule,
    timezone,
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
  // Fill the timezone datalist only after mount: Intl.supportedValuesOf differs
  // between the server's node and the visitor's browser (e.g. a zone one ICU
  // has and the other doesn't), so rendering it during SSR guarantees a
  // hydration mismatch — the React #418 this page used to throw (#49). Starting
  // empty keeps the first client render identical to the server output.
  const [zones, setZones] = useState<string[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setZones(supportedTimezones());
  }, []);

  const locationText =
    location.label ??
    (location.isDefault
      ? "Site default"
      : `${location.latitude.toFixed(2)}, ${location.longitude.toFixed(2)}`);

  return (
    <div className="space-y-6 text-sm">
      <div>
        <h2 className="font-semibold">Preferences</h2>
        <p className="text-xs text-ink-50">
          Personalize your view — saved in this browser only.
        </p>
      </div>

      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {/* Under the "nothing" theming policy (#335) the mode is the site's too. */}
        {visitorTheming !== "none" && (
        <div className="space-y-1.5">
          <span className="text-ink-50">Appearance mode</span>
          <ChipGroup
            label="Appearance mode"
            size="md"
            fit
            capitalize
            options={(["system", "light", "dark"] as const).map((m) => ({
              value: m,
              label: m,
            }))}
            value={theme}
            onChange={setTheme}
          />
          <p className="text-xs text-ink-40">
            Light, dark, or follow your device.
          </p>
        </div>
        )}

        <div className="space-y-1.5">
          <span className="text-ink-50">Motion</span>
          <ChipGroup
            label="Motion"
            size="md"
            fit
            options={[
              { value: "theme", label: "As themed" },
              { value: "reduce", label: "Reduced" },
            ]}
            value={reduceMotion ? "reduce" : "theme"}
            onChange={(v) => setReduceMotion(v === "reduce")}
          />
          <p className="text-xs text-ink-40">
            Reduced stills the scene behind the page and the surface animations,
            whatever the theme says.
          </p>
        </div>

        {/* The site's day/night schedule (#336): follow it, or keep the
            site's usual theme under your own choices. */}
        {themeSchedule && visitorTheming !== "none" && (
          <div className="space-y-1.5">
            <span className="text-ink-50">Day &amp; night theme</span>
            <ChipGroup
              label="Day and night theme"
              size="md"
              fit
              options={[
                { value: "follow", label: "Follow the site" },
                { value: "off", label: "Off" },
              ]}
              value={themeSchedule.follow ? "follow" : "off"}
              onChange={(v) => themeSchedule.setFollow(v === "follow")}
            />
            <p className="text-xs text-ink-40">
              This site switches its theme by time of day; it&apos;s {themeSchedule.phase} now.
              Off keeps the site&apos;s usual theme under your own choices.
            </p>
          </div>
        )}

        {accountName ? (
          // Signed in (#637): the greeting is the account's display name.
          <div className="space-y-1.5">
            <p className="text-ink-50">Greeting name</p>
            <p className="text-xs text-ink-40">
              Your name, as “Good evening, {accountName}!” Change it under{" "}
              <Link href="/account" className="underline underline-offset-2 hover:text-ink-70">
                Your account
              </Link>
              .
            </p>
          </div>
        ) : (
        <div className="space-y-1.5">
          <label htmlFor="greeting-name" className="text-ink-50">
            Greeting name
          </label>
          {/* Trim on blur, not in setGreetingName: the input is controlled by
              the persisted value, so trimming there would eat the space while
              typing a two-word name. */}
          <input
            id="greeting-name"
            value={greetingName}
            onChange={(e) => setGreetingName(e.target.value)}
            onBlur={() => setGreetingName(greetingName.trim())}
            placeholder="e.g. Elliott"
            maxLength={60}
            className="accent-focus w-full rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-fg outline-none transition-colors"
          />
          <p className="text-xs text-ink-40">
            Shown as “Good evening, {greetingName || "…"}!”
          </p>
        </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="tz-input" className="text-ink-50">
            Time zone
          </label>
          <input
            id="tz-input"
            list="tz-options"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="accent-focus w-full rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-fg outline-none transition-colors"
          />
          <datalist id="tz-options">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </div>

        {weatherEnabled && (
          <>
            <div className="space-y-1.5">
              <span className="text-ink-50">Units</span>
              <ChipGroup
                label="Units"
                size="md"
                fit
                options={(["imperial", "metric"] as const).map((u) => ({
                  value: u,
                  label: u === "imperial" ? "°F" : "°C",
                }))}
                value={units}
                onChange={setUnits}
              />
            </div>

            {/* Full width: the city search makes it the tallest field, and
                beside a short one it left a dead gap (#277). */}
            <div className="space-y-1.5 sm:col-span-2">
              <span className="text-ink-50">Weather location</span>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2">
                <span className="truncate text-ink-70">{locationText}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!location.isDefault && (
                    <button
                      type="button"
                      onClick={clearLocation}
                      title="Return to the site default location"
                      className="rounded-md border border-fg/10 bg-fg/5 px-2.5 py-1 text-xs text-ink-60 transition-colors hover:bg-fg/10 hover:text-ink-90"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={useMyLocation}
                    disabled={detecting}
                    className="rounded-md border border-fg/10 bg-fg/5 px-2.5 py-1 text-xs text-ink-80 transition-colors hover:bg-fg/10 disabled:opacity-50"
                  >
                    {detecting ? "Locating…" : "Use my location"}
                  </button>
                </div>
              </div>
              {/* The manual path: device geolocation needs HTTPS, and this app
                  is routinely self-hosted over plain HTTP — a city search works
                  everywhere (#122). */}
              <CitySearch
                onSelect={(latitude, longitude, label) =>
                  setManualLocation(latitude, longitude, label)
                }
              />
              <p className="text-xs text-ink-40">
                Search a city, or use your device&apos;s location.
              </p>
              {locationError && (
                <p className="text-xs text-status-down">{locationError}</p>
              )}
            </div>
          </>
        )}
      </div>

      {/* Its own footer row, apart from the preferences it clears (#277). */}
      <div className="flex justify-end border-t border-fg/10 pt-4">
        <button
          type="button"
          onClick={async () => {
            // Instant and irreversible without this — it also discards an
            // unsaved theme-builder look someone may have just built (#121).
            if (
              await confirm({
                title: "Reset all settings?",
                message:
                  "Clears your greeting, time zone, units, weather location, appearance mode, and any theme customizations in this browser — including an unsaved look. Your saved themes and favorites are kept.",
                confirmLabel: "Reset everything",
                danger: true,
              })
            )
              reset();
          }}
          className="rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-xs text-ink-60 transition-colors hover:bg-status-down/10 hover:text-status-down"
        >
          Reset all settings
        </button>
      </div>
    </div>
  );
}
