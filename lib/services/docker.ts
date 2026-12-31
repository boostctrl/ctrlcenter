// Typed client for a Docker host, read through a Docker socket proxy (#650):
// linuxserver/socket-proxy or tecnativa/docker-socket-proxy, which pass on
// the parts of the Docker Engine API their settings allow and answer 403 to
// the rest. Server-side only, like every client.
//
// For a host Portainer doesn't manage: a stack run with plain `docker
// compose`, Dockge or Komodo. Reading takes CONTAINERS=1 on the proxy, and
// that alone: one GET /containers/json?all=1 is the Monitor card, the alert
// and discovery all at once. Start, stop and restart take ALLOW_START,
// ALLOW_STOP and ALLOW_RESTARTS, which LinuxServer's proxy honours with
// POST=0. POST=1 is never asked for: with CONTAINERS=1 it allows POST
// /containers/create, and so a privileged container, root on the host, for
// anything that can reach the proxy. A setting the proxy refuses is named
// in the error, so the admin knows which one to turn on.
//
// The proxy takes no credentials: whoever reaches it can do what it allows.

import {
  ServiceError,
  serviceBase,
  serviceRequest,
  parseJson,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";
import {
  containerHealth,
  mapListedContainers,
  readLogTail,
  type ContainerHealth,
} from "./portainer";
import type { ContainerHost } from "./container-figures";
import { keepRestarting } from "./restarts";
import type { DockerListing } from "../discovery";

export type DockerConfig = { url: string };

export type DockerContainer = {
  // The Docker container id: what start, stop, restart and the log tail
  // address.
  id: string;
  name: string;
  image: string;
  // Its compose project, when it's part of one.
  project: string;
  // Docker's lifecycle state (running, exited, paused, created, restarting,
  // dead) and its status line ("Up 2 hours (healthy)").
  state: string;
  status: string;
  // How it's doing, as the alert reads it (containerHealth), and what it
  // left with when it stopped and Docker said.
  health: ContainerHealth;
  exitCode?: number;
};

// `restarting`: how many keep restarting (#1528), where any do.
export type DockerTotals = { running: number; stopped: number; unhealthy: number; total: number; restarting?: number };

export type DockerSnapshot = {
  // Every container, counted.
  totals: DockerTotals;
  // The containers, by name, as many as DOCKER_CONTAINER_CAP.
  containers: DockerContainer[];
};

export type DockerDetail = DockerSnapshot & {
  // The engine's version, when the proxy passes /version on (it does by
  // default).
  version: string;
};

// A Docker host can run hundreds of containers; the card is a control
// surface, not an inventory. The totals count them all.
export const DOCKER_CONTAINER_CAP = 500;

// What the proxy's 403 means at each path: the setting that would allow it.
export const PROXY_REFUSED = {
  list: "The socket proxy doesn't allow reading containers: set CONTAINERS=1 on it",
  start: "The socket proxy doesn't allow starting containers: set ALLOW_START=1 on it",
  stop: "The socket proxy doesn't allow stopping containers: set ALLOW_STOP=1 on it",
  restart: "The socket proxy doesn't allow restarting containers: set ALLOW_RESTARTS=1 on it",
} as const;

type RawContainer = {
  Id?: string;
  Names?: string[];
  Image?: string;
  State?: string;
  Status?: string;
  Labels?: Record<string, unknown> | null;
};

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.trim().slice(0, n) : "");

