// Typed client for Proxmox VE's REST API (#651), at /api2/json, with an API
// token in the Authorization header (PVEAPIToken=USER@REALM!TOKENID=SECRET).
// Server-side only: calls happen inside admin-gated routes via the monitor
// cache, and the token never reaches the browser. Read-only: nothing here
// starts, stops or changes a guest, a node or a storage.
//
// The card answers "is my cluster well": quorum, the nodes online, the
// guests running, how full each storage is and whether a backup failed in
// the last day. The page adds each guest, each node's version and the tasks that
// failed lately. Every path and property read is in ./proxmox-paths.ts,
// which scripts/check-proxmox-schema.mjs checks against Proxmox VE's
// published API schema: Proxmox VE itself can't run where CtrlCenter is
// built.
//
// Each read is its own request, so a part the token can't read, or a node
// that doesn't answer, leaves the rest. A token that may not see a VM or a
// storage isn't refused: /cluster/resources leaves it out. So an empty list
// is checked against what the token may read (/access/permissions) before
// it's said to be empty.

export { GIVE_AUDITOR, PART_NAMES };
import {
  REDIRECTED_AWAY,
  SERVICE_MAX_BYTES,
  ServiceError,
  insecureHttpsRequest,
  runProbe,
  serviceBase,
  serviceRequest,
  type ProbeResult,
} from "./http";
import { PROXMOX_OLDEST_DOCS, PROXMOX_READS, type ProxmoxReadName } from "./proxmox-paths";

// The oldest major version CtrlCenter is checked against.
const PROXMOX_OLDEST_MAJOR = Number(PROXMOX_OLDEST_DOCS.split(".")[0]);
import { GIVE_AUDITOR, PART_NAMES, proxmoxPartsNotRead } from "./proxmox-health";
import { PROXMOX_BACKUP_ASK_HOURS, PROXMOX_BACKUP_HOURS, PROXMOX_BACKUP_LIMIT, PROXMOX_TASK_DAYS, PROXMOX_TASK_LIMIT, haFailed } from "./proxmox-health";
import { COULDNT_CONNECT } from "../service-errors";
import { readAnswered, readFailed } from "../failure-log";
import { isPlainHttp } from "../urls";

// `username` is the token's ID (user@realm!name), `apiKey` its secret;
// `unset`, the variables they name that aren't set.
export type ProxmoxConfig = { url: string; username: string; apiKey: string; allowInsecureTls?: boolean; unset?: string[] };

// --- What the card and the page read ---

// The cluster as corosync sees it. A node on its own has no cluster: no
// name, and no quorum to lose. Null where the token can't read the
// cluster's status.
export type ProxmoxCluster = {
  name: string | null;
  quorate: boolean | null;
  standalone: boolean | null;
  // The node that answered CtrlCenter.
  local: string | null;
};

export type ProxmoxNode = {
  name: string;
  // Corosync's word where the token may read the cluster's status, else
  // Proxmox VE's status for it; null when neither says.
  online: boolean | null;
  // The share of its CPUs in use, 0..1, as Proxmox VE gives it.
  cpu: number | null;
  cpus: number | null;
  // Bytes.
  mem: number | null;
  maxmem: number | null;
  // Seconds.
  uptime: number | null;
};

export type ProxmoxGuestKind = "qemu" | "lxc";

// A VM or an LXC container. `status` is Proxmox VE's word ("running",
// "stopped"); `ha` the state Proxmox VE's HA manager keeps for it, where it
// manages it ("started", "error", …).
export type ProxmoxGuest = {
  id: string;
  vmid: number;
  kind: ProxmoxGuestKind;
  name: string;
  node: string;
  status: string;
  running: boolean;
  // The share of its CPUs in use, 0..1.
  cpu: number | null;
  cpus: number | null;
  mem: number | null;
  maxmem: number | null;
  uptime: number | null;
  ha: string | null;
};
export type ProxmoxGuestRef = Pick<ProxmoxGuest, "vmid" | "kind" | "name" | "node">;

// The guests counted, templates apart: a template never runs.
export type ProxmoxGuestTotals = {
  running: number;
  total: number;
  vms: number;
  vmsRunning: number;
  containers: number;
  containersRunning: number;
  templates: number;
};

// One storage: a shared one once, however many nodes list it; one of a
// node's own under that node. `key` stays the same while it does.
export type ProxmoxStorage = {
  key: string;
  name: string;
  // The node it's on, null when it's shared.
  node: string | null;
  shared: boolean;
  // Its kind as Proxmox VE names it: dir, zfspool, lvmthin, nfs, pbs, …
  type: string;
  // Proxmox VE's word for it ("available" where it reports its space).
  status: string;
  // Bytes; null where Proxmox VE reports none.
  used: number | null;
  size: number | null;
  usedRatio: number | null;
};

