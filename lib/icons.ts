// Resolves an icon value from config into a renderable image URL.
//
// An icon value is either:
//  - a full URL (http/https) supplied by the user as a custom icon, or
//  - a slug from the dashboard-icons set, a large community-maintained
//    collection of self-hosted app/service logos (svg).
//
// Slugs resolve to this app's own proxy-cache route (#128), not the CDN: the
// server fetches an icon once, stores it in the data volume, and serves it
// locally from then on — so icons in use render offline and a CDN hiccup
// can't blank them. Only the picker's BROWSE list (tree.json below) still
// reaches the CDN directly, since browsing the whole set is inherently an
// online activity.
const ICON_PROXY_BASE = "/api/icons/cdn";

// CtrlCenter's own icon, which it serves itself.
export const OWN_ICON = "/icon.svg";

// Lightweight index of every available icon slug (the repo's tree.json lists
// the svg filenames). Fetched once and cached for the admin icon browser.
const ICON_TREE_URL =
  "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/tree.json";

// Per-icon metadata; the `colors` field names the variant slugs to use on a
// light or dark background (when an icon ships themed variants), so logos stay
// legible in both themes. Most icons have no variants and just use the base.
// `faint` is the card, dark or light, an icon hardly shows on (#1328). Served
// through the same server-side cache as the icons (lib/icon-cache.ts
// compactIconMetadata). A browser keeps it for a day: the number is for one
// that has it from before what's in it changed.
const ICON_METADATA_URL = "/api/icons/metadata?v=2";

let cachedSlugs: string[] | null = null;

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

// How long the picker waits before asking for the list again when the CDN
// refuses it (a 403 or a 5xx): jsDelivr sometimes turns a file down and
// serves it a moment later (#1084, #1093).
const TREE_RETRY_PAUSE_MS = 1_000;

export async function fetchIconSlugs(): Promise<string[]> {
  if (cachedSlugs) return cachedSlugs;
  let res = await fetch(ICON_TREE_URL);
  if (res.status === 403 || res.status >= 500) {
    await new Promise((resolve) => setTimeout(resolve, TREE_RETRY_PAUSE_MS));
    res = await fetch(ICON_TREE_URL);
  }
  if (!res.ok) throw new Error("Failed to load icon list");
  const tree = await res.json();
  const svg: unknown = tree?.svg;
  const cdn = Array.isArray(svg)
    ? svg
        .filter((f): f is string => typeof f === "string")
        .map((f) => f.replace(/\.svg$/, ""))
    : [];
  cachedSlugs = cdn.sort();
  return cachedSlugs;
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
// to the base icon when there's no themed variant.
export function resolveThemedIconUrl(
  icon: string,
  metadata: IconMetadata,
  surfaceIsLight: boolean
): string | null {
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (isCustomIconUrl(trimmed)) return trimmed;
  const slug = slugify(trimmed);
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
  return metadata[url.slice(ICON_PROXY_BASE.length + 1)]?.faint === (surfaceIsLight ? "light" : "dark");
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}
