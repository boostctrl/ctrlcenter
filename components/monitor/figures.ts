// The figures an app's card can show of its service (#1231): one named list
// per kind of integration, each read from the same snapshot, and worded as,
// the integration's own tile (glances.ts) or the readings the Monitor charts
// (metricsOf), so a card and a tile never disagree. figures.test.ts holds
// every one of them to that, for everyone who can see it.
//
// Who may see one is the tile's own ladder (#1178, #1183): `health` where it
// takes Health, `admin` where only the admin's tile or the integration's page
// has it, and otherwise whoever gets the tile. No figure is a name.
//
// No "use client": a board's cards are built on the server, and the app's
// editor lists these in the browser.
import { formatBytes, formatSpeed, formatUnraidUse } from "@/lib/format";
import type { MonitorEntry } from "@/lib/monitor";
import { LITE_CATALOG } from "@/lib/services/catalog";
import { fieldKey, lowerFirst } from "@/lib/services/catalog/schema";
import { isLiteType, type FullServiceId, type ServiceId } from "@/lib/services/ids";
import type { LiteSnapshot, ServiceSnapshotMap } from "@/lib/services/registry";
import { portsForwarded } from "@/lib/vpn-guard";
import { clusterUse, proxmoxProblemList } from "@/lib/services/proxmox-health";
import { RESPONSE_FIGURE } from "@/lib/schema";
import { arrComing, arrWeek, entitiesCenter, seesHealth, type TileView } from "./glances";
import { formatCount } from "./kit/format";

type FigureFor = "counts" | "health" | "admin";
type Figure<D> = {
  key: string;
  // Its name in the app's editor, and the one or two words under it on a
  // card; `one`, those for a value of 1.
  label: string;
  short: string;
  one?: string;
  for?: FigureFor;
  // Counts what's wrong, so past nought it's what an amber dot is about.
  wrong?: true;
  // Null where the service didn't say, which a card shows as "–".
  read: (data: D, now: number, timeZone?: string) => string | null;
};

// How many show when none are picked: a kind's first.
export const DEFAULT_COUNT = 3;

const percent = (ratio: number | null | undefined): string | null => (ratio === null || ratio === undefined ? null : `${Math.round(ratio * 100)}%`);
// "3" with all of them up, "2/3" with one that isn't.
const upOf = (up: number, all: number): string => (up === all ? String(all) : `${up}/${all}`);
const fullest = (d: ServiceSnapshotMap["truenas"]) => (d.pools.length > 0 ? Math.max(...d.pools.map((p) => p.usedRatio ?? 0)) : null);

const streams: Figure<{ streamCount: number; transcodeCount: number }>[] = [
  { key: "streams", label: "Streams", short: "streams", one: "stream", read: (d) => String(d.streamCount) },
  { key: "transcoding", label: "Streams transcoding", short: "transcoding", read: (d) => String(d.transcodeCount) },
];

type Arr = ServiceSnapshotMap["sonarr"];
const landed = (of: (w: ReturnType<typeof arrWeek>) => number) => (d: Arr, now: number, tz?: string) => (d.unread?.includes("history") ? null : String(of(arrWeek(d, now, tz))));
const arrProblems = (level: "error" | "warning") => (d: Arr) => (d.unread?.includes("health") ? null : String(d.health.filter((h) => h.type === level).length));
const arr: Figure<Arr>[] = [
  // Not the two together, as their tile has them: one that was grabbed and
  // imported counts twice there, and beside these it isn't a third figure.
  { key: "imported", label: "Imported this week", short: "imported", read: landed((w) => w.imported) },
  { key: "upcoming", label: "Coming up in two weeks", short: "upcoming", read: (d) => arrComing(d)?.toString() ?? null },
  { key: "grabbed", label: "Grabbed this week", short: "grabbed", read: landed((w) => w.grabbed) },
  { key: "errors", label: "Health errors", short: "errors", one: "error", for: "health", wrong: true, read: arrProblems("error") },
  { key: "warnings", label: "Health warnings", short: "warnings", one: "warning", for: "health", wrong: true, read: arrProblems("warning") },
  // What its page lists (#1486), and Lidarr's figures have.
  { key: "stuck", label: "Downloads stuck", short: "stuck", for: "health", wrong: true, read: (d) => d.downloads?.stuck.length.toString() ?? null },
  { key: "queue", label: "In the queue", short: "queued", for: "admin", read: (d) => d.downloads?.total.toString() ?? null },
  { key: "missing", label: "Missing", short: "missing", for: "admin", read: (d) => (d.missingCount === undefined ? null : formatCount(d.missingCount)) },
  { key: "free", label: "Free on its fullest disk", short: "free", for: "admin", read: (d) => (d.leastFree === undefined ? null : formatBytes(d.leastFree)) },
];