// One backup task (vzdump) that ended in the last PROXMOX_BACKUP_HOURS,
// each on its own: Proxmox VE doesn't say which job it ran for, so none is
// guessed. Its status is Proxmox VE's own words: "OK", "WARNINGS: 2", or
// the error ("job errors"). `key` is "<node>/<when it ended, in UNIX
// seconds>/<UPID>": the node it ran on, when it leaves the window, and the
// task's own id.
export type ProxmoxBackupOutcome = "ok" | "warnings" | "failed";
export type ProxmoxBackup = {
  key: string;
  node: string;
  // The guest it backed up, where it was one alone; a task of several
  // names none.
  vmid: number | null;
  // The guest's name, where it's one Proxmox VE lists.
  guest: string | null;
  // When it started, and when it ended.
  startedAt: number | null;
  at: number | null;
  outcome: ProxmoxBackupOutcome;
  status: string;
};

// A task that ended in an error.
export type ProxmoxTask = {
  upid: string;
  node: string;
  type: string;
  // What it was about: a guest's id, a storage's, or nothing.
  id: string;
  guest: string | null;
  status: string;
  user: string;
  at: number | null;
};

// The parts read apart from the nodes, each of which the token may be
// unable to read.
export type ProxmoxPart = "cluster" | "nodes" | "guests" | "storages";

export type ProxmoxSnapshot = {
  // The version of the node that answered ("9.1.4"), and its release
  // ("9.1"); null where it didn't say.
  version: string | null;
  release: string | null;
  cluster: ProxmoxCluster;
  nodes: ProxmoxNode[];
  guests: ProxmoxGuestTotals;
  // The guests in HA's error state, the first of them.
  haErrors: ProxmoxGuestRef[];
  // Those, then the running ones by the CPU they use, for a board's list
  // (#1232); the first PROXMOX_BUSIEST_CAP.
  busiest?: ProxmoxGuest[];
  storages: ProxmoxStorage[];
  // How many there are, past the ones listed.
  storageCount: number;
  // The backup tasks that ended in the last PROXMOX_BACKUP_HOURS: every
  // one that failed (the first PROXMOX_BACKUP_CAP), then the newest of the
  // rest; and how many there were in all.
  backups: ProxmoxBackup[];
  backupCount: number;
  // When that window began, as it was read.
  backupsFrom: number;
  // When the last backup to end did, of the PROXMOX_BACKUP_ASK_HOURS read;
  // null for none in that time.
  lastBackup?: number | null;
  // How many minutes past a day with no backup the integration's alert waits,
  // while it's on: joined on each read (lib/monitor.ts), so the card says what
  // the alert does.
  noBackupAfter?: number;
  // The nodes not read whole: their answer reached the most asked of one
  // node, or their failures the most kept. There may be more than listed.
  backupsCut?: string[];
  // What couldn't be read this time, so an empty list there isn't news:
  // a part, or one node's backups (`backups:<node>`).
  unread?: string[];
  // Of those, the ones the token may not read, with what it needs.
  refused?: Partial<Record<ProxmoxPart, string>>;
};

export type ProxmoxDetail = ProxmoxSnapshot & {
  // The guests, troubled first, then running, by name; the first
  // PROXMOX_GUEST_CAP of them.
  guestList: ProxmoxGuest[];
  // The tasks other than backups that failed in the last
  // PROXMOX_TASK_DAYS days, newest first, from the nodes that answered.
  failedTasks: ProxmoxTask[];
  // How many there were in all, the first PROXMOX_TASK_CAP listed; at
  // least that where a node listed as many as it was asked for.
  failedTaskCount: number;
  failedTasksCut?: true;
  // Each node's Proxmox VE version, where it answered.
  versions: Record<string, string>;
};

export const PROXMOX_NODE_CAP = 64;
export const PROXMOX_STORAGE_CAP = 200;
export const PROXMOX_GUEST_CAP = 200;
export const PROXMOX_HA_CAP = 20;
export const PROXMOX_BUSIEST_CAP = 8;
// The failed backups kept, and the rest listed beside them.
export const PROXMOX_BACKUP_CAP = 200;
export const PROXMOX_BACKUP_SHOWN = 50;
export const PROXMOX_TASK_CAP = 50;
// /cluster/resources holds every guest and storage: a large cluster's is
// larger than a service's usual answer.
export const PROXMOX_RESOURCES_MAX_BYTES = 16 * 1024 * 1024;

// --- Talking to it ---

const API = "/api2/json";

// What Proxmox VE says to a token it doesn't take (401), in words that
// start as a refused key's do (lib/service-errors.ts), so Connect says it
// was turned down.
export const INVALID_TOKEN = "Invalid token: check its ID and secret, and that it hasn't expired";
export const NO_API = "No Proxmox VE API at this address: use the address its own web page opens at, such as https://192.168.1.10:8006";
export const NOT_API =
  "This address doesn't answer as Proxmox VE's API: check it, and that nothing in front of Proxmox VE asks for a sign-in of its own";
// Proxmox VE serves its web page and API on https alone, at port 8006,
// with a certificate it makes itself unless it's given another.
export const USE_HTTPS =
  "Proxmox VE answers on https, at port 8006: use its https:// address, with Allow self-signed certificate on if it uses the certificate it made itself";
export const REDIRECTED_ELSEWHERE = "This address sends CtrlCenter on to another host: use Proxmox VE's own address, such as https://192.168.1.10:8006";

// What fetch says of a certificate it won't take (lib/check-failure.ts).
const TLS_FAILURES = new Set(["Certificate not trusted", "Certificate expired", "Certificate not valid yet", "Certificate is for another name", "TLS handshake failed"]);
// What plain http meeting an https port comes to.
const NO_PLAIN_ANSWER = new Set([COULDNT_CONNECT, "Connection dropped", "TLS handshake failed"]);

