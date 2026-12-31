// The config file store (#290 split): where config.yaml lives, the cached
// read path (with the pre-2.0 shape migration applied on read and persisted
// once — the migrations themselves live in lib/config-migrate.ts), and the
// serialized write queue every mutation goes through. Per-domain CRUD lives
// beside this file and writes via mutate().
import fs from "fs/promises";
import path from "path";
import * as YAML from "js-yaml";
import { migrateConfig, NewerConfigError } from "../config-migrate";
import { createHash } from "node:crypto";
import { mapYamlStrings, sameYaml, sharing, updateYamlText } from "../config-yaml";
import { log, errorReason } from "../log";
import { keepIntegrationRefs } from "./media-feeds";
import { keepMediaWho, setMediaWho } from "../permissions";
import { recordUpgrade } from "./upgrade";
import { writeFileAtomic } from "./files";
import { noteKeptBefore, type KeptBefore } from "./kept-before";
import { configCopies, dropCopy, keepCopy, pruneCopies, readCopy, rewriteCopies, type ConfigCopy, type CopyReason } from "./copies";
import { addUnlisted, changesOf, goingBackTo, type CopyChanges } from "./going-back";
import { withWhatStays } from "./what-stays";
import { restoreImportSecrets, mergeImportedAccounts } from "./redact";
import { withGroups } from "../account-groups";
import { freeFontName } from "../font-use";
import { beginKeyRotation, decryptConfig, encryptConfig, finishKeyRotation, opener, plaintextIn, resealer } from "../config-crypto";
import { localZone } from "../datetime";
import { andList } from "../format";
import { globalSingleton } from "../singleton";
import { readTodoList } from "../todo-lists";
import { settleSettings, unreadLine, unreadRows, type UnreadEntry } from "./unread";
import { unknownLine } from "./near";
import { withShownTo } from "./shown-to";
import { unknownKeys, type UnknownKey } from "./unknown";
import { mismatches, type Mismatch } from "./mismatch";
import { CONFIG_SCHEMA_VERSION, configSchema, configReadSchema, type Config } from "../schema";
import { NEW_INSTALL } from "../schema/settings";

// turbopackIgnore: a runtime path, not a build input. Without it Next's file
// tracing can't bound the fs reads below and copies the whole project — a dev
// checkout's config/ directory included — into the standalone output.
const CONFIG_PATH =
  process.env.CONFIG_PATH ||
  path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");

// Directory holding config.yaml and other runtime-written data (uploaded custom
// icons live in an `uploads/` subdir). Derived from CONFIG_PATH so everything
// persists in the same mounted volume.
export const CONFIG_DIR = path.dirname(CONFIG_PATH);
export const CONFIG_FILE = CONFIG_PATH;

// Safety copy of the outgoing config, written just before an import replaces it
// (see replaceConfig). One file, overwritten each import, sitting beside the
// live config so a mistaken import is recoverable. Derived from CONFIG_PATH the
// same way CONFIG_DIR is, so it lands in the same mounted volume. Written via
// snapshotBak, which keeps the previous copy rather than an empty one.
const CONFIG_BAK = `${CONFIG_PATH}.bak`;

// Serializes read-modify-write operations so concurrent admin requests can't
// clobber each other's changes to the on-disk YAML file. A process-wide
// singleton (lib/singleton.ts) so every route's module graph shares ONE queue —
// a plain module-level variable here would give each API route its own
// "serialization" and let writes from different endpoints interleave. The
// one-time shape migration's state rides along for the same reason: one
// attempt and one warn per process, not per route bundle.
type Read = { config: Config; changed: boolean; unread: UnreadEntry[]; unknown: UnknownKey[]; mismatched: Mismatch[] };
type ConfigWrites = {
  queue: Promise<unknown>;
  migrationTask: Promise<void> | null;
  migrationFailed: boolean;
  // The last parsed read, keyed on the file's identity — see cachedRead.
  readCache?: ({ key: string } & Read) | null;
  // What the last read said it couldn't take, which keys it didn't know and
  // what didn't match up, so the log says each once per change of the file
  // rather than on every read.
  unreadLogged?: string;
  unknownLogged?: string;
  mismatchedLogged?: string;
};
const writes = globalSingleton<ConfigWrites>("__ctrlcenterConfigWrites", () => ({
  queue: Promise.resolve(),
  migrationTask: null,
  migrationFailed: false,
}));

