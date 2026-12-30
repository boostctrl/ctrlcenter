// Reading the admin's servers for services to add (#542): each TrueNAS's app
// list, each Portainer's Docker environments and each Docker host read
// through a socket proxy (#650), made into FoundServices
// (lib/discovery.ts), and the ones the admin ignored, kept in
// `discovery.json` beside config.yaml as alert-state.json is. Read in the
// background too (#663), so the Overview and the sidebar can count what's
// new without anyone opening the Apps page. Server-side only: the
// credentials, and the labels the services are read from, stay here.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Config, Integration } from "./schema";
import { SERVICE_META } from "./services/ids";
import { isServiceConfigured } from "./services/registry";
import { resolveIntegration } from "./services/resolve";
import { ServiceError, serviceBase } from "./services/http";
import { listTruenasApps } from "./services/truenas";
import { listPortainerServices } from "./services/portainer";
import { dockerPortsHost, listDockerServices } from "./services/docker";
import { expandEnvRefs } from "./secrets";
import { listNpmProxyHosts } from "./services/npm";
import { getCdnIconMetadata, iconNames, type IconNames } from "./icon-cache";
import { REFUSED_ICONS } from "./icon-facts";
import { writeFileAtomic } from "./config/files";
import { readConfigInternal } from "./config";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import {
  behindProxy,
  foundFromContainer,
  foundFromRoute,
  foundFromTruenasApp,
  iconIndexOf,
  inboxOf,
  mergeFound,
  routeAddress,
  type ProxyRoute,
  type DiscoverySource,
  type DockerListing,
  type DockerPlace,
  type FoundService,
  type IconIndex,
} from "./discovery";

export type Discovery = { found: FoundService[]; sources: DiscoverySource[] };

// A reading is kept this long: the Apps page asks on each visit, and the
// servers' lists change on the scale of days. "Look again" reads afresh.
const FRESH_MS = 60_000;
// In the background (#663): often enough that a service added on a Monday
// morning is counted by lunch, seldom enough that nobody's server notices.
const BACKGROUND_MS = 30 * 60_000;
const FIRST_DELAY_MS = 60_000;
const FILE_NAME = "discovery.json";
const FILE_VERSION = 1;
export const MAX_IGNORED = 500;

type State = {
  reading: { fingerprint: string; at: number; result: Promise<Discovery> } | null;
  // The last reading that came back, kept past FRESH_MS for the counts.
  last: { fingerprint: string; at: number; discovery: Discovery } | null;
  icons: { source: string; selfhst: IconNames | null; index: IconIndex } | null;
  ignored: Set<string> | null;
  writing: Promise<unknown>;
  started: boolean;
};
const state = globalSingleton<State>("__ctrlcenterDiscovery", () => ({
  reading: null,
  last: null,
  icons: null,
  ignored: null,
  writing: Promise.resolve(),
  started: false,
}));

const SOURCE_TYPES = ["truenas", "portainer", "docker", "npm"] as const;
type SourceType = (typeof SOURCE_TYPES)[number];
const isSource = (i: Integration): i is Integration & { type: SourceType } =>
  (SOURCE_TYPES as readonly string[]).includes(i.type) && isServiceConfigured(i);

export const sourcesOf = (config: Pick<Config, "integrations">) => config.integrations.filter(isSource);

const nameOf = (i: Integration) => i.name.trim() || SERVICE_META[i.type].label;

// The icon sets' names, from dashboard-icons' metadata and the others' lists
// (#1418), put together once a refresh. An import matches its icons by them
// too (#544).
export async function iconSetIndex(): Promise<IconIndex | null> {
  const [text, selfhst, mdi] = await Promise.all([getCdnIconMetadata().catch(() => null), iconNames("selfhst"), iconNames("mdi")]);
  if (text === null) return null;
  if (state.icons?.source !== text || state.icons.selfhst !== selfhst) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // A bad copy names nothing.
    }
    const all = (names: IconNames | null) => (names ? [...names.svg, ...names.png] : []);
    state.icons = { source: text, selfhst, index: iconIndexOf(parsed, REFUSED_ICONS, { selfhst: all(selfhst), mdi: all(mdi) }) };
  }
  return state.icons.index;
}

const hostnameOf = (url: string): string => {
  try {
    return new URL(serviceBase(url)).hostname;
  } catch {
    return "";
  }
};

// A service found, and the "host:port"s it answers at: its own address,
// and for a container its name (and its compose service's) at the ports
// it listens on inside, which is how a proxy on its network reaches it.
export type Found = { f: FoundService; targets: string[]; service?: { name: string; ports: number[] } };
type Read = { found: Found[]; routes: ProxyRoute[] };

