"use client";

// The visitor's look (#290 split from PrefsProvider): appearance mode, the
// per-mode design/scene/font, custom colors and accents, saved themes, and
// the DOM application of all of it. PrefsProvider exposes the result as its
// own context (useLookPrefs), so a color change doesn't re-render consumers
// that only read the location or favorites.
//
// Every paint here reads the latest state (./lookState), never the render's:
// a setter writes its slice, then calls paintLook/paintChrome, so a handler
// that calls several setters in one click paints each from what the earlier
// ones just set (#429); one wrapped in `batch` paints each kind once, as it
// ends (#440). The site default a paint falls back to is resolved
// from that state too (the day/night schedule switch), through pure helpers
// of the theme rather than this render's closures (#395).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type FirstLook,
  beforeRef,
  GONE_REF,
  NEW_REF,
  loadActiveTheme,
  loadActiveThemeNames,
  loadPutOn,
  loadUnderPalettes,
  loadAlong,
  NO_ALONG,
  packRef,
  paletteChanged,
  savedRef,
  SITE_REF,
  type Along,
  type ColorParts,
  type UnderPalettes,
  saveActiveTheme,
  loadThemes,
  loadAccentOverride,
  saveAccentOverride,
  loadDesign,
  saveDesign,
  loadScene,
  saveScene,
  loadFont,
  saveFont,
  loadTune,
  saveTune,
  loadSceneFx,
  saveSceneFx,
  loadReduceMotion,
  saveReduceMotion,
  loadTextSize,
  saveTextSize,
  loadHeadingFont,
  saveHeadingFont,
  loadDensity,
  loadDensityBefore,
  densityNow,
  saveDensity,
  wearDensity,
  loadTypography,
  saveTypography,
  loadIcons,
  saveIcons,
  loadStatusColors,
  saveStatusColors,
  loadWallpaper,
  saveWallpaper,
  loadPackChoice,
  loadPackPicks,
  savePackChoice,
  loadFollowSchedule,
  saveFollowSchedule,
  NO_ACCENT_OVERRIDES,
  type HeadingChoice,
  type WallpaperChoice,
  type TuneChoice,
  type SceneFxChoice,
  type StatusChoice,
  type TypographyChoice,
  type IconsChoice,
  type CustomTheme,
  type AccentColors,
  type AccentOverrides,
  type LookNames,
  type ModePair,
  type PutOn,
} from "@/lib/prefs";
import { colorSetsEqual, hadBefore, packByColors, packByRef, packDesign, packKey, packScene, sceneFxEqual, semanticEqual, tunesEqual, wallpaperEqual } from "@/lib/theme";
import type {
  ColorSet,
  Density,
  DesignId,
  ModeColors,
  MotionLevel,
  SceneFx,
  SceneId,
  SemanticColors,
  ThemePack,
  Tune,
  VisitorTheming,
  Wallpaper,
} from "@/lib/theme";
import type { FontId } from "@/lib/fonts";
import { iconsEqual, sanitizeIcons, withIcons, type IconStyle } from "@/lib/icon-style";
import { sanitizeTypography, typographyEqual, type TextSize, type Typography } from "@/lib/typography";
import { wornType, type OwnType } from "@/lib/theme-schedule";
import {
  applyAll as paintAll,
  applyDesign,
  applyFont,
  applyHeadingFont,
  applyScene,
  isLightColor,
  overrideFor,
  resolveAccent,
  resolveDark,
  variantFor,
  type Accent,
  type Mode,
  type Theme,
} from "./themeApply";
import { useSavedThemes } from "./useSavedThemes";
import { forMode, initialLookState, loadOwnLook, loadWaiting, NO_CHOICE, storeAsItWas, storeLook, useLookState, type LookState, type OwnLook } from "./lookState";

export const THEME_KEY = "ctrlcenter:theme";

// The admin-configured site default theme. Visitor choices override each part.
// The optional custom default colors are a cohesive light+dark pair (dark =
// `background`/`foreground`, light = `backgroundLight`/`foregroundLight`); when
// set they seed the surface for un-customized visitors in each mode. The accent
// pair is shared across both modes.
export type DefaultTheme = {
  mode: Theme;
  // The dark-mode design/scene/font; the optional `*Light` fields let the admin
  // set a wholly different look for light mode (falling back to the dark parts).
  design: DesignId;
  scene: SceneId;
  font: FontId;
  designLight?: DesignId;
  sceneLight?: SceneId;
  fontLight?: FontId;
  accentFrom: string;
  accentTo: string;
  accentFromLight?: string;
  accentToLight?: string;
  background?: string;
  foreground?: string;
  backgroundLight?: string;
  foregroundLight?: string;
  // The site default's fine-tune over the design, per mode (#326).
  tune?: Tune;
  tuneLight?: Tune;
  // The site default's scene effects, per mode (#327).
  sceneIntensity?: number;
  sceneMotion?: MotionLevel;
  sceneIntensityLight?: number;
  sceneMotionLight?: MotionLevel;
  // The site default's heading font and density, per mode (#330).
  headingFont?: FontId;
  headingFontLight?: FontId;
  density?: Density;
  densityLight?: Density;
  // The site default's type settings, per mode (#824).
  typography?: Typography;
  typographyLight?: Typography;
  // How the site default draws icons (#832), in both modes.
  icons?: IconStyle;
  // The site's own fonts and type settings (#1289), where the ones above
  // are its default theme's: what a theme with none of its own is worn in.
  own?: OwnType;
  // The site default's semantic colors, per mode (#331).
  status?: SemanticColors;
  statusLight?: SemanticColors;
  // The site default's wallpaper, per mode (#333).
  wallpaper?: Wallpaper;
  wallpaperLight?: Wallpaper;
};

// The parts of a look a theme is matched by, for a mode.
export type LookParts = Pick<
  LookValue,
  | "designFor"
  | "sceneFor"
  | "colorsFor"
  | "tuneFor"
  | "sceneFxFor"
  | "fontFor"
  | "headingFontFor"
  | "typographyFor"
  | "iconsFor"
  | "iconsFromSite"
  | "statusFor"
  | "wallpaperFor"
  | "densityFor"
  | "ownFontFor"
  | "ownHeadingFontFor"
  | "ownTypographyFor"
  | "ownIconsFor"
>;