// A part the token may not read (403): what it needs.
export class ProxmoxRefused extends ServiceError {}
const READ_WORDS: Record<ProxmoxReadName, string> = {
  clusterStatus: "the cluster's status",
  nodes: "the nodes",
  resources: "the VMs, containers and storages",
  backups: "a node's backups",
  failedTasks: "a node's tasks",
  version: "Proxmox VE's version",
  nodeVersion: "a node's version",
  permissions: "its own permissions",
};

const refusedPart = (part: ProxmoxPart) => `The token can't read ${PART_NAMES[part]}: ${GIVE_AUDITOR}`;

// A token's ID: user@realm!name, by Proxmox VE's own pattern for one.
export const PROXMOX_TOKEN_ID = /^[^\s:/=]+@[A-Za-z][A-Za-z0-9.\-_]+![A-Za-z][A-Za-z0-9.\-_]+$/;

// The token as it's filled in: its ID beside its secret, or the whole of it
// in the secret's field, as Proxmox VE's header has it
// ("PVEAPIToken=root@pam!ctrlcenter=…") or its own page shows it
// ("root@pam!ctrlcenter=…"), with the ID left blank.
export function proxmoxToken(username: string, apiKey: string): { id: string; secret: string } {
  const key = apiKey.trim().replace(/^PVEAPIToken=/i, "");
  const id = username.trim();
  const at = key.indexOf("=");
  const named = at > 0 && key.slice(0, at).includes("!") ? key.slice(0, at) : "";
  if (named && (!id || id === named)) return { id: named, secret: key.slice(at + 1) };
  return { id, secret: key };
}

// The header's value, or what to fill in instead: nothing is sent with a
// token Proxmox VE couldn't take.
function authorization(cfg: ProxmoxConfig): string {
  const { id, secret } = proxmoxToken(cfg.username, cfg.apiKey);
  // A token read from a variable that isn't set (one a Homepage widget
  // brought in, #651's try-out) is said as that, not as left blank.
  const unset = cfg.unset ?? [];
  if ((!id || !secret) && unset.length > 0) {
    const names = unset.length === 1 ? `The variable ${unset[0]} isn't` : `The variables ${unset.slice(0, -1).join(", ")} and ${unset.at(-1)} aren't`;
    throw new ServiceError(`${names} set: give CtrlCenter's container ${unset.length === 1 ? "it" : "them"}, as the token is read from ${unset.length === 1 ? "it" : "them"}`);
  }
  if (!id) throw new ServiceError("Set the token ID, such as root@pam!ctrlcenter");
  if (!PROXMOX_TOKEN_ID.test(id)) throw new ServiceError("The token ID isn't one Proxmox VE makes: it's the user, ! and the token's name, such as root@pam!ctrlcenter");
  if (!secret) throw new ServiceError("Set the token's secret");
  if (!/^[\x21-\x7e]+$/.test(secret)) throw new ServiceError("The secret isn't one Proxmox VE makes: paste it as it was shown when the token was made");
  return `PVEAPIToken=${id}=${secret}`;
}

// Where a redirect sent the request, in words that say what to change:
// another host is said as one; the same host's other page (a sign-in page,
// a proxy's) as where it went.
export function redirectedTo(base: string, url: string, location: string): string {
  let to: URL;
  try {
    to = new URL(location, url);
  } catch {
    return REDIRECTED_ELSEWHERE;
  }
  if (to.hostname !== new URL(base).hostname) return REDIRECTED_ELSEWHERE;
  if (isPlainHttp(base) && to.protocol === "https:") return USE_HTTPS;
  const where = `${to.protocol}//${to.host}${to.pathname}`;
  return `This address sends CtrlCenter on to ${where.length > 80 ? `${where.slice(0, 79)}…` : where}, not to Proxmox VE's API: if that's a sign-in page or a proxy in front of Proxmox VE, let CtrlCenter past it, or use Proxmox VE's own address`;
}

// A failure to reach Proxmox VE, in words that say what to change where they
// can: an http address can meet a certificate only by being sent on to
// https, and one at port 8006 is talking to an https port. A certificate an
// https address meets can be allowed.
function where(e: unknown, base: string): unknown {
  if (!(e instanceof ServiceError)) return e;
  if (e.message === REDIRECTED_AWAY) return new ServiceError(REDIRECTED_ELSEWHERE);
  const plain = isPlainHttp(base);
  if (TLS_FAILURES.has(e.message) && !plain) {
    return new ServiceError(`${e.message}: Proxmox VE makes its own certificate, so turn on Allow self-signed certificate, or give Proxmox VE one CtrlCenter trusts`);
  }
  if (plain && (TLS_FAILURES.has(e.message) || (NO_PLAIN_ANSWER.has(e.message) && new URL(base).port === "8006"))) {
    return new ServiceError(TLS_FAILURES.has(e.message) ? USE_HTTPS : `${e.message}: ${USE_HTTPS}`);
  }
  return e;
}

