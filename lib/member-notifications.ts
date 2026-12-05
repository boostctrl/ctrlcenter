// Each person's own notifications (#635), while an admin lets members be
// notified (settings.alerts.members): the apps they follow, whether they
// want the site's maintenance and announcements, and the feed their bell
// opens. One file per account in `notifications/` beside config.yaml, as
// `prefs/` keeps their look (#637), so config.yaml stays the admin's.
//
// Written atomically and 0600, one write per account at a time, and cached
// once read: the bell asks for its count on every page.
import fs from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "./config/files";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import { USER_ID_PATTERN } from "./schema/auth";

const DIR_NAME = "notifications";
const FILE_VERSION = 1;

// The feed keeps a month, and at most this many.
export const FEED_MAX = 100;
export const FEED_DAYS = 30;
const FEED_MS = FEED_DAYS * 24 * 60 * 60 * 1000;
// Bounds what a hand-edited file can make the bell and the alerts read.
export const MAX_FOLLOWED = 500;

// An app went down or came back; a maintenance window began on an app they
// follow, or on the whole site; an announcement went up.
export const FEED_KINDS = ["down", "up", "maintenance", "announcement"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

export type FeedEntry = {
  id: string;
  at: number;
  kind: FeedKind;
  title: string;
  // A line under the title: how long an app was down, an announcement's
  // words, when a window ends.
  detail?: string;
  // The app it's about, by id.
  app?: string;
  // When maintenance or an announcement ends, shown in the reader's zone.
  until?: number;
};

// Their email (#635): off until they turn it on, and only to an address
// that answered the code sent to it. The code is kept hashed, for a while,
// and for a few tries.
export type MemberEmail = {
  on: boolean;
  address: string;
  confirmed: boolean;
  code?: string;
  codeAt?: number;
  tries?: number;
  // How many codes went out today (by `day`, a UTC date), so the site's
  // server can't be made to send many.
  sent?: number;
  day?: string;
};

// Quiet hours (#541), their own: email waits through them and goes as one
// summary when they end. The bell keeps counting.
export type MemberQuiet = { enabled: boolean; start: string; end: string };

export type MemberNotifications = {
  // The apps they're told about, by id; each still has to be one they can
  // see when it goes down.
  apps: string[];
  // Maintenance and announcements: a window on an app they follow always
  // comes; this adds the ones for the whole site and the announcements.
  announcements: boolean;
  feed: FeedEntry[];
  // When they last opened the feed: what came after is unread.
  readAt: number;
  email: MemberEmail;
  quiet: MemberQuiet;
};

export const NO_EMAIL: MemberEmail = { on: false, address: "", confirmed: false };
export const NO_QUIET: MemberQuiet = { enabled: false, start: "22:00", end: "07:00" };
export const NO_NOTIFICATIONS: MemberNotifications = { apps: [], announcements: true, feed: [], readAt: 0, email: NO_EMAIL, quiet: NO_QUIET };

// A plain address: something@somewhere.tld, without spaces or a second @.
export const EMAIL_PATTERN = /^[^\s@<>(),;:"]{1,64}@[^\s@<>(),;:"]{1,190}\.[^\s@<>(),;:".]{2,}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function cleanEmail(v: unknown): MemberEmail {
  const e = v as Partial<MemberEmail> | null;
  if (!e || typeof e !== "object") return NO_EMAIL;
  // When the last code went out, and how many today: kept whatever becomes
  // of the address, so removing it doesn't lift the limits.
  const codeAt = num(e.codeAt);
  const counters = {
    ...(codeAt !== undefined ? { codeAt } : {}),
    ...(typeof e.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.day) ? { day: e.day, sent: num(e.sent) ?? 0 } : {}),
  };
  const address = typeof e.address === "string" && EMAIL_PATTERN.test(e.address) ? e.address : "";
  if (!address) return { ...NO_EMAIL, ...counters };
  const confirmed = e.confirmed === true;
  const code = typeof e.code === "string" && /^[0-9a-f]{64}$/.test(e.code) && codeAt !== undefined ? e.code : undefined;
  return {
    on: confirmed && e.on === true,
    address,
    confirmed,
    ...(code ? { code, tries: num(e.tries) ?? 0 } : {}),
    ...counters,
  };
}

function cleanQuiet(v: unknown): MemberQuiet {
  const q = v as Partial<MemberQuiet> | null;
  if (!q || typeof q !== "object") return NO_QUIET;
  return {
    enabled: q.enabled === true,
    start: typeof q.start === "string" && CLOCK.test(q.start) ? q.start : NO_QUIET.start,
    end: typeof q.end === "string" && CLOCK.test(q.end) ? q.end : NO_QUIET.end,
  };
}

