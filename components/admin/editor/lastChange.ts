// The change an app's or a bookmark's editor sent as its page was going
// (#1532). Nobody hears its answer: the next page may be drawn from before it
// was stored, and where it was refused, it was gone without a word. Kept in the
// tab for that page, which sends it once more: one that's stored already changes
// nothing, as only what differs from `was` is taken in.
const KEY = "ctrlcenter:last-change";
// How long after it one is still that page.
const FOR_MS = 15_000;

export type LastChange = { url: string; id: string; name: string; body: Record<string, unknown> };

export function keepLastChange(change: LastChange): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...change, at: Date.now() }));
  } catch {
    // As it was without this.
  }
}

export function dropLastChange(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {}
}

// This list's, once.
export function takeLastChange(url: string): LastChange | null {
  try {
    const last = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as (LastChange & { at: number }) | null;
    if (!last || last.url !== url) return null;
    dropLastChange();
    return Date.now() - last.at < FOR_MS ? last : null;
  } catch {
    return null;
  }
}
