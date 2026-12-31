// Type-only: lib/theme.ts must stay free of runtime imports, since the smoke
// run loads it straight into Node (scripts/smoke.mjs).
import type { FontId } from "./fonts";
import type { IconStyle } from "./icon-style";
import type { Typography } from "./typography";

// The built-in default accent gradient (page heading, primary buttons, focus
// rings, background glow), used when neither the admin nor the visitor has
// chosen one.
export const DEFAULT_ACCENT = { from: "#a78bfa", to: "#22d3ee" } as const;

// Designs change the look-and-feel of the shared surface (rounding, blur,
// borders, shadows, background glow) via CSS tokens — see app/globals.css. They
// are independent of the colors, so any design works with any palette. "glass"
// is the default and has no class (the :root tokens).
export type DesignId =
  | "glass"
  | "aero"
  | "flat"
  | "soft"
  | "minimal"
  | "bold"
  | "cyber"
  | "clay"
  | "frost"
  | "outline"
  | "paper"
  | "gradient"
  | "aura"
  | "emboss"
  | "carve"
  | "stripe"
  | "sketch"
  | "console"
  | "poster"
  | "press"
  | "frame"
  | "corners"
  | "bevel"
  | "stack"
  | "leaf"
  | "metal";

// How the Design tab lays them out (#834): in groups, one labelled row each,
// as the palettes, the fonts and the scenes are.
export const DESIGN_GROUPS = [
  { id: "glass", name: "Glass", description: "What's behind a card shows through it" },
  { id: "solid", name: "Solid", description: "A plain fill, told apart by an edge or a shape" },
  { id: "lines", name: "Lines", description: "The outline does the work" },
  { id: "raised", name: "Raised", description: "Light and shadow lift a card, or press it in" },
  { id: "material", name: "Materials", description: "Made of something: paper, print or metal" },
] as const;

export type DesignGroupId = (typeof DESIGN_GROUPS)[number]["id"];

// A group's designs show in this order.
export const DESIGNS: { id: DesignId; group: DesignGroupId; name: string; description: string }[] = [
  { id: "glass", group: "glass", name: "Glass", description: "Frosted and blurred" },
  { id: "aero", group: "glass", name: "Aero", description: "Glossy translucent sheen" },
  { id: "frost", group: "glass", name: "Frost", description: "Heavy frosted glass" },
  { id: "gradient", group: "glass", name: "Gradient", description: "Accent-washed surface" },
  { id: "flat", group: "solid", name: "Flat", description: "Solid surfaces, clean edges" },
  { id: "leaf", group: "solid", name: "Leaf", description: "Two round corners, two square" },
  { id: "stripe", group: "solid", name: "Stripe", description: "Crisp card, accent top bar" },
  { id: "bold", group: "solid", name: "Bold", description: "Sharp, high-contrast" },
  { id: "cyber", group: "solid", name: "Cyber", description: "Neon, techy glow" },
  { id: "console", group: "solid", name: "Console", description: "Terminal panel, accent edge" },
  { id: "minimal", group: "lines", name: "Minimal", description: "Barely-there hairlines" },
  { id: "outline", group: "lines", name: "Outline", description: "Accent-outlined, no fill" },
  { id: "frame", group: "lines", name: "Frame", description: "A certificate's double line" },
  { id: "corners", group: "lines", name: "Corners", description: "A mark in each corner" },
  { id: "sketch", group: "lines", name: "Sketch", description: "Hand-drawn dashed outlines" },
  { id: "soft", group: "raised", name: "Soft", description: "Rounded, softly elevated" },
  { id: "clay", group: "raised", name: "Clay", description: "Chunky, soft-molded" },
  { id: "emboss", group: "raised", name: "Emboss", description: "Soft-raised from the page" },
  { id: "carve", group: "raised", name: "Carve", description: "Recessed, pressed into the page" },
  { id: "aura", group: "raised", name: "Aura", description: "Borderless, haloed in accent glow" },
  { id: "bevel", group: "raised", name: "Bevel", description: "Raised edges, like an old desktop window" },
  { id: "paper", group: "material", name: "Paper", description: "A laid sheet, casting a shadow" },
  { id: "stack", group: "material", name: "Stack", description: "More sheets showing underneath" },
  { id: "press", group: "material", name: "Press", description: "A newspaper's rules, over and under" },
  { id: "poster", group: "material", name: "Poster", description: "Flat ink, halftone, a slipped second color" },
  { id: "metal", group: "material", name: "Metal", description: "Brushed metal with a sheen" },
];

export const DESIGN_ROWS = DESIGN_GROUPS.map((g) => ({ ...g, designs: DESIGNS.filter((d) => d.group === g.id) }));

export const DESIGN_IDS = DESIGNS.map((d) => d.id) as [DesignId, ...DesignId[]];

export const DEFAULT_DESIGN: DesignId = "glass";

export function isDesignId(v: unknown): v is DesignId {
  return typeof v === "string" && (DESIGN_IDS as string[]).includes(v);
}

// Scenes own the background composition + motion + an optional signature
// ornament — the parts a "design" (card surface) doesn't touch. Each is a React
// component bundle (see components/scenes) selected by a `scene-<id>` class on
// <html>; the components read the color CSS vars, so any scene works with any
// palette. "aurora" is the default — the floating accent glow blobs.
// The pre-1.4 "glow", "vortex" and "mesh" scenes were retired (all three were
// soft gradient washes Aurora/Nebula already cover); the 3.0 migration put a
// config still naming one back on the default (#305). "none" is a plain
// surface with no backdrop at all (#327).
export type SceneId =
  | "none"
  | "aurora"
  | "abyss"
  | "nebula"
  | "grid"
  | "starfield"
  | "waves"
  | "rays"
  | "traces"
  | "dots"
  | "horizon"
  | "orbit"
  | "peaks"
  | "rain"
  | "fireflies"
  | "blueprint"
  | "prisms"
  | "petals"
  | "comets"
  | "topography"
  | "snow"
  | "embers"
  | "bokeh"
  | "beams"
  | "bubbles"
  | "glyphs"
  | "vellum"
  | "wash"
  | "graph"
  | "noise";

// `still` marks a scene that never moves (badged "Still" in the pickers; the
// motion controls have nothing to do for it).
export const SCENES: { id: SceneId; name: string; description: string; still?: true }[] = [
  { id: "none", name: "None", description: "A plain surface, no backdrop" },
  { id: "aurora", name: "Aurora", description: "Floating accent glow" },
  { id: "abyss", name: "Abyss", description: "Deep sea — drifting marine snow" },
  { id: "nebula", name: "Nebula", description: "Drifting clouds of accent light" },
  { id: "grid", name: "Grid", description: "Perspective grid to the horizon" },
  { id: "starfield", name: "Starfield", description: "Twinkling stars + a few constellations" },
  { id: "waves", name: "Waves", description: "Layered waves along the base" },
  { id: "rays", name: "Rays", description: "Sweeping beams of accent light" },
  { id: "traces", name: "Traces", description: "Circuit-board traces with signal pulses" },
  { id: "dots", name: "Dots", description: "Drifting halftone dot field" },
  { id: "horizon", name: "Horizon", description: "Retro sun sinking to a glowing horizon" },
  { id: "orbit", name: "Orbit", description: "Orbital rings with wandering planets" },
  { id: "peaks", name: "Peaks", description: "Layered mountain ridgelines in haze", still: true },
  { id: "rain", name: "Rain", description: "Gentle streaks of falling accent rain" },
  { id: "fireflies", name: "Fireflies", description: "Wandering, softly pulsing lights" },
  { id: "blueprint", name: "Blueprint", description: "Drafting-paper grid with construction marks", still: true },
  { id: "prisms", name: "Prisms", description: "Drifting translucent geometric shards" },
  { id: "petals", name: "Petals", description: "Cherry-blossom petals on the breeze" },
  { id: "comets", name: "Comets", description: "Shooting stars with fading trails" },
  { id: "topography", name: "Topography", description: "Nested contour lines, a map's relief", still: true },
  { id: "snow", name: "Snow", description: "Round flakes drifting down on a shared gust" },
  { id: "embers", name: "Embers", description: "Sparks lifting off the base, fading as they climb" },
  { id: "bokeh", name: "Bokeh", description: "Out-of-focus discs of light, drifting" },
  { id: "beams", name: "Beams", description: "Diagonal bars of light sweeping slowly" },
  { id: "bubbles", name: "Bubbles", description: "Rings rising, wobbling and popping" },
  { id: "glyphs", name: "Glyphs", description: "Terminal glyphs raining down, lit by the accent" },
  { id: "vellum", name: "Vellum", description: "A sheet of paper: faint fibers, lit from one corner", still: true },
  { id: "wash", name: "Wash", description: "One soft wash of the accent, thinning into the page", still: true },
  { id: "graph", name: "Graph paper", description: "Fine squared paper, every fifth line heavier", still: true },
  { id: "noise", name: "Noise", description: "An even, fine grain and nothing else", still: true },
];