// Exported for the unit tests: Docker's container list as the card's rows
// and counts. Stopped is exited, dead or never started (created); paused
// and restarting count in the total only.
export function mapDockerContainers(raw: unknown, restarting: ReadonlySet<string> = new Set()): DockerSnapshot {
  const list = (Array.isArray(raw) ? (raw as RawContainer[]) : []).filter((c) => c && typeof c === "object");
  const all = list.map((c): DockerContainer => {
    const state = clip(c.State, 40);
    const status = clip(c.Status, 120);
    const project = c.Labels && typeof c.Labels === "object" ? clip(c.Labels["com.docker.compose.project"], 80) : "";
    return {
      id: typeof c.Id === "string" ? c.Id : "",
      // Docker names come as ["/my-container"]; drop the leading slash.
      name: (c.Names?.[0] ?? "").replace(/^\//, "").trim().slice(0, 120) || "(unnamed)",
      image: clip(c.Image, 160),
      project,
      state,
      status,
      ...containerHealth(state, status, restarting.has(typeof c.Id === "string" ? c.Id : "")),
    };
  });
  const totals = all.reduce(
    (t, c) => ({
      running: t.running + (c.state === "running" ? 1 : 0),
      stopped: t.stopped + (c.state === "exited" || c.state === "dead" || c.state === "created" ? 1 : 0),
      unhealthy: t.unhealthy + (c.health === "unhealthy" ? 1 : 0),
      total: t.total + 1,
    }),
    { running: 0, stopped: 0, unhealthy: 0, total: 0 }
  );
  const looping = all.filter((c) => c.health === "restarting").length;
  const containers = all.sort((a, b) => a.name.localeCompare(b.name)).slice(0, DOCKER_CONTAINER_CAP);
  return { totals: { ...totals, ...(looping > 0 ? { restarting: looping } : {}) }, containers };
}

// Docker answers an error with {"message": "..."}: a port already taken, a
// mount that's gone. It's the admin's own Docker speaking to the admin, so
// it's passed on, cut short.
function dockerMessage(text: string): string {
  try {
    const m = (JSON.parse(text) as { message?: unknown })?.message;
    return typeof m === "string" ? m.trim().slice(0, 200) : "";
  } catch {
    return "";
  }
}

async function dockerRequest(
  cfg: DockerConfig,
  path: string,
  refused: string,
  init: RequestInit = {}
): Promise<{ status: number; text: string }> {
  const base = serviceBase(cfg.url);
  const { res, text } = await serviceRequest(`${base}${path}`, init);
  if (res.status === 403) throw new ServiceError(refused);
  if (res.status === 404 && path.startsWith("/containers/") && !path.startsWith("/containers/json"))
    throw new ServiceError("No such container: it may have been removed");
  if (!res.ok && res.status !== 304) {
    const said = dockerMessage(text);
    if (said) throw new ServiceError(`Docker said: ${said}`);
    throwForStatus(res);
  }
  return { status: res.status, text };
}

async function listRaw(cfg: DockerConfig): Promise<unknown[]> {
  const { text } = await dockerRequest(cfg, "/containers/json?all=1", PROXY_REFUSED.list);
  const list = parseJson<unknown>(text);
  // Something that answers JSON, but not Docker's list: the wrong address.
  if (!Array.isArray(list)) throw new ServiceError("Not a Docker API: check the address");
  return list;
}

export async function getDockerSnapshot(cfg: DockerConfig): Promise<DockerSnapshot> {
  const list = await listRaw(cfg);
  return mapDockerContainers(list, keepRestarting(serviceBase(cfg.url), list));
}

// The engine's version, best effort: a proxy with VERSION=0 still shows
// the rest.
async function dockerVersion(cfg: DockerConfig): Promise<string> {
  try {
    const { text } = await dockerRequest(cfg, "/version", "");
    const v = (JSON.parse(text) as { Version?: unknown })?.Version;
    return typeof v === "string" ? v.trim().slice(0, 40) : "";
  } catch {
    return "";
  }
}

export async function getDockerDetail(cfg: DockerConfig): Promise<DockerDetail> {
  const [snapshot, version] = await Promise.all([getDockerSnapshot(cfg), dockerVersion(cfg)]);
  return { ...snapshot, version };
}

// "Test connection": the list is what everything else reads, so it's what
// the test reads; the version names what answered.
export async function probeDocker(cfg: DockerConfig): Promise<ProbeResult> {
  return runProbe("docker", async () => {
    const [list, version] = await Promise.all([listRaw(cfg), dockerVersion(cfg)]);
    const n = list.length;
    return `Docker${version ? ` ${version}` : ""}: ${n} container${n === 1 ? "" : "s"}`;
  });
}

// The host as its containers' figures are read (#1445). A proxy passes them on
// with the list, or says 403, which leaves the list without them.
export const dockerFigures = (cfg: DockerConfig, integration: string): ContainerHost => ({
  key: integration,
  get: async (path, timeoutMs) => {
    const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}${path}`, {}, undefined, timeoutMs);
    return { status: res.status, text };
  },
});

// start, stop and restart. Docker answers 204 when done and 304 when the
// container is already that way, both success. The id is checked by the
// route (CONTAINER_ID_PATTERN, #379) and encoded here as well.
async function containerCommand(cfg: DockerConfig, containerId: string, action: "start" | "stop" | "restart"): Promise<void> {
  await dockerRequest(cfg, `/containers/${encodeURIComponent(containerId)}/${action}`, PROXY_REFUSED[action], { method: "POST" });
}

export const startDockerContainer = (cfg: DockerConfig, id: string) => containerCommand(cfg, id, "start");
export const stopDockerContainer = (cfg: DockerConfig, id: string) => containerCommand(cfg, id, "stop");
export const restartDockerContainer = (cfg: DockerConfig, id: string) => containerCommand(cfg, id, "restart");

// A read-only tail of one container's logs, bounded as Portainer's is. The
// proxy passes it on under CONTAINERS=1.
export async function dockerContainerLogs(cfg: DockerConfig, containerId: string): Promise<string> {
  return readLogTail(serviceBase(cfg.url), containerId, {}, { 403: PROXY_REFUSED.list, 404: "No such container: it may have been removed" }, "docker");
}

// --- Discovery: the containers with their labels and published ports.

// Where the host's published ports are reached (#650): the address the
// admin names, else the proxy's own when it's one a browser can use. A
// proxy reached by its container's name on a Docker network
// ("socket-proxy"), or on this machine, has none: its services are offered
// only at an address their labels or a proxy give.
export function dockerPortsHost(portsHost: string | undefined, proxyUrl: string): string {
  const hostname = (v: string): string => {
    try {
      return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`).hostname.replace(/^\[|\]$/g, "");
    } catch {
      return "";
    }
  };
  const named = portsHost?.trim();
  if (named) return hostname(named);
  const h = hostname(proxyUrl.trim()).toLowerCase();
  if (!h || h === "localhost" || /^127\./.test(h) || h === "::1") return "";
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.includes(".")) return h;
  return "";
}

export async function listDockerServices(cfg: DockerConfig): Promise<DockerListing[]> {
  return mapListedContainers(await listRaw(cfg));
}
