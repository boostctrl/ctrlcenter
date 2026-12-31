import type { AlsoKnown } from "./icon-search";
import { dashedSet, drawnForCard, type IconSetId } from "./icon-sets";

// Resolves an icon value from config into a renderable image URL.
//
// An icon value is either:
//  - a full URL (http/https) supplied by the user as a custom icon, or
//  - a slug from the dashboard-icons set, a large community-maintained
//    collection of self-hosted app/service logos (an SVG, or a PNG where
//    there's no SVG, #1370), or
//  - a slug from one of the other sets, by its prefix (#1418,
//    lib/icon-sets.ts): "mdi-printer", "sh-plex".
//
// Slugs resolve to this app's own proxy-cache route (#128), not the CDN: the
// server fetches an icon once, stores it in the data volume, and serves it
// locally from then on — so icons in use render offline and a CDN hiccup
// can't blank them. The picker's list of names comes through it too, so no
// browser asks the CDN for anything.
const ICON_PROXY_BASE = "/api/icons/cdn";

// CtrlCenter's own icon, which it serves itself.
export const OWN_ICON = "/icon.svg";

// Every icon's name, by its set, for the admin's picker
// (app/api/icons/names).
const ICON_NAMES_URL = "/api/icons/names";

// Per-icon metadata; the `colors` field names the variant slugs to use on a
// light or dark background (when an icon ships themed variants), so logos stay
// legible in both themes. Most icons have no variants and just use the base.
// `faint` is the card, dark or light, an icon hardly shows on (#1328). Served
// through the same server-side cache as the icons (lib/icon-cache.ts
// compactIconMetadata). A browser keeps it for a day: the number is for one
// that has it from before what's in it changed.
const ICON_METADATA_URL = "/api/icons/metadata?v=2";

// A set's icons, by their names in it: without the prefix. `also`: what else
// they go by, where the set says (Material's).
export type IconList = { id: IconSetId; names: string[]; also?: AlsoKnown };

let cachedLists: IconList[] | null = null;

export type IconMetadata = Record<string, { colors?: { light?: string; dark?: string }; faint?: "dark" | "light" }>;

let metadataPromise: Promise<IconMetadata> | null = null;

// Fetched once and cached for the lifetime of the page; failures degrade to an
// empty map so icons just use their base (un-themed) variant.
export function loadIconMetadata(): Promise<IconMetadata> {
  if (!metadataPromise) {
    metadataPromise = fetch(ICON_METADATA_URL)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return metadataPromise;
}

// Fetched once and kept for the life of the page.
export async function fetchIconLists(): Promise<IconList[]> {
  if (cachedLists) return cachedLists;
  const res = await fetch(ICON_NAMES_URL);
  const lists: unknown = res.ok ? (await res.json())?.sets : null;
  if (!Array.isArray(lists)) throw new Error("Failed to load icon list");
  cachedLists = lists as IconList[];
  return cachedLists;
}

// A custom icon supplied by the user rather than a CDN slug: an http(s) URL, an
// inline data: URI, or an app-relative path (e.g. an uploaded icon served from
// /api/icons/...). All are used verbatim.
export function isCustomIconUrl(icon: string): boolean {
  const v = icon.trim();
  return /^(https?:|data:)/i.test(v) || v.startsWith("/");
}

export function resolveIconUrl(icon: string): string | null {
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (isCustomIconUrl(trimmed)) return trimmed;
  return `${ICON_PROXY_BASE}/${slugify(trimmed)}`;
}

// Like resolveIconUrl, but picks the icon's themed variant for the current
// surface when one exists (custom URLs are returned as-is). In the metadata,
// `colors.dark` is the dark-colored asset (for light backgrounds) and
// `colors.light` is the light-colored asset (for dark backgrounds). Falls back
// to the base icon when there's no themed variant. The other sets' are drawn
// for the surface by the server, which is told which it is (#1418), so they
// need no metadata.
export function resolveThemedIconUrl(
  icon: string,
  metadata: IconMetadata,
  surfaceIsLight: boolean
): string | null {
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (isCustomIconUrl(trimmed)) return trimmed;
  const slug = slugify(trimmed);
  if (drawnForCard(slug)) return `${ICON_PROXY_BASE}/${slug}?on=${surfaceIsLight ? "light" : "dark"}`;
  const variant = metadata[slug]?.colors?.[surfaceIsLight ? "dark" : "light"];
  return `${ICON_PROXY_BASE}/${variant || slug}`;
}

// Whether the icon at this URL, one of the two above, hardly shows on the
// surface (#1328): it's then drawn with a thin edge (.app-icon[data-faint],
// app/globals.css). Only the set's icons have been looked at. An uploaded one,
// or one from an address, is drawn as it comes: the app doesn't open pictures
// to look at them.
export function isFaintIcon(url: string, metadata: IconMetadata, surfaceIsLight: boolean): boolean {
  if (!url.startsWith(`${ICON_PROXY_BASE}/`)) return false;
  return metadata[url.slice(ICON_PROXY_BASE.length + 1).split("?")[0]]?.faint === (surfaceIsLight ? "light" : "dark");
}

function slugify(value: string): string {
  return dashedSet(value.trim())
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}