// The address as Proxmox VE's own page shows it in the address bar ends in
// its view (https://pve.lan:8006/#v1:0:=node%2Fpve1:4:…): the API's paths
// go after the address, so its fragment and query are left off. A path in
// front of it, a proxy's, stays.
export function proxmoxBase(url: string): string {
  const u = new URL(serviceBase(url));
  u.hash = "";
  u.search = "";
  return u.href.replace(/\/+$/, "");
}

type Get = { node?: string; query?: Record<string, string | number>; maxBytes?: number };

// GET one read, and the answer's `data`. A 403 is a part the token may not
// read; a 401 a token Proxmox VE doesn't take at all.
async function get(cfg: ProxmoxConfig, read: ProxmoxReadName, { node = "", query, maxBytes = SERVICE_MAX_BYTES }: Get = {}): Promise<unknown> {
  const base = proxmoxBase(cfg.url);
  const header = authorization(cfg);
  const path = PROXMOX_READS[read].path.replace("{node}", encodeURIComponent(node));
  const qs = query ? `?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}` : "";
  const url = `${base}${API}${path}${qs}`;
  const init = { method: "GET", headers: { Accept: "application/json", Authorization: header } };
  let answer: { status: number; ok: boolean; text: string; location?: string | null };
  try {
    answer =
      cfg.allowInsecureTls && base.startsWith("https:")
        ? await insecureHttpsRequest(url, init, maxBytes).then((r) => ({ status: r.status, ok: r.ok, text: r.text, location: r.header("location") }))
        : await serviceRequest(url, init, maxBytes).then(({ res, text }) => ({ status: res.status, ok: res.ok, text }));
  } catch (e) {
    throw where(e, base);
  }
  const { status, ok, text, location } = answer;
  // Its own https request doesn't follow a redirect: said as one is.
  if (status >= 300 && status < 400 && location) throw new ServiceError(redirectedTo(base, url, location));
  if (status === 401) throw new ServiceError(INVALID_TOKEN);
  if (status === 403) throw new ProxmoxRefused(`The token can't read ${READ_WORDS[read]}: ${GIVE_AUDITOR}`);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    if (status === 404 || status === 501) throw new ServiceError(NO_API);
    throw new ServiceError(ok ? NOT_API : `HTTP ${status}`);
  }
  if (!ok) {
    // A node that doesn't answer its peers, or a path this Proxmox VE
    // doesn't have, with the reason in the status line: logged, host only.
    readFailed(`proxmox ${read}`, url, new Error(`HTTP ${status}`));
    throw new ServiceError(`HTTP ${status}`);
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || !("data" in body)) throw new ServiceError(NOT_API);
  readAnswered(`proxmox ${read}`, url);
  return (body as { data: unknown }).data;
}

// A read that may fail on its own, as a settled result.
const settle = <T,>(p: Promise<T>): Promise<PromiseSettledResult<T>> =>
  p.then(
    (value): PromiseSettledResult<T> => ({ status: "fulfilled", value }),
    (reason): PromiseSettledResult<T> => ({ status: "rejected", reason })
  );

// Whether the token holds any of `privileges` at `path`, by what Proxmox VE
// says it may do there; null when it wouldn't say.
async function mayRead(cfg: ProxmoxConfig, path: string, privileges: readonly string[]): Promise<boolean | null> {
  try {
    const raw = await get(cfg, "permissions", { query: { path } });
    const held = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[path] : null;
    return !!held && typeof held === "object" && privileges.some((p) => p in held);
  } catch (e) {
    if (e instanceof ServiceError && e.message === INVALID_TOKEN) throw e;
    return null;
  }
}

// What each part needs, where an empty list may be a token that can't see it.
const NEEDS: Record<Exclude<ProxmoxPart, "cluster">, { path: string; privileges: readonly string[] }> = {
  nodes: { path: "/nodes", privileges: ["Sys.Audit"] },
  guests: { path: "/vms", privileges: ["VM.Audit"] },
  storages: { path: "/storage", privileges: ["Datastore.Audit", "Datastore.AllocateSpace"] },
};

// --- Reading what it says ---

