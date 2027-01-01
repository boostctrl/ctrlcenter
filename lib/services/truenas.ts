// Typed client for the TrueNAS SCALE middleware (#193). Server-side only —
// calls happen inside admin-gated routes via the monitor cache, and the API
// key never reaches the browser.
//
// It speaks TrueNAS's JSON-RPC 2.0 API over a WebSocket at /api/current
// (#230): REST, which it used to read, is deprecated in 25.04, raises an
// alert each time it is called from 25.10.1, and is gone in TrueNAS 27 (the
// release first announced as 26). Each reading opens a session, signs in
// with the key, makes its calls in parallel and closes. A TrueNAS too old to
// have the WebSocket API (24.10 and earlier), or one behind a proxy that
// doesn't pass WebSockets on, is read over REST as before, with the key as a
// Bearer token; so is a single method this TrueNAS's WebSocket API doesn't
// have. So is an address on plain http: a key that signs in to the
// WebSocket API without https is revoked on the spot, where REST lets it be.
//
// The card answers "is my storage healthy": per-pool status and capacity, and
// the active (non-dismissed) alerts, which already cover SMART failures,
// replication problems, and the like. Strictly read-only by design — TrueNAS
// write actions are permanently out of scope for the dashboard.

import {
  ServiceError,
  serviceBase,
  serviceRequest,
  parseJson,
  notTheService,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";
import { INVALID_PARAMS, METHOD_NOT_FOUND, RpcError, RpcUnavailable, openRpc, type RpcSession } from "./jsonrpc-ws";
import { isIP } from "node:net";
import { diskMetric } from "../disk-metric";
import { isPlainHttp } from "../urls";
import { log, hostOf } from "../log";
import type { TruenasListing } from "../discovery";

// `username` is the TrueNAS user the key belongs to: with it, the session
// signs in as TrueNAS 25.04 and later ask (auth.login_ex); without it, by
// the key alone, which TrueNAS keeps until version 28.
export type TruenasConfig = { url: string; apiKey: string; username?: string };

export type TruenasPool = {
  name: string;
  // ONLINE / DEGRADED / FAULTED / OFFLINE / … reported verbatim.
  status: string;
  healthy: boolean;
  // Fraction of capacity used, 0..1; null when TrueNAS didn't report sizes.
  usedRatio: number | null;
  // Bytes free; null when unknown.
  free: number | null;
};

// `id` is TrueNAS's own for the alert (its uuid), the same for as long as
// the alert stays active, so an alert about it pairs with its recovery
// (#540).
export type TruenasAlert = { id: string; level: "warning" | "critical"; message: string };

// One container (workload) an app runs, from active_workloads.container_details:
// its service/name, verbatim state ("running" / "exited" / …), and image.
export type TruenasContainer = {
  name: string;
  state: string;
  image: string | null;
};

// One installed app from the Docker-based Apps system (SCALE 24.10+). `state`
// is TrueNAS's verbatim RUNNING / STOPPED / DEPLOYING / CRASHED; `running` is
// the derived healthy read. `containers` is how many workloads the app runs
// (null when TrueNAS didn't report it); `containerList` is those workloads when
// TrueNAS details them (the detail page lists them). `upgradeAvailable` flags a
// pending update.
export type TruenasApp = {
  name: string;
  state: string;
  running: boolean;
  upgradeAvailable: boolean;
  containers: number | null;
  containerList: TruenasContainer[];
};

export type TruenasSnapshot = {
  pools: TruenasPool[];
  apps: TruenasApp[];
  alerts: TruenasAlert[];
  // The lists that couldn't be read this time and came back empty, so an
  // empty list there isn't news: the alerts hold until they're read (#540).
  unread?: ("apps" | "alerts")[];
  // The NAS's own figures, for its page's charts (#1444): recorded, and on no
  // card or tile. Left out where none of them could be read.
  figures?: TruenasFigures;
};

// How busy the NAS is and how warm its disks are. Memory as shares of what it
// has, split as TrueNAS's own dashboard splits it: what its services take, and
// what ZFS keeps as a cache, which it gives up when something needs it.
export type TruenasMemory = { services: number; cache: number };
export type TruenasFigures = {
  // The load average over a minute.
  load: number | null;
  memory: TruenasMemory | null;
  // Degrees Celsius by disk (lib/disk-metric.ts), of those that gave one.
  temperatures: Record<string, number>;
};

// Its tile counts them, and adds up what's free.
export const TRUENAS_POOL_CAP = 48;
// The detail page lists every app, so the cap is generous — high enough that a
// typical homelab's full app roster shows, still bounded against a runaway list.
export const TRUENAS_APP_CAP = 60;
// Every active alert, near enough: the alerts (#540) need each one, so one
// past the cap isn't missed and a new one can't push an old one out of the
// list and look resolved. The Monitor's summary keeps to its own few.
export const TRUENAS_ALERT_CAP = 50;

// Over REST each app object is large (it carries the app's full config and
// catalog metadata), so a host with dozens of apps returns a body far past the
// default service cap — which would fail the whole fetch as "Response too
// large" and show no apps at all. The REST read of an older TrueNAS keeps this
// budget. The WebSocket API's app.query asks for the few fields it shows
// (APP_FIELDS), but its session takes the same budget, so a roster that
// REST would read isn't refused over the WebSocket API (#661).
export const TRUENAS_MAX_BYTES = 24 * 1024 * 1024;

// The fields of an app the snapshot reads: its config and catalog metadata,
// which made the REST answer large, stay behind.
const APP_FIELDS = ["name", "state", "upgrade_available", "active_workloads"];

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawPool = {
  name?: string;
  status?: string;
  healthy?: boolean;
  size?: number | string | null;
  allocated?: number | string | null;
  free?: number | string | null;
  // The last scrub or resilver, and the vdev tree the disks hang from.
  scan?: {
    function?: string;
    state?: string;
    end_time?: { $date?: number } | number | null;
    errors?: number;
  } | null;
  topology?: Record<string, unknown>;
};
type RawAlert = {
  uuid?: string;
  id?: string | number;
  level?: string;
  formatted?: string | null;
  text?: string | null;
  dismissed?: boolean;
};
type RawContainer = {
  id?: string;
  service_name?: string;
  image?: string;
  state?: string;
};
type RawApp = {
  name?: string;
  state?: string;
  upgrade_available?: boolean;
  active_workloads?: {
    containers?: number;
    container_details?: RawContainer[];
  } | null;
};

// Some apps run many workloads; the detail page lists them, but cap so a
// pathological compose file can't blow up the payload.
const TRUENAS_CONTAINER_CAP = 20;

function mapContainers(raw: RawContainer[] | undefined): TruenasContainer[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, TRUENAS_CONTAINER_CAP).map((c, i) => ({
    name: c.service_name?.trim() || c.id?.trim() || `container ${i + 1}`,
    state: typeof c.state === "string" && c.state ? c.state.toLowerCase() : "unknown",
    image: typeof c.image === "string" && c.image ? c.image : null,
  }));
}