async function ensureConfigExists(): Promise<void> {
  try {
    await fs.access(CONFIG_PATH);
    return;
  } catch {
    // None yet: write the defaults.
  }
  await fs.mkdir(path.dirname(CONFIG_PATH), { recursive: true });
  // Written whole under a name of its own, then linked into place, so a
  // first read elsewhere never meets it half-written: a build's prerender
  // workers are processes of their own, and one read `enabled: f`, cut
  // short, as a string (#923). A link that finds a file there already
  // leaves that one. Not through writeFileAtomic: this runs outside the
  // write queue, where concurrent first reads would share its temp file.
  // 0600 like every config write (#386; lib/config/files.ts).
  const fresh = `${CONFIG_PATH}.${process.pid}.${Math.random().toString(36).slice(2)}.new`;
  await fs.writeFile(fresh, dump(configSchema.parse({ settings: NEW_INSTALL })), { encoding: "utf8", mode: 0o600 });
  try {
    await fs.link(fresh, CONFIG_PATH);
  } catch (e) {
    // No hard links on this filesystem: a rename is whole too.
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") await fs.rename(fresh, CONFIG_PATH);
  } finally {
    await fs.rm(fresh, { force: true });
  }
}

// Parse config.yaml text. Keeps js-yaml 4's tolerance, which 5 dropped: an
// empty or comment-only file reads as {} (all defaults) instead of throwing,
// and `<<: *anchor` merge keys in a hand-edited file still work. Unquoted
// dates now stay strings (js-yaml 5's core schema), which is what the config
// schema expects anyway. More than one document is still an error.
const YAML_SCHEMA = YAML.CORE_SCHEMA.withTags(YAML.mergeTag);