// What Proxmox VE wrote, for showing: cut with an ellipsis past `max`, so a
// cut is seen. Keys are read with `rawText`, which never adds one.
const text = (v: unknown, max = 120): string => {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const rawText = (v: unknown, max = 300): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const atLeast0 = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 ? n : null;
};
// Proxmox VE writes its booleans as 1 and 0.
const flag = (v: unknown): boolean | null => (v === true || v === 1 || v === "1" ? true : v === false || v === 0 || v === "0" ? false : null);
// A share of the CPUs, as its schema renders it (fraction_as_percentage).
const fraction = (v: unknown): number | null => {
  const n = atLeast0(v);
  return n === null ? null : Math.min(1, n);
};
// UNIX seconds, as its schema renders them (timestamp).
const timeOf = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 ? n * 1000 : null;
};
const listOf = (raw: unknown): Record<string, unknown>[] =>
  (Array.isArray(raw) ? raw : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");

// Names in the order a person counts: "pve2" before "pve10".
export const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

// Exported for the unit tests: the cluster from /cluster/status, or what
// isn't known of it when that wasn't read.
export function mapProxmoxCluster(raw: unknown): ProxmoxCluster {
  if (!Array.isArray(raw)) return { name: null, quorate: null, standalone: null, local: null };
  const entries = listOf(raw);
  const cluster = entries.find((e) => e.type === "cluster");
  const local = entries.find((e) => e.type === "node" && flag(e.local) === true);
  return {
    name: cluster ? text(cluster.name, 80) || null : null,
    quorate: cluster ? flag(cluster.quorate) : null,
    standalone: !cluster,
    local: local ? text(local.name, 80) || null : null,
  };
}

// Exported for the unit tests: each node, from /nodes, online by
// /cluster/status where that was read. By name, the first
// PROXMOX_NODE_CAP.
export function mapProxmoxNodes(nodesRaw: unknown, statusRaw: unknown): ProxmoxNode[] {
  const corosync = new Map(
    listOf(statusRaw)
      .filter((e) => e.type === "node")
      .map((e) => [rawText(e.name, 80), flag(e.online)] as const)
  );
  const nodes = listOf(nodesRaw)
    .map((n): ProxmoxNode | null => {
      const name = rawText(n.node, 80);
      if (!name) return null;
      const status = rawText(n.status, 20);
      const said = status === "online" ? true : status === "offline" ? false : null;
      return {
        name,
        online: corosync.get(name) ?? said,
        cpu: fraction(n.cpu),
        cpus: atLeast0(n.maxcpu),
        mem: atLeast0(n.mem),
        maxmem: atLeast0(n.maxmem),
        uptime: atLeast0(n.uptime),
      };
    })
    .filter((n): n is ProxmoxNode => n !== null);
  // A node corosync knows that /nodes didn't list is still a node.
  for (const [name, online] of corosync) if (name && !nodes.some((n) => n.name === name)) nodes.push({ name, online, cpu: null, cpus: null, mem: null, maxmem: null, uptime: null });
  return nodes.sort((a, b) => natural(a.name, b.name)).slice(0, PROXMOX_NODE_CAP);
}

// Exported for the unit tests: the VMs and containers /cluster/resources
// lists, templates apart.
export function mapProxmoxGuests(raw: unknown): { guests: ProxmoxGuest[]; templates: number } {
  let templates = 0;
  const guests: ProxmoxGuest[] = [];
  for (const r of listOf(raw)) {
    if (r.type !== "qemu" && r.type !== "lxc") continue;
    const vmid = num(r.vmid);
    if (vmid === null) continue;
    if (flag(r.template) === true) {
      templates++;
      continue;
    }
    const status = rawText(r.status, 40) || "unknown";
    guests.push({
      id: rawText(r.id, 80) || `${r.type}/${vmid}`,
      vmid,
      kind: r.type,
      name: text(r.name, 120) || `${r.type === "qemu" ? "VM" : "CT"} ${vmid}`,
      node: rawText(r.node, 80),
      status,
      running: status === "running",
      cpu: fraction(r.cpu),
      cpus: atLeast0(r.maxcpu),
      mem: atLeast0(r.mem),
      maxmem: atLeast0(r.maxmem),
      uptime: atLeast0(r.uptime),
      ha: rawText(r.hastate, 40) || null,
    });
  }
  return { guests, templates };
}

export function guestTotals(guests: readonly ProxmoxGuest[], templates: number): ProxmoxGuestTotals {
  const vms = guests.filter((g) => g.kind === "qemu");
  const cts = guests.filter((g) => g.kind === "lxc");
  return {
    running: guests.filter((g) => g.running).length,
    total: guests.length,
    vms: vms.length,
    vmsRunning: vms.filter((g) => g.running).length,
    containers: cts.length,
    containersRunning: cts.filter((g) => g.running).length,
    templates,
  };
}

// The guests as the page lists them: those in HA's error state, then the
// running, each by name; the first PROXMOX_GUEST_CAP.
export function sortGuests(guests: readonly ProxmoxGuest[]): ProxmoxGuest[] {
  return [...guests]
    .sort((a, b) => Number(haFailed(b)) - Number(haFailed(a)) || Number(b.running) - Number(a.running) || natural(a.name, b.name) || a.vmid - b.vmid)
    .slice(0, PROXMOX_GUEST_CAP);
}

// The guests a board's list has room for: those in HA's error state, then
// the running ones, the most CPU first. By the whole percent they're shown
// with, and by name within it, so idle ones don't change places at every
// reading and the figures read in order.
export function busiestGuests(guests: readonly ProxmoxGuest[]): ProxmoxGuest[] {
  const load = (g: ProxmoxGuest) => Math.round((g.cpu ?? 0) * 100);
  return guests
    .filter((g) => g.running || haFailed(g))
    .sort((a, b) => Number(haFailed(b)) - Number(haFailed(a)) || load(b) - load(a) || natural(a.name, b.name) || a.vmid - b.vmid)
    .slice(0, PROXMOX_BUSIEST_CAP);
}

// Exported for the unit tests: the storages /cluster/resources lists, a
// shared one once (it's listed under each node that uses it), the fullest
// first. Where Proxmox VE doesn't say a storage is shared, it's taken as
// one node's.
export function mapProxmoxStorages(raw: unknown): { storages: ProxmoxStorage[]; count: number } {
  const byKey = new Map<string, ProxmoxStorage>();
  for (const r of listOf(raw)) {
    if (r.type !== "storage") continue;
    const name = rawText(r.storage, 80);
    const node = rawText(r.node, 80);
    if (!name) continue;
    const shared = flag(r.shared) === true;
    const key = shared ? name : `${name}@${node}`;
    const size = atLeast0(r.maxdisk);
    const used = atLeast0(r.disk);
    const known = size !== null && size > 0 && used !== null;
    const entry: ProxmoxStorage = {
      key,
      name,
      node: shared ? null : node || null,
      shared,
      type: text(r.plugintype, 40),
      status: rawText(r.status, 40) || "unknown",
      used: known ? used : null,
      size: known ? size : null,
      usedRatio: known ? Math.min(1, used / size) : null,
    };
    const had = byKey.get(key);
    // A shared storage's figures from whichever node reports them.
    if (!had || (had.size === null && entry.size !== null)) byKey.set(key, entry);
  }
  const all = [...byKey.values()].sort(
    (a, b) => (b.usedRatio ?? -1) - (a.usedRatio ?? -1) || natural(a.name, b.name) || natural(a.node ?? "", b.node ?? "")
  );
  return { storages: all.slice(0, PROXMOX_STORAGE_CAP), count: all.length };
}

// What a task's status says, as Proxmox VE's own task list reads it
// (proxmox-widget-toolkit's parse_task_status): "OK", "WARNINGS: n", or
// else the error itself. The schema says only that it's a string.
export function taskOutcome(status: string): ProxmoxBackupOutcome | null {
  if (!status) return null;
  if (status === "OK") return "ok";
  if (/^WARNINGS: \d+$/.test(status)) return "warnings";
  return "failed";
}

// Exported for the unit tests: each node's backup tasks that ended since
// `from`, every failure (the first PROXMOX_BACKUP_CAP), then the newest of
// the rest. A task that backed up one guest names it in its id; one of
// several names none. `cut` names the nodes whose failures weren't all
// kept.
export function mapProxmoxBackups(
  byNode: readonly { node: string; tasks: unknown }[],
  names: ReadonlyMap<number, string>,
  from: number
): { backups: ProxmoxBackup[]; cut: string[]; total: number } {
  const all: ProxmoxBackup[] = [];
  for (const { node, tasks } of byNode) {
    for (const t of listOf(tasks)) {
      if (t.type !== "vzdump") continue;
      const upid = rawText(t.upid, 300);
      const status = text(t.status, 200);
      const outcome = taskOutcome(status);
      const startedAt = timeOf(t.starttime);
      const at = timeOf(t.endtime) ?? startedAt;
      if (!upid || !outcome || at === null || at < from) continue;
      const vmid = /^\d+$/.test(rawText(t.id, 20)) ? Number(t.id) : null;
      all.push({
        key: `${node}/${Math.round(at / 1000)}/${upid}`,
        node,
        vmid,
        guest: vmid !== null ? (names.get(vmid) ?? null) : null,
        startedAt,
        at,
        outcome,
        status,
      });
    }
  }
  const newest = (a: ProxmoxBackup, b: ProxmoxBackup) => (b.at ?? 0) - (a.at ?? 0);
  const failed = all.filter((b) => b.outcome === "failed").sort(newest);
  const rest = all.filter((b) => b.outcome !== "failed").sort(newest);
  return {
    backups: [...failed.slice(0, PROXMOX_BACKUP_CAP), ...rest.slice(0, PROXMOX_BACKUP_SHOWN)],
    cut: [...new Set(failed.slice(PROXMOX_BACKUP_CAP).map((b) => b.node))],
    total: all.length,
  };
}

// Exported for the unit tests: when the last of the nodes' backup tasks to
// end did, whatever it came to; null when none has.
export function lastBackupEnded(byNode: readonly { tasks: unknown }[]): number | null {
  const ended = byNode.flatMap(({ tasks }) => listOf(tasks).flatMap((t) => (t.type === "vzdump" && taskOutcome(text(t.status, 200)) ? (timeOf(t.endtime) ?? []) : [])));
  return ended.length > 0 ? Math.max(...ended) : null;
}

// How much longer than a later one a backup may have run: one that began
// before the oldest task a node listed may still have ended this long
// after it did.
export const PROXMOX_BACKUP_SLACK_MS = 12 * 3_600_000;

// Exported for the unit tests: whether a node's answer may have cut into
// the day shown. Only an answer that reached the most asked can have, and
// it leaves out the earliest of the two days asked (Proxmox VE lists a
// node's tasks newest first, as its own task list pages them): only when
// the oldest it holds ended in the day, or near enough before it that one
// left out could have run on into it. A busy node's answer that reaches
// back past that holds the whole day: eleven hourly jobs make 528 tasks in
// two days, and the newest 500 hold all 264 of the last.
export function cutIntoDay(tasks: unknown, from: number): boolean {
  const list = listOf(tasks);
  if (list.length < PROXMOX_BACKUP_LIMIT) return false;
  const oldest = list.reduce<Record<string, unknown> | null>(
    (top, t) => (timeOf(t.starttime) !== null && (top === null || timeOf(t.starttime)! < timeOf(top.starttime)!) ? t : top),
    null
  );
  const edge = oldest ? (timeOf(oldest.endtime) ?? timeOf(oldest.starttime)) : null;
  return edge === null || edge >= from - PROXMOX_BACKUP_SLACK_MS;
}

// Exported for the unit tests: the tasks that ended in an error, newest
// first, but the backups that ended since `from`: those are listed apart,
// so they're left out before the cap. A backup that failed before then is
// here, for information. One that ended with warnings alone isn't one.
export function mapProxmoxTasks(
  byNode: readonly { node: string; tasks: unknown }[],
  names: ReadonlyMap<number, string>,
  from: number,
  cap = PROXMOX_TASK_CAP
): ProxmoxTask[] {
  const out: ProxmoxTask[] = [];
  for (const { node, tasks } of byNode) {
    for (const t of listOf(tasks)) {
      const status = text(t.status, 200);
      if (taskOutcome(status) !== "failed") continue;
      if (t.type === "vzdump" && (timeOf(t.endtime) ?? timeOf(t.starttime) ?? 0) >= from) continue;
      const id = rawText(t.id, 80);
      out.push({
        upid: rawText(t.upid, 300),
        node: rawText(t.node, 80) || node,
        type: rawText(t.type, 40),
        id,
        guest: /^\d+$/.test(id) ? (names.get(Number(id)) ?? null) : null,
        status,
        user: text(t.user, 80),
        at: timeOf(t.endtime) ?? timeOf(t.starttime),
      });
    }
  }
  return out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, cap);
}

