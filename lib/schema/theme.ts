// Site default theme, theme-pack overrides, and their admin inputs.
import { z } from "zod";
import {
  DENSITY_IDS,
  DESIGN_IDS,
  MAX_WALLPAPER_BLUR,
  MOTION_IDS,
  SCENE_IDS,
  SEMANTIC_KEYS,
  TUNE_FIELDS,
  MAX_WALLPAPER_SRC,
  WALLPAPER_FIT_IDS,
  WALLPAPER_SRC_PATTERN,
  isWallpaperSrc,
  ownWallpaperPath,
} from "../theme";
import { DEFAULT_FONT } from "../fonts";
import { HEADING_CASE_IDS, HEADING_SPACING_IDS, HEADING_WEIGHT_IDS, TEXT_SIZE_IDS } from "../typography";
import { ICON_COLOR_IDS, ICON_SHAPE_IDS, ICON_SIZE_IDS } from "../icon-style";
import { THEME_PACKS } from "../theme";
import { fontIdSchema } from "./fonts";
import { listPatchOf } from "./input";
import { hexColor, writtenAs } from "./shared";

// A fine-tune over the design (#326): each knob a whole percentage of the
// design's own value, 100 = untouched. Every knob is required so a stored
// tune is always complete; lib/prefs.ts sanitizeTune fills a partial one.
export const tuneSchema = z.object(
  Object.fromEntries(
    TUNE_FIELDS.map((f) => [f.key, z.number().int().min(0).max(f.max)])
  ) as Record<(typeof TUNE_FIELDS)[number]["key"], z.ZodNumber>
);

export type TuneConfig = z.infer<typeof tuneSchema>;

// A theme's semantic colors (#331): up, down, warning, info, all required.
export const semanticSchema = z.object(
  Object.fromEntries(SEMANTIC_KEYS.map((k) => [k, hexColor])) as Record<
    (typeof SEMANTIC_KEYS)[number],
    typeof hexColor
  >
);

// A wallpaper (#333): an image behind the scene with blur, dim and fit.
export const wallpaperSchema = z.object({
  src: z.string().overwrite(ownWallpaperPath).refine(isWallpaperSrc, "an https:// URL or a same-origin path")
    .register(writtenAs, { rules: { pattern: WALLPAPER_SRC_PATTERN, maxLength: MAX_WALLPAPER_SRC } }),
  blur: z.number().int().min(0).max(MAX_WALLPAPER_BLUR).default(0),
  dim: z.number().int().min(0).max(100).default(0),
  fit: z.enum(WALLPAPER_FIT_IDS).default("cover"),
});

// Type settings (#824): the text's size, the headings' weight, letter spacing
// and case, and a font for the numbers. Every part is optional, and one
// this copy doesn't know is dropped, not a failed read: a part left out is
// standard, so `{}` is type as the app is drawn.
export const typographySchema = z.object({
  textSize: z.enum(TEXT_SIZE_IDS).optional().catch(undefined),
  headingWeight: z.enum(HEADING_WEIGHT_IDS).optional().catch(undefined),
  headingSpacing: z.enum(HEADING_SPACING_IDS).optional().catch(undefined),
  headingCase: z.enum(HEADING_CASE_IDS).optional().catch(undefined),
  numberFont: fontIdSchema.optional().catch(undefined),
});

// Icon styles (#832): the icons' color, the shape behind them and their size,
// one set for light and dark. A part left out, or one this copy doesn't know,
// is as the app draws them.
export const iconStyleSchema = z.object({
  color: z.enum(ICON_COLOR_IDS).optional().catch(undefined),
  shape: z.enum(ICON_SHAPE_IDS).optional().catch(undefined),
  size: z.enum(ICON_SIZE_IDS).optional().catch(undefined),
});

// The site's own fonts and type settings (#1289), kept by the app beside
// the ones the site wears while those are a theme's or a look's: what a
// theme without its own is worn in, and what comes back when the theme
// that brought the others stops being the default (siteOwnType in
// lib/theme-schedule.ts). Nobody sets it by hand.
export const ownTypeSchema = z.object({
  font: fontIdSchema.catch(DEFAULT_FONT).default(DEFAULT_FONT),
  fontLight: fontIdSchema.optional().catch(undefined),
  headingFont: fontIdSchema.optional().catch(undefined),
  headingFontLight: fontIdSchema.optional().catch(undefined),
  typography: typographySchema.optional().catch(undefined),
  typographyLight: typographySchema.optional().catch(undefined),
  density: z.enum(DENSITY_IDS).optional().catch(undefined),
  densityLight: z.enum(DENSITY_IDS).optional().catch(undefined),
  icons: iconStyleSchema.optional().catch(undefined),
});

