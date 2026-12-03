// Reading the admin's servers for services to add (#542): each TrueNAS's app
// list and each Portainer's Docker environments, made into FoundServices
// (lib/discovery.ts), and the ones the admin ignored, kept in
// `discovery.json` beside config.yaml as alert-state.json is. Server-side
// only: the credentials, and the labels the services are read from, stay
// here.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Config, Integration } from "./schema";
import { SERVICE_META } from "./services/ids";
import { isServiceConfigured } from "./services/registry";
import { resolveIntegration } from "./services/resolve";
import { ServiceError, serviceBase } from "./services/http";
import { listTruenasApps } from "./services/truenas";
import { listPortainerServices } from "./services/portainer";
import { getCdnIconMetadata } from "./icon-cache";
import { writeFileAtomic } from "./config/files";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import {
  foundFromContainer,
  foundFromTruenasApp,
  iconIndexOf,
  mergeFound,
  type DiscoverySource,
  type FoundService,
  type IconIndex,
} from "./discovery";

export type Discovery = { found: FoundService[]; sources: DiscoverySource[] };

// A reading is kept this long: the Apps page asks on each visit, and the
// servers' lists change on the scale of days. "Look again" reads afresh.
const FRESH_MS = 60_000;
const FILE_NAME = "discovery.json";
const FILE_VERSION = 1;
export const MAX_IGNORED = 500;

type State = {
  reading: { fingerprint: string; at: number; result: Promise<Discovery> } | null;
  icons: { source: string; index: IconIndex } | null;
  ignored: Set<string> | null;
  writing: Promise<unknown>;
};
const state = globalSingleton<State>("__ctrlcenterDiscovery", () => ({
  reading: null,
  icons: null,
  ignored: null,
  writing: Promise.resolve(),
}));

const SOURCE_TYPES = ["truenas", "portainer"] as const;
type SourceType = (typeof SOURCE_TYPES)[number];
const isSource = (i: Integration): i is Integration & { type: SourceType } =>
  (SOURCE_TYPES as readonly string[]).includes(i.type) && isServiceConfigured(i);

export const sourcesOf = (config: Pick<Config, "integrations">) => config.integrations.filter(isSource);

const nameOf = (i: Integration) => i.name.trim() || SERVICE_META[i.type].label;

// The icon set's names, from its metadata, parsed once a refresh. An
// import matches its icons by them too (#544).
export async function iconSetIndex(): Promise<IconIndex | null> {
  const text = await getCdnIconMetadata().catch(() => null);
  if (text === null) return null;
  if (state.icons?.source !== text) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // A bad copy names nothing.
    }
    state.icons = { source: text, index: iconIndexOf(parsed) };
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

async function readSource(i: Integration & { type: SourceType }, icons: IconIndex | null): Promise<FoundService[]> {
  const cfg = resolveIntegration(i);
  const from = nameOf(i);
  if (i.type === "truenas") {
    const host = hostnameOf(cfg.url);
    const apps = await listTruenasApps({ url: cfg.url, apiKey: cfg.apiKey, username: cfg.username });
    return apps.flatMap((a) => foundFromTruenasApp(a, { integration: i.id, from, host }, icons) ?? []);
  }
  const environments = await listPortainerServices({ url: cfg.url, apiKey: cfg.apiKey });
  return environments.flatMap((e) =>
    e.containers.flatMap(
      (c) =>
        foundFromContainer(
          c,
          { integration: i.id, from: environments.length > 1 ? `${from} (${e.name})` : from, environment: e.id, host: e.host },
          icons
        ) ?? []
    )
  );
}

async function read(sources: (Integration & { type: SourceType })[]): Promise<Discovery> {
  const icons = await iconSetIndex();
  const settled = await Promise.allSettled(sources.map((s) => readSource(s, icons)));
  // Docker's labels first: the admin wrote those.
  const lists: { first: boolean; found: FoundService[] }[] = [];
  const out: DiscoverySource[] = sources.map((s, n) => {
    const r = settled[n];
    const base = { integration: s.id, name: nameOf(s), type: s.type };
    if (r.status === "fulfilled") {
      lists.push({ first: s.type === "portainer", found: r.value });
      return base;
    }
    if (!(r.reason instanceof ServiceError)) log.warn("discovery read failed", { integration: s.id, reason: errorReason(r.reason) });
    return { ...base, error: r.reason instanceof ServiceError ? r.reason.message : "Couldn't read it" };
  });
  lists.sort((a, b) => Number(b.first) - Number(a.first));
  return { found: mergeFound(lists.map((l) => l.found)), sources: out };
}

// What the servers hold, read at most once a minute unless `fresh`. The
// reading is keyed on the sources' settings, so a changed key reads again.
export function discoverServices(config: Pick<Config, "integrations">, opts: { fresh?: boolean } = {}): Promise<Discovery> {
  const sources = sourcesOf(config);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(sources.map((s) => [s.id, s.type, s.name, s.url, s.apiKey, s.username])))
    .digest("hex");
  const r = state.reading;
  if (!opts.fresh && r && r.fingerprint === fingerprint && Date.now() - r.at < FRESH_MS) return r.result;
  const result = read(sources);
  state.reading = { fingerprint, at: Date.now(), result };
  // A reading that failed outright isn't kept.
  result.catch(() => {
    if (state.reading?.result === result) state.reading = null;
  });
  return result;
}

// --- What the admin ignored ---

// Resolved lazily so tests can point CONFIG_PATH at a scratch directory.
function filePath(): string {
  const configPath =
    process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), FILE_NAME);
}

export async function readIgnored(): Promise<Set<string>> {
  if (state.ignored) return state.ignored;
  let keys: string[] = [];
  try {
    const raw = JSON.parse(await fs.readFile(filePath(), "utf8")) as { version?: unknown; ignored?: unknown };
    if (raw?.version === FILE_VERSION && Array.isArray(raw.ignored)) {
      keys = raw.ignored.filter((k): k is string => typeof k === "string" && k.length <= 300).slice(0, MAX_IGNORED);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`couldn't read ${FILE_NAME}: ${errorReason(e)}`);
  }
  state.ignored ??= new Set(keys);
  return state.ignored;
}

// Ignore a service, or take it back. The newest are kept past the cap.
export async function setIgnored(key: string, ignored: boolean): Promise<string[]> {
  const set = await readIgnored();
  if (ignored) {
    set.delete(key);
    set.add(key);
    while (set.size > MAX_IGNORED) set.delete(set.values().next().value as string);
  } else set.delete(key);
  const keys = [...set];
  const text = JSON.stringify({ version: FILE_VERSION, ignored: keys });
  const write = state.writing.catch(() => undefined).then(() => writeFileAtomic(filePath(), text));
  state.writing = write;
  await write;
  return keys;
}

// For the tests: forget what's held.
export function resetDiscoveryState(): void {
  state.reading = null;
  state.icons = null;
  state.ignored = null;
}
