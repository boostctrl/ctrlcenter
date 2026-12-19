// Per-visitor preferences, stored in localStorage. These override the admin
// defaults (timezone, weather location/units) for a single visitor's browser
// only — nothing is written to the server, so any visitor can correct their own
// view without auth and without affecting anyone else.
import {
  DEFAULT_DESIGN,
  DEFAULT_SCENE,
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
} from "./theme";
import { DEFAULT_FONT, isFontId, type FontId } from "./fonts";
import { isValidTimeZone } from "./datetime";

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
        ? { label: loc.label.slice(0, 80) }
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
// zone and units, its favorites and the rest of its dashboard, so the page
// is first drawn with them rather than the site's, then jumps. The browser's
// copy, read after mount, is the same but for a change still on its way
// here, or a browser keeping its own look and settings (#1020), whose time
// zone and units are its own. Not the weather's place: the server's reading
// of the weather is for the site's, and the two go together.
export type FirstPrefs = { prefs: VisitorPrefs; favorites: string[]; dashboard: DashboardPrefs };

export function firstPrefsOf(values: Readonly<Record<string, string | undefined>>): FirstPrefs {
  const json = (s: string | undefined): unknown => {
    try {
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  };
  const { timezone, units } = sanitizePrefs(json(values[PREFS_KEY]));
  const favorites = json(values[FAVORITES_KEY]);
  return {
    prefs: { ...(timezone ? { timezone } : {}), ...(units ? { units } : {}) },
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

// How much of a saved theme's name is kept (#1094): all of it, as it was
// named or imported, up to this many characters; where it's shown, it's
// cut at 40 (themeName), and the whole name is there on hover. An older
// version cuts it at 40 when it reads it.
export const THEME_NAME_KEPT = 120;
export function keptThemeName(name: string): string {
  const t = name.trim();
  if (t.length <= THEME_NAME_KEPT) return t;
  // Whole characters, never half an emoji.
  let out = "";
  for (const c of t) {
    if (out.length + c.length > THEME_NAME_KEPT) break;
    out += c;
  }
  return out.trimEnd();
}

// A saved theme's name as it's shown, at most 40 characters: one longer is
// cut between words where it can be, and ends with an ellipsis with no space before it
// ("…hallway wall…", not "…wall tabl …", #1032). Between words is at any
// space, a no-break one too; and a character is never cut in two, as an
// emoji's two halves were. 40 as the gallery and a look's name count them
// (UTF-16), so a name kept here fits there whole.
// `mark` is what ends a cut name: a name stored cut, as a site theme's is,
// is cut with none, so no "…" is kept in it.
export function themeName(name: string, max = 40, mark = "…"): string {
  const t = name.trim();
  if (t.length <= max) return t;
  // Whole characters to the mark's length short of it, leaving it its room.
  const head: string[] = [];
  let length = 0;
  for (const c of t) {
    if (length + c.length > max - mark.length) break;
    head.push(c);
    length += c.length;
  }
  // A word that ends with them is whole; otherwise, cut at the last space.
  // (A space is one UTF-16 unit, never half an emoji.)
  const space = (c: string) => /\s/.test(c);
  const at = space(t[length]) ? head.length : head.findLastIndex(space);
  return `${(at > max / 2 ? head.slice(0, at) : head).join("").trimEnd()}${mark}`;
}

// The names a list of saved themes shows (#1094): each cut to fit, as
// themeName cuts it. Hundreds imported can come out alike ("Kitchen ember
// variant nu…"), so where two do, each keeps its end after the ellipsis
// instead ("Kitchen ember variant… number 12"). Different names still alike
// get a number after them, one no other theme shows. The same name twice is
// left alike: the builder says so under the cards, to rename one.
export function shownThemeNames(names: readonly string[]): string[] {
  const cut = names.map((n) => themeName(n));
  const alike = cut.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
  const shown = names.map((n, i) => (alike.get(cut[i])! > 1 && n.trim().length > 40 ? endKept(n.trim()) : cut[i]));
  const taken = new Set(shown);
  // Each shown name's first whole name, and the label each whole name got.
  const first = new Map<string, string>();
  const label = new Map<string, string>();
  return shown.map((s, i) => {
    const whole = names[i].trim().toLowerCase();
    const key = `${s}\u0000${whole}`;
    const had = label.get(key);
    if (had !== undefined) return had;
    let out = s;
    if (!first.has(s)) first.set(s, whole);
    else if (first.get(s) !== whole) {
      let k = 2;
      while (taken.has(`${s} (${k})`)) k++;
      out = `${s} (${k})`;
      taken.add(out);
    }
    label.set(key, out);
    return out;
  });
}

// The name a saved theme takes among the site's themes (#1094), which hold
// 40 characters: cut between words, with no "…", as it's stored so (a
// site theme named "…the whole…" read as cut wherever it showed), and with
// a number after it where a site theme already has that name.
export function galleryThemeName(name: string, taken: Iterable<string>): string {
  const names = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const root = name.trim() || "Theme";
  let out = themeName(root, 40, "");
  for (let i = 2; names.has(out.toLowerCase()); i++) out = `${themeName(root, 40 - ` ${i}`.length, "")} ${i}`;
  return out;
}

// A long name cut in the middle, its last words kept: "Kitchen ember
// variant… number 12", within 40.
function endKept(name: string): string {
  const chars = Array.from(name);
  const last = chars.slice(-16).join("");
  const space = last.search(/\s/);
  const tail = space >= 0 && space < last.length - 1 ? last.slice(space + 1) : last;
  const head = themeName(name.slice(0, name.length - tail.length), 40 - tail.length - 1);
  return `${head.endsWith("…") ? head : `${head.trimEnd()}…`} ${tail}`;
}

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
    if (typeof v === "string" && v.trim()) out[m] = keptThemeName(v);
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

export function saveActiveTheme(colors: ModeColors | null, names: LookNames = {}): void {
  if (typeof window === "undefined") return;
  try {
    if (colors) {
      const kept = lookNamesOf({ names });
      const value = Object.keys(kept).length ? { dark: colors.dark, light: colors.light, names: kept } : { dark: colors.dark, light: colors.light };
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
// modes' design, scene and colors, and its optional parts. A pack has one
// body font, so the dark theme's is taken.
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
  if (t.font !== DEFAULT_FONT) pack.font = t.font;
  if (t.headingFont) pack.headingFont = t.headingFont;
  if (t.status) pack.status = t.status;
  if (t.statusLight) pack.statusLight = t.statusLight;
  if (t.wallpaper) pack.wallpaper = t.wallpaper;
  if (t.wallpaperLight) pack.wallpaperLight = t.wallpaperLight;
  return pack;
}

export function siteThemeFromCustomTheme(
  theme: CustomTheme,
  mode: "system" | "light" | "dark"
) {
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
    tuneLight: theme.tuneLight,
    sceneIntensity: theme.sceneFx?.intensity,
    sceneMotion: theme.sceneFx?.motion,
    sceneIntensityLight: theme.sceneFxLight?.intensity,
    sceneMotionLight: theme.sceneFxLight?.motion,
    headingFont: theme.headingFont,
    headingFontLight: theme.headingFontLight,
    density: theme.density,
    densityLight: theme.densityLight,
    status: theme.status,
    statusLight: theme.statusLight,
    wallpaper: theme.wallpaper,
    wallpaperLight: theme.wallpaperLight,
  };
}

// Validate one stored/imported entry into a CustomTheme, or null if it's
// unusable. Carries the load-time migrations: flat colors wrap into both modes
// (sanitizeModeColors), pre-designs/scenes themes default to Glass/Aurora, and
// pre-independent themes fall back to their dark-mode design/scene/font for
// light. One relaxation over a strict parse — a missing/non-string id is minted
// rather than dropping the whole entry, so an import that omits ids still lands.
export function sanitizeCustomTheme(input: unknown): CustomTheme | null {
  const colors = sanitizeModeColors(input);
  const t = input as Record<string, unknown> | null;
  if (!colors || !t || typeof t.name !== "string") return null;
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
  return {
    id: typeof t.id === "string" ? t.id : newThemeId(),
    // A code or file can bring a name that's empty or only spaces; a card
    // with no name can't be told from the rest.
    name: keptThemeName(t.name) || "Untitled theme",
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

// Parse a themes-export file into sanitized themes, forgiving about the exact
// shape: a bare array of themes (what our own export writes), a single theme
// object, or an object with a `themes` array. Every id is re-minted — ids from a
// file can collide with themes already in this browser's list, and the importer
// de-dupes on content, not id. Returns [] for anything unusable.
export function parseThemesExport(input: unknown): CustomTheme[] {
  const obj = input && typeof input === "object" ? (input as Record<string, unknown>) : null;
  const list: unknown[] = Array.isArray(input)
    ? input
    : obj && Array.isArray(obj.themes)
      ? obj.themes
      : obj
        ? [obj]
        : [];
  return list.flatMap((t) => {
    const theme = sanitizeCustomTheme(t);
    return theme ? [{ ...theme, id: newThemeId() }] : [];
  });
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
// theme's JSON without its id, so it can be pasted into another browser or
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

export function encodeThemeCode(theme: CustomTheme): string {
  const { id: _id, ...rest } = theme;
  void _id;
  return CODE_PREFIX + bytesToBase64Url(new TextEncoder().encode(JSON.stringify(rest)));
}

// The theme in a code (whitespace around it is ignored), or null when it
// isn't one. Accepts the bare code or a full /account#theme=<code> link.
export function decodeThemeCode(input: string): CustomTheme | null {
  let text = input.trim();
  const hash = text.indexOf("#theme=");
  if (hash >= 0) text = text.slice(hash + "#theme=".length);
  if (!text.startsWith(CODE_PREFIX)) return null;
  const bytes = base64UrlToBytes(text.slice(CODE_PREFIX.length));
  if (!bytes) return null;
  try {
    const theme = sanitizeCustomTheme(JSON.parse(new TextDecoder().decode(bytes)));
    return theme ? { ...theme, id: newThemeId() } : null;
  } catch {
    return null;
  }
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

function saveModePair<T extends string>(
  key: string,
  pair: ModePair<T | null> | null
): void {
  if (typeof window === "undefined") return;
  try {
    if (pair && (pair.dark || pair.light)) {
      window.localStorage.setItem(
        key,
        JSON.stringify({ dark: pair.dark, light: pair.light })
      );
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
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

export function saveStatusColors(pair: ModePair<StatusChoice | null> | null): void {
  if (typeof window === "undefined") return;
  try {
    if (pair && (pair.dark || pair.light)) {
      window.localStorage.setItem(STATUS_KEY, JSON.stringify({ dark: pair.dark, light: pair.light }));
    } else {
      window.localStorage.removeItem(STATUS_KEY);
    }
  } catch {
    // ignore
  }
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

// The layout density (#330), per mode.
export const DENSITY_KEY = "ctrlcenter:density";

export function loadDensity(): ModePair<Density | null> {
  return loadModePair(DENSITY_KEY, isDensity);
}

export function saveDensity(pair: ModePair<Density | null> | null): void {
  saveModePair(DENSITY_KEY, pair);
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