export type LookValue = {
  theme: Theme;
  // The appearance mode actually displayed now ("dark"/"light"). A live theme-
  // builder preview can make this differ from `theme` (the saved choice) without
  // persisting anything.
  resolvedMode: Mode;
  // Resolved for the current display mode (what's on <html> right now).
  design: DesignId;
  scene: SceneId;
  font: FontId;
  // Resolved design/scene/font for a specific mode — for the theme builder, whose
  // Editing toggle designs the non-displayed mode independently.
  designFor: (mode: Mode) => DesignId;
  sceneFor: (mode: Mode) => SceneId;
  fontFor: (mode: Mode) => FontId;
  // The site's font and heading font for a mode: what it falls back to with
  // none chosen (#373), the site's own under a whole theme (restOf).
  defaultFontFor: (mode: Mode) => FontId;
  defaultHeadingFontFor: (mode: Mode) => FontId | null;
  // The site's own font, heading font, type settings and density (#1289): the
  // default's, unless its default theme brought those. A theme with none
  // of its own is worn, previewed and recognised in these.
  ownFontFor: (mode: Mode) => FontId;
  ownHeadingFontFor: (mode: Mode) => FontId | null;
  ownTypographyFor: (mode: Mode) => Typography | null;
  ownDensityFor: (mode: Mode) => Density;
  ownIconsFor: (mode: Mode) => IconStyle | null;
  // The effective fine-tune for a mode (visitor's, else the admin default),
  // or null when the design is untouched (#326).
  tuneFor: (mode: Mode) => Tune | null;
  // The effective scene effects for a mode (visitor's, else the admin
  // default), or null when the scene is as designed (#327).
  sceneFxFor: (mode: Mode) => SceneFx | null;
  // The effective colors for a mode — the active look's variant (else the
  // admin default, else the stock colors) with that mode's accent override
  // applied — so the builder can tell which theme or palette is active (#328).
  colorsFor: (mode: Mode) => ColorSet;
  // The effective heading font for a mode (null = the body font) and the
  // density (#330).
  headingFontFor: (mode: Mode) => FontId | null;
  densityFor: (mode: Mode) => Density;
  // The reader's own density for a mode, whatever theme's is in its place,
  // or null for the site's; and whether the one there was set as part of the
  // look, in the theme builder, and isn't as it was before (#1371). (A theme
  // that has its own stands in for it too.)
  ownDensity: (mode: Mode) => Density | null;
  densitySetInLook: (mode: Mode) => boolean;
  // The effective type settings for a mode, or null when they're all
  // standard (#824), and the site's: what the mode falls back to with none
  // chosen, as the fonts above.
  typographyFor: (mode: Mode) => Typography | null;
  defaultTypographyFor: (mode: Mode) => Typography | null;
  // How icons are drawn in a mode (#832), or null for as the app draws
  // them, and whether that's the site's look's: not chosen here, nor left to
  // the site by a theme that was.
  iconsFor: (mode: Mode) => IconStyle | null;
  iconsFromSite: (mode: Mode) => boolean;
  // The effective semantic colors for a mode, or null for the stylesheet's
  // defaults (#331).
  statusFor: (mode: Mode) => SemanticColors | null;
  // The effective wallpaper for a mode, or null for none (#333).
  wallpaperFor: (mode: Mode) => Wallpaper | null;
  // What this visitor may change (#335): "all" for an admin.
  visitorTheming: VisitorTheming;
  // The visitor's Reduce motion switch, and the motion level the scenes run
  // at now: "off" when the switch is on, else the displayed mode's effects.
  reduceMotion: boolean;
  motion: MotionLevel;
  // The reader's own text size (#824), or null for "As themed": theirs as
  // the switch is, used in place of any theme's and no part of a look.
  textSize: TextSize | null;
  setTextSize: (size: TextSize | null) => void;
  // True once the stored look (saved themes included) has been read on
  // mount, so a consumer that writes the saved list from a link (#329) can
  // wait for it rather than clobber it with the empty SSR state.
  hydrated: boolean;
  // Whether this visitor chose any part of a mode's look; false is the
  // site's look as it is. A look of your own that no theme holds is lost
  // when a theme goes on over it, so the builder asks first (#760).
  chosenFor: (mode: Mode) => boolean;
  // The site's own colors and scene effects for a mode, where those are all
  // that was changed here, or null (#937): a palette over the site's look.
  siteUnder: (mode: Mode) => { colors: ColorSet; sceneFx: SceneFx | null } | null;
  // The site's look as it is with nothing chosen here, and whether it has a
  // density of its own: what changes made straight over it started from.
  siteParts: LookParts & { densitySet: (mode: Mode) => boolean };
  // How many times each mode's look has changed as another device's was
  // brought in (#1110): what's on it then wasn't all made here (#1353).
  arrived: Record<Mode, number>;
  // Whether a whole theme was put on a mode (restOf), rather than parts
  // chosen one by one over the site's look.
  wearsWhole: (mode: Mode) => boolean;
  // Whether the effective background reads as light (for theme-aware icons).
  surfaceIsLight: boolean;
  // Whether the page draws its icons in two tones of one color (#832).
  iconsToned: boolean;
  customThemes: CustomTheme[];
  // The active look's full light+dark pair, and the color set resolved for the
  // current mode (what the builder's pickers show).
  activeLook: ModeColors | null;
  // The saved theme each mode's colors were put on from, by name, where that
  // theme may be kept only in another browser (#1051).
  lookNames: LookNames;
  // The reader's own look as it's stored, where only the site's themes may be
  // picked and it isn't read (#1371): what it is in each mode, as this has it
  // for the look that's worn. Null where theirs is the one that's worn.
  waiting: LookValue | null;
  // The theme last put on each mode, by its ref: which one it is, where
  // several have its look (#1197).
  putOn: PutOn;
  activeColors: ColorSet | null;
  // Per-mode standalone accent overrides, and the accent resolved for the
  // current display mode.
  accentOverride: AccentOverrides;
  activeAccent: AccentColors;
  setTheme: (theme: Theme) => void;
  // Preview a mode's appearance without persisting it (theme builder). Passing
  // null drops the preview and returns to the saved `theme`.
  setPreviewMode: (mode: Mode | null) => void;
  setDesign: (design: DesignId, mode: Mode) => void;
  setScene: (scene: SceneId, mode: Mode) => void;
  setFont: (font: FontId, mode: Mode) => void;
  // A mode's fine-tune: a tune, "none" (the design as drawn, even over an
  // admin default tune, #395), or null (not chosen: the admin default). The
  // scene effects and the status colors take the same three (#395).
  setTune: (tune: TuneChoice | null, mode: Mode) => void;
  setSceneFx: (fx: SceneFxChoice | null, mode: Mode) => void;
  setReduceMotion: (reduce: boolean) => void;
  // A heading font for a mode: a face, "body" (follow the body font, even
  // over an admin default heading face), or null (not chosen).
  setHeadingFont: (font: HeadingChoice | null, mode: Mode) => void;
  // The reader's own density, kept as themes come and go; and a look's, set
  // in the theme builder, which goes when another is put on (#1371).
  setDensity: (density: Density | null, mode: Mode) => void;
  setLookDensity: (density: Density, mode: Mode) => void;
  // A mode's type settings: the ones that aren't standard, "none" (all
  // standard, even over an admin default's), or null (not chosen).
  setTypography: (typography: TypographyChoice | null, mode: Mode) => void;
  // One part of how a mode's icons are drawn, which the other's then are too (#832).
  setIconPart: (patch: IconStyle, mode: Mode) => void;
  // A mode's icons as they're stored, null where nothing was chosen, and
  // the setter for them alone: for putting back what a press changed.
  iconsChosen: (mode: Mode) => IconsChoice | null;
  setIcons: (icons: IconsChoice | null, mode: Mode) => void;
  setStatusColors: (status: StatusChoice | null, mode: Mode) => void;
  // A wallpaper for a mode: an image, "none" (no wallpaper, even over an
  // admin default), or null (not chosen).
  setWallpaper: (wallpaper: WallpaperChoice | null, mode: Mode) => void;
  applyPack: (pack: ThemePack, mode: Mode, own?: boolean) => void;
  // `from`: the theme they're of, by its ref, and one of yours by name too.
  applyThemeColors: (colors: ModeColors, mode?: Mode, from?: { ref: string; name?: string }) => void;
  // What each mode wore under the palette on it (#937), the parts a palette
  // changes as a mode has them stored, and the setter for them: a palette
  // put on, with what it goes over, or taken off, with nothing under it.
  under: UnderPalettes;
  colorPartsFor: (mode: Mode) => ColorParts;
  wearColorParts: (parts: Partial<Record<Mode, ColorParts>>, under?: UnderPalettes) => void;
  // The look as it is, and some of its modes put back to that whole later:
  // what a new theme replaced, when it's let go (#1390).
  keepLook: () => LookState;
  wearKept: (kept: LookState, modes: readonly Mode[]) => void;
  // What the color-blind safe colors and the icons, which go on both modes
  // with one press, took the place of in each (#1353), and the setter for it.
  // A theme put on a mode ends that mode's.
  along: Along;
  setAlong: (along: Along) => void;
  // A mode's scene effects as chosen, or the site's where they're not.
  sceneFxAs: (choice: SceneFxChoice | null, mode: Mode) => SceneFx | null;
  setBaseColors: (
    background: string,
    foreground: string,
    targetDark?: boolean
  ) => void;
  // Set or clear one mode's standalone accent (light and dark are independent).
  setAccentOverride: (accent: AccentColors | null, mode: Mode) => void;
  // The theme as saved, or null when it couldn't be persisted (storage unavailable).
  // With `overwriteId`, replaces that saved theme in place (same id and list
  // position) instead of appending a second copy; with `mode`, in that look
  // alone, which is then the one it's worn in. Where that theme was changed in
  // another tab since, it's left as it is there, and this one is kept beside it
  // with an id and a name of its own (#1371).
  saveNamedTheme: (name: string, overwriteId?: string, mode?: Mode) => CustomTheme | null;
  // On both looks, or on one alone.
  applyNamedTheme: (id: string, mode?: Mode) => void;
  // Save (unless already saved) and apply a theme from a code or link; null
  // when it couldn't be stored. `beside`: as for an import, below.
  adoptTheme: (theme: CustomTheme) => { theme: CustomTheme; beside: string[] } | null;
  // Rename a saved theme in place. Returns false for an empty name, an unknown
  // id, or a failed write.
  renameNamedTheme: (id: string, name: string) => boolean;
  // False where the browser couldn't store it, and it's still there.
  deleteNamedTheme: (id: string) => boolean;
  // Append already-sanitized imported themes, skipping any that duplicate an
  // existing or just-imported one. Returns those added, and how many
  // kept here were given the whole of a name they had cut (#1094), with the cut
  // names kept beside a whole one (`beside`), or null when the write couldn't
  // be persisted.
  importNamedThemes: (themes: CustomTheme[]) => { added: CustomTheme[]; renamed: number; beside: string[] } | null;
  clearCustomTheme: () => void;
  resetTheme: () => void;
  // One mode back to the site's look, following it again (#1353).
  clearMode: (mode: Mode) => void;
};

// The admin default parts for a mode, from a site default theme: light
// falls back to the dark part when the admin hasn't set a separate light
// value. Pure functions of the theme, so a paint can resolve them for
// whichever site default the latest state picks (#395).
function defDesign(dt: DefaultTheme, dark: boolean): DesignId {
  return dark ? dt.design : dt.designLight ?? dt.design;
}
function defScene(dt: DefaultTheme, dark: boolean): SceneId {
  return dark ? dt.scene : dt.sceneLight ?? dt.scene;
}
function defFont(dt: DefaultTheme, dark: boolean): FontId {
  return dark ? dt.font : dt.fontLight ?? dt.font;
}
function defTune(dt: DefaultTheme, dark: boolean): Tune | null {
  return (dark ? dt.tune : dt.tuneLight ?? dt.tune) ?? null;
}
// A heading of null means the body font.
function defHeading(dt: DefaultTheme, dark: boolean): FontId | null {
  return (dark ? dt.headingFont : dt.headingFontLight ?? dt.headingFont) ?? null;
}
function defDensity(dt: DefaultTheme, dark: boolean): Density {
  return (dark ? dt.density : dt.densityLight ?? dt.density) ?? "comfortable";
}
// The site default with its own fonts, type settings and density in place of the
// ones its default theme brought (#1289). `own` stands whole: a part it
// leaves out is none, not the default's.
function ownOf(dt: DefaultTheme): DefaultTheme {
  const own = dt.own;
  if (!own) return dt;
  return {
    ...dt,
    font: own.font,
    fontLight: own.fontLight,
    headingFont: own.headingFont,
    headingFontLight: own.headingFontLight,
    typography: own.typography,
    typographyLight: own.typographyLight,
    density: own.density,
    densityLight: own.densityLight,
    icons: own.icons,
  };
}
// The site default a mode's font, heading font, type settings and density
// (#1297) fall back to where it chose none (#1289). Wearing a whole theme, that's the site's
// own: a theme picked before leaves its fonts to the site, and isn't given
// the fonts of whichever theme becomes the default later. Otherwise it's
// the default as it is, its theme's fonts included, for someone who changed
// a color. Putting a theme on stores every other part of the look, "none"
// included, which changing one doesn't: that's how the two are told apart,
// for themes picked before this too. The scene effects aren't asked after:
// a palette that turned the scene down clears them as it goes.
// themePaint.readStored goes by the same.
type ThemeParts = Pick<LookState, "designs" | "scenes" | "tunes" | "statuses" | "wallpapers">;
const wearsWhole = (s: ThemeParts, dark: boolean) => [s.designs, s.scenes, s.tunes, s.statuses, s.wallpapers].every((pair) => forMode<unknown>(pair, dark) !== null);
function restOf(s: ThemeParts, dt: DefaultTheme, dark: boolean): DefaultTheme {
  return wearsWhole(s, dark) ? ownOf(dt) : dt;
}
// Null when the mode's are all standard: light's own, else dark's.
function defTypography(dt: DefaultTheme, dark: boolean): Typography | null {
  return sanitizeTypography(dark ? dt.typography : dt.typographyLight ?? dt.typography);
}
// Null when they're as the app draws them.
function defIcons(dt: DefaultTheme): IconStyle | null {
  return sanitizeIcons(dt.icons);
}
function defStatus(dt: DefaultTheme, dark: boolean): SemanticColors | null {
  return (dark ? dt.status : dt.statusLight ?? dt.status) ?? null;
}
function defWallpaper(dt: DefaultTheme, dark: boolean): Wallpaper | null {
  return (dark ? dt.wallpaper : dt.wallpaperLight ?? dt.wallpaper) ?? null;
}
// The admin default scene effects for a mode: light falls back to dark per
// field; null when neither field is set.
function defSceneFx(dt: DefaultTheme, dark: boolean): SceneFx | null {
  const intensity = dark ? dt.sceneIntensity : dt.sceneIntensityLight ?? dt.sceneIntensity;
  const motion = dark ? dt.sceneMotion : dt.sceneMotionLight ?? dt.sceneMotion;
  if (intensity === undefined && motion === undefined) return null;
  return { intensity: intensity ?? 100, motion: motion ?? "normal" };
}
// The admin default accent, shared across both modes.
function defAccent(dt: DefaultTheme): Accent {
  return { from: dt.accentFrom, to: dt.accentTo };
}
// The admin custom default colors as a light+dark pair (a baseline look for
// a visitor who hasn't customized colors), or null without them. Light
// falls back to the dark surface colors — and to the shared accent, unless
// the default theme carries its own light accents (a promoted theme does,
// #142).
function adminLookOf(dt: DefaultTheme): ModeColors | null {
  if (!dt.background || !dt.foreground) return null;
  return {
    dark: { background: dt.background, foreground: dt.foreground, accentFrom: dt.accentFrom, accentTo: dt.accentTo },
    light: {
      background: dt.backgroundLight ?? dt.background,
      foreground: dt.foregroundLight ?? dt.foreground,
      accentFrom: dt.accentFromLight ?? dt.accentFrom,
      accentTo: dt.accentToLight ?? dt.accentTo,
    },
  };
}

