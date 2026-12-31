"use client";

import { memo, type CSSProperties } from "react";
import { siteWallpaper, type ColorSet, type DesignId, type SceneId, type Wallpaper } from "@/lib/theme";
import { displayFontVar, fontVar, HEADING_FACE } from "@/lib/fonts";
import { typeScope } from "@/lib/theme-paint";
import type { Mode } from "../prefs/themeApply";
import { deepenForLight } from "../scenes/color";
import { isSheet } from "./sceneFamilies";
import { scenePreview } from "./scenePreview";
import { isHidden } from "./tuneNotes";
import type { WornType } from "./wornType";

// A theme's swatch (#328): a miniature card in the theme's design over its
// scene, in that mode's colors — so a tile shows what the theme does, not
// just its gradient. The mode's colors are set as the CSS variables the
// design tokens read, scoped to the tile, so a Cyber tile glows in its own
// accent and a Paper tile fills with its own ink whatever the page shows.
// With `type`, a few letters stand on the card as the theme sets them (#1268):
// two in its headings' face, weight and spacing, then the text and the
// numbers in theirs, at the theme's size. Themes that differ only by a font
// looked the same. So did those with a photo of their own, plain gray (#1480):
// it's behind the card, as on the page, where it's one of this site's. One
// from elsewhere would be asked for by everyone who looks at the themes.
export function ThemeTile({
  design,
  scene,
  wallpaper,
  colors,
  mode,
  type,
  glow,
  tall = false,
}: {
  design: DesignId;
  scene: SceneId;
  wallpaper?: Wallpaper | null;
  colors: ColorSet;
  mode: Mode;
  type?: WornType;
  // The theme's Scene glow, where it has a tune: past 100%, a scene that its
  // design leaves out shows (isHidden).
  glow?: number;
  // The admin's gallery tiles (#587), a little taller than the builder's.
  tall?: boolean;
}) {
  // The scene swatch paints the accent deepened on light, as the scenes do.
  const from = mode === "light" ? `rgb(${deepenForLight(colors.accentFrom)})` : colors.accentFrom;
  const to = mode === "light" ? `rgb(${deepenForLight(colors.accentTo)})` : colors.accentTo;
  const picture = siteWallpaper(wallpaper);
  const hidden = isHidden(design, scene, glow);
  const vars = {
    "--background": colors.background,
    "--foreground": colors.foreground,
    "--fg": colors.foreground,
    "--accent-from": colors.accentFrom,
    "--accent-to": colors.accentTo,
    "--scene-from": from,
    "--scene-to": to,
    background: hidden || picture ? "var(--background)" : behind(design, scene, from, to),
  } as CSSProperties;
  return (
    <span
      // In the admin's gallery on the smallest phones, more of the little there
      // is goes to the card: its accent was a dot (#1371).
      className={`theme-${mode} relative isolate block ${tall ? "h-16 @max-[19rem]:p-1" : "h-12"} w-full overflow-hidden rounded-md p-1.5 ring-1 ring-fg/10 forced-color-adjust-none`}
      style={vars}
      aria-hidden
    >
      {picture && <Picture {...picture} over={hidden || scene === "none" ? undefined : scenePreview(scene, faint(from, mode), faint(to, mode), "transparent")} />}
      <span className={`design-preview ${design === "glass" ? "" : `design-${design} `}block h-full`} style={picture ? ON_PICTURE : INK_DOT}>
        {type ? (
          <Letters {...type} colors={colors} tall={tall} bare={BARE.has(design)} />
        ) : (
          <span className="glass-card flex h-full items-center gap-1.5 px-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colors.foreground, opacity: 0.6 }} />
            <span className="h-1 w-7 rounded-full" style={accentOf(colors)} />
          </span>
        )}
      </span>
    </span>
  );
}

// Poster's dots to the scale of the tile: a page's ran through its letters.
const INK_DOT = { "--ink-dot": "2px" } as CSSProperties;

// The page's color under the letters, which a page works out from the picture:
// at this size it's enough that they read over the lightest and the darkest.
const ON_PICTURE = { ...INK_DOT, borderRadius: "var(--surface-radius)", background: "color-mix(in srgb, var(--background) 62%, transparent)" } as CSSProperties;

