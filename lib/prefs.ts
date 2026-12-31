// Per-visitor preferences, stored in localStorage. These override the admin
// defaults (timezone, weather location/units) for a single visitor's browser
// only — nothing is written to the server, so any visitor can correct their own
// view without auth and without affecting anyone else.
import {
  DEFAULT_DENSITY,
  DEFAULT_DESIGN,
  DEFAULT_SCENE,
  DEFAULT_SEMANTIC,
  DEFAULT_TUNE,
  isDensity,
  isDesignId,
  isSceneId,
  sanitizeSceneFx,
  sanitizeSemantic,
  sanitizeTune,
  sanitizeWallpaper,
  type ColorSet,
  type SemanticColors,
  type Wallpaper,
  type Density,
  type DesignId,
  type ModeColors,
  type SceneFx,
  type SceneId,
  type ThemePack,
  type Tune,
  cutName,
} from "./theme";
import { keptPlace } from "./weather";
import { DEFAULT_FONT, MAX_FONT_NAME, fontsIn, isFontId, isUploadedFontId, type FontId, type UploadedFont } from "./fonts";
import { iconsEqual, sanitizeIcons, type IconStyle } from "./icon-style";
import { TEXT_SIZE_IDS, sanitizeTypography, typographyEqual, type TextSize, type Typography } from "./typography";
import { missingParts } from "./theme-missing";
import { recordOwnType, type OwnType } from "./theme-schedule";
import { TIME_FORMATS, WEEK_STARTS, isValidTimeZone, type TimeFormat, type WeekStart } from "./datetime";
import { OPEN_APPS, OPEN_STORIES, type OpenApps, type OpenStories } from "./open-apps";

// A value chosen independently per resolved mode. Light and dark each carry their
// own design/scene/font (and colors), so the two can be wholly different themes.
export type ModePair<T> = { dark: T; light: T };

export type Units = "imperial" | "metric";

export type VisitorLocation = {
  latitude: number;
  longitude: number;
  label?: string;
  source: "ip" | "device" | "manual";
};

export type VisitorPrefs = {
  timezone?: string;
  timeFormat?: TimeFormat;
  weekStart?: WeekStart;
  openApps?: OpenApps;
  openStories?: OpenStories;
  units?: Units;
  location?: VisitorLocation;
  // The "Good evening, <name>!" greeting name. Per-visitor (there is no shared
  // server default) so each browser personalizes its own greeting.
  greetingName?: string;
  // Set once the visitor explicitly reset to defaults, so we don't re-run the
  // automatic IP detection on subsequent loads.
  dismissedAuto?: boolean;
};

export const PREFS_KEY = "ctrlcenter:prefs";

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

// Defensively validate whatever is in localStorage; corrupt or tampered data
// must never break the page or smuggle bad values into the weather request.
export function sanitizePrefs(input: unknown): VisitorPrefs {
  if (!input || typeof input !== "object") return {};
  const raw = input as Record<string, unknown>;
  const prefs: VisitorPrefs = {};

  if (
    typeof raw.timezone === "string" &&
    raw.timezone.length <= 100 &&
    isValidTimeZone(raw.timezone)
  ) {
    prefs.timezone = raw.timezone;
  }
  if (typeof raw.greetingName === "string" && raw.greetingName.trim()) {
    prefs.greetingName = raw.greetingName.slice(0, 60);
  }
  if (raw.units === "imperial" || raw.units === "metric") {
    prefs.units = raw.units;
  }
  if (TIME_FORMATS.some((f) => f === raw.timeFormat)) {
    prefs.timeFormat = raw.timeFormat as TimeFormat;
  }
  const weekStart = WEEK_STARTS.find((d) => d === raw.weekStart);
  if (weekStart) prefs.weekStart = weekStart;
  const openApps = OPEN_APPS.find((o) => o === raw.openApps);
  if (openApps) prefs.openApps = openApps;
  const openStories = OPEN_STORIES.find((o) => o === raw.openStories);
  if (openStories) prefs.openStories = openStories;
  if (raw.dismissedAuto === true) {
    prefs.dismissedAuto = true;
  }

  const loc = raw.location as Record<string, unknown> | undefined;
  if (
    loc &&
    isFiniteNumber(loc.latitude) &&
    isFiniteNumber(loc.longitude) &&
    loc.latitude >= -90 &&
    loc.latitude <= 90 &&
    loc.longitude >= -180 &&
    loc.longitude <= 180
  ) {
    const source =
      loc.source === "ip" || loc.source === "device" || loc.source === "manual"
        ? loc.source
        : "manual";
    prefs.location = {
      latitude: loc.latitude,
      longitude: loc.longitude,
      source,
      ...(typeof loc.label === "string" && loc.label
        ? { label: keptPlace(loc.label) }
        : {}),
    };
  }

  return prefs;
}

export function loadPrefs(): VisitorPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    return raw ? sanitizePrefs(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function savePrefs(prefs: VisitorPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode / quota — preferences just won't persist.
  }
}

// --- Favorites ---
// Per-visitor pinned app IDs, surfaced in a Favorites row at the top of the
// dashboard. Stored as a JSON string array (pin order preserved); unknown or
// deleted IDs are ignored at render time. Purely client-side — never written to
// the server config.
export const FAVORITES_KEY = "ctrlcenter:favorites";

export function loadFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids));
  } catch {
    // Private mode / quota — favorites just won't persist.
  }
}

// Whether this browser has pinned any of the apps a board's ambient view
// offers, marked on the view (data-ambient-pins: "some" or "none") by a
// line of script at its start, as the theme is marked: the server can't
// know, and the page's own script reads the favorites only after the first
// the screen shows. The view draws the room for its favorites by it (#904:
// the room came with them, and moved the panels over it), and a bare
// board's clock gives that room back by it; by this board's pins, not any
// (the review of #819: on a tablet with other boards' apps pinned and none
// of this one's, the clock kept their room, over an empty band). "some"
// only for a list with one of them in it, as loadFavorites reads it:
// anything else kept there, or storage that's refused, is nothing pinned.
// Plain script, for an old tablet too, and it leaves no name behind it.
// It runs only from the server's page: React doesn't run a script it
// renders, and the view marks itself once it has read the favorites.
export const PINS_MARK = "data-ambient-pins";
export function pinsScript(offered: readonly string[]): string {
  // Ids from the config, kept from ending the script early.
  const ids = JSON.stringify(offered).replace(/</g, "\\u003c");
  return (
    `(function(){var s=document.currentScript,e=s&&s.parentElement,o=${ids},p;` +
    `try{p=JSON.parse(localStorage.getItem(${JSON.stringify(FAVORITES_KEY)})||"[]")}catch(x){}` +
    `if(e)e.setAttribute(${JSON.stringify(PINS_MARK)},Array.isArray(p)&&p.some(function(i){return typeof i==="string"&&o.indexOf(i)>=0})?"some":"none")})()`
  );
}

// --- Your dashboard (#643) ---
// A signed-in member's own changes to the dashboard, which only they see:
// the apps and the groups of apps (an apps widget, by its id) hidden from
// it, the board the site's address opens for them, and My board: the
// site's widgets they put on a board of their own, in order (absent while
// they have none). One JSON object kept with the account (#637). Ids that
// no longer exist (or a board they can no longer open) are ignored.
export const DASHBOARD_KEY = "ctrlcenter:dashboard";
export type DashboardPrefs = { hiddenApps: string[]; hiddenGroups: string[]; start?: string; mine?: string[] };
export const EMPTY_DASHBOARD: DashboardPrefs = { hiddenApps: [], hiddenGroups: [] };
const MAX_DASHBOARD_IDS = 500;

function idList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const ids = v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200);
  return [...new Set(ids)].slice(0, MAX_DASHBOARD_IDS);
}