// --- The reads ---

type Read = { snapshot: ProxmoxSnapshot; guests: ProxmoxGuest[]; names: Map<number, string>; asked: string[]; backupsFrom: number };

async function readAll(cfg: ProxmoxConfig): Promise<Read> {
  const [statusR, nodesR, resourcesR, versionR] = await Promise.all([
    settle(get(cfg, "clusterStatus")),
    // The nodes must answer: anyone may list them, so a refusal here is
    // the token itself.
    get(cfg, "nodes"),
    settle(get(cfg, "resources", { maxBytes: PROXMOX_RESOURCES_MAX_BYTES })),
    settle(get(cfg, "version")),
  ]);
  const said = versionR.status === "fulfilled" && versionR.value && typeof versionR.value === "object" ? (versionR.value as Record<string, unknown>) : {};
  const cluster = mapProxmoxCluster(statusR.status === "fulfilled" ? statusR.value : null);
  const nodes = mapProxmoxNodes(nodesR, statusR.status === "fulfilled" ? statusR.value : null);
  if (nodes.length === 0) throw new ServiceError(NOT_API);
  const resources = resourcesR.status === "fulfilled" ? resourcesR.value : null;
  const { guests, templates } = mapProxmoxGuests(resources);
  const { storages, count } = mapProxmoxStorages(resources);
  const names = new Map(guests.map((g) => [g.vmid, g.name]));

  // Each node's backup tasks that ended in the last day, from the nodes
  // that may answer: one known to be offline can't. Proxmox VE lists them
  // by when they started, so each is asked for twice the day. A node whose
  // answer reaches the most asked may have more.
  const now = Date.now();
  const backupsFrom = now - PROXMOX_BACKUP_HOURS * 3_600_000;
  const since = Math.floor(now / 1000) - PROXMOX_BACKUP_ASK_HOURS * 3600;
  const asked = nodes.filter((n) => n.online !== false).map((n) => n.name);
  const backupsR = await Promise.all(
    asked.map((node) => settle(get(cfg, "backups", { node, query: { typefilter: "vzdump", since, limit: PROXMOX_BACKUP_LIMIT } })))
  );
  const read = asked.flatMap((node, i) => (backupsR[i].status === "fulfilled" ? [{ node, tasks: backupsR[i].value }] : []));
  const { backups, cut, total: backupCount } = mapProxmoxBackups(read, names, backupsFrom);
  const lastBackup = lastBackupEnded(read);
  const backupsCut = [...new Set([...read.filter((r) => cutIntoDay(r.tasks, backupsFrom)).map((r) => r.node), ...cut])];

  const unread: string[] = [];
  const refused: Partial<Record<ProxmoxPart, string>> = {};
  if (statusR.status === "rejected") {
    unread.push("cluster");
    if (statusR.reason instanceof ProxmoxRefused) refused.cluster = refusedPart("cluster");
    else if (statusR.reason instanceof ServiceError && statusR.reason.message === INVALID_TOKEN) throw statusR.reason;
  }
  if (resourcesR.status === "rejected") {
    if (resourcesR.reason instanceof ServiceError && resourcesR.reason.message === INVALID_TOKEN) throw resourcesR.reason;
    unread.push("guests", "storages");
  }
  for (const [i, node] of asked.entries()) if (backupsR[i].status === "rejected") unread.push(`backups:${node}`);
  // An empty list may be a token that can't see what's there: asked, and
  // said as that rather than as none. No backups at all, or a node online
  // without its figures, ask whether it may read the nodes' tasks.
  const empty: Exclude<ProxmoxPart, "cluster">[] = [
    ...(resources !== null && guests.length + templates === 0 ? (["guests"] as const) : []),
    ...(resources !== null && count === 0 ? (["storages"] as const) : []),
    ...((read.length > 0 && backups.length === 0) || nodes.some((n) => n.online === true && n.cpu === null) ? (["nodes"] as const) : []),
  ];
  const may = await Promise.all(empty.map((part) => mayRead(cfg, NEEDS[part].path, NEEDS[part].privileges)));
  for (const [i, part] of empty.entries()) {
    if (may[i] !== false) continue;
    refused[part] = refusedPart(part);
    unread.push(part);
  }
  const snapshot: ProxmoxSnapshot = {
    version: text(said.version, 40) || null,
    release: text(said.release, 20) || null,
    cluster,
    nodes,
    guests: guestTotals(guests, templates),
    haErrors: guests
      .filter(haFailed)
      .sort((a, b) => natural(a.name, b.name))
      .slice(0, PROXMOX_HA_CAP)
      .map(({ vmid, kind, name, node }) => ({ vmid, kind, name, node })),
    busiest: busiestGuests(guests),
    storages,
    storageCount: count,
    backups,
    backupCount,
    backupsFrom,
    lastBackup,
    ...(backupsCut.length > 0 ? { backupsCut } : {}),
    ...(unread.length > 0 ? { unread } : {}),
    ...(Object.keys(refused).length > 0 ? { refused } : {}),
  };
  return { snapshot, guests, names, asked, backupsFrom };
}

