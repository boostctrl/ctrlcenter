// Typed client for the Portainer API (#197). Server-side only — calls happen
// inside admin-gated routes via the monitor cache, and the API key never
// reaches the browser. Portainer authenticates with an `X-API-Key` header.
//
// The card answers "are my containers up", across every environment Portainer
// manages — the health signal for the long tail of self-hosted apps that
// expose no useful API of their own. Portainer keeps a periodic snapshot of
// each environment, so the whole picture comes from one /api/endpoints call
// (no per-environment Docker round-trips).

import {
  ServiceError,
  serviceBase,
  serviceRequest,
  serviceFetch,
  parseJson,
  notTheService,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";
import { PORTAINER_CONTAINER_CAP } from "./ids";
import { streamCapped } from "../fetch-body";
import { log, hostOf, errorReason } from "../log";
import { COULDNT_CONNECT, TIMED_OUT } from "../service-errors";
import { failureReason } from "../check-failure";
import { globalSingleton } from "../singleton";
import type { ContainerHost } from "./container-figures";
import { keepRestarting, wereRestarting } from "./restarts";
import type { DockerListing } from "../discovery";

export type PortainerConfig = { url: string; apiKey: string };

export type PortainerEndpoint = {
  // The environment id — what the container drill-down and actions (#203)
  // address (/api/endpoints/{id}/docker/...).
  id: number;
  name: string;
  running: number;
  stopped: number;
  unhealthy: number;
  total: number;
  // How many keep restarting (#1528), where any do.
  restarting?: number;
  // False when Portainer holds no snapshot for the environment (agent down,
  // or a non-Docker environment) — the card greys it instead of showing 0/0.
  hasSnapshot: boolean;
};

export type PortainerSnapshot = {
  endpoints: PortainerEndpoint[];
  totals: { running: number; stopped: number; unhealthy: number; total: number; restarting?: number };
};

export const PORTAINER_ENDPOINT_CAP = 8;

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawEndpoint = {
  Id?: number;
  Name?: string;
  // 1 Docker, 2 a Docker agent, 4 an Edge agent on Docker; the rest are
  // Kubernetes or Azure. Discovery (#542) reads the Docker ones.
  Type?: number;
  // Where Portainer reaches it ("tcp://10.0.0.5:9001", "unix:///…"), and
  // the address its published ports are linked at, when one is set.
  URL?: string;
  PublicURL?: string;
  // Docker environments carry a periodic snapshot with the container tallies.
  Snapshots?: RawDockerSnapshot[];
};
type RawDockerSnapshot = {
  ImageCount?: number;
  VolumeCount?: number;
  StackCount?: number;
  DockerVersion?: string;
  TotalCPU?: number;
  TotalMemory?: number;
  RunningContainerCount?: number;
  StoppedContainerCount?: number;
  HealthyContainerCount?: number;
  UnhealthyContainerCount?: number;
  TotalContainerCount?: number;
};

const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;

// Exported for the unit tests: fold the endpoint list into the snapshot. The
// headline totals count every environment; only the rows shown are capped
// (#469).
export function mapPortainerEndpoints(raw: unknown): PortainerSnapshot {
  const list = Array.isArray(raw) ? (raw as RawEndpoint[]) : [];
  const all = list.map((e, i) => {
    const snap = e.Snapshots?.[0];
    const running = num(snap?.RunningContainerCount);
    const stopped = num(snap?.StoppedContainerCount);
    const unhealthy = num(snap?.UnhealthyContainerCount);
    const total = snap?.TotalContainerCount !== undefined
      ? num(snap.TotalContainerCount)
      : running + stopped;
    return {
      id: typeof e.Id === "number" ? e.Id : 0,
      name: e.Name?.trim() || `Environment ${i + 1}`,
      running,
      stopped,
      unhealthy,
      total,
      hasSnapshot: snap !== undefined,
    };
  });
  const totals = all.reduce(
    (acc, e) => ({
      running: acc.running + e.running,
      stopped: acc.stopped + e.stopped,
      unhealthy: acc.unhealthy + e.unhealthy,
      total: acc.total + e.total,
    }),
    { running: 0, stopped: 0, unhealthy: 0, total: 0 }
  );
  return { endpoints: all.slice(0, PORTAINER_ENDPOINT_CAP), totals };
}

// Portainer rejects a bad API key with 401 or 403; both mean the same thing.
const KEY_ERRORS = { 401: "Invalid API key", 403: "Invalid API key" };

async function portainerJson<T>(cfg: PortainerConfig, path: string, timeoutMs?: number): Promise<T> {
  const base = serviceBase(cfg.url);
  const { res, text } = await serviceRequest(`${base}${path}`, { headers: { "X-API-Key": cfg.apiKey } }, undefined, timeoutMs);
  throwForStatus(res, KEY_ERRORS);
  return parseJson<T>(text);
}

// Its environments, always a list: anything else is some other service that
// speaks JSON, which read as a Portainer with nothing running (#1489).
async function readEndpoints(cfg: PortainerConfig): Promise<RawEndpoint[]> {
  const list = await portainerJson<unknown>(cfg, "/api/endpoints");
  if (!Array.isArray(list)) throw notTheService("Portainer");
  return list;
}

export async function getPortainerSnapshot(
  cfg: PortainerConfig
): Promise<PortainerSnapshot> {
  return withRestarting(cfg, mapPortainerEndpoints(await readEndpoints(cfg)));
}

// An environment's containers as Docker lists them, and those of them that
// keep restarting.
const environmentKey = (cfg: PortainerConfig, endpointId: number) => `${serviceBase(cfg.url)}/${endpointId}`;
async function listRaw(cfg: PortainerConfig, endpointId: number, timeoutMs?: number): Promise<{ list: unknown; restarting: ReadonlySet<string> }> {
  const list = await portainerJson<unknown>(cfg, `/api/endpoints/${endpointId}/docker/containers/json?all=1`, timeoutMs);
  return { list, restarting: keepRestarting(environmentKey(cfg, endpointId), list) };
}

// Portainer counts the running and the stopped, and says nothing of the rest:
// paused, or restarting over and over (#1528). So an environment with any of
// those is asked for its list, one request, which says which it is. Where none
// of them restarts, or the list can't be read, not again until its counts
// change, or for some minutes. One that runs for a while before each restart
// counts as running whenever Portainer looks: it's found once its environment
// is opened, and from then on here too.
const RESTARTS_TIMEOUT_MS = 4_000;
const RESTARTS_AGAIN_MS = 5 * 60_000;
const quiet = globalSingleton<Map<string, { counts: string; at: number }>>("__ctrlcenterPortainerQuiet", () => new Map());
async function withRestarting<T extends PortainerSnapshot>(cfg: PortainerConfig, snapshot: T): Promise<T> {
  const found = new Map<number, number>();
  for (const [key, { at }] of quiet) if (Date.now() - at >= RESTARTS_AGAIN_MS) quiet.delete(key);
  await Promise.all(
    snapshot.endpoints.map(async (e) => {
      const key = environmentKey(cfg, e.id);
      if (!e.hasSnapshot || e.id <= 0 || (e.total <= e.running + e.stopped && !wereRestarting(key))) return;
      const counts = `${e.running}/${e.stopped}/${e.unhealthy}/${e.total}`;
      const had = quiet.get(key);
      if (!wereRestarting(key) && had?.counts === counts) return;
      const read = await listRaw(cfg, e.id, RESTARTS_TIMEOUT_MS).catch(() => null);
      if (read && (read.restarting.size > 0 || (Array.isArray(read.list) && read.list.some((c: RawContainer | null) => c?.State === "restarting")))) quiet.delete(key);
      else quiet.set(key, { counts, at: Date.now() });
      if (read && read.restarting.size > 0) found.set(e.id, read.restarting.size);
    })
  );
  if (found.size === 0) return snapshot;
  const restarting = [...found.values()].reduce((sum, n) => sum + n, 0);
  return {
    ...snapshot,
    endpoints: snapshot.endpoints.map((e) => (found.has(e.id) ? { ...e, restarting: found.get(e.id) } : e)),
    totals: { ...snapshot.totals, restarting },
  };
}

// --- The detail page's extras (#529): each environment's images,
// volumes, stacks and engine, and the stacks themselves. ---

export type PortainerResources = {
  endpointId: number;
  images: number;
  volumes: number;
  stacks: number;
  dockerVersion: string;
  cpus: number;
  // Bytes of memory.
  memory: number;
};
export type PortainerStack = {
  name: string;
  environment: string;
  kind: "Compose" | "Swarm" | "Kubernetes" | "";
  active: boolean;
};
export type PortainerDetail = PortainerSnapshot & {
  resources: PortainerResources[];
  stacks: PortainerStack[];
};
export const PORTAINER_STACK_CAP = 40;

type RawStack = { Name?: string; Type?: number; EndpointId?: number; Status?: number };
const STACK_KIND: Record<number, PortainerStack["kind"]> = { 1: "Swarm", 2: "Compose", 3: "Kubernetes" };

// Exported for the unit tests: the resources from each environment's
// snapshot, and the stacks named by their environment, active first.
export function mapPortainerDetail(endpointsRaw: unknown, stacksRaw: unknown): PortainerDetail {
  const list = Array.isArray(endpointsRaw) ? (endpointsRaw as RawEndpoint[]) : [];
  const names = new Map(list.map((e, i) => [e.Id, e.Name?.trim() || `Environment ${i + 1}`]));
  const resources = list.flatMap((e): PortainerResources[] => {
    const snap = e.Snapshots?.[0];
    if (!snap || typeof e.Id !== "number") return [];
    return [
      {
        endpointId: e.Id,
        images: num(snap.ImageCount),
        volumes: num(snap.VolumeCount),
        stacks: num(snap.StackCount),
        dockerVersion: typeof snap.DockerVersion === "string" ? snap.DockerVersion.slice(0, 40) : "",
        cpus: num(snap.TotalCPU),
        memory: typeof snap.TotalMemory === "number" && snap.TotalMemory > 0 ? snap.TotalMemory : 0,
      },
    ];
  });
  const stacks = (Array.isArray(stacksRaw) ? (stacksRaw as RawStack[]) : [])
    .filter((st) => typeof st?.Name === "string" && st.Name !== "")
    .map((st) => ({
      name: (st.Name as string).slice(0, 80),
      environment: (typeof st.EndpointId === "number" && names.get(st.EndpointId)) || "",
      kind: STACK_KIND[st.Type ?? 0] ?? "",
      active: st.Status !== 2,
    }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
    .slice(0, PORTAINER_STACK_CAP);
  return { ...mapPortainerEndpoints(list), resources, stacks };
}

export async function getPortainerDetail(cfg: PortainerConfig): Promise<PortainerDetail> {
  const [endpoints, stacks] = await Promise.all([
    readEndpoints(cfg),
    // Best effort: a key that can't list stacks still shows the rest.
    portainerJson<unknown>(cfg, "/api/stacks").catch(() => null),
  ]);
  return withRestarting(cfg, mapPortainerDetail(endpoints, stacks));
}

// Fresh reachability check for the admin's "Test connection" button. The
// /api/endpoints endpoint is key-gated, so a 200 proves the key; the count
// names what answered.
export async function probePortainer(
  cfg: PortainerConfig
): Promise<ProbeResult> {
  return runProbe("portainer", async () => {
    const list = await readEndpoints(cfg);
    const n = list.length;
    return `Portainer — ${n} environment${n === 1 ? "" : "s"}`;
  });
}

// --- Container drill-down + actions (#203) ---
//
// The snapshot is environment-level (container tallies) — deliberately, so the
// 30s poll stays cheap. Acting on a container needs its id, so the card fetches
// one environment's container list on demand through the endpoints below, all
// admin-gated and behind the allowActions opt-in (lib/services/guard.ts).

export type PortainerContainer = {
  // The Docker container id — what start/stop/restart and the log tail target.
  id: string;
  name: string;
  // Docker's lifecycle state: running | exited | paused | created | restarting.
  state: string;
  // Human status line ("Up 2 hours", "Exited (0) 5 minutes ago").
  status: string;
  // How it's doing, as the alert reads it.
  health: ContainerHealth;
};

// The shape a container id from the browser must have before it goes into a
// Docker API path (#379): the 64-hex id the container list returns, or the
// 12-hex short form. Docker would also take a name or any unique prefix, but
// the card only ever sends the list's own id, and a free-form string here is a
// path: "x/../../volumes/prune?" turned a start into a volume prune, and the
// log tail into a GET proxy for the rest of the Docker API.
export const CONTAINER_ID_PATTERN = /^(?:[0-9a-f]{12}|[0-9a-f]{64})$/;


// How much log tail to pull and how much to keep. `tail` bounds the line
// count at the source, not the bytes: a container writing enormous lines can
// answer with far more than the window, so the body is demuxed as it streams
// and only the last PORTAINER_LOG_MAX_BYTES of text are held (#427) — memory
// stays flat whatever the container writes, and a huge tail still shows its
// end. The window bounds what is held, not what is read, so the read itself
// has a hard cap too: PORTAINER_LOG_READ_MAX_BYTES on the raw bytes pulled,
// past which the tail is refused as "Response too large" like any oversized
// service response. Without it a body that never ends (a proxy that ignores
// `tail`, or streams as if `follow=1`) would hold the request, pulling bytes
// the whole time, until the service timeout cut it off. 32 MiB is eight times
// the service body cap and over a hundred times the window; a 200-line tail
// past it averages 160 KiB a line.
export const PORTAINER_LOG_TAIL = 200;
export const PORTAINER_LOG_MAX_BYTES = 256 * 1024;
export const PORTAINER_LOG_READ_MAX_BYTES = 32 * 1024 * 1024;

type RawContainer = {
  Id?: string;
  Names?: string[];
  State?: string;
  Status?: string;
};

// Exported for the unit tests: fold Docker's container list into the card
// rows, by name.
export function mapContainers(raw: unknown, restarting: ReadonlySet<string> = new Set()): PortainerContainer[] {
  const list = Array.isArray(raw) ? (raw as RawContainer[]) : [];
  return list
    .map((c) => {
      const state = typeof c.State === "string" ? c.State : "";
      const status = typeof c.Status === "string" ? c.Status : "";
      return {
        id: typeof c.Id === "string" ? c.Id : "",
        // Docker names come as ["/my-container"]; drop the leading slash.
        name: (c.Names?.[0] ?? "").replace(/^\//, "").trim() || "(unnamed)",
        state,
        status,
        health: containerHealth(state, status, restarting.has(c.Id ?? "")).health,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, PORTAINER_CONTAINER_CAP);
}

// One environment's containers, via Portainer's Docker API proxy.
export async function listContainers(
  cfg: PortainerConfig,
  endpointId: number
): Promise<PortainerContainer[]> {
  const { list, restarting } = await listRaw(cfg, endpointId);
  return mapContainers(list, restarting);
}

// One environment as its containers' figures are read (#1445).
export const portainerFigures = (cfg: PortainerConfig, integration: string, endpointId: number): ContainerHost => ({
  key: `${integration}/${endpointId}`,
  get: async (path, timeoutMs) => {
    const { res, text } = await serviceRequest(
      `${serviceBase(cfg.url)}/api/endpoints/${endpointId}/docker${path}`,
      { headers: { "X-API-Key": cfg.apiKey } },
      undefined,
      timeoutMs
    );
    return { status: res.status, text };
  },
});

// A container as the health alert reads it (#540): running and well,
// stopped by something going wrong, failing its health check, restarting over
// and over (#1528: lib/services/restarts.ts), or anything else, which is
// neither: paused, created, restarting this once, and one that left with exit
// code 0. That last is a job that finished or a service stopped cleanly, and a
// nightly backup container mustn't raise an alert a night.
export type ContainerHealth = "ok" | "stopped" | "unhealthy" | "restarting" | "other";
export type ContainerState = {
  name: string;
  // Docker's own line for it.
  status: string;
  health: ContainerHealth;
  // What it left with, when it stopped and Docker said.
  exitCode?: number;
};

// A big host's whole list, bounded all the same.
export const PORTAINER_STATE_CAP = 1000;

// How a container is doing, from its state and status line in Docker's
// list, which carries a failing health check and an exit code only in the
// status line: "Up 2 hours (unhealthy)", "Exited (137) 4 minutes ago".
// Shared with the Docker integration (#650), which reads the same list.
export function containerHealth(state: string, status: string, restarting = false): Omit<ContainerState, "name" | "status"> {
  if (restarting) {
    const code = /^Restarting \((-?\d+)\)/.exec(status)?.[1];
    return { health: "restarting", ...(code === undefined ? {} : { exitCode: Number(code) }) };
  }
  if (state === "running") return { health: /\(unhealthy\)/i.test(status) ? "unhealthy" : "ok" };
  if (state === "dead") return { health: "stopped" };
  if (state === "exited") {
    const code = /^Exited \((-?\d+)\)/.exec(status)?.[1];
    // With no code to go by, a stopped container is taken at its word.
    if (code === undefined) return { health: "stopped" };
    const exitCode = Number(code);
    return { health: exitCode === 0 ? "other" : "stopped", exitCode };
  }
  return { health: "other" };
}

// Exported for the unit tests.
export function mapContainerStates(raw: unknown, restarting: ReadonlySet<string> = new Set()): ContainerState[] {
  const list = Array.isArray(raw) ? (raw as RawContainer[]) : [];
  return list.slice(0, PORTAINER_STATE_CAP).flatMap((c): ContainerState[] => {
    if (!c || typeof c !== "object") return [];
    const name = (c.Names?.[0] ?? "").replace(/^\//, "").trim();
    if (!name) return [];
    const state = typeof c.State === "string" ? c.State : "";
    const status = typeof c.Status === "string" ? c.Status : "";
    return [{ name, status, ...containerHealth(state, status, restarting.has(c.Id ?? "")) }];
  });
}

// One environment's containers with how each is doing: read by the health
// alert when that environment's counts change, not on a schedule.
export async function listContainerStates(cfg: PortainerConfig, endpointId: number): Promise<ContainerState[]> {
  const { list, restarting } = await listRaw(cfg, endpointId);
  return mapContainerStates(list, restarting);
}

// start / stop / restart, proxied to Docker. Docker answers 204 on success and
// 304 when the container is already in the target state (start an already-up
// container) — both are success. 401/403 surface as an invalid key. The id is
// encoded as well as checked by the routes (CONTAINER_ID_PATTERN, #379), so a
// "/" or "?" in it can't reshape the request even if a caller skips the check.
async function containerCommand(
  cfg: PortainerConfig,
  endpointId: number,
  containerId: string,
  action: "start" | "stop" | "restart"
): Promise<void> {
  const base = serviceBase(cfg.url);
  const id = encodeURIComponent(containerId);
  const { res } = await serviceRequest(
    `${base}/api/endpoints/${endpointId}/docker/containers/${id}/${action}`,
    { method: "POST", headers: { "X-API-Key": cfg.apiKey } }
  );
  if (res.status !== 304) throwForStatus(res, KEY_ERRORS);
}

export function startContainer(cfg: PortainerConfig, endpointId: number, id: string) {
  return containerCommand(cfg, endpointId, id, "start");
}
export function stopContainer(cfg: PortainerConfig, endpointId: number, id: string) {
  return containerCommand(cfg, endpointId, id, "stop");
}
export function restartContainer(cfg: PortainerConfig, endpointId: number, id: string) {
  return containerCommand(cfg, endpointId, id, "restart");
}

// Docker multiplexes a non-TTY container's logs: each chunk is framed with an
// 8-byte header [stream(1), 0, 0, 0, size(4, big-endian)]. This walks the
// frames as the body streams in — a frame, or its header, can straddle two
// chunks — and keeps the last `windowBytes` of their payloads in a ring
// buffer, so what is held is the window plus the chunk in hand whatever the
// body's size (#427). The window applies to the demuxed text, never to the
// raw bytes: cutting those would land mid-frame, and a misaligned header
// would bail to raw with stray header bytes at line starts (#218). A TTY
// container streams raw text with no frames, so a header that isn't a valid
// frame (stream byte > 2 or the reserved bytes non-zero) means the rest is
// raw and goes into the window verbatim. Exported for testing.
export class DockerLogTail {
  private readonly ring: Buffer;
  // Next write offset into the ring, and how much of the ring holds text.
  private pos = 0;
  private filled = 0;
  // Whether text has fallen out of the window (the start may then be
  // mid-character).
  private dropped = false;
  private raw = false;
  // The header of the frame being started, as much of it as has arrived.
  private readonly header = Buffer.alloc(8);
  private headerLen = 0;
  // Payload bytes still to come for the current frame.
  private remaining = 0;

  constructor(private readonly windowBytes: number = PORTAINER_LOG_MAX_BYTES) {
    this.ring = Buffer.allocUnsafe(windowBytes);
  }

  push(chunk: Uint8Array): void {
    let i = 0;
    while (i < chunk.length) {
      if (this.raw) {
        this.keep(chunk.subarray(i));
        return;
      }
      if (this.remaining > 0) {
        const n = Math.min(this.remaining, chunk.length - i);
        this.keep(chunk.subarray(i, i + n));
        i += n;
        this.remaining -= n;
        continue;
      }
      // At a frame boundary: gather the header, which may arrive in pieces.
      const take = Math.min(8 - this.headerLen, chunk.length - i);
      this.header.set(chunk.subarray(i, i + take), this.headerLen);
      this.headerLen += take;
      i += take;
      if (this.headerLen < 8) return;
      this.headerLen = 0;
      const h = this.header;
      if (h[0] > 2 || h[1] !== 0 || h[2] !== 0 || h[3] !== 0) {
        // Not framed (a TTY container, or unexpected data) — the rest is raw,
        // these eight bytes included.
        this.raw = true;
        this.keep(h);
        continue;
      }
      this.remaining = h.readUInt32BE(4);
    }
  }

  // The window's text, once the body has ended. A header cut short by the
  // end is raw tail and kept; a frame cut short just ends early.
  text(): string {
    if (this.headerLen > 0) {
      this.keep(this.header.subarray(0, this.headerLen));
      this.headerLen = 0;
    }
    let out =
      this.filled < this.windowBytes
        ? this.ring.subarray(0, this.filled)
        : Buffer.concat([this.ring.subarray(this.pos), this.ring.subarray(0, this.pos)]);
    // Dropping text can cut a multi-byte character; skip what's left of it
    // (its continuation bytes) so the text starts whole, not with U+FFFD.
    if (this.dropped) {
      let skip = 0;
      while (skip < out.length && skip < 3 && (out[skip] & 0xc0) === 0x80) skip++;
      out = out.subarray(skip);
    }
    return out.toString("utf8");
  }

  // Append text to the ring, letting the oldest fall out past the window.
  private keep(p: Uint8Array): void {
    const w = this.windowBytes;
    if (p.length >= w) {
      this.ring.set(p.subarray(p.length - w));
      if (this.filled > 0 || p.length > w) this.dropped = true;
      this.pos = 0;
      this.filled = w;
      return;
    }
    const first = Math.min(p.length, w - this.pos);
    this.ring.set(p.subarray(0, first), this.pos);
    if (first < p.length) this.ring.set(p.subarray(first), 0);
    this.pos = (this.pos + p.length) % w;
    if (this.filled + p.length > w) this.dropped = true;
    this.filled = Math.min(w, this.filled + p.length);
  }
}

// A read-only tail of one container's logs. Reads raw bytes (not the utf8 text
// serviceRequest yields) so the multiplexed frame headers survive to be
// demuxed, under the same timeout as every service read (serviceFetch's
// signal covers the body), and bounded as PORTAINER_LOG_READ_MAX_BYTES
// describes. No exec, no console — logs only. The id is encoded for the same
// reason as containerCommand's (#379).
export async function containerLogs(
  cfg: PortainerConfig,
  endpointId: number,
  containerId: string
): Promise<string> {
  const base = serviceBase(cfg.url);
  return readLogTail(
    `${base}/api/endpoints/${endpointId}/docker`,
    containerId,
    { "X-API-Key": cfg.apiKey },
    KEY_ERRORS,
    "portainer"
  );
}

// The tail itself, from a Docker Engine API at `engine` (Portainer's proxy
// to one environment, or a socket proxy, #650), with the headers and the
// status messages its caller's service needs.
export async function readLogTail(
  engine: string,
  containerId: string,
  headers: Record<string, string>,
  messages: Readonly<Record<number, string>>,
  service: string
): Promise<string> {
  const id = encodeURIComponent(containerId);
  const url = `${engine}/containers/${id}/logs?stdout=1&stderr=1&timestamps=0&tail=${PORTAINER_LOG_TAIL}`;
  try {
    const res = await serviceFetch(url, { headers });
    throwForStatus(res, messages);
    // Demux the body as it streams, keeping the last PORTAINER_LOG_MAX_BYTES
    // of text (#427). Under #402 the whole body was read first, under the
    // service body cap, so a tail past 4 MB was refused outright where it
    // used to show its end; now only the window is ever held.
    const tail = new DockerLogTail(PORTAINER_LOG_MAX_BYTES);
    const complete = await streamCapped(
      res,
      PORTAINER_LOG_READ_MAX_BYTES,
      (chunk) => tail.push(chunk),
      { trustContentLength: false }
    );
    if (!complete) throw new ServiceError("Response too large");
    return tail.text();
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    log.warn(`${service} logs fetch error`, {
      host: hostOf(engine),
      reason: errorReason(e),
    });
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new ServiceError(aborted ? TIMED_OUT : (failureReason(e) ?? COULDNT_CONNECT));
  }
}

// --- Discovery (#542): every Docker environment's containers, with their
// labels and published ports, for the admin's inbox of services found. The
// labels stay on the server: discovery hands on only what it makes of them.

export type PortainerEnvironmentListing = {
  id: number;
  name: string;
  // The address the environment's published ports are reached at.
  host: string;
  containers: DockerListing[];
};

type RawListedContainer = {
  Names?: string[];
  Image?: string;
  Labels?: Record<string, unknown> | null;
  Ports?: { PublicPort?: number; PrivatePort?: number; Type?: string }[] | null;
};

const DOCKER_TYPES = new Set([1, 2, 4]);

// The environment's host for its published ports: its public address when
// Portainer has one, else the address Portainer reaches an agent at, else
// Portainer's own (for the Docker it runs beside, on a socket). An Edge
// agent's (type 4) dials in from a machine Portainer has no address for, so
// without a public address it has none (#658): its services are offered
// only at an address their labels or a proxy give.
const EDGE_AGENT = 4;
export function environmentHost(e: Pick<RawEndpoint, "URL" | "PublicURL" | "Type">, portainerUrl: string): string {
  const hostname = (v: string): string => {
    try {
      return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`).hostname;
    } catch {
      return "";
    }
  };
  const pub = e.PublicURL?.trim();
  if (pub) return hostname(pub);
  const url = e.URL?.trim() ?? "";
  if (/^tcp:\/\//i.test(url)) return hostname(url.replace(/^tcp:/i, "http:"));
  if (e.Type === EDGE_AGENT) return "";
  return hostname(portainerUrl);
}

// Exported for the unit tests.
export function mapListedContainers(raw: unknown): DockerListing[] {
  const list = Array.isArray(raw) ? (raw as RawListedContainer[]) : [];
  return list.slice(0, PORTAINER_STATE_CAP).flatMap((c): DockerListing[] => {
    const name = (c?.Names?.[0] ?? "").replace(/^\//, "").trim();
    if (!name) return [];
    const labels: Record<string, string> = {};
    if (c.Labels && typeof c.Labels === "object") {
      for (const [k, v] of Object.entries(c.Labels)) if (typeof v === "string") labels[k] = v;
    }
    const ports = (Array.isArray(c.Ports) ? c.Ports : []).map((p) => ({
      public: typeof p?.PublicPort === "number" ? p.PublicPort : 0,
      private: typeof p?.PrivatePort === "number" ? p.PrivatePort : 0,
      type: typeof p?.Type === "string" ? p.Type : "",
    }));
    return [{ name, image: typeof c.Image === "string" ? c.Image : "", labels, ports }];
  });
}

// Each Docker environment's containers, best effort: one that doesn't
// answer is left out rather than failing the rest.
export async function listPortainerServices(cfg: PortainerConfig): Promise<PortainerEnvironmentListing[]> {
  const endpoints = await readEndpoints(cfg);
  const docker = endpoints
    .filter((e) => typeof e.Id === "number" && (e.Type === undefined || DOCKER_TYPES.has(e.Type)) && (e.Snapshots?.length ?? 0) > 0)
    .slice(0, PORTAINER_ENDPOINT_CAP);
  const read = await Promise.allSettled(
    docker.map((e) => portainerJson<unknown>(cfg, `/api/endpoints/${e.Id}/docker/containers/json?all=1`))
  );
  // Not one environment's containers read (a key without Docker access):
  // that's the source failing, not a Portainer with nothing on it (#658).
  const failed = read.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed && read.every((r) => r.status === "rejected")) throw failed.reason;
  return docker.flatMap((e, i): PortainerEnvironmentListing[] => {
    const r = read[i];
    if (r.status === "rejected") return [];
    return [
      {
        id: e.Id as number,
        name: e.Name?.trim() || `Environment ${i + 1}`,
        host: environmentHost(e, cfg.url),
        containers: mapListedContainers(r.value),
      },
    ];
  });
}