// The site-wide default theme. Visitors can override every part of this in
// their own browser (the theme builder / settings page); these values are the
// baseline an un-customized visitor sees. `background`/`foreground` are optional
// custom default colors — when both are set they override the light/dark mode.
export const themeSchema = z.object({
  mode: z.enum(["system", "light", "dark"]).default("system"),
  // The theme pack chosen as the site default (admin Settings), by its
  // gallery key so a rename keeps it (#446; a config from before names it,
  // and packByRef still finds it). Purely a UI pointer for the picker — the
  // concrete design/scene/colors below are what the layout/PrefsProvider
  // actually apply.
  preset: z.string().optional(),
  // The pack chosen for an independent light-mode default (admin Settings),
  // the same way. When unset, light mode follows the dark default's light
  // variant.
  presetLight: z.string().optional(),
  // `.catch` coerces an unknown id back to the default so a typo in a
  // hand-edited config doesn't fail the whole read. (Ids retired in 1.4 were
  // rewritten by the 3.0 migration, #305.)
  design: z.enum(DESIGN_IDS).catch("glass").default("glass"),
  scene: z.enum(SCENE_IDS).catch("aurora").default("aurora"),
  font: fontIdSchema.catch(DEFAULT_FONT).default(DEFAULT_FONT),
  // Optional light-mode design/scene/font. When set, light mode uses a wholly
  // independent look; when omitted it falls back to the dark-mode values above.
  // `.catch` drops an unknown id, like the defaults above.
  designLight: z.enum(DESIGN_IDS).optional().catch(undefined),
  sceneLight: z.enum(SCENE_IDS).optional().catch(undefined),
  fontLight: fontIdSchema.optional().catch(undefined),
  accentFrom: hexColor.default("#a78bfa"),
  accentTo: hexColor.default("#22d3ee"),
  // Optional light-mode accent pair. Only honored on the custom-colors path
  // below (a promoted theme carries per-mode accents, #142); when omitted,
  // light mode shares the accent above, as it always has.
  accentFromLight: hexColor.optional(),
  accentToLight: hexColor.optional(),
  // Optional custom default surface colors. `background`/`foreground` are the
  // dark-mode pair; `backgroundLight`/`foregroundLight` the light-mode pair.
  // Set together so the default look reads cohesively in both modes; light
  // falls back to the dark pair if omitted.
  background: hexColor.optional(),
  foreground: hexColor.optional(),
  backgroundLight: hexColor.optional(),
  foregroundLight: hexColor.optional(),
  // Optional fine-tune over the design, per mode (light falls back to the
  // dark tune). Absent = the design untouched.
  tune: tuneSchema.optional(),
  tuneLight: tuneSchema.optional(),
  // Optional scene effects (#327), per mode: the backdrop's intensity (0–100)
  // and motion. Absent = as the scene is designed.
  sceneIntensity: z.number().int().min(0).max(100).optional(),
  sceneMotion: z.enum(MOTION_IDS).optional(),
  sceneIntensityLight: z.number().int().min(0).max(100).optional(),
  sceneMotionLight: z.enum(MOTION_IDS).optional(),
  // Typography (#330): a heading font (absent = the body font) and the
  // layout density, per mode (light falls back to dark).
  headingFont: fontIdSchema.optional().catch(undefined),
  headingFontLight: fontIdSchema.optional().catch(undefined),
  density: z.enum(DENSITY_IDS).optional().catch(undefined),
  densityLight: z.enum(DENSITY_IDS).optional().catch(undefined),
  // Type settings (#824), per mode: light falls back to dark's when it has
  // none of its own, and `{}` there is light set standard while dark isn't.
  typography: typographySchema.optional().catch(undefined),
  typographyLight: typographySchema.optional().catch(undefined),
  // How icons are drawn (#832), in both modes.
  icons: iconStyleSchema.optional().catch(undefined),
  // The site's own fonts, type settings, density (#1297) and icons, while the ones
  // above are a theme's (#1289). One that can't be read is dropped, and they're worked
  // out as they were before it was kept.
  ownType: ownTypeSchema.optional().catch(undefined),
  // Optional semantic colors (#331), per mode (light falls back to dark).
  status: semanticSchema.optional().catch(undefined),
  statusLight: semanticSchema.optional().catch(undefined),
  // An optional wallpaper (#333), per mode (light falls back to dark).
  wallpaper: wallpaperSchema.optional().catch(undefined),
  wallpaperLight: wallpaperSchema.optional().catch(undefined),
});