const hostPort = (url: string): string | null => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^\[|\]$/g, "").toLowerCase()}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  } catch {
    return null;
  }
};

async function readSource(i: Integration & { type: SourceType }, icons: IconIndex | null): Promise<Read> {
  const cfg = resolveIntegration(i);
  const from = nameOf(i);
  if (i.type === "npm") {
    const hosts = await listNpmProxyHosts({ url: cfg.url, username: cfg.username, password: cfg.password });
    return { found: [], routes: hosts.map((h) => ({ integration: i.id, from, ...h })) };
  }
  if (i.type === "truenas") {
    const host = hostnameOf(cfg.url).replace(/^\[|\]$/g, "").toLowerCase();
    const { apps, addresses } = await listTruenasApps({ url: cfg.url, apiKey: cfg.apiKey, username: cfg.username });
    // The NAS by the name its integration's URL uses, and by each address
    // it has (#665): a proxy may forward to any of them, and the name may
    // not look up to the one it uses (a name that is itself behind the
    // proxy, or one CtrlCenter's container can't look up).
    const nas = [host, ...addresses];
    const found = apps.flatMap((a): Found[] => {
      const f = foundFromTruenasApp(a, { integration: i.id, from, host }, icons);
      if (!f) return [];
      return [{ f, targets: [hostPort(f.url), ...a.ports.flatMap((p) => nas.map((h) => `${h}:${p}`))].filter((t): t is string => t !== null) }];
    });
    return { found, routes: [] };
  }
  if (i.type === "docker") {
    // One host, its published ports at the address the admin names (#650).
    const host = dockerPortsHost(i.portsHost === undefined ? undefined : expandEnvRefs(i.portsHost), cfg.url);
    const containers = await listDockerServices({ url: cfg.url });
    return { found: foundOnDocker(containers, { integration: i.id, from, environment: 0, host }, icons), routes: [] };
  }
  const environments = await listPortainerServices({ url: cfg.url, apiKey: cfg.apiKey });
  const found = environments.flatMap((e) =>
    foundOnDocker(e.containers, { integration: i.id, from: environments.length > 1 ? `${from} (${e.name})` : from, environment: e.id, host: e.host }, icons)
  );
  return { found, routes: [] };
}

// The services among one Docker host's containers, a Portainer
// environment's or a socket proxy's, and the "host:port"s each answers at.
function foundOnDocker(containers: DockerListing[], place: DockerPlace, icons: IconIndex | null): Found[] {
  return containers.flatMap((c): Found[] => {
    const f = foundFromContainer(c, place, icons);
    if (!f) return [];
    const tcp = c.ports.filter((p) => p.type === "tcp");
    const targets = [
      hostPort(f.url),
      ...tcp.map((p) => `${c.name.toLowerCase()}:${p.private}`),
      ...(place.host ? tcp.filter((p) => p.public > 0).map((p) => `${place.host.toLowerCase()}:${p.public}`) : []),
    ].filter((t): t is string => t !== null);
    // A compose service's name ("web") reaches it only on its own
    // network, and many stacks have one: it counts only once it's known
    // to be the only one of that name (below).
    const service = c.labels["com.docker.compose.service"]?.trim().toLowerCase();
    return [{ f, targets, service: service ? { name: service, ports: tcp.map((p) => p.private) } : undefined }];
  });
}

// How many names a reading looks up at once, and how long it spends on them
// all. A name nothing answers for holds one of the few places the whole app
// has for looking names up (UV_THREADPOOL_SIZE in the Dockerfile) for 5 to 15
// seconds, whether or not anyone still waits for it: asked all at once, a
// proxy's dead names kept every check and card behind them.
const LOOKUPS = 4;
const LOOKUP_MS = 1500;

const bare = (host: string) => host.replace(/^\[|\]$/g, "").toLowerCase();

// Each name's addresses, for telling that the proxy's 192.168.1.10 is the
// nas.lan a service was found at. A bare name (a container's, on a Docker
// network) is compared as it is. Best effort, and quick.
async function addressesOf(hosts: Iterable<string>): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const names: string[] = [];
  for (const h of new Set([...hosts].map(bare))) {
    if (isIP(h)) out.set(h, [h]);
    else if (h.includes(".")) names.push(h);
  }
  let over = false;
  const worker = async () => {
    for (let h = names.shift(); h !== undefined && !over; h = names.shift()) {
      const all = await lookup(h, { all: true }).catch(() => []);
      if (!over) out.set(h, all.map((a) => a.address.toLowerCase()));
    }
  };
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: LOOKUPS }, worker)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LOOKUP_MS);
      timer.unref?.();
    }),
  ]);
  clearTimeout(timer);
  over = true;
  return out;
}

