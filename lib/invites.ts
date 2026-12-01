// One-time links that let a person choose their own password (#579): an
// invite for a new account, made in place of a first password the admin
// would have to invent and hand over, and a reset link for an account that
// has lost its password.
//
// Kept in invites.json beside config.yaml, not in it, like the API tokens
// (lib/api-tokens.ts): the file holds a hash of each link's token, never the
// token, which is shown once when the link is made. A link works once, for
// 72 hours, and an account has one at a time: making another replaces it.
//
// The token is "cci_" + an 8-character id + a 40-character secret (160 bits).
import fs from "fs/promises";
import path from "path";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";

export type InvitePurpose = "invite" | "reset";
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^cci_([0-9a-f]{8})_([0-9a-f]{40})$/;

export type InviteRecord = {
  id: string;
  account: string;
  purpose: InvitePurpose;
  // sha256 of the whole token, hex.
  hash: string;
  createdAt: number;
  expiresAt: number;
  // The admin who made it.
  createdBy: string;
};
// What any list shows: everything but the hash.
export type InviteView = Omit<InviteRecord, "hash">;

const FILE_NAME = "invites.json";

type Store = { file: string; invites: Map<string, InviteRecord>; loaded: Promise<void> | null; writes: Promise<void> };
const stores = globalSingleton("__ctrlcenterInvites", () => new Map<string, Store>());

// Resolved per call so tests can point CONFIG_PATH at a scratch directory;
// every join marked as a runtime path, so the build never traces it.
function storePath(): string {
  const configPath =
    process.env.CONFIG_PATH ||
    path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), FILE_NAME);
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

function isRecord(v: unknown): v is InviteRecord {
  const r = v as Record<string, unknown> | null;
  return (
    !!r &&
    typeof r.id === "string" &&
    typeof r.account === "string" &&
    (r.purpose === "invite" || r.purpose === "reset") &&
    typeof r.hash === "string" &&
    typeof r.createdAt === "number" &&
    typeof r.expiresAt === "number" &&
    typeof r.createdBy === "string"
  );
}

async function ready(): Promise<Store> {
  const file = storePath();
  let store = stores.get(file);
  if (!store) {
    store = { file, invites: new Map(), loaded: null, writes: Promise.resolve() };
    stores.set(file, store);
  }
  const s = store;
  s.loaded ??= (async () => {
    try {
      const parsed = JSON.parse(await fs.readFile(s.file, "utf8")) as { invites?: unknown[] };
      for (const i of parsed.invites ?? []) if (isRecord(i)) s.invites.set(i.id, i);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") log.warn(`invites file unreadable: ${errorReason(e)}`);
    }
  })();
  await s.loaded;
  return s;
}

// The whole list, atomically (temp file + rename, owner-only).
function persist(store: Store): Promise<void> {
  const snapshot = JSON.stringify({ version: 1, invites: [...store.invites.values()] });
  const write = store.writes.then(async () => {
    const tmp = `${store.file}.${process.pid}.tmp`;
    try {
      await fs.mkdir(path.dirname(store.file), { recursive: true });
      await fs.writeFile(tmp, snapshot, { mode: 0o600 });
      await fs.rename(tmp, store.file);
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      log.warn(`can't save invites: ${errorReason(e)}`);
    }
  });
  store.writes = write;
  return write;
}

const view = ({ hash: _h, ...rest }: InviteRecord): InviteView => {
  void _h;
  return rest;
};

// Forget the links that have run out. True when any went.
function prune(store: Store, now: number): boolean {
  let dropped = false;
  for (const [id, i] of store.invites) {
    if (now >= i.expiresAt) {
      store.invites.delete(id);
      dropped = true;
    }
  }
  return dropped;
}

// A new link for `account`, replacing any it had. The token comes back
// once, here; only its hash is kept.
export async function createInvite(
  account: string,
  purpose: InvitePurpose,
  createdBy: string,
  now = Date.now()
): Promise<{ token: string; record: InviteView }> {
  const store = await ready();
  prune(store, now);
  for (const [id, i] of store.invites) if (i.account === account) store.invites.delete(id);
  let id = randomBytes(4).toString("hex");
  while (store.invites.has(id)) id = randomBytes(4).toString("hex");
  const token = `cci_${id}_${randomBytes(20).toString("hex")}`;
  const record: InviteRecord = { id, account, purpose, hash: hashOf(token), createdAt: now, expiresAt: now + INVITE_TTL_MS, createdBy };
  store.invites.set(id, record);
  await persist(store);
  return { token, record: view(record) };
}

// The record a presented token names, unexpired, or null. The comparison is
// of hashes, in constant time.
function match(store: Store, token: string, now: number): InviteRecord | null {
  const m = TOKEN_PATTERN.exec(token);
  if (!m) return null;
  const record = store.invites.get(m[1]);
  if (!record) return null;
  const a = Buffer.from(hashOf(token), "hex");
  const b = Buffer.from(record.hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (now >= record.expiresAt) return null;
  return record;
}

// What a link is for, without using it: for the page that asks for the new
// password.
export async function findInvite(token: string, now = Date.now()): Promise<InviteView | null> {
  const record = match(await ready(), token, now);
  return record ? view(record) : null;
}

// Use a link: it is gone as it is returned, so it works once, however many
// requests arrive with it at the same moment.
export async function consumeInvite(token: string, now = Date.now()): Promise<InviteView | null> {
  const store = await ready();
  const record = match(store, token, now);
  if (!record) return null;
  store.invites.delete(record.id);
  await persist(store);
  return view(record);
}

// Withdraw an account's link: an admin took it back, the account was
// removed, or its password was set some other way. How many went.
export async function revokeInvites(account: string): Promise<number> {
  const store = await ready();
  let n = 0;
  for (const [id, i] of store.invites) {
    if (i.account === account) {
      store.invites.delete(id);
      n++;
    }
  }
  if (n) await persist(store);
  return n;
}

// Withdraw every link an admin made (#616): it was removed, demoted or
// disabled, or changed its password, so a link it handed out (perhaps from
// a stolen session) can't outlive it. How many went.
export async function revokeInvitesBy(admin: string): Promise<number> {
  const store = await ready();
  let n = 0;
  for (const [id, i] of store.invites) {
    if (i.createdBy === admin) {
      store.invites.delete(id);
      n++;
    }
  }
  if (n) await persist(store);
  return n;
}

// Each account's live link, by account, for the admin's list.
export async function pendingInvites(now = Date.now()): Promise<Map<string, InviteView>> {
  const store = await ready();
  if (prune(store, now)) await persist(store);
  return new Map([...store.invites.values()].map((i) => [i.account, view(i)]));
}

// Whether a string looks like one of these tokens.
export const looksLikeInvite = (s: string) => TOKEN_PATTERN.test(s);
