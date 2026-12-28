// The facts the Overview is built from (#591), read from what the app
// already holds: the poller's latest checks, the integrations' snapshot, the
// security checklist, the accounts and the last look for services (#663).
// Server only; the judgement is in ./admin-overview.ts.
import { cache } from "react";
import { monitoredApps, type Config } from "./schema";
import { readConfigInternal, unreadConfigEntries } from "./config";
import { accountsOf } from "./accounts";
import { currentStatuses } from "./status-current";
import { getMonitorSnapshot } from "./monitor";
import { collectSecurityFacts, securityChecklist } from "./security-checklist";
import { waitingInInbox } from "./discovery-server";
import { openOutageStarts } from "./status-history";
import { deliveryLogs } from "./delivery-log";
import { isLiteType } from "./services/ids";
import { channelNamer, missingFields } from "./alert-channels";
import { buildOverview, type Overview } from "./admin-overview";
import { integrationTrouble, TROUBLE_ORDER } from "@/components/monitor/trouble";

// How long a read waits on the integrations and on a probe of the apps the
// poller has nothing current for. Both are cached, and a stale snapshot is
// served at once while it refreshes; only the first read after a start or an
// edit waits on the services themselves, and an unreachable one would hold
// the whole admin up for its timeout. Past this the Overview says it is
// still checking, and the next read has the answer.
const SNAPSHOT_WAIT_MS = 1500;

export async function gatherOverview(config: Config, now = Date.now()): Promise<Overview> {
  const checksOn = config.settings.statusChecks;
  const monitored = monitoredApps(config.apps);
  // The same answers /api/status gives: the poller's latest checks, a down
  // app inside a maintenance window marked so.
  const statuses = checksOn ? currentStatuses(monitored, config.settings, now, { waitMs: SNAPSHOT_WAIT_MS }).catch(() => null) : null;
  // Read for status alone: nothing here offers an action (#1089).
  const reading = getMonitorSnapshot(config.integrations, false).catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const snapshot = await Promise.race([
    reading,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SNAPSHOT_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  const results = (await statuses)?.results;
  // When each open outage began, from the poller's history (#742).
  const starts = checksOn ? openOutageStarts(monitored.map((a) => a.id)) : new Map<string, number>();
  // The channels switched on, while alerts are, and their deliveries
  // (#753). The same log the Alerts page reads.
  const alerts = config.settings.alerts;
  const on = alerts.enabled ? alerts.channels.filter((c) => c.enabled) : [];
  const logs = on.length > 0 ? await deliveryLogs(on.map((c) => c.id)).catch(() => null) : null;
  const nameOf = channelNamer(alerts.channels);
  return buildOverview({
    now,
    checksOn,
    apps: monitored.map((app) => ({ app, status: results?.get(app.id) ?? null, downSince: starts.get(app.id) ?? null })),
    // What the Integrations deck lists for each (#743), so the two agree.
    integrations: snapshot
      ? snapshot
          .filter((e) => e.enabled && e.configured)
          .map((e) => ({
            id: e.id,
            label: e.label,
            error: e.error,
            lite: isLiteType(e.type),
            trouble: integrationTrouble(e, now)
              .sort((a, b) => TROUBLE_ORDER.indexOf(a.kind) - TROUBLE_ORDER.indexOf(b.kind))
              .map(({ tone, message }) => ({ tone, message })),
          }))
      : null,
    accounts: accountsOf(config.auth).map((u) => ({
      id: u.id,
      name: u.name,
      enabled: u.enabled,
      requireTwoFactor: u.requireTwoFactor,
      totp: u.totp.enabled,
      passkeys: u.passkeys.length,
    })),
    checklist: securityChecklist(await collectSecurityFacts(config)),
    channels: on.map((c) => ({ id: c.id, name: nameOf(c), missing: missingFields(c), recent: logs?.[c.id]?.recent ?? [] })),
    found: await waitingInInbox(config).catch(() => null),
    announcements: config.settings.statusAnnouncements,
    timeZone: config.settings.timezone,
    timeFormat: config.settings.timeFormat,
    unread: await unreadConfigEntries().catch(() => []),
  });
}

// The same, once per request: the admin's layout seeds the sidebar's counts
// with it and the Overview page shows it, from one reading.
export const overviewForRequest = cache(async (): Promise<Overview> => gatherOverview(await readConfigInternal()));