// "host:port" and the same port at each of the host's addresses.
function keysOf(target: string, addresses: Map<string, string[]>): string[] {
  const at = target.lastIndexOf(":");
  const [host, port] = [target.slice(0, at), target.slice(at + 1)];
  return [target, ...(addresses.get(bare(host)) ?? []).map((ip) => `${ip}:${port}`)];
}

// The services found offered at the domains Nginx Proxy Manager gives them
// (#653), and its proxy hosts that forward to nothing found offered as
// services of their own.
export async function throughProxies(found: Found[], routes: ProxyRoute[], icons: IconIndex | null): Promise<{ matched: FoundService[]; own: FoundService[] }> {
  if (routes.length === 0) return { matched: found.map((x) => x.f), own: [] };
  // Only a service found at a port or a web portal moves behind a proxy;
  // the rest keep the address their labels or routes gave them, and need
  // no looking up.
  const movable = (x: Found) => x.f.via === "port" || x.f.via === "portal";
  const services = new Map<string, number>();
  for (const x of found) if (x.service) services.set(x.service.name, (services.get(x.service.name) ?? 0) + 1);
  const targetsOf = (x: Found) => [
    ...x.targets,
    ...(x.service && services.get(x.service.name) === 1 ? x.service.ports.map((p) => `${x.service!.name}:${p}`) : []),
  ];
  // Every name's addresses, looked up together.
  const addresses = await addressesOf([
    ...routes.map((r) => r.forwardHost),
    ...found.filter(movable).flatMap((x) => targetsOf(x).map((t) => t.slice(0, t.lastIndexOf(":")))),
  ]);
  // Each place routes forward to, and the routes to it: one with a usable
  // address (not a wildcard alone) first, then one with a certificate.
  const byTarget = new Map<string, ProxyRoute[]>();
  for (const r of routes) {
    for (const k of keysOf(`${r.forwardHost}:${r.forwardPort}`, addresses)) byTarget.set(k, [...(byTarget.get(k) ?? []), r]);
  }
  const rank = (r: ProxyRoute) => (routeAddress(r) ? 2 : 0) + (r.https ? 1 : 0);
  const used = new Set<ProxyRoute>();
  const matched: FoundService[] = [];
  for (const x of found) {
    if (!movable(x)) {
      matched.push(x.f);
      continue;
    }
    const hits = new Set<ProxyRoute>();
    for (const t of targetsOf(x)) for (const k of keysOf(t, addresses)) for (const r of byTarget.get(k) ?? []) hits.add(r);
    // Every route to a service found is that service's, not one of its own.
    for (const r of hits) used.add(r);
    const best = [...hits].sort((a, b) => rank(b) - rank(a))[0];
    matched.push(best ? behindProxy(x.f, best) : x.f);
  }
  const own = routes.filter((r) => !used.has(r)).flatMap((r) => foundFromRoute(r, icons) ?? []);
  return { matched, own };
}

async function read(sources: (Integration & { type: SourceType })[]): Promise<Discovery> {
  const icons = await iconSetIndex();
  const settled = await Promise.allSettled(sources.map((s) => readSource(s, icons)));
  // Docker's labels first: the admin wrote those.
  const reads: { first: boolean; read: Read }[] = [];
  const out: DiscoverySource[] = sources.map((s, n) => {
    const r = settled[n];
    const base = { integration: s.id, name: nameOf(s), type: s.type };
    if (r.status === "fulfilled") {
      reads.push({ first: s.type === "portainer" || s.type === "docker", read: r.value });
      return base;
    }
    if (!(r.reason instanceof ServiceError)) log.warn("discovery read failed", { integration: s.id, reason: errorReason(r.reason) });
    return { ...base, error: r.reason instanceof ServiceError ? r.reason.message : "Couldn't read it" };
  });
  reads.sort((a, b) => Number(b.first) - Number(a.first));
  const { matched, own } = await throughProxies(
    reads.flatMap((x) => x.read.found),
    reads.flatMap((x) => x.read.routes),
    icons
  );
  // A proxy host's own service last: one found on a server says more.
  return { found: mergeFound([matched, own]), sources: out };
}

// Every setting a reading depends on, the TLS one too (#658), so a fixed
// setting reads again rather than showing the failure it cached.
export function readingKey(config: Pick<Config, "integrations">): string {
  return createHash("sha256")
    .update(JSON.stringify(sourcesOf(config).map((s) => [s.id, s.type, s.name, s.url, s.apiKey, s.username, s.password, s.allowInsecureTls, s.portsHost ?? ""])))
    .digest("hex");
}

