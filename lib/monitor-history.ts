// The Monitor's recorded history (#530): each integration's headline numbers
// once a minute while the server runs, so a page can chart the last hour and
// the last day rather than only the number right now. A reading comes from
// every successful snapshot (the background sampler's, lib/monitor-sampler.ts,
// or a page's); the readings of one minute share a slot, the latest winning.
//
// Kept in memory, a day per integration, and spooled to
// `monitor-history.json` beside config.yaml every few minutes (temp + rename,
// mode 0600), read back at startup, so a restart keeps the day. Only numbers
// are recorded, never a name or an address the services report.
import fs from "node:fs/promises";
import path from "node:path";
import type { ServiceId } from "./services/ids";
import type { LiteSnapshot } from "./services/lite";
import { isLiteId } from "./services/catalog";
import { fieldKey } from "./services/catalog/schema";
import { clusterUse } from "./services/proxmox-health";
import type { TruenasFigures } from "./services/truenas";
import type { UnraidDisk, UnraidLoad } from "./services/unraid";
import { diskMetric } from "./disk-metric";
import { globalSingleton } from "./singleton";
import { MAX_INTEGRATIONS } from "./schema/integrations";
import { log, errorReason } from "./log";

const MINUTE = 60_000;
export const HISTORY_WINDOW_MS = 24 * 60 * MINUTE;
const FILE_NAME = "monitor-history.json";
// How often the spool is rewritten while readings come in.
const SPOOL_EVERY_MS = 5 * MINUTE;
// The metrics a reading may hold, and the integrations kept: a config of
// hundreds can't grow the spool without bound. A NAS's disks come on top, each
// a metric (#1444): the first 48 as it lists them, so the same ones from one
// reading to the next, and an array before the pools beside it. A day of one is
// some 4 KB of the spool and 12 KB of memory: 200 KB and 560 KB at the most.
const MAX_METRICS = 8;
export const MAX_DISKS = 48;

export type Reading = { at: number; values: Record<string, number> };
type Series = { type: ServiceId; readings: Reading[] };

type State = {
  series: Map<string, Series>;
  loaded: Promise<void> | null;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
};
const state = globalSingleton<State>("__ctrlcenterMonitorHistory", () => ({
  series: new Map(),
  loaded: null,
  dirty: false,
  timer: undefined,
}));

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
// A share, 0..1, to a tenth of a percent: a chart draws no finer, and in full it
// took more of the spool than two disks.
const share = (v: number | null | undefined): number | undefined => (finite(v) ? Number(v.toFixed(3)) : undefined);