type Totals = { totals: { running: number; stopped: number; unhealthy: number; total: number } };
const containers: Figure<Totals>[] = [
  { key: "running", label: "Containers running", short: "running", read: (d) => String(d.totals.running) },
  { key: "stopped", label: "Containers stopped", short: "stopped", read: (d) => String(d.totals.stopped) },
  { key: "unhealthy", label: "Containers unhealthy", short: "unhealthy", wrong: true, read: (d) => String(d.totals.unhealthy) },
  { key: "containers", label: "Containers in all", short: "in all", read: (d) => String(d.totals.total) },
];

const FULL: { [K in FullServiceId]: Figure<ServiceSnapshotMap[K]>[] } = {
  adguard: [
    { key: "blocked", label: "Queries blocked", short: "blocked", read: (d) => `${(d.blockedRatio * 100).toFixed(0)}%` },
    { key: "queries", label: "Queries", short: "queries", read: (d) => formatCount(d.totalQueries) },
    { key: "average", label: "Average time to answer", short: "average", read: (d) => (d.avgProcessingMs === null ? null : `${d.avgProcessingMs.toFixed(0)} ms`) },
  ],
  npm: [
    { key: "hosts", label: "Proxy hosts on", short: "hosts", one: "host", read: (d) => String(d.enabled) },
    { key: "offline", label: "Proxy hosts offline", short: "offline", wrong: true, read: (d) => String(d.offline) },
    { key: "expiring", label: "Certificates expiring", short: "expiring", wrong: true, read: (d) => String(d.expiring) },
    { key: "expired", label: "Certificates expired", short: "expired", for: "admin", wrong: true, read: (d) => String(d.expired) },
  ],
  unifi: [
    { key: "clients", label: "Clients", short: "clients", one: "client", read: (d) => String(d.clients.total) },
    { key: "wifi", label: "Clients on wifi", short: "wifi", read: (d) => String(d.clients.wireless) },
    { key: "devices", label: "Devices online", short: "devices", one: "device", read: (d) => String(d.devices.online) },
    { key: "wired", label: "Clients wired", short: "wired", read: (d) => String(d.clients.wired) },
    { key: "latency", label: "Internet latency", short: "latency", for: "admin", read: (d) => (d.internet.latencyMs === null ? null : `${d.internet.latencyMs} ms`) },
    { key: "down", label: "Internet download", short: "download", for: "admin", read: (d) => (d.internet.downRate === null ? null : formatSpeed(d.internet.downRate)) },
    { key: "up", label: "Internet upload", short: "upload", for: "admin", read: (d) => (d.internet.upRate === null ? null : formatSpeed(d.internet.upRate)) },
  ],
  truenas: [
    { key: "used", label: "Fullest pool", short: "used", read: (d) => percent(fullest(d)) },
    { key: "apps", label: "Apps running", short: "apps up", read: (d) => (d.unread?.includes("apps") ? null : upOf(d.apps.filter((a) => a.running).length, d.apps.length)) },
    { key: "alerts", label: "Alerts", short: "alerts", one: "alert", wrong: true, read: (d) => (d.unread?.includes("alerts") ? null : String(d.alerts.length)) },
    { key: "free", label: "Free space", short: "free", for: "admin", read: (d) => formatBytes(d.pools.reduce((sum, p) => sum + (p.free ?? 0), 0)) },
    { key: "updates", label: "App updates", short: "updates", one: "update", for: "admin", read: (d) => (d.unread?.includes("apps") ? null : String(d.apps.filter((a) => a.upgradeAvailable).length)) },
  ],
  unraid: [
    { key: "used", label: "Array used", short: "used", read: (d) => (d.array.started ? percent(d.array.usedRatio) : null) },
    { key: "free", label: "Free space", short: "free", read: (d) => (d.array.started && d.array.free !== null ? formatUnraidUse(d.array.free) : null) },
    { key: "containers", label: "Containers running", short: "containers", read: (d) => (d.unread?.includes("containers") ? null : upOf(d.containerTotals.running, d.containerTotals.total)) },
    { key: "alerts", label: "Unread alerts", short: "alerts", one: "alert", wrong: true, read: (d) => (d.unread?.includes("notifications") ? null : String(d.notifications.unread.alert)) },
    { key: "warnings", label: "Unread warnings", short: "warnings", one: "warning", for: "admin", wrong: true, read: (d) => (d.unread?.includes("notifications") ? null : String(d.notifications.unread.warning)) },
    { key: "updates", label: "Container updates", short: "updates", one: "update", for: "admin", read: (d) => (d.unread?.includes("containers") ? null : String(d.containers.filter((c) => c.updateAvailable).length)) },
  ],
  proxmox: [
    { key: "guests", label: "Guests running", short: "guests up", one: "guest up", read: (d) => (d.unread?.includes("guests") ? null : String(d.guests.running)) },
    { key: "nodes", label: "Nodes online", short: "nodes up", read: (d) => upOf(d.nodes.filter((n) => n.online === true).length, d.nodes.length) },
    { key: "cpu", label: "CPU in use", short: "CPU", for: "admin", read: (d) => percent(clusterUse(d.nodes).cpu) },
    { key: "memory", label: "Memory in use", short: "memory", for: "admin", read: (d) => percent(clusterUse(d.nodes).mem) },
    { key: "problems", label: "Problems", short: "problems", one: "problem", wrong: true, read: (d) => String(proxmoxProblemList(d).length) },
  ],
  portainer: [...containers, { key: "environments", label: "Environments", short: "environments", for: "admin", read: (d) => String(d.endpoints.length) }],
  docker: containers,
  homeassistant: [
    { key: "entities", label: "Entities", short: "entities", one: "entity", read: (d) => (held(d) ? null : entitiesCenter(d.entities.total)) },
    { key: "automations", label: "Automations", short: "automations", one: "automation", read: (d) => (held(d) ? null : formatCount(d.automations.total)) },
    { key: "updates", label: "Updates ready", short: "updates", one: "update", read: (d) => (held(d) ? null : String(d.updateCount)) },
    { key: "unavailable", label: "Entities unavailable", short: "unavailable", for: "admin", read: (d) => (held(d) ? null : String(d.entities.unavailable)) },
    { key: "batteries", label: "Low batteries", short: "low battery", for: "admin", read: (d) => (held(d) ? null : String(d.lowBatteries)) },
  ],
  plex: streams,
  jellyfin: streams,
  tautulli: [
    ...streams,
    { key: "bandwidth", label: "Bandwidth", short: "bandwidth", for: "admin", read: (d) => (d.totalBandwidthKbps === null ? null : `${(d.totalBandwidthKbps / 1000).toFixed(d.totalBandwidthKbps >= 10_000 ? 0 : 1)} Mbps`) },
  ],
  seerr: [
    { key: "waiting", label: "Requests waiting", short: "waiting", read: (d) => String(d.pending) },
    { key: "processing", label: "Requests processing", short: "processing", read: (d) => String(d.processing) },
    { key: "available", label: "Requests available", short: "available", read: (d) => String(d.available) },
    { key: "requests", label: "Requests in all", short: "requests", one: "request", read: (d) => String(d.totalRequests) },
  ],
  sonarr: arr,
  radarr: arr,
  qbittorrent: [
    { key: "downloading", label: "Downloading", short: "downloading", read: (d) => String(d.counts.downloading) },
    { key: "down", label: "Download speed", short: "download", read: (d) => formatSpeed(d.downSpeed) },
    { key: "up", label: "Upload speed", short: "upload", read: (d) => formatSpeed(d.upSpeed) },
    { key: "seeding", label: "Seeding", short: "seeding", read: (d) => String(d.counts.seeding) },
    { key: "torrents", label: "Torrents", short: "torrents", one: "torrent", read: (d) => String(d.counts.total) },
    { key: "errored", label: "Errored torrents", short: "errored", for: "health", wrong: true, read: (d) => String(d.counts.errored) },
    { key: "stalled", label: "Stalled torrents", short: "stalled", for: "admin", read: (d) => String(d.counts.stalled) },
  ],
  gluetun: [
    { key: "vpn", label: "VPN", short: "VPN", read: (d) => (d.tunnel === "running" ? "Up" : "Down") },
    { key: "port", label: "Forwarded port", short: "port", for: "admin", read: (d) => portsForwarded(d).join(", ") || null },
  ],
};

