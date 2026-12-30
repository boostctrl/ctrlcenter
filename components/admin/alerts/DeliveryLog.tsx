"use client";

import { EmptyState } from "@/components/kit/states";
import { useViewerZone } from "@/components/PrefsProvider";
import { RECENT_PER_CHANNEL, SKIPPED_PER_CHANNEL, type ChannelLog, type DeliveryEntry } from "@/lib/delivery-log-shape";
import { OUTCOMES, deliveryDetail, deliveryTime } from "./channelView";

// A channel's recent deliveries (#567), as its editor's last section shows
// them: what it was sent lately and what became of each, then the alerts it
// skipped and why. Read from /api/alerts/deliveries by the Alerts page.

const TONE: Record<(typeof OUTCOMES)[keyof typeof OUTCOMES]["tone"], string> = {
  up: "text-status-up",
  warning: "text-status-warning",
  down: "text-status-down",
  plain: "text-ink-60",
};

function Line({ entry, timeZone, zoneTag }: { entry: DeliveryEntry; timeZone: string; zoneTag: string }) {
  const { timeFormat } = useViewerZone();
  const outcome = OUTCOMES[entry.outcome];
  return (
    <li className="flex flex-col gap-0.5 py-2">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm text-ink-90" title={entry.what}>
          {entry.what}
        </span>
        <span className={`shrink-0 text-xs font-semibold ${TONE[outcome.tone]}`}>{outcome.label}</span>
      </span>
      <span className="text-xs text-ink-55">
        {deliveryTime(entry, timeZone, zoneTag, timeFormat)} · {deliveryDetail(entry, timeZone, timeFormat)}
      </span>
    </li>
  );
}

// Times in the admin's own zone, named by `zoneTag` where that isn't the
// site's (#747).
export default function DeliveryLog({
  log,
  timeZone,
  zoneTag = "",
  loaded,
}: {
  log: ChannelLog | undefined;
  timeZone: string;
  zoneTag?: string;
  loaded: boolean;
}) {
  if (!loaded) return <p className="text-sm text-ink-60">Reading this channel&apos;s deliveries…</p>;
  const recent = log?.recent ?? [];
  const skipped = log?.skipped ?? [];
  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-ink-55">
        What this channel was sent lately and what became of each, and the alerts it skipped. Kept across restarts: its last{" "}
        {RECENT_PER_CHANNEL} deliveries, and its last {SKIPPED_PER_CHANNEL} skips.
      </p>
      <section aria-labelledby="delivery-recent" className="flex flex-col">
        <h3 id="delivery-recent" className="text-xs font-semibold text-ink-70">
          Deliveries
        </h3>
        {recent.length === 0 ? (
          <EmptyState inset title="Nothing sent to this channel yet" />
        ) : (
          <ol className="divide-y divide-fg/10">
            {recent.map((e, i) => (
              <Line key={`${e.at}-${i}`} entry={e} timeZone={timeZone} zoneTag={zoneTag} />
            ))}
          </ol>
        )}
      </section>
      <section aria-labelledby="delivery-skipped" className="flex flex-col">
        <h3 id="delivery-skipped" className="text-xs font-semibold text-ink-70">
          Skipped
        </h3>
        {skipped.length === 0 ? (
          <p className="py-2 text-sm text-ink-60">No alert skipped lately.</p>
        ) : (
          <ol className="divide-y divide-fg/10">
            {skipped.map((e, i) => (
              <Line key={`${e.at}-${i}`} entry={e} timeZone={timeZone} zoneTag={zoneTag} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
