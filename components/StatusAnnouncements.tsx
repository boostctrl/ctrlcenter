"use client";

import { useMemo } from "react";
import { parseInline } from "@/lib/markdown";
import { withZone } from "@/lib/datetime";
import { useLocalePrefs } from "./PrefsProvider";
import { useNow } from "./useNow";
import InlineMarkdown from "./InlineMarkdown";
import { ANNOUNCEMENT_TONE_STYLES } from "@/lib/announcement-tones";
import {
  STATUS_ANNOUNCEMENT_KIND_META,
  visibleAnnouncements,
  announcementWindowLabel,
} from "@/lib/status-announcements";
import type { StatusAnnouncement } from "@/lib/schema";

// The /status page's announcements section: maintenance windows and upcoming
// changes, rendered above the per-app rows (and above the "checks are off" note
// when status checks are disabled — a maintenance notice is content in its own
// right). Entries derive their own state from an optional window: active ones
// show first, then scheduled; expired ones don't render. `now` ticks so a
// scheduled entry flips to active (and an ending one drops away) without a
// reload. Times are formatted in the visitor's own time zone, like the timeline.
export default function StatusAnnouncements({
  announcements,
}: {
  announcements: StatusAnnouncement[];
}) {
  // Named where it isn't the site's (#747).
  const { timezone, zoneTag } = useLocalePrefs();
  const now = useNow(30_000);

  const visible = useMemo(
    () => visibleAnnouncements(announcements, now),
    [announcements, now]
  );

  if (visible.length === 0) return null;

  return (
    <section aria-labelledby="status-announcements-heading" className="space-y-3">
      <h2
        id="status-announcements-heading"
        className="text-xs font-semibold tracking-[0.15em] text-ink-45 uppercase"
      >
        Announcements
      </h2>
      <ul className="space-y-3">
        {visible.map(({ announcement, state }) => {
          const { label, tone } = STATUS_ANNOUNCEMENT_KIND_META[announcement.kind];
          const { bg, color } = ANNOUNCEMENT_TONE_STYLES[tone];
          const windowLabel = withZone(announcementWindowLabel(announcement, state, timezone), zoneTag);
          return (
            <li
              key={announcement.id}
              className="rounded-xl border border-l-4 border-fg/10 p-4"
              style={{ background: bg, borderLeftColor: color }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-[0.7rem] font-semibold tracking-[0.12em] uppercase"
                  // The tone colours are tuned for marks, not small text: on a
                  // light surface they fall below 4.5:1. Blending toward the
                  // foreground keeps the hue and reads in both schemes.
                  style={{ color: `color-mix(in srgb, ${color} 45%, var(--fg))` }}
                >
                  {label}
                </span>
                {state === "scheduled" && (
                  <span className="rounded-full bg-fg/10 px-2 py-0.5 text-[0.7rem] font-medium text-ink-60">
                    Scheduled
                  </span>
                )}
              </div>
              {announcement.title && (
                <p className="mt-1.5 font-semibold text-ink-90">
                  {announcement.title}
                </p>
              )}
              {announcement.body && (
                <p className="mt-1 text-sm text-ink-70">
                  <InlineMarkdown tokens={parseInline(announcement.body)} />
                </p>
              )}
              {windowLabel && (
                <p className="mt-2 text-xs text-ink-50">{windowLabel}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