export function sanitizeDashboard(raw: unknown): DashboardPrefs {
  if (!raw || typeof raw !== "object") return EMPTY_DASHBOARD;
  const r = raw as Record<string, unknown>;
  const out: DashboardPrefs = { hiddenApps: idList(r.hiddenApps), hiddenGroups: idList(r.hiddenGroups) };
  if (typeof r.start === "string" && r.start.length > 0 && r.start.length <= 200) out.start = r.start;
  if (Array.isArray(r.mine)) out.mine = idList(r.mine);
  return out;
}

export function loadDashboard(): DashboardPrefs {
  if (typeof window === "undefined") return EMPTY_DASHBOARD;
  try {
    const raw = window.localStorage.getItem(DASHBOARD_KEY);
    return raw ? sanitizeDashboard(JSON.parse(raw)) : EMPTY_DASHBOARD;
  } catch {
    return EMPTY_DASHBOARD;
  }
}

export function saveDashboard(d: DashboardPrefs): void {
  if (typeof window === "undefined") return;
  try {
    if (d.hiddenApps.length === 0 && d.hiddenGroups.length === 0 && !d.start && !d.mine) window.localStorage.removeItem(DASHBOARD_KEY);
    else window.localStorage.setItem(DASHBOARD_KEY, JSON.stringify(d));
  } catch {
    // Private mode / quota — the choice just won't persist.
  }
}

// What the first render shows of a signed-in account's own choices
// (#1030), from the account's copy the server read for the page: its time
// zone, clock, weeks, where its apps open and units, its favorites and the rest of its dashboard, so the page
// is first drawn with them rather than the site's, then jumps. The browser's
// copy, read after mount, is the same but for a change still on its way
// here, or a browser keeping its own look and settings (#1020), whose time
// zone and units are its own. Not the weather's place: the server's reading
// of the weather is for the site's, and the two go together.
// And of the look, the choices whose controls the page draws: the mode, which
// read "System", then "Dark" (#1108), Reduce motion and the text size. How it
// looks is painted before that, by the page-load script. `own`: the zone,
// clock and units of a browser keeping its own (lib/own-prefs-cookie.ts),
// whose look the server can't know.
export type FirstLook = { mode?: "light" | "dark" | "system"; reduceMotion?: boolean; textSize?: TextSize };
export type FirstPrefs = { prefs: VisitorPrefs; favorites: string[]; dashboard: DashboardPrefs; look: FirstLook };

// Of the preferences, those the first render shows: also what a browser
// keeping its own puts in its cookie.
export const firstShown = ({ timezone, timeFormat, weekStart, openApps, openStories, units }: VisitorPrefs): VisitorPrefs => ({
  ...(timezone ? { timezone } : {}),
  ...(timeFormat ? { timeFormat } : {}),
  ...(weekStart ? { weekStart } : {}),
  ...(openApps ? { openApps } : {}),
  ...(openStories ? { openStories } : {}),
  ...(units ? { units } : {}),
});