export const SCENE_IDS = SCENES.map((s) => s.id) as [SceneId, ...SceneId[]];

export const DEFAULT_SCENE: SceneId = "aurora";

export function isSceneId(v: unknown): v is SceneId {
  return typeof v === "string" && (SCENE_IDS as string[]).includes(v);
}

// The four colors that drive the custom-theme CSS variables: page background,
// ink/foreground, and the accent gradient pair.
export type ColorSet = {
  background: string;
  foreground: string;
  accentFrom: string;
  accentTo: string;
};

// Every look (palette, pack, saved theme, active theme) carries a cohesive
// light AND dark color set; the resolved light/dark mode selects which one is
// applied, so toggling mode never breaks a look. Each variant carries its own
// accent pair too, so a look can (and often does) deepen its accent for light.
export type ModeColors = { dark: ColorSet; light: ColorSet };

// Preset full themes for the theme builder — starting points a visitor can
// apply with one tap and then tweak.
export type PresetTheme = { name: string } & ModeColors;

// How the Colors tab lays the palettes out (#835): in groups, one labelled
// row each, since 36 tiles in one grid are too many to look through.
export const PALETTE_GROUPS = [
  { id: "muted", name: "Muted", description: "Grays and quiet colors, at home in an office" },
  { id: "warm", name: "Warm", description: "Earthy ones, embers and grain" },
  { id: "green", name: "Green", description: "Leaf, moss and lime" },
  { id: "blue", name: "Blue", description: "Teal, ice and night" },
  { id: "violet", name: "Violet and pink", description: "From indigo to wine" },
  { id: "bold", name: "Bold", description: "Vivid accents that stand out" },
  { id: "contrast", name: "High contrast", description: "Black and white, with the scene turned down for the most readable text" },
] as const;

export type PaletteGroupId = (typeof PALETTE_GROUPS)[number]["id"];

// `intensity`: what the palette turns the scene down to (the Scene tab's
// Intensity, in percent). At its full strength a scene's glow makes fog of
// black and white, on a phone above all, and the text over it no easier to
// read than any other look's.
export type Palette = PresetTheme & { group: PaletteGroupId; intensity?: number };