// A cohesive set of surface + accent colors (one mode of a theme).
export const colorSetSchema = z.object({
  background: hexColor,
  foreground: hexColor,
  accentFrom: hexColor,
  accentTo: hexColor,
});

// A theme gallery entry (#334): a built-in pack, as shipped or edited, or a
// pack of the admin's own. Every pack field is optional here, since an entry
// standing for a built-in carries only what it changes; an entry that stands
// for no built-in must carry a name and both colorsets (the refine below), so
// a mistyped built-in name fails loudly on an admin save and is dropped on a
// lenient read instead of becoming a half-pack. The design/scene ids are
// lenient on purpose (`.catch`), so renaming one in a future version can't
// make an existing config fail to load.
const packFieldsShape = {
  name: z.string().min(1).max(40).optional(),
  design: z.enum(DESIGN_IDS).optional().catch(undefined),
  scene: z.enum(SCENE_IDS).optional().catch(undefined),
  designLight: z.enum(DESIGN_IDS).optional().catch(undefined),
  sceneLight: z.enum(SCENE_IDS).optional().catch(undefined),
  // A pack may ship a tune over its design (#326), fonts (#330), its own
  // status colors (#331) and wallpapers (#333), and how its type is set
  // (#824). The fonts and the type settings have a light mode's of their
  // own (#1265), which follows dark's when it's left out.
  tune: tuneSchema.optional(),
  font: fontIdSchema.optional().catch(undefined),
  fontLight: fontIdSchema.optional().catch(undefined),
  headingFont: fontIdSchema.optional().catch(undefined),
  headingFontLight: fontIdSchema.optional().catch(undefined),
  typography: typographySchema.optional().catch(undefined),
  typographyLight: typographySchema.optional().catch(undefined),
  // And a density (#1297), for both modes.
  density: z.enum(DENSITY_IDS).optional().catch(undefined),
  // And how it draws icons (#832), for both too.
  icons: iconStyleSchema.optional().catch(undefined),
  status: semanticSchema.optional().catch(undefined),
  statusLight: semanticSchema.optional().catch(undefined),
  wallpaper: wallpaperSchema.optional().catch(undefined),
  wallpaperLight: wallpaperSchema.optional().catch(undefined),
  dark: colorSetSchema.optional(),
  light: colorSetSchema.optional(),
};

const BUILTIN_NAMES = new Set(THEME_PACKS.map((p) => p.name));

export const themeEntrySchema = z
  .object({
    // The entry's stable id: a built-in's name for one standing for it, a
    // generated key for the admin's own. Optional only for files from before
    // 3.0, which matched by name.
    key: z.string().max(80).optional(),
    // The built-in this entry stands for (its shipped name).
    builtin: z.string().optional(),
    hidden: z.boolean().optional(),
    ...packFieldsShape,
  })
  .superRefine((e, ctx) => {
    const standsForBuiltin =
      e.builtin !== undefined ? BUILTIN_NAMES.has(e.builtin) : BUILTIN_NAMES.has(e.key ?? e.name ?? "");
    if (standsForBuiltin) return;
    if (e.builtin !== undefined) {
      ctx.addIssue({ code: "custom", path: ["builtin"], message: `No built-in theme named "${e.builtin}"` });
      return;
    }
    for (const f of ["name", "dark", "light"] as const) {
      if (e[f] === undefined) ctx.addIssue({ code: "custom", path: [f], message: "Required for a theme of your own" });
    }
  })
  .register(writtenAs, {
    rules: {
      if: { required: ["builtin"] },
      then: { properties: { builtin: { enum: [...BUILTIN_NAMES] } } },
      else: {
        if: {
          anyOf: [
            { properties: { key: { enum: [...BUILTIN_NAMES] } }, required: ["key"] },
            { properties: { name: { enum: [...BUILTIN_NAMES] } }, required: ["name"], not: { required: ["key"] } },
          ],
        },
        else: { required: ["name", "dark", "light"] },
      },
    },
  });

