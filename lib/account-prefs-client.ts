// The browser's half of keeping preferences with the account (#637): read
// this browser's copy, send what changed, and finish sending before the
// page goes or the person signs out. The page-load half, which brings the
// account's copy before the first paint, is mirrorAccountPrefs.
import {
  ACCOUNT_MARK_KEY,
  ACCOUNT_PREF_KEYS,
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

// What sign-out waits on: the sync's pending send, if a page has one.
let flusher: (() => Promise<void>) | null = null;
export function registerPrefsFlush(f: (() => Promise<void>) | null): void {
  flusher = f;
}
export async function flushAccountPrefs(): Promise<void> {
  await flusher?.().catch(() => undefined);
}
