"use client";

import { useViewerZone } from "../PrefsProvider";

// A feed story's day, in the reader's zone (#851): written in UTC, a story
// from 7:58 PM in Chicago read as tomorrow. Like the calendar's times, it
// starts in the site's zone, so the server's page matches, then follows the
// visitor's own.
export function feedDateLabel(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }).format(
    new Date(ms)
  );
}

export default function FeedDate({ ms }: { ms: number }) {
  const { timezone } = useViewerZone();
  return (
    <span className="shrink-0 text-xs text-ink-40 tabular-nums" suppressHydrationWarning>
      {feedDateLabel(ms, timezone)}
    </span>
  );
}