// The numbers worth charting for each type, from its tile snapshot. A type
// whose numbers barely move within a day (Sonarr, Radarr) records nothing. A
// lighter integration's are its definition's fields (#844), each by its label
// (fieldKey): "down" is Transmission's Down, as it's qBittorrent's.
export function metricsOf(type: ServiceId, data: unknown): Record<string, number> | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const pick = (values: Record<string, unknown>) => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(values)) if (finite(v)) out[k] = v;
    return Object.keys(out).length ? out : null;
  };
  if (isLiteId(type)) return pick(Object.fromEntries((data as LiteSnapshot).fields.map((f) => [fieldKey(f.label), f.number])));
  switch (type) {
    // Its own stats chart its page; its total is for the deck's (#1441).
    case "adguard":
      return pick({ queries: d.totalQueries });
    case "qbittorrent":
      return pick({ down: d.downSpeed, up: d.upSpeed });
    case "tautulli":
      return pick({ streams: d.streamCount, transcodes: d.transcodeCount, bandwidth: d.totalBandwidthKbps });
    case "jellyfin":
    case "plex":
      return pick({ streams: d.streamCount, transcodes: d.transcodeCount });
    case "unifi": {
      const clients = d.clients as Record<string, unknown> | undefined;
      const internet = d.internet as Record<string, unknown> | undefined;
      return pick({
        clients: clients?.total,
        wifi: clients?.wireless,
        wired: clients?.wired,
        latency: internet?.latencyMs,
        down: internet?.downRate,
        up: internet?.upRate,
      });
    }
    case "portainer":
    case "docker": {
      const t = d.totals as Record<string, unknown> | undefined;
      return pick({ running: t?.running, stopped: t?.stopped, unhealthy: t?.unhealthy });
    }
    case "truenas": {
      const pools = Array.isArray(d.pools) ? (d.pools as Record<string, unknown>[]) : [];
      const ratios = pools.map((p) => p.usedRatio).filter(finite);
      const apps = Array.isArray(d.apps) ? (d.apps as Record<string, unknown>[]) : [];
      // How busy it is, its memory by what it's for, and each disk's
      // temperature (#1444).
      const { load, memory, temperatures } = (d.figures ?? {}) as Partial<TruenasFigures>;
      return pick({
        used: ratios.length ? Math.max(...ratios) : undefined,
        // An app list that didn't come back isn't every app stopped.
        apps: Array.isArray(d.unread) && d.unread.includes("apps") ? undefined : apps.filter((a) => a.running === true).length,
        load,
        services: share(memory?.services),
        cache: share(memory?.cache),
        ...Object.fromEntries(Object.entries(temperatures ?? {}).slice(0, MAX_DISKS)),
      });
    }
    case "unraid": {
      // How full the array is and the containers running, while it's
      // started: stopped, there's no reading of either (Docker runs only
      // with it). Nor of the containers while Docker doesn't answer. How busy
      // it is, and each disk's temperature, but for one that's spun down, it
      // has either way (#1444).
      const array = d.array as Record<string, unknown> | undefined;
      const totals = d.containerTotals as Record<string, unknown> | undefined;
      const docker = !(Array.isArray(d.unread) && d.unread.includes("containers"));
      const started = array?.started === true;
      const { cpu, memory } = (d.load ?? {}) as Partial<UnraidLoad>;
      const disks = (Array.isArray(d.disks) ? (d.disks as UnraidDisk[]) : []).slice(0, MAX_DISKS);
      return pick({
        used: started ? array.usedRatio : undefined,
        containers: started && docker ? totals?.running : undefined,
        cpu: share(finite(cpu) ? cpu / 100 : null),
        mem: share(finite(memory) ? memory / 100 : null),
        ...Object.fromEntries(disks.map((x) => [diskMetric(x.id), x.temperature])),
      });
    }
    case "proxmox": {
      // The cluster's CPU and memory in use, as shares across the nodes
      // online, and the guests running: none while the token can't read
      // them.
      const use = clusterUse(Array.isArray(d.nodes) ? (d.nodes as Parameters<typeof clusterUse>[0]) : []);
      const guests = d.guests as Record<string, unknown> | undefined;
      const read = !(Array.isArray(d.unread) && d.unread.includes("guests"));
      return pick({ cpu: use.cpu ?? undefined, mem: use.mem ?? undefined, guests: read ? guests?.running : undefined });
    }
    case "seerr":
      return pick({ pending: d.pending, processing: d.processing });
    case "homeassistant": {
      // Its entities, and how many of them are unavailable (#651). Nothing
      // while they aren't read: starting, stopping or recovering, it has
      // none to count, which isn't none unavailable.
      if (d.held !== undefined || (Array.isArray(d.unread) && d.unread.includes("entities"))) return null;
      const entities = d.entities as Record<string, unknown> | undefined;
      return pick({ entities: entities?.total, unavailable: entities?.unavailable });
    }
    default:
      return null;
  }
}

// Record a snapshot's numbers for an integration. The readings of one minute
// share a slot; anything older than the window drops off.
export function recordSnapshot(id: string, type: ServiceId, data: unknown, at = Date.now()): void {
  const values = metricsOf(type, data);
  if (!values) return;
  const kept = Object.fromEntries(Object.entries(values).slice(0, MAX_METRICS + MAX_DISKS));
  let series = state.series.get(id);
  if (!series || series.type !== type) {
    if (!series && state.series.size >= MAX_INTEGRATIONS) return;
    series = { type, readings: [] };
    state.series.set(id, series);
  }
  const slot = Math.floor(at / MINUTE) * MINUTE;
  const last = series.readings[series.readings.length - 1];
  if (last && last.at === slot) last.values = kept;
  else if (!last || slot > last.at) series.readings.push({ at: slot, values: kept });
  else return;
  const cutoff = at - HISTORY_WINDOW_MS;
  while (series.readings.length && series.readings[0].at < cutoff) series.readings.shift();
  scheduleSpool();
}

