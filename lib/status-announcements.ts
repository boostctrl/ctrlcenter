// State derivation + window formatting for the /status page's announcement
// notices (see lib/schema.ts `statusAnnouncementSchema`). Kept separate from the
// React components so the timing logic is unit-testable in isolation.

import { formatInZone, formatRangeInZone, normalizeIntlSpaces, timeOpts, type TimeFormat } from "./datetime";
import type {
  AnnouncementTone,
  StatusAnnouncement,
  StatusAnnouncementKind,
} from "./schema";

// How each kind presents, in one place so the /status card and the admin
// editor can never disagree on a kind's name or tint. Tones borrow the site
// banner's palette (lib/announcement-tones.ts) so the cards read in the same
// visual language: maintenance is informational (blue), an incident is a
// warning (amber), a general note takes the accent. The info kind is labelled
// "Notice" to avoid colliding with the banner's separate "Info" tone name.
export const STATUS_ANNOUNCEMENT_KIND_META: Record<
  StatusAnnouncementKind,
  { label: string; tone: AnnouncementTone }
> = {
  maintenance: { label: "Maintenance", tone: "info" },
  incident: { label: "Incident", tone: "warning" },
  info: { label: "Notice", tone: "accent" },
};

// Whether an entry is showing now, still upcoming, or already over. Expired
// entries never render; active and scheduled do (active first).
export type AnnouncementState = "active" | "scheduled" | "expired";

// A visible entry paired with its derived state (expired ones are filtered out).
export type OrderedAnnouncement = {
  announcement: StatusAnnouncement;
  state: Exclude<AnnouncementState, "expired">;
};

