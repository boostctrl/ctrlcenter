"use client";

import { useEffect, useRef, useState } from "react";
import { useVisitorPrefs } from "@/components/PrefsProvider";
import { ChipGroup } from "@/components/ChipGroup";
import CitySearch from "@/components/admin/CitySearch";
import { useConfirm } from "@/components/admin/Confirm";
import { supportedTimezones } from "@/lib/prefs";
import { TIME_FORMATS, TIME_FORMAT_NAMES, WEEK_STARTS, WEEK_START_NAMES, greetingFor, hourIn, isValidTimeZone, timeOfDay } from "@/lib/datetime";
import { OPEN_APPS, OPEN_APPS_NAMES, OPEN_STORIES, OPEN_STORIES_NAMES } from "@/lib/open-apps";
import { buttonClasses } from "@/lib/buttons";
import { placeLine } from "@/lib/weather";
import { followAccountPrefs, keepOwnPrefsHere } from "@/lib/account-prefs-client";
import { Row } from "./Row";

// Set just before the page loads again to switch (#1020), so the choice
// has focus after it.
const SWITCHED_KEY = "ctrlcenter:switched-here";

// Which way this browser was just switched, read once as the page opens
// again after it (#1020), or null.
export function takeSwitched(): "account" | "own" | null {
  try {
    const to = window.sessionStorage.getItem(SWITCHED_KEY);
    window.sessionStorage.removeItem(SWITCHED_KEY);
    return to === "own" || to === "account" ? to : null;
  } catch {
    return null;
  }
}

const FIELD =
  "accent-focus w-full min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none transition-colors sm:w-72";