// Starting, stopping or recovering, with no last reading to stand by, a Home
// Assistant's counts are nought and none of them news.
function held(d: ServiceSnapshotMap["homeassistant"]): boolean {
  return d.held !== undefined && d.carriedFrom === undefined;
}

// A lighter integration's are its definition's fields (#755), by their
// labels: the ones its tile has room for. A label made for a line is long
// for under a figure.
const LITE_SHOWN = 4;
const SHORT: Record<string, string> = {
  "Approved this week": "approved",
  "IRC networks": "networks",
  "Episodes to subtitle": "episodes",
  "Films to subtitle": "films",
  "Busiest CPU": "CPU",
  "Server errors": "errors",
  "Upstreams down": "down",
  "Fullest disk": "disk",
  "In the queue": "queued",
  "Active today": "active",
  "Load (5 min)": "load",
  "Queries in 24 hours": "queries",
  "On the blocklist": "blocklist",
  "On the blocklists": "blocklists",
  "Health checked": "checked",
  "Open connections": "connections",
  "Servers down": "down",
  "Imported this week": "imported",
};

// A client's speeds are "Down" and "Up", which on a card of its own read as
// what's down and what's up (#1486).
const RATE: Record<string, string> = { Down: "download", Up: "upload" };
type LiteDefinitionField = { label: string; one?: string; format?: string };
function liteFigures(fields: readonly LiteDefinitionField[]): Figure<LiteSnapshot>[] {
  return fields.slice(0, LITE_SHOWN).map(({ label, one, format }) => ({
    key: fieldKey(label),
    label,
    short: SHORT[label] ?? (format === "rate" ? RATE[label] : undefined) ?? lowerFirst(label),
    ...(one && !SHORT[label] ? { one: lowerFirst(one) } : {}),
    read: (d) => d.fields.find((f) => f.label === label)?.value ?? null,
  }));
}

