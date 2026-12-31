// Each app's current status, as the server knows it: what /api/status
// answers with, and what the admin's Overview counts (#591).
//
// The background poller (lib/status-poller.ts) already checks every app on its
// interval, so this serves each app's latest check instead of probing on a
// second schedule (#278). It only probes on demand for what those can't
// answer: apps added or edited since, or with no current check (just after
// boot, or a poller that has stopped ticking).
//
// Those probes are cached briefly — /api/status is public, so repeated or
// abusive calls within the window are served from cache instead of
// re-pinging, capping the outbound amplification.
import { checkApp, checkSignature, CHECK_CONCURRENCY } from "./status-check";
import { mapLimit } from "./concurrency";
import { latestCheck } from "./status-latest";
import { swrCache } from "./swr-cache";
import { maintenanceApps } from "./status-announcements";
import type { StatusResult } from "./status";
import { checkMinutes, type AppItem, type Settings } from "./schema";

const PROBE_TTL_MS = 30_000;
type Probe = { at: number; results: StatusResult[] };
const probes = swrCache<Probe>("status-probe", PROBE_TTL_MS);
// A check older than two of its app's intervals (plus a minute for a slow
// round) means the poller isn't keeping up, so it no longer counts as current.
const POLL_SLACK_MS = 60_000;

export type CurrentStatuses = {
  // Each app's result, by id; a down app inside a maintenance window reads
  // as under maintenance (#293), and one that's up as in it (#1486). An app
  // with no answer yet has none.
  results: Map<string, StatusResult>;
  // When each result that came from the poller was checked.
  checkedAt: Map<string, number>;
  // When the apps the poller had nothing current for were probed, if any.
  probedAt: number | null;
};

// `apps` are the monitored ones. With `waitMs`, a probe that takes longer is
// left to finish on its own (its answer is cached for the next read) and the
// apps it was for come back without a result.
export async function currentStatuses(
  apps: AppItem[],
  settings: Pick<Settings, "statusInterval" | "statusAnnouncements">,
  now = Date.now(),
  { waitMs }: { waitMs?: number } = {}
): Promise<CurrentStatuses> {
  const globalMinutes = settings.statusInterval ?? 5;
  const byId = new Map<string, StatusResult>();
  const checkedAt = new Map<string, number>();
  const missing: AppItem[] = [];
  for (const app of apps) {
    // A push check is worked out from the pings that have come, with nothing
    // to ask, so it's read as it stands: a ping just in read "Ping overdue"
    // until the next round, and a missed run "Up" (#1192).
    // One waiting for its first ping (#766) has no reading to give.
    if (app.checkType === "push") {
      const r = await checkApp(app, { intervalMinutes: globalMinutes });
      if (!r.pending) {
        byId.set(app.id, { id: app.id, ...r });
        checkedAt.set(app.id, now);
      }
      continue;
    }
    const c = latestCheck(app.id);
    const current =
      c &&
      c.signature === checkSignature(app) &&
      now - c.at <= 2 * checkMinutes(app, globalMinutes) * 60_000 + POLL_SLACK_MS;
    if (current) {
      byId.set(app.id, c.result);
      checkedAt.set(app.id, c.at);
    } else {
      missing.push(app);
    }
  }
  let probedAt: number | null = null;
  if (missing.length > 0) {
    // Keyed by what's probed, so concurrent callers share one round of checks
    // and an edit gets a fresh probe.
    const key = missing.map((a) => `${a.id}=${checkSignature(a)}`).join("\n");
    const probing = probes.get(key, async () => ({
      at: Date.now(),
      results: await mapLimit(missing, CHECK_CONCURRENCY, async (app) => ({
        id: app.id,
        ...(await checkApp(app, { intervalMinutes: globalMinutes })),
      })),
    }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const probe =
      waitMs === undefined
        ? await probing
        : await Promise.race([
            probing,
            new Promise<undefined>((resolve) => {
              timer = setTimeout(() => resolve(undefined), waitMs);
            }),
          ]);
    clearTimeout(timer);
    for (const r of probe?.results ?? []) if (!r.pending) byId.set(r.id, r);
    if (probe) probedAt = probe.at;
  }

  // A down app inside a maintenance window reads as under maintenance (#293);
  // one that still answers is up, and its card says it's in one (#1486).
  const maintenance = maintenanceApps(settings.statusAnnouncements, now);
  const results = new Map<string, StatusResult>();
  for (const [id, r] of byId) results.set(id, maintenance.has(id) ? { ...r, ...(r.up ? { planned: true } : { maintenance: true }) } : r);
  return { results, checkedAt, probedAt };
}