// Your preferences (#638): the greeting, time zone, clock, weeks, where apps
// and stories open, units and weather place, whether this browser follows the account or keeps its own (#1020),
// and a way back to the site's defaults.
export default function PreferencesSection({
  signedIn,
  accountId,
  ownMark = "",
  ownHere = false,
  switched = null,
  stories = false,
  onProfile,
}: {
  signedIn: boolean;
  accountId?: string;
  // What this browser's own-settings cookie calls it (#1394).
  ownMark?: string;
  // This browser keeps its own choices for the account (#1020).
  ownHere?: boolean;
  // The way it was just switched, as the page opens again after it: the
  // choice takes focus.
  switched?: "account" | "own" | null;
  // There are stories they can read here, so where one opens is asked.
  stories?: boolean;
  onProfile: () => void;
}) {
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
    chosenTimeFormat,
    siteTimeFormat,
    setTimeFormat,
    chosenWeekStart,
    siteWeekStart,
    setWeekStart,
    chosenOpenApps,
    siteOpenApps,
    setOpenApps,
    openStories,
    setOpenStories,
    setUnits,
    setGreetingName,
    useMyLocation,
    setManualLocation,
    clearLocation,
    reset,
  } = useVisitorPrefs();
  const confirm = useConfirm();
  const [switchFailed, setSwitchFailed] = useState(false);
  // What's typed in the time zone while it isn't one yet (#1038): kept
  // here, not chosen, until it names a zone.
  const [zoneDraft, setZoneDraft] = useState<string | null>(null);
  const typeZone = (typed: string) => {
    const zone = typed.trim();
    if (zone === "" || isValidTimeZone(zone)) {
      setZoneDraft(null);
      setTimezone(zone);
    } else setZoneDraft(typed);
  };
  // Both ways load the page again, with the other copy on show, and focus
  // comes back to the choice: the page opens on this section for it
  // (AccountPage).
  const switchRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!switched) return;
    // The page reads which it is after mount, so the choice is found by
    // place, not by which one is pressed yet.
    const options = switchRef.current?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
    options?.[switched === "own" ? 1 : 0]?.focus();
  }, [switched]);
  const switchHere = async (to: "account" | "own") => {
    if ((to === "own") === ownHere || !accountId) return;
    // The switch loads the page again: offline, that's the browser's own
    // error page, so nothing changes until it's back.
    if (!navigator.onLine) {
      setSwitchFailed(true);
      return;
    }
    const ok = await confirm(
      to === "own"
        ? {
            title: "Use this browser's own look and settings?",
            message:
              "This browser shows the look and settings it has when you're signed out, and what you change here stays here. Your account and your other devices keep theirs, and your dashboard, favorites included, still follows your account.",
            confirmLabel: "Use this browser's own",
          }
        : {
            title: "Follow your account here again?",
            message:
              "Your account's look and settings come back to this browser, as on your other devices. When you sign out, this browser shows its own again.",
            confirmLabel: "Follow my account",
          }
    );
    if (!ok) return;
    setSwitchFailed(false);
    try {
      window.sessionStorage.setItem(SWITCHED_KEY, to);
    } catch {
      // Focus starts at the top of the page instead.
    }
    const done = to === "account" ? await followAccountPrefs() : await keepOwnPrefsHere(accountId, ownMark);
    if (done === "failed") {
      setSwitchFailed(true);
      try {
        window.sessionStorage.removeItem(SWITCHED_KEY);
      } catch {
        // ignore
      }
    }
  };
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
      : "The site's location"
    : placeLine(location) || `${location.latitude.toFixed(2)}, ${location.longitude.toFixed(2)}`;

  return (
    <>
      {signedIn ? (
        // Signed in (#637): the greeting is the account's display name.
        <Row
          label="Greeting"
          hint={
            <>
              {accountName ? `Uses your display name: “${greetingExample(accountName, timezone, new Date())}”. ` : "Uses your display name, once you set one. "}
              Change it under{" "}
              <button type="button" onClick={onProfile} className="underline underline-offset-2 hover:text-ink-80">
                Profile
              </button>
              .
            </>
          }
        />
      ) : (
        <Row label="Greeting name" hint={`Shown as “${greetingExample(greetingName || "…", timezone, new Date())}”`}>
          {/* Trim on blur: the field shows the stored value, so trimming as
              it's typed would eat the space in a two-word name. */}
          <input
            aria-label="Greeting name"
            value={greetingName}
            onChange={(e) => setGreetingName(e.target.value)}
            onBlur={() => setGreetingName(greetingName.trim())}
            // Kept as it's typed (whenFree.ts).
            data-text-kept="true"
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
      <Row at="time-zone" label="Time zone" hint={zoneHint({ chosen: chosenTimezone, browser: browserTimezone, site: siteTimezone, signedIn })}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Time zone"
            list="you-tz-options"
            value={zoneDraft ?? chosenTimezone}
            placeholder={timezone}
            onChange={(e) => typeZone(e.target.value)}
            onBlur={() => zoneDraft !== null && zoneDraft.trim() === "" && setZoneDraft(null)}
            aria-invalid={zoneDraft !== null || undefined}
            // A zone chosen is kept; a draft that isn't one yet isn't
            // (whenFree.ts).
            data-text-kept={zoneDraft === null ? "true" : undefined}
            aria-describedby={zoneDraft !== null ? "you-tz-draft" : undefined}
            className={FIELD}
          />
          {/* Offered by name, and only when it isn't the site's anyway. */}
          {!chosenTimezone && browserTimezone && browserTimezone !== siteTimezone && (
            <button type="button" onClick={() => setTimezone(browserTimezone)} className={buttonClasses("ghost", "sm")}>
              Use {browserTimezone}
            </button>
          )}
        </div>
        {zoneDraft !== null && zoneDraft.trim() !== "" && (
          <p id="you-tz-draft" role="status" className="mt-1.5 text-xs text-status-warning">
            {zoneHelp(zoneDraft.trim(), zones, timezone)}
          </p>
        )}
        <datalist id="you-tz-options">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </Row>
      {/* The site's is a choice of its own, so there's a way back to it. */}
      <Row at="clock" label="Clock" hint={`${chosenTimeFormat ? "Yours. " : ""}The site has it as ${timeOfDay(21, 0, siteTimeFormat)}.`}>
        <ChipGroup
          label="Clock"
          size="md"
          fit
          options={[{ value: "" as const, label: "As the site" }, ...TIME_FORMATS.map((f) => ({ value: f, label: TIME_FORMAT_NAMES[f] }))]}
          value={chosenTimeFormat}
          onChange={setTimeFormat}
        />
      </Row>
      <Row at="week-start" label="Weeks start on" hint={`${chosenWeekStart ? "Yours. " : ""}The site has them start on ${WEEK_START_NAMES[siteWeekStart]}.`}>
        <ChipGroup
          label="Weeks start on"
          size="md"
          fit
          options={[{ value: "" as const, label: "As the site" }, ...WEEK_STARTS.map((d) => ({ value: d, label: WEEK_START_NAMES[d] }))]}
          value={chosenWeekStart}
          onChange={setWeekStart}
        />
      </Row>
      <Row
        at="open-apps"
        label="Open apps in"
        hint={`Apps, bookmarks and searches of the web. ${chosenOpenApps ? "Yours. " : ""}The site opens them in ${OPEN_APPS_NAMES[siteOpenApps].toLowerCase()}.`}
      >
        <ChipGroup
          label="Open apps in"
          size="md"
          fit
          options={[{ value: "" as const, label: "As the site" }, ...OPEN_APPS.map((o) => ({ value: o, label: OPEN_APPS_NAMES[o] }))]}
          value={chosenOpenApps}
          onChange={setOpenApps}
        />
      </Row>
      {stories && (
        <Row label="Open stories" hint="From a feed card or Reading. One with only a summary to read here opens on its own site either way.">
          <ChipGroup label="Open stories" size="md" fit options={OPEN_STORIES.map((o) => ({ value: o, label: OPEN_STORIES_NAMES[o] }))} value={openStories} onChange={setOpenStories} />
        </Row>
      )}
      {weatherEnabled && (
        <>
          <Row at="units" label="Units">
            <ChipGroup
              label="Units"
              size="md"
              fit
              options={(["imperial", "metric"] as const).map((u) => ({ value: u, label: u === "imperial" ? "°F" : "°C" }))}
              value={units}
              onChange={setUnits}
            />
          </Row>
          <Row at="weather" label="Weather location" hint="Search a city, or use your device's location." stacked>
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
                savedOnPick
              />
              {locationError && <p className="text-xs text-status-down">{locationError}</p>}
            </div>
          </Row>
        </>
      )}
      {signedIn && accountId && (
        <Row
          label="On this browser"
          hint={
            ownHere
              ? "This browser keeps its own look and settings, the ones it shows signed out. What you change here stays here; your dashboard, favorites included, still follows your account."
              : "Your account's look, settings and dashboard, as on every device you sign in on."
          }
        >
          <div ref={switchRef} className="flex flex-col gap-2">
            <ChipGroup
              label="On this browser"
              size="md"
              fit
              options={[
                { value: "account" as const, label: "Follow my account" },
                { value: "own" as const, label: "Use this browser's own" },
              ]}
              value={ownHere ? "own" : "account"}
              onChange={(v) => void switchHere(v)}
            />
            {switchFailed && (
              <p role="status" className="text-xs text-status-down">
                Your account couldn&apos;t be reached, so nothing changed. Try again in a moment.
              </p>
            )}
          </div>
        </Row>
      )}
      <Row
        label="Start over"
        hint={`Back to the site's look and settings${signedIn && !ownHere ? ", on every device" : ""}. Your saved themes and favorites are kept.`}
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
                  `Clears your greeting, time zone, clock, weeks, where apps open, units, weather location, mode, and any theme changes, including one not saved as a theme, ${
                    !signedIn || ownHere ? "in this browser only" : "on every device you sign in on"
                  }. Your saved themes and favorites are kept.`,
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
// What a time zone typed but not picked says (#1038): it isn't one yet, and
// the one it most likely means.
export function zoneHelp(typed: string, zones: readonly string[], inUse: string): string {
  const want = typed.toLowerCase().replace(/\s+/g, "_");
  const match = zones.find((z) => z.toLowerCase().split("/").pop() === want) ?? zones.find((z) => z.toLowerCase().includes(want));
  return `"${typed}" isn't a time zone yet: pick one from the list${match ? `, such as ${match}` : ""}. Until then, ${inUse} is used.`;
}

export function zoneHint({ chosen, browser, site, signedIn }: { chosen: string; browser: string; site: string; signedIn: boolean }): string {
  const what = "For the clocks, the greeting and the calendar.";
  if (chosen) return what;
  if (!browser || browser === site) return `${what} None chosen, so the site's, ${site}, is used.`;
  return signedIn
    ? `${what} None chosen, so this browser's, ${browser}, is used here, and the site's, ${site}, for anything sent to you.`
    : `${what} None chosen, so this browser's, ${browser}, is used.`;
}

// The greeting as the home page shows it at `now` in the chosen time zone
// (#1037), so the hints never promise the wrong time of day.
export function greetingExample(name: string, timezone: string, now: Date): string {
  return `${greetingFor(hourIn(now, timezone))}, ${name}!`;
}