// A kind's figures, in the order they're offered.
export function figuresOf(type: ServiceId): readonly Figure<never>[] {
  return isLiteType(type) ? liteFigures(LITE_CATALOG[type].fields) : FULL[type];
}

// The keys a card shows of those picked, or of none: the kind's own first
// few. One that's none of the kind's, left from another integration or
// mistyped, counts as none; the app's own response time is any kind's, and
// all there is for an app with no integration (`type` null).
export function shownKeys(type: ServiceId | null, picked: readonly string[] = []): string[] {
  const all = type ? figuresOf(type).map((f) => f.key) : [];
  const mine = picked.filter((key) => key === RESPONSE_FIGURE || all.includes(key));
  return mine.length > 0 ? mine : all.slice(0, DEFAULT_COUNT);
}

export const seesFigure = (f: Pick<Figure<never>, "for">, view: TileView): boolean => view === "admin" || f.for === undefined || f.for === "counts" || (f.for === "health" && seesHealth(view));

// A figure as a card has it: finished words, never the reading. The value is
// null where the service didn't say, and always for the response time, which
// the card fills in from the app's own checks as they come. `wrong`: it says
// something is.
export type ShownFigure = { key: string; label: string; value: string | null; wrong?: true };

// Of `keys`, those this viewer may see, each with the words under it and
// nothing said yet: a card's row while its service answers. One they may not
// see leaves nothing behind. `timed`: whether they see the app's own time.
export function blankFigures(type: ServiceId | null, keys: readonly string[], view: TileView, timed: boolean): ShownFigure[] {
  const all = type ? figuresOf(type) : [];
  return keys.flatMap((key) => {
    if (key === RESPONSE_FIGURE) return timed ? [{ key, label: "response", value: null }] : [];
    const f = all.find((x) => x.key === key);
    return f && seesFigure(f, view) ? [{ key, label: f.short, value: null }] : [];
  });
}

// The same, read from the integration.
export function readFigures(entry: MonitorEntry, blank: readonly ShownFigure[], now: number, timeZone?: string): ShownFigure[] {
  const all = figuresOf(entry.type);
  return blank.map((b) => {
    const f = all.find((x) => x.key === b.key);
    const value = f && entry.data ? (f.read as (d: unknown, now: number, tz?: string) => string | null)(entry.data, now, timeZone) : null;
    return { ...b, value, ...(f?.one && value === "1" ? { label: f.one } : {}), ...(f?.wrong && value !== null && value !== "0" ? { wrong: true as const } : {}) };
  });
}