// Color-only presets. A group's palettes show in this order. The colors are
// what a saved look is matched by, so a palette's don't change once shipped.
export const BASE_THEMES: Palette[] = [
  {
    name: "Mono",
    group: "muted",
    dark: { background: "#0f0f10", foreground: "#e8e8ea", accentFrom: "#a1a1aa", accentTo: "#71717a" },
    light: { background: "#efeff0", foreground: "#1b1b1d", accentFrom: "#52525b", accentTo: "#71717a" },
  },
  {
    // Warm-gray counterpart to Mono's cool zinc: greige surfaces with muted
    // stone accents — the "no color" choice that still feels warm.
    name: "Stone",
    group: "muted",
    dark: { background: "#131211", foreground: "#e8e6e3", accentFrom: "#a8a29e", accentTo: "#78716c" },
    light: { background: "#f1efec", foreground: "#26231f", accentFrom: "#57534e", accentTo: "#78716c" },
  },
  {
    name: "Crimson",
    group: "bold",
    dark: { background: "#150807", foreground: "#f6e6e4", accentFrom: "#ef4444", accentTo: "#f87171" },
    light: { background: "#f8eceb", foreground: "#2a1110", accentFrom: "#dc2626", accentTo: "#b91c1c" },
  },
  {
    name: "Terracotta",
    group: "warm",
    dark: { background: "#170e0b", foreground: "#f2e6e0", accentFrom: "#e2725b", accentTo: "#d99058" },
    light: { background: "#f6ece6", foreground: "#31201a", accentFrom: "#bc4a2f", accentTo: "#a8642e" },
  },
  {
    name: "Ember",
    group: "warm",
    dark: { background: "#160c06", foreground: "#f6ebe2", accentFrom: "#fb923c", accentTo: "#f97316" },
    light: { background: "#f7eee3", foreground: "#2a1a0e", accentFrom: "#ea580c", accentTo: "#c2410c" },
  },
  {
    name: "Sand",
    group: "warm",
    dark: { background: "#161109", foreground: "#efe6d4", accentFrom: "#d97706", accentTo: "#f59e0b" },
    light: { background: "#f4ecdf", foreground: "#2b2418", accentFrom: "#b45309", accentTo: "#d97706" },
  },
  {
    name: "Harvest",
    group: "warm",
    // Warm parchment and charcoal, with corn-yellow and pumpkin accents.
    // Its colours are its own (#919).
    dark: { background: "#201e1b", foreground: "#eed9a8", accentFrom: "#f5b729", accentTo: "#f7782a" },
    light: { background: "#f8eecb", foreground: "#3d3530", accentFrom: "#c9580f", accentTo: "#a86f1a" },
  },
  {
    name: "Citrus",
    group: "green",
    dark: { background: "#121406", foreground: "#eef0dc", accentFrom: "#a3e635", accentTo: "#facc15" },
    light: { background: "#f4f5e2", foreground: "#23260f", accentFrom: "#65a30d", accentTo: "#ca8a04" },
  },
  {
    name: "Forest",
    group: "green",
    dark: { background: "#0c1410", foreground: "#e7f0e9", accentFrom: "#34d399", accentTo: "#10b981" },
    light: { background: "#eef4ee", foreground: "#14241b", accentFrom: "#059669", accentTo: "#047857" },
  },
  {
    name: "Moss",
    group: "green",
    // Muted grey-green and pale sand, with leaf and sage-teal accents.
    // Its colours are its own (#919).
    // The light ink sits a step deeper than a sand page usually gets, so it
    // clears 4.5:1 on a card's fill (#322).
    dark: { background: "#2a3337", foreground: "#d8cbab", accentFrom: "#a0c476", accentTo: "#78be9b" },
    light: { background: "#efe9d2", foreground: "#45545a", accentFrom: "#849e12", accentTo: "#2f9f7a" },
  },
  {
    name: "Neon Night",
    group: "bold",
    // Near-black and off-white, with acid-green and hot-pink accents.
    // Its colours are its own (#919).
    dark: { background: "#1c1d1f", foreground: "#f3f4ee", accentFrom: "#9cde44", accentTo: "#f3377f" },
    light: { background: "#f1f2ee", foreground: "#24252a", accentFrom: "#5e940c", accentTo: "#dc1f6e" },
  },
  {
    name: "Shoal",
    group: "blue",
    // Deep sea teal and cream, with lagoon-teal and ochre accents.
    // Its colours are its own (#919).
    dark: { background: "#062832", foreground: "#e9e4d6", accentFrom: "#2fa69c", accentTo: "#bd8f12" },
    light: { background: "#faf4e7", foreground: "#0a333d", accentFrom: "#2484c8", accentTo: "#23998f" },
  },
  {
    name: "Aqua",
    group: "blue",
    dark: { background: "#04141a", foreground: "#d6f0f3", accentFrom: "#22d3ee", accentTo: "#38bdf8" },
    light: { background: "#e6f6fa", foreground: "#0a2a32", accentFrom: "#0891b2", accentTo: "#0284c7" },
  },
  {
    name: "Cobalt",
    group: "blue",
    dark: { background: "#06101f", foreground: "#dbe7f5", accentFrom: "#3b82f6", accentTo: "#06b6d4" },
    light: { background: "#e8f0f9", foreground: "#0e2038", accentFrom: "#1d4ed8", accentTo: "#0e7490" },
  },
  {
    name: "Fjord",
    group: "blue",
    // Slate blue-grey and snow, with glacier-blue accents.
    // Its colours are its own (#919).
    dark: { background: "#2b323e", foreground: "#dfe6ee", accentFrom: "#84c6cd", accentTo: "#7a9cc7" },
    light: { background: "#e7edf2", foreground: "#29303d", accentFrom: "#5579a6", accentTo: "#7a9cc7" },
  },
  {
    name: "Midnight",
    group: "blue",
    // Ink-blue night and periwinkle, with cornflower and cyan accents.
    // Its colours are its own (#919).
    dark: { background: "#171929", foreground: "#c6cdf0", accentFrom: "#80a8f3", accentTo: "#36bce0" },
    light: { background: "#e4e5ec", foreground: "#313954", accentFrom: "#3c5ec8", accentTo: "#1593b3" },
  },
  {
    name: "Indigo",
    group: "violet",
    dark: { background: "#0d0f1c", foreground: "#e3e6f5", accentFrom: "#818cf8", accentTo: "#6366f1" },
    light: { background: "#ecedf8", foreground: "#16182c", accentFrom: "#4f46e5", accentTo: "#4338ca" },
  },
  {
    name: "Grape",
    group: "violet",
    dark: { background: "#140d1f", foreground: "#ece6f5", accentFrom: "#a855f7", accentTo: "#7c3aed" },
    light: { background: "#f2ecfb", foreground: "#241634", accentFrom: "#9333ea", accentTo: "#7c3aed" },
  },
  {
    name: "Nightshade",
    group: "violet",
    // Violet-black and white, with lavender and orchid-pink accents.
    // Its colours are its own (#919).
    dark: { background: "#1d1c29", foreground: "#f5f3f4", accentFrom: "#b48bf2", accentTo: "#f67dbb" },
    light: { background: "#f3f0fa", foreground: "#282535", accentFrom: "#9454db", accentTo: "#d9549c" },
  },
  {
    name: "Pastel",
    group: "violet",
    // Soft navy and lilac-white, with pastel mauve and pink accents.
    // Its colours are its own (#919).
    dark: { background: "#1b1c2b", foreground: "#d2d8ef", accentFrom: "#c5a0f2", accentTo: "#efbbdf" },
    light: { background: "#f2f1f8", foreground: "#484b64", accentFrom: "#8236e6", accentTo: "#e173c6" },
  },
  {
    name: "Blush",
    group: "violet",
    // Plum-black and blush-white, with rose and pink accents; its colours are
    // its own (#919).
    dark: { background: "#1a1016", foreground: "#f5e9f0", accentFrom: "#fb7185", accentTo: "#f472b6" },
    light: { background: "#f8eef3", foreground: "#2a121f", accentFrom: "#e11d48", accentTo: "#db2777" },
  },
  // The fifteen of #835. Their colours are their own. Each is held to more
  // than the first twenty-one were (lib/palettes.test.ts): text at 7:1, the
  // accent readable as text, no accent that reads as a status, and further
  // from every other palette than the pair people mixed up (#937).
  {
    // Pencil grey and paper white, with quiet teal accents.
    name: "Pewter",
    group: "muted",
    dark: { background: "#262626", foreground: "#ebebeb", accentFrom: "#78c8c1", accentTo: "#5a9aaa" },
    light: { background: "#fafafa", foreground: "#262626", accentFrom: "#016259", accentTo: "#2b9891" },
  },
  {
    // Blue-grey, with steel-blue accents.
    name: "Steel",
    group: "muted",
    dark: { background: "#0c1d2b", foreground: "#dfe5ec", accentFrom: "#8aafcf", accentTo: "#678899" },
    light: { background: "#e5eef7", foreground: "#1d2a3a", accentFrom: "#34436d", accentTo: "#598dae" },
  },
  {
    // Deep navy and cool white, with powder-blue and brass accents.
    name: "Navy",
    group: "muted",
    dark: { background: "#0c1a3a", foreground: "#e2e8f4", accentFrom: "#9db8e8", accentTo: "#d3bb8a" },
    light: { background: "#f1f5fc", foreground: "#122246", accentFrom: "#17306d", accentTo: "#8a713a" },
  },
  {
    // Grey-green, with soft leaf accents.
    name: "Sage",
    group: "muted",
    dark: { background: "#0f2417", foreground: "#dee8dc", accentFrom: "#7fbc8e", accentTo: "#6ca69f" },
    light: { background: "#e2f3e5", foreground: "#1a2b20", accentFrom: "#25452f", accentTo: "#539181" },
  },
  {
    // Warm grey-brown and greige, with dusty rose and mulberry accents.
    name: "Taupe",
    group: "muted",
    dark: { background: "#251f1b", foreground: "#e9e4dc", accentFrom: "#cb9da0", accentTo: "#cdbb9e" },
    light: { background: "#f3eae4", foreground: "#312622", accentFrom: "#713346", accentTo: "#a0814c" },
  },
  {
    // Wine-dark and near white, with wine-red accents, well short of the red
    // that says down.
    name: "Claret",
    group: "violet",
    dark: { background: "#2c0e16", foreground: "#f1e4e6", accentFrom: "#e1859b", accentTo: "#ac8cad" },
    light: { background: "#f9f3f3", foreground: "#2e1c20", accentFrom: "#73102a", accentTo: "#8b5c79" },
  },
  {
    // Raw-earth brown and pale clay, with fired-clay accents.
    name: "Umber",
    group: "warm",
    dark: { background: "#341f15", foreground: "#f0e2d3", accentFrom: "#db9680", accentTo: "#b48767" },
    light: { background: "#ffe8d9", foreground: "#37231a", accentFrom: "#5c2e0d", accentTo: "#b9724c" },
  },
  {
    // Oxide red-brown and warm cream, with rust and patina-blue accents.
    name: "Rust",
    group: "warm",
    dark: { background: "#260e06", foreground: "#f5e5d3", accentFrom: "#d77c49", accentTo: "#5691a7" },
    light: { background: "#fcebd5", foreground: "#371f19", accentFrom: "#7c291e", accentTo: "#2f6e7a" },
  },
  {
    // Dry-field brown and straw yellow, with grain and crust accents.
    name: "Wheat",
    group: "warm",
    dark: { background: "#282110", foreground: "#f5ecc6", accentFrom: "#dbcf96", accentTo: "#c38e66" },
    light: { background: "#fff2c0", foreground: "#352917", accentFrom: "#6b4018", accentTo: "#bc7932" },
  },
  {
    // Olive green in both, with leaf and brass accents.
    name: "Olive",
    group: "green",
    dark: { background: "#1f2304", foreground: "#e5e7d0", accentFrom: "#9fbc4e", accentTo: "#a39335" },
    light: { background: "#eff1d2", foreground: "#272b17", accentFrom: "#486426", accentTo: "#7e8e41" },
  },
  {
    // Deep sea-green and pale foam, with mint and periwinkle accents.
    name: "Tidepool",
    group: "blue",
    dark: { background: "#082c30", foreground: "#e0efee", accentFrom: "#76d2bb", accentTo: "#8c97e8" },
    light: { background: "#def6f3", foreground: "#103038", accentFrom: "#015b52", accentTo: "#5e5fab" },
  },
  {
    // Aubergine and pale lilac, with blossom-pink and honey accents.
    name: "Fig",
    group: "violet",
    dark: { background: "#29172f", foreground: "#efe4ee", accentFrom: "#e19ba3", accentTo: "#cfab72" },
    light: { background: "#f6eaf6", foreground: "#3a2842", accentFrom: "#63357e", accentTo: "#976323" },
  },
  {
    // Saturated evening blue, with lamp-yellow accents; sky blue by day.
    name: "Lantern",
    group: "bold",
    dark: { background: "#0b1f5c", foreground: "#e9f3fb", accentFrom: "#ebda73", accentTo: "#40b7c4" },
    light: { background: "#dbefff", foreground: "#0a224a", accentFrom: "#0e49bc", accentTo: "#a17907" },
  },
  {
    // Black and white only: text at 16:1 and more on a card.
    name: "Ink",
    group: "contrast",
    intensity: 30,
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#ffffff", accentTo: "#bebebe" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#000000", accentTo: "#555555" },
  },
  {
    // Black and white, with lemon and cyan on black, ultramarine and purple
    // on white.
    name: "Beacon",
    group: "contrast",
    intensity: 30,
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#fffa45", accentTo: "#45e8e8" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#0e03b9", accentTo: "#79028e" },
  },
];

