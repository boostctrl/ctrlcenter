import type { Settings } from "@/lib/schema";

// The top-level settings keys whose value differs between what the server was
// last told and the form's current state, as a partial update. The settings
// form autosaves through this instead of PUTting the whole object, because a
// whole-object save from an open admin tab would silently revert anything
// saved elsewhere since it loaded — a layout arranged in the home-page editor,
// a theme promoted from the theme builder, a bookmark category reordered.
// /api/settings merges partial updates key by key, so untouched keys stay as
// the server has them.
export function settingsPatch<T extends object = Settings>(prev: T, next: T): Partial<T> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
      patch[key as string] = BY_KEY.has(key as string) ? changedKeys(prev[key], next[key]) : next[key];
    }
  }
  return patch as Partial<T>;
}

// Sections sent by the keys in them that changed, which /api/settings merges
// into the stored section (#1148). The Media page's: changing who sees it
// from a tab opened before an integration was removed sent its whole list
// of feeds back, the removed one's id with it, and a new integration given
// that id went on a page others see without being ticked.
const BY_KEY: ReadonlySet<string> = new Set(["media"]);

function changedKeys(prev: unknown, next: unknown): unknown {
  const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!plain(prev) || !plain(next)) return next;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(next)) {
    if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) out[k] = next[k];
  }
  return out;
}
