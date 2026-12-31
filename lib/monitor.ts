// The shared poll/cache behind the private Monitor dashboard (#189, #207):
// one snapshot per integration, cached stale-while-revalidate so however many
// admin tabs are polling, each service sees at most one in-flight request and
// one fetch per TTL window. Mirrors the RSS feed cache (lib/feed.ts): a fresh
// entry is served as-is, an expired one is served immediately with the
// refresh running behind the response, only a cold cache blocks, and a failed
// refresh keeps the last good data (stale-on-failure) with the error beside
// it. Built on the shared lib/swr-cache.ts.
//
// Everything here is admin-only data — the /api/monitor route and the
// /admin/monitor page are the only consumers, both behind the session gate.

import { wholeReading } from "./failure-log";
import { dayLine, loadHistory, recordSnapshot } from "./monitor-history";
import type { Integration } from "./schema";
import {
  SERVICES,
  isServiceConfigured,
  serviceFingerprint,
  type ServiceId,
  type ServiceSnapshotMap,
} from "./services/registry";
import { LITE_CATALOG } from "./services/catalog";
import { fieldKey } from "./services/catalog/schema";
import { alertAfterMinutes, alertConditionsOn, guardedBy, integrationLabels, isLiteType, SERVICE_META } from "./services/ids";
import type { GuardedClient } from "./services/gluetun";
import type { LiteSnapshot } from "./services/lite";
import { listContainers, type PortainerContainer } from "./services/portainer";
import { getQbittorrentPort } from "./services/qbittorrent";
import { resolveIntegration, signInOf } from "./services/resolve";
import { namingUnset } from "./services/unset";
import { ServiceError } from "./services/http";
import { log, errorReason } from "./log";
import { swrCache, type SwrEntry } from "./swr-cache";

// One integration's slice of the dashboard: the last good snapshot when there is
// one, the latest failure when there isn't — or both, when a refresh fails
// behind stale data. `configured` = enabled with a URL set; an unconfigured
// service renders as a set-up hint, not an error.
export type ServiceStatus<T> = {
  configured: boolean;
  // The two bits `configured` collapses, so the Monitor cockpit (#208) can tell
  // a *disabled* integration (has a URL, toggle off) from one that was *never
  // set up* (no URL) and render each its own graceful-degradation tile instead
  // of one undifferentiated "not configured" hole. Admin-only booleans — no URL,
  // no credentials — on an already session-gated surface, the same category as
  // `configured` itself, so nothing sensitive crosses to the browser.
  enabled: boolean;
  urlSet: boolean;
  // Whether write actions are turned on for this integration (#201/#202/#203):
  // configured AND its allowActions opt-in is set. The card renders its action
  // controls only when true — the flag itself, not the credentials, is all the
  // client needs to know, so nothing sensitive crosses to the browser.
  actionsAllowed: boolean;
  data: T | null;
  error: string | null;
  // When `data`/`error` was recorded (epoch ms); null when never fetched.
  at: number | null;
  // When `data` was read (epoch ms): before `at` while a refresh fails, so
  // a stale card can say how old its figures are (#1136). Null when never.
  readAt?: number | null;
};

// One integration on the dashboard (#300): which one, its type, what to call
// it, and its status. A union over the types, so narrowing on `type` narrows
// `data` to that type's snapshot.
export type MonitorEntry = {
  [K in ServiceId]: { id: string; type: K; label: string } & ServiceStatus<ServiceSnapshotMap[K]>;
}[ServiceId];

// Every integration, in the configured order.
export type MonitorSnapshot = MonitorEntry[];

// Each service's snapshot stays fresh for its own live rate (SERVICE_META's
// liveMs, #531): a few seconds for qBittorrent, half a minute for Sonarr.
// This is the default for a read that names none; it still collapses a
// burst of open tabs into one fetch.
const MONITOR_TTL_MS = 30_000;

// One read each minute, or every five, is due just before the sampler's next
// look (lib/monitor-sampler.ts), not just after it: a reading comes back a
// moment after it was asked for, so at the next minute's look it was a hair
// under a minute old, and the service was read every other minute. An alert
// that waits for two readings then came after four minutes (#1138). As early
// as a slow service takes, one that asks for several things or times out.
const DUE_EARLY_MS = 15_000;
export const freshFor = (liveMs: number): number => (liveMs >= 60_000 ? liveMs - DUE_EARLY_MS : liveMs);