// A scene over a wallpaper, no stronger than behind a page (PackPreview).
const faint = (color: string, mode: Mode) => `color-mix(in srgb, ${color} ${mode === "dark" ? 45 : 28}%, transparent)`;

// A page is about this many tiles wide, so a blur is that much less.
const SMALLER = 10;

// The wallpaper as the theme has it: how it fits, its blur and its dim, and
// the scene over it. Fetched once the tile is about to be seen.
function Picture({ src, fit, blur, dim, over }: Wallpaper & { over?: string }) {
  const soft = blur / SMALLER;
  const box = { inset: -2 * soft, filter: soft ? `blur(${soft}px)` : undefined };
  return (
    <span className="absolute inset-0 -z-10 overflow-hidden">
      {fit === "tile" ? (
        <span className="absolute" style={{ ...box, backgroundImage: `url("${src}")` }} />
      ) : (
        <span className="absolute" style={box}>
          {/* eslint-disable-next-line @next/next/no-img-element -- an upload, not known at build time */}
          <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className={`h-full w-full ${fit === "contain" ? "object-contain" : "object-cover"}`} />
        </span>
      )}
      <span className="absolute inset-0" style={{ background: `color-mix(in srgb, var(--background) ${dim}%, transparent)` }} />
      {over && <span className="absolute inset-0" style={{ background: over }} />}
    </span>
  );
}

const accentOf = (colors: ColorSet) => ({ backgroundImage: `linear-gradient(to right, ${colors.accentFrom}, ${colors.accentTo})` });

// The designs with next to no fill, whose letters stand on the scene itself
// (#1268). They have the halo text on the page has.
const BARE = new Set<DesignId>(["outline", "sketch", "corners"]);

// A tile's scene, and a strip's on Site look, with some of the page's color
// over it. As strong as it is
// among the scenes to pick from, where it's told apart by it, it was bars and
// dots around the card that the page only hints at (#1335): Lagoon's rays,
// Outrun's grid. The sharpest have the most, and the still sheets, drawn
// faint already, none. Those designs keep any scene quiet on a page, so here
// too: Topography's rings ran through Atelier's letters.
const LOUD: Partial<Record<SceneId, number>> = { rays: 65, dots: 55, grid: 45 };
export function behind(design: DesignId, scene: SceneId, from: string, to: string): string {
  const over = Math.max(BARE.has(design) ? 55 : 0, isSheet(scene) || scene === "none" ? 0 : (LOUD[scene] ?? 30));
  const page = `color-mix(in srgb, var(--background) ${over}%, transparent)`;
  return over ? `linear-gradient(${page}, ${page}), ${scenePreview(scene, from, to)}` : scenePreview(scene, from, to);
}

// Its props are one by one, and compared: a gallery draws every tile again at
// each change, each with a type of its own making.
const Letters = memo(function Letters({ text, heading, typography, colors, tall, bare }: WornType & { colors: ColorSet; tall: boolean; bare: boolean }) {
  const set = typeScope(typography);
  const style = {
    "--font-sans": fontVar(text),
    "--font-heading": heading ? displayFontVar(heading) : fontVar(text),
    ...set.style,
    fontFamily: "var(--font-sans), system-ui, sans-serif",
    color: colors.foreground,
  } as CSSProperties;
  return (
    <span {...set.attrs} style={style} className={`type-scope glass-card ${bare ? "on-page" : ""} flex h-full flex-col justify-center overflow-hidden px-2 whitespace-nowrap ${tall ? "@max-[19rem]:px-1.5" : ""}`}>
      <span className={`flex items-center gap-1.5 ${tall ? "@max-[19rem]:gap-1" : ""}`}>
        <span className={`type-heading leading-tight font-semibold ${tall ? "text-base" : "text-sm"}`} style={HEADING_FACE}>
          Aa
        </span>
        <span className="h-1 max-w-7 min-w-2 flex-1 rounded-full" style={accentOf(colors)} />
      </span>
      <span className="text-[length:calc(10px*var(--text-size))] leading-tight opacity-80">
        abc <span className="tabular-nums">12</span>
      </span>
    </span>
  );
});