export function parseConfigYaml(raw: string): unknown {
  let docs: unknown[];
  try {
    docs = YAML.loadAll(raw, { schema: YAML_SCHEMA });
  } catch (e) {
    // js-yaml's own error holds the text it was reading, and Next writes an
    // error's every field to the log: the whole file, secrets included (#858).
    // Its reason can quote a value too ('unidentified alias "hunter2"').
    const { reason, mark } = e as { reason?: string; mark?: { line?: number } };
    const what = reason?.split(/["'<]/)[0].trim() || "it couldn't be read";
    const where = typeof mark?.line === "number" ? `, at line ${mark.line + 1}` : "";
    throw new Error(`config.yaml isn't valid YAML: ${what}${where}`);
  }
  if (docs.length > 1) {
    throw new Error("config.yaml must contain a single YAML document");
  }
  return docs[0] ?? {};
}

// Whether config text holds nothing at all: empty, blank, or only comments.
// It reads as a blank config (above), so it gets rewritten like any other.
const isBlankYaml = (raw: string) =>
  raw.split("\n").every((line) => {
    const t = line.trim();
    return t === "" || t.startsWith("#");
  });

// Snapshot the file a write is about to replace to config.yaml.bak, unless it
// holds nothing (#386). An empty config.yaml is as likely a crash's leftover
// as a new install's placeholder, and copying it would overwrite the last
// real snapshot, the one recovery copy, with nothing: the previous .bak stays.
// What it was kept before is noted beside it, for the Security checklist to
// say (#960).
async function snapshotBak(raw: string, before: KeptBefore): Promise<void> {
  if (isBlankYaml(raw)) return;
  await writeFileAtomic(CONFIG_BAK, raw);
  await noteKeptBefore(CONFIG_BAK, raw, before);
}

// Read + migrate + leniently parse the on-disk file. The pre-2.0 shape
// migration (lib/config-migrate.ts) is applied in memory on every read, so a
// legacy file serves correctly even before (or without) the one-time rewrite
// below; `changed` tells the caller whether the file itself still carries a
// legacy shape, and `raw` is the untouched on-disk text (for the .bak
// snapshot a queue-internal writer takes before it rewrites a legacy file).
async function loadMigrated(): Promise<Read & { raw: string }> {
  await ensureConfigExists();
  const raw = await fs.readFile(CONFIG_PATH, "utf8");
  const { config, changed, unread, file } = readText(raw);
  // The stored credentials are decrypted here (#370), so everything past the
  // file sees them as typed.
  return { config: await decryptConfig(config), changed, raw, unread, unknown: withShownTo(unknownIn(raw, file).keys, file, config), mismatched: mismatches(file, config) };
}

// Lenient read: a single malformed row is dropped, and a setting that isn't
// valid reads as its default, rather than 500-ing every page on a
// hand-edited file (see configReadSchema). Writes/imports stay strict. What
// was left out is said in the log, once per version of the file, and on the
// Overview (#885).
// `asWritten` leaves in the ids that name no integration, for a save to see
// them in the file it's changing, and take them out (#1148). `file` is what
// the config was read from.
function readText(raw: string, asWritten = false): Omit<Read, "unknown" | "mismatched"> & { waiting: (string | number)[][]; file: unknown } {
  const { value, changed } = migrateConfig(parseConfigYaml(raw));
  const unread: UnreadEntry[] = [];
  const settled = settleSettings(value, unread);
  const config = configReadSchema.parse(settled);
  unread.push(...unreadRows(settled, config));
  // A Media page feed that names no integration is none (#840).
  if (!asWritten || namesUnread(settled, config)) keepIntegrationRefs(config);
  // Who opens the Media page is Everyone's set to say, once there is one
  // (#1183): a save writes the setting 3.9 reads in step with it.
  if (!asWritten) keepMediaWho(config);
  return { config, changed, unread, waiting: waitingFigures(settled, config), file: settled };
}

// The integrations whose row is in the file but couldn't be read (a typo in
// its type, say), by id: what names one is no leftover.
function unreadIntegrations(file: unknown, config: Config): Set<unknown> {
  const rows = (file as { integrations?: unknown } | null)?.integrations;
  if (!Array.isArray(rows)) return new Set();
  const read = new Set<unknown>(config.integrations.map((i) => i.id));
  return new Set(rows.map((r) => (r as { id?: unknown } | null)?.id).filter((id) => !read.has(id)));
}

// Whether the Media page's feeds, the cards' order or an app names one of
// those: a save leaves those lists as they're written.
function namesUnread(file: unknown, config: Config): boolean {
  const unread = unreadIntegrations(file, config);
  return [...config.settings.media.integrations, ...config.settings.integrationOrder, ...config.apps.flatMap((a) => a.integration ?? [])].some((id) => unread.has(id));
}

// Where the file has the figures of an app that names one of those (#1231).
// The read gives it none, and a save of any app would take them out.
function waitingFigures(file: unknown, config: Config): (string | number)[][] {
  const apps = (file as { apps?: unknown } | null)?.apps;
  const unread = unreadIntegrations(file, config);
  if (!Array.isArray(apps) || unread.size === 0) return [];
  return apps.flatMap((a, i) => (unread.has((a as { integration?: unknown } | null)?.integration) ? ["integration", "figures", "figuresFor"].map((k) => ["apps", i, k]) : []));
}

function logUnread(unread: UnreadEntry[]): void {
  const said = unread.map(unreadLine).join("; ");
  if (said === (writes.unreadLogged ?? "")) return;
  writes.unreadLogged = said;
  if (said)
    log.warn(
      `config.yaml has ${unread.length === 1 ? "an entry" : `${unread.length} entries`} CtrlCenter can't read, left out until fixed: ${unread.slice(0, 20).map(unreadLine).join("; ")}${unread.length > 20 ? `; and ${unread.length - 20} more` : ""}`
    );
}

// The keys this version doesn't know (#1459), by name: never what they hold.
// Those the Overview says first are first here too, as only so many are said.
function logUnknown(all: UnknownKey[]): void {
  const unknown = [...all.filter((k) => k.first), ...all.filter((k) => !k.first)];
  const said = unknown.map(unknownLine).join("; ");
  if (said === (writes.unknownLogged ?? "")) return;
  writes.unknownLogged = said;
  if (said)
    log.info(
      `config.yaml has ${unknown.length === 1 ? "a key" : `${unknown.length} keys`} this version of CtrlCenter doesn't know, kept in the file as written: ${unknown.slice(0, 20).map(unknownLine).join("; ")}${unknown.length > 20 ? `; and ${unknown.length - 20} more` : ""}`
    );
}

// A card or an app id that doesn't match up with the rest (#1525).
function logMismatched(mismatched: Mismatch[]): void {
  const said = mismatched.map((m) => m.line).join("; ");
  if (said === (writes.mismatchedLogged ?? "")) return;
  writes.mismatchedLogged = said;
  if (said)
    log.warn(
      `config.yaml has ${mismatched.length === 1 ? "something" : `${mismatched.length} things`} to look at, kept as written: ${mismatched.slice(0, 20).map((m) => m.line).join("; ")}${mismatched.length > 20 ? `; and ${mismatched.length - 20} more` : ""}`
    );
}

// What config text holds, as the file has it: the read path above, minus
// the file and minus the decryption. A write is compared and checked in this
// form, so what lands in the file is the encrypted one.
const readConfigText = (text: string): Config => readText(text).config;

// Config text of any version, read as config.yaml is (migrated, leniently),
// without the file or the decryption: what an old copy beside it holds
// (#888). Throws when the text isn't YAML.
export const configFromText = (text: string): Config => readConfigText(text);

// The config as config.yaml holds it, credentials encrypted: for the
// at-rest status in Settings → Security (#370).
export async function readConfigOnDisk(): Promise<Config> {
  await ensureConfigExists();
  return readConfigText(await fs.readFile(CONFIG_PATH, "utf8"));
}

// loadMigrated for the read path, minus the repeat work: a page render reads
// the config several times (layout, page, proxy, each API call), and each read
// used to re-read, YAML-parse, migrate, and Zod-parse the file. The parsed
// result is cached against the file's inode, size, and mtime; every write
// renames a fresh file into place (new inode) and a hand edit bumps the mtime,
// so either invalidates it. Callers get their own structuredClone, so one can't
// mutate what the next one sees. Queue-internal writers keep calling
// loadMigrated directly — they must see the file as it is right now.
async function cachedRead(): Promise<Read> {
  await ensureConfigExists();
  const st = await fs.stat(CONFIG_PATH);
  const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
  const hit = writes.readCache;
  if (hit && hit.key === key) {
    return { config: structuredClone(hit.config), changed: hit.changed, unread: structuredClone(hit.unread), unknown: structuredClone(hit.unknown), mismatched: structuredClone(hit.mismatched) };
  }
  const { config, changed, unread, unknown, mismatched } = await loadMigrated();
  logUnread(unread);
  logUnknown(unknown);
  logMismatched(mismatched);
  // Stat-then-read can race a write: then this entry holds newer content under
  // the older key, and the next read's stat simply misses and reloads.
  writes.readCache = { key, config: structuredClone(config), changed, unread: structuredClone(unread), unknown: structuredClone(unknown), mismatched: structuredClone(mismatched) };
  return { config, changed, unread, unknown, mismatched };
}

// What config.yaml holds that the read left out (#885), for the Overview.
export async function unreadConfigEntries(): Promise<UnreadEntry[]> {
  return (await cachedRead()).unread;
}

// The keys in config.yaml this version doesn't know (#1459), likewise.
export async function unknownConfigKeys(): Promise<UnknownKey[]> {
  return (await cachedRead()).unknown;
}

// What in it doesn't match up (#1525): a board that names a card that isn't
// there, and an app id used twice.
export async function mismatchedConfig(): Promise<Mismatch[]> {
  return (await cachedRead()).mismatched;
}

// The raw, unfiltered config — private apps/bookmarks and the admin credential
// included. "Internal" is deliberate: anything rendering for a possibly
// signed-out visitor must go through readPublicConfig() (lib/api-auth.ts),
// which pre-filters private items, so a public surface can't reach the full
// list by accident. A test pins which files under app/ may import this.
//
// The first read of a pre-2.0 file also rewrites it to the current shape
// (through the write queue, after snapshotting the original to config.yaml.bak).
// Queue-internal writers (mutate, replaceConfig) read via loadMigrated directly
// — awaiting a queued rewrite from inside the queue would deadlock — and take
// the same .bak snapshot themselves before their own write normalizes the file.
export async function readConfigInternal(): Promise<Config> {
  const { config, changed } = await cachedRead();
  if (changed) await persistShapeMigration();
  return config;
}

// The same, once the writes in line have landed: for a page whose copy is
// saved back (#937). Never from inside the queue, which would wait on itself.
export async function readConfigSettled(): Promise<Config> {
  await writes.queue;
  return readConfigInternal();
}

// Rewrite a pre-2.0 config file to the current shape, once. Deliberately does
// NOT launder the file through the schemas: only the legacy keys are rewritten,
// so unknown fields and rows the lenient read drops survive on disk — an
// unprompted background rewrite must never destroy data an admin didn't ask to
// change. The original file is snapshotted verbatim to config.yaml.bak first,
// same recovery contract as an import (#129).
//
// Runs once per process: while an attempt is in flight, concurrent reads share
// it instead of enqueueing their own (a first page load fans out several reads
// at once), and once the rewrite fails (say, a read-only volume) it isn't
// re-attempted until the next process start — reads keep working off the
// in-memory folds either way.
function persistShapeMigration(): Promise<void> {
  if (writes.migrationFailed) return Promise.resolve();
  if (!writes.migrationTask) {
    const task = writes.queue.then(async () => {
      // Re-read inside the queue: a write that landed since detection has
      // already normalized the file, making this a no-op.
      const raw = await fs.readFile(CONFIG_PATH, "utf8");
      const before = parseConfigYaml(raw);
      const { value, changed } = migrateConfig(before);
      if (!changed) return;
      await snapshotBak(raw, "upgrade");
      // Out of 2.x (#306): the write-once rollback copy, a summary line, the
      // admin's notice.
      await recordUpgrade(raw, before, value);
      await replaceFile(inThisShape(raw), raw, "upgrade");
      log.info("migrated config.yaml to the current schema", {
        schemaVersion: (value as { schemaVersion?: unknown }).schemaVersion,
        backup: CONFIG_BAK,
      });
    });
    writes.queue = task.catch(() => undefined);
    writes.migrationTask = task.then(
      () => {
        // Success: clear the memo so a legacy shape hand-edited in later can
        // still trigger a fresh rewrite (a stray re-trigger is a no-op).
        writes.migrationTask = null;
      },
      (e) => {
        writes.migrationFailed = true;
        log.warn("config shape migration failed; serving the legacy file as-is", {
          reason: errorReason(e),
        });
      }
    );
  }
  return writes.migrationTask;
}

function dump(value: unknown): string {
  return YAML.dump(value, { lineWidth: 100 });
}

// The keys in the file this version doesn't know (#1459). Not one at the top
// that holds what's written once and used elsewhere (`x-nas: &nas { … }`): a
// save writes that out where it's used, and has no more need of it.
function unknownIn(raw: string, file: unknown): { keys: UnknownKey[]; holders: UnknownKey[]; shared: UnknownKey[] } {
  const all = unknownKeys(file);
  const how = sharing(raw, all.map((k) => k.at));
  const holder = (k: UnknownKey, i: number) => k.at.length === 1 && how[i] === "holds";
  return { keys: all.filter((k, i) => !holder(k, i)), holders: all.filter(holder), shared: all.filter((_, i) => how[i] !== null) };
}

const holdsAny = (v: unknown, values: ReadonlySet<string>, seen = new Set<unknown>()): boolean => {
  if (typeof v === "string") return values.has(v);
  if (typeof v !== "object" || v === null || seen.has(v)) return false;
  seen.add(v);
  return Object.values(v).some((x) => holdsAny(x, values, seen));
};

// Config text with its anchors and merges written out where they're used, for
// an edit those can't take; its comments go. So does a key this version doesn't
// know that only held them, or that would be left with a copy of a password
// this save encrypts where it's known: `gone` gets the names of those. Null for
// one that holds itself.
function spelledOut(raw: string, gone: string[] = []): string | null {
  const { config, file } = readText(raw, true);
  const { holders, shared } = unknownIn(raw, file);
  const passwords = plaintextIn(config);
  const value = parseConfigYaml(raw);
  for (const k of shared) {
    const parent = k.at.slice(0, -1).reduce<unknown>((v, at) => (v as Record<string | number, unknown> | undefined)?.[at], value) as Record<string | number, unknown> | undefined;
    const key = k.at.at(-1)!;
    if (!parent || (!holders.includes(k) && !holdsAny(parent[key], passwords))) continue;
    delete parent[key];
    if (!holders.includes(k)) gone.push(k.what);
  }
  try {
    return YAML.dump(value, { lineWidth: 100, noRefs: true });
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

// Config text brought up to this version's shape, with nothing else in it
// touched: as it is when a migration has nothing to do in it.
function inThisShape(raw: string): string {
  const before = parseConfigYaml(raw);
  const { value, changed } = migrateConfig(before);
  return changed ? (updateYamlText(raw, value, parseConfigYaml, before) ?? dump(value)) : raw;
}

// A disk, or an account's share of one, with no room left.
const isFull = (e: unknown) => ["ENOSPC", "EDQUOT"].includes((e as NodeJS.ErrnoException).code ?? "");

// Put `text` in config.yaml's place, with a dated copy of what was there
// (#1413) when it's for one of its reasons. A copy that can't be kept stops
// nothing, and one that took the last of the disk makes way for the save.
async function replaceFile(text: string, raw: string, before?: CopyReason): Promise<void> {
  const copy = before && text !== raw && !isBlankYaml(raw) ? await keepCopy(raw, before) : null;
  try {
    await writeFileAtomic(CONFIG_PATH, text);
  } catch (e) {
    if (!copy) throw e;
    await dropCopy(copy);
    if (!isFull(e)) throw e;
    await writeFileAtomic(CONFIG_PATH, text);
  }
  if (copy) await pruneCopies(copy, homeZone(text));
}

// The home's time zone as config text has it, for which day a copy is of; the
// server's when the text can't be read.
function homeZone(text: string): string {
  try {
    const zone = (parseConfigYaml(text) as { settings?: { timezone?: unknown } } | null)?.settings?.timezone;
    return typeof zone === "string" ? zone : "UTC";
  } catch {
    return localZone();
  }
}

// Write a config in place of the file as it stands (`raw`, its text). The
// change is applied onto that text so its comments, key order and formatting
// survive, and keys it leaves to their defaults stay out (#279;
// lib/config-yaml.ts); when that can't be done safely, it's a plain dump.
// Either way the credentials go in encrypted (#370): the change is worked out
// between the file as it stands and the encrypted config, so a plaintext value
// in the file is replaced too.
//
// What the file holds that the read couldn't take stays in it (#885), unless
// this write is also the file's shape migration (`changed`); and so do the
// keys this version doesn't know (#1459), at both. Not at an import
// (`replaced`), which replaces it all: only the accounts stay as they are,
// with whatever a newer version keeps beside each. `reseal` is a new
// encryption key's save, which the credentials among those need too. `copy` is
// what the write is, for the dated copy kept before it (#1413), and `onto` the
// text the change goes onto when it isn't the file's: that of a copy gone back
// to, whose comments and unknown keys come back with it.
type Write = { raw: string; onto?: string; changed?: boolean; replaced?: boolean; reseal?: boolean; copy?: CopyReason };
async function writeConfig(config: Config, write: Write): Promise<void> {
  const { raw, replaced, reseal, copy } = write;
  const { text, without } = await textOf(config, write);
  if (without) {
    log.warn(`config.yaml was saved without what CtrlCenter couldn't read in it: ${without}. The copy before the save is in ${path.basename(CONFIG_BAK)}.`);
    if (!replaced) await snapshotBak(raw, "save");
  }
  await replaceFile(reseal ? mapYamlStrings(text, await resealer()) : text, raw, copy);
}

// The text that writes, and what in the file it has to go without, by name.
async function textOf(config: Config, { raw, onto, changed = false, replaced = false }: Write): Promise<{ text: string; without?: string }> {
  // Whatever version the file was read at, it's written in this build's shape.
  const validated = configSchema.parse({
    ...config,
    schemaVersion: CONFIG_SCHEMA_VERSION,
  });
  const onDisk = await encryptConfig(validated);
  const keepUnread = !replaced && !changed;
  // One in an older shape is brought up to this one first, so what a
  // migration retires goes, and nothing else does.
  const shaped = inThisShape(onto ?? raw);
  // Always (re)stamp the version, even into a file that left it implicit.
  const read = readText(shaped, true);
  const before: Partial<Config> = read.config;
  delete before.schemaVersion;
  const unknown = unknownIn(shaped, read.file).keys.filter((k) => !replaced || k.at[0] === "auth");
  const unread = keepUnread ? read.unread : [];
  const keep = {
    keepUnread,
    keysAt: [...unread.flatMap((e) => (e.at ? [e.at] : [])), ...(keepUnread ? read.waiting : []), ...unknown.map((k) => k.at)],
  };
  let text = updateYamlText(shaped, onDisk, readConfigText, before, keep);
  let without: string | undefined;
  if (text === null && unread.length + unknown.length > 0) {
    // The file can't be edited in place (anchors, merge keys), and a plain
    // dump would erase what couldn't be read. Its comments go, as with any
    // such file, but the entries stay: the same edit, applied to the file
    // with its anchors and merges spelled out.
    const gone: string[] = [];
    const spelled = spelledOut(shaped, gone);
    text = spelled === null ? null : updateYamlText(spelled, onDisk, readConfigText, before, keep);
    const names = unknown.map((k) => k.what);
    without = (text === null ? [...unread.map(unreadLine), ...names] : gone.filter((k) => names.includes(k))).join("; ");
  }
  return { text: text ?? dump(onDisk), without };
}

// Thrown by an item mutator when the target id/category isn't in the config, so
// a route can answer 404 for that case alone and not mislabel a genuine write
// failure (a full disk, a permissions problem, failed validation) the same way.
// When config.yaml last changed (epoch ms): every write renames a fresh file
// into place, and a hand edit bumps it too. The status feed dates undated
// announcements by it (#295).
export async function configMtime(): Promise<number> {
  await ensureConfigExists();
  return (await fs.stat(CONFIG_PATH)).mtimeMs;
}

export class NotFoundError extends Error {}

// A change that would leave an item that can't be kept, with why, for the
// admin (#775). Nothing is written.
export class InvalidItemError extends Error {}

export async function mutate<T>(fn: (config: Config) => T): Promise<T> {
  const result = writes.queue.then(async () => {
    const { config, changed, raw } = await loadMigrated();
    // writeConfig below rewrites the file in the current shape, so if the
    // on-disk file is still a pre-2.0 shape this mutation IS the one-time
    // migration — snapshot the untouched original to config.yaml.bak first,
    // the same recovery contract the read-path migration and imports uphold.
    // A mutation can be the first operation on a legacy file (a direct API
    // write before any page read triggered persistShapeMigration), so the
    // backup can't be left only to the read path.
    if (changed) {
      await snapshotBak(raw, "upgrade");
      const original = parseConfigYaml(raw);
      await recordUpgrade(raw, original, migrateConfig(original).value);
    }
    // A sign-in is saved too, and the accounts are no part of what going back
    // to a copy brings back: those alone are nothing to keep one for (#1413).
    const said = () => JSON.stringify({ ...config, auth: null });
    const before = said();
    const out = fn(config);
    await writeConfig(config, { raw, changed, copy: changed ? "upgrade" : said() !== before ? "save" : undefined });
    return out;
  });
  // Keep the queue alive even if this mutation failed, but don't let one
  // rejection take down all subsequent operations.
  writes.queue = result.catch(() => undefined);
  return result;
}

// Save the config as it is (#370): any credential still in plaintext goes
// in encrypted, without waiting for the next edit.
export async function resaveConfig(): Promise<void> {
  await mutate(() => undefined);
}

// A new encryption key for the stored credentials (#370): the config is
// re-saved under it inside the write queue, so no other write lands between
// the steps (lib/config-crypto.ts says why a crash between them loses
// nothing).
export async function rotateConfigKey(): Promise<void> {
  const result = writes.queue.then(async () => {
    const { config, raw, changed } = await loadMigrated();
    await beginKeyRotation();
    await writeConfig(config, { raw, changed, reseal: true });
    // The dated copies too (#1413), while the old key is still here to open
    // what they hold.
    const reseal = await resealer();
    await rewriteCopies((copy) => mapYamlStrings(copy, reseal));
    await finishKeyRotation();
    writes.readCache = null;
  });
  writes.queue = result.catch(() => undefined);
  return result;
}

// Validate and write a whole config, replacing what's on disk (used by import).
// Goes through the same serialized write queue as mutate() so it can't race
// with concurrent edits. The shape migration runs on the input first, so a
// backup exported before 2.0.0 imports cleanly. `moved` gets the names of what
// has no password here for the address the file has it at.
export async function replaceConfig(input: unknown, moved: string[] = []): Promise<Config> {
  const validated = configSchema.parse(migrateConfig(input).value);
  keepIntegrationRefs(validated);
  const sets = validated.auth.permissions;
  const result = writes.queue.then(async () => {
    // Preserve the admin credential across an import. A backup file must not be
    // able to change or wipe the password: an older or hand-made config carries
    // no auth, which would otherwise silently drop this instance to passwordless
    // (falling back to ADMIN_PASSWORD), and a backup from another instance would
    // overwrite this one's password. Export carries the accounts as a roster
    // (and whole only when secrets are asked for, #423): nothing in it can
    // touch an account this instance already has.
    const { config: current, raw } = await loadMigrated();
    // Snapshot the outgoing config to config.yaml.bak before overwriting it, so
    // a mistaken or bad import is recoverable. Save the untouched on-disk BYTES
    // (not the parsed config, which would strip any unknown/hand-added keys and
    // lose them from the only recovery artifact). Runs inside the same write
    // queue, written atomically (tmp+rename) like the live file — this .bak is
    // the only thing standing between a bad import and lost state, so a crash
    // mid-write must not leave it torn.
    await snapshotBak(raw, "import");
    // The instance's own accounts stay (the admin's credential among them);
    // the file may add accounts it lacks (#423), and groups (#505).
    validated.auth = {
      ...current.auth,
      users: mergeImportedAccounts(current.auth, validated.auth.users),
      groups: withGroups(current.auth.groups, validated.auth.groups),
      // The permission sets (#1183) are part of who sees what, which an
      // import replaces, with none where the file says each is its default;
      // a file from before them has only the Media page's.
      permissions: sets ? (Object.keys(sets).length > 0 ? sets : undefined) : current.auth.permissions,
    };
    if (sets) keepMediaWho(validated);
    else setMediaWho(validated, validated.settings.media.who);
    // The fonts uploaded here (#825) stay beside the ones it brings, as
    // uploaded icons and wallpapers do: their files are still here, and only
    // this list has them on a page and lets an admin delete them.
    // One with the name of a font it brings gets a number, as no two here
    // may have the same.
    for (const f of current.fonts) if (!validated.fonts.some((g) => g.id === f.id)) validated.fonts.push({ ...f, name: freeFontName(f.name, validated.fonts) });
    // A backup exported without secrets (#366) carries blanks where the
    // credentials were; fill them from what this instance holds, by id, so
    // restoring it doesn't wipe them. A file with its own secrets keeps them.
    const restored = restoreImportSecrets(validated, current, moved);
    // Written into the file as it was, as a save is: only what differs, so
    // importing the config's own export leaves it as it was, comments and
    // all, rather than every default spelled out (#1085). What the file held
    // that the read couldn't take goes, as the import replaces it all.
    await writeConfig(restored, { raw, replaced: true, copy: "import" });
    return restored;
  });
  writes.queue = result.catch(() => undefined);
  return result;
}

// Before a version of CtrlCenter runs here for the first time (#1458), a copy
// of the file as the one before left it: nothing has read it yet, so nothing
// has rewritten it. `had` is whether there was a config to keep at all, which a
// new install hasn't, and `copy` the name it's under, when one was made.
export async function keepForVersion(before: "upgrade" | "downgrade"): Promise<{ had: boolean; copy: string | null }> {
  const result = writes.queue.then(async () => {
    const raw = await fs.readFile(CONFIG_PATH, "utf8").catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return "";
      throw e;
    });
    if (isBlankYaml(raw)) return { had: false, copy: null };
    const copy = await keepCopy(raw, before);
    if (copy) await pruneCopies(copy, homeZone(raw));
    return { had: true, copy };
  });
  writes.queue = result.catch(() => undefined);
  return result;
}

// --- Going back to a dated copy (#1413) ---

// A copy that isn't a config this can read.
export class UnreadableCopyError extends Error {}
// What going back would change isn't what was said any more.
export class ChangedMeanwhileError extends Error {}

// The copies, the newest first, and whether each can be gone back to: not one
// a newer version wrote in a format of its own, nor one that isn't a config.
export type ListedCopy = ConfigCopy & { state: "ok" | "newer" | "unreadable" };
export async function listConfigCopies(): Promise<ListedCopy[]> {
  const out: ListedCopy[] = [];
  for (const copy of await configCopies()) {
    let state: ListedCopy["state"] = "ok";
    try {
      const raw = await readCopy(copy.name);
      if (raw === null) continue; // Gone meanwhile.
      if (isBlankYaml(raw)) state = "unreadable";
      else readConfigText(raw);
    } catch (e) {
      state = e instanceof NewerConfigError ? "newer" : "unreadable";
    }
    out.push({ ...copy, state });
  }
  return out;
}

// The copy as it would be written here, and what that changes (lib/config/
// going-back.ts). `seen` is the change's fingerprint: what someone was told
// before they said yes.
async function goingBack(name: string, now: Config, raw: string): Promise<{ config: Config; text: string; changes: CopyChanges; seen: string }> {
  const copy = await readCopy(name);
  if (copy === null) throw new NotFoundError(`No copy "${name}"`);
  let then: string;
  let was: Config;
  try {
    if (isBlankYaml(copy)) throw new Error("it's empty");
    then = inThisShape(copy);
    was = readConfigText(then);
  } catch (e) {
    if (e instanceof NewerConfigError) throw e;
    throw new UnreadableCopyError("CtrlCenter can't read that copy, so there's nothing to go back to in it.");
  }
  const { config, notes } = goingBackTo(await decryptConfig(was), now);
  const here = inThisShape(raw);
  // A file with anchors in it is edited with them spelled out. One that can't be
  // comes back as what's read of it.
  const spelled = { then: () => spelledOut(then), here: () => spelledOut(here) };
  const both = (a: string | null, b: string | null) => (a !== null && b !== null ? withWhatStays(a, b) : null);
  const stays = both(then, here) ?? both(then, spelled.here()) ?? both(spelled.then(), spelled.here()) ?? { text: dump(was), lost: [], out: [] };
  const { text } = await textOf(config, { raw, onto: stays.text });
  if (stays.lost.length > 0) notes.push(`${andList(stays.lost)}: this version can't read ${stays.lost.length === 1 ? "it, so it comes" : "them, so they come"} back without the old inbound webhook, push address or actions.`);
  if (stays.out.length > 0) notes.push(`${andList(stays.out)}: this version can't read what the earlier one has there, so that doesn't come back.`);

  // What's on a to-do list goes with its card (lib/todo-lists.ts).
  const emptied: string[] = [];
  for (const w of config.widgets) {
    if (w.type !== "todo" || now.widgets.some((o) => o.id === w.id)) continue;
    const list = await readTodoList(w.id).catch(() => null);
    if (list?.items.length === 0) emptied.push(w.title || "To-do list");
  }
  if (emptied.length > 0) notes.push(`${andList(emptied)}: ${emptied.length === 1 ? "this to-do list comes" : "these to-do lists come"} back empty. What was on ${emptied.length === 1 ? "it" : "them"} went with the card.`);

  const changes = changesOf(now, config, notes);
  const unlisted = (t: string) => {
    const { file, unread } = readText(t);
    return { file, unread, unknown: unknownIn(t, file).keys };
  };
  addUnlisted(changes, unlisted(raw), unlisted(text));
  const { file, comments } = sameYaml(raw, text, await opener());
  changes.same = file || copy === raw;
  // Said last: what's in the file, and no part of the config.
  if (!comments) notes.push("Comments in config.yaml go back to how they were.");
  else if (!file && [changes.back, changes.gone, changes.changed, changes.credentials].every((l) => l.length === 0)) notes.push("Only how config.yaml is written changes, such as the order of its settings.");
  return { config, text, changes, seen: createHash("sha256").update(JSON.stringify(changes)).digest("base64url").slice(0, 22) };
}

export async function previewCopy(name: string): Promise<{ changes: CopyChanges; seen: string }> {
  const { config, raw } = await loadMigrated();
  const { changes, seen } = await goingBack(name, config, raw);
  return { changes, seen };
}

// Go back to a copy, if it still changes what was said (`seen`). A save like
// any other: what's here now is kept first, as a copy to come back to, and
// `kept` is its name, or null if it couldn't be.
export async function restoreCopy(name: string, seen: string): Promise<{ config: Config; before: Config; kept: string | null }> {
  const result = writes.queue.then(async () => {
    const { config: before, raw } = await loadMigrated();
    const plan = await goingBack(name, before, raw);
    if (plan.seen !== seen) throw new ChangedMeanwhileError("The configuration changed meanwhile, so nothing was restored. Look at what would change again.");
    await replaceFile(plan.text, raw, "restore");
    let kept: string | null = null;
    for (const c of await configCopies()) if (kept === null && (await readCopy(c.name)) === raw) kept = c.name;
    return { config: plan.config, before, kept };
  });
  writes.queue = result.catch(() => undefined);
  return result;
}