// Keyed `${integration id}|${fingerprint}` — the fingerprint of the config
// that produced the entry — so an edit invalidates immediately instead of serving the old
// target's data for another TTL. The error rides beside the data, so a failed
// refresh keeps serving the last good snapshot (stale-on-failure) and says why.
type MonitorValue = { data: unknown; error: string | null; readAt?: number | null };
const snapshots = swrCache<MonitorValue>("monitor", MONITOR_TTL_MS);
const environmentLists = swrCache<PortainerContainer[] | null>("portainer-containers", MONITOR_TTL_MS);

const servicePrefix = (id: string) => `${id}|`;

// Drop every cached snapshot for an integration. Deleting through the cache also
// fences off any refresh still running for it, so a fetch begun before a
// config change or a dashboard action can't write its stale result back
// (#211).
function forgetService(id: string, keep?: string): void {
  snapshots.deleteWhere((k) => k.startsWith(servicePrefix(id)) && k !== keep);
  environmentLists.deleteWhere((k) => k.startsWith(servicePrefix(id)) && !(keep && k.startsWith(`${keep}|`)));
}

// The containers of a Portainer's environments by name, for a board's list of
// those not running (#1232): its snapshot only counts them. Asked for when a
// board has one, kept as long as the snapshot is and dropped with it. Null
// for an environment that couldn't be listed.
export async function listedContainers(integration: Integration, environments: readonly number[]): Promise<Record<number, PortainerContainer[] | null>> {
  const cfg = resolveIntegration(integration);
  const key = servicePrefix(integration.id) + serviceFingerprint(integration);
  const lists = await Promise.all(
    environments.map(async (e) => {
      const list = await environmentLists.get(
        `${key}|${e}`,
        () =>
          listContainers(cfg, e).catch((err: unknown) => {
            if (!(err instanceof ServiceError)) log.warn("container list error", { integration: integration.id, environment: e, reason: errorReason(err) });
            return null;
          }),
        freshFor(SERVICE_META.portainer.liveMs)
      );
      return [e, list ?? null] as const;
    })
  );
  return Object.fromEntries(lists);
}

async function loadSnapshot(
  fetcher: () => Promise<unknown>,
  prev: SwrEntry<MonitorValue> | undefined
): Promise<MonitorValue> {
  try {
    return { data: await fetcher(), error: null, readAt: Date.now() };
  } catch (e) {
    // The log has it already (wholeReading).
    const reason = e instanceof ServiceError ? e.message : "Snapshot failed";
    // `prev` is this same key, i.e. the same config, so its data is still
    // the right service's.
    return { data: prev?.value.data ?? null, error: reason, readAt: prev?.value.data != null ? (prev.value.readAt ?? prev.at) : null };
  }
}

async function serviceStatus<T>(
  id: string,
  configured: boolean,
  enabled: boolean,
  urlSet: boolean,
  actionsAllowed: boolean,
  key: string,
  fetcher: () => Promise<T>,
  ttlMs?: number,
  waitMs?: number,
  known = false
): Promise<ServiceStatus<T>> {
  if (!configured) {
    forgetService(id);
    return {
      configured: false,
      enabled,
      urlSet,
      actionsAllowed: false,
      data: null,
      error: null,
      at: null,
    };
  }
  const cacheKey = servicePrefix(id) + key;
  // A previous config's snapshots are the wrong target's now.
  forgetService(id, cacheKey);
  const now = known ? snapshots.peek(cacheKey)?.value : await snapshots.get(cacheKey, (prev) => loadSnapshot(fetcher, prev), ttlMs, waitMs);
  return {
    configured: true,
    enabled,
    urlSet,
    actionsAllowed,
    data: (now?.data as T) ?? null,
    error: now?.error ?? null,
    at: snapshots.peek(cacheKey)?.at ?? null,
    readAt: now?.readAt ?? null,
  };
}

