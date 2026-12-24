import { readConfigInternal } from "./config";
import { checkApp, checkSignature, CHECK_CONCURRENCY } from "./status-check";
import {
  loadHistory,
  noteChecks,
  recordResults,
  flush,
  openOutageStarts,
  priorDownStreaks,
  pruneHistory,
} from "./status-history";
import { mapLimit } from "./concurrency";
import { publishChecks } from "./status-latest";
import { checkMinutes, monitoredApps } from "./schema";
import { processAlerts, retryDeliveries } from "./alerts";
import { notifyMembers } from "./member-alerts";
import { announceToMembers } from "./member-announcements";
import { memberEmailChannels } from "./member-email";
import { pruneDeliveryLogs } from "./delivery-log";
import { maintenanceApps } from "./status-announcements";
import { log, errorReason } from "./log";
import { checkQuestion, type StatusResult } from "./status";

// Background uptime poller. Runs in the (single) standalone Node server process,
// independent of page views, so the /status history accrues even when nobody is
// looking. Started once from instrumentation.ts.

let started = false;
// When each app was last checked (epoch ms). Each app runs on its own interval
// (#292), so a tick checks only the apps that are due; after a restart every
// app is due at once.
const lastChecked = new Map<string, number>();
// What each app was last checked as (its checkSignature): an app whose check
// has changed since is due at once (#895), so its history and the result
// /api/status serves follow the check as saved within a tick, rather than
// a whole interval on.
const checkedAs = new Map<string, string>();

const TICK_MS = 60_000;
const FIRST_DELAY_MS = 8_000;

// One round at a time (#391). A round lasts as long as its slowest check (an
// app's timeout times its retries plus one, up to six minutes), and a tick
// that started another meanwhile re-checked the quick apps and recorded
// first; the slow round then recorded its older results last, and a
// recovered app could alert as down. A tick that finds a round running is
// skipped; the apps it would have checked are due on the next one.
let running = false;

// Re-reads config every tick so changing an interval (or toggling status
// checks) takes effect without restarting the timer. Exported for tests.
export async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await round();
    await announce();
    await retryPending();
  } finally {
    running = false;
  }
}

// Try again the alerts and relayed events a channel couldn't take (#565), at
// the status-check interval: every tick, whether or not a round of checks
// was due, and with status checks off too, since a relayed event can fail.
async function retryPending(): Promise<void> {
  try {
    const { settings, auth } = await readConfigInternal();
    // In the site's zone, for the channels' quiet hours (#655); and members'
    // email (#635), in theirs.
    await retryDeliveries(
      settings.alerts,
      settings.statusInterval ?? 5,
      Date.now(),
      settings.timezone || "UTC",
      await memberEmailChannels(settings, auth)
    );
    // A removed channel's recent deliveries (#567) go with it.
    await pruneDeliveryLogs(settings.alerts.channels.map((c) => c.id));
  } catch (e) {
    log.warn("alert retry pass failed", { reason: errorReason(e) });
  }
}

// Maintenance and announcements that have begun, for the people who want
// them (#635): every tick, with status checks off too.
async function announce(): Promise<void> {
  try {
    const { settings, apps, auth } = await readConfigInternal();
    if (settings.alerts.members.enabled) await announceToMembers(settings, apps, auth);
  } catch (e) {
    log.warn("members' announcements pass failed", { reason: errorReason(e) });
  }
}