// `own`: those of a browser that keeps its own; `waiting`: those chosen in
// this one, on their way to the account (#1362).
export function firstPrefsOf(values: Readonly<Record<string, string | undefined>>, own: VisitorPrefs | null = null, waiting: VisitorPrefs | null = null): FirstPrefs {
  const json = (s: string | undefined): unknown => {
    try {
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  };
  const favorites = json(values[FAVORITES_KEY]);
  const mode = values["ctrlcenter:theme"];
  const size = TEXT_SIZE_IDS.find((id) => id === values[TEXT_SIZE_KEY]);
  return {
    prefs: own ?? waiting ?? firstShown(sanitizePrefs(json(values[PREFS_KEY]))),
    look: own
      ? {}
      : {
          ...(mode === "light" || mode === "dark" || mode === "system" ? { mode } : {}),
          ...(values[MOTION_KEY] === "reduce" ? { reduceMotion: true } : {}),
          ...(size ? { textSize: size } : {}),
        },
    favorites: Array.isArray(favorites) ? favorites.filter((x): x is string => typeof x === "string") : [],
    dashboard: values[DASHBOARD_KEY] ? sanitizeDashboard(json(values[DASHBOARD_KEY])) : EMPTY_DASHBOARD,
  };
}

export function detectTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

// All IANA zones, for the editor's timezone picker (falls back to empty if the
// runtime doesn't support it).
export function supportedTimezones(): string[] {
  try {
    const fn = (
      Intl as unknown as { supportedValuesOf?: (k: string) => string[] }
    ).supportedValuesOf;
    return fn ? fn("timeZone") : [];
  } catch {
    return [];
  }
}

// --- Custom themes (the theme builder) ---
// A single color set: page background, the "ink" color (text + surfaces/borders
// via opacity), and the accent gradient endpoints. Re-exported from lib/theme.
export type ThemeColors = ColorSet;

// A saved theme bundles a cohesive light+dark color pair with the design, scene
// and font each mode was saved with, so applying it restores two complete,
// independent looks. The unsuffixed fields are the dark-mode parts; the
// `*Light` fields the light-mode parts (colors come from ModeColors' dark/light).
export type CustomTheme = ModeColors & {
  id: string;
  name: string;
  design: DesignId;
  scene: SceneId;
  font: FontId;
  designLight: DesignId;
  sceneLight: SceneId;
  fontLight: FontId;
  // The fine-tune over each mode's design (#326); absent = design untouched.
  tune?: Tune;
  tuneLight?: Tune;
  // Each mode's scene effects (#327); absent = as the scene is designed.
  sceneFx?: SceneFx;
  sceneFxLight?: SceneFx;
  // Typography (#330): a heading font (absent = the body font) and the
  // density (absent = comfortable), per mode.
  headingFont?: FontId;
  headingFontLight?: FontId;
  density?: Density;
  densityLight?: Density;
  // Type settings (#824), per mode; absent = all standard.
  typography?: Typography;
  typographyLight?: Typography;
  // How icons are drawn (#832), one set for both modes; absent = as the app
  // draws them. A look whose modes wear two site themes can have two, and
  // light's is kept beside dark's only then: `{}` is light as the app draws
  // them.
  icons?: IconStyle;
  iconsLight?: IconStyle;
  // Semantic colors (#331), per mode; absent = the stylesheet's.
  status?: SemanticColors;
  statusLight?: SemanticColors;
  // A wallpaper (#333), per mode; absent = none.
  wallpaper?: Wallpaper;
  wallpaperLight?: Wallpaper;
};

// The active custom look's light+dark colors (the resolved mode selects which
// is applied). Per-visitor, stored in localStorage.
export const ACTIVE_THEME_KEY = "ctrlcenter:activeTheme";
// The visitor's saved, named themes.
export const THEMES_KEY = "ctrlcenter:themes";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function sanitizeColors(input: unknown): ColorSet | null {
  if (!input || typeof input !== "object") return null;
  const c = input as Record<string, unknown>;
  const ok = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
  if (ok(c.background) && ok(c.foreground) && ok(c.accentFrom) && ok(c.accentTo)) {
    return {
      background: c.background,
      foreground: c.foreground,
      accentFrom: c.accentFrom,
      accentTo: c.accentTo,
    };
  }
  return null;
}

// A saved theme's name as it's kept: whole (#1094), up to a length nobody
// comes to by naming a theme, past which it's cut between words and ends with
// "…". 3.8.0 and before kept 40 characters of it, and read one of these that
// way. On one line, with its spaces as they're drawn, and with nothing in it
// that isn't: a file or a code can bring characters that turn the words
// around it back to front, or a name of nothing but blanks, which is "".
export const THEME_NAME_MAX = 120;
export function themeName(name: string): string {
  return keptName(name, THEME_NAME_MAX);
}
function keptName(name: string, max: number): string {
  const tidy = tidyName(name);
  return SEEN.test(tidy.replace(FILLERS, "")) ? cutName(tidy, max) : "";
}
const tidyName = (name: string) => name.replace(UNSEEN, "").replace(/\s+/g, " ").trim();
// Whether a name is one that's cut, for whoever gave it to be told.
export const themeNameCut = (name: unknown): boolean => typeof name === "string" && tidyName(name).length > THEME_NAME_MAX;
// Control characters but the ones that are space, zero-width spaces, and the
// marks that set the direction of what follows. Not the joiners an emoji and
// some scripts are written with.
const UNSEEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
// What a theme that came with no name is called: a tile with none can't be told
// from the rest.
export const UNTITLED = "Untitled theme";
// Letters and a symbol that are drawn as a blank: a name may have one, but not
// be made of them.
const FILLERS = /[\u115f\u1160\u2800\u3164\uffa0]/g;
const SEEN = /[\p{L}\p{N}\p{P}\p{S}]/u;

// Parse a light+dark pair. Back-compat: a value saved before looks were
// mode-aware is a single color set — wrap it as both modes so the look still
// applies (it just looks the same in light and dark until re-saved).
export function sanitizeModeColors(input: unknown): ModeColors | null {
  if (!input || typeof input !== "object") return null;
  const c = input as Record<string, unknown>;
  const dark = sanitizeColors(c.dark);
  const light = sanitizeColors(c.light);
  if (dark && light) return { dark, light };
  const flat = sanitizeColors(input);
  return flat ? { dark: flat, light: flat } : null;
}

export function loadActiveTheme(): ModeColors | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_THEME_KEY);
    return raw ? sanitizeModeColors(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

// The saved theme each mode's look was put on from, by name (#1051), kept
// beside the colors: a device that doesn't have the theme, one a browser
// keeps beyond what an account holds (#1023), still names the look. An older
// version reads the colors and leaves the names, and any change to a mode's
// look forgets its name.
export type LookNames = { dark?: string; light?: string };

export function lookNamesOf(input: unknown): LookNames {
  const n = input && typeof input === "object" ? (input as { names?: unknown }).names : null;
  if (!n || typeof n !== "object") return {};
  const out: LookNames = {};
  for (const m of ["dark", "light"] as const) {
    const v = (n as Record<string, unknown>)[m];
    const name = typeof v === "string" && themeName(v);
    if (name) out[m] = name;
  }
  return out;
}

// The theme a mode's look was put on from, where no theme of that name is
// kept in this browser (#1051); one that is, is named by matching it.
export function nameFromElsewhere(names: LookNames, mode: "dark" | "light", saved: readonly { name: string }[]): string | null {
  const name = names[mode];
  return name && !saved.some((t) => t.name === name) ? name : null;
}

export function loadActiveThemeNames(): LookNames {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ACTIVE_THEME_KEY);
    return raw ? lookNamesOf(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

// The theme last put on each mode, by its ref (wornTheme's packRef and
// savedRef), kept beside the colors as `from` (#1197). Several themes can
// have one look: a site copy of a theme of yours, a duplicate, a theme saved
// unchanged from a site's. This says which of them it is, and nothing more:
// a look that's since become something else isn't that theme for it. An
// older version leaves it out.
export type PutOn = { dark?: string; light?: string };

export function putOnOf(input: unknown): PutOn {
  const from = input && typeof input === "object" ? (input as { from?: unknown }).from : null;
  if (!from || typeof from !== "object") return {};
  const out: PutOn = {};
  for (const m of ["dark", "light"] as const) {
    const v = (from as Record<string, unknown>)[m];
    if (typeof v === "string" && v) out[m] = v.slice(0, 200);
  }
  return out;
}

export function loadPutOn(): PutOn {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ACTIVE_THEME_KEY);
    return raw ? putOnOf(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

// A look of the reader's own that's kept and not worn, by the name of the
// theme it was put on from, "" for one that came from none: under "themes
// only" (#1371) the site's stands in for it, and nothing said where it went.
export function loadWaitingLooks(): LookNames {
  const [colors, names, from] = [loadActiveTheme(), loadActiveThemeNames(), loadPutOn()];
  const out: LookNames = {};
  if (!colors) return out;
  for (const m of ["dark", "light"] as const) {
    if (names[m] || !/^(?:site$|pack:|before:)/.test(from[m] ?? "")) out[m] = names[m] ?? "";
  }
  return out;
}

export const packRef = (key: string) => `pack:${key}`;
export const savedRef = (id: string) => `saved:${id}`;
// A site theme as it was before an update gave it another look (#1381): put on
// by then and kept, which the theme's own ref would say it isn't.
export const beforeRef = (key: string) => `before:${key}`;
// A look whose theme has been deleted: it stays as it is, and isn't another
// theme that happens to look the same.
export const GONE_REF = "gone";
// The site's own look, which changes were made straight over (#1353).
export const SITE_REF = "site";
// A theme started from the blank one with New theme (#1390), until it's saved
// or another goes on: a look of your own, whatever it's like, and not a theme
// that has the same parts.
export const NEW_REF = "new";

// The parts of a mode's look that a palette changes, as they're stored: null
// where nothing was chosen, so the site's shows (#937).
export type ColorParts = {
  colors: ColorSet | null;
  accent: AccentColors | null;
  // The saved theme the colors came from (LookNames).
  name?: string;
  sceneFx: SceneFxChoice | null;
  status: StatusChoice | null;
};

// What a mode wore when a palette went on over it, for the way back and to
// name the look by (#937). Kept beside the colors it's under, as the names
// are, so it's there after a reload and on another device, and goes with
// them.
export type UnderPalette = {
  was: ColorParts;
  // The theme it was, by themeRef: null for a look no theme holds.
  theme: string | null;
  // The scene's effects before any palette turned the scene down.
  full: SceneFxChoice | null;
  // What the palette put on, to tell a part changed by hand since.
  put: ColorParts;
};
export type UnderPalettes = { dark?: UnderPalette; light?: UnderPalette };
// Whether the palette changed this part. Where it did, Undo puts it back;
// where it didn't, Undo leaves it as it is by then, changed by hand or not.
export const paletteChanged = (u: UnderPalette, part: "sceneFx" | "status"): boolean => JSON.stringify(u.put[part]) !== JSON.stringify(u.was[part]);

export function underOf(input: unknown): UnderPalettes {
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
  const effects = (v: unknown): SceneFxChoice | null => (v === "none" ? v : sanitizeSceneFx(v));
  const parts = (v: unknown): ColorParts | null => {
    const p = obj(v);
    if (!p) return null;
    const name = typeof p.name === "string" && themeName(p.name);
    return { colors: sanitizeColors(p.colors), accent: sanitizeAccent(p.accent), ...(name ? { name } : {}), sceneFx: effects(p.sceneFx), status: p.status === "none" ? "none" : sanitizeSemantic(p.status) };
  };
  const all = obj(obj(input)?.under);
  const out: UnderPalettes = {};
  for (const m of ["dark", "light"] as const) {
    const u = obj(all?.[m]);
    const [was, put] = [parts(u?.was), parts(u?.put)];
    if (!u || !was || !put?.colors) continue;
    out[m] = { was, put, full: effects(u.full), theme: typeof u.theme === "string" ? u.theme.slice(0, 200) : null };
  }
  return out;
}

export function loadUnderPalettes(): UnderPalettes {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ACTIVE_THEME_KEY);
    return raw ? underOf(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveActiveTheme(colors: ModeColors | null, names: LookNames = {}, under: UnderPalettes = {}, putOn: PutOn = {}): void {
  if (typeof window === "undefined") return;
  try {
    if (colors) {
      const kept = lookNamesOf({ names });
      const from = putOnOf({ from: putOn });
      const value = {
        dark: colors.dark,
        light: colors.light,
        ...(Object.keys(kept).length ? { names: kept } : {}),
        ...(under.dark || under.light ? { under } : {}),
        ...(Object.keys(from).length ? { from } : {}),
      };
      window.localStorage.setItem(ACTIVE_THEME_KEY, JSON.stringify(value));
    } else {
      window.localStorage.removeItem(ACTIVE_THEME_KEY);
    }
  } catch {
    // ignore
  }
}

// Map a saved theme onto the site-default theme object for promotion (#142):
// dark parts fill the base fields, light parts the *Light fields, including
// the per-mode accent pair. The pack presets are deliberately absent — the
// settings API replaces the theme wholesale, so omitting them clears them and
// the admin Appearance picker correctly reads "Custom" afterwards. A test
// pins this mapping against the settings schema's key list, so a new theme
// field can't be silently dropped from promotion.
// A saved theme as a gallery pack (#334), for "Add to site themes": both
// modes' design, scene and colors, and its optional parts, light mode's
// fonts and type settings among them where they differ from dark's (#1265,
// #824): the theme looks the same in both modes once it's the site's. A
// saved theme always has a font, so a pack made from one does too, unless
// it's the app's own in both modes.
export function packFromCustomTheme(t: CustomTheme): ThemePack {
  const pack: ThemePack = {
    name: t.name,
    design: t.design,
    scene: t.scene,
    dark: t.dark,
    light: t.light,
  };
  if (t.designLight !== t.design) pack.designLight = t.designLight;
  if (t.sceneLight !== t.scene) pack.sceneLight = t.sceneLight;
  if (t.tune) pack.tune = t.tune;
  if (t.font !== DEFAULT_FONT || t.fontLight !== t.font) pack.font = t.font;
  if (t.fontLight !== t.font) pack.fontLight = t.fontLight;
  // Light follows dark where it has none of its own, so a light mode whose
  // headings are in its text's font, under a dark one with a heading font,
  // names that font.
  if (t.headingFont) pack.headingFont = t.headingFont;
  if (t.headingFontLight !== t.headingFont) pack.headingFontLight = t.headingFontLight ?? t.fontLight;
  // A saved theme's type settings are each mode's own, so a mode that's
  // standard beside one that isn't says so (`{}`): left out, dark would
  // take the site's own under this theme, and come out Large on a site
  // set to Large. Standard in both modes, the theme carries none.
  const type = sanitizeTypography(t.typography);
  const typeLight = sanitizeTypography(t.typographyLight);
  if (type || typeLight) {
    pack.typography = type ?? {};
    if (!typographyEqual(typeLight, type)) pack.typographyLight = typeLight ?? {};
  }
  // A theme has one density for both modes (#1297), so a look with two
  // leaves it to the site, as one at the standard does.
  if (t.density && t.density === t.densityLight) pack.density = t.density;
  // One set of icons too (#832). Where the look has two, they're dark's.
  if (t.icons || t.iconsLight) pack.icons = t.icons ?? {};
  if (t.status) pack.status = t.status;
  // A look's light side without its own has the standard ones; a site theme's
  // takes dark's, too pale for a light page. So they're written out.
  if (t.statusLight || t.status) pack.statusLight = t.statusLight ?? DEFAULT_SEMANTIC.light;
  if (t.wallpaper) pack.wallpaper = t.wallpaper;
  if (t.wallpaperLight) pack.wallpaperLight = t.wallpaperLight;
  return pack;
}

// What an admin's My account needs to set a look as the site theme: the
// site's mode, which the look doesn't carry, and its own fonts and type
// settings, which the look's then stand in for.
export type Promote = { siteMode: "system" | "light" | "dark"; own?: OwnType };

// A saved theme as the site's theme (#142): the look every visitor starts
// from. Its fonts and type settings are the look's, not the site's own
// (#1289): `own` is the site's own before it, kept beside them wherever
// they differ, so a theme without fonts is still worn in the site's, and
// they come back when another default theme is chosen. The look names no
// theme, so nothing else could say which were which.
export function siteThemeFromCustomTheme(
  theme: CustomTheme,
  mode: "system" | "light" | "dark",
  own?: OwnType
) {
  const site = siteLookFromCustomTheme(theme, mode);
  return own ? recordOwnType(site, own, undefined, undefined) : site;
}

function siteLookFromCustomTheme(theme: CustomTheme, mode: "system" | "light" | "dark") {
  // A saved theme's light side stands by itself, and the site's takes dark's
  // where it has none: what dark has and light doesn't is written out as the
  // standard, or light mode changed as it became the site's (#1302). There's
  // no way to write no wallpaper, so dark's shows in light there.
  const plainLight = <T,>(light: T | undefined, dark: T | undefined, standard: T): T | undefined => light ?? (dark === undefined ? undefined : standard);
  return {
    mode,
    design: theme.design,
    scene: theme.scene,
    font: theme.font,
    designLight: theme.designLight,
    sceneLight: theme.sceneLight,
    fontLight: theme.fontLight,
    accentFrom: theme.dark.accentFrom,
    accentTo: theme.dark.accentTo,
    accentFromLight: theme.light.accentFrom,
    accentToLight: theme.light.accentTo,
    background: theme.dark.background,
    foreground: theme.dark.foreground,
    backgroundLight: theme.light.background,
    foregroundLight: theme.light.foreground,
    tune: theme.tune,
    tuneLight: plainLight(theme.tuneLight, theme.tune, DEFAULT_TUNE),
    sceneIntensity: theme.sceneFx?.intensity,
    sceneMotion: theme.sceneFx?.motion,
    sceneIntensityLight: plainLight(theme.sceneFxLight?.intensity, theme.sceneFx?.intensity, 100),
    sceneMotionLight: plainLight(theme.sceneFxLight?.motion, theme.sceneFx?.motion, "normal"),
    headingFont: theme.headingFont,
    // A light mode with no heading font, under a dark one that has one,
    // says so with its text's font: left out, light would take dark's
    // (#1265).
    headingFontLight: theme.headingFontLight ?? (theme.headingFont ? theme.fontLight : undefined),
    density: theme.density,
    densityLight: plainLight(theme.densityLight, theme.density, DEFAULT_DENSITY),
    // Light follows dark's where it has none: `{}` is light set standard
    // under a dark mode that isn't.
    typography: theme.typography,
    typographyLight: typographyEqual(theme.typographyLight, theme.typography) ? undefined : (theme.typographyLight ?? {}),
    icons: theme.icons,
    status: theme.status,
    statusLight: plainLight(theme.statusLight, theme.status, DEFAULT_SEMANTIC.light),
    wallpaper: theme.wallpaper,
    wallpaperLight: theme.wallpaperLight,
  };
}

// Validate one stored/imported entry into a CustomTheme, or null if it's
// unusable. Carries the load-time migrations: flat colors wrap into both modes
// (sanitizeModeColors), pre-designs/scenes themes default to Glass/Aurora, and
// pre-independent themes fall back to their dark-mode design/scene/font for
// light. Two relaxations over a strict parse — a missing/non-string id is minted
// rather than dropping the whole entry, so an import that omits ids still
// lands, and so does one with no name, or a number for one, which was left out
// of an import without a word (#1197).
export function sanitizeCustomTheme(input: unknown): CustomTheme | null {
  const colors = sanitizeModeColors(input);
  const t = input as Record<string, unknown> | null;
  if (!colors || !t) return null;
  const name = typeof t.name === "string" || typeof t.name === "number" ? String(t.name) : "";
  const design = isDesignId(t.design) ? t.design : DEFAULT_DESIGN;
  const scene = isSceneId(t.scene) ? t.scene : DEFAULT_SCENE;
  const font = isFontId(t.font) ? t.font : DEFAULT_FONT;
  const designLight = isDesignId(t.designLight) ? t.designLight : design;
  const sceneLight = isSceneId(t.sceneLight) ? t.sceneLight : scene;
  const fontLight = isFontId(t.fontLight) ? t.fontLight : font;
  const tune = sanitizeTune(t.tune);
  const tuneLight = sanitizeTune(t.tuneLight);
  const sceneFx = sanitizeSceneFx(t.sceneFx);
  const sceneFxLight = sanitizeSceneFx(t.sceneFxLight);
  const headingFont = isFontId(t.headingFont) ? t.headingFont : undefined;
  const headingFontLight = isFontId(t.headingFontLight) ? t.headingFontLight : undefined;
  const status = sanitizeSemantic(t.status);
  const statusLight = sanitizeSemantic(t.statusLight);
  const wallpaper = sanitizeWallpaper(t.wallpaper);
  const wallpaperLight = sanitizeWallpaper(t.wallpaperLight);
  const density = isDensity(t.density) && t.density !== "comfortable" ? t.density : undefined;
  const densityLight = isDensity(t.densityLight) && t.densityLight !== "comfortable" ? t.densityLight : undefined;
  // Each mode's own, as the rest of a saved theme is: one from before type
  // settings (#824) has neither, and is standard in both.
  const typography = sanitizeTypography(t.typography);
  const typographyLight = sanitizeTypography(t.typographyLight);
  const icons = sanitizeIcons(t.icons);
  const iconsLight = t.iconsLight && typeof t.iconsLight === "object" && !iconsEqual(t.iconsLight as IconStyle, icons) ? (sanitizeIcons(t.iconsLight) ?? {}) : null;
  return {
    id: typeof t.id === "string" ? t.id : newThemeId(),
    // A code or file can bring a name that's empty or only spaces.
    name: themeName(name) || UNTITLED,
    design,
    scene,
    font,
    designLight,
    sceneLight,
    fontLight,
    ...(tune ? { tune } : {}),
    ...(tuneLight ? { tuneLight } : {}),
    ...(sceneFx ? { sceneFx } : {}),
    ...(sceneFxLight ? { sceneFxLight } : {}),
    ...(headingFont ? { headingFont } : {}),
    ...(headingFontLight ? { headingFontLight } : {}),
    ...(density ? { density } : {}),
    ...(densityLight ? { densityLight } : {}),
    ...(typography ? { typography } : {}),
    ...(typographyLight ? { typographyLight } : {}),
    ...(icons ? { icons } : {}),
    ...(iconsLight ? { iconsLight } : {}),
    ...(status ? { status } : {}),
    ...(statusLight ? { statusLight } : {}),
    ...(wallpaper ? { wallpaper } : {}),
    ...(wallpaperLight ? { wallpaperLight } : {}),
    ...colors,
  };
}

export function loadThemes(): CustomTheme[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(THEMES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.flatMap((t) => {
      const theme = sanitizeCustomTheme(t);
      return theme ? [theme] : [];
    });
  } catch {
    return [];
  }
}

// A code and a file name the uploaded fonts their themes use (#1340), by the
// font's id, so that where one is brought in can say which it hasn't got.
// Only the name goes: the font's file is the site's, to hand on or not. An
// older version reads past it.
function withFontNames(theme: Omit<CustomTheme, "id">, uploaded: readonly UploadedFont[]): object {
  const used = fontsIn(theme);
  const names = uploaded.filter((f) => used.includes(f.id)).map((f) => [f.id, f.name]);
  return names.length > 0 ? { ...theme, fontNames: Object.fromEntries(names) } : theme;
}
export const themesExport = (themes: readonly CustomTheme[], uploaded: readonly UploadedFont[]): object[] => themes.map((t) => withFontNames(t, uploaded));

// And the uploaded fonts a theme that was brought in uses, each with the name
// it came with, if it has one. That's someone else's words, so it's kept as a
// theme's own name is: on one line, with nothing unseen in it, and no longer
// than a font's name is here.
export type FontAskedFor = { id: FontId; name: string };
function fontsAskedFor(theme: CustomTheme, input: unknown): FontAskedFor[] {
  const given = (input as { fontNames?: unknown } | null)?.fontNames;
  const names = given && typeof given === "object" ? (given as Record<string, unknown>) : {};
  return [...new Set(fontsIn(theme).filter(isUploadedFontId))].map((id) => {
    const name = Object.hasOwn(names, id) ? names[id] : "";
    return { id, name: typeof name === "string" ? keptName(name, MAX_FONT_NAME) : "" };
  });
}

// Parse a themes-export file into sanitized themes, forgiving about the exact
// shape: a bare array of themes (what our own export writes), a single theme
// object, or an object with a `themes` array. Every id is re-minted — ids from a
// file can collide with themes already in this browser's list, and the importer
// de-dupes on content, not id. The rest is for the import to say (#1197,
// #1353): `unreadable`, how many entries of a list weren't themes, and the
// names of those that have one; and by their new ids, as some may be left out
// for being there already, `cut`, those whose name is longer than is kept,
// `unnamed`, those with none, `missing`, what this version doesn't have of
// what each asks for, in words, and `fonts`, the uploaded ones each uses.
export type ThemesExport = {
  themes: CustomTheme[];
  unreadable: number;
  unreadableNames: string[];
  cut: string[];
  unnamed: string[];
  missing: Record<string, string[]>;
  fonts: Record<string, FontAskedFor[]>;
};
const writtenName = (t: unknown): string => {
  const name = t && typeof t === "object" ? (t as { name?: unknown }).name : null;
  return typeof name === "string" || typeof name === "number" ? themeName(String(name)) : "";
};
export function parseThemesExport(input: unknown): ThemesExport {
  const obj = input && typeof input === "object" ? (input as Record<string, unknown>) : null;
  const list: unknown[] = Array.isArray(input)
    ? input
    : obj && Array.isArray(obj.themes)
      ? obj.themes
      : obj
        ? [obj]
        : [];
  const many = Array.isArray(input) || Array.isArray(obj?.themes);
  const out: ThemesExport = { themes: [], unreadable: 0, unreadableNames: [], cut: [], unnamed: [], missing: {}, fonts: {} };
  for (const t of list) {
    const theme = sanitizeCustomTheme(t);
    const name = writtenName(t);
    if (!theme) {
      if (many) out.unreadable++;
      if (many && name) out.unreadableNames.push(name);
      continue;
    }
    const id = newThemeId();
    out.themes.push({ ...theme, id });
    if (themeNameCut((t as { name?: unknown }).name)) out.cut.push(id);
    if (!name) out.unnamed.push(id);
    const parts = missingParts(t);
    if (parts.length > 0) out.missing[id] = parts;
    const fonts = fontsAskedFor(theme, t);
    if (fonts.length > 0) out.fonts[id] = fonts;
  }
  return out;
}

// Returns whether the write landed, so the theme builder can tell the visitor
// when storage is unavailable (private mode / quota) instead of silently
// showing a theme that would vanish on reload.
export function saveThemes(themes: CustomTheme[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(THEMES_KEY, JSON.stringify(themes));
    return true;
  } catch {
    return false;
  }
}

// A theme as a short text code (#329): "ctc1." plus the base64url of the
// theme's JSON without its id, and with the names of the uploaded fonts it
// uses (withFontNames), so it can be pasted into another browser or
// carried in a link (/account#theme=<code>). Decoding runs the same forgiving
// sanitizer as a file import, so a code from a newer version with fields this
// build doesn't know still lands; the id is minted fresh.
const CODE_PREFIX = "ctc1.";

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text: string): Uint8Array | null {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function encodeThemeCode(theme: CustomTheme, uploaded: readonly UploadedFont[] = []): string {
  const { id: _id, ...rest } = theme;
  void _id;
  return CODE_PREFIX + bytesToBase64Url(new TextEncoder().encode(JSON.stringify(withFontNames(rest, uploaded))));
}

// The code in what was pasted or followed: the bare code or a full
// /account#theme=<code> link, with any whitespace taken out, as a mail that
// wrapped it left some in the middle.
function codeIn(input: string): string {
  const hash = input.indexOf("#theme=");
  return (hash >= 0 ? input.slice(hash + "#theme=".length) : input).replace(/\s+/g, "");
}
// Whether it's a theme code at all: one that can't be read is damaged, which
// is another thing to say than that it isn't one (#1197).
export const isThemeCode = (input: string): boolean => codeIn(input).startsWith(CODE_PREFIX);

// What a code holds, as it was written, or null when it can't be read.
function readCode(input: string): unknown {
  const text = codeIn(input);
  if (!text.startsWith(CODE_PREFIX)) return null;
  const bytes = base64UrlToBytes(text.slice(CODE_PREFIX.length));
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
// The theme in a code, or null when it can't be read as one.
export function decodeThemeCode(input: string): CustomTheme | null {
  const theme = sanitizeCustomTheme(readCode(input));
  return theme ? { ...theme, id: newThemeId() } : null;
}
// What a code says that its theme doesn't: a name longer than is kept, none
// at all, what this version doesn't have (missingParts), and the uploaded
// fonts it uses, by name.
export function themeCodeNotes(input: string): { cut: boolean; unnamed: boolean; missing: string[]; fonts: FontAskedFor[] } {
  const raw = readCode(input);
  const theme = sanitizeCustomTheme(raw);
  return { cut: themeNameCut((raw as { name?: unknown } | null)?.name), unnamed: !writtenName(raw), missing: missingParts(raw), fonts: theme ? fontsAskedFor(theme, raw) : [] };
}

// The hosts a theme's wallpapers would be loaded from, other than the site's
// own (#413). A theme arriving by link is offered with these named: once it's
// saved, an external image loads on every page view and its host sees each
// visit. Same-origin paths and the site's own host are left out; a host used
// by both modes is listed once.
export function sharedThemeHosts(theme: CustomTheme, siteHost: string): string[] {
  const hosts: string[] = [];
  for (const wallpaper of [theme.wallpaper, theme.wallpaperLight]) {
    if (!wallpaper || !/^https?:\/\//i.test(wallpaper.src)) continue;
    let host: string;
    try {
      host = new URL(wallpaper.src).host;
    } catch {
      continue;
    }
    if (host && host.toLowerCase() !== siteHost.toLowerCase() && !hosts.includes(host)) {
      hosts.push(host);
    }
  }
  return hosts;
}

// Mint an id for a saved theme. crypto.randomUUID() only exists in secure
// contexts (HTTPS/localhost), and this app is routinely self-hosted over plain
// HTTP on a LAN — so fall back to getRandomValues, which is available
// everywhere; the id only needs to be unique within one browser's saved list.
export function newThemeId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

// --- Accent override ---
// The accent gradient can be changed on its own, independently of a full custom
// theme: picking an accent leaves the background/foreground as-is (following the
// light/dark mode, or a custom theme's colors). Chosen per mode — light and dark
// each carry their own override (a null per mode means no override there).
// Per-visitor; overrides the admin-configured default accent when present.
export type AccentColors = { from: string; to: string };

export type AccentOverrides = ModePair<AccentColors | null>;

export const NO_ACCENT_OVERRIDES: AccentOverrides = { dark: null, light: null };

export const ACCENT_KEY = "ctrlcenter:accent";

export function sanitizeAccent(input: unknown): AccentColors | null {
  if (!input || typeof input !== "object") return null;
  const c = input as Record<string, unknown>;
  const ok = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
  return ok(c.from) && ok(c.to) ? { from: c.from, to: c.to } : null;
}

// Parse the stored override pair. Back-compat: a value saved before accents were
// per-mode is a flat {from,to} — read it as an override for both modes, so the
// visitor's accent survives the upgrade unchanged.
export function sanitizeAccentOverrides(input: unknown): AccentOverrides {
  if (!input || typeof input !== "object") return NO_ACCENT_OVERRIDES;
  const o = input as Record<string, unknown>;
  if ("dark" in o || "light" in o) {
    return { dark: sanitizeAccent(o.dark), light: sanitizeAccent(o.light) };
  }
  const flat = sanitizeAccent(input);
  return flat ? { dark: flat, light: flat } : NO_ACCENT_OVERRIDES;
}

export function loadAccentOverride(): AccentOverrides {
  if (typeof window === "undefined") return NO_ACCENT_OVERRIDES;
  try {
    const raw = window.localStorage.getItem(ACCENT_KEY);
    return raw ? sanitizeAccentOverrides(JSON.parse(raw)) : NO_ACCENT_OVERRIDES;
  } catch {
    return NO_ACCENT_OVERRIDES;
  }
}

export function saveAccentOverride(accents: AccentOverrides | null): void {
  if (typeof window === "undefined") return;
  try {
    if (accents && (accents.dark || accents.light)) {
      window.localStorage.setItem(
        ACCENT_KEY,
        JSON.stringify({ dark: accents.dark, light: accents.light })
      );
    } else {
      window.localStorage.removeItem(ACCENT_KEY);
    }
  } catch {
    // ignore
  }
}

// --- Per-mode design / scene / font ---
// Each is chosen independently for light and dark, so the two modes can be wholly
// different looks. Stored as a `{dark,light}` JSON object under the same key.
// A null per mode means the visitor hasn't chosen for that mode, so the caller
// falls back to the admin-configured default — as it does for anything else
// under the key (the bare string 1.x saved before modes were independent is
// no longer read, #305).
function loadModePair<T>(
  key: string,
  valid: (v: unknown) => v is T
): ModePair<T | null> {
  if (typeof window === "undefined") return { dark: null, light: null };
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { dark: null, light: null };
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const o = parsed as Record<string, unknown>;
      return {
        dark: valid(o.dark) ? o.dark : null,
        light: valid(o.light) ? o.light : null,
      };
    }
    return { dark: null, light: null };
  } catch {
    return { dark: null, light: null };
  }
}

function saveModePair<T extends string | object>(
  key: string,
  pair: ModePair<T | null> | null,
  before: Before<T> = {}
): void {
  if (typeof window === "undefined") return;
  try {
    const had = before.dark !== undefined || before.light !== undefined;
    if (pair && (pair.dark || pair.light || before.dark || before.light)) {
      window.localStorage.setItem(
        key,
        JSON.stringify({ dark: pair.dark, light: pair.light, ...(had ? { before } : {}) })
      );
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

// What a mode had of a part before something that can be taken off again took
// its place, kept as `before` beside it, under the same key: the no-flash
// script and an older copy of the app read the pair as they always have, and
// an older copy that changes the part drops this with it. Null is a mode that
// had chosen none; a mode that's left out has nothing to go back to.
type Before<T> = Partial<ModePair<T | null>>;

// `read`: a value as it's kept, or null for one that isn't valid.
function loadBefore<T>(key: string, read: (v: unknown) => T | null): Before<T> {
  if (typeof window === "undefined") return {};
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    const before = raw && typeof raw === "object" ? (raw as Record<string, unknown>).before : null;
    if (!before || typeof before !== "object") return {};
    const out: Before<T> = {};
    for (const mode of ["dark", "light"] as const) {
      const v = (before as Record<string, unknown>)[mode];
      const was = v === undefined ? null : read(v);
      if (v === null || was !== null) out[mode] = was;
    }
    return out;
  } catch {
    return {};
  }
}

// The look-and-feel preset (Glass, Flat, Bold, …), per mode. Applied as a
// `design-<id>` class on <html>. See lib/theme.ts for the catalog.
export const DESIGN_KEY = "ctrlcenter:design";

export function loadDesign(): ModePair<DesignId | null> {
  return loadModePair(DESIGN_KEY, isDesignId);
}

export function saveDesign(design: ModePair<DesignId | null> | null): void {
  saveModePair(DESIGN_KEY, design);
}

// The backdrop + ornament preset (Aurora, Abyss, …), per mode. Applied as a
// `scene-<id>` class on <html> and rendered by <SceneLayer>. See lib/theme.ts.
export const SCENE_KEY = "ctrlcenter:scene";

export function loadScene(): ModePair<SceneId | null> {
  return loadModePair(SCENE_KEY, isSceneId);
}

export function saveScene(scene: ModePair<SceneId | null> | null): void {
  saveModePair(SCENE_KEY, scene);
}

// The fine-tune over the design (#326), per mode: a Tune, "none" (the
// visitor returned to the design as drawn, even over an admin default tune,
// #395), or null (not chosen: the admin default). Stored as a `{dark,light}`
// pair; the no-flash script reads the same "none".
export const TUNE_KEY = "ctrlcenter:tune";

export type TuneChoice = Tune | "none";

const isTuneChoice = (v: unknown): v is TuneChoice => v === "none" || sanitizeTune(v) !== null;

export function loadTune(): ModePair<TuneChoice | null> {
  const pair = loadModePair(TUNE_KEY, isTuneChoice);
  const read = (v: TuneChoice | null): TuneChoice | null => (v === "none" ? v : v ? sanitizeTune(v) : null);
  return { dark: read(pair.dark), light: read(pair.light) };
}

export function saveTune(tune: ModePair<TuneChoice | null> | null): void {
  if (typeof window === "undefined") return;
  try {
    if (tune && (tune.dark || tune.light)) {
      window.localStorage.setItem(TUNE_KEY, JSON.stringify({ dark: tune.dark, light: tune.light }));
    } else {
      window.localStorage.removeItem(TUNE_KEY);
    }
  } catch {
    // ignore
  }
}

// Scene effects (#327), per mode: a SceneFx, "none" (the scene as designed,
// even over admin default effects, #395), or null (not chosen: the admin
// default). Stored as a `{dark,light}` pair.
export const SCENE_FX_KEY = "ctrlcenter:scene-fx";

export type SceneFxChoice = SceneFx | "none";

const isSceneFxChoice = (v: unknown): v is SceneFxChoice => v === "none" || sanitizeSceneFx(v) !== null;

export function loadSceneFx(): ModePair<SceneFxChoice | null> {
  const pair = loadModePair(SCENE_FX_KEY, isSceneFxChoice);
  const read = (v: SceneFxChoice | null): SceneFxChoice | null => (v === "none" ? v : v ? sanitizeSceneFx(v) : null);
  return { dark: read(pair.dark), light: read(pair.light) };
}

export function saveSceneFx(fx: ModePair<SceneFxChoice | null> | null): void {
  if (typeof window === "undefined") return;
  try {
    if (fx && (fx.dark || fx.light)) {
      window.localStorage.setItem(SCENE_FX_KEY, JSON.stringify({ dark: fx.dark, light: fx.light }));
    } else {
      window.localStorage.removeItem(SCENE_FX_KEY);
    }
  } catch {
    // ignore
  }
}

// The visitor's Reduce motion switch (#327): stills every scene and the
// surface animations regardless of the theme, like the OS setting would.
export const MOTION_KEY = "ctrlcenter:motion";

export function loadReduceMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MOTION_KEY) === "reduce";
  } catch {
    return false;
  }
}

export function saveReduceMotion(reduce: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (reduce) window.localStorage.setItem(MOTION_KEY, "reduce");
    else window.localStorage.removeItem(MOTION_KEY);
  } catch {
    // ignore
  }
}

// The reader's own text size (#824): theirs as Reduce motion is, not a
// part of a look. It's used whatever the theme, the site's, a board's and
// the schedule's included, in both modes, and is offered under every
// policy. Null is "As themed": the theme's own size.
export const TEXT_SIZE_KEY = "ctrlcenter:text-size";

export function loadTextSize(): TextSize | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(TEXT_SIZE_KEY);
    return (TEXT_SIZE_IDS as readonly (string | null)[]).includes(raw) ? (raw as TextSize) : null;
  } catch {
    return null;
  }
}