// Parse a stored UTC ISO instant to epoch ms. Empty or unparsable → null, which
// the caller treats as "unset" (an unparsable date must never make an entry
// vanish — it's simply ignored, so a typo'd window degrades to "always active").
function parseInstant(value: string): number | null {
  if (!value || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

// An entry's usable window. An end at or before its start is a misconfigured
// window: keep the start and ignore the end — degrading toward "shown", like
// unparsable dates above — rather than rendering a backwards range or expiring
// an entry that never got to run.
function parseWindow(a: Pick<StatusAnnouncement, "startsAt" | "endsAt">): {
  start: number | null;
  end: number | null;
} {
  const start = parseInstant(a.startsAt);
  let end = parseInstant(a.endsAt);
  if (start !== null && end !== null && end <= start) end = null;
  return { start, end };
}

// What's wrong with an entry's window, if anything (#391): an end that
// doesn't parse, or one at or before the start (an overnight window entered
// as 23:00 → 01:00 on one date). The editor warns about either.
export type WindowProblem = "unparseable-end" | "end-before-start";
export function windowProblem(
  a: Pick<StatusAnnouncement, "startsAt" | "endsAt">
): WindowProblem | null {
  const end = parseInstant(a.endsAt);
  if (a.endsAt.trim() !== "" && end === null) return "unparseable-end";
  const start = parseInstant(a.startsAt);
  return start !== null && end !== null && end <= start ? "end-before-start" : null;
}

// A maintenance window that holds apps (#293) mutes their alerts and keeps
// their downtime out of uptime, so it fails the other way from a notice: a
// broken end makes it over, not endless. Otherwise one typo would silence
// those apps for good, with nothing telling the admin (#391).
const holdsApps = (a: Partial<Pick<StatusAnnouncement, "kind" | "apps">>) =>
  a.kind === "maintenance" && (a.apps?.length ?? 0) > 0;

// Derive an entry's state from its window and the current instant. A window is
// optional: both bounds unset → "active" (shown until removed). Once `endsAt`
// has passed the entry is "expired"; before `startsAt` it's "scheduled";
// otherwise "active". A maintenance window holding apps with a broken end is
// "expired" (see holdsApps).
export function announcementState(
  a: Pick<StatusAnnouncement, "startsAt" | "endsAt"> &
    Partial<Pick<StatusAnnouncement, "kind" | "apps">>,
  now: number
): AnnouncementState {
  if (holdsApps(a) && windowProblem(a) !== null) return "expired";
  const { start, end } = parseWindow(a);
  if (end !== null && now >= end) return "expired";
  if (start !== null && now < start) return "scheduled";
  return "active";
}

// The announcements as someone who isn't an admin has them: of the apps a
// maintenance window holds, those they can see. One that's over because its
// end can't be read stays over.
export const announcementsFor = (list: readonly StatusAnnouncement[], apps: readonly { id: string }[]): StatusAnnouncement[] => {
  const theirs = new Set(apps.map((app) => app.id));
  return list.filter((a) => !(holdsApps(a) && windowProblem(a) !== null)).map((a) => (a.apps.length === 0 ? a : { ...a, apps: a.apps.filter((id) => theirs.has(id)) }));
};

// Filter out expired entries and order the rest for display: active first, then
// scheduled. Within active, soonest-ending first with windowless (no end) last;
// within scheduled, soonest-starting first. Array.sort is stable, so entries
// that tie keep their configured order.
export function visibleAnnouncements(
  list: StatusAnnouncement[],
  now: number
): OrderedAnnouncement[] {
  const rank = { active: 0, scheduled: 1 };
  return list
    .map((announcement) => ({
      announcement,
      state: announcementState(announcement, now),
    }))
    .filter(
      (e): e is OrderedAnnouncement => e.state !== "expired"
    )
    .sort((a, b) => {
      if (a.state !== b.state) return rank[a.state] - rank[b.state];
      if (a.state === "active") {
        const ae = parseWindow(a.announcement).end;
        const be = parseWindow(b.announcement).end;
        if (ae === null && be === null) return 0;
        if (ae === null) return 1; // windowless active sinks below timed ones
        if (be === null) return -1;
        return ae - be;
      }
      // scheduled: soonest-starting first
      return (
        (parseWindow(a.announcement).start ?? 0) -
        (parseWindow(b.announcement).start ?? 0)
      );
    });
}

// The Intl shape every window label uses, formatted in the visitor's zone via
// the shared zone-degrading helpers in lib/datetime.ts.
const windowOpts = (format: TimeFormat = "12h"): Intl.DateTimeFormatOptions => ({ weekday: "short", month: "short", day: "numeric", ...timeOpts(format) });

// Space-normalized like the range form, so "Starts …"/"Until …" lines read
// with the same plain spaces as "Sat, Jul 11, 8:00 – 10:00 AM".
function formatInstant(ms: number, timeZone: string, format: TimeFormat = "12h"): string {
  return normalizeIntlSpaces(formatInZone(new Date(ms), timeZone, windowOpts(format)));
}

// The window line an entry shows under its body, in the visitor's zone:
//   scheduled + start & end → "Sat, Jul 11, 8:00 – 10:00 AM"
//   scheduled + start only  → "Starts Sat, Jul 11, 8:00 AM"
//   active + end            → "Until Sat, Jul 11, 10:00 AM"
//   active + start only     → "Since Sat, Jul 11, 8:00 AM"
// Anything else (active windowless, or a scheduled entry with no parsable
// start) → "" and the caller renders no window line.
export function announcementWindowLabel(
  a: Pick<StatusAnnouncement, "startsAt" | "endsAt">,
  state: Exclude<AnnouncementState, "expired">,
  timeZone: string,
  format: TimeFormat = "12h"
): string {
  const { start, end } = parseWindow(a);
  if (state === "scheduled") {
    if (start !== null && end !== null) {
      return formatRangeInZone(
        new Date(start),
        new Date(end),
        timeZone,
        windowOpts(format)
      );
    }
    if (start !== null) return `Starts ${formatInstant(start, timeZone, format)}`;
    return "";
  }
  // active
  if (end !== null) return `Until ${formatInstant(end, timeZone, format)}`;
  // An incident posted from its outage has when that began, and no end (#976).
  return start !== null ? `Since ${formatInstant(start, timeZone, format)}` : "";
}

// The app ids under an active maintenance window right now (#293): their
// downtime is recorded as maintenance and their alerts are held.
export function maintenanceApps(list: StatusAnnouncement[], now: number): Set<string> {
  const out = new Set<string>();
  for (const a of list) {
    if (a.kind !== "maintenance" || announcementState(a, now) !== "active") continue;
    for (const id of a.apps) out.add(id);
  }
  return out;
}

// And those a window holds now or will, for a board that would have nothing
// else to ask how they are for.
export function maintenanceAhead(list: StatusAnnouncement[], now = Date.now()): Set<string> {
  return new Set(list.flatMap((a) => (a.kind === "maintenance" && announcementState(a, now) !== "expired" ? a.apps : [])));
}

// The titles of the incident announcements in force now (#767): the status
// headline takes them while nothing shown is down.
export function activeIncidents(
  list: readonly Pick<StatusAnnouncement, "kind" | "title" | "startsAt" | "endsAt">[],
  now: number
): string[] {
  return list.filter((a) => a.kind === "incident" && announcementState(a, now) === "active").map((a) => a.title.trim());
}