// Each group with its palettes in registry order.
export const PALETTE_ROWS = PALETTE_GROUPS.map((g) => ({
  ...g,
  palettes: BASE_THEMES.filter((p) => p.group === g.id),
}));

// A wallpaper (#333): an image behind the scene, per mode. `src` is an
// https:// (or http://) URL or a same-origin path such as an upload's
// /api/icons/<name>; blur in px, dim as a percent toward the page color, and
// how the image fits the viewport.
export type WallpaperFit = "cover" | "contain" | "tile";

export const WALLPAPER_FITS: { id: WallpaperFit; name: string }[] = [
  { id: "cover", name: "Fill" },
  { id: "contain", name: "Fit" },
  { id: "tile", name: "Tile" },
];

export const WALLPAPER_FIT_IDS = WALLPAPER_FITS.map((f) => f.id) as [WallpaperFit, ...WallpaperFit[]];

export type Wallpaper = { src: string; blur: number; dim: number; fit: WallpaperFit };

export const MAX_WALLPAPER_BLUR = 40;
export const MAX_WALLPAPER_SRC = 2048;

// A usable wallpaper source: an https URL or a same-origin path (not
// protocol-relative), with no whitespace or control characters, so it can be
// quoted into a CSS url() safely. Not http, which the page's content policy
// (lib/csp.ts) never lets load: one was taken and nothing appeared (#1292).
const WALLPAPER_SRC = /^(https:\/\/[^\s\x00-\x1f"'()\\]+|\/(?!\/)[^\s\x00-\x1f"'()\\]*)$/;
export function isWallpaperSrc(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length > 0 &&
    v.length <= MAX_WALLPAPER_SRC &&
    WALLPAPER_SRC.test(v)
  );
}

// One of this site's own pictures by its whole address, as its path. Over
// plain http, as on a home network, it did load, and one kept so still does
// (#1292). Told by its path, as no address of the site's is known here: on
// any other site it never loaded.
const OWN_WALLPAPER = /^http:\/\/[^\s/"'()\\]+(?=\/(?:api\/icons|backgrounds)\/)/i;
export const ownWallpaperPath = (src: string): string => src.replace(OWN_WALLPAPER, "");

// A wallpaper that's one of this site's own pictures, an upload or a bundled
// pattern, else null: what a picture of a theme shows without asking anywhere
// else for it (#1480).
const HERE = /^\/(?:api\/icons|backgrounds)\//;
export const siteWallpaper = (w: Wallpaper | null | undefined): Wallpaper | null => (w && HERE.test(w.src) ? w : null);

// Both, as the pattern of what a wallpaper's `src` is written as.
export const WALLPAPER_SRC_PATTERN = `${WALLPAPER_SRC.source}|${OWN_WALLPAPER.source}`;

export function sanitizeWallpaper(input: unknown): Wallpaper | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const src = typeof raw.src === "string" ? ownWallpaperPath(raw.src) : raw.src;
  if (!isWallpaperSrc(src)) return null;
  const num = (v: unknown, max: number, dflt: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : dflt;
  const fit = (WALLPAPER_FIT_IDS as string[]).includes(raw.fit as string) ? (raw.fit as WallpaperFit) : "cover";
  return { src, blur: num(raw.blur, MAX_WALLPAPER_BLUR, 0), dim: num(raw.dim, 100, 0), fit };
}

export function wallpaperEqual(a: Wallpaper | null | undefined, b: Wallpaper | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.src === b.src && a.blur === b.blur && a.dim === b.dim && a.fit === b.fit;
}

// The bundled backgrounds (#348): small SVG patterns shipped under
// public/backgrounds/, offered as a "Bundled" row wherever a wallpaper is
// chosen. Each is a plain same-origin path, so it passes isWallpaperSrc and
// goes through the resolver, themes, share codes and config like any other
// wallpaper; `fit` is how the pattern was drawn to be shown. The paths are
// API: a visitor's theme or a config may name one, so retiring a file needs
// a migration step, not a delete. Neutral grey at low opacity, so each reads
// on both light and dark surfaces.
export type BundledBackground = {
  id: string;
  name: string;
  description: string;
  src: string;
  fit: WallpaperFit;
};

export const BUNDLED_BACKGROUNDS: BundledBackground[] = [
  { id: "linen", name: "Linen", description: "Fine woven threads", src: "/backgrounds/linen.svg", fit: "tile" },
  { id: "hatch", name: "Hatch", description: "Fine diagonal hairlines", src: "/backgrounds/hatch.svg", fit: "tile" },
  { id: "honeycomb", name: "Honeycomb", description: "A hex lattice", src: "/backgrounds/honeycomb.svg", fit: "tile" },
  { id: "grain", name: "Grain", description: "Soft film grain", src: "/backgrounds/grain.svg", fit: "tile" },
  { id: "vignette", name: "Vignette", description: "Corners darken softly", src: "/backgrounds/vignette.svg", fit: "cover" },
];

// The fit to keep when the wallpaper's source moves from a bundled background
// to a typed address or an upload. Picking a pattern sets the fit it was
// drawn for without the user touching the Fit chips, and a photo should not
// inherit a pattern's tiling, so that imposed fit goes back to the default;
// a fit the user chose since survives, as does one on any other wallpaper.
export function fitAfterLeavingBundled(current: Wallpaper | null): WallpaperFit {
  if (!current) return "cover";
  const bundled = BUNDLED_BACKGROUNDS.find((b) => b.src === current.src);
  return bundled && current.fit === bundled.fit ? "cover" : current.fit;
}

// Semantic colors (#331): up, down, warning and info, as a theme's own per
// mode. Absent, the stylesheet's defaults apply (pale on dark, deep on light).
export type SemanticKey = "up" | "down" | "warning" | "info";

export type SemanticColors = Record<SemanticKey, string>;

export const SEMANTIC_FIELDS: { key: SemanticKey; label: string; description: string }[] = [
  { key: "up", label: "Up", description: "Online, success, recovered" },
  { key: "down", label: "Down", description: "Offline, errors, danger buttons" },
  { key: "warning", label: "Warning", description: "Certificates near expiry, cautions" },
  { key: "info", label: "Info", description: "Maintenance, notices" },
];

export const SEMANTIC_KEYS = SEMANTIC_FIELDS.map((f) => f.key) as [SemanticKey, ...SemanticKey[]];

// The stylesheet's defaults per mode (app/globals.css), for the pickers.
export const DEFAULT_SEMANTIC: Record<"dark" | "light", SemanticColors> = {
  dark: { up: "#00d294", down: "#ff6568", warning: "#fcbb00", info: "#00bcfe" },
  light: { up: "#007956", down: "#bf000f", warning: "#953d00", info: "#0069a4" },
};

// The same four for eyes that tell red from green, or blue from yellow, poorly
// (#833): blue, orange-red, yellow and pink on dark, and their deep likes on
// light. Picked by simulating each kind of color vision and keeping the
// closest two as far apart as these hues go: over twice as far as the standard
// ones, whose light red and amber are all but one color to some
// (lib/status-style.test.ts).
export const SAFE_SEMANTIC: Record<"dark" | "light", SemanticColors> = {
  dark: { up: "#5b96fa", down: "#ed7059", warning: "#fae58e", info: "#eea7d3" },
  light: { up: "#0e509d", down: "#8a0509", warning: "#805b08", info: "#3d1b52" },
};

const HEX6 = /^#[0-9a-fA-F]{6}$/;

// Validate a stored/imported set: all four #rrggbb colors, or null.
export function sanitizeSemantic(input: unknown): SemanticColors | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const out = {} as SemanticColors;
  for (const k of SEMANTIC_KEYS) {
    const v = raw[k];
    if (typeof v !== "string" || !HEX6.test(v)) return null;
    out[k] = v;
  }
  return out;
}

export function semanticEqual(a: SemanticColors | null | undefined, b: SemanticColors | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return SEMANTIC_KEYS.every((k) => a[k].toLowerCase() === b[k].toLowerCase());
}
// Whether a mode shows its statuses alike in two looks. A theme that names the
// mode's standard colors shows what one that names none does: a site theme
// writes them out for light where only dark has its own (lib/prefs.ts).
export function statusAlike(a: SemanticColors | null | undefined, b: SemanticColors | null | undefined, mode: "dark" | "light"): boolean {
  const standard = DEFAULT_SEMANTIC[mode];
  return semanticEqual(a ?? standard, b ?? standard);
}

// Density (#330): how much air the layout has. Tailwind derives every spacing
// utility (paddings, gaps, the icon boxes) from one --spacing token, so the
// resolver scales that token by the factor on <html> and text stays its size.
export type Density = "compact" | "comfortable" | "spacious";

export const DENSITIES: { id: Density; name: string; factor: number; description: string }[] = [
  { id: "compact", name: "Compact", factor: 0.85, description: "Tighter paddings and gaps" },
  { id: "comfortable", name: "Comfortable", factor: 1, description: "As designed" },
  { id: "spacious", name: "Spacious", factor: 1.15, description: "More air around everything" },
];

export const DENSITY_IDS = DENSITIES.map((d) => d.id) as [Density, ...Density[]];

export const DEFAULT_DENSITY: Density = "comfortable";

export function isDensity(v: unknown): v is Density {
  return typeof v === "string" && (DENSITY_IDS as string[]).includes(v);
}

// Scene effects (#327): how strongly the backdrop shows (intensity, a percent
// of its full opacity) and how much it moves — "normal" as designed, "calm"
// at half speed, "off" a still frame. Chosen per mode alongside the scene,
// saved with a theme and promotable, like the tune. The visitor's own Reduce
// motion switch (Preferences) overrides the motion to "off" everywhere.
export type MotionLevel = "normal" | "calm" | "off";

export const MOTION_LEVELS: { id: MotionLevel; name: string; description: string }[] = [
  { id: "normal", name: "Full", description: "As the scene is designed" },
  { id: "calm", name: "Calm", description: "Half speed, half the work" },
  { id: "off", name: "Still", description: "A single frame, no movement" },
];

export const MOTION_IDS = MOTION_LEVELS.map((m) => m.id) as [MotionLevel, ...MotionLevel[]];

export function isMotionLevel(v: unknown): v is MotionLevel {
  return typeof v === "string" && (MOTION_IDS as string[]).includes(v);
}

export type SceneFx = { intensity: number; motion: MotionLevel };

export const DEFAULT_SCENE_FX: SceneFx = { intensity: 100, motion: "normal" };

export function isDefaultSceneFx(fx: SceneFx | null | undefined): boolean {
  return !fx || (fx.intensity === 100 && fx.motion === "normal");
}

// Validate stored/imported scene effects, or null. A partial object keeps the
// defaults for what it lacks.
export function sanitizeSceneFx(input: unknown): SceneFx | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const out = { ...DEFAULT_SCENE_FX };
  let any = false;
  if (typeof raw.intensity === "number" && Number.isFinite(raw.intensity)) {
    out.intensity = Math.min(100, Math.max(0, Math.round(raw.intensity)));
    any = true;
  }
  if (isMotionLevel(raw.motion)) {
    out.motion = raw.motion;
    any = true;
  }
  return any ? out : null;
}