// The effective part for a mode, from the visitor's per-mode pair over the
// site default `dt`: the visitor's choice; their explicit "none" ("body" for
// the heading) — the design as drawn, the scene as designed, the standard
// status colors, no wallpaper, the body font — which clears an admin default
// too (#395); else the admin default. One rule, shared by the render's
// resolvers and the paints, so "nothing chosen" never stands in for "none".
function tuneOf(pair: ModePair<TuneChoice | null>, dt: DefaultTheme, dark: boolean): Tune | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defTune(dt, dark);
}
function sceneFxOf(pair: ModePair<SceneFxChoice | null>, dt: DefaultTheme, dark: boolean): SceneFx | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defSceneFx(dt, dark);
}
function statusOf(pair: ModePair<StatusChoice | null>, dt: DefaultTheme, dark: boolean): SemanticColors | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defStatus(dt, dark);
}
function headingOf(pair: ModePair<HeadingChoice | null>, dt: DefaultTheme, dark: boolean): FontId | null {
  const v = forMode(pair, dark);
  if (v === "body") return null;
  return v ?? defHeading(dt, dark);
}
function typographyOf(pair: ModePair<TypographyChoice | null>, dt: DefaultTheme, dark: boolean): Typography | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defTypography(dt, dark);
}
function iconsOf(pair: ModePair<IconsChoice | null>, dt: DefaultTheme, dark: boolean): IconStyle | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defIcons(dt);
}
function wallpaperOf(pair: ModePair<WallpaperChoice | null>, dt: DefaultTheme, dark: boolean): Wallpaper | null {
  const v = forMode(pair, dark);
  if (v === "none") return null;
  return v ?? defWallpaper(dt, dark);
}

// A seeded color set for a mode when there's no active custom look yet —
// the admin default colors, else the CSS :root / .theme-light values, with
// the accent resolved from `override` — so editing one mode never leaves the
// other mode's colors null.
function seedFor(override: AccentOverrides, dt: DefaultTheme, dark: boolean): ColorSet {
  const adminLook = adminLookOf(dt);
  const a = resolveAccent(overrideFor(override, dark), variantFor(adminLook, dark), defAccent(dt));
  const ad = adminLook ? (dark ? adminLook.dark : adminLook.light) : null;
  return {
    background: ad?.background ?? (dark ? "#06070d" : "#eceef3"),
    foreground: ad?.foreground ?? (dark ? "#f4f4f6" : "#181b24"),
    accentFrom: a.from,
    accentTo: a.to,
  };
}

// What a look is in each mode, its parts as they were chosen over the site's:
// the one that's worn, and the reader's own while it waits (#1371).
function lookIn(s: OwnLook, site: DefaultTheme) {
  const rest = (mode: Mode) => restOf(s, site, mode === "dark");
  const chosen = (pairs: readonly ModePair<unknown>[], mode: Mode) => pairs.some((pair) => pair[mode] !== null);
  const densityFor = (mode: Mode): Density => s.densities[mode] ?? defDensity(rest(mode), mode === "dark");
  return {
    designFor: (mode: Mode): DesignId => s.designs[mode] ?? defDesign(site, mode === "dark"),
    sceneFor: (mode: Mode): SceneId => s.scenes[mode] ?? defScene(site, mode === "dark"),
    fontFor: (mode: Mode): FontId => s.fonts[mode] ?? defFont(rest(mode), mode === "dark"),
    tuneFor: (mode: Mode) => tuneOf(s.tunes, site, mode === "dark"),
    sceneFxFor: (mode: Mode) => sceneFxOf(s.sceneFxs, site, mode === "dark"),
    headingFontFor: (mode: Mode) => headingOf(s.headings, rest(mode), mode === "dark"),
    densityFor,
    densitySetInLook: (mode: Mode) => s.densityBefore[mode] !== undefined && (s.densityBefore[mode] ?? defDensity(rest(mode), mode === "dark")) !== densityFor(mode),
    typographyFor: (mode: Mode) => typographyOf(s.typographies, rest(mode), mode === "dark"),
    iconsFor: (mode: Mode) => iconsOf(s.icons, rest(mode), mode === "dark"),
    iconsFromSite: (mode: Mode) => s.icons[mode] === null && !wearsWhole(s, mode === "dark"),
    statusFor: (mode: Mode) => statusOf(s.statuses, site, mode === "dark"),
    wallpaperFor: (mode: Mode) => wallpaperOf(s.wallpapers, site, mode === "dark"),
    colorsFor: (mode: Mode): ColorSet => {
      const dark = mode === "dark";
      const cs = variantFor(s.activeLook ?? adminLookOf(site), dark) ?? seedFor(s.accentOverride, site, dark);
      const a = resolveAccent(overrideFor(s.accentOverride, dark), cs, defAccent(site));
      return { ...cs, accentFrom: a.from, accentTo: a.to };
    },
    // Colors are stored as a pair, the other mode seeded from the site's
    // when one is set, so a mode's colors count only where they differ.
    chosenFor: (mode: Mode) => {
      const colors = variantFor(s.activeLook, mode === "dark");
      return (
        (colors !== null && !colorSetsEqual(colors, seedFor(s.accentOverride, site, mode === "dark"))) ||
        overrideFor(s.accentOverride, mode === "dark") !== null ||
        chosen([s.designs, s.scenes, s.fonts, s.tunes, s.sceneFxs, s.headings, s.densities, s.typographies, s.icons, s.statuses, s.wallpapers], mode)
      );
    },
    siteUnder: (mode: Mode) => {
      if (chosen([s.designs, s.scenes, s.fonts, s.tunes, s.headings, s.densities, s.typographies, s.icons, s.statuses, s.wallpapers], mode)) return null;
      return { colors: seedFor(NO_ACCENT_OVERRIDES, site, mode === "dark"), sceneFx: defSceneFx(site, mode === "dark") };
    },
    wearsWhole: (mode: Mode) => wearsWhole(s, mode === "dark"),
    colorPartsFor: (mode: Mode): ColorParts => ({
      colors: s.activeLook?.[mode] ?? null,
      accent: s.accentOverride[mode],
      name: s.lookNames[mode],
      sceneFx: s.sceneFxs[mode],
      status: s.statuses[mode],
    }),
    under: s.under,
    along: s.along,
    activeLook: s.activeLook,
    lookNames: s.lookNames,
    putOn: s.putOn,
    accentOverride: s.accentOverride,
  };
}

// What's kept beside a look once a mode of it is changed by hand, or null
// where that's as it was. It's no longer the saved theme it was put on from,
// so it forgets that theme's name (#1051), but not which theme it was
// changed from, nor that it was the site's look (#1353): Undo goes back
// there. The look a deleted theme left is from nowhere: changed, it's yours.
// Under a palette, the theme's name goes too, or taking the palette off gave
// it back to a look that wasn't that theme's any more, which was then lost
// with nothing asked (#1353); but not for a `part` the palette changed as
// well, which goes back with it.
function changedByHand(s: LookState, mode: Mode, packs: readonly ThemePack[], part?: "colors" | "sceneFx" | "status"): Pick<LookState, "lookNames" | "putOn" | "under"> | null {
  const { lookNames, putOn, under } = s;
  const beneath = under[mode];
  const [ref, name] = [putOn[mode], lookNames[mode]];
  // From before the theme was kept with the look, it's known by its name:
  // one of yours, or one that isn't here. Else a site theme by its colors,
  // while it has them (#1381), unless one of yours has the same.
  const before = () => {
    const known = name ?? beneath?.was.name;
    if (known !== undefined) return savedRef(loadThemes().find((t) => t.name === known)?.id ?? "");
    if (!wearsWhole(s, mode === "dark")) return SITE_REF;
    const colors = beneath?.was.colors ?? s.activeLook?.[mode];
    const pack = colors && !s.accentOverride[mode] ? packByColors(packs, colors, mode) : undefined;
    if (!pack || loadThemes().some((t) => colorSetsEqual(t[mode], pack[mode]))) return undefined;
    // Put on back then, it's that theme as it was: Undo has that back.
    return (hadBefore(pack, forMode(s.designs, mode === "dark"), mode === "dark") ? beforeRef : packRef)(packKey(pack));
  };
  const from = ref === GONE_REF ? undefined : (ref ?? beneath?.theme ?? before());
  const forgets = beneath?.was.name !== undefined && part !== "colors" && !(part && paletteChanged(beneath, part));
  if (name === undefined && from === ref && !forgets) return null;
  return {
    lookNames: { ...lookNames, [mode]: undefined },
    putOn: { ...putOn, [mode]: from },
    under: forgets ? { ...under, [mode]: { ...beneath, was: { ...beneath.was, name: undefined } } } : under,
  };
}

// What went on along with the other mode's, once a mode has a theme of its
// own put on.
const withoutMode = ({ status, icons }: Along, mode: Mode): Along => ({
  status: { ...status, [mode]: undefined },
  icons: { ...icons, [mode]: undefined },
});

