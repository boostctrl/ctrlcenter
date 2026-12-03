// A copy of someone's preferences in three short lines (#637), for the
// question asked when a browser's own choices meet an account's: which
// theme in which mode, the density, units and place, and the favorites.
import {
  ACTIVE_THEME_KEY,
  DENSITY_KEY,
  FAVORITES_KEY,
  PACK_KEY,
  PREFS_KEY,
  THEMES_KEY,
  sanitizeCustomTheme,
  sanitizeModeColors,
  sanitizePrefs,
} from "./prefs";
import { BASE_THEMES, DENSITIES, colorSetsEqual, packByRef, type ModeColors, type ThemePack } from "./theme";
import { MODE_KEY, type AccountPrefs } from "./account-prefs-keys";

// A look's background (absent: the stylesheet's) and accent in one mode.
export type Swatch = { background?: string; accent: string };

// The stylesheet's own backgrounds (app/globals.css :root and .theme-light),
// for a site theme that doesn't set one; keep them in step.
export const STYLESHEET_BACKGROUND = { dark: "#06070d", light: "#eceef3" } as const;

export type PrefsSummary = {
  look: string;
  setup: string;
  favorites: string[];
  // The look's colors in the mode it shows, for a swatch.
  swatch: Swatch | null;
};

const json = (s: string | undefined): unknown => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

const sameColors = (a: ModeColors, b: ModeColors) => colorSetsEqual(a.dark, b.dark) && colorSetsEqual(a.light, b.light);

export function summarizePrefs(
  values: AccountPrefs,
  opts: { packs: readonly ThemePack[]; deviceDark: boolean; site?: { dark: Swatch; light: Swatch } }
): PrefsSummary {
  const mode = values[MODE_KEY];
  const dark = mode === "light" ? false : mode === "dark" ? true : opts.deviceDark;
  const m = dark ? "dark" : "light";

  const colors = sanitizeModeColors(json(values[ACTIVE_THEME_KEY]));
  const packRef = (json(values[PACK_KEY]) as Record<string, unknown> | null)?.[m];
  const pack = typeof packRef === "string" ? packByRef(opts.packs, packRef) : undefined;
  const saved = Array.isArray(json(values[THEMES_KEY]))
    ? (json(values[THEMES_KEY]) as unknown[]).flatMap((t) => sanitizeCustomTheme(t) ?? [])
    : [];
  const name = pack
    ? pack.name
    : colors
      ? (saved.find((t) => sameColors(t, colors)) ?? BASE_THEMES.find((t) => sameColors(t, colors)))?.name ?? "Your own colors"
      : "The site's theme";
  const modeWord = mode === "light" || mode === "dark" ? mode : mode === "system" ? "following the device" : null;
  const shown = pack ?? colors;

  const prefs = sanitizePrefs(json(values[PREFS_KEY]));
  const densityId = (json(values[DENSITY_KEY]) as Record<string, unknown> | null)?.[m];
  const setup = [
    DENSITIES.find((d) => d.id === densityId)?.name,
    prefs.units === "imperial" ? "°F" : prefs.units === "metric" ? "°C" : undefined,
    prefs.location?.label,
  ].filter(Boolean);

  const favorites = json(values[FAVORITES_KEY]);
  return {
    look: modeWord ? `${name}, ${modeWord}` : name,
    setup: setup.length ? setup.join(" · ") : "The site's settings",
    favorites: Array.isArray(favorites) ? favorites.filter((f): f is string => typeof f === "string") : [],
    swatch: shown
      ? { background: shown[m].background, accent: shown[m].accentFrom }
      : opts.site
        ? { background: opts.site[m].background ?? STYLESHEET_BACKGROUND[m], accent: opts.site[m].accent }
        : null,
  };
}

// "Sonarr, Radarr, Grafana" or "Sonarr, Radarr, Grafana and 2 more", by
// the names of the apps this person can see; ids that aren't one are left
// out.
export function favoriteNames(ids: string[], names: Record<string, string>): string {
  const known = ids.map((id) => names[id]).filter((n): n is string => Boolean(n));
  return known.length <= 3 ? known.join(", ") : `${known.slice(0, 3).join(", ")} and ${known.length - 3} more`;
}