// Fine-tuning over a design (#326): each knob scales one of the design's
// surface tokens — radius, border weight, blur, shadow depth, fill (card
// opacity) and the scene glow — as a percentage of the design's own value, so
// 100 everywhere is the design untouched and any design stays the recipe. The
// resolver paints them as `--tune-*` multipliers (lib/theme-paint.ts) that the
// design tokens in app/globals.css multiply in. Chosen per mode, saved with a
// theme, promotable to the site default, and a pack may ship one.
export type TuneKey = "radius" | "border" | "blur" | "shadow" | "fill" | "glow";

export type Tune = Record<TuneKey, number>;

export const TUNE_FIELDS: { key: TuneKey; label: string; description: string; max: number }[] = [
  { key: "radius", label: "Corner radius", description: "How rounded cards and buttons are", max: 200 },
  { key: "border", label: "Border weight", description: "The card edge's thickness", max: 300 },
  { key: "blur", label: "Blur", description: "How much the backdrop blurs through a card", max: 200 },
  { key: "shadow", label: "Shadow depth", description: "The weight of card shadows and glows", max: 200 },
  { key: "fill", label: "Card opacity", description: "How much of the backdrop shows through a card: clear glass at 0%, the design's own at 100%, a solid card by 300%", max: 300 },
  { key: "glow", label: "Scene glow", description: "How strongly the backdrop glows: off, the design's own, or up to three times as strong", max: 300 },
];

export const TUNE_KEYS = TUNE_FIELDS.map((f) => f.key) as [TuneKey, ...TuneKey[]];

export const DEFAULT_TUNE: Tune = { radius: 100, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 };

export function isDefaultTune(t: Tune | null | undefined): boolean {
  return !t || TUNE_KEYS.every((k) => t[k] === 100);
}

// Validate a stored/imported tune: every knob a finite integer within its
// range, or null. Tolerates a partial object by filling the rest with 100.
export function sanitizeTune(input: unknown): Tune | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const out = { ...DEFAULT_TUNE };
  let any = false;
  for (const f of TUNE_FIELDS) {
    const v = raw[f.key];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    out[f.key] = Math.min(f.max, Math.max(0, Math.round(v)));
    any = true;
  }
  return any ? out : null;
}

// Equality for the builder's active-state checks (#328): hex compares
// case-insensitively, and an absent tune or scene effects equals the default.
export function colorSetsEqual(a: ColorSet, b: ColorSet): boolean {
  const k = (c: ColorSet) =>
    [c.background, c.foreground, c.accentFrom, c.accentTo].map((h) => h.toLowerCase()).join("|");
  return k(a) === k(b);
}

export function tunesEqual(a: Tune | null | undefined, b: Tune | null | undefined): boolean {
  if (isDefaultTune(a) || isDefaultTune(b)) return isDefaultTune(a) && isDefaultTune(b);
  return TUNE_KEYS.every((k) => (a as Tune)[k] === (b as Tune)[k]);
}

export function sceneFxEqual(a: SceneFx | null | undefined, b: SceneFx | null | undefined): boolean {
  if (isDefaultSceneFx(a) || isDefaultSceneFx(b)) return isDefaultSceneFx(a) && isDefaultSceneFx(b);
  return (a as SceneFx).intensity === (b as SceneFx).intensity && (a as SceneFx).motion === (b as SceneFx).motion;
}

// A "Theme" is a curated, art-directed look applied in one tap: a palette
// bundled with the design (card surface) and scene (backdrop) composed to go
// with it, tailored for both light and dark, and optionally a tune over the
// design. Applying one sets all of it at once (a pack without a tune resets
// the tune); the visitor can still tweak each part afterward. (Surfaced as "Themes"
// in the builder, alongside the visitor's saved CustomThemes.)
// A pack may also carry a body font and a heading font (#330), and how its
// type is set (#824); without them the visitor's (or the site default's)
// stay as they are. Each has a light mode's of its own (#1265); absent,
// light follows dark.
export type ThemePack = {
  name: string;
  design: DesignId;
  scene: SceneId;
  // A light-mode design and scene of its own (#334); absent = the same as
  // dark, as every built-in has.
  designLight?: DesignId;
  sceneLight?: SceneId;
  tune?: Tune;
  font?: FontId;
  fontLight?: FontId;
  headingFont?: FontId;
  headingFontLight?: FontId;
  typography?: Typography;
  typographyLight?: Typography;
  // How much air its layout has (#1297), in both modes; absent = the
  // site's own, or the visitor's.
  density?: Density;
  // How it draws icons (#832), in both modes; absent = the site's own.
  icons?: IconStyle;
  // Its own semantic colors per mode (#331); absent = the stylesheet's.
  status?: SemanticColors;
  statusLight?: SemanticColors;
  // A wallpaper per mode (#333); absent = none.
  wallpaper?: Wallpaper;
  wallpaperLight?: Wallpaper;
  // On a resolved gallery pack: the built-in it stands for, if any (#334);
  // the builder badges the stock one by it whatever it's called now.
  builtin?: string;
  // On a resolved gallery pack: its entry's key (#395), stable across a
  // rename — what a board pin, the day/night schedule and a visitor's
  // "themes only" choice refer to. A pack without one (the shipped list) is
  // keyed by its name, as a built-in's entry is.
  key?: string;
} & ModeColors;