// Whether a mode's look is chosen alike in two states: by value, as what's
// read from the browser is made anew each time.
function chosenAlike(a: LookState, b: LookState, mode: Mode): boolean {
  const same = <T extends object>(of: (s: LookState) => T | "none" | null | undefined, equal: (x: T, y: T) => boolean) => {
    const [x, y] = [of(a) ?? null, of(b) ?? null];
    return x === y || (x !== null && y !== null && x !== "none" && y !== "none" && equal(x, y));
  };
  return (
    (["designs", "scenes", "fonts", "headings", "densities"] as const).every((part) => a[part][mode] === b[part][mode]) &&
    same<ColorSet>((s) => s.activeLook?.[mode], colorSetsEqual) &&
    same<AccentColors>((s) => s.accentOverride[mode], (x, y) => x.from === y.from && x.to === y.to) &&
    same<Tune>((s) => s.tunes[mode], tunesEqual) &&
    same<SceneFx>((s) => s.sceneFxs[mode], sceneFxEqual) &&
    same<Typography>((s) => s.typographies[mode], typographyEqual) &&
    same<IconStyle>((s) => s.icons[mode], iconsEqual) &&
    same<SemanticColors>((s) => s.statuses[mode], semanticEqual) &&
    same<Wallpaper>((s) => s.wallpapers[mode], wallpaperEqual)
  );
}

// Whether the visitor chose an appearance mode of their own, which a site
// default's mode (a phase's, a pinned board's) then doesn't replace. Under
// the "none" policy nothing stored is read.
function hasOwnMode(policy: VisitorTheming): boolean {
  if (policy === "none") return false;
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return stored === "light" || stored === "dark" || stored === "system";
  } catch {
    return false;
  }
}

