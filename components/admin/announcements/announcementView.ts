import type { AnnouncementConfig, StatusAnnouncement } from "@/lib/schema";
import { STATUS_ANNOUNCEMENT_KIND_META, announcementWindowLabel, windowProblem, type AnnouncementState } from "@/lib/status-announcements";
import { withZone, type TimeFormat } from "@/lib/datetime";

// The Announcements page's one list (#589): the site banner, then each
// status-page announcement and maintenance window. Plain functions over what
// is stored, tested without a browser.

// The banner's place in the list and in the address (?edit=banner). An
// announcement's own id is random, so it can't collide.
export const BANNER_ID = "banner";

export type AnnouncementDraft = { kind: "banner"; value: AnnouncementConfig } | { kind: "status"; value: StatusAnnouncement };

export const blankAnnouncement = (id: string): StatusAnnouncement => ({ id, title: "", body: "", kind: "info", startsAt: "", endsAt: "", apps: [] });

// What an outage's Post an incident starts it out with: which app is down, and
// since when, to the minute the form shows. Both can be changed before it's
// posted.
export function incidentAbout(name: string | undefined, since: number, now: number): Pick<StatusAnnouncement, "title" | "startsAt"> | null {
  if (!name) return null;
  const minute = Math.floor(since / 60_000) * 60_000;
  return { title: `${name} is down`, startsAt: minute > 0 && minute <= now ? new Date(minute).toISOString() : "" };
}

// A message as one short line: its markdown marks dropped, its space
// collapsed, cut at a word.
export function excerpt(text: string, max = 90): string {
  const plain = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

export function bannerLine(b: AnnouncementConfig): string {
  const message = excerpt(b.message);
  if (!message) return "No message yet";
  return b.enabled ? message : `Off · ${message}`;
}

// What an announcement is called: its title, else the start of its message.
export const announcementName = (a: StatusAnnouncement): string => a.title.trim() || excerpt(a.body, 48) || "Untitled announcement";

// A maintenance entry holds the alerts of the apps it names. With none, it
// looked like any other and held nothing (#1397).
const appsCount = (a: StatusAnnouncement, over: boolean): string | null =>
  a.kind !== "maintenance" ? null : a.apps.length > 0 ? `${a.apps.length} ${a.apps.length === 1 ? "app" : "apps"} under maintenance` : over ? null : NO_APPS_HELD;
export const NO_APPS_HELD = "No apps chosen, so no alerts are held";

// The Message section's own line: its kind, and the apps a window covers.
export const kindLine = (a: StatusAnnouncement): string =>
  [
    STATUS_ANNOUNCEMENT_KIND_META[a.kind].label,
    a.kind !== "maintenance" ? "" : a.apps.length > 0 ? `${a.apps.length} ${a.apps.length === 1 ? "app" : "apps"}` : "no apps",
  ]
    .filter(Boolean)
    .join(" · ");

// One line for an announcement's row: what kind it is, when it runs (#728),
// what it covers, and the start of what it says (when the title isn't
// already that). The times are in the zone the form takes them in, named
// by `tag` where that isn't the site's (#747).
export function announcementLine(a: StatusAnnouncement, window?: { state: AnnouncementState; timeZone: string; tag?: string; timeFormat?: TimeFormat }): string {
  const body = a.title.trim() ? excerpt(a.body, 70) : "";
  const when =
    window && window.state !== "expired" && windowProblem(a) === null
      ? withZone(announcementWindowLabel(a, window.state, window.timeZone, window.timeFormat), window.tag)
      : "";
  return [STATUS_ANNOUNCEMENT_KIND_META[a.kind].label, when, appsCount(a, window?.state === "expired"), body].filter(Boolean).join(" · ");
}

// When it shows, in a few words, for the Schedule section.
export function scheduleLine(a: StatusAnnouncement, state: AnnouncementState): string {
  if (windowProblem(a) !== null) return "Check its times";
  if (!a.startsAt && !a.endsAt) return "Shown until you remove it";
  return state === "expired" ? "Over" : state === "scheduled" ? "Scheduled" : a.endsAt ? "Showing, with an end" : "Showing, with no end";
}

// Why a new announcement can't be added yet.
export const newAnnouncementProblem = (a: StatusAnnouncement): string | null =>
  !a.title.trim() && !a.body.trim()
    ? "It needs a title or a message."
    : // It was added all the same, and a maintenance window like it holds
      // nothing (#391).
      windowProblem(a) === "end-before-start"
      ? "It ends before it starts. Check its times, under Schedule."
      : null;