export async function getProxmoxSnapshot(cfg: ProxmoxConfig): Promise<ProxmoxSnapshot> {
  return (await readAll(cfg)).snapshot;
}

// The page's read: the card's, each guest, each node's version and the
// tasks that failed lately, from the nodes that answer.
export async function getProxmoxDetail(cfg: ProxmoxConfig): Promise<ProxmoxDetail> {
  const { snapshot, guests, names, asked, backupsFrom } = await readAll(cfg);
  const since = Math.floor(Date.now() / 1000) - PROXMOX_TASK_DAYS * 86_400;
  const [failedR, versionsR] = await Promise.all([
    Promise.all(asked.map((node) => settle(get(cfg, "failedTasks", { node, query: { errors: 1, since, limit: PROXMOX_TASK_LIMIT } })))),
    Promise.all(asked.map((node) => settle(get(cfg, "nodeVersion", { node })))),
  ]);
  const failed = asked.flatMap((node, i) => (failedR[i].status === "fulfilled" ? [{ node, tasks: failedR[i].value }] : []));
  const versions: Record<string, string> = {};
  for (const [i, node] of asked.entries()) {
    const r = versionsR[i];
    const v = r.status === "fulfilled" && r.value && typeof r.value === "object" ? text((r.value as Record<string, unknown>).version, 40) : "";
    if (v) versions[node] = v;
  }
  const allFailed = mapProxmoxTasks(failed, names, backupsFrom, Infinity);
  return {
    ...snapshot,
    guestList: sortGuests(guests),
    failedTasks: allFailed.slice(0, PROXMOX_TASK_CAP),
    failedTaskCount: allFailed.length,
    // A node that listed as many as it was asked for may have more.
    ...(failed.some((f) => Array.isArray(f.tasks) && f.tasks.length >= PROXMOX_TASK_LIMIT) ? { failedTasksCut: true } : {}),
    versions,
  };
}

