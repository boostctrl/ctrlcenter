import type { DigestScope } from "@/lib/schema";
import { announcementState } from "@/lib/status-announcements";

// Offered uptime-check intervals (minutes). The schema accepts 1–60, so a
// hand-edited value can fall outside this list — the control shows it as an
// extra read-only chip rather than pretending nothing is selected.
export const INTERVAL_PRESETS: readonly number[] = [1, 5, 15];

// Offered waits before a burst of inbound webhooks goes out as one
// notification (seconds; #346). 0 is Off. The schema accepts 0–300, so a
// hand-edited value can fall outside this list too.
export const DIGEST_PRESETS: readonly number[] = [0, 30, 60, 120, 300];

// What a burst holds together (#359), in the order the chips show.
export const DIGEST_SCOPE_OPTIONS: { id: DigestScope; name: string; hint: string }[] = [
  {
    id: "event",
    name: "Like events",
    hint: "Events of one kind — a season's episodes, a batch of movies, a run of requests — go out together; a grab and an import stay apart.",
  },
  {
    id: "app",
    name: "Everything from an app",
    hint: "Everything one app posts in the window goes out as one notification — an import, the grab before it, a series added — listed by kind.",
  },
  {
    id: "all",
    name: "Everything",
    hint: "Everything every service posts in the window goes out as one notification, listed by app and kind.",
  },
];

// "Off", "30 s", "1 min".
export function digestPresetLabel(seconds: number): string {
  if (seconds === 0) return "Off";
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;
}

export const TONE_LABELS: Record<string, string> = {
  info: "Info",
  warning: "Warning",
  success: "Success",
  accent: "Accent (theme color)",
};

export const STATUS_STATE_LABELS: Record<
  ReturnType<typeof announcementState>,
  string
> = { active: "Active", scheduled: "Scheduled", expired: "Expired" };
