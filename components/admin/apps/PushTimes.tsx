"use client";

import type { PushReading } from "@/lib/push";
import { pushWords } from "@/lib/status";
import { useViewerZone } from "@/components/PrefsProvider";
import { relativeTime } from "@/components/StatusTimeline";

// A push check's last ping and when the next is due (#1192), each kept whole
// on its line, the due one in amber once it's late.
export function PushTimes({ reading, now, className = "" }: { reading: PushReading; now: number; className?: string }) {
  const { timezone, timeFormat } = useViewerZone();
  const { last, next, late } = pushWords(reading, now, timezone, timeFormat);
  return (
    <span className={`flex text-xs text-ink-60 ${className}`}>
      {last && (
        <span>
          {last}
          {reading.last !== null && `, ${relativeTime(reading.last, now)}`}
        </span>
      )}
      <span className={late ? "text-status-warning" : ""}>{next}</span>
    </span>
  );
}