async function round(): Promise<void> {
  try {
    // Recording into a store that hasn't loaded yet would let the next flush
    // overwrite the persisted history, so every tick waits for the load.
    await loadHistory();
    const { settings, apps: allApps, auth } = await readConfigInternal();
    // Only monitored apps are checked (#296); every configured app keeps its
    // history (see pruneHistory below), so switching one back on resumes it.
    const apps = monitoredApps(allApps);
    if (!settings.statusChecks || apps.length === 0) return;
    const globalMinutes = settings.statusInterval ?? 5;
    const now = Date.now();
    // An app is due once its interval (its own, else the global one) has
    // passed since its last check, give or take half a tick (#401): `now` is
    // read after awaits of varying length, so a round can land a few ms short
    // of a whole interval, and without the slack the app waited a whole extra
    // tick; and the first round runs FIRST_DELAY_MS in, not on a tick, which
    // cost a 1-minute app the first regular tick. A tick is a minute, the
    // smallest interval, so half of one never makes an app due a tick early.
    const due = apps.filter(
      (a) =>
        checkedAs.get(a.id) !== checkSignature(a) ||
        now - (lastChecked.get(a.id) ?? 0) >=
          checkMinutes(a, globalMinutes) * 60_000 - TICK_MS / 2
    );
    if (due.length === 0) return;
    // Claim the slots before the awaits, so a slow round can't be re-entered.
    for (const a of due) {
      lastChecked.set(a.id, now);
      checkedAs.set(a.id, checkSignature(a));
    }
    // An app checked for something else than before is marked there (#1196),
    // before it's checked: a push check then waits for its first ping.
    noteChecks(due.map((a) => ({ id: a.id, question: checkQuestion(a) })), now);
    const checked: StatusResult[] = await mapLimit(
      due,
      CHECK_CONCURRENCY,
      async (app) => ({ id: app.id, ...(await checkApp(app, { intervalMinutes: globalMinutes })) })
    );
    // A push app waiting for its first ping (#766) has no reading yet: none
    // is recorded, published or alerted on, and it's checked again next
    // tick, so its first ping shows within a minute.
    const results = checked.filter((r) => !r.pending);
    for (const r of checked) if (r.pending) lastChecked.delete(r.id);
    // Capture the prior per-app state before recording this tick, so alert
    // seeding on first run reflects the previous readings, not the current one.
    const prior = priorDownStreaks(
      apps.map((a) => ({ id: a.id, intervalMs: checkMinutes(a, globalMinutes) * 60_000 }))
    );
    // How long each app that is back had been down (#566), read while its
    // outage is still open: from the first failed check to this good one.
    const downtimes = new Map<string, number>();
    const starts = openOutageStarts(results.filter((r) => r.up).map((r) => r.id));
    for (const [id, since] of starts) downtimes.set(id, Math.max(0, Math.round((now - since) / 1000)));
    // Apps under an active maintenance window (#293): recorded as maintenance
    // and left out of alerting until the window ends.
    const maintenance = maintenanceApps(settings.statusAnnouncements, now);
    recordResults(results, now, maintenance);
    // /api/status serves these rather than re-probing every app (#278).
    const byId = new Map(due.map((a) => [a.id, a]));
    publishChecks(
      results.map((result) => ({
        result,
        at: now,
        signature: checkSignature(byId.get(result.id)!),
      })),
      apps.map((a) => a.id)
    );
    // Drop the history of apps that no longer exist, so a deleted app's
    // buckets, outages and readings don't ride along forever.
    const ids = new Set(apps.map((a) => a.id));
    for (const id of lastChecked.keys()) if (!ids.has(id)) lastChecked.delete(id);
    for (const id of checkedAs.keys()) if (!ids.has(id)) checkedAs.delete(id);
    pruneHistory(allApps.map((a) => a.id));
    await flush();
    // Held apps skip alerting entirely rather than having their alerts
    // dropped: their alert state stays as it was, so one still down when the
    // window ends alerts then.
    const changed = await processAlerts(
      results.filter((r) => !maintenance.has(r.id)),
      apps,
      settings.alerts,
      prior,
      { title: settings.title, timeZone: settings.timezone, timeFormat: settings.timeFormat },
      downtimes
    );
    // And the people who follow those apps (#635).
    if (settings.alerts.members.enabled) await notifyMembers(changed, apps, auth, settings, now);
  } catch (e) {
    // Best-effort; try again next tick. But leave a trace — a persistently
    // failing config read or history flush would otherwise silently stop the
    // uptime history from accruing with no sign of why.
    log.warn("status poll tick failed", { reason: errorReason(e) });
  }
}

export function startStatusPoller(): void {
  if (started) return;
  started = true;
  void loadHistory();
  setTimeout(() => void tick(), FIRST_DELAY_MS);
  setInterval(() => void tick(), TICK_MS);
}