// "3 of 3 nodes online": how many of the nodes are, as the card and Test
// connection count them.
export function nodesOnline(nodes: readonly Pick<ProxmoxNode, "online">[]): { online: number; total: number } {
  return { online: nodes.filter((n) => n.online === true).length, total: nodes.length };
}


// "Test connection": the card's own read, so what it counts is what the
// card and the page count, with the version of the node that answered and
// what the token can't read.
export async function probeProxmox(cfg: ProxmoxConfig): Promise<ProbeResult> {
  // What can't be watched, said apart, beside the connection that works.
  let warning = "";
  const result = await runProbe("proxmox", async () => {
    const s = await getProxmoxSnapshot(cfg);
    warning = proxmoxPartsNotRead(s)
      .map((p) => p.says)
      .join(". ");
    const v = s.version ?? "";
    const { online, total } = nodesOnline(s.nodes);
    const c = s.cluster;
    const nodes =
      c.standalone === true
        ? "a single node"
        : `${c.name ? `cluster ${c.name}, ` : ""}${online} of ${total} node${total === 1 ? "" : "s"} online${c.quorate === true ? ", quorate" : c.quorate === false ? ", no quorum" : ""}`;
    const g = s.guests;
    const guests = s.unread?.includes("guests") ? "" : `, ${g.running} of ${g.total} guest${g.total === 1 ? "" : "s"} running`;
    // One older than CtrlCenter is checked against (PROXMOX_OLDEST_DOCS'
    // major) may work, but that isn't known: said, not refused.
    const major = Number(/^(\d+)\./.exec(s.release ?? "")?.[1]);
    const older = Number.isFinite(major) && major < PROXMOX_OLDEST_MAJOR ? `. Proxmox VE ${s.release} is older than ${PROXMOX_OLDEST_MAJOR}.0, the oldest CtrlCenter is checked against: it may work, but isn't checked` : "";
    return `Proxmox VE${v ? ` ${v}` : ""}${c.local ? ` on ${c.local}` : ""}: ${nodes}${guests}${older}`;
  });
  return result.ok && warning ? { ...result, warning } : result;
}
