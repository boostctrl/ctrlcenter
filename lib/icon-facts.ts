// What the server knows of the icon sets' drawings (lib/icon-sets.ts), and
// adds to dashboard-icons' index before a page gets it
// (lib/icon-cache.ts): which icons hardly show on a dark card or on a light
// one, which pairs the index has the wrong way round, and which have a drawing
// the app can't serve (#1370). Measured from the
// drawings by scripts/icon-facts.mjs, which says when to run it again, and
// shipped as names (icon-facts.json). An icon the set has added since isn't
// in it, and is drawn as it comes.

import data from "./icon-facts.json" with { type: "json" };

type Pair = { light?: string; dark?: string };

// An index's pair with the icon's own name taken out: "* *-dark" is the icon
// for `light` and its -dark file for `dark`, "*-light -" a -light file alone.
export function pairOf(slug: string, { light, dark }: Pair): string {
  const part = (name?: string) => (!name ? "-" : name.startsWith(slug) ? `*${name.slice(slug.length)}` : name);
  return `${part(light)} ${part(dark)}`;
}

const names = (lines: string[]) => lines.flatMap((line) => line.split(" "));

const swapped = new Map(Object.entries(data.swapped as Record<string, string[]>).map(([pair, lines]) => [pair, new Set(names(lines))]));

// The icons whose drawing is too large to serve, or one a browser can't draw:
// their PNG is served in its place.
export const PNG_INSTEAD: ReadonlySet<string> = new Set(names(data.asPng));

// The icons whose PNG is no better: they'd show as a letter, so nothing offers
// them.
export const REFUSED_ICONS: ReadonlySet<string> = new Set(names(data.refused));

// selfh.st's icons that hardly show on a card, and have another file for it
// (#1418), by the card.
export const VARIANT_ICONS: Record<"dark" | "light", ReadonlySet<string>> = { dark: new Set(names(data.variant.dark)), light: new Set(names(data.variant.light)) };

// The icons that hardly show, by the card they hardly show on.
export const FAINT_ICONS: Record<"dark" | "light", string[]> = { dark: names(data.faint.dark), light: names(data.faint.light) };

// An index's pair as it should be: `light` the pale drawing, for a dark page.
// It's put right only while the index has it as it was measured, so once the
// set has done it, this does nothing (#1304).
export function rightPair(slug: string, pair: Pair): Pair {
  if (!swapped.get(pairOf(slug, pair))?.has(slug)) return pair;
  return { light: pair.dark ?? slug, dark: pair.light ?? slug };
}