// TrueNAS reports some byte counts as strings (they exceed 2^53); read them
// leniently and treat anything unparseable as unknown.
const bytes = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
};

// Alert levels above INFO/NOTICE map to two card tones; INFO/NOTICE and
// dismissed alerts are dropped. Everything at ERROR and above is "critical".
const CRITICAL_LEVELS = new Set(["ERROR", "CRITICAL", "ALERT", "EMERGENCY"]);

export function mapTruenasPools(raw: unknown): TruenasPool[] {
  const list = Array.isArray(raw) ? (raw as RawPool[]) : [];
  return list.slice(0, TRUENAS_POOL_CAP).map((p, i) => {
    const size = bytes(p.size);
    const allocated = bytes(p.allocated);
    const free = bytes(p.free);
    const usedRatio =
      size !== null && size > 0 && allocated !== null
        ? Math.min(1, Math.max(0, allocated / size))
        : null;
    return {
      name: p.name?.trim() || `Pool ${i + 1}`,
      status: typeof p.status === "string" && p.status ? p.status : "UNKNOWN",
      // A pool is healthy only when TrueNAS says so AND its status is ONLINE.
      healthy: p.healthy === true && (p.status ?? "ONLINE") === "ONLINE",
      usedRatio,
      free,
    };
  });
}

export function mapTruenasAlerts(raw: unknown): TruenasAlert[] {
  const list = Array.isArray(raw) ? (raw as RawAlert[]) : [];
  const out: TruenasAlert[] = [];
  for (const a of list) {
    if (a.dismissed === true) continue;
    const level = typeof a.level === "string" ? a.level.toUpperCase() : "";
    if (level === "" || level === "INFO" || level === "NOTICE") continue;
    const message = (a.formatted ?? a.text ?? "").trim();
    if (message === "") continue;
    const id = typeof a.uuid === "string" && a.uuid ? a.uuid : a.id !== undefined && a.id !== "" ? String(a.id) : message;
    out.push({
      id: id.slice(0, 200),
      level: CRITICAL_LEVELS.has(level) ? "critical" : "warning",
      message,
    });
    if (out.length >= TRUENAS_ALERT_CAP) break;
  }
  return out;
}

