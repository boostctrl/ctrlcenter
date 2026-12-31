// The word of `known` that `word` was probably meant to be, or null: a slip
// away from it, or two in a word of six letters or more that starts the same;
// or only its capitals and dashes. A misspelled setting is easier to miss than
// one that isn't valid, so whoever is told of it is told this too (#1459).
// Apart from ./unknown.ts, as a page can import this one.
import type { UnknownKey } from "./unknown";

export function nearest(word: string, known: readonly string[]): string | null {
  const plain = (s: string) => s.toLowerCase().replace(/[_-]/g, "");
  const w = plain(word);
  let best: { word: string; slips: number } | null = null;
  for (const k of known) {
    const p = plain(k);
    const slips = slipsBetween(w, p);
    const shorter = Math.min(w.length, p.length);
    // Two letters are one slip from too many words to say so.
    const most = shorter < 3 ? 0 : shorter < 6 || w[0] !== p[0] ? 1 : 2;
    if (slips <= most && (!best || slips < best.slips)) best = { word: k, slips };
  }
  return best?.word ?? null;
}

// How many slips of the keyboard one word is from another: a letter too many,
// one missing, a wrong one, or two swapped.
function slipsBetween(a: string, b: string): number {
  let [older, old]: number[][] = [[], Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(old[j] + 1, row[j - 1] + 1, old[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    [older, old] = [old, row];
  }
  return old[b.length];
}

// An unknown key, for the log and the Overview: "settings.tittle: did you mean
// title?", and what it comes to where that's known.
export const unknownLine = (k: Pick<UnknownKey, "what" | "like" | "seen">) =>
  k.like ? `${k.what}: did you mean ${k.like}?${k.seen ? ` As written it does nothing, so ${k.seen}` : ""}` : k.what;