// Forget an integration's history: it was removed, or its type changed.
export function forgetHistory(keep: (id: string) => boolean): void {
  for (const id of [...state.series.keys()]) if (!keep(id)) state.series.delete(id);
}

export type HistoryRange = "hour" | "day";
export type History = {
  range: HistoryRange;
  // Each point's start (epoch ms), oldest first, and each metric's value
  // there (null where nothing was recorded).
  at: number[];
  series: Record<string, (number | null)[]>;
  // The day's highest reading of each metric, and when: averaged, two minutes
  // at 100% were a peak of 31% (#1444).
  peaks?: Record<string, Peak>;
};
export type Peak = { at: number; value: number };

// An integration's readings over a range, as evenly spaced points: the last
// hour minute by minute, the last day in 15-minute averages, but for the last
// of them, which is the last reading: averaged, a line ended at 7 under a
// figure of 45 (#1442). Gaps (the server was down, the service didn't answer)
// stay null, so a chart breaks rather than drawing a line across them. The day
// has its readings' peaks beside them, which an average hides.
export function historyOf(id: string, range: HistoryRange, now = Date.now()): History {
  const step = range === "hour" ? MINUTE : 15 * MINUTE;
  const count = range === "hour" ? 60 : 96;
  const end = Math.floor(now / step) * step;
  const start = end - (count - 1) * step;
  const at = Array.from({ length: count }, (_, i) => start + i * step);
  const readings = (state.series.get(id)?.readings ?? []).filter((r) => r.at >= start);
  const keys = [...new Set(readings.flatMap((r) => Object.keys(r.values)))];
  const series: History["series"] = {};
  const peaks: Record<string, Peak> = {};
  for (const key of keys) {
    const buckets: number[][] = at.map(() => []);
    for (const r of readings) {
      const v = r.values[key];
      if (!finite(v)) continue;
      if (!peaks[key] || v > peaks[key].value) peaks[key] = { at: r.at, value: v };
      const i = Math.floor((r.at - start) / step);
      if (i >= 0 && i < count) buckets[i].push(v);
    }
    const last = buckets.findLastIndex((b) => b.length > 0);
    // To six digits, as the spool has them: an average of fifteen took twenty.
    series[key] = buckets.map((b, i) => (b.length === 0 ? null : i === last ? b[b.length - 1] : Number((sum(b) / b.length).toPrecision(6))));
  }
  return range === "day" ? { range, at, series, peaks } : { range, at, series };
}

// One metric's last day as a card's small line (#1441): half an hour to a
// point, averaged, up to its last reading, a gap held at the point before it.
// Null until there's an hour of it. `hours`: how much of a day it is.
export type DayLine = { values: number[]; hours: number };
const LINE_STEP_MS = 30 * MINUTE;
export function dayLine(id: string, type: ServiceId, metric: string, now = Date.now()): DayLine | null {
  const series = state.series.get(id);
  if (!series || series.type !== type) return null;
  const readings = series.readings.filter((r) => r.at >= now - HISTORY_WINDOW_MS && finite(r.values[metric]));
  const slots = new Map<number, number[]>();
  for (const { at, values } of readings) {
    const v = values[metric];
    const slot = Math.floor(at / LINE_STEP_MS);
    slots.set(slot, [...(slots.get(slot) ?? []), v]);
  }
  const first = Math.min(...slots.keys());
  const count = slots.size > 0 ? Math.max(...slots.keys()) - first + 1 : 0;
  if (count < 3) return null;
  let held = 0;
  const values = Array.from({ length: count }, (_, i) => {
    const got = slots.get(first + i);
    if (got) held = Number((i === count - 1 ? got[got.length - 1] : sum(got) / got.length).toPrecision(4));
    return held;
  });
  return { values, hours: Math.max(1, Math.round((readings[readings.length - 1].at - readings[0].at) / 3_600_000)) };
}

