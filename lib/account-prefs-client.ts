// The browser's half of keeping preferences with the account (#637): read
// this browser's copy, send what changed, and finish sending before the
// page goes or the person signs out. The page-load half, which brings the
// account's copy before the first paint, is mirrorAccountPrefs.
import {
  ACCOUNT_MARK_KEY,
  ACCOUNT_PREF_KEYS,
  PENDING_KEY,
  type AccountPrefs,
  type AccountPrefsBoot,
} from "./account-prefs-keys";

declare global {
  interface Window {
    __ccAccountPrefs?: AccountPrefsBoot;
  }
}

export function readLocalPrefs(): AccountPrefs {
  const out: AccountPrefs = {};
  try {
    for (const k of ACCOUNT_PREF_KEYS) {
      const v = window.localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  } catch {
    // Storage refused: nothing to send.
  }
  return out;
}

export function writeLocalPrefs(values: AccountPrefs): void {
  try {
    for (const k of ACCOUNT_PREF_KEYS) {
      const v = values[k];
      if (typeof v === "string") window.localStorage.setItem(k, v);
      else window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function markAccount(id: string): void {
  try {
    window.localStorage.setItem(ACCOUNT_MARK_KEY, id);
  } catch {
    // ignore
  }
}

// The keys this browser changed for `id` that the account hasn't confirmed
// (#654), kept across a reload.
export function readPending(id: string): string[] {
  try {
    const p = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as { id?: unknown; keys?: unknown } | null;
    return p && p.id === id && Array.isArray(p.keys) ? p.keys.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function writePending(id: string, keys: string[]): void {
  try {
    if (keys.length === 0) window.localStorage.removeItem(PENDING_KEY);
    else window.localStorage.setItem(PENDING_KEY, JSON.stringify({ id, keys }));
  } catch {
    // ignore
  }
}

export function addPending(id: string, keys: string[]): void {
  if (keys.length === 0) return;
  writePending(id, [...new Set([...readPending(id), ...keys])]);
}

// The keys the account now holds as this browser has them: confirmed, unless
// they changed again while the send was out.
export function settlePending(id: string, sent: Record<string, string | null>): void {
  const now = readLocalPrefs();
  const confirmed = (k: string) => k in sent && (sent[k] ?? undefined) === now[k as keyof AccountPrefs];
  writePending(
    id,
    readPending(id).filter((k) => !confirmed(k))
  );
}

export function clearPending(): void {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

// The keys whose values differ, as a PATCH body's values (null: gone).
export function prefsDiff(from: AccountPrefs, to: AccountPrefs): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of ACCOUNT_PREF_KEYS) {
    if (from[k] !== to[k]) out[k] = to[k] ?? null;
  }
  return out;
}

// The favorites of two copies together, the account's first (#637: "add
// this browser's favorites to yours").
export function mergeFavorites(account: string | undefined, browser: string | undefined): string | undefined {
  const list = (s: string | undefined): string[] => {
    try {
      const a: unknown = s ? JSON.parse(s) : [];
      return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  const merged = [...new Set([...list(account), ...list(browser)])];
  return merged.length ? JSON.stringify(merged) : account;
}

export type SendResult = "ok" | "too-large" | "failed";

export async function sendPrefs(
  method: "PUT" | "PATCH",
  values: Record<string, string | null>,
  opts: { keepalive?: boolean } = {}
): Promise<{ result: SendResult; message?: string }> {
  try {
    const res = await fetch("/api/account/prefs", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ values }),
      keepalive: opts.keepalive,
    });
    if (res.ok) return { result: "ok" };
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { result: res.status === 413 ? "too-large" : "failed", message: body?.error };
  } catch {
    return { result: "failed" };
  }
}

// What a flush did: sent (or nothing to send), refused as too large, failed,
// or nothing to flush through, the page not syncing (a visitor, or the
// account's question unanswered).
export type FlushResult = SendResult | "inactive";

// What sign-out and Save now wait on: the sync's pending send, if a page
// has one.
let flusher: (() => Promise<SendResult>) | null = null;
export function registerPrefsFlush(f: (() => Promise<SendResult>) | null): void {
  flusher = f;
}
export async function flushAccountPrefs(): Promise<FlushResult> {
  if (!flusher) return "inactive";
  return flusher().catch((): SendResult => "failed");
}