// One integration's status via its type's registry entry.
function statusFor(integration: Integration, actionsEnabled: boolean, waitMs: number, known: boolean): Promise<ServiceStatus<unknown>> {
  const configured = isServiceConfigured(integration);
  return serviceStatus(
    integration.id,
    configured,
    // The enable toggle and whether a URL is present — the two bits `configured`
    // (their AND) folds together, kept apart so a disabled integration reads
    // differently from a never-set-up one on the cockpit (#208).
    integration.enabled === true,
    integration.url.trim() !== "",
    // Actions are live only when the integration is both configured and opted
    // in, and the admin reading may run them (#367, #1089); the types
    // without action support never render a control for it.
    configured && integration.allowActions === true && actionsEnabled,
    serviceFingerprint(integration),
    async (): Promise<unknown> => {
      const cfg = resolveIntegration(integration);
      const show = async () => {
        const data = await namingUnset<unknown>(cfg, () => SERVICES[integration.type].snapshot(cfg));
        // Every good snapshot is a reading for the charts (#530).
        recordSnapshot(integration.id, integration.type, data);
        return data;
      };
      return wholeReading(cfg.url, { integration: integration.id }, show, signInOf(cfg));
    },
    freshFor(SERVICE_META[integration.type].liveMs),
    waitMs,
    known
  );
}

// The last good snapshot of an integration as it's set up now, and when it was
// read, without reading it: what its page falls back on (#1484).
export function lastSnapshot(integration: Integration): { data: unknown; at: number } | null {
  const kept = snapshots.peek(servicePrefix(integration.id) + serviceFingerprint(integration));
  return kept?.value.data != null ? { data: kept.value.data, at: kept.value.readAt ?? kept.at } : null;
}

// Drop an integration's cached snapshot so the next read fetches fresh data.
// Called right after a write action (#201/#202/#203): otherwise the card's
// post-action refetch would serve the still-cached snapshot for up to a TTL,
// so a just-paused torrent or stopped container would linger.
export function invalidateService(id: string): void {
  forgetService(id);
}

// `actionsEnabled` is whether the admin reading may run dashboard actions at
// all (their own second factor, #367, #1089); the guard enforces it, this
// only decides whether the cards offer the controls.
// What a Gluetun guards (#205), from the snapshot of the qBittorrent behind
// it: whether it is moving data, and the address it sees itself at. Null
// when that integration has nothing to read just now (off, unreachable, or
// answering with data from before a failed refresh, which says nothing of
// this moment).
export function guardedClient(entry: MonitorEntry | undefined): GuardedClient | null {
  if (!entry || entry.type !== "qbittorrent" || !entry.data || entry.error !== null) return null;
  const d = entry.data;
  return {
    id: entry.id,
    label: entry.label,
    transferring: d.downSpeed > 0 || d.upSpeed > 0,
    // A stalled download still talks to trackers and peers, so it's as
    // active as one moving data, for the guard (#722).
    active: d.counts.downloading + d.counts.stalled + d.counts.seeding,
    address: d.external ?? null,
  };
}

// The port a qBittorrent listens on for others (#802), for the Gluetun it runs
// behind, whose forwarded one it should be. Held a while, as it's one more
// request and seldom changes; null where it couldn't be read.
const PORT_MS = 30_000;
const listening = swrCache<number | "random" | null>("qbittorrent-port", PORT_MS);
export const listeningPort = async (qbittorrent: Integration): Promise<number | "random" | null> =>
  (await listening.get(servicePrefix(qbittorrent.id) + serviceFingerprint(qbittorrent), () => getQbittorrentPort(resolveIntegration(qbittorrent)).catch(() => null))) ?? null;

// Those of the clients behind a tunnel that's up and forwards a port, each
// answering just now.
async function listeningPorts(entries: MonitorEntry[], integrations: Integration[]): Promise<Map<string, number | "random" | null>> {
  const asked = entries.flatMap((e) => {
    if (e.type !== "gluetun" || e.data?.tunnel !== "running" || e.data.forwardedPort === null) return [];
    const guard = integrations.find((i) => i.id === e.id);
    const behind = guard && guardedBy(guard, integrations);
    return behind && guardedClient(entries.find((x) => x.id === behind.id)) ? [behind] : [];
  });
  return new Map(await Promise.all(asked.map(async (i) => [i.id, await listeningPort(i)] as const)));
}