export function saveTextSize(size: TextSize | null): void {
  if (typeof window === "undefined") return;
  try {
    if (size) window.localStorage.setItem(TEXT_SIZE_KEY, size);
    else window.localStorage.removeItem(TEXT_SIZE_KEY);
  } catch {
    // ignore
  }
}

// The heading typeface (#330), per mode: a FontId, "body" (the visitor chose
// to follow the body font, overriding an admin default heading face), or null
// (not chosen). Stored as a `{dark,light}` pair like the font.
export const HEADING_KEY = "ctrlcenter:heading";

export type HeadingChoice = FontId | "body";

const isHeadingChoice = (v: unknown): v is HeadingChoice => v === "body" || isFontId(v);

export function loadHeadingFont(): ModePair<HeadingChoice | null> {
  return loadModePair(HEADING_KEY, isHeadingChoice);
}

export function saveHeadingFont(pair: ModePair<HeadingChoice | null> | null): void {
  saveModePair(HEADING_KEY, pair);
}

// Semantic colors (#331), per mode: a set, "none" (the stylesheet's standard
// colors, even over an admin default set, #395), or null (not chosen: the
// admin default). Stored as a `{dark,light}` pair.
export const STATUS_KEY = "ctrlcenter:status";

export type StatusChoice = SemanticColors | "none";

