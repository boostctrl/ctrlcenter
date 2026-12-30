import { shortId } from "./short-id";

// Where a reader has got to in a story (#1433), kept on the device alone, as
// what's read is (lib/reading.ts): which of the text's blocks is at the line
// being read, and how far into it, from 0 to 1. Not how far down the page,
// which is another place on a wider screen or in larger text.
export type StoryPlace = { block: number; into: number };

// By the story's short id, not its link, the newest last. A story read to its
// end, or barely begun, has none.
export type StoryPlaces = readonly (readonly [id: string, block: number, into: number])[];
export const PLACES_KEEP = 200;

export function placeOf(places: StoryPlaces, key: string): StoryPlace | null {
  const id = shortId(key);
  const kept = places.find(([of]) => of === id);
  return kept ? { block: kept[1], into: kept[2] } : null;
}

export function rememberPlace(places: StoryPlaces, key: string, place: StoryPlace | null): StoryPlaces {
  const id = shortId(key);
  const others = places.filter(([of]) => of !== id);
  return place ? [...others, [id, place.block, Math.round(place.into * 100) / 100] as const].slice(-PLACES_KEEP) : others;
}

// The stored list, or what can be read of it.
export function parsePlaces(raw: string | null): StoryPlaces {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((p): p is [string, number, number] => Array.isArray(p) && typeof p[0] === "string" && Number.isInteger(p[1]) && p[1] >= 0 && typeof p[2] === "number" && p[2] >= 0 && p[2] <= 1)
      .map(([id, block, into]) => [id, block, into] as const)
      .slice(-PLACES_KEEP);
  } catch {
    return [];
  }
}

// Where `line` falls among blocks laid out from top to bottom: in the first
// that ends below it, or at its start when it falls in the space over it.
export function placeAt(blocks: readonly { top: number; bottom: number }[], line: number): StoryPlace | null {
  const block = blocks.findIndex((b) => b.bottom > line);
  if (block === -1) return null;
  const { top, bottom } = blocks[block];
  return { block, into: Math.max(0, (line - top) / (bottom - top)) };
}