// Apps the admin runs on TrueNAS's Docker engine (SCALE 24.10+). Not-running
// apps sort first so a crashed/stopped app surfaces at the top of the list, the
// same "problems first" treatment the alerts get.
export function mapTruenasApps(raw: unknown): TruenasApp[] {
  const list = Array.isArray(raw) ? (raw as RawApp[]) : [];
  const apps = list.map((a, i) => {
    const state =
      typeof a.state === "string" && a.state ? a.state.toUpperCase() : "UNKNOWN";
    const w = a.active_workloads;
    const containerList = mapContainers(w?.container_details);
    const containers =
      typeof w?.containers === "number"
        ? w.containers
        : containerList.length > 0
          ? containerList.length
          : null;
    return {
      name: a.name?.trim() || `App ${i + 1}`,
      state,
      running: state === "RUNNING",
      upgradeAvailable: a.upgrade_available === true,
      containers,
      containerList,
    };
  });
  apps.sort((a, b) => Number(a.running) - Number(b.running));
  return apps.slice(0, TRUENAS_APP_CAP);
}

// TrueNAS 25.04 and later revoke an API key the first time it arrives over
// plain http (#560), and then answer like any wrong key: over http, a
// refused key says it may be that.
// Over plain http CtrlCenter reads the REST API, whose key sign-in TrueNAS
// doesn't revoke (25.04 and 25.10's api_key.authenticate); only a WebSocket
// sign-in over http does (auth.login_ex), as another tool's may have (#1091).
export const REVOKED_OVER_HTTP =
  "Invalid API key. If it worked before, TrueNAS may have revoked it: 25.04 and later revoke a key that signs in to their WebSocket API over plain http, as another tool may have. Reset it in TrueNAS and use the https address.";

// --- Reading TrueNAS, over either API ---

// One call, as both APIs ask for it: the JSON-RPC method and its params, and
// the REST path (with its request, and a byte budget) that answers the same.
type Call = { method: string; params?: unknown[]; rest: string; init?: RequestInit; maxBytes?: number };

// What a reading calls through: the WebSocket session, or REST.
type Source = { api: "websocket" | "rest"; get<T>(c: Call): Promise<T> };

// A refusal where the WebSocket API should have answered too. Something in
// front of TrueNAS turning CtrlCenter away (a proxy's access list, a sign-in
// page) refuses both, and isn't a wrong key: say what it is likelier to be.
const refusedBoth = (status: number) =>
  `Refused with HTTP ${status}, and TrueNAS's WebSocket API didn't answer either. If a proxy is in front of TrueNAS, its access list or sign-in is likely turning CtrlCenter away; otherwise check the API key.`;