const isStatusChoice = (v: unknown): v is StatusChoice => v === "none" || sanitizeSemantic(v) !== null;

export function loadStatusColors(): ModePair<StatusChoice | null> {
  return loadModePair(STATUS_KEY, isStatusChoice);
}

export function saveStatusColors(pair: ModePair<StatusChoice | null> | null, before: Along["status"] = {}): void {
  saveModePair(STATUS_KEY, pair, before);
}

// A wallpaper (#333), per mode: a Wallpaper, "none" (the visitor cleared an
// admin default), or null (not chosen). Stored as a `{dark,light}` pair; the
// cleared state is stored as { src: "" }, which the no-flash script reads too.
export const WALLPAPER_KEY = "ctrlcenter:wallpaper";

export type WallpaperChoice = Wallpaper | "none";

export function loadWallpaper(): ModePair<WallpaperChoice | null> {
  const read = (v: unknown): WallpaperChoice | null => {
    if (v && typeof v === "object" && (v as { src?: unknown }).src === "") return "none";
    return sanitizeWallpaper(v);
  };
  if (typeof window === "undefined") return { dark: null, light: null };
  try {
    const raw = window.localStorage.getItem(WALLPAPER_KEY);
    if (!raw) return { dark: null, light: null };
    const o: unknown = JSON.parse(raw);
    if (!o || typeof o !== "object") return { dark: null, light: null };
    const pair = o as Record<string, unknown>;
    return { dark: read(pair.dark), light: read(pair.light) };
  } catch {
    return { dark: null, light: null };
  }
}