// A day theme and a night theme by time of day (#336): gallery pack keys
// (#395; a name, for a schedule saved before keys were stored; empty = the
// site's usual theme for that phase), by sunrise and sunset at the weather
// location or at fixed "HH:MM" times in the site's time zone, each with an
// optional appearance mode. Replaced whole on save, so clearing a mode
// sticks.
const hhmm = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Use HH:MM");
export const themeScheduleSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["sun", "fixed"]).default("sun"),
  day: z.string().max(40).default(""),
  night: z.string().max(40).default(""),
  dayStart: hhmm.catch("07:00").default("07:00"),
  nightStart: hhmm.catch("19:00").default("19:00"),
  dayMode: z.enum(["system", "light", "dark"]).optional(),
  nightMode: z.enum(["system", "light", "dark"]).optional(),
});

export type ThemeScheduleConfig = z.infer<typeof themeScheduleSchema>;

// The whole gallery (PUT /api/themes with a list): it replaces the stored
// `themes` wholesale, so resetting a pack just omits its fields.
export const MAX_THEMES = 100;
export const themesInputSchema = z.array(themeEntrySchema).max(MAX_THEMES);

// What the admin changed of it (#1346, lib/theme-patch.ts): each entry whole,
// by its key.
export const themesPatchSchema = listPatchOf(z.intersection(themeEntrySchema, z.object({ key: z.string().min(1) })));

export type ThemeEntryConfig = z.infer<typeof themeEntrySchema>;

// What the admin sends of them is checked, not forgiven.
const typographyInputSchema = z.object({
  textSize: z.enum(TEXT_SIZE_IDS).optional(),
  headingWeight: z.enum(HEADING_WEIGHT_IDS).optional(),
  headingSpacing: z.enum(HEADING_SPACING_IDS).optional(),
  headingCase: z.enum(HEADING_CASE_IDS).optional(),
  numberFont: fontIdSchema.optional(),
});

const iconStyleInputSchema = z.object({
  color: z.enum(ICON_COLOR_IDS).optional(),
  shape: z.enum(ICON_SHAPE_IDS).optional(),
  size: z.enum(ICON_SIZE_IDS).optional(),
});

// The admin sends the whole theme object (not a partial), so updateSettings
// replaces it wholesale — that's how clearing the optional custom colors works
// (omit them and they're gone). Required fields keep a saved theme well-formed.
export const themeInputSchema = z.object({
  mode: z.enum(["system", "light", "dark"]),
  preset: z.string().optional(),
  presetLight: z.string().optional(),
  design: z.enum(DESIGN_IDS),
  scene: z.enum(SCENE_IDS),
  font: fontIdSchema,
  designLight: z.enum(DESIGN_IDS).optional(),
  sceneLight: z.enum(SCENE_IDS).optional(),
  fontLight: fontIdSchema.optional(),
  accentFrom: hexColor,
  accentTo: hexColor,
  accentFromLight: hexColor.optional(),
  accentToLight: hexColor.optional(),
  background: hexColor.optional(),
  foreground: hexColor.optional(),
  backgroundLight: hexColor.optional(),
  foregroundLight: hexColor.optional(),
  tune: tuneSchema.optional(),
  tuneLight: tuneSchema.optional(),
  sceneIntensity: z.number().int().min(0).max(100).optional(),
  sceneMotion: z.enum(MOTION_IDS).optional(),
  sceneIntensityLight: z.number().int().min(0).max(100).optional(),
  sceneMotionLight: z.enum(MOTION_IDS).optional(),
  headingFont: fontIdSchema.optional(),
  headingFontLight: fontIdSchema.optional(),
  density: z.enum(DENSITY_IDS).optional(),
  densityLight: z.enum(DENSITY_IDS).optional(),
  typography: typographyInputSchema.optional(),
  typographyLight: typographyInputSchema.optional(),
  icons: iconStyleInputSchema.optional(),
  ownType: z
    .object({
      font: fontIdSchema,
      fontLight: fontIdSchema.optional(),
      headingFont: fontIdSchema.optional(),
      headingFontLight: fontIdSchema.optional(),
      typography: typographyInputSchema.optional(),
      typographyLight: typographyInputSchema.optional(),
      density: z.enum(DENSITY_IDS).optional(),
      densityLight: z.enum(DENSITY_IDS).optional(),
      icons: iconStyleInputSchema.optional(),
    })
    .optional(),
  status: semanticSchema.optional(),
  statusLight: semanticSchema.optional(),
  wallpaper: wallpaperSchema.optional(),
  wallpaperLight: wallpaperSchema.optional(),
});