// The stable reference to a pack (#395): its gallery key, else its name.
export function packKey(pack: ThemePack): string {
  return pack.key ?? pack.name;
}

// The built-in themes an update gave another card and icons, and the card
// they had before (#1381). A site that has one as its default, and someone
// who had put one on, keep the look they had, which is still known as that
// theme's by this.
const CARD_BEFORE: Readonly<Record<string, DesignId>> = { Observatory: "minimal", Bloom: "aero", Halftone: "paper" };

export type EarlierPack = ThemePack & { earlier: true };
export function packBefore(pack: ThemePack): EarlierPack | undefined {
  const design = CARD_BEFORE[pack.builtin ?? pack.name];
  return design && design !== pack.design ? { ...pack, design, icons: undefined, earlier: true } : undefined;
}

// Whether that card is the one the theme has: not where the admin gave it
// another since.
export const isRenewed = (pack: ThemePack): boolean =>
  packBefore(pack) !== undefined && pack.design === THEME_PACKS.find((p) => p.name === (pack.builtin ?? pack.name))?.design;

// Whether a look that doesn't say which theme it was put on from (3.8 kept no
// such record) had this one as it was then: always, short of its new card.
export const hadBefore = (pack: ThemePack, design: DesignId | null, dark: boolean) => packBefore(pack) !== undefined && design !== packDesign(pack, dark);

// What the update gave it, in words.
export const newParts = (pack: ThemePack) => (pack.icons ? "new cards and icons" : "new cards");

// That look by name, for a site or someone still wearing it, where it's
// neither the theme as it is nor changed by anyone.
export const asBefore = (name: string) => `${name} as it was before 3.9`;
export const AS_BEFORE = "As it was before 3.9";
// And with something said after it, a palette's colors or changes, which read as
// the theme's own as it is now (#1371).
export const fromBefore = (name: string) => `${name} from before 3.9`;
// In the few words a tile's tag has for what the site uses its theme as:
// the tile shows the theme as it is now.
export const roleBefore = (role: string) => `${role} (earlier look)`;

// The one theme whose colors a mode has, where they aren't a palette's, which
// goes on any theme. It's all that tells which theme a look was put on from
// before that was kept with it (3.8).
export function packByColors(packs: readonly ThemePack[], colors: ColorSet, mode: "dark" | "light"): ThemePack | undefined {
  if (BASE_THEMES.some((p) => colorSetsEqual(colors, p[mode]))) return undefined;
  const by = packs.filter((p) => colorSetsEqual(colors, p[mode]));
  return by.length === 1 ? by[0] : undefined;
}

// The pack a stored reference names (#395): by key first, so a renamed pack
// is still found; then by name, for a config or a browser choice from
// before keys were stored (3.0.x referenced packs by name).
export function packByRef(packs: readonly ThemePack[], ref: string | null | undefined): ThemePack | undefined {
  if (!ref) return undefined;
  return packs.find((p) => packKey(p) === ref) ?? packs.find((p) => p.name === ref);
}

// What visitors may change about the theme (#335): everything, the gallery's
// themes and the light/dark mode only, or nothing (the site theme is final:
// kiosks, wall tablets, shared screens). Signed-in admins are never limited.
export type VisitorTheming = "all" | "packs" | "none";

export const VISITOR_THEMING: { id: VisitorTheming; name: string; description: string }[] = [
  { id: "all", name: "Everything", description: "The whole theme builder: themes, colors, design, scene, fonts." },
  { id: "packs", name: "Themes only", description: "Pick from the site's themes and the light/dark mode. A theme or a density of their own waits until this is Everything again." },
  { id: "none", name: "Nothing", description: "The site theme is final — for kiosks and shared screens." },
];

export const VISITOR_THEMING_IDS = VISITOR_THEMING.map((v) => v.id) as [VisitorTheming, ...VisitorTheming[]];

// The pack's design and scene for a mode (#334).
export function packDesign(pack: ThemePack, dark: boolean): DesignId {
  return dark ? pack.design : pack.designLight ?? pack.design;
}
export function packScene(pack: ThemePack, dark: boolean): SceneId {
  return dark ? pack.scene : pack.sceneLight ?? pack.scene;
}
// Its wallpaper for a mode: light's own, else dark's.
export function packWallpaper(pack: ThemePack, dark: boolean): Wallpaper | null {
  return (dark ? pack.wallpaper : pack.wallpaperLight ?? pack.wallpaper) ?? null;
}
// The pack's fonts and type settings for a mode (#1265, #824): light's own,
// else dark's; undefined where the pack carries none, and the visitor's or
// the site's stay.
export function packFont(pack: ThemePack, dark: boolean): FontId | undefined {
  return dark ? pack.font : pack.fontLight ?? pack.font;
}
export function packHeadingFont(pack: ThemePack, dark: boolean): FontId | undefined {
  return dark ? pack.headingFont : pack.headingFontLight ?? pack.headingFont;
}
export function packTypography(pack: ThemePack, dark: boolean): Typography | undefined {
  return dark ? pack.typography : pack.typographyLight ?? pack.typography;
}
// The light accent a site theme stores for a pack (#725): the pack's own,
// where it differs from the dark one; else none, and light follows dark.
// Setup, Site look and the theme schedule apply a pack by this one rule.
export function packLightAccents(pack: ThemePack): { accentFromLight?: string; accentToLight?: string } {
  return {
    accentFromLight: pack.light.accentFrom === pack.dark.accentFrom ? undefined : pack.light.accentFrom,
    accentToLight: pack.light.accentTo === pack.dark.accentTo ? undefined : pack.light.accentTo,
  };
}

// The built-in theme that mirrors the app's stock appearance (first in the list,
// badged in the builder).
export const DEFAULT_THEME_NAME = "Default";

// A palette's colors, for a theme built on one (#826): the two stay the same,
// and the Colors tab marks the palette while the theme is worn.
const paletteColors = (name: string): ModeColors => {
  const p = BASE_THEMES.find((b) => b.name === name)!;
  return { dark: p.dark, light: p.light };
};

// A theme started from nothing (#1390): Mono's grays, Soft cards and no
// scene, alike in dark and light, and nothing else of its own, so its fonts
// and icons are the site's, with no density, type settings or tune. New
// theme starts from it, in My account and in Admin → Themes. Soft, plain
// and raised off the page, hides no scene: on Flat, which hides one that
// glows, the first scene picked showed nothing (its try-out).
export function blankTheme(name: string): ThemePack {
  const { dark, light } = paletteColors("Mono");
  return { name, design: "soft", scene: "none", dark: { ...dark }, light: { ...light } };
}