// --- The spool ---

function spoolPath(): string {
  const configPath =
    process.env.CONFIG_PATH ||
    path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), FILE_NAME);
}

function scheduleSpool(): void {
  state.dirty = true;
  if (state.timer) return;
  state.timer = setTimeout(() => {
    state.timer = undefined;
    void writeSpool();
  }, SPOOL_EVERY_MS);
  // Never hold the process open for it.
  state.timer.unref?.();
}

// A series as the spool keeps it since #844: each metric named once and each
// reading a row of its numbers, to six digits. Named in every reading, a day
// of every lighter integration came to some 5 MB, written every five minutes.
type Packed = { type: ServiceId; metrics: string[]; readings: [at: number, ...values: (number | null)[]][] };
function packed(s: Series): Packed {
  const metrics = [...new Set(s.readings.flatMap((r) => Object.keys(r.values)))];
  return { type: s.type, metrics, readings: s.readings.map((r) => [r.at, ...metrics.map((m) => (finite(r.values[m]) ? Number(r.values[m].toPrecision(6)) : null))]) };
}

// The readings of a spooled series, as either version has them (3.9 wrote
// each with its metrics' names): what isn't one is left out.
function unpacked(s: unknown): { type: ServiceId; readings: Reading[] } | null {
  const { type, metrics, readings } = (s ?? {}) as { type?: unknown; metrics?: unknown; readings?: unknown };
  if (typeof type !== "string" || !Array.isArray(readings)) return null;
  const read = (r: unknown): Reading | null => {
    if (!Array.isArray(r)) return r as Reading | null;
    const [at, ...values] = r as unknown[];
    if (!Array.isArray(metrics)) return null;
    return { at: at as number, values: Object.fromEntries(metrics.flatMap((m, i) => (finite(values[i]) ? [[String(m), values[i]]] : []))) };
  };
  return {
    type: type as ServiceId,
    readings: readings
      .map(read)
      .filter((r): r is Reading => !!r && finite(r.at) && !!r.values && typeof r.values === "object" && Object.values(r.values).every(finite)),
  };
}

let warned = false;
export async function writeSpool(): Promise<void> {
  if (!state.dirty) return;
  state.dirty = false;
  const file = spoolPath();
  const tmp = `${file}.${process.pid}.tmp`;
  const body = { version: 2, series: Object.fromEntries([...state.series].map(([id, s]) => [id, packed(s)])) };
  try {
    await fs.writeFile(tmp, JSON.stringify(body), { mode: 0o600 });
    await fs.rename(tmp, file);
  } catch (e) {
    if (!warned) log.warn(`can't save the Monitor's history: ${errorReason(e)}`);
    warned = true;
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

// Read the spool back, once. A missing, unreadable or foreign one starts the
// history empty; readings past the window are dropped.
export function loadHistory(now = Date.now()): Promise<void> {
  state.loaded ??= (async () => {
    let raw: unknown;
    try {
      raw = JSON.parse(await fs.readFile(spoolPath(), "utf8"));
    } catch {
      return;
    }
    const { version, series } = (raw ?? {}) as { version?: unknown; series?: unknown };
    if ((version !== 1 && version !== 2) || !series || typeof series !== "object") return;
    for (const [id, s] of Object.entries(series as Record<string, unknown>).slice(0, MAX_INTEGRATIONS)) {
      const spooled = unpacked(s);
      if (!spooled) continue;
      const { type } = spooled;
      const kept = spooled.readings.filter((r) => r.at >= now - HISTORY_WINDOW_MS).sort((a, b) => a.at - b.at);
      // Readings recorded since startup are newer; keep them.
      const live = state.series.get(id);
      state.series.set(id, {
        type,
        readings: [...kept.filter((r) => !live || r.at < (live.readings[0]?.at ?? Infinity)), ...(live?.readings ?? [])],
      });
    }
  })();
  return state.loaded;
}

// For the tests: start over.
export function resetHistory(): void {
  state.series.clear();
  state.loaded = null;
  state.dirty = false;
  if (state.timer) clearTimeout(state.timer);
  state.timer = undefined;
}