async function restCall<T>(
  cfg: TruenasConfig,
  c: Pick<Call, "rest" | "init" | "maxBytes">,
  // Why REST is being asked: the WebSocket API didn't answer at all, as
  // against a plain http address or a single method it lacks.
  noWebSocket = false
): Promise<T> {
  const base = serviceBase(cfg.url);
  const init = c.init ?? {};
  const { res, text } = await serviceRequest(
    `${base}${c.rest}`,
    { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${cfg.apiKey}` } },
    c.maxBytes
  );
  const refused = isPlainHttp(base) ? REVOKED_OVER_HTTP : "Invalid API key";
  throwForStatus(res, noWebSocket ? { 401: refusedBoth(401), 403: refusedBoth(403) } : { 401: refused, 403: refused });
  return parseJson<T>(text);
}

const restSource = (cfg: TruenasConfig, noWebSocket = false): Source => ({
  api: "rest",
  get: (c) => restCall(cfg, c, noWebSocket),
});

// The session's calls. A method this TrueNAS's WebSocket API doesn't have
// is asked of REST instead, as long as REST is there.
const rpcSource = (cfg: TruenasConfig, rpc: RpcSession): Source => ({
  api: "websocket",
  get: <T,>(c: Call) =>
    rpc.call<T>(c.method, c.params ?? []).catch((e: unknown) => {
      if (e instanceof RpcError && e.code === METHOD_NOT_FOUND) return restCall<T>(cfg, c);
      throw e;
    }),
});

// The WebSocket API's address for a TrueNAS at `base`: ws:// beside
// http://, wss:// beside https://, under any path the address has.
export function truenasRpcUrl(base: string): string {
  return `${base.replace(/^http/i, "ws")}/api/current`;
}

// What TrueNAS answers a key it won't sign in: EXPIRED for one past its
// date and for one it has just revoked for arriving without https, which is
// how a proxy in front of TrueNAS that reaches it over plain http costs the
// key; DENIED for a user without API access.
export const KEY_EXPIRED =
  "TrueNAS says the API key is expired or revoked. It revokes a key that reaches it without https, as through a proxy that talks plain http to it: reset the key in TrueNAS.";
const KEY_DENIED = "TrueNAS denies the key's user access to its API";

// Sign the session in with the key: as the key's user when one is set
// (auth.login_ex with API_KEY_PLAIN, as TrueNAS 25.04 and later want), else
// by the key alone (auth.login_with_api_key, which TrueNAS looks the user up
// for and removes in version 28).
async function signIn(rpc: RpcSession, cfg: TruenasConfig): Promise<void> {
  const username = cfg.username?.trim();
  if (username) {
    const r = await rpc.call<{ response_type?: unknown } | null>("auth.login_ex", [
      { mechanism: "API_KEY_PLAIN", username, api_key: cfg.apiKey },
    ]);
    const outcome = r && typeof r === "object" ? r.response_type : undefined;
    if (outcome === "SUCCESS") return;
    if (outcome === "EXPIRED") throw new ServiceError(KEY_EXPIRED);
    if (outcome === "DENIED") throw new ServiceError(KEY_DENIED);
    throw new ServiceError(`Invalid API key, or it isn't ${username}'s`);
  }
  const ok = await rpc.call<unknown>("auth.login_with_api_key", [cfg.apiKey]).catch((e: unknown) => {
    if (e instanceof RpcError && e.code === METHOD_NOT_FOUND) {
      throw new ServiceError("This TrueNAS signs a key in with its user: add the user the key belongs to");
    }
    throw e;
  });
  if (ok !== true) throw new ServiceError("Invalid API key");
}

// Whether the WebSocket API may be asked at `base`. Not over plain http to
// another machine: TrueNAS revokes a key that signs in that way. Loopback is
// a secure transport to TrueNAS, as it is here.
function rpcAllowed(base: string): boolean {
  if (!isPlainHttp(base)) return true;
  const host = new URL(base).hostname;
  return host === "localhost" || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);
}

// Addresses already said, once a process, to be read over REST.
const toldRest = new Set<string>();

// Run a reading against TrueNAS: over a WebSocket session when the address
// has one, signed in and closed after; else over REST. Nothing at the
// address answering as a WebSocket is the only thing that falls back: a
// session that opened and then failed (a refused key, a timeout) fails the
// reading, as a REST error would have. `session` sees the session too, for
// the probe.
async function withTruenas<T>(
  cfg: TruenasConfig,
  read: (src: Source, session?: RpcSession) => Promise<T>
): Promise<T> {
  const base = serviceBase(cfg.url);
  const overRest = async (why: string, noWebSocket: boolean, reason = "") => {
    if (!toldRest.has(base)) {
      toldRest.add(base);
      log.info(`TrueNAS read over REST: ${why}`, { host: hostOf(base), ...(reason ? { reason } : {}) });
    }
    return read(restSource(cfg, noWebSocket));
  };
  if (!rpcAllowed(base)) return overRest("its address is plain http", false);
  let rpc: RpcSession;
  try {
    rpc = await openRpc(truenasRpcUrl(base), { maxBytes: TRUENAS_MAX_BYTES });
  } catch (e) {
    if (!(e instanceof RpcUnavailable)) throw e;
    return overRest("no WebSocket API answered at its address", true, e.reason);
  }
  try {
    await signIn(rpc, cfg);
    return await read(rpcSource(cfg, rpc), rpc);
  } finally {
    rpc.close();
  }
}

// The snapshot's three lists, through either API.
async function readLists(src: Source): Promise<TruenasSnapshot> {
  const [poolsR, appsR, alertsR] = await Promise.allSettled([
    src.get<RawPool[]>({ method: "pool.query", rest: "/api/v2.0/pool" }),
    // Only the fields shown, and no config (it comes only when asked for);
    // over REST, an explicit limit and a raised byte budget, so the whole
    // roster comes back.
    src.get<RawApp[]>({
      method: "app.query",
      params: [[], { select: APP_FIELDS, limit: TRUENAS_APP_CAP }],
      rest: `/api/v2.0/app?limit=${TRUENAS_APP_CAP}`,
      maxBytes: TRUENAS_MAX_BYTES,
    }),
    src.get<RawAlert[]>({ method: "alert.list", rest: "/api/v2.0/alert/list" }),
  ]);
  // Pools failing means the key or host is wrong — surface it. A failed apps or
  // alert list alone (an older SCALE without apps, or a key-scope quirk)
  // shouldn't blank the pools; those sections just come back empty.
  if (poolsR.status === "rejected") throw poolsR.reason;
  // Some other service that speaks JSON read as a TrueNAS with no pools, and
  // nothing wrong (#1489).
  if (!Array.isArray(poolsR.value)) throw notTheService("TrueNAS");
  const unread = [
    ...(appsR.status === "rejected" ? (["apps"] as const) : []),
    ...(alertsR.status === "rejected" ? (["alerts"] as const) : []),
  ];
  return {
    pools: mapTruenasPools(poolsR.value),
    apps: appsR.status === "fulfilled" ? mapTruenasApps(appsR.value) : [],
    alerts: alertsR.status === "fulfilled" ? mapTruenasAlerts(alertsR.value) : [],
    ...(unread.length > 0 ? { unread } : {}),
  };
}

// How long the lists wait for the figures beside them: a TrueNAS slow to ask
// its disks costs a minute of their lines, not the card.
const FIGURES_MS = 3_000;

export function getTruenasSnapshot(cfg: TruenasConfig): Promise<TruenasSnapshot> {
  return withTruenas(cfg, async (src) => {
    const listing = readLists(src);
    const reading = readFigures(src).catch(() => null);
    const lists = await listing;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), FIGURES_MS)));
    const figures = await Promise.race([reading, late]).finally(() => clearTimeout(timer));
    return figures ? { ...lists, figures } : lists;
  });
}

// --- The detail page's extras (#528): the system, each disk with its
// temperature and pool, and each pool's size and last scrub. ---

export type TruenasSystem = {
  version: string;
  hostname: string;
  model: string;
  uptimeSeconds: number | null;
  cores: number | null;
  // Bytes of memory.
  memory: number | null;
  // The 1, 5 and 15 minute load averages.
  load: [number, number, number] | null;
  // Left out where TrueNAS didn't say.
  inUse?: TruenasMemory;
};
export type TruenasDisk = {
  name: string;
  // Its line in the recorded history.
  metric: string;
  model: string;
  size: number | null;
  kind: "HDD" | "SSD" | "";
  pool: string | null;
  // Degrees Celsius, when TrueNAS reported one.
  temperature: number | null;
};
export type TruenasPoolDetail = {
  name: string;
  size: number | null;
  used: number | null;
  // The last scrub or resilver: what ran, how it ended, when and the
  // errors it found; null when the pool hasn't had one.
  scan: { kind: string; state: string; at: number | null; errors: number } | null;
};
export type TruenasDetail = TruenasSnapshot & {
  system: TruenasSystem | null;
  disks: TruenasDisk[];
  poolDetail: TruenasPoolDetail[];
};
export const TRUENAS_DISK_CAP = 48;

type RawSystem = {
  // The NAS's own time.
  datetime?: { $date?: number } | null;
  version?: string;
  hostname?: string;
  model?: string;
  uptime_seconds?: number;
  cores?: number;
  physmem?: number;
  loadavg?: unknown;
};
type RawDisk = { name?: string; identifier?: string; model?: string; size?: number | string; type?: string; pool?: string | null };

const text = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export function mapTruenasSystem(raw: unknown): TruenasSystem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RawSystem;
  const load = Array.isArray(r.loadavg) && r.loadavg.length >= 3 && r.loadavg.slice(0, 3).every((n) => typeof n === "number")
    ? (r.loadavg.slice(0, 3) as [number, number, number])
    : null;
  return {
    version: text(r.version),
    hostname: text(r.hostname),
    model: text(r.model),
    uptimeSeconds: positive(r.uptime_seconds),
    cores: positive(r.cores),
    memory: positive(r.physmem),
    load,
  };
}

// The disk names under a pool's vdev tree: each leaf carries its device.
function poolDisks(topology: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const n = node as { disk?: unknown; children?: unknown };
    if (typeof n.disk === "string" && n.disk) out.push(n.disk);
    if (n.children) walk(n.children);
  };
  if (topology && typeof topology === "object") Object.values(topology).forEach(walk);
  return out;
}

// The scan's end, which TrueNAS gives as { $date: ms } or epoch seconds.
function scanTime(v: unknown): number | null {
  if (v && typeof v === "object" && typeof (v as { $date?: unknown }).$date === "number") return (v as { $date: number }).$date;
  if (typeof v === "number" && v > 0) return v < 1e12 ? v * 1000 : v;
  return null;
}

export function mapTruenasPoolDetail(raw: unknown): TruenasPoolDetail[] {
  const list = Array.isArray(raw) ? (raw as RawPool[]) : [];
  return list.slice(0, TRUENAS_POOL_CAP).map((p, i) => {
    const scan = p.scan && typeof p.scan === "object" && p.scan.function ? p.scan : null;
    return {
      name: p.name?.trim() || `Pool ${i + 1}`,
      size: bytes(p.size),
      used: bytes(p.allocated),
      scan: scan
        ? {
            kind: text(scan.function).toLowerCase(),
            state: text(scan.state).toLowerCase(),
            at: scanTime(scan.end_time),
            errors: typeof scan.errors === "number" && scan.errors > 0 ? scan.errors : 0,
          }
        : null,
    };
  });
}

// The disks, each with its pool (from the pools' vdev trees, else the
// disk's own field) and its temperature, hottest first.
export function mapTruenasDisks(raw: unknown, pools: unknown, temperatures: unknown): TruenasDisk[] {
  const owner = new Map<string, string>();
  for (const p of Array.isArray(pools) ? (pools as RawPool[]) : []) {
    for (const d of poolDisks(p.topology)) if (p.name) owner.set(d, p.name);
  }
  const temps = temperatures && typeof temperatures === "object" ? (temperatures as Record<string, unknown>) : {};
  return (Array.isArray(raw) ? (raw as RawDisk[]) : [])
    .filter((d) => typeof d?.name === "string" && d.name !== "")
    .slice(0, TRUENAS_DISK_CAP)
    .map((d): TruenasDisk => {
      const name = d.name as string;
      const t = temps[name];
      const kind = text(d.type).toUpperCase();
      return {
        name,
        metric: metricOf(d),
        model: text(d.model),
        size: bytes(d.size),
        kind: kind === "HDD" || kind === "SSD" ? kind : "",
        pool: owner.get(name) ?? (text(d.pool) || null),
        temperature: degrees(t),
      };
    })
    .sort((a, b) => (b.temperature ?? -1) - (a.temperature ?? -1) || a.name.localeCompare(b.name));
}

// A disk by what TrueNAS knows it by over a restart (its serial number), or by
// its device where it says no more.
const metricOf = (d: RawDisk) => diskMetric(text(d.identifier, 200) || (d.name as string));
const degrees = (t: unknown): number | null => (typeof t === "number" && Number.isFinite(t) && t > 0 && t < 120 ? Math.round(t) : null);

// --- The figures recorded for the page's charts (#1444) ---

// Each disk's temperature, without waking one that's asleep: this is asked
// every minute, and TrueNAS before 25.10 reads a disk to answer, asleep or
// not, unless it's told to leave a sleeping one be. 25.10 and later keep each
// for five minutes and have no such choice. Where the version isn't known the
// choice is tried first, which a later one refuses as something it doesn't
// know.
const TEMPERATURES = { method: "disk.temperatures", rest: "/api/v2.0/disk/temperatures" };
const posted = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function readTemperatures(src: Source, system: unknown): Promise<unknown> {
  // Over REST in no words at all, every disk's: 25.10 calls the list `name`,
  // those before it `names`, and each refuses the other's.
  const plain: Call = { ...TEMPERATURES, params: [[]], init: posted({}) };
  const [, year, month] = /\b(\d\d)\.(\d{1,2})\b/.exec(text((system as RawSystem | null)?.version)) ?? [];
  const version = year ? Number(year) * 100 + Number(month) : null;
  if (version !== null && version >= 2510) return src.get(plain);
  // TrueNAS CORE and SCALE 22.02 take the choice by itself, those since among
  // others.
  const powermode = "STANDBY";
  const [choice, body] = version !== null && version < 2212 ? [powermode, { powermode }] : [{ powermode }, { options: { powermode } }];
  return src.get({ ...TEMPERATURES, params: [[], choice], init: posted({ names: [], ...body }) }).catch((e: unknown) => {
    if (version === null && e instanceof RpcError && e.code === INVALID_PARAMS) return src.get(plain);
    throw e;
  });
}

// Its memory over the last minute, from the readings TrueNAS keeps for its own
// reports: system.info has only how much there is. As of the NAS's own clock,
// which needn't agree with this one. TrueNAS before 25.04 counts it otherwise,
// and has no such reading here.
function readMemory(src: Source, system: unknown): Promise<unknown> {
  const now = (system as RawSystem | null)?.datetime?.$date;
  if (typeof now !== "number") return Promise.resolve(null);
  const graphs = [{ name: "memory" }, { name: "arcsize" }];
  const query = { start: Math.floor(now / 1000) - 60 };
  return src.get({ method: "reporting.netdata_get_data", params: [graphs, query], rest: "/api/v2.0/reporting/netdata_get_data", init: posted({ graphs, query }) });
}

type RawGraph = { name?: unknown; legend?: unknown; data?: unknown };

// Exported for the unit tests: the two reports' last readings as shares of the
// memory there is, `total`. Null without all three.
export function mapTruenasMemory(raw: unknown, total: number | null): TruenasMemory | null {
  const last = (name: string, column: string): number | null => {
    const graph = (Array.isArray(raw) ? (raw as (RawGraph | null)[]) : []).find((g) => g?.name === name);
    const at = Array.isArray(graph?.legend) ? graph.legend.indexOf(column) : -1;
    if (at < 0 || !Array.isArray(graph?.data)) return null;
    // Oldest first, and a reading not taken yet is 0.
    return graph.data.map((row: unknown) => (Array.isArray(row) ? bytes(row[at]) : null)).findLast((v) => v !== null && v > 0) ?? null;
  };
  const available = last("memory", "available");
  const cache = last("arcsize", "size");
  if (total === null || available === null || cache === null) return null;
  const share = (n: number) => Math.min(1, Math.max(0, n / total));
  return { services: share(total - available - cache), cache: share(cache) };
}

// What the card's reading takes along, each best effort.
async function readFigures(src: Source): Promise<TruenasFigures | null> {
  const quiet = (p: Promise<unknown>) => p.catch(() => null);
  const listing = quiet(src.get({ method: "disk.query", params: [[], { select: ["name", "identifier"], limit: TRUENAS_DISK_CAP }], rest: `/api/v2.0/disk?limit=${TRUENAS_DISK_CAP}` }));
  const raw = await quiet(src.get({ method: "system.info", rest: "/api/v2.0/system/info" }));
  const [disks, temperatures, reports] = await Promise.all([listing, quiet(readTemperatures(src, raw)), quiet(readMemory(src, raw))]);
  const system = mapTruenasSystem(raw);
  const warm = mapTruenasDisks(disks, null, temperatures).filter((d) => d.temperature !== null);
  const figures: TruenasFigures = {
    load: system?.load?.[0] ?? null,
    memory: mapTruenasMemory(reports, system?.memory ?? null),
    temperatures: Object.fromEntries(warm.map((d) => [d.metric, d.temperature as number])),
  };
  return figures.load === null && figures.memory === null && warm.length === 0 ? null : figures;
}

// The detail read: the snapshot, plus the system, disks and each pool's
// scan, each best effort, so one TrueNAS won't answer leaves its part empty.
// One session for all of it.
export function getTruenasDetail(cfg: TruenasConfig): Promise<TruenasDetail> {
  return withTruenas(cfg, async (src) => {
    const quiet = (p: Promise<unknown>) => p.catch(() => null);
    const asking = quiet(src.get({ method: "system.info", rest: "/api/v2.0/system/info" }));
    const [snapshot, raw, pools, disks, temperatures, reports] = await Promise.all([
      readLists(src),
      asking,
      quiet(src.get({ method: "pool.query", rest: "/api/v2.0/pool" })),
      quiet(src.get({ method: "disk.query", params: [[], { limit: TRUENAS_DISK_CAP }], rest: `/api/v2.0/disk?limit=${TRUENAS_DISK_CAP}` })),
      quiet(asking.then((system) => readTemperatures(src, system))),
      quiet(asking.then((system) => readMemory(src, system))),
    ]);
    const system = mapTruenasSystem(raw);
    const inUse = mapTruenasMemory(reports, system?.memory ?? null);
    return {
      ...snapshot,
      system: system && inUse ? { ...system, inUse } : system,
      disks: mapTruenasDisks(disks, pools, temperatures),
      poolDetail: mapTruenasPoolDetail(pools),
    };
  });
}

// Fresh reachability check for the admin's "Test connection" button.
// system.info needs the key and names the version, so success proves both
// the key and that TrueNAS is on the other end. It says when the older REST
// API answered, which TrueNAS 27 no longer has, and — signed in by the key
// alone — whose key it is, for the Key's user field.
export async function probeTruenas(cfg: TruenasConfig): Promise<ProbeResult> {
  return runProbe("truenas", () =>
    withTruenas(cfg, async (src, session) => {
      const info = await src.get<{ version?: unknown } | null>({ method: "system.info", rest: "/api/v2.0/system/info" });
      if (typeof info?.version !== "string") throw notTheService("TrueNAS");
      const version = info.version !== "" ? ` ${info.version}` : "";
      if (src.api === "rest") {
        const why = rpcAllowed(serviceBase(cfg.url))
          ? "no WebSocket API answered at this address"
          : "use the https address, as TrueNAS 27 has none";
        return `TrueNAS${version}, over its older REST API: ${why}`;
      }
      const owner = cfg.username?.trim()
        ? ""
        : await session
            ?.call<{ pw_name?: unknown } | null>("auth.me")
            .then((me) => (typeof me?.pw_name === "string" ? me.pw_name.slice(0, 64) : ""))
            .catch(() => "");
      return `TrueNAS${version}${owner ? `. Set Key's user to ${owner}` : ""}`;
    })
  );
}

// --- Discovery (#542): each app's web portals, published ports, images and
// catalog entry, for the admin's inbox of services found. ---

type RawListing = {
  name?: unknown;
  portals?: unknown;
  metadata?: { title?: unknown; name?: unknown; icon?: unknown } | null;
  active_workloads?: {
    used_ports?: { protocol?: unknown; host_ports?: { host_port?: unknown }[] | null }[] | null;
    images?: unknown;
    container_details?: { image?: unknown }[] | null;
  } | null;
};

const LISTING_FIELDS = ["name", "portals", "metadata", "active_workloads"];
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Exported for the unit tests.
export function mapTruenasListings(raw: unknown): TruenasListing[] {
  const list = Array.isArray(raw) ? (raw as RawListing[]) : [];
  return list.slice(0, TRUENAS_APP_CAP).flatMap((a): TruenasListing[] => {
    const name = str(a?.name, 100);
    if (!name) return [];
    const portals =
      a.portals && typeof a.portals === "object" && !Array.isArray(a.portals)
        ? Object.entries(a.portals as Record<string, unknown>)
            .filter((e): e is [string, string] => typeof e[1] === "string")
            .slice(0, 8)
        : [];
    const w = a.active_workloads;
    const ports = (Array.isArray(w?.used_ports) ? w.used_ports : [])
      .filter((p) => str(p?.protocol).toLowerCase() !== "udp")
      .flatMap((p) => (Array.isArray(p?.host_ports) ? p.host_ports : []))
      .map((h) => (typeof h?.host_port === "number" ? h.host_port : Number(h?.host_port)))
      .filter((n, i, all) => Number.isInteger(n) && n > 0 && n < 65536 && all.indexOf(n) === i);
    const images = [
      ...(Array.isArray(w?.images) ? w.images : []),
      ...(Array.isArray(w?.container_details) ? w.container_details.map((c) => c?.image) : []),
    ]
      .map((i) => str(i))
      .filter((i, n, all) => i && all.indexOf(i) === n)
      .slice(0, 10);
    return [
      {
        name,
        title: str(a.metadata?.title, 80),
        catalog: str(a.metadata?.name, 100),
        icon: str(a.metadata?.icon, 500),
        portals,
        ports,
        images,
      },
    ];
  });
}

// The NAS's own addresses (#665), from each interface's current addresses
// and those configured: a proxy that forwards to the NAS by one of them
// reaches its apps there, whatever name the integration's URL uses. Not
// loopback or link-local, which no other machine reaches it at.
type RawAlias = { type?: unknown; address?: unknown };
type RawInterface = { aliases?: unknown; state?: { aliases?: unknown } | null };
export const TRUENAS_ADDRESS_CAP = 32;

const reachable = (address: string): boolean => {
  const v = isIP(address);
  if (v === 4) return !/^(0|127|169\.254)\./.test(address);
  if (v === 6) return address !== "::" && address !== "::1" && !/^fe[89ab]/.test(address);
  return false;
};

// Exported for the unit tests.
export function mapTruenasAddresses(raw: unknown): string[] {
  const out = new Set<string>();
  for (const i of (Array.isArray(raw) ? (raw as RawInterface[]) : []).slice(0, 64)) {
    for (const aliases of [i?.state?.aliases, i?.aliases]) {
      for (const a of Array.isArray(aliases) ? (aliases as RawAlias[]) : []) {
        const address = str(a?.address, 64).toLowerCase();
        if ((a?.type === "INET" || a?.type === "INET6") && reachable(address)) out.add(address);
      }
    }
  }
  return [...out].slice(0, TRUENAS_ADDRESS_CAP);
}

// The apps as discovery reads them, only the fields it uses (though each
// app's catalog metadata comes whole), and the NAS's own addresses, best
// effort: a key that can't read the network settings still lists the apps.
export function listTruenasApps(cfg: TruenasConfig): Promise<{ apps: TruenasListing[]; addresses: string[] }> {
  return withTruenas(cfg, async (src) => {
    const [apps, interfaces] = await Promise.all([
      src.get<unknown>({
        method: "app.query",
        params: [[], { select: LISTING_FIELDS, limit: TRUENAS_APP_CAP }],
        rest: `/api/v2.0/app?limit=${TRUENAS_APP_CAP}`,
        maxBytes: TRUENAS_MAX_BYTES,
      }),
      src.get<unknown>({ method: "interface.query", rest: "/api/v2.0/interface", maxBytes: TRUENAS_MAX_BYTES }).catch(() => null),
    ]);
    return { apps: mapTruenasListings(apps), addresses: mapTruenasAddresses(interfaces) };
  });
}
