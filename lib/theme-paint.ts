// The one theme resolver (#325). Everything that turns a theme state into what
// gets painted on <html> — the mode class, the surface/accent CSS variables,
// the accent ink, the deepened scene colors, the per-theme ink lift and the
// design/scene/font classes — lives in makeThemePaint() below, and runs in two
// places from this single source:
//
//   1. Before first paint, as the inline no-flash script app/layout.tsx emits:
//      inlineThemeScript() embeds `makeThemePaint.toString()` and calls it in
//      the browser, so the pre-hydration paint is the same code the app runs.
//   2. After hydration, through `themePaint` (the module-level instance) used
//      by components/prefs/themeApply.ts and the canvas scenes.
//
// Because the factory's source is serialized with Function.prototype.toString,
// it MUST be self-contained: no imports, no references to anything outside its
// own body (the bundler may rename module-level identifiers, and the inline
// copy would then reference a name that doesn't exist). The helpers it returns
// are reached as properties of the returned object, which minifiers leave
// alone. Keep its syntax plain (no `?.`, `??`, spread or class fields) so the
// embedded copy runs unchanged in any browser the app supports. A test
// evaluates the serialized source in isolation to catch a stray outer reference.

// The site default theme as the inline script receives it (the server's
// settings.theme, already validated by the schema).
// A tune (lib/theme.ts Tune): each knob a percentage of the design's value.
export type PaintTune = Record<string, number>;

export type PaintDefaults = {
  mode: "system" | "light" | "dark";
  design: string;
  scene: string;
  font: string;
  designLight?: string;
  sceneLight?: string;
  fontLight?: string;
  accentFrom: string;
  accentTo: string;
  accentFromLight?: string;
  accentToLight?: string;
  background?: string;
  foreground?: string;
  backgroundLight?: string;
  foregroundLight?: string;
  tune?: PaintTune;
  tuneLight?: PaintTune;
  // Scene effects (#327): intensity 0–100, motion normal | calm | off.
  sceneIntensity?: number;
  sceneMotion?: string;
  sceneIntensityLight?: number;
  sceneMotionLight?: string;
  // Typography (#330): a heading font (unset = the body font) and a density.
  headingFont?: string;
  headingFontLight?: string;
  density?: string;
  densityLight?: string;
  // How icons are drawn (#832), in both modes.
  icons?: PaintIcons;
  // Type settings (#824), per mode: light falls back to dark's.
  typography?: PaintTypography;
  typographyLight?: PaintTypography;
  // The site's own fonts, type settings and density (#1289, #1297), where they aren't the
  // ones above because its default theme brought those: what a theme with
  // none of its own is worn in (siteOwnType in lib/theme-schedule.ts).
  own?: {
    font: string;
    fontLight?: string;
    headingFont?: string;
    headingFontLight?: string;
    typography?: PaintTypography;
    typographyLight?: PaintTypography;
    density?: string;
    densityLight?: string;
    icons?: PaintIcons;
  };
  // Semantic colors (#331), per mode: { up, down, warning, info } hex.
  status?: PaintSemantic;
  statusLight?: PaintSemantic;
  // A wallpaper (#333), per mode.
  wallpaper?: PaintWallpaper;
  wallpaperLight?: PaintWallpaper;
  // What this visitor may change (#335): "all" (or unset), "packs" or
  // "none". Under "packs" the site's themes come along, since a stored theme
  // choice is then a pack's name, resolved here.
  policy?: string;
  packs?: PaintPack[];
  // Under a day/night schedule (#336) the defaults above are the current
  // phase's; this is the site's usual theme, for a visitor who turned the
  // schedule off (a stored "off" under ctrlcenter:schedule).
  unscheduled?: PaintDefaults;
};

export type PaintColorSet = { background: string; foreground: string; accentFrom: string; accentTo: string };

// A gallery pack as the no-flash script needs it (#335). A stored choice is
// its key (#395), or its name for one saved before keys were stored.
export type PaintPack = {
  name: string;
  key?: string;
  design: string;
  scene: string;
  designLight?: string;
  sceneLight?: string;
  dark: PaintColorSet;
  light: PaintColorSet;
  tune?: PaintTune;
  // Its fonts and type settings, with light's own (#1265, #824).
  font?: string;
  fontLight?: string;
  headingFont?: string;
  headingFontLight?: string;
  typography?: PaintTypography;
  typographyLight?: PaintTypography;
  // Its density (#1297) and its icons (#832), for both modes.
  density?: string;
  icons?: PaintIcons;
  status?: PaintSemantic;
  statusLight?: PaintSemantic;
  wallpaper?: PaintWallpaper;
  wallpaperLight?: PaintWallpaper;
};

export type PaintWallpaper = { src: string; blur: number; dim: number; fit: string };

// A mode's type settings (lib/typography.ts Typography): the text's size,
// the headings' weight, spacing and case, a font for the numbers. A part
// left out is standard.
export type PaintTypography = {
  textSize?: string;
  headingWeight?: string;
  headingSpacing?: string;
  headingCase?: string;
  numberFont?: string;
};

// How icons are drawn (lib/icon-style.ts IconStyle): their color, the shape
// behind them and their size. A part left out is as the app draws them.
export type PaintIcons = { color?: string; shape?: string; size?: string };

export type PaintSemantic = Record<string, string>;

// The valid ids per part, so a stored value the current build doesn't know
// falls back to the default instead of adding a dead class.
export type PaintIds = {
  design: readonly string[];
  scene: readonly string[];
  font: readonly string[];
  density: readonly string[];
};

// The resolved state for the mode on screen. `background`/`foreground` are
// null when no look applies (the CSS :root / .theme-light defaults show).
// `design`/`scene`/`font` are optional: applyAll() leaves the classes to the
// per-part setters, while the no-flash script sets everything at once.
export type PaintInput = {
  dark: boolean;
  background: string | null;
  foreground: string | null;
  accentFrom: string;
  accentTo: string;
  // The fine-tune over the design (null = the design untouched).
  tune?: PaintTune | null;
  // The scene's effects (null = as designed), and the visitor's Reduce motion
  // switch, which stills every scene whatever the effects say (#327).
  sceneFx?: { intensity: number; motion: string } | null;
  reduceMotion?: boolean;
  // The reader's own text size (#824): "small", "standard" or "large",
  // used in place of the type settings' whatever the theme. Absent or
  // null is "As themed".
  textSize?: string | null;
  design?: string;
  scene?: string;
  font?: string;
  // The heading font (null = the body font) and the density (#330).
  headingFont?: string | null;
  density?: string | null;
  // The type settings (#824; null = all standard).
  typography?: PaintTypography | null;
  // The icon styles (#832; null = as the app draws them).
  icons?: PaintIcons | null;
  // The theme's semantic colors (null = the stylesheet's defaults).
  status?: PaintSemantic | null;
  // The wallpaper behind the scene (null = none), and how bright and how
  // dark it gets (lib/wallpaper-tone.ts), once this browser has looked.
  wallpaper?: PaintWallpaper | null;
  wallpaperTone?: readonly string[] | null;
};