type State = {
  cache: Map<string, MemberNotifications>;
  writing: Map<string, Promise<unknown>>;
};
const state = globalSingleton<State>("__ctrlcenterMemberNotifications", () => ({ cache: new Map(), writing: new Map() }));

// Resolved lazily so tests can point CONFIG_PATH at a scratch directory.
function dir(): string {
  const configPath =
    process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), DIR_NAME);
}
function fileOf(id: string): string {
  // An account id is a slug, checked again here since it names a file.
  if (!USER_ID_PATTERN.test(id)) throw new Error(`Not an account id: ${id}`);
  return path.join(/* turbopackIgnore: true */ dir(), `${id}.json`);
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function cleanEntry(v: unknown): FeedEntry | null {
  const e = v as Partial<FeedEntry> | null;
  if (!e || typeof e !== "object") return null;
  if (typeof e.id !== "string" || !e.id || typeof e.at !== "number" || !Number.isFinite(e.at)) return null;
  if (!(FEED_KINDS as readonly string[]).includes(e.kind as string)) return null;
  const title = text(e.title, 200);
  if (!title) return null;
  const detail = text(e.detail, 500);
  const app = text(e.app, 200);
  const until = typeof e.until === "number" && Number.isFinite(e.until) ? e.until : undefined;
  return {
    id: e.id.slice(0, 64),
    at: e.at,
    kind: e.kind as FeedKind,
    title,
    ...(detail ? { detail } : {}),
    ...(app ? { app } : {}),
    ...(until !== undefined ? { until } : {}),
  };
}

// The newest first, a month of them at most, and no more than FEED_MAX.
export function trimFeed(feed: readonly FeedEntry[], now = Date.now()): FeedEntry[] {
  return [...feed]
    .filter((e) => now - e.at <= FEED_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, FEED_MAX);
}

// What a file holds, with anything a hand edit or another version left in
// it dropped.
export function cleanNotifications(input: unknown, now = Date.now()): MemberNotifications {
  const v = input as Partial<MemberNotifications> | null;
  if (!v || typeof v !== "object") return { ...NO_NOTIFICATIONS };
  const apps = Array.isArray(v.apps)
    ? [...new Set(v.apps.filter((a): a is string => typeof a === "string" && a.length > 0 && a.length <= 200))].slice(0, MAX_FOLLOWED)
    : [];
  const feed = Array.isArray(v.feed) ? v.feed.map(cleanEntry).filter((e): e is FeedEntry => e !== null) : [];
  return {
    apps,
    announcements: typeof v.announcements === "boolean" ? v.announcements : true,
    feed: trimFeed(feed, now),
    readAt: typeof v.readAt === "number" && Number.isFinite(v.readAt) ? v.readAt : 0,
    email: cleanEmail(v.email),
    quiet: cleanQuiet(v.quiet),
  };
}

// How many the bell counts.
export const unreadCount = (n: Pick<MemberNotifications, "feed" | "readAt">): number => n.feed.filter((e) => e.at > n.readAt).length;

async function readFromDisk(id: string): Promise<MemberNotifications> {
  let raw: string;
  try {
    raw = await fs.readFile(fileOf(id), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`couldn't read the notifications of ${id}: ${errorReason(e)}`);
    return { ...NO_NOTIFICATIONS };
  }
  try {
    return cleanNotifications((JSON.parse(raw) as { values?: unknown } | null)?.values);
  } catch {
    log.warn(`the notifications of ${id} aren't readable JSON; they start afresh`);
    return { ...NO_NOTIFICATIONS };
  }
}

async function load(id: string): Promise<MemberNotifications> {
  const cached = state.cache.get(id);
  if (cached) return cached;
  const values = await readFromDisk(id);
  state.cache.set(id, values);
  return values;
}

// One account's writes, in order; each sees the one before it.
function queue<T>(id: string, task: () => Promise<T>): Promise<T> {
  const prev = state.writing.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  state.writing.set(id, next);
  const done = () => {
    if (state.writing.get(id) === next) state.writing.delete(id);
  };
  next.then(done, done);
  return next;
}

async function store(id: string, values: MemberNotifications): Promise<void> {
  await fs.mkdir(dir(), { recursive: true, mode: 0o700 });
  await writeFileAtomic(fileOf(id), JSON.stringify({ version: FILE_VERSION, values }));
  state.cache.set(id, values);
}

// An account's choices and feed, as stored, or the defaults.
export function readMemberNotifications(id: string): Promise<MemberNotifications> {
  const cached = state.cache.get(id);
  if (cached) return Promise.resolve(cached);
  return queue(id, () => load(id));
}

// Change an account's choices, or its feed, from what it holds now.
export function updateMemberNotifications(
  id: string,
  change: (current: MemberNotifications) => MemberNotifications
): Promise<MemberNotifications> {
  return queue(id, async () => {
    const next = cleanNotifications(change(await load(id)));
    await store(id, next);
    return next;
  });
}

// Add entries to each account's feed: one write per account.
export async function addToFeeds(entries: ReadonlyMap<string, FeedEntry[]>, now = Date.now()): Promise<void> {
  await Promise.all(
    [...entries].map(([id, add]) =>
      add.length === 0
        ? Promise.resolve()
        : updateMemberNotifications(id, (n) => ({ ...n, feed: trimFeed([...add, ...n.feed], now) })).catch((e) =>
            log.warn(`couldn't add to the notifications of ${id}: ${errorReason(e)}`)
          )
    )
  );
}

// When the account goes: its notifications go with it.
export function removeMemberNotifications(id: string): Promise<void> {
  return queue(id, async () => {
    await fs.rm(fileOf(id), { force: true });
    state.cache.delete(id);
  });
}

// The files of accounts that are no longer there, so a new account with
// the same id doesn't inherit the last person's.
export async function pruneMemberNotifications(ids: readonly string[]): Promise<void> {
  const known = new Set(ids);
  let files: string[];
  try {
    files = await fs.readdir(dir());
  } catch {
    return;
  }
  for (const f of files) {
    const id = f.endsWith(".json") ? f.slice(0, -5) : "";
    if (USER_ID_PATTERN.test(id) && !known.has(id)) await removeMemberNotifications(id);
  }
}

// What a backup keeps of an account's notifications (#724): its choices,
// not its feed, which is history and fills again as things happen, nor a
// code waiting to be entered. Its email address is personal, so it rides
// only in a backup with secrets, beside the email channel's server and From
// it would need; confirmed there, it stays confirmed.
export type BundledNotifications = {
  apps: string[];
  announcements: boolean;
  quiet: MemberQuiet;
  email?: { address: string; confirmed: boolean; on: boolean };
};

function choicesOf(n: MemberNotifications, withEmail: boolean): BundledNotifications {
  const { address, confirmed, on } = n.email;
  return {
    apps: n.apps,
    announcements: n.announcements,
    quiet: n.quiet,
    ...(withEmail && address ? { email: { address, confirmed, on } } : {}),
  };
}

const DEFAULT_CHOICES = JSON.stringify(choicesOf(NO_NOTIFICATIONS, true));

// Each account's choices, for the ones that have made any. Read as they
// stand without being kept: a backup isn't a reason to hold every account's
// in memory.
export async function exportMemberNotifications(ids: readonly string[], withEmail: boolean): Promise<Record<string, BundledNotifications>> {
  const out: Record<string, BundledNotifications> = {};
  for (const id of ids) {
    const n = await (state.cache.get(id) ? readMemberNotifications(id) : readFromDisk(id)).catch(() => null);
    if (!n) continue;
    const choices = choicesOf(n, withEmail);
    if (JSON.stringify(choicesOf(n, true)) !== DEFAULT_CHOICES) out[id] = choices;
  }
  return out;
}

// A backup's choices, cleaned as a file's are; null for a bundle that isn't
// one.
export function parseBundledNotifications(input: unknown): Record<string, BundledNotifications> | null {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Record<string, BundledNotifications> = {};
  for (const [id, values] of Object.entries(input)) {
    if (!USER_ID_PATTERN.test(id) || !values || typeof values !== "object") return null;
    const n = cleanNotifications(values);
    out[id] = choicesOf(n, "email" in values);
  }
  return out;
}

// Put a backup's choices back for the accounts the instance has. Each keeps
// its own feed; one the backup has no address for keeps its own too.
export async function importMemberNotifications(bundle: Record<string, BundledNotifications>, ids: readonly string[]): Promise<void> {
  const known = new Set(ids);
  for (const [id, b] of Object.entries(bundle)) {
    if (!known.has(id)) continue;
    await updateMemberNotifications(id, (cur) => ({
      ...cur,
      apps: b.apps,
      announcements: b.announcements,
      quiet: b.quiet,
      ...(b.email ? { email: { ...NO_EMAIL, ...b.email, on: b.email.confirmed && b.email.on } } : {}),
    }));
  }
}

// For the tests: forget what's cached.
export function resetMemberNotificationsCache(): void {
  state.cache.clear();
  state.writing.clear();
}