export function saveWallpaper(pair: ModePair<WallpaperChoice | null> | null): void {
  if (typeof window === "undefined") return;
  try {
    if (pair && (pair.dark || pair.light)) {
      const enc = (v: WallpaperChoice | null) => (v === "none" ? { src: "" } : v);
      window.localStorage.setItem(WALLPAPER_KEY, JSON.stringify({ dark: enc(pair.dark), light: enc(pair.light) }));
    } else {
      window.localStorage.removeItem(WALLPAPER_KEY);
    }
  } catch {
    // ignore
  }
}

// Type settings (#824), per mode: the settings that aren't standard, "none"
// (type as the app is drawn, even over an admin default's, as a tune's
// "none" is the design as drawn), or null (not chosen: the admin default).
// Stored as a `{dark,light}` pair; the no-flash script reads the same.
export const TYPOGRAPHY_KEY = "ctrlcenter:typography";

export type TypographyChoice = Typography | "none";

// Any object is a choice, as the no-flash script reads it (typeOf in
// lib/theme-paint.ts): one with nothing this copy knows in it, `{}`
// included, is a mode set standard ("none"), which a theme whose light
// look is standard stores. Read as "not chosen", it came back as the
// site's default on the next load, after a flash of the standard the
// script had painted.
const isTypographyChoice = (v: unknown): v is TypographyChoice => v === "none" || (!!v && typeof v === "object");

