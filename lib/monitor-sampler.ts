import { readConfigInternal } from "./config";
import { getMonitorSnapshot } from "./monitor";
import { forgetHistory, loadHistory, recordSnapshot } from "./monitor-history";
import { checkIntegrationAlerts } from "./integration-alerts";
import { log, errorReason } from "./log";
import { activeChannels } from "./alert-channels";
import { alertConditionsOn, LITE_HEALTH_CONDITION } from "./services/ids";
import { LITE_CATALOG, isLiteId } from "./services/catalog";
import type { Config } from "./schema";

// The Monitor's background sampler (#530): a snapshot of every connected
// integration once a minute, whether or not anyone has the Monitor open, so
// its charts (lib/monitor-history.ts) have a reading for every minute. It
// reads through the same cache the pages do, so an open page adds no extra
// requests to a service, and waits for one that's due. Its snapshot is also what the integrations' health
// alerts read (#540, lib/integration-alerts.ts). Started once from
// instrumentation-node.ts.

const TICK_MS = 60_000;
const FIRST_DELAY_MS = 15_000;
// Where in its minute each sample is taken (#1138). An interval's ticks
// slide a little later each time, and once they pass a minute's edge that
// minute had no reading: a gap in the charts, though the service was up.
// This far in, a snapshot that takes a few seconds still lands in it.
export const SAMPLE_AT_MS = 45_000;
// How long it waits for a reading that's due: still in its minute, and a
// service that doesn't answer holds up the others' alerts no longer.
const WAIT_MS = 10_000;

// Between them, a UPS that's to say when the power goes is read twice more
// (#1503): a cut of half a minute came and went between two samples.
export const POWER_AT_MS = [5_000, 25_000];

// How long from `now` until the next sample, or the next of these times in a
// minute. Worked out again each time, so a late one doesn't make the next
// late.
export function untilNextSample(now: number, at: readonly number[] = [SAMPLE_AT_MS]): number {
  const waits = at.map((ms) => ms - (now % TICK_MS));
  // Past it this minute, or at it: a timer can ring a moment early, and a
  // minute isn't sampled twice.
  return Math.min(...waits.map((wait) => (wait > 1_000 ? wait : wait + TICK_MS)));
}

let started = false;
let running = false;

// Exported for the tests.
export async function sample(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await loadHistory();
    const config = await readConfigInternal();
    const { integrations } = config;
    // An integration that was removed takes its history with it.
    const ids = new Set(integrations.map((i) => i.id));
    forgetHistory((id) => ids.has(id));
    const snapshot = integrations.length > 0 ? await getMonitorSnapshot(integrations, false, { waitMs: WAIT_MS }) : [];
    // A reading is recorded as it's made (lib/monitor.ts). One that isn't due
    // yet, of a service read every five minutes, still stands: without it that
    // minute was a gap, and its chart had dots too far apart to join (#844).
    for (const e of snapshot) if (e.data && e.error === null) recordSnapshot(e.id, e.type, e.data);
    try {
      await checkIntegrationAlerts(config, snapshot);
    } catch (e) {
      log.warn(`integration alerts: ${errorReason(e)}`);
    }
  } catch (e) {
    log.warn(`monitor sampler: ${errorReason(e)}`);
  } finally {
    running = false;
  }
}

// The integrations with an alert on for an outage they report themselves: a
// UPS on battery.
function powerWatched({ settings, integrations }: Pick<Config, "settings" | "integrations">): Config["integrations"] {
  if (!settings.alerts.enabled || activeChannels(settings.alerts).length === 0) return [];
  return integrations.filter((i) => isLiteId(i.type) && LITE_CATALOG[i.type].health.some((h) => h.outage) && alertConditionsOn(i).includes(LITE_HEALTH_CONDITION));
}

// Exported for the tests.
export async function samplePower(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const config = await readConfigInternal();
    const due = powerWatched(config);
    if (due.length > 0) await checkIntegrationAlerts(config, await getMonitorSnapshot(due, false, { waitMs: WAIT_MS, all: config.integrations }));
  } catch (e) {
    log.warn(`power alerts: ${errorReason(e)}`);
  } finally {
    running = false;
  }
}

export function startMonitorSampler(): void {
  if (started) return;
  started = true;
  const next = (wait: number) =>
    setTimeout(() => {
      void sample();
      next(untilNextSample(Date.now()));
    }, wait).unref?.();
  next(FIRST_DELAY_MS);
  const power = () =>
    setTimeout(() => {
      void samplePower();
      power();
    }, untilNextSample(Date.now(), POWER_AT_MS)).unref?.();
  power();
}