// What the servers hold, read at most once a minute unless `fresh`. The
// reading is keyed on the sources' settings, so a changed key reads again.
export function discoverServices(config: Pick<Config, "integrations">, opts: { fresh?: boolean } = {}): Promise<Discovery> {
  const sources = sourcesOf(config);
  const fingerprint = readingKey(config);
  const r = state.reading;
  if (!opts.fresh && r && r.fingerprint === fingerprint && Date.now() - r.at < FRESH_MS) return r.result;
  const at = Date.now();
  const result = read(sources);
  state.reading = { fingerprint, at, result };
  result.then(
    (discovery) => {
      // Unless a later one came back first.
      if (!state.last || state.last.at <= at) state.last = { fingerprint, at, discovery };
    },
    () => {
      // A reading that failed outright isn't kept.
      if (state.reading?.result === result) state.reading = null;
    }
  );
  return result;
}

// What waits in the inbox (#663), for the Overview's Needs attention and
// the sidebar's Apps count: the same services the Apps page lists, by name,
// ignored ones never. From the last reading, so asking costs nothing. Null
// with nothing to read from, and while there's no reading of the sources as
// they're set up now: one is started, and the next ask has it.
export async function waitingInInbox(config: Pick<Config, "integrations" | "apps">): Promise<string[] | null> {
  if (sourcesOf(config).length === 0) return null;
  const last = state.last;
  if (!last || last.fingerprint !== readingKey(config)) {
    discoverServices(config).catch(() => undefined);
    return null;
  }
  return inboxOf(last.discovery.found, config.apps, config.integrations, await readIgnored()).waiting.map((f) => f.name);
}

// One background look: the sources as configured now, through the same
// cache the Apps page reads, so a look it just took isn't repeated.
// Exported for the tests.
export async function lookInBackground(): Promise<void> {
  try {
    const config = await readConfigInternal();
    if (sourcesOf(config).length === 0) {
      state.last = null;
      return;
    }
    await discoverServices(config);
  } catch (e) {
    log.warn(`discovery: ${errorReason(e)}`);
  }
}

// Started once from instrumentation-node.ts.
export function startDiscoveryReader(): void {
  if (state.started) return;
  state.started = true;
  setTimeout(() => void lookInBackground(), FIRST_DELAY_MS).unref?.();
  setInterval(() => void lookInBackground(), BACKGROUND_MS).unref?.();
}

// --- What the admin ignored ---

// Resolved lazily so tests can point CONFIG_PATH at a scratch directory.
function filePath(): string {
  const configPath =
    process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), FILE_NAME);
}

const isKey = (k: unknown): k is string => typeof k === "string" && k.length > 0 && k.length <= 300;

export async function readIgnored(): Promise<Set<string>> {
  if (state.ignored) return state.ignored;
  let keys: string[] = [];
  try {
    const raw = JSON.parse(await fs.readFile(filePath(), "utf8")) as { version?: unknown; ignored?: unknown };
    if (raw?.version === FILE_VERSION && Array.isArray(raw.ignored)) {
      keys = raw.ignored.filter(isKey).slice(0, MAX_IGNORED);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`couldn't read ${FILE_NAME}: ${errorReason(e)}`);
  }
  state.ignored ??= new Set(keys);
  return state.ignored;
}

// Ignore a service, or take it back. The newest are kept past the cap.
// One at a time, and held only once it's written (#658): a write that
// fails leaves the list as the file has it, as the page then says.
export function setIgnored(key: string, ignored: boolean): Promise<string[]> {
  const change = state.writing.catch(() => undefined).then(async () => {
    const next = new Set(await readIgnored());
    if (ignored) {
      next.delete(key);
      next.add(key);
      while (next.size > MAX_IGNORED) next.delete(next.values().next().value as string);
    } else next.delete(key);
    const keys = [...next];
    await writeFileAtomic(filePath(), JSON.stringify({ version: FILE_VERSION, ignored: keys }));
    state.ignored = next;
    return keys;
  });
  state.writing = change;
  return change;
}

// The list from a backup (#663), in place of this one, so a restore
// doesn't bring back everything ignored. Null for a list that isn't one.
export function parseBundledIgnored(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_IGNORED || !value.every(isKey)) return null;
  return [...new Set(value)];
}

export function replaceIgnored(keys: string[]): Promise<string[]> {
  const change = state.writing.catch(() => undefined).then(async () => {
    await writeFileAtomic(filePath(), JSON.stringify({ version: FILE_VERSION, ignored: keys }));
    state.ignored = new Set(keys);
    return keys;
  });
  state.writing = change;
  return change;
}

// For the tests: forget what's held.
export function resetDiscoveryState(): void {
  state.reading = null;
  state.last = null;
  state.icons = null;
  state.ignored = null;
}