export function loadTypography(): ModePair<TypographyChoice | null> {
  const pair = loadModePair(TYPOGRAPHY_KEY, isTypographyChoice);
  const read = (v: TypographyChoice | null): TypographyChoice | null => (v === "none" || v === null ? v : (sanitizeTypography(v) ?? "none"));
  return { dark: read(pair.dark), light: read(pair.light) };
}

export function saveTypography(pair: ModePair<TypographyChoice | null> | null): void {
  if (typeof window === "undefined") return;
  try {
    if (pair && (pair.dark || pair.light)) {
      window.localStorage.setItem(TYPOGRAPHY_KEY, JSON.stringify({ dark: pair.dark, light: pair.light }));
    } else {
      window.localStorage.removeItem(TYPOGRAPHY_KEY);
    }
  } catch {
    // ignore
  }
}

// How icons are drawn (#832), per mode: the parts that aren't as the app
// draws them, "none" (as it draws them, even over an admin default's), or
// null (not chosen: the admin default). Per mode though the theme builder
// sets both at once, since each mode can wear a site theme of its own.
export const ICONS_KEY = "ctrlcenter:icons";

export type IconsChoice = IconStyle | "none";

// The icons of a saved theme for a mode.
export const themeIcons = (t: CustomTheme, dark: boolean): IconStyle | null => sanitizeIcons(dark ? t.icons : (t.iconsLight ?? t.icons));