// Give each Gluetun entry the client it guards. The snapshots are cached
// apart, so this is put together on every read, from what each cache holds.
function withGuards(entries: MonitorEntry[], integrations: Integration[], ports: ReadonlyMap<string, GuardedClient["listensOn"]>): MonitorEntry[] {
  return entries.map((e) => {
    if (e.type !== "gluetun" || !e.data) return e;
    const guard = integrations.find((i) => i.id === e.id);
    const behind = guard && guardedBy(guard, integrations);
    const client = behind ? guardedClient(entries.find((x) => x.id === behind.id)) : null;
    if (client && ports.has(client.id)) client.listensOn = ports.get(client.id);
    // A copy: the cached snapshot is shared with every other reader.
    const { guarding: _old, ...rest } = e.data;
    void _old;
    return { ...e, data: client ? { ...rest, guarding: client } : rest };
  });
}

// A Proxmox VE's reading, with how long its alert for a day with no backup
// waits while it's on. For its page too, which was green over a card that said
// "No backup in the last day".
export function withBackupWait<T extends { noBackupAfter?: number }>(data: T, integration: Integration | undefined): T {
  const { noBackupAfter: _old, ...rest } = data;
  void _old;
  const on = integration && alertConditionsOn(integration).includes("noBackup");
  return { ...rest, ...(on ? { noBackupAfter: alertAfterMinutes(integration, "noBackup") } : {}) } as T;
}

// Give each entry what its integration's settings say of it, on every read as
// the guards are, so a change shows at once: a UniFi the devices it allows
// offline (#723), and a Proxmox VE whose alert for a day with no backup is on
// how long that waits (#1482). Exported for the unit tests.
export function withAllowances(entries: MonitorEntry[], integrations: Integration[]): MonitorEntry[] {
  return entries.map((e) => {
    if (e.type === "proxmox" && e.data) return { ...e, data: withBackupWait(e.data, integrations.find((i) => i.id === e.id)) };
    if (e.type !== "unifi" || !e.data) return e;
    const allowed = integrations.find((i) => i.id === e.id)?.offlineAllowed ?? 0;
    // A copy: the cached snapshot is shared with every other reader.
    return { ...e, data: { ...e.data, devices: { ...e.data.devices, allowed } } };
  });
}

// Give each lighter integration the last day of its headline figure (#1441),
// on every read as the guards are: it's recorded apart from the snapshot, and
// grows while a snapshot is served from the cache. Without what its own page
// alone has room for (#1442): no card or tile, nor the sensors and tools that
// read this, shows it, and not all of them are an admin's
// (lib/monitor-detail.ts takes it from the cache).
function withDays(entries: MonitorEntry[]): MonitorEntry[] {
  return entries.map((e) => {
    if (!isLiteType(e.type) || !e.data) return e;
    const { page: _page, ...data } = e.data as LiteSnapshot;
    void _page;
    const day = dayLine(e.id, e.type, fieldKey(LITE_CATALOG[e.type].fields[0].label));
    return { ...e, data: day ? { ...data, day } : data } as MonitorEntry;
  });
}

// `waitMs`: how long to wait for one that's due, for the sampler, whose
// alerts were otherwise a minute behind while nobody had a page open. A page
// has what's at hand at once, and the new one the next time it asks.
// `all`: every integration, for reading some of them under the names they
// have among the rest ("Sonarr 2").
// `ports`: the port the client behind a Gluetun listens on too, for an admin's
// reading alone. A mismatch is worth a look, and anyone else's tile would turn
// amber over what's the admin's to know and to put right.
// `known`: what's at hand alone, asking no service anything, for the status
// line every admin's page asks for twice a minute (#916). The sampler reads
// them all once a minute. One not read yet has no `at`.
export async function getMonitorSnapshot(
  integrations: Integration[],
  actionsEnabled: boolean,
  { waitMs = 0, all = integrations, ports = false, known = false }: { waitMs?: number; all?: Integration[]; ports?: boolean; known?: boolean } = {}
): Promise<MonitorSnapshot> {
  const labels = integrationLabels(all);
  // The type and its status are correlated by construction (statusFor runs
  // the integration's own type's snapshot); the cast restores the union.
  const entries = await Promise.all(
    integrations.map(
      async (i) =>
        ({ id: i.id, type: i.type, label: labels[i.id], ...(await statusFor(i, actionsEnabled, waitMs, known)) }) as MonitorEntry
    )
  );
  if (entries.some((e) => isLiteType(e.type))) await loadHistory();
  const listens = ports ? await listeningPorts(entries, integrations) : new Map<string, number | "random" | null>();
  return withDays(withAllowances(withGuards(entries, integrations, listens), integrations));
}