// All look state for `defaultTheme` — the site's theme for this page: a
// pinned board's (#337), else the current phase's under a day/night
// schedule (#336), else the site's own. `resetLook` drops every
// customization, mode included (the theme half of the global reset).
export function useLook(
  defaultTheme: DefaultTheme,
  // What this visitor may change (#335), the site's themes a "packs" choice
  // resolves against, and — under a schedule, off any pinned board — the
  // site's usual theme, which stands in for `defaultTheme` for a visitor
  // who turned the schedule off (#395). An admin gets "all" whatever the
  // site says.
  gate: { policy: VisitorTheming; packs: ThemePack[]; unscheduled?: DefaultTheme | null } = {
    policy: "all",
    packs: [],
  },
  // What the server read of the account's look, for the first render.
  first: FirstLook = {}
): {
  look: LookValue;
  resetLook: () => void;
  // The visitor's day/night schedule switch (#336): follow the site's
  // schedule (the default), or keep its usual theme under their own choices.
  followSchedule: boolean;
  setFollowSchedule: (follow: boolean) => void;
  // Reads what's stored again and shows it, after another device's changes
  // are put there (#1110).
  reread: () => void;
} {
  const policy = gate.policy;
  const sitePacks = gate.packs;
  const unscheduled = gate.unscheduled ?? null;
  // The look state, with the live mirror the paints read (`latest`) and the
  // one way to write it (`update`). The per-mode parts are visitor overrides:
  // a null per mode means "use the admin default". `previewMode` is a
  // non-persisted appearance-mode preview for the theme builder: lets the
  // visitor see a mode while editing it without changing their saved choice.
  const { state, latest, update } = useLookState(initialLookState(defaultTheme.mode, policy === "none" ? { ...first, mode: undefined } : first));
  const {
    theme,
    previewMode,
    designs,
    scenes,
    fonts,
    tunes,
    sceneFxs,
    reduceMotion,
    textSize,
    headings,
    densities,
    densityBefore,
    typographies,
    icons,
    statuses,
    wallpapers,
    activeLook,
    lookNames,
    waiting,
    putOn,
    accentOverride,
    under,
    along,
    followSchedule,
  } = state;
  // The site default in force for a state: the page's, or the site's usual
  // theme for a visitor who turned the schedule off. The paints take it from
  // the latest state, so the mount paint already honours the stored switch
  // and the phase's theme never shows for a paint first (#395).
  const siteOf = useCallback(
    (s: LookState): DefaultTheme => (s.followSchedule || !unscheduled ? defaultTheme : unscheduled),
    [defaultTheme, unscheduled]
  );
  const site = siteOf(state);
  const defaultAccent = useMemo(() => defAccent(site), [site]);
  const adminLook = useMemo(() => adminLookOf(site), [site]);
  const [hydrated, setHydrated] = useState(false);
  const [arrived, setArrived] = useState<Record<Mode, number>>({ dark: 0, light: 0 });
  // Tracks the OS color scheme so "system" mode resolves its surface lightness.
  const [systemDark, setSystemDark] = useState(false);

  // The mode actually shown on screen: a live builder preview overrides the
  // saved app mode (without persisting). Everything that drives the *display* —
  // the DOM classes/vars and the resolved design/scene/font — keys off this,
  // while persistence and the Preferences toggle still use the saved `theme`.
  const displayTheme: Theme = previewMode ?? theme;
  // The same, from the latest state — for a setter's "is this mode on
  // screen?" check, which must see a setTheme made a moment earlier.
  const liveTheme = useCallback((): Theme => latest().previewMode ?? latest().theme, [latest]);
  const onScreen = useCallback((mode: Mode) => (mode === "dark") === resolveDark(liveTheme()), [liveTheme]);

  // The effective parts for a mode, for this render: the visitor's per-mode
  // choice over the site default (see the *Of helpers above).
  const resolveDesign = useCallback(
    (dark: boolean): DesignId => forMode(designs, dark) ?? defDesign(site, dark),
    [designs, site]
  );
  const resolveScene = useCallback(
    (dark: boolean): SceneId => forMode(scenes, dark) ?? defScene(site, dark),
    [scenes, site]
  );
  // What a mode's type falls back to: see restOf.
  const rest = useCallback(
    (dark: boolean) => restOf({ designs, scenes, tunes, statuses, wallpapers }, site, dark),
    [designs, scenes, tunes, statuses, wallpapers, site]
  );
  const resolveFont = useCallback(
    (dark: boolean): FontId => forMode(fonts, dark) ?? defFont(rest(dark), dark),
    [fonts, rest]
  );
  const resolveTune = useCallback((dark: boolean): Tune | null => tuneOf(tunes, site, dark), [tunes, site]);
  const resolveSceneFx = useCallback(
    (dark: boolean): SceneFx | null => sceneFxOf(sceneFxs, site, dark),
    [sceneFxs, site]
  );
  const resolveHeading = useCallback(
    (dark: boolean): FontId | null => headingOf(headings, rest(dark), dark),
    [headings, rest]
  );
  const resolveDensity = useCallback(
    (dark: boolean): Density => forMode(densities, dark) ?? defDensity(rest(dark), dark),
    [densities, rest]
  );
  const resolveTypography = useCallback(
    (dark: boolean): Typography | null => typographyOf(typographies, rest(dark), dark),
    [typographies, rest]
  );
  const resolveIcons = useCallback(
    (dark: boolean): IconStyle | null => iconsOf(icons, rest(dark), dark),
    [icons, rest]
  );
  const resolveStatus = useCallback(
    (dark: boolean): SemanticColors | null => statusOf(statuses, site, dark),
    [statuses, site]
  );
  const resolveWallpaper = useCallback(
    (dark: boolean): Wallpaper | null => wallpaperOf(wallpapers, site, dark),
    [wallpapers, site]
  );

  // The two paints, and the only two: the colors, tune, effects, density,
  // type settings, status colors and wallpaper (drawLook), and the design/scene/font/
  // heading classes (drawChrome), each resolved for the mode on screen from
  // the LATEST state — what the setters have written so far in this handler
  // — never from this render's, so no setter has to hand a paint the part it
  // just set (#363, #373, #394, #429). A setter writes, then paints. The
  // site default is resolved from that state too (the schedule switch).
  const drawLook = useCallback(() => {
    const s = latest();
    const dt = siteOf(s);
    const theme = s.previewMode ?? s.theme;
    const dark = resolveDark(theme);
    paintAll({
      theme,
      // A per-visitor custom look wins, otherwise the admin custom default
      // colors, otherwise null = the built-in light/dark CSS defaults. The
      // admin default carries BOTH variants, so the mode just selects one.
      look: s.activeLook ?? adminLookOf(dt),
      accentOverride: s.accentOverride,
      defaultAccent: defAccent(dt),
      tune: tuneOf(s.tunes, dt, dark),
      sceneFx: sceneFxOf(s.sceneFxs, dt, dark),
      reduceMotion: s.reduceMotion,
      textSize: s.textSize,
      density: forMode(s.densities, dark) ?? defDensity(restOf(s, dt, dark), dark),
      typography: typographyOf(s.typographies, restOf(s, dt, dark), dark),
      icons: iconsOf(s.icons, restOf(s, dt, dark), dark),
      status: statusOf(s.statuses, dt, dark),
      wallpaper: wallpaperOf(s.wallpapers, dt, dark),
    });
  }, [latest, siteOf]);
  const drawChrome = useCallback(() => {
    const s = latest();
    const dt = siteOf(s);
    const dark = resolveDark(s.previewMode ?? s.theme);
    applyDesign(forMode(s.designs, dark) ?? defDesign(dt, dark));
    applyScene(forMode(s.scenes, dark) ?? defScene(dt, dark));
    const rest = restOf(s, dt, dark);
    applyFont(forMode(s.fonts, dark) ?? defFont(rest, dark));
    applyHeadingFont(headingOf(s.headings, rest, dark));
  }, [latest, siteOf]);

  // A setter asks for a paint; it runs at once, or, inside `batch`, once
  // when the batch ends. A handler that calls several setters (applyPack
  // calls nine) then paints each kind once rather than once per setter
  // (#440), and still before it returns, so the paint stays synchronous with
  // the click as the no-flash contract and the tests expect.
  const batchDepth = useRef(0);
  const pending = useRef({ look: false, chrome: false });
  const flush = useCallback(() => {
    const { look, chrome } = pending.current;
    pending.current = { look: false, chrome: false };
    if (look) drawLook();
    if (chrome) drawChrome();
  }, [drawLook, drawChrome]);
  const paintLook = useCallback(() => {
    pending.current.look = true;
    if (batchDepth.current === 0) flush();
  }, [flush]);
  const paintChrome = useCallback(() => {
    pending.current.chrome = true;
    if (batchDepth.current === 0) flush();
  }, [flush]);
  const batch = useCallback(
    (run: () => void) => {
      batchDepth.current++;
      try {
        run();
      } finally {
        if (--batchDepth.current === 0) flush();
      }
    },
    [flush]
  );

  // The seeded color set for a mode (seedFor above): `seedColorSet` from
  // this render's accents, for the builder's readers; `seedLook` both modes
  // from the latest — the base a one-mode color edit builds on when no
  // custom look exists yet.
  const seedColorSet = useCallback(
    (dark: boolean): ColorSet => seedFor(accentOverride, site, dark),
    [accentOverride, site]
  );
  const seedLook = useCallback((): ModeColors => {
    const s = latest();
    const dt = siteOf(s);
    return { dark: seedFor(s.accentOverride, dt, true), light: seedFor(s.accentOverride, dt, false) };
  }, [latest, siteOf]);

  const setTheme = useCallback(
    (next: Theme) => {
      // Committing a real mode ends any live preview.
      update({ previewMode: null, theme: next });
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Private mode / quota — theme just won't persist.
      }
      // Picking a mode keeps the effective look (visitor custom, else admin
      // default); it just re-resolves to that look's matching light/dark variant
      // — and to that mode's own design/scene/font, which are independent.
      paintLook();
      paintChrome();
    },
    [update, paintLook, paintChrome]
  );

  // Preview a mode's appearance live (theme builder) without persisting it, or
  // pass null to drop the preview and return to the saved mode. Only the display
  // changes — `theme` and localStorage are untouched, so leaving the page (which
  // clears this) reverts to the saved choice.
  const setPreviewMode = useCallback(
    (mode: Mode | null) => {
      update({ previewMode: mode });
      paintLook();
      paintChrome();
    },
    [update, paintLook, paintChrome]
  );

  // A mode's look is about to be changed by hand (changedByHand).
  const forgetName = useCallback(
    (mode: Mode, part?: "colors" | "sceneFx" | "status") => {
      const s = latest();
      const kept = changedByHand(s, mode, sitePacks, part);
      if (kept) storeLook(update(kept));
    },
    [latest, update, sitePacks]
  );

  // Set one mode's design/scene/font. Persists the per-mode pair and applies the
  // class immediately only when that mode is the one currently displayed.
  const setDesign = useCallback(
    (next: DesignId, mode: Mode) => {
      forgetName(mode);
      const { designs } = update((s) => ({ designs: { ...s.designs, [mode]: next } }));
      saveDesign(designs);
      if (onScreen(mode)) paintChrome();
    },
    [forgetName, update, onScreen, paintChrome]
  );

  const setScene = useCallback(
    (next: SceneId, mode: Mode) => {
      forgetName(mode);
      const { scenes } = update((s) => ({ scenes: { ...s.scenes, [mode]: next } }));
      saveScene(scenes);
      if (onScreen(mode)) paintChrome();
    },
    [forgetName, update, onScreen, paintChrome]
  );

  // Set one mode's font, or null to fall back to the site default (a theme
  // without a font of its own); the class swaps only when that mode is on
  // screen.
  const setFont = useCallback(
    (next: FontId | null, mode: Mode) => {
      forgetName(mode);
      const { fonts } = update((s) => ({ fonts: { ...s.fonts, [mode]: next } }));
      saveFont(fonts);
      if (onScreen(mode)) paintChrome();
    },
    [forgetName, update, onScreen, paintChrome]
  );

  // Apply (and persist) custom colors. With a `mode`, only that mode's colorset
  // is filled (from `colors[mode]`), leaving the other mode untouched — this is
  // how a preset fills just the mode being edited. Without a `mode`, both modes
  // are replaced (restoring a complete saved theme). The colorset carries its own
  // accent, so the standalone accent override of each mode filled is dropped in
  // favor of it; the other mode keeps its own (#477). `name`: the saved theme
  // the colors come from, kept with them (#1051); a mode filled without one
  // forgets the name it had.
  const applyThemeColors = useCallback(
    (colors: ModeColors, mode?: Mode, from?: { ref: string; name?: string }) => {
      const s = latest();
      const look: ModeColors = mode
        ? { ...(s.activeLook ?? seedLook()), [mode]: colors[mode] }
        : colors;
      const accentOverride: AccentOverrides = mode
        ? { ...s.accentOverride, [mode]: null }
        : NO_ACCENT_OVERRIDES;
      const lookNames: LookNames = { ...s.lookNames };
      const putOn: PutOn = { ...s.putOn };
      // A whole theme's colors, with no palette over them (#937), and nothing
      // that went on along with the other mode's (#1353).
      const under: UnderPalettes = { ...s.under };
      let along = s.along;
      for (const m of mode ? [mode] : (["dark", "light"] as const)) {
        if (from?.name) lookNames[m] = from.name;
        else delete lookNames[m];
        putOn[m] = from?.ref;
        delete under[m];
        along = withoutMode(along, m);
      }
      const next = update({ activeLook: look, lookNames, putOn, accentOverride, under, along });
      storeLook(next);
      saveAccentOverride(accentOverride);
      saveStatusColors(next.statuses, along.status);
      saveIcons(next.icons, along.icons);
      paintLook();
    },
    [latest, seedLook, update, paintLook]
  );

  // A palette on or off (#937): the parts it changes, all at once and as
  // stored, so what a mode had not chosen is not chosen again once it's off,
  // and follows the site as before. Colors are stored as a pair: a mode with
  // none beside one that has some is given the site's.
  const wearColorParts = useCallback(
    (parts: Partial<Record<Mode, ColorParts>>, put: UnderPalettes = {}) => {
      const s = latest();
      const dt = siteOf(s);
      const lookNames = { ...s.lookNames };
      const under = { ...s.under };
      const accentOverride = { ...s.accentOverride };
      const sceneFxs = { ...s.sceneFxs };
      const statuses = { ...s.statuses };
      const colors: Record<Mode, ColorSet | null> = { dark: s.activeLook?.dark ?? null, light: s.activeLook?.light ?? null };
      for (const m of ["dark", "light"] as const) {
        const next = parts[m];
        if (!next) continue;
        colors[m] = next.colors;
        accentOverride[m] = next.accent;
        sceneFxs[m] = next.sceneFx;
        statuses[m] = next.status;
        if (next.name) lookNames[m] = next.name;
        else delete lookNames[m];
        if (put[m]) under[m] = put[m];
        else delete under[m];
      }
      const activeLook =
        colors.dark || colors.light
          ? { dark: colors.dark ?? seedFor(accentOverride, dt, true), light: colors.light ?? seedFor(accentOverride, dt, false) }
          : null;
      storeLook(update({ activeLook, lookNames, accentOverride, sceneFxs, statuses, under }));
      saveAccentOverride(accentOverride);
      saveSceneFx(sceneFxs);
      saveStatusColors(statuses, s.along.status);
      paintLook();
    },
    [latest, siteOf, update, paintLook]
  );

  // Set one mode's fine-tune over its design ("none" = the design as drawn,
  // null = the admin default). Persists the per-mode pair and repaints only
  // when that mode is the one on screen.
  const setTune = useCallback(
    (next: TuneChoice | null, mode: Mode) => {
      forgetName(mode);
      const { tunes } = update((s) => ({ tunes: { ...s.tunes, [mode]: next } }));
      saveTune(tunes);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // Set one mode's heading font (a face, "body", or null to fall back to the
  // admin default); the class swaps only when that mode is on screen.
  const setHeadingFont = useCallback(
    (next: HeadingChoice | null, mode: Mode) => {
      forgetName(mode);
      const { headings } = update((s) => ({ headings: { ...s.headings, [mode]: next } }));
      saveHeadingFont(headings);
      if (onScreen(mode)) paintChrome();
    },
    [forgetName, update, onScreen, paintChrome]
  );

  // Set (or clear) one mode's density, painting its factor when on screen.
  const setDensity = useCallback(
    (next: Density | null, mode: Mode) => {
      forgetName(mode);
      const { densities, densityBefore } = update((s) => {
        // Chosen by hand, so there's nothing to go back to in this mode.
        const now = densityNow(s);
        const before = { ...now.densityBefore };
        delete before[mode];
        return { densities: { ...now.densities, [mode]: next }, densityBefore: before };
      });
      saveDensity(densities, densityBefore);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );
  // A look's density in a mode, over what was there, or null: that again.
  const wearLookDensity = useCallback(
    (density: Density | null, mode: Mode) => {
      const { densities, densityBefore } = update((s) => {
        const now = densityNow(s);
        const { pair, before } = wearDensity(now.densities, now.densityBefore, { [mode]: density });
        return { densities: pair, densityBefore: before };
      });
      saveDensity(densities, densityBefore);
      if (onScreen(mode)) paintLook();
    },
    [update, onScreen, paintLook]
  );
  // Set in the theme builder, as part of the look that's edited (#1371): the
  // reader's own was changed, and the next theme with none was worn at it.
  const setLookDensity = useCallback(
    (density: Density, mode: Mode) => {
      forgetName(mode);
      wearLookDensity(density, mode);
    },
    [forgetName, wearLookDensity]
  );

  // A theme's density put on for a mode (#1297), or null for a theme that
  // has none: back to the one the mode had before a theme brought its own.
  // Under "themes only" a density of the visitor's own isn't read, so it's
  // the site's, and what's stored is kept for when it is.
  const wearPackDensity = useCallback(
    (density: Density | null, mode: Mode) => {
      if (policy !== "packs") return wearLookDensity(density, mode);
      const worn = wearDensity(loadDensity(), loadDensityBefore(), { [mode]: density });
      saveDensity(worn.pair, worn.before);
      update((s) => ({ densities: { ...s.densities, [mode]: density } }));
      if (onScreen(mode)) paintLook();
    },
    [policy, wearLookDensity, update, onScreen, paintLook]
  );

  // Set one mode's type settings, like setTune ("none" = all standard).
  const setTypography = useCallback(
    (next: TypographyChoice | null, mode: Mode) => {
      forgetName(mode);
      const { typographies } = update((s) => ({ typographies: { ...s.typographies, [mode]: next } }));
      saveTypography(typographies);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // Set one mode's icons, like setTypography ("none" = as the app draws
  // them).
  const setIcons = useCallback(
    (next: IconsChoice | null, mode: Mode) => {
      forgetName(mode);
      const { icons, along } = update((s) => ({ icons: { ...s.icons, [mode]: next } }));
      saveIcons(icons, along.icons);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // Change one part of how icons are drawn, in the mode being edited, and
  // give the other mode the same (#832): they're one set for light and dark,
  // and two site themes can have made them differ. Once that leaves them as
  // the app draws them it's "none", which holds over a site default's; where
  // the site's are too, it's no choice at all.
  const setIconPart = useCallback(
    (patch: IconStyle, edited: Mode) => {
      const s = latest();
      const dt = siteOf(s);
      const next = withIcons(iconsOf(s.icons, restOf(s, dt, edited === "dark"), edited === "dark"), patch);
      batch(() => {
        for (const mode of ["dark", "light"] as const) setIcons(next ?? (defIcons(restOf(s, dt, mode === "dark")) ? "none" : null), mode);
      });
    },
    [latest, siteOf, batch, setIcons]
  );

  const setAlong = useCallback(
    (along: Along) => {
      const { statuses, icons } = update({ along });
      saveStatusColors(statuses, along.status);
      saveIcons(icons, along.icons);
    },
    [update]
  );

  // Set one mode's semantic colors, like setTune ("none" = the standard
  // colors).
  const setStatusColors = useCallback(
    (next: StatusChoice | null, mode: Mode) => {
      forgetName(mode, "status");
      const { statuses, along } = update((s) => ({ statuses: { ...s.statuses, [mode]: next } }));
      saveStatusColors(statuses, along.status);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // Set (or clear) one mode's wallpaper, like setTune; "none" hides an
  // admin default wallpaper too.
  const setWallpaper = useCallback(
    (next: WallpaperChoice | null, mode: Mode) => {
      forgetName(mode);
      const { wallpapers } = update((s) => ({ wallpapers: { ...s.wallpapers, [mode]: next } }));
      saveWallpaper(wallpapers);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // Set one mode's scene effects, like setTune ("none" = as designed).
  const setSceneFx = useCallback(
    (next: SceneFxChoice | null, mode: Mode) => {
      forgetName(mode, "sceneFx");
      const { sceneFxs } = update((s) => ({ sceneFxs: { ...s.sceneFxs, [mode]: next } }));
      saveSceneFx(sceneFxs);
      if (onScreen(mode)) paintLook();
    },
    [forgetName, update, onScreen, paintLook]
  );

  // The Reduce motion switch: a preference, not a theme part, so it survives
  // "Reset theme" (the global reset clears it).
  const setReduceMotion = useCallback(
    (reduce: boolean) => {
      update({ reduceMotion: reduce });
      saveReduceMotion(reduce);
      paintLook();
    },
    [update, paintLook]
  );

  // The reader's own text size (#824): a preference as the switch is, so
  // it's no part of a theme and survives "Reset theme" (the global reset
  // clears it).
  const setTextSize = useCallback(
    (size: TextSize | null) => {
      update({ textSize: size });
      saveTextSize(size);
      paintLook();
    },
    [update, paintLook]
  );

  // Apply a curated pack to one mode: its design + scene + that mode's
  // colorset, and the parts it carries. A pack is a whole look, so what it
  // doesn't carry is cleared outright, not left to the site default (#395):
  // without a tune the design is as drawn, the scene runs as designed,
  // without status colors the stylesheet's apply, without a wallpaper there
  // is none. The fonts are the exception, and the type settings (#824): a
  // pack without them takes the site default's (#373), and one with light
  // mode's own puts those on in light (#1265). The no-flash script resolves
  // a chosen pack the same way, so a reload paints what this click painted.
  // `own`: put on as a new theme started from the blank one (#1390), marked
  // as that (NEW_REF), not as the site's theme by that name.
  const applyPack = useCallback(
    (pack: ThemePack, mode: Mode, own = false) => {
      const dark = mode === "dark";
      const status = (dark ? pack.status : pack.statusLight ?? pack.status) ?? "none";
      const wallpaper = (dark ? pack.wallpaper : pack.wallpaperLight ?? pack.wallpaper) ?? "none";
      const stored = policy === "packs" && !own ? loadOwnLook() : null;
      // One paint of each kind once every part is written (#440); each
      // reads the latest state, so it paints the setters' values (#363).
      batch(() => {
        setDesign(packDesign(pack, dark), mode);
        setScene(packScene(pack, dark), mode);
        setTune(pack.tune ?? "none", mode);
        setSceneFx("none", mode);
        // Its own fonts and type settings, else none, which under a whole
        // theme is the site's own (#1289, restOf), not the ones the site's
        // default theme brought.
        const worn = wornType(pack, dark);
        setFont(worn.font, mode);
        setHeadingFont(worn.headingFont, mode);
        setTypography(worn.typography, mode);
        // Its icons too (#832): `{}` is a theme's choice of the app's own.
        setIcons(pack.icons ? (sanitizeIcons(pack.icons) ?? "none") : null, mode);
        wearPackDensity(pack.density ?? null, mode);
        setStatusColors(status, mode);
        setWallpaper(wallpaper, mode);
        applyThemeColors({ dark: pack.dark, light: pack.light }, mode, { ref: own ? NEW_REF : ("earlier" in pack ? beforeRef : packRef)(packKey(pack)) });
      });
      // Under "themes only" (#335) the choice is the pack's gallery key
      // (stable across a rename, #395): the parts above are what this visit
      // paints, but the next page load resolves the key against the site's
      // themes and reads nothing else.
      if (!stored) return;
      savePackChoice({ ...loadPackChoice(), [mode]: packKey(pack) });
      const s = latest();
      storeAsItWas(s, stored, dark ? "light" : "dark", seedFor(NO_ACCENT_OVERRIDES, siteOf(s), !dark));
      update({ waiting: loadWaiting() });
    },
    [
      batch,
      policy,
      setDesign,
      setScene,
      setTune,
      setSceneFx,
      setFont,
      setHeadingFont,
      setTypography,
      setIcons,
      wearPackDensity,
      setStatusColors,
      setWallpaper,
      applyThemeColors,
      latest,
      siteOf,
      update,
    ]
  );

  // Update only the background/foreground for the CURRENT mode's variant,
  // leaving the accent and the other mode's variant as-is (live edit from the
  // theme builder's base-color pickers). With no active look yet, seed both
  // modes from the edit so the new look still has both.
  const setBaseColors = useCallback(
    (background: string, foreground: string, targetDark?: boolean) => {
      // Which mode's colorset to edit. Defaults to the displayed mode (the old
      // behavior); the theme builder passes an explicit target so it can design
      // the non-active mode without changing what the app shows.
      const s = latest();
      const dark = targetDark ?? resolveDark(liveTheme());
      // With no custom look yet, seed each mode with ITS OWN defaults (admin
      // default colors, else the CSS :root / .theme-light values) so editing one
      // mode never overwrites the other, and light keeps the site's own light
      // accent, where it has one (#1270).
      const base = s.activeLook ?? seedLook();
      const accent = resolveAccent(
        overrideFor(s.accentOverride, dark),
        variantFor(base, dark),
        defAccent(siteOf(s))
      );
      const cs: ColorSet = {
        background,
        foreground,
        accentFrom: accent.from,
        accentTo: accent.to,
      };
      const next: ModeColors = dark ? { ...base, dark: cs } : { ...base, light: cs };
      storeLook(update({ activeLook: next, ...changedByHand(s, dark ? "dark" : "light", sitePacks, "colors") }));
      // Display follows the on-screen mode (the saved `theme`, or a live builder
      // preview), so editing the previewed mode shows immediately.
      paintLook();
    },
    [latest, liveTheme, siteOf, seedLook, update, paintLook, sitePacks]
  );

  // Set or clear one mode's accent on its own, leaving the background/foreground
  // (and the other mode's accent) as-is.
  const setAccentOverride = useCallback(
    (next: AccentColors | null, mode: Mode) => {
      // First, while the look still has the theme's own colors to tell it by.
      forgetName(mode, "colors");
      const { accentOverride } = update((s) => ({
        accentOverride: { ...s.accentOverride, [mode]: next },
      }));
      saveAccentOverride(accentOverride);
      paintLook();
    },
    [update, paintLook, forgetName]
  );

  // A saved theme renamed, deleted or saved over here: the look named
  // after it follows (#1051).
  const renameLook = useCallback(
    (from: string, to: string | null) => {
      const s = latest();
      const lookNames = { ...s.lookNames };
      const under = { ...s.under };
      let changed = false;
      for (const m of ["dark", "light"] as const) {
        // Under a palette too (#937), for when it comes off.
        const beneath = under[m];
        if (beneath?.was.name === from) {
          under[m] = { ...beneath, was: { ...beneath.was, name: to ?? undefined } };
          changed = true;
        }
        if (lookNames[m] !== from) continue;
        if (to) lookNames[m] = to;
        else delete lookNames[m];
        changed = true;
      }
      if (changed) storeLook(update({ lookNames, under }));
    },
    [latest, update]
  );

  const {
    customThemes,
    loadList,
    saveNamedTheme,
    applyNamedTheme,
    adoptTheme,
    renameNamedTheme,
    deleteNamedTheme,
    importNamedThemes,
  } = useSavedThemes({
    activeLook,
    seedColorSet,
    accentOverride,
    defaultAccent,
    resolveDesign,
    resolveScene,
    resolveFont,
    resolveTune,
    resolveSceneFx,
    applyThemeColors,
    update,
    paintChrome,
    renameLook,
    resolveHeading,
    resolveDensity,
    resolveTypography,
    resolveIcons,
    resolveStatus,
    resolveWallpaper,
  });

  const clearCustomTheme = useCallback(() => {
    update({ activeLook: null, lookNames: {}, putOn: {}, accentOverride: NO_ACCENT_OVERRIDES, under: {} });
    saveActiveTheme(null);
    saveAccentOverride(null);
    paintLook();
  }, [update, paintLook]);

  // Every part back to the admin default — what both resets share. The
  // mode and the Reduce motion switch are the global reset's own.
  const clearParts = useCallback((keepsDensity = false) => {
    update({
      activeLook: null,
      lookNames: {},
      waiting: null,
      putOn: {},
      accentOverride: NO_ACCENT_OVERRIDES,
      under: {},
      along: NO_ALONG,
      designs: NO_CHOICE,
      scenes: NO_CHOICE,
      fonts: NO_CHOICE,
      tunes: NO_CHOICE,
      sceneFxs: NO_CHOICE,
      headings: NO_CHOICE,
      densities: NO_CHOICE,
      densityBefore: {},
      typographies: NO_CHOICE,
      icons: NO_CHOICE,
      statuses: NO_CHOICE,
      wallpapers: NO_CHOICE,
    });
    saveActiveTheme(null);
    saveAccentOverride(null);
    saveDesign(null);
    saveScene(null);
    saveFont(null);
    saveTune(null);
    saveSceneFx(null);
    saveHeadingFont(null);
    // One the reader chose waits while it isn't read (wearPackDensity).
    const own = keepsDensity ? wearDensity(loadDensity(), loadDensityBefore(), { dark: null, light: null }) : null;
    saveDensity(own && own.pair, own?.before);
    saveTypography(null);
    saveIcons(null);
    saveStatusColors(null);
    saveWallpaper(null);
    savePackChoice(null);
  }, [update]);

  // Reset just the theme (colors, accent, design, scene, font — both modes) back
  // to the admin defaults, leaving mode/location/greeting alone — the theme
  // builder's own reset, distinct from the global `reset`.
  const resetTheme = useCallback(() => {
    clearParts(policy === "packs");
    paintLook();
    paintChrome();
  }, [policy, clearParts, paintLook, paintChrome]);

  // One mode back to the site's look, chosen parts and all, so it follows
  // the site as it did before it was changed (#1353): a theme put on in its
  // place would keep that look for good. A density chosen beside it stays,
  // as it does when a theme goes on (#1297), unless the site's look has its
  // own; one set in the theme builder was part of the changes (#1371).
  // Colors are stored as a pair, so the other mode keeps its own.
  const clearMode = useCallback(
    (mode: Mode) => {
      const s = latest();
      const dt = siteOf(s);
      const none = <T,>(pair: ModePair<T | null>): ModePair<T | null> => ({ ...pair, [mode]: null });
      const own = (mode === "dark" ? dt.density : dt.densityLight ?? dt.density) !== undefined;
      const now = densityNow(s);
      const density = wearDensity(now.densities, now.densityBefore, { [mode]: null });
      const next = update({
        along: withoutMode(s.along, mode),
        designs: none(s.designs),
        scenes: none(s.scenes),
        fonts: none(s.fonts),
        tunes: none(s.tunes),
        headings: none(s.headings),
        densities: own ? none(density.pair) : density.pair,
        densityBefore: density.before,
        typographies: none(s.typographies),
        icons: none(s.icons),
        wallpapers: none(s.wallpapers),
        putOn: { ...s.putOn, [mode]: undefined },
      });
      saveDesign(next.designs);
      saveScene(next.scenes);
      saveFont(next.fonts);
      saveTune(next.tunes);
      saveHeadingFont(next.headings);
      saveDensity(next.densities, next.densityBefore);
      saveTypography(next.typographies);
      saveIcons(next.icons, next.along.icons);
      saveWallpaper(next.wallpapers);
      // The other mode was given the site's colors when this one's were
      // changed: with nothing else to keep them for, it follows them too.
      const other: Mode = mode === "dark" ? "light" : "dark";
      const given = !s.under[other] && (s.putOn[other] ?? SITE_REF) === SITE_REF && s.activeLook !== null && colorSetsEqual(s.activeLook[other], seedFor(NO_ACCENT_OVERRIDES, dt, other === "dark"));
      wearColorParts({
        [mode]: { colors: null, accent: null, sceneFx: null, status: null },
        ...(given ? { [other]: { colors: null, accent: s.accentOverride[other], name: s.lookNames[other], sceneFx: s.sceneFxs[other], status: s.statuses[other] } } : {}),
      });
      paintChrome();
    },
    [latest, siteOf, update, wearColorParts, paintChrome]
  );

  // The look as it is now, and some of its modes put back to it whole
  // (#1390): every part as it was chosen, a palette with what's under it,
  // and the theme it was put on from. Not the appearance mode, motion or
  // text size, which aren't a look's.
  const keepLook = useCallback(() => latest(), [latest]);
  const wearKept = useCallback(
    (kept: LookState, modes: readonly Mode[]) => {
      if (modes.length === 0) return;
      const s = latest();
      const back = <T,>(now: T, was: T): T => {
        const out = { ...now } as Record<Mode, unknown>;
        for (const m of modes) {
          const v = (was as Record<Mode, unknown>)[m];
          if (v === undefined) delete out[m];
          else out[m] = v;
        }
        return out as T;
      };
      const next = update({
        designs: back(s.designs, kept.designs),
        scenes: back(s.scenes, kept.scenes),
        fonts: back(s.fonts, kept.fonts),
        tunes: back(s.tunes, kept.tunes),
        headings: back(s.headings, kept.headings),
        densities: back(s.densities, kept.densities),
        densityBefore: back(s.densityBefore, kept.densityBefore),
        typographies: back(s.typographies, kept.typographies),
        icons: back(s.icons, kept.icons),
        wallpapers: back(s.wallpapers, kept.wallpapers),
        putOn: back(s.putOn, kept.putOn),
        along: { status: back(s.along.status, kept.along.status), icons: back(s.along.icons, kept.along.icons) },
      });
      saveDesign(next.designs);
      saveScene(next.scenes);
      saveFont(next.fonts);
      saveTune(next.tunes);
      saveHeadingFont(next.headings);
      saveDensity(next.densities, next.densityBefore);
      saveTypography(next.typographies);
      saveIcons(next.icons, next.along.icons);
      saveWallpaper(next.wallpapers);
      // The colors, with their name and what's under a palette, as clearMode
      // has them: stored as a pair.
      const parts: Partial<Record<Mode, ColorParts>> = {};
      const put: UnderPalettes = {};
      for (const m of modes) {
        parts[m] = { colors: kept.activeLook?.[m] ?? null, accent: kept.accentOverride[m], name: kept.lookNames[m], sceneFx: kept.sceneFxs[m], status: kept.statuses[m] };
        put[m] = kept.under[m];
      }
      wearColorParts(parts, put);
      paintChrome();
    },
    [latest, update, wearColorParts, paintChrome]
  );

  const resetLook = useCallback(() => {
    // Drop all theme customizations so the visitor falls back to the admin
    // default theme (mode, design, colors, accent). A builder preview ends
    // too, as it does when a mode is picked: the page shows the site's mode.
    try {
      window.localStorage.removeItem(THEME_KEY);
    } catch {
      // ignore
    }
    // The day/night schedule switch (#336) is a setting too, so it goes
    // back to following the site (#395).
    clearParts();
    update({ theme: defaultTheme.mode, previewMode: null, reduceMotion: false, textSize: null, followSchedule: true });
    saveReduceMotion(false);
    saveTextSize(null);
    saveFollowSchedule(true);
    paintLook();
    paintChrome();
  }, [defaultTheme.mode, clearParts, update, paintLook, paintChrome]);

  // The visitor's day/night schedule switch (#336): off, the site's usual
  // theme stands in for the phase's — with its mode, unless the visitor
  // chose one — and the page repaints at once, as it does at a phase switch.
  const setFollowSchedule = useCallback(
    (follow: boolean) => {
      update({ followSchedule: follow });
      saveFollowSchedule(follow);
      if (!hasOwnMode(policy) && !latest().previewMode) update({ theme: siteOf(latest()).mode });
      paintLook();
      paintChrome();
    },
    [update, policy, latest, siteOf, paintLook, paintChrome]
  );

  // What an OS light/dark flip repaints: "system" re-resolved — the look AND
  // the design/scene/font are mode-aware. The visitor's parts come from the
  // latest state; the site default (a pinned board's theme (#337), a schedule
  // phase (#336)) is a prop, so the mount effect's listener reaches the
  // current render's paint through a ref rather than its own closure (#394).
  // A builder preview (#290) shows one mode whatever the OS says, so it holds.
  const paintSystem = useCallback(() => {
    if (liveTheme() !== "system") return;
    paintLook();
    paintChrome();
  }, [liveTheme, paintLook, paintChrome]);
  const paintSystemRef = useRef(paintSystem);
  useEffect(() => {
    paintSystemRef.current = paintSystem;
  });

  // Reads the stored look and paints it. Anything the visitor hasn't set
  // falls back to the admin default theme.
  const readStored = () => {
    // What this visitor may change (#335): under "packs" the stored look is
    // the chosen pack per mode, resolved against the site's themes, and the
    // mode; under "none" nothing but the Reduce motion switch. The rest of
    // what's stored is left unread, so a browser customized before the
    // policy changed falls back at once — as the no-flash script did.
    const gated = policy !== "all";
    // The visitor's day/night schedule switch (#336), read under the same
    // policy as the no-flash script (never under "none"), and before the
    // paint below — so a visitor who turned the schedule off gets the
    // site's usual theme from the first paint on, not the phase's for one
    // paint and the usual one on the next (#395).
    const follow = policy === "none" ? true : loadFollowSchedule();
    const dt = follow || !unscheduled ? defaultTheme : unscheduled;
    let stored: Theme = dt.mode;
    if (policy !== "none") {
      try {
        const raw = window.localStorage.getItem(THEME_KEY);
        if (raw === "light" || raw === "dark" || raw === "system") {
          stored = raw;
        }
      } catch {
        // ignore
      }
    }
    // A chosen pack by its gallery key, or by name for a choice saved before
    // keys were stored (#395).
    const picks = policy === "packs" ? loadPackPicks() : { dark: [], light: [] };
    const packOf = (dark: boolean): ThemePack | null => {
      for (const ref of dark ? picks.dark : picks.light) {
        const pack = packByRef(gate.packs, ref);
        if (pack) return pack;
      }
      return null;
    };
    const dp = packOf(true);
    const lp = packOf(false);
    const fromPacks = <T,>(f: (p: ThemePack, dark: boolean) => T | null): ModePair<T | null> => ({
      dark: dp ? f(dp, true) : null,
      light: lp ? f(lp, false) : null,
    });
    const active = gated
      ? dp || lp
        ? {
            dark: dp ? dp.dark : seedFor(NO_ACCENT_OVERRIDES, dt, true),
            light: lp ? lp.light : seedFor(NO_ACCENT_OVERRIDES, dt, false),
          }
        : null
      : loadActiveTheme();
    const overrideAccent = gated ? NO_ACCENT_OVERRIDES : loadAccentOverride();
    const storedDesigns = gated ? fromPacks(packDesign) : loadDesign();
    const storedScenes = gated ? fromPacks(packScene) : loadScene();
    const storedFonts = gated ? fromPacks((p, dark) => wornType(p, dark).font) : loadFont();
    // A chosen pack lands exactly as applyPack lands it (#395): the parts
    // it doesn't carry cleared, the fonts and the density the site's own.
    const storedTunes: ModePair<TuneChoice | null> = gated ? fromPacks((p) => p.tune ?? "none") : loadTune();
    const storedFx: ModePair<SceneFxChoice | null> = gated ? fromPacks(() => "none") : loadSceneFx();
    const storedReduce = loadReduceMotion();
    const storedTextSize = loadTextSize();
    const storedHeadings: ModePair<HeadingChoice | null> = gated
      ? fromPacks((p, dark) => wornType(p, dark).headingFont)
      : loadHeadingFont();
    const storedDensities: ModePair<Density | null> = gated ? fromPacks((p) => p.density ?? null) : loadDensity();
    const storedTypographies: ModePair<TypographyChoice | null> = gated
      ? fromPacks((p, dark) => wornType(p, dark).typography)
      : loadTypography();
    const storedIcons: ModePair<IconsChoice | null> = gated
      ? fromPacks((p) => (p.icons ? (sanitizeIcons(p.icons) ?? "none") : null))
      : loadIcons();
    const storedStatuses: ModePair<StatusChoice | null> = gated
      ? fromPacks((p, dark) => (dark ? p.status : p.statusLight ?? p.status) ?? "none")
      : loadStatusColors();
    const storedWallpapers: ModePair<WallpaperChoice | null> = gated
      ? fromPacks((p, dark) => (dark ? p.wallpaper : p.wallpaperLight ?? p.wallpaper) ?? "none")
      : loadWallpaper();
    update({
      theme: stored,
      followSchedule: follow,
      designs: storedDesigns,
      scenes: storedScenes,
      fonts: storedFonts,
      tunes: storedTunes,
      sceneFxs: storedFx,
      reduceMotion: storedReduce,
      textSize: storedTextSize,
      headings: storedHeadings,
      densities: storedDensities,
      densityBefore: gated ? {} : loadDensityBefore(),
      typographies: storedTypographies,
      icons: storedIcons,
      statuses: storedStatuses,
      wallpapers: storedWallpapers,
      activeLook: active,
      lookNames: gated ? {} : loadActiveThemeNames(),
      waiting: policy === "packs" ? loadWaiting() : null,
      putOn: gated ? { ...(dp ? { dark: packRef(packKey(dp)) } : {}), ...(lp ? { light: packRef(packKey(lp)) } : {}) } : loadPutOn(),
      under: gated ? {} : loadUnderPalettes(),
      along: gated ? NO_ALONG : loadAlong(),
      accentOverride: overrideAccent,
    });
    loadList(gated ? [] : loadThemes());
    // The inline script already applied these; re-apply for consistency —
    // from the latest state, which the update above just made the stored
    // look (the React state hasn't committed yet).
    paintLook();
    paintChrome();
  };
  const readStoredRef = useRef(readStored);
  useEffect(() => {
    readStoredRef.current = readStored;
  });
  const reread = useCallback(() => {
    const was = latest();
    readStoredRef.current();
    const [dark, light] = (["dark", "light"] as const).map((mode) => Number(!chosenAlike(was, latest(), mode)));
    if (dark || light) setArrived((n) => ({ dark: n.dark + dark, light: n.light + light }));
  }, [latest]);

  // The stored look on mount, and "system" kept in sync with OS changes.
  useEffect(() => {
    readStored();
    /* eslint-disable react-hooks/set-state-in-effect */
    setSystemDark(
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    // Re-apply on OS scheme change. Only "system" mode tracks the OS; the
    // repaint itself comes from the latest render (paintSystem above), not
    // from what this effect loaded.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      setSystemDark(mq.matches);
      paintSystemRef.current();
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
    // Mount-only: the admin default theme is stable server-provided data;
    // re-running this on a new prop identity would clobber live theme state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The site default can change under an open page — a day/night schedule
  // switch (#336) hands in a new one. Repaint what the visitor hasn't
  // customized from it; the mount effect above is deliberately mount-only.
  // Compared by content: a board page hands in the theme the layout already
  // painted (#337), and that shouldn't repaint. A layout effect, ahead of the
  // scenes' own: one on a canvas reads the accent that's painted, and went on
  // in the former theme's until the page was loaded again (#1371).
  const defaultKey = JSON.stringify(defaultTheme);
  const paintedDefault = useRef(defaultKey);
  useLayoutEffect(() => {
    if (paintedDefault.current === defaultKey) return;
    paintedDefault.current = defaultKey;
    // The mode too, unless the visitor chose one (a phase can bring its
    // own, as the site's own mode does for an un-customized visitor) — from
    // the site default in force, the usual one for a visitor who turned the
    // schedule off.
    if (!hasOwnMode(policy) && !previewMode) update({ theme: siteOf(latest()).mode });
    paintLook();
    paintChrome();
    // Only a new default should repaint; the callbacks are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultKey]);

  const look = useMemo<LookValue>(() => {
    // Resolve the displayed mode (saved `theme`, or a live builder preview) to a
    // lightness, then pick the effective look's matching variant (visitor look,
    // else admin default colors). That variant's background drives the surface-
    // lightness used by theme-aware icons/scenes.
    const isLight =
      displayTheme === "light" || (displayTheme === "system" && !systemDark);
    const displayDark = !isLight;
    const effectiveLook = activeLook ?? adminLook;
    const activeColors: ColorSet | null = effectiveLook
      ? isLight
        ? effectiveLook.light
        : effectiveLook.dark
      : null;
    const surfaceIsLight = activeColors
      ? isLightColor(activeColors.background)
      : isLight;
    const worn: LookValue = {
      ...lookIn({ designs, scenes, fonts, tunes, sceneFxs, headings, densities, densityBefore, typographies, icons, statuses, wallpapers, activeLook, lookNames, putOn, accentOverride, under, along }, site),
      theme,
      resolvedMode: displayDark ? "dark" : "light",
      design: resolveDesign(displayDark),
      scene: resolveScene(displayDark),
      font: resolveFont(displayDark),
      defaultFontFor: (mode: Mode) => defFont(rest(mode === "dark"), mode === "dark"),
      defaultHeadingFontFor: (mode: Mode) => defHeading(rest(mode === "dark"), mode === "dark"),
      ownFontFor: (mode: Mode) => defFont(ownOf(site), mode === "dark"),
      ownHeadingFontFor: (mode: Mode) => defHeading(ownOf(site), mode === "dark"),
      ownTypographyFor: (mode: Mode) => defTypography(ownOf(site), mode === "dark"),
      ownDensityFor: (mode: Mode) => defDensity(ownOf(site), mode === "dark"),
      ownIconsFor: () => defIcons(ownOf(site)),
      ownDensity: (mode: Mode) => (densityBefore[mode] === undefined ? densities[mode] : densityBefore[mode]),
      defaultTypographyFor: (mode: Mode) => defTypography(rest(mode === "dark"), mode === "dark"),
      visitorTheming: policy,
      reduceMotion,
      motion: reduceMotion ? "off" : (resolveSceneFx(displayDark)?.motion ?? "normal"),
      textSize,
      setTextSize,
      hydrated,
      siteParts: {
        designFor: (mode: Mode) => defDesign(site, mode === "dark"),
        sceneFor: (mode: Mode) => defScene(site, mode === "dark"),
        colorsFor: (mode: Mode) => seedFor(NO_ACCENT_OVERRIDES, site, mode === "dark"),
        tuneFor: (mode: Mode) => defTune(site, mode === "dark"),
        sceneFxFor: (mode: Mode) => defSceneFx(site, mode === "dark"),
        fontFor: (mode: Mode) => defFont(site, mode === "dark"),
        headingFontFor: (mode: Mode) => defHeading(site, mode === "dark"),
        typographyFor: (mode: Mode) => defTypography(site, mode === "dark"),
        iconsFor: () => defIcons(site),
        iconsFromSite: () => true,
        statusFor: (mode: Mode) => defStatus(site, mode === "dark"),
        wallpaperFor: (mode: Mode) => defWallpaper(site, mode === "dark"),
        densityFor: (mode: Mode) => defDensity(site, mode === "dark"),
        densitySet: (mode: Mode) => (mode === "dark" ? site.density : site.densityLight ?? site.density) !== undefined,
        ownFontFor: (mode: Mode) => defFont(ownOf(site), mode === "dark"),
        ownHeadingFontFor: (mode: Mode) => defHeading(ownOf(site), mode === "dark"),
        ownTypographyFor: (mode: Mode) => defTypography(ownOf(site), mode === "dark"),
        ownIconsFor: () => defIcons(ownOf(site)),
      },
      arrived,
      setAlong,
      sceneFxAs: (choice: SceneFxChoice | null, mode: Mode) => sceneFxOf({ dark: choice, light: choice }, site, mode === "dark"),
      surfaceIsLight,
      iconsToned: ["mono", "accent"].includes(resolveIcons(displayDark)?.color ?? ""),
      customThemes,
      waiting: null,
      activeColors,
      activeAccent: resolveAccent(
        overrideFor(accentOverride, displayDark),
        activeColors,
        defaultAccent
      ),
      setTheme,
      setPreviewMode,
      setDesign,
      setScene,
      setFont,
      setTune,
      setSceneFx,
      setReduceMotion,
      setHeadingFont,
      setDensity,
      setLookDensity,
      setTypography,
      setIconPart,
      iconsChosen: (mode: Mode) => icons[mode],
      setIcons,
      setStatusColors,
      setWallpaper,
      applyPack,
      applyThemeColors,
      wearColorParts,
      setBaseColors,
      setAccentOverride,
      saveNamedTheme,
      applyNamedTheme,
      adoptTheme,
      renameNamedTheme,
      deleteNamedTheme,
      importNamedThemes,
      clearCustomTheme,
      resetTheme,
      clearMode,
      keepLook,
      wearKept,
    };
    return waiting ? { ...worn, waiting: { ...worn, ...lookIn(waiting, site), customThemes: waiting.customThemes } } : worn;
  }, [
    defaultAccent,
    adminLook,
    site,
    theme,
    displayTheme,
    resolveDesign,
    resolveScene,
    rest,
    resolveFont,
    resolveSceneFx,
    reduceMotion,
    textSize,
    setTextSize,
    resolveIcons,
    policy,
    hydrated,
    designs,
    scenes,
    fonts,
    tunes,
    sceneFxs,
    headings,
    densities,
    densityBefore,
    typographies,
    icons,
    statuses,
    wallpapers,
    systemDark,
    customThemes,
    activeLook,
    lookNames,
    waiting,
    putOn,
    accentOverride,
    under,
    along,
    arrived,
    setAlong,
    setTheme,
    setPreviewMode,
    setDesign,
    setScene,
    setFont,
    setTune,
    setSceneFx,
    setReduceMotion,
    setHeadingFont,
    setDensity,
    setLookDensity,
    setTypography,
    setIconPart,
    setIcons,
    setStatusColors,
    setWallpaper,
    applyPack,
    applyThemeColors,
    wearColorParts,
    setBaseColors,
    setAccentOverride,
    saveNamedTheme,
    applyNamedTheme,
    adoptTheme,
    renameNamedTheme,
    deleteNamedTheme,
    importNamedThemes,
    clearCustomTheme,
    resetTheme,
    clearMode,
    keepLook,
    wearKept,
  ]);

  return { look, resetLook, followSchedule, setFollowSchedule, reread };
}