// Any object is a choice, as the no-flash script reads it: see
// isTypographyChoice.
const isIconsChoice = (v: unknown): v is IconsChoice => v === "none" || (!!v && typeof v === "object");

export function loadIcons(): ModePair<IconsChoice | null> {
  const pair = loadModePair(ICONS_KEY, isIconsChoice);
  const read = (v: IconsChoice | null): IconsChoice | null => (v === "none" || v === null ? v : (sanitizeIcons(v) ?? "none"));
  return { dark: read(pair.dark), light: read(pair.light) };
}

export function saveIcons(pair: ModePair<IconsChoice | null> | null, before: Along["icons"] = {}): void {
  saveModePair(ICONS_KEY, pair, before);
}

// The color-blind safe status colors (#833) and the icons go on dark and
// light with one press: what each mode had before the first, for Undo to take
// them off both (#1353), however much later. Kept beside the part it is, so
// it's there with no colors chosen too.
export type Along = { status: Before<StatusChoice>; icons: Before<IconsChoice> };
export const NO_ALONG: Along = { status: {}, icons: {} };

export function loadAlong(): Along {
  return {
    status: loadBefore(STATUS_KEY, (v): StatusChoice | null => (v === "none" ? v : sanitizeSemantic(v))),
    icons: loadBefore(ICONS_KEY, (v): IconsChoice | null => (v === "none" ? v : sanitizeIcons(v))),
  };
}

// The layout density (#330), per mode. While a theme with a density of its
// own is worn (#1297), that's the one stored, and `before` beside it holds
// what each mode had until then (null: the site's), for when the theme
// goes. It's in the same key, so the no-flash script and an older copy of
// the app read the density as they always have.
export const DENSITY_KEY = "ctrlcenter:density";

export type DensityBefore = Before<Density>;

// The stored density as this page last read or wrote it, to tell when another
// tab has changed it since. What can't be read hasn't.
let densitySeen: string | null = null;
function rawDensity(): string | null {
  try {
    return window.localStorage.getItem(DENSITY_KEY);
  } catch {
    return densitySeen;
  }
}

export function loadDensity(): ModePair<Density | null> {
  if (typeof window !== "undefined") densitySeen = rawDensity();
  return loadModePair(DENSITY_KEY, isDensity);
}

export function loadDensityBefore(): DensityBefore {
  return loadBefore(DENSITY_KEY, (v) => (isDensity(v) ? v : null));
}

export function saveDensity(pair: ModePair<Density | null> | null, before: DensityBefore = {}): void {
  saveModePair(DENSITY_KEY, pair, before);
  densitySeen = rawDensity();
}

// What a change here starts from: the page's own, or the stored one where
// another tab has changed that since. Both looks are written at each change,
// so a density chosen there was gone with the next theme put on here. With the
// storage blocked it's the page's own.
export function densityNow<T extends { densities: ModePair<Density | null>; densityBefore: DensityBefore }>(own: T): Pick<T, "densities" | "densityBefore"> {
  if (rawDensity() === densitySeen) return own;
  return { densities: loadDensity(), densityBefore: loadDensityBefore() } as Pick<T, "densities" | "densityBefore">;
}

// A theme's density put on for some modes, over what's stored: its own, with
// what was there kept for when it goes; or, from a theme that has none
// (null), back to what was there before the last that had. A density chosen
// by hand in between is what's kept: choosing one drops `before` for it.
export function wearDensity(
  stored: ModePair<Density | null>,
  before: DensityBefore,
  worn: Partial<ModePair<Density | null>>
): { pair: ModePair<Density | null>; before: DensityBefore } {
  const pair = { ...stored };
  const kept = { ...before };
  for (const mode of ["dark", "light"] as const) {
    const next = worn[mode];
    if (next === undefined) continue;
    if (next !== null) {
      if (kept[mode] === undefined) kept[mode] = pair[mode];
      pair[mode] = next;
    } else if (kept[mode] !== undefined) {
      pair[mode] = kept[mode];
      delete kept[mode];
    }
  }
  return { pair, before: kept };
}

// The visitor's day/night schedule switch (#336): "off" keeps the site's
// usual theme under their own choices; anything else follows the schedule.
export const SCHEDULE_KEY = "ctrlcenter:schedule";

export function loadFollowSchedule(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SCHEDULE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveFollowSchedule(follow: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (follow) window.localStorage.removeItem(SCHEDULE_KEY);
    else window.localStorage.setItem(SCHEDULE_KEY, "off");
  } catch {
    // ignore
  }
}

// Under the "themes only" policy (#335), the visitor's choice is a pack's
// gallery key per mode (its name, for a choice saved before #395); the
// no-flash script resolves it against the site's themes the same way.
export const PACK_KEY = "ctrlcenter:pack";

export function loadPackChoice(): ModePair<string | null> {
  return loadModePair(PACK_KEY, (v): v is string => typeof v === "string" && v.length > 0 && v.length <= 80);
}

// The site's themes a reader has under "themes only", for each look, the first
// that's still there: the one last put on, though it was while they could change
// everything (#1371: it came off, and could be picked again), then the one
// picked while themes were all there was, for a browser from before the first
// was kept. The no-flash script reads the same (theme-paint.ts readStored).
export function loadPackPicks(): ModePair<string[]> {
  const [on, picked] = [loadPutOn(), loadPackChoice()];
  const of = (m: "dark" | "light") => [/^(?:pack|before):(.+)$/.exec(on[m] ?? "")?.[1], picked[m]].filter((ref): ref is string => !!ref);
  return { dark: of("dark"), light: of("light") };
}

export function savePackChoice(pair: ModePair<string | null> | null): void {
  saveModePair(PACK_KEY, pair);
}

// The UI typeface (Plus Jakarta Sans, Inter, …), per mode. Applied as a
// `font-<id>` class on <html>. See lib/fonts.ts for the catalog.
export const FONT_KEY = "ctrlcenter:font";

export function loadFont(): ModePair<FontId | null> {
  return loadModePair(FONT_KEY, isFontId);
}

export function saveFont(font: ModePair<FontId | null> | null): void {
  saveModePair(FONT_KEY, font);
}