// What to paint: `vars` maps a CSS custom property to its value, or null to
// remove it from <html> so the stylesheet's own value applies.
export type Paint = {
  dark: boolean;
  vars: Record<string, string | null>;
  // Attributes on <html> (null = remove), for the stylesheet: data-motion,
  // and the type and icon settings that are a rule to turn on, not a value
  // alone (data-numbers, data-heading-spacing, data-label-case,
  // data-text-size, #824; data-icon-color, #832).
  attrs: Record<string, string | null>;
  design?: string;
  scene?: string;
  font?: string;
  headingFont?: string | null;
  density?: string | null;
};

export function makeThemePaint() {
  // The ids that carry no class (the :root tokens). Inside the factory, not
  // beside it: the inline script is this function's source alone, and a
  // module-level constant would be a free variable there — a ReferenceError
  // swallowed by the script's try/catch, and a flash of the default look
  // before hydration (#349).
  const DEFAULT_DESIGN_ID = "glass";
  const DEFAULT_SCENE_ID = "aurora";
  const DEFAULT_FONT_ID = "jakarta";
  const HEX = /^#?([0-9a-fA-F]{6})$/;
  // The stylesheet's own page and text (--fg, --foreground), dark then light.
  const STOCK = [
    ["#06070d", "#ffffff", "#f4f4f6"],
    ["#eceef3", "#1a1d27", "#181b24"],
  ];
  // The heaviest common card fill (ink over the page), see inkLift.
  const CARD_FILL = 0.1;
  // The heaviest of all, Frost's 12%, with a little to spare: see statusText.
  const STATUS_FILL = 0.13;
  // See litLift: the most of a scene's light quiet text is lifted for, in
  // hundredths; the most it's lifted, so it stays quieter than the words
  // around it (a look that needs near that much anyway goes halfway from
  // there to full); and the fill of a card that shows a scene (Glass 4%,
  // Gradient 5%, Aero 6%).
  const LIT_MOST = 45;
  const LIT_LIFT = 0.75;
  const LIT_FILL = 0.05;
  // A wallpaper not looked at yet, or that can't be (one on another site), is
  // taken to be as bright, and as dark, as they come; the app's own patterns
  // are faint. See wallLit.
  const TONE = /^#[0-9a-f]{8}$/;
  const TONE_UNKNOWN = ["#ffffffff", "#000000ff", "#ffffffff", "#000000ff"];
  const TONE_PATTERN = ["#80808029", "#80808029", "#80808029", "#80808029"];
  // The tune knobs, each painted as --tune-<key> (a multiplier; 100% = 1).
  const TUNE = ["radius", "border", "blur", "shadow", "fill", "glow"];
  // The density factors, by id (lib/theme.ts DENSITIES).
  const DENSITY: Record<string, number> = { compact: 0.85, comfortable: 1, spacious: 1.15 };
  // The type settings (#824), by id (lib/typography.ts): the text's size as
  // a factor, the headings' weight, and their letter spacing in ems.
  const TEXT_SIZE: Record<string, number> = { small: 0.9, large: 1.15 };
  const HEADING_WEIGHT: Record<string, number> = { light: 300, regular: 400, bold: 700 };
  const HEADING_SPACING: Record<string, number> = { tight: -0.025, wide: 0.05 };
  // How much larger a label in small capitals is set, so they stand about
  // as tall as the capitals they replace.
  const SMALL_CAPS_SIZE = 1.4;
  // The icon styles (#832), by id (lib/icon-style.ts): the corners of a shape
  // behind an icon, and the size as a factor. A squircle is a mask, over
  // corners rounded far enough to stay outside it where there's none.
  const ICON_RADIUS: Record<string, string> = { circle: "50%", rounded: "20%", squircle: "42%" };
  const ICON_SIZE: Record<string, number> = { small: 0.8, large: 1.25 };
  // How much of the accent a shape is filled with (.icon-tile::after).
  const ICON_TINT = 0.22;
  // A font's id, as it goes into a var() name.
  const FONT_ID = /^[a-z0-9]+$/;
  // The id of a font the admin uploaded (#825, lib/fonts.ts). It's taken by
  // its shape: one deleted since has no rules for its class to find, so the
  // default shows, and one uploaded since this page loaded works at once.
  const UPLOADED_FONT = /^upload[0-9a-f]{8}$/;
  const isFont = (v: unknown, ids: PaintIds): v is string =>
    typeof v === "string" && (ids.font.indexOf(v) >= 0 || UPLOADED_FONT.test(v));
  // The semantic color keys, each painted as --status-<key>.
  const SEMANTIC = ["up", "down", "warning", "info"];
  // The stylesheet's own, in that order, dark then light.
  const STATUS = [
    ["#00d294", "#ff6568", "#fcbb00", "#00bcfe"],
    ["#007956", "#bf000f", "#953d00", "#0069a4"],
  ];
  // A wallpaper source, as isWallpaperSrc has it (lib/theme.ts): https or a
  // same-origin path, nothing that could break out of a quoted CSS url().
  const WALLPAPER_SRC = /^(https:\/\/[^\s\x00-\x1f"'()\\]+|\/(?!\/)[^\s\x00-\x1f"'()\\]*)$/;
  const FITS: Record<string, [string, string]> = {
    cover: ["cover", "no-repeat"],
    contain: ["contain", "no-repeat"],
    tile: ["auto", "repeat"],
  };

  function hexToRgb(hex: string): [number, number, number] | null {
    const m = HEX.exec((hex || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Perceived luminance (0–1): the quick Rec. 601 weighting, used to decide
  // whether a surface reads as light (theme-aware icons). Non-hex is mid-gray.
  function luminance(hex: string): number {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0.5;
    return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  }

  // WCAG relative luminance (sRGB linearized), for contrast ratios.
  function relativeLuminance(hex: string): number {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0.5;
    let out = 0;
    const w = [0.2126, 0.7152, 0.0722];
    for (let i = 0; i < 3; i++) {
      const c = rgb[i] / 255;
      out += w[i] * (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    }
    return out;
  }

  // WCAG contrast ratio (1–21) between two #rrggbb colors.
  function contrast(a: string, b: string): number {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    const hi = la > lb ? la : lb;
    const lo = la > lb ? lb : la;
    return (hi + 0.05) / (lo + 0.05);
  }

  // The ink for text sitting on the accent (.btn-accent, the selected-option
  // check, the calendar's today): black or white, whichever contrasts more
  // with the stop that is actually painted (#321). Measured, not guessed from
  // an averaged luminance — a bright start stop with a darker end stop used to
  // get white text at 1.6:1.
  function accentInk(accent: string): string {
    return contrast("#000000", accent) >= contrast("#ffffff", accent) ? "#000000" : "#ffffff";
  }

  // Deepen + saturate a #rrggbb accent for the light surface: keep the hue,
  // drop the lightness and push saturation so backdrops and the focus ring
  // read as a vivid burst over near-white rather than a pale wash. Returns an
  // "r, g, b" string (the canvas scenes build rgba() from it).
  function deepenForLight(hex: string): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return "150, 180, 240";
    const r = rgb[0] / 255;
    const g = rgb[1] / 255;
    const b = rgb[2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let l = (max + min) / 2;
    let s = 0;
    let h = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    l = l * 0.6;
    s = Math.min(1, s * 1.15);
    const hue = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const to = (t: number) => Math.round(hue(p, q, t) * 255);
    return to(h + 1 / 3) + ", " + to(h) + ", " + to(h - 1 / 3);
  }

  // The scene color for a mode: the raw accent on dark, deepened on light.
  function sceneColor(accent: string, dark: boolean): string {
    return dark ? accent : "rgb(" + deepenForLight(accent) + ")";
  }

  // The same as "#rrggbb", to work with.
  function sceneHex(accent: string, dark: boolean): string {
    if (dark && hexToRgb(accent)) return blend("#000000", accent, 1);
    let out = "#";
    deepenForLight(accent).split(", ").forEach((v) => (out += (Number(v) < 16 ? "0" : "") + Number(v).toString(16)));
    return out;
  }

  // Alpha-composite `fg` over `bg` at `alpha`, as "#rrggbb".
  function blend(bg: string, fg: string, alpha: number): string {
    const a = hexToRgb(bg);
    const b = hexToRgb(fg);
    if (!a || !b) return fg;
    let out = "#";
    for (let i = 0; i < 3; i++) {
      const v = Math.round(a[i] * (1 - alpha) + b[i] * alpha);
      out += (v < 16 ? "0" : "") + v.toString(16);
    }
    return out;
  }

  // The secondary-ink lift for a look (#322). `text-ink-NN` renders the ink
  // at NN% opacity lifted part-way toward opaque by --ink-lift (see
  // app/globals.css). The stylesheet's per-mode constants (0.15 dark, 0.4
  // light) were tuned so the DEFAULT colors clear 4.5:1 at the /40 step; a
  // palette with a lower-contrast ink pair needs more. This finds the smallest
  // lift at which /40 — the lowest step in common use — reads at 4.5:1, never
  // below the mode's floor so no look gets less lift than today. It measures
  // against a card's fill rather than the bare page: every design tints its
  // surface a little toward the ink (Glass 4%, Paper 8%), which costs
  // contrast, so a 10% fill stands in for the heaviest common case. A pair
  // that can't reach 4.5:1 even opaque gets the full lift. Black on white, or
  // white on black, is asked for its contrast (the high-contrast palettes,
  // #835), so there the target is 7:1, WCAG's enhanced level, for the quiet
  // text too.
  function inkLift(background: string, foreground: string, dark: boolean): number {
    const floor = dark ? 0.15 : 0.4;
    const lift = liftOn(blend(background, foreground, CARD_FILL), foreground, quietTarget(background, foreground));
    return lift < floor ? floor : lift;
  }

  // The contrast the quietest text is owed in a look.
  function quietTarget(background: string, foreground: string): number {
    return contrast(background, foreground) > 20.9 ? 7 : 4.5;
  }

  // The least lift at which /40 ink reaches a contrast on a surface: 1 where
  // it can't.
  function liftOn(surface: string, foreground: string, target: number): number {
    const step = 0.4;
    if (contrast(surface, foreground) < target) return 1;
    // Binary-search the alpha that just clears the target.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (contrast(surface, blend(surface, foreground, mid)) >= target) hi = mid;
      else lo = mid;
    }
    // alpha = 1 - (1 - step) * (1 - lift)  ⇒  lift = 1 - (1 - alpha) / (1 - step)
    const rounded = Math.ceil((1 - (1 - hi) / (1 - step)) * 100) / 100;
    return rounded < 0 ? 0 : rounded;
  }

  // The same where the scene glows behind the words (#1273). A scene is the
  // accent laid over the page, so its light is a share of that: how much of it
  // a look's quiet text can be read over, and the lift it takes there. The
  // stylesheet works out how much there is (--lit) and lifts by as much of
  // this as that asks; what's over the most, it keeps from behind the card. A
  // pale ink on a middling page has little room, so there the most is less.
  // Last, what a card's own fill counts for (--fill-ink): the share of the
  // accent that's as far from the page as the same share of ink. Worked out on
  // the default colors too, for an accent someone picked alone.
  function litLift(input: PaintInput): [number, number, number] {
    const stock = STOCK[input.dark ? 0 : 1];
    const [bg, ink] = input.background && input.foreground ? [input.background, input.foreground] : stock;
    // The accent that's further from the page at the share it's laid on.
    const from = sceneHex(input.accentFrom, input.dark);
    const to = sceneHex(input.accentTo, input.dark);
    const seen = (accent: string) => contrast(bg, blend(bg, accent, LIT_MOST / 100));
    const light = seen(from) > seen(to) ? from : to;
    const still = inkLift(bg, ink, input.dark);
    const target = quietTarget(bg, ink);
    const fill = contrast(bg, blend(bg, ink, 0.15));
    let worth = 0;
    while (worth < 45 && contrast(bg, blend(bg, light, worth / 100)) < fill) worth++;
    worth = Math.round((worth / 15) * 100) / 100;
    const cap = Math.max(LIT_LIFT, (still + 1) / 2);
    for (let most = LIT_MOST; most >= 5; most--) {
      const lift = Math.max(still, liftOn(blend(blend(bg, light, most / 100), ink, LIT_FILL), ink, target));
      if (lift <= cap) return [most / 100, lift, worth];
    }
    return [0.05, 1, worth];
  }

  // What a wallpaper puts behind a card's words (#1367), counted as a scene's
  // light is (--scene-lit): of its brightest part, under pale words, or of its
  // darkest, under dark ones. `at` is where the tone has them: 0 as a card's
  // frost blurs it, 2 as it is. Up to the look's most, by how far quiet text
  // has to be lifted over it; past that, by how much of it has to be kept from
  // behind the card (--veil) for the lifted text to read.
  function wallLit(input: PaintInput, lit: [number, number, number], at: number): number {
    const wp = input.wallpaper;
    if (!wp) return 0;
    const stock = STOCK[input.dark ? 0 : 1];
    const [bg, ink] = input.background && input.foreground ? [input.background, input.foreground] : stock;
    const given = input.wallpaperTone;
    const looked = !!given && given.length === 4 && given.every((t) => typeof t === "string" && TONE.test(t));
    const tones = looked ? given : wp.src.indexOf("/backgrounds/") === 0 ? TONE_PATTERN : TONE_UNKNOWN;
    const tone = tones[at + (relativeLuminance(ink) > relativeLuminance(bg) ? 0 : 1)];
    const dim = Math.min(100, Math.max(0, Number(wp.dim) || 0)) / 100;
    const seen = blend(blend(bg, tone.slice(0, 7), parseInt(tone.slice(7), 16) / 255), bg, dim);
    const target = quietTarget(bg, ink);
    // A card with this much of the wallpaper veiled, and the lift quiet text
    // needs on it.
    const card = (veil: number) => blend(blend(seen, bg, veil), ink, LIT_FILL);
    const need = liftOn(card(0), ink, target);
    // Colors so close that quiet text is their full ink already: that's to
    // read as well as it does with no wallpaper, or at the target.
    const least = Math.min(target, contrast(blend(bg, ink, LIT_FILL), ink) * 0.98);
    const reads = (veil: number) => (lit[1] < 1 ? liftOn(card(veil), ink, target) <= lit[1] : contrast(card(veil), ink) >= least);
    if (reads(0)) {
      const still = inkLift(bg, ink, input.dark);
      if (need <= still || lit[1] <= still) return 0;
      // The stylesheet lifts by share * (0.2 + 0.8 * share) of the way.
      const way = Math.min(1, (need - still) / (lit[1] - still));
      return round3(((Math.sqrt(0.04 + 3.2 * way) - 0.2) / 1.6) * lit[0]);
    }
    let less = 0;
    let veil = 1;
    for (let i = 0; i < 9; i++) {
      const mid = (less + veil) / 2;
      if (reads(mid)) veil = mid;
      else less = mid;
    }
    return round3(lit[0] / Math.max(0.01, 1 - veil));
  }
  function round3(n: number): number {
    return Math.ceil(n * 1000) / 1000;
  }

  // A status color as words (#1305): taken toward the ink as far as reading it
  // at 4.5:1 asks on the heaviest card there is, which is often not at all.
  function statusText(color: string, input: PaintInput): string {
    const bg = input.background || STOCK[input.dark ? 0 : 1][0];
    const ink = input.foreground || STOCK[input.dark ? 0 : 1][2];
    const card = blend(bg, ink, STATUS_FILL);
    let share = 0;
    while (share < 100 && contrast(card, blend(color, ink, share / 100)) < 4.5) share++;
    return blend(color, ink, share / 100);
  }

  // The two tones an icon is drawn in (#832), strong and soft. A theme's
  // accent can be any color, so they're measured: on the card or the shape
  // it's in, the strong one reads at 9:1, stepping toward the ink as far as
  // that takes, and the soft one, a step toward the page, still at 3:1, WCAG's
  // for a graphic (13.5:1 and 4.5:1 for the high-contrast palettes). Any nearer
  // each other, a letter on a square of its own (Hacker News, Reddit) went
  // into it.
  function iconTones(color: string, input: PaintInput, shaped: boolean): [string, string] {
    const bg = input.background || STOCK[input.dark ? 0 : 1][0];
    const ink = input.foreground || STOCK[input.dark ? 0 : 1][2];
    const card = blend(bg, ink, CARD_FILL);
    const surface = shaped ? blend(card, input.accentFrom, ICON_TINT) : card;
    // How far from one color toward another keeps a contrast: the least that
    // reaches it, or the most that still has it.
    const search = (from: string, to: string, ok: (c: string) => boolean, most: number, least: boolean) => {
      let lo = 0;
      let hi = most;
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (ok(blend(from, to, mid)) === least) hi = mid;
        else lo = mid;
      }
      return blend(from, to, least ? hi : lo);
    };
    const quiet = contrast(bg, ink) > 20.9 ? 4.5 : 3;
    let strong = ink;
    if (color === "accent") {
      strong = search(sceneHex(input.accentFrom, input.dark), ink, (c) => contrast(surface, c) >= quiet * 3, 1, true);
    }
    return [strong, search(strong, bg, (c) => contrast(surface, c) >= quiet, 0.8, false)];
  }

  // Everything to paint for a resolved state.
  function computePaint(input: PaintInput): Paint {
    const vars: Record<string, string | null> = {};
    const hasLook = !!(input.background && input.foreground);
    vars["--background"] = hasLook ? input.background : null;
    vars["--foreground"] = hasLook ? input.foreground : null;
    vars["--fg"] = hasLook ? input.foreground : null;
    vars["--ink-lift"] = hasLook
      ? String(inkLift(input.background as string, input.foreground as string, input.dark))
      : null;
    const lit = litLift(input);
    vars["--lit-most"] = String(lit[0]);
    vars["--ink-lift-lit"] = String(lit[1]);
    vars["--ink-worth"] = String(lit[2]);
    vars["--accent-from"] = input.accentFrom;
    vars["--accent-to"] = input.accentTo;
    vars["--accent-fg"] = accentInk(input.accentFrom);
    vars["--scene-from"] = sceneColor(input.accentFrom, input.dark);
    vars["--scene-to"] = sceneColor(input.accentTo, input.dark);
    for (let i = 0; i < TUNE.length; i++) {
      const k = TUNE[i];
      const v = input.tune ? input.tune[k] : undefined;
      vars["--tune-" + k] = typeof v === "number" && isFinite(v) && v !== 100 ? String(v / 100) : null;
    }
    const fx = input.sceneFx;
    const intensity = fx && typeof fx.intensity === "number" && isFinite(fx.intensity) ? fx.intensity : 100;
    vars["--scene-opacity"] = intensity !== 100 ? String(Math.min(100, Math.max(0, intensity)) / 100) : null;
    const motion = input.reduceMotion ? "off" : fx && (fx.motion === "calm" || fx.motion === "off") ? fx.motion : "normal";
    const attrs: Record<string, string | null> = {};
    attrs["data-motion"] = motion === "normal" ? null : motion;
    const factor = input.density ? DENSITY[input.density] : undefined;
    vars["--density"] = factor !== undefined && factor !== 1 ? String(factor) : null;
    // The type settings (#824): each a token the stylesheet reads, absent
    // when it's standard. The two that are a rule to turn on rather than a
    // value to read get an attribute as well (see app/globals.css).
    const ty = input.typography;
    const own = (table: Record<string, number>, id: unknown): number | null =>
      typeof id === "string" && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
    // The reader's own size where they chose one, their "standard" too;
    // else the theme's.
    const mine = input.textSize;
    const sized = mine === "standard" || own(TEXT_SIZE, mine) !== null;
    const size = sized ? own(TEXT_SIZE, mine) : ty ? own(TEXT_SIZE, ty.textSize) : null;
    vars["--text-size"] = size !== null ? String(size) : null;
    // For what has to be laid out otherwise at that size (.type-wrap).
    attrs["data-text-size"] = size === null ? null : size > 1 ? "large" : "small";
    const weight = ty ? own(HEADING_WEIGHT, ty.headingWeight) : null;
    vars["--heading-weight"] = weight !== null ? String(weight) : null;
    const spacing = ty ? own(HEADING_SPACING, ty.headingSpacing) : null;
    vars["--heading-spacing"] = spacing !== null ? spacing + "em" : null;
    attrs["data-heading-spacing"] = spacing !== null && ty ? String(ty.headingSpacing) : null;
    const labelCase = ty ? ty.headingCase : undefined;
    // As written, a label's letters needn't stand as far apart as capitals.
    attrs["data-label-case"] = labelCase === "normal" ? "normal" : null;
    vars["--label-transform"] = labelCase === "normal" || labelCase === "smallcaps" ? "none" : null;
    vars["--label-caps"] = labelCase === "smallcaps" ? "small-caps" : null;
    // A small capital is drawn at about 0.7 of a capital, so a label in
    // them is set that much larger (app/globals.css): at 10px they were
    // too small to read.
    vars["--label-size"] = labelCase === "smallcaps" ? String(SMALL_CAPS_SIZE) : null;
    const numbers = ty && typeof ty.numberFont === "string" && FONT_ID.test(ty.numberFont) ? ty.numberFont : null;
    // An uploaded font (#825) as it's drawn (lib/fonts.ts displayFontVar).
    vars["--font-numbers"] = numbers ? "var(--font-" + numbers + (numbers.indexOf("upload") === 0 ? "-drawn)" : ")") : null;
    attrs["data-numbers"] = numbers;
    // The icon styles (#832): the color is a filter the stylesheet turns on;
    // the shape and the size are values it works a tile out from
    // (.icon-tile).
    const ic = input.icons;
    attrs["data-icon-color"] = ic && (ic.color === "mono" || ic.color === "accent") ? ic.color : null;
    const radius = ic && typeof ic.shape === "string" && Object.prototype.hasOwnProperty.call(ICON_RADIUS, ic.shape) ? ICON_RADIUS[ic.shape] : null;
    const bare = !!ic && ic.shape === "none";
    vars["--icon-shaped"] = radius !== null ? "1" : null;
    vars["--icon-bare"] = bare ? "1" : null;
    vars["--icon-radius"] = radius;
    vars["--icon-mask"] = ic && ic.shape === "squircle" ? "var(--squircle)" : null;
    const tones = attrs["data-icon-color"] ? iconTones(attrs["data-icon-color"], input, radius !== null) : null;
    vars["--icon-tone"] = tones && tones[0];
    vars["--icon-tone-soft"] = tones && tones[1];
    const drawn = ic ? own(ICON_SIZE, ic.size) : null;
    vars["--icon-scale"] = drawn !== null ? String(drawn) : null;
    for (let i = 0; i < SEMANTIC.length; i++) {
      const k = SEMANTIC[i];
      const v = input.status ? input.status[k] : undefined;
      const own = typeof v === "string" && HEX.test(v) ? v : null;
      vars["--status-" + k] = own;
      vars["--status-" + k + "-text"] = own || hasLook ? statusText(own || STATUS[input.dark ? 0 : 1][i], input) : null;
    }
    // A theme's own amber is its marks' too (#936), in either mode. The
    // standard one, written out, isn't its own: light's marks are brighter
    // than its words, which are too brown for a dot.
    const amber = vars["--status-warning"];
    vars["--status-warning-mark"] = amber && amber.toLowerCase() === STATUS[input.dark ? 0 : 1][2] ? null : amber;
    const wp = input.wallpaper;
    if (wp && typeof wp.src === "string" && WALLPAPER_SRC.test(wp.src) && wp.src.length <= 2048) {
      const fit = FITS[wp.fit] || FITS.cover;
      const blur = typeof wp.blur === "number" && isFinite(wp.blur) ? Math.min(40, Math.max(0, Math.round(wp.blur))) : 0;
      const dim = typeof wp.dim === "number" && isFinite(wp.dim) ? Math.min(100, Math.max(0, Math.round(wp.dim))) : 0;
      vars["--wallpaper-image"] = 'url("' + wp.src + '")';
      vars["--wallpaper-blur"] = blur + "px";
      vars["--wallpaper-dim"] = String(dim / 100);
      vars["--wallpaper-size"] = fit[0];
      vars["--wallpaper-repeat"] = fit[1];
      // A card whose frost is turned down shows it nearly as it is.
      const sharp = wallLit(input, lit, 2);
      const frost = input.tune ? input.tune.blur : undefined;
      vars["--wall-lit"] = String(typeof frost === "number" && frost < 50 ? sharp : wallLit(input, lit, 0));
      vars["--wall-lit-sharp"] = String(sharp);
      // For words set straight on the page (.on-page, #1323).
      attrs["data-wallpaper"] = "on";
    } else {
      attrs["data-wallpaper"] = null;
      vars["--wall-lit"] = null;
      vars["--wall-lit-sharp"] = null;
      vars["--wallpaper-image"] = null;
      vars["--wallpaper-blur"] = null;
      vars["--wallpaper-dim"] = null;
      vars["--wallpaper-size"] = null;
      vars["--wallpaper-repeat"] = null;
    }
    const paint: Paint = { dark: input.dark, vars: vars, attrs: attrs };
    if (input.design !== undefined) paint.design = input.design;
    if (input.scene !== undefined) paint.scene = input.scene;
    if (input.font !== undefined) paint.font = input.font;
    if (input.headingFont !== undefined) paint.headingFont = input.headingFont;
    return paint;
  }

  // Take off the class of an uploaded font, whichever it is.
  function dropUploaded(el: HTMLElement, prefix: string): void {
    const worn: string[] = [];
    el.classList.forEach((c) => {
      if (c.indexOf(prefix + "upload") === 0) worn.push(c);
    });
    for (let i = 0; i < worn.length; i++) el.classList.remove(worn[i]);
  }

  // Paint onto <html>. The mode class ALWAYS tracks the resolved mode; vars are
  // set or removed; the design/scene/font classes are swapped only when the
  // paint carries that part (the defaults carry no class).
  function apply(el: HTMLElement, paint: Paint, ids: PaintIds): void {
    el.classList.toggle("theme-light", !paint.dark);
    const s = el.style;
    for (const name in paint.vars) {
      const v = paint.vars[name];
      if (v === null) s.removeProperty(name);
      else s.setProperty(name, v);
    }
    for (const name in paint.attrs) {
      const v = paint.attrs[name];
      if (v === null) el.removeAttribute(name);
      else el.setAttribute(name, v);
    }
    const parts: [string, string | undefined, readonly string[], string][] = [
      ["design-", paint.design, ids.design, DEFAULT_DESIGN_ID],
      ["scene-", paint.scene, ids.scene, DEFAULT_SCENE_ID],
      ["font-", paint.font, ids.font, DEFAULT_FONT_ID],
      // The heading font has no default id: null means "the body font", so
      // every heading-* class comes off and none goes on.
      ["heading-", paint.headingFont === null ? "" : paint.headingFont, ids.font, ""],
    ];
    for (let i = 0; i < parts.length; i++) {
      const prefix = parts[i][0];
      const value = parts[i][1];
      if (value === undefined) continue;
      const valid = parts[i][2];
      for (let j = 0; j < valid.length; j++) el.classList.remove(prefix + valid[j]);
      const fonts = valid === ids.font;
      if (fonts) dropUploaded(el, prefix);
      if (value !== parts[i][3] && (fonts ? isFont(value, ids) : valid.indexOf(value) >= 0)) el.classList.add(prefix + value);
    }
  }

  // Resolve the stored visitor choices + the site default into a PaintInput —
  // the no-flash path. `storage` is localStorage (or anything with getItem).
  // Precedence, part by part: the visitor's stored value wins, then the admin
  // default. Tolerant of garbage: anything unparsable is ignored.
  function readStored(
    source: { getItem(key: string): string | null },
    dt: PaintDefaults,
    ids: PaintIds,
    prefersDark: boolean
  ): PaintInput {
    // What this visitor may change (#335): under "packs" only the mode, the
    // Reduce motion switch, their own text size (#824) and the chosen
    // theme's name are read; under "none" only the switch and the size.
    // Everything else stored is left be, unread — so a browser customized
    // before the policy changed falls back at once.
    const policy = dt.policy === "packs" || dt.policy === "none" ? dt.policy : "all";
    const allowed =
      policy === "all"
        ? null
        : policy === "packs"
          ? ["ctrlcenter:theme", "ctrlcenter:motion", "ctrlcenter:text-size", "ctrlcenter:pack", "ctrlcenter:schedule"]
          : ["ctrlcenter:motion", "ctrlcenter:text-size"];
    const storage = allowed
      ? { getItem: (key: string) => (allowed.indexOf(key) >= 0 ? source.getItem(key) : null) }
      : source;
    // The visitor's day/night schedule switch (#336): "off" means the
    // site's usual theme instead of the phase's.
    if (dt.unscheduled) {
      let off = false;
      try {
        off = storage.getItem("ctrlcenter:schedule") === "off";
      } catch {
        // ignore
      }
      const base = dt.unscheduled;
      if (off) dt = { ...base, policy: dt.policy, packs: dt.packs };
    }
    const get = (key: string, from: { getItem(key: string): string | null } = storage): unknown => {
      try {
        const raw = from.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    };
    const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
    const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

    let mode: string = dt.mode;
    try {
      const m = storage.getItem("ctrlcenter:theme");
      if (m === "light" || m === "dark" || m === "system") mode = m;
    } catch {
      // ignore
    }
    const dark = mode === "dark" || (mode === "system" && prefersDark);

    // Under "packs", the chosen pack for this mode stands in for the site
    // default: its design, scene, colors and the parts it carries, exactly
    // the way applying it in the builder sets them (#395): a pack is a whole
    // look, so without a tune the design is as drawn, without status colors
    // the stylesheet's apply, the scene runs as designed and there is no
    // wallpaper. What a pack doesn't carry of the type is the site's own
    // (#1289: not what its default theme brought): its fonts (#373) and
    // type settings (#824), each with light's own where the pack has one
    // (#1265), its density (#1297) and its icons (#832).
    // The choice is the pack's key, or its name for one saved before keys
    // were stored.
    // Before that, the one last put on, though everything could be changed
    // then (lib/prefs.ts loadPackPicks): its name alone, of what's kept of it.
    if (policy === "packs" && dt.packs) {
      const choice = get("ctrlcenter:pack");
      const kept = get("ctrlcenter:activeTheme", source);
      const from = isObj(kept) && isObj(kept.from) ? (dark ? kept.from.dark : kept.from.light) : null;
      const on = typeof from === "string" ? /^(?:pack|before):(.+)$/.exec(from) : null;
      const refs = [on ? on[1] : null, isObj(choice) ? (dark ? choice.dark : choice.light) : null];
      let pack: PaintPack | null = null;
      for (let r = 0; r < refs.length; r++) {
        const ref = refs[r];
        if (typeof ref !== "string") continue;
        for (let i = 0; i < dt.packs.length && !pack; i++) {
          if ((dt.packs[i].key === undefined ? dt.packs[i].name : dt.packs[i].key) === ref) pack = dt.packs[i];
        }
        for (let i = 0; i < dt.packs.length && !pack; i++) if (dt.packs[i].name === ref) pack = dt.packs[i];
      }
      if (pack) {
        const pcs = dark ? pack.dark : pack.light;
        const own = dt.own || dt;
        const pd: PaintDefaults = {
          mode: dt.mode,
          design: dark ? pack.design : pack.designLight || pack.design,
          scene: dark ? pack.scene : pack.sceneLight || pack.scene,
          font: (dark ? pack.font : pack.fontLight || pack.font) || (dark ? own.font : own.fontLight || own.font),
          accentFrom: pcs.accentFrom,
          accentTo: pcs.accentTo,
          background: pcs.background,
          foreground: pcs.foreground,
          tune: pack.tune,
          headingFont:
            (dark ? pack.headingFont : pack.headingFontLight || pack.headingFont) ||
            (dark ? own.headingFont : own.headingFontLight || own.headingFont),
          density: pack.density || (dark ? own.density : own.densityLight || own.density),
          typography:
            (dark ? pack.typography : pack.typographyLight || pack.typography) ||
            (dark ? own.typography : own.typographyLight || own.typography),
          icons: pack.icons || own.icons,
          status: dark ? pack.status : pack.statusLight || pack.status,
          wallpaper: dark ? pack.wallpaper : pack.wallpaperLight || pack.wallpaper,
        };
        dt = pd;
      }
    }

    // The active look: a {dark,light} pair, a flat pre-mode color set (both
    // modes), else the admin custom default colors, else none.
    type CS = { background: string; foreground: string; accentFrom: string; accentTo: string };
    const colorSet = (o: unknown): CS | null =>
      isObj(o) && isHex(o.background) && isHex(o.foreground) && isHex(o.accentFrom) && isHex(o.accentTo)
        ? { background: o.background, foreground: o.foreground, accentFrom: o.accentFrom, accentTo: o.accentTo }
        : null;
    let look: { dark: CS; light: CS } | null = null;
    const stored = get("ctrlcenter:activeTheme");
    if (isObj(stored)) {
      const d = colorSet(stored.dark);
      const l = colorSet(stored.light);
      if (d && l) look = { dark: d, light: l };
      else {
        const flat = colorSet(stored);
        if (flat) look = { dark: flat, light: flat };
      }
    }
    if (!look && dt.background && dt.foreground) {
      look = {
        dark: {
          background: dt.background,
          foreground: dt.foreground,
          accentFrom: dt.accentFrom,
          accentTo: dt.accentTo,
        },
        light: {
          background: dt.backgroundLight || dt.background,
          foreground: dt.foregroundLight || dt.foreground,
          accentFrom: dt.accentFromLight || dt.accentFrom,
          accentTo: dt.accentToLight || dt.accentTo,
        },
      };
    }
    const cs = look ? (dark ? look.dark : look.light) : null;

    // The accent: a per-mode override, else the look's own, else the default.
    let accentFrom = cs ? cs.accentFrom : dt.accentFrom;
    let accentTo = cs ? cs.accentTo : dt.accentTo;
    let override = get("ctrlcenter:accent");
    if (isObj(override) && ("dark" in override || "light" in override)) {
      override = dark ? override.dark : override.light;
    }
    if (isObj(override) && isHex(override.from) && isHex(override.to)) {
      accentFrom = override.from;
      accentTo = override.to;
    }

    // The tune: the stored per-mode pair, else the admin default for the mode
    // (light falls back to the dark tune). A stored "none" is the visitor's
    // return to the design as drawn, over any default tune (#395). Knobs are
    // clamped like the app's sanitizeTune; a value that isn't a finite
    // number is left at 100.
    const tuneOf = (o: unknown): PaintTune | null => {
      if (!isObj(o)) return null;
      const out: PaintTune = {};
      let any = false;
      for (let i = 0; i < TUNE.length; i++) {
        const v = o[TUNE[i]];
        if (typeof v !== "number" || !isFinite(v)) continue;
        out[TUNE[i]] = Math.min(300, Math.max(0, Math.round(v)));
        any = true;
      }
      return any ? out : null;
    };
    const storedTune = get("ctrlcenter:tune");
    const tuneRaw = isObj(storedTune) ? (dark ? storedTune.dark : storedTune.light) : null;
    let tune: PaintTune | null = null;
    if (tuneRaw !== "none") {
      tune = tuneOf(tuneRaw);
      if (!tune) tune = tuneOf(dark ? dt.tune : dt.tuneLight || dt.tune);
    }

    // Scene effects: the stored per-mode pair, else the admin default for the
    // mode (light falls back to dark); a stored "none" is the scene as
    // designed (#395). The Reduce motion switch is its own key.
    const fxOf = (o: unknown): { intensity: number; motion: string } | null => {
      if (!isObj(o)) return null;
      const out = { intensity: 100, motion: "normal" };
      let any = false;
      if (typeof o.intensity === "number" && isFinite(o.intensity)) {
        out.intensity = Math.min(100, Math.max(0, Math.round(o.intensity)));
        any = true;
      }
      if (o.motion === "normal" || o.motion === "calm" || o.motion === "off") {
        out.motion = o.motion;
        any = true;
      }
      return any ? out : null;
    };
    const storedFx = get("ctrlcenter:scene-fx");
    const fxRaw = isObj(storedFx) ? (dark ? storedFx.dark : storedFx.light) : null;
    let sceneFx: { intensity: number; motion: string } | null = null;
    if (fxRaw !== "none") {
      sceneFx = fxOf(fxRaw);
      if (!sceneFx) {
        sceneFx = fxOf(
          dark
            ? { intensity: dt.sceneIntensity, motion: dt.sceneMotion }
            : {
                intensity: dt.sceneIntensityLight === undefined ? dt.sceneIntensity : dt.sceneIntensityLight,
                motion: dt.sceneMotionLight === undefined ? dt.sceneMotion : dt.sceneMotionLight,
              }
        );
      }
    }
    let reduceMotion = false;
    // The reader's own text size (#824), as the switch is theirs: a plain
    // string, read under every policy.
    let textSize: string | null = null;
    try {
      reduceMotion = storage.getItem("ctrlcenter:motion") === "reduce";
      const size = storage.getItem("ctrlcenter:text-size");
      if (size === "small" || size === "standard" || size === "large") textSize = size;
    } catch {
      // ignore
    }

    // Design / scene / font: the stored per-mode pair, validated against the
    // ids this build knows, else the admin default for the mode.
    const pick = (key: string, valid: readonly string[], dd: string, dl: string | undefined): string => {
      const o = get(key);
      const v = isObj(o) ? (dark ? o.dark : o.light) : null;
      if (typeof v === "string" && (valid === ids.font ? isFont(v, ids) : valid.indexOf(v) >= 0)) return v;
      return dark ? dd : dl || dd;
    };
    // Semantic colors: the stored per-mode set, else the admin default for
    // the mode (light falls back to dark); all four must be hex. A stored
    // "none" is the stylesheet's standard colors, over any default (#395).
    const semOf = (o: unknown): PaintSemantic | null => {
      if (!isObj(o)) return null;
      const out: PaintSemantic = {};
      for (let i = 0; i < SEMANTIC.length; i++) {
        const v = o[SEMANTIC[i]];
        if (!isHex(v)) return null;
        out[SEMANTIC[i]] = v;
      }
      return out;
    };
    const storedStatus = get("ctrlcenter:status");
    const statusRaw = isObj(storedStatus) ? (dark ? storedStatus.dark : storedStatus.light) : null;
    let status: PaintSemantic | null = null;
    if (statusRaw !== "none") {
      status = semOf(statusRaw);
      if (!status) status = semOf(dark ? dt.status : dt.statusLight || dt.status);
    }

    // The wallpaper: the stored per-mode one (a stored src of "" is the
    // visitor's "none", over an admin default), else the admin default.
    const wpOf = (o: unknown): PaintWallpaper | null => {
      if (!isObj(o) || typeof o.src !== "string") return null;
      // This site's own, as ownWallpaperPath has it (lib/theme.ts).
      const src = o.src.replace(/^http:\/\/[^\s/"'()\\]+(?=\/(?:api\/icons|backgrounds)\/)/i, "");
      if (!WALLPAPER_SRC.test(src)) return null;
      return {
        src,
        blur: typeof o.blur === "number" ? o.blur : 0,
        dim: typeof o.dim === "number" ? o.dim : 0,
        fit: typeof o.fit === "string" ? o.fit : "cover",
      };
    };
    const storedWp = get("ctrlcenter:wallpaper");
    const wpRaw = isObj(storedWp) ? (dark ? storedWp.dark : storedWp.light) : null;
    let wallpaper: PaintWallpaper | null = null;
    if (isObj(wpRaw) && wpRaw.src === "") wallpaper = null;
    else {
      wallpaper = wpOf(wpRaw);
      if (!wallpaper) wallpaper = wpOf(dark ? dt.wallpaper : dt.wallpaperLight || dt.wallpaper);
    }
    // How bright it is was measured here, not chosen, so it counts whatever a
    // visitor may choose.
    const tones = get("ctrlcenter:wallpaper-tone", source);
    const tone = wallpaper && isObj(tones) ? tones[wallpaper.src + (wallpaper.fit === "tile" ? " tile" : "")] : null;

    // What the type below falls back to where the mode chose none (#1289):
    // the site's own under a whole theme, which leaves its fonts to the site
    // and isn't given those of a theme that became the default later; else
    // the default as it is. A whole theme stored every other part of the
    // look, "none" included, as useLook's restOf has it (the scene
    // effects aside).
    const chose = (key: string): boolean => {
      const o = get(key);
      const v = isObj(o) ? (dark ? o.dark : o.light) : null;
      return v !== null && v !== undefined;
    };
    const whole = chose("ctrlcenter:design") && chose("ctrlcenter:scene") && tuneRaw && statusRaw && wpRaw;
    const rest: PaintDefaults | NonNullable<PaintDefaults["own"]> = whole && dt.own ? dt.own : dt;

    // The heading font: stored pair, else the admin default (light falls
    // back to dark); none means the body font. The visitor's stored "body"
    // sentinel clears the admin default.
    const headingStored = get("ctrlcenter:heading");
    const headingRaw = isObj(headingStored) ? (dark ? headingStored.dark : headingStored.light) : null;
    let headingFont: string | null = null;
    if (isFont(headingRaw, ids)) headingFont = headingRaw;
    else if (headingRaw !== "body") {
      const dh = dark ? rest.headingFont : rest.headingFontLight || rest.headingFont;
      if (isFont(dh, ids)) headingFont = dh;
    }

    // The type settings (#824): the stored per-mode ones, else the admin
    // default for the mode (light falls back to dark's). A stored "none" is
    // type as the app is drawn, over any default. A number font this build
    // doesn't know is left out.
    const typeOf = (o: unknown): PaintTypography | null => {
      if (!isObj(o)) return null;
      const out: PaintTypography = {};
      if (typeof o.textSize === "string") out.textSize = o.textSize;
      if (typeof o.headingWeight === "string") out.headingWeight = o.headingWeight;
      if (typeof o.headingSpacing === "string") out.headingSpacing = o.headingSpacing;
      if (typeof o.headingCase === "string") out.headingCase = o.headingCase;
      if (isFont(o.numberFont, ids)) out.numberFont = o.numberFont;
      return out;
    };
    const storedType = get("ctrlcenter:typography");
    const typeRaw = isObj(storedType) ? (dark ? storedType.dark : storedType.light) : null;
    let typography: PaintTypography | null = null;
    if (typeRaw !== "none") {
      typography = typeOf(typeRaw);
      if (!typography) typography = typeOf(dark ? rest.typography : rest.typographyLight || rest.typography);
    }

    // The icon styles (#832), the same way: the stored ones for the mode, or
    // the site's, which are for both.
    const storedIcons = get("ctrlcenter:icons");
    const iconsRaw = isObj(storedIcons) ? (dark ? storedIcons.dark : storedIcons.light) : null;
    const icons = iconsRaw === "none" ? null : ((isObj(iconsRaw) ? iconsRaw : rest.icons || null) as PaintIcons | null);

    return {
      dark: dark,
      background: cs ? cs.background : null,
      foreground: cs ? cs.foreground : null,
      accentFrom: accentFrom,
      accentTo: accentTo,
      tune: tune,
      sceneFx: sceneFx,
      reduceMotion: reduceMotion,
      textSize: textSize,
      design: pick("ctrlcenter:design", ids.design, dt.design, dt.designLight),
      scene: pick("ctrlcenter:scene", ids.scene, dt.scene, dt.sceneLight),
      font: pick("ctrlcenter:font", ids.font, rest.font, rest.fontLight),
      headingFont: headingFont,
      density: pick("ctrlcenter:density", ids.density, rest.density || "comfortable", rest.densityLight),
      typography: typography,
      icons: icons,
      status: status,
      wallpaper: wallpaper,
      wallpaperTone: Array.isArray(tone) ? tone : null,
    };
  }

  return {
    hexToRgb: hexToRgb,
    luminance: luminance,
    relativeLuminance: relativeLuminance,
    contrast: contrast,
    blend: blend,
    accentInk: accentInk,
    deepenForLight: deepenForLight,
    inkLift: inkLift,
    computePaint: computePaint,
    apply: apply,
    dropUploaded: dropUploaded,
    readStored: readStored,
  };
}

// The app's instance — the same code the inline script runs.
export const themePaint = makeThemePaint();

// A theme's type settings (#824) for an element rather than the page: a
// preview of a site theme, Site look's sample. The resolver's own tokens for
// them, with each one it would leave off <html> set to what it stands for
// there, so the page's own settings don't reach inside; and the attributes
// that turn a rule on. The element takes the `type-scope` class, which
// restates the text sizes for it (app/globals.css).
const TYPE_STANDARD: Record<string, string> = {
  "--text-size": "1",
  "--heading-weight": "initial",
  "--heading-spacing": "0em",
  "--label-transform": "initial",
  "--label-caps": "initial",
  "--label-size": "1",
  // The numbers in the text's font, whatever the page's are in.
  "--font-numbers": "var(--font-sans)",
};
const TYPE_ATTRS = ["data-numbers", "data-heading-spacing", "data-label-case", "data-text-size"];

export function typeScope(typography: PaintTypography | null | undefined): {
  style: Record<string, string>;
  attrs: Record<string, string>;
} {
  const paint = themePaint.computePaint({
    dark: true,
    background: null,
    foreground: null,
    accentFrom: "#000000",
    accentTo: "#000000",
    typography: typography ?? null,
  });
  const style: Record<string, string> = {};
  for (const name of Object.keys(TYPE_STANDARD)) style[name] = paint.vars[name] ?? TYPE_STANDARD[name];
  const attrs: Record<string, string> = {};
  for (const name of TYPE_ATTRS) {
    const v = paint.attrs[name];
    if (v) attrs[name] = v;
  }
  return { style, attrs };
}

// How a theme draws its icons (#832), for an element rather than the page: a
// preview's icon tile. The resolver's own tokens, with each one it would
// leave off <html> set back, so the page's own style doesn't reach inside.
// The color is a filter, which the preview brings with it (IconTones), in the
// two tones computePaint works out from the preview's own colors.
export function iconScope(icons: PaintIcons | null | undefined): Record<string, string> {
  const { vars } = themePaint.computePaint({
    dark: true,
    background: null,
    foreground: null,
    accentFrom: "#000000",
    accentTo: "#000000",
    icons: icons ?? null,
  });
  return {
    "--icon-shaped": vars["--icon-shaped"] ?? "0",
    "--icon-bare": vars["--icon-bare"] ?? "0",
    "--icon-radius": vars["--icon-radius"] ?? "initial",
    "--icon-mask": vars["--icon-mask"] ?? "none",
    "--icon-scale": vars["--icon-scale"] ?? "1",
  };
}

// The no-flash script for app/layout.tsx: the factory's own source, called in
// the browser against localStorage and the serialized site default. Must stay
// a single expression statement so it fits the nonce'd inline <script>; the
// trailing data attribute lets the smoke run assert the script ran rather than
// died in its catch (a serialization slip would otherwise only show as a flash
// of the wrong theme).
export function inlineThemeScript(serializedDefaults: string, ids: PaintIds): string {
  return (
    "(function(){try{" +
    "var t=(" +
    makeThemePaint.toString() +
    ")();" +
    "var el=document.documentElement;" +
    "var dt=" +
    serializedDefaults +
    ";" +
    "var ids=" +
    JSON.stringify(ids) +
    ";" +
    "var dark=window.matchMedia('(prefers-color-scheme: dark)').matches;" +
    "t.apply(el,t.computePaint(t.readStored(window.localStorage,dt,ids,dark)),ids);" +
    "el.setAttribute('data-theme-boot','1');" +
    "}catch(e){}})();"
  );
}