export const THEME_PACKS: ThemePack[] = [
  {
    // The app's out-of-box look: Glass surface, Aurora scene, the default
    // colors. Listed first and badged "Default" — applying it restores the
    // stock appearance. Kept in sync with the :root / .theme-light CSS defaults
    // and DEFAULT_ACCENT above.
    name: "Default",
    design: "glass",
    scene: "aurora",
    dark: { background: "#06070d", foreground: "#f4f4f6", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
    light: { background: "#eceef3", foreground: "#181b24", accentFrom: "#a78bfa", accentTo: "#22d3ee" },
  },
  {
    // Deepest ocean trench, built on the Abyss scene. Dark = the trench;
    // light = sunlit shallows.
    name: "Mariana",
    design: "glass",
    scene: "abyss",
    dark: { background: "#02060a", foreground: "#c7d6db", accentFrom: "#5fe3d6", accentTo: "#2f8f9d" },
    light: { background: "#e7f4f5", foreground: "#0c3a40", accentFrom: "#0e9aa7", accentTo: "#2f8f9d" },
  },
  {
    // Synthwave magenta/cyan on the Grid scene, paired with the Cyber design.
    name: "Outrun",
    design: "cyber",
    scene: "grid",
    dark: { background: "#0c0716", foreground: "#f3e9f6", accentFrom: "#ff4dd6", accentTo: "#22d3ee" },
    light: { background: "#f4eefb", foreground: "#241430", accentFrom: "#d6219a", accentTo: "#0ea5c4" },
  },
  {
    // Deep indigo night sky on the Starfield scene, each card between the
    // corner marks of an eyepiece (Corners, #1381), its icons in the accent
    // with nothing behind them.
    name: "Observatory",
    design: "corners",
    scene: "starfield",
    icons: { color: "accent", shape: "none" },
    dark: { background: "#05070f", foreground: "#dfe4f2", accentFrom: "#7aa2ff", accentTo: "#a78bfa" },
    light: { background: "#eef1f8", foreground: "#161a2b", accentFrom: "#4f6bd6", accentTo: "#7c5cf0" },
  },
  {
    // Calm teal/aqua tides on the Waves scene with a soft surface.
    name: "Tide",
    design: "soft",
    scene: "waves",
    dark: { background: "#04110f", foreground: "#dceee9", accentFrom: "#2dd4bf", accentTo: "#38bdf8" },
    light: { background: "#e8f5f1", foreground: "#0d2a26", accentFrom: "#0d9488", accentTo: "#0284c7" },
  },
  {
    // Soft rose→violet bloom under drifting cherry-blossom Petals, on cards cut
    // as petals are (Leaf, #1381), each icon on a round of the accent. Designed
    // light-first: a warm pale-pink wash that reads as a bright, airy theme,
    // with a complementary plum dark.
    name: "Bloom",
    design: "leaf",
    scene: "petals",
    icons: { shape: "circle" },
    light: { background: "#faedf4", foreground: "#3a172e", accentFrom: "#db2777", accentTo: "#7c3aed" },
    dark: { background: "#170e1b", foreground: "#f4e9f2", accentFrom: "#f472b6", accentTo: "#a78bfa" },
  },
  {
    // Teal-to-lime over the sweeping Rays scene, chunky Clay surface.
    name: "Lagoon",
    design: "clay",
    scene: "rays",
    dark: { background: "#0a1416", foreground: "#dff0ee", accentFrom: "#2dd4bf", accentTo: "#a3e635" },
    light: { background: "#e9f6f2", foreground: "#0c2622", accentFrom: "#0d9488", accentTo: "#65a30d" },
  },
  {
    // Terminal green over the motherboard Traces scene with a Bold surface.
    name: "Circuit",
    design: "bold",
    scene: "traces",
    dark: { background: "#020806", foreground: "#d7f7e4", accentFrom: "#34d399", accentTo: "#22d3ee" },
    light: { background: "#e9f7ef", foreground: "#06231a", accentFrom: "#059669", accentTo: "#0891b2" },
  },
  {
    // Icy blue over hazy mountain ridgelines with the heavy Frost surface.
    name: "Frostbite",
    design: "frost",
    scene: "peaks",
    dark: { background: "#050a12", foreground: "#d6e6f2", accentFrom: "#7dd3fc", accentTo: "#38bdf8" },
    light: { background: "#eef5fb", foreground: "#0f2230", accentFrom: "#0284c7", accentTo: "#0369a1" },
  },
  {
    // Printed-ink monochrome: a screen-printed Poster card (#1381) over a
    // drifting Dots halftone, its icons in the one ink too.
    name: "Halftone",
    design: "poster",
    scene: "dots",
    icons: { color: "mono" },
    dark: { background: "#111113", foreground: "#ececec", accentFrom: "#d6d3d1", accentTo: "#a8a29e" },
    light: { background: "#f4f4f2", foreground: "#1c1c1a", accentFrom: "#57534e", accentTo: "#292524" },
  },
  {
    // Violet event horizon: the Outline surface around orbital line-art.
    name: "Singularity",
    design: "outline",
    scene: "orbit",
    dark: { background: "#0a0612", foreground: "#ece6f7", accentFrom: "#c084fc", accentTo: "#a855f7" },
    light: { background: "#f1ecfa", foreground: "#1d1430", accentFrom: "#9333ea", accentTo: "#7e22ce" },
  },
  {
    // Sunrise warmth on the retro Horizon sun with the Gradient surface.
    // Designed light-first — a soft peach wash, with a warm ember dark.
    name: "Daybreak",
    design: "gradient",
    scene: "horizon",
    light: { background: "#fdeee6", foreground: "#3a1d12", accentFrom: "#fb923c", accentTo: "#f43f5e" },
    dark: { background: "#160d0a", foreground: "#f5e7e0", accentFrom: "#fb923c", accentTo: "#fb7185" },
  },
  // The 3.0 theming bundle's showcase packs (#348), appended so a gallery
  // materialised before them keeps its order.
  {
    // Firelight: amber to ember over rising sparks, with the soft-raised
    // Emboss surface.
    name: "Hearth",
    design: "emboss",
    scene: "embers",
    dark: { background: "#170d08", foreground: "#f6ebe2", accentFrom: "#f59e0b", accentTo: "#ea580c" },
    light: { background: "#f8efe6", foreground: "#2b1a10", accentFrom: "#c2410c", accentTo: "#b45309" },
  },
  {
    // Frost and pine under falling snow, pressed into the page by Carve.
    name: "Alpine",
    design: "carve",
    scene: "snow",
    dark: { background: "#07120f", foreground: "#e3efe9", accentFrom: "#a5f3fc", accentTo: "#4ade80" },
    light: { background: "#eef5f1", foreground: "#10281f", accentFrom: "#0f766e", accentTo: "#166534" },
  },
  {
    // A studio's paper and graphite with ochre and vermilion: hand-drawn
    // Sketch outlines over still contour lines, on the bundled Linen
    // background in both modes — the first built-in with a wallpaper.
    name: "Atelier",
    design: "sketch",
    scene: "topography",
    wallpaper: { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "tile" },
    wallpaperLight: { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "tile" },
    dark: { background: "#171512", foreground: "#ebe5d8", accentFrom: "#e8b04b", accentTo: "#d9674f" },
    light: { background: "#f4efe4", foreground: "#2a2521", accentFrom: "#b7791f", accentTo: "#b4473a" },
  },
  {
    // Green-on-black phosphor: the Console panel over glyph rain, set in
    // JetBrains Mono.
    name: "Terminal",
    design: "console",
    scene: "glyphs",
    font: "jetbrains",
    dark: { background: "#030805", foreground: "#c8f5d0", accentFrom: "#22c55e", accentTo: "#4ade80" },
    light: { background: "#e9f5ec", foreground: "#0b2a16", accentFrom: "#15803d", accentTo: "#166534" },
  },
  // Three looks for an office (#826), after the rest and never the default.
  // Each is made for light first, with a dark side: a muted palette of #835
  // on a solid card, over a still sheet of #836, in a plain face of #823.
  // Each is compact, as a page of work is. None carries a tune, so its tile
  // shows the card it gives.
  {
    // A ledger's squared paper: pencil grey and white with quiet teal, Flat
    // cards over Graph paper, in IBM Plex Sans, whose figures keep their
    // columns.
    name: "Ledger",
    design: "flat",
    scene: "graph",
    font: "plex",
    density: "compact",
    ...paletteColors("Pewter"),
  },
  {
    // Headed paper: navy on cool white, a rule across the top of each card
    // (Stripe) on a sheet of Vellum, with headings in Source Serif 4 over
    // Source Sans 3. The Navy palette's surfaces, in blues alone: its brass
    // met the navy in a muddy grey halfway across a gradient.
    name: "Letterhead",
    design: "stripe",
    scene: "vellum",
    font: "sourcesans",
    headingFont: "sourceserif",
    density: "compact",
    dark: { ...paletteColors("Navy").dark, accentTo: "#c3cff0" },
    light: { ...paletteColors("Navy").light, accentTo: "#3f66ab" },
  },
  {
    // A brown paper envelope: warm greige with mulberry, Flat cards on an
    // even grain (Noise), in Inter.
    name: "Envelope",
    design: "flat",
    scene: "noise",
    font: "inter",
    density: "compact",
    ...paletteColors("Taupe"),
  },
];

// The admin's theme gallery (#334): the `themes:` list in config.yaml. Each
// entry either stands for a built-in pack (`builtin` names it; a `key` that
// is a built-in's name, or a key-less entry named like one, means the same
// for files from before 3.0) or is a pack of the admin's own. An entry can
// hide its pack from visitors, and the list's order is the gallery's. The
// key is what boards, the schedule and visitors' choices reference (#395),
// so the resolved pack carries it.
//
// A built-in entry with no pack fields is the built-in as shipped (so it can
// be hidden or reordered while later versions' tweaks to it still show).
// One that carries any field other than `name` is an edited copy: its own
// optional parts (tune, fonts, density, icons, status, wallpaper) apply, so clearing
// one sticks, and only the required parts fall back to the built-in when
// missing. A rename alone keeps everything else as shipped.
export type ThemeEntry = Partial<ThemePack> & {
  key?: string;
  builtin?: string;
  hidden?: boolean;
};

// Kept for the 3.0 pre-release name.
export type ThemePackOverride = ThemeEntry;

// The pack fields an entry may carry, in the order they're written.
export const PACK_FIELDS = [
  "name",
  "design",
  "scene",
  "designLight",
  "sceneLight",
  "tune",
  "font",
  "fontLight",
  "headingFont",
  "headingFontLight",
  "typography",
  "typographyLight",
  "density",
  "icons",
  "status",
  "statusLight",
  "wallpaper",
  "wallpaperLight",
  "dark",
  "light",
] as const satisfies readonly (keyof ThemePack)[];

// Just a pack's own fields (no gallery bookkeeping, no `builtin` marker),
// for storing one in an entry.
export function packFields(pack: ThemePack): ThemePack {
  const out: Partial<ThemePack> = {};
  for (const f of PACK_FIELDS) {
    const v = pack[f];
    if (v !== undefined) (out as Record<string, unknown>)[f] = v;
  }
  return out as ThemePack;
}

const CUSTOM_KEY_PREFIX = "custom-";

// A key for a pack of the admin's own: never a built-in's name.
export function newThemeEntryKey(): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${CUSTOM_KEY_PREFIX}${rnd}`;
}

// `base` as a name no pack in `taken` has: "Ocean", "Ocean 2", "Ocean 3"…
// Within the 40-character cap, the root gives way to the number: cutting the
// number off instead returned the root itself, so a long name that was taken
// looped forever (#458).
// A name cut to at most `max` characters, between words where it can be,
// and ending with `mark` with no space before it ("…hallway wall…", not
// "…wall tabl …", #1032). Between words is at any space, a no-break one
// too; and a character is never cut in two, as an emoji's two halves were.
// Characters are counted as the schemas count them (UTF-16). A name stored
// cut, as a site theme's is, is cut with no mark, so no "…" is kept in it
// (#1094). Nor does what's left end with the comma or the dash that led to
// what's gone ("…the old north pier,").
export function cutName(name: string, max: number, mark = "…"): string {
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
  const kept = (at > max / 2 ? head.slice(0, at) : head).join("").trimEnd();
  return `${kept.replace(/[\s,;:\u2013\u2014-]+$/, "") || kept}${mark}`;
}

export function uniquePackName(base: string, taken: Iterable<string>, max = 40): string {
  const names = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const root = base.trim() || "Theme";
  // Cut between words, never mid-word ("…big windo 2", #1094), and with
  // room made for the number.
  const first = cutName(root, max, "");
  if (!names.has(first.toLowerCase())) return first;
  for (let i = 2; ; i++) {
    const suffix = ` ${i}`;
    const candidate = cutName(root, max - suffix.length, "") + suffix;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
}

export type ResolvedThemeEntry = {
  // The entry's key (a built-in's name for one standing for it).
  key: string;
  builtin?: string;
  hidden: boolean;
  // A built-in entry that carries its own fields (reset restores the shipped
  // pack); always true for a pack of the admin's own.
  edited: boolean;
  pack: ThemePack;
  // The stored entry this came from; absent for a built-in the list doesn't
  // mention (it shows as shipped, after the listed ones).
  entry?: ThemeEntry;
};

const builtinNamed = (name: string | undefined): ThemePack | undefined =>
  name === undefined ? undefined : THEME_PACKS.find((p) => p.name === name);

// The built-in an entry stands for, if any.
function builtinOf(e: ThemeEntry): ThemePack | undefined {
  if (e.builtin !== undefined) return builtinNamed(e.builtin);
  if (e.key !== undefined) return builtinNamed(e.key);
  // Pre-1.9 overrides had neither; they were matched by name.
  return builtinNamed(e.name);
}

const OPTIONAL_FIELDS = [
  "designLight",
  "sceneLight",
  "tune",
  "font",
  "fontLight",
  "headingFont",
  "headingFontLight",
  "typography",
  "typographyLight",
  "density",
  "icons",
  "status",
  "statusLight",
  "wallpaper",
  "wallpaperLight",
] as const;

function resolveBuiltin(base: ThemePack, e: ThemeEntry): { pack: ThemePack; edited: boolean } {
  const edited = PACK_FIELDS.some((f) => f !== "name" && e[f] !== undefined);
  if (!edited) {
    return { pack: { ...base, ...(e.name ? { name: e.name } : {}), builtin: base.name }, edited: false };
  }
  const pack: ThemePack = {
    name: e.name ?? base.name,
    design: e.design ?? base.design,
    scene: e.scene ?? base.scene,
    dark: e.dark ?? base.dark,
    light: e.light ?? base.light,
    builtin: base.name,
  };
  for (const f of OPTIONAL_FIELDS) {
    const v = e[f];
    if (v !== undefined) (pack as Record<string, unknown>)[f] = v;
  }
  return { pack, edited: true };
}

// A pack of the admin's own needs a name and both colorsets; the rest has
// defaults.
function resolveCustom(e: ThemeEntry): ThemePack | null {
  if (!e.name || !e.dark || !e.light) return null;
  const pack: ThemePack = {
    name: e.name,
    design: e.design ?? "glass",
    scene: e.scene ?? "aurora",
    dark: e.dark,
    light: e.light,
  };
  for (const f of OPTIONAL_FIELDS) {
    const v = e[f];
    if (v !== undefined) (pack as Record<string, unknown>)[f] = v;
  }
  return pack;
}

const shipped = (p: ThemePack): ResolvedThemeEntry => ({
  key: p.name,
  builtin: p.name,
  hidden: false,
  edited: false,
  pack: { ...p, builtin: p.name, key: p.name },
});

// The whole gallery, hidden packs included, for the admin: the entries in
// stored order (a built-in referenced twice counts once, the first time),
// then every built-in the list doesn't mention, in their shipped order. A
// list from before the gallery (3.0 pre-release overrides, nothing but
// built-in edits with no `builtin` or `hidden` markers) keeps the shipped
// order with the edits slotted in, as it always did.
export function resolveThemeGallery(entries: ThemeEntry[] | undefined): ResolvedThemeEntry[] {
  if (!entries || entries.length === 0) return THEME_PACKS.map(shipped);
  const resolved: ResolvedThemeEntry[] = [];
  const seen = new Set<string>();
  let gallery = false;
  for (const e of entries) {
    if (e.builtin !== undefined || e.hidden !== undefined) gallery = true;
    const base = builtinOf(e);
    // Naming a built-in that doesn't exist (a config from another version,
    // a typo in the file) is harmless: the entry is skipped, not a half-pack.
    if (e.builtin !== undefined && !base) continue;
    if (base) {
      if (seen.has(base.name)) continue;
      seen.add(base.name);
      const { pack, edited } = resolveBuiltin(base, e);
      const key = e.key ?? base.name;
      resolved.push({ key, builtin: base.name, hidden: e.hidden === true, edited, pack: { ...pack, key }, entry: e });
    } else {
      const pack = resolveCustom(e);
      if (!pack) continue;
      gallery = true;
      const key = e.key ?? pack.name;
      resolved.push({ key, hidden: e.hidden === true, edited: true, pack: { ...pack, key }, entry: e });
    }
  }
  if (!gallery) {
    return THEME_PACKS.map((p) => resolved.find((r) => r.builtin === p.name) ?? shipped(p));
  }
  for (const p of THEME_PACKS) if (!seen.has(p.name)) resolved.push(shipped(p));
  return resolved;
}

// The packs visitors can pick: the gallery without its hidden entries. With
// nothing stored, the built-ins themselves.
export function resolveThemePacks(entries: ThemeEntry[] | undefined): ThemePack[] {
  if (!entries || entries.length === 0) return THEME_PACKS;
  return resolveThemeGallery(entries)
    .filter((r) => !r.hidden)
    .map((r) => r.pack);
}
