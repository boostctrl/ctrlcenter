"use client";

import { useEffect, useId, useState, type CSSProperties } from "react";
import { DENSITIES, packDesign, packScene, type ThemePack, type Wallpaper } from "@/lib/theme";
import type { WallpaperTone } from "@/lib/wallpaper-tone";
import { HEADING_FACE, displayFontVar, fontVar } from "@/lib/fonts";
import { buttonClasses } from "@/lib/buttons";
import type { IconStyle } from "@/lib/icon-style";
import { themePaint, typeScope } from "@/lib/theme-paint";
import { useLookPrefs } from "../PrefsProvider";
import type { Mode } from "../prefs/themeApply";
import { knownTone, measureTone } from "../prefs/wallpaperTone";
import IconTones from "../IconTones";
import { deepenForLight } from "../scenes/color";
import { PreviewCard } from "./PreviewCard";
import { SampleIcon } from "./IconFields";
import { scenePreview } from "./scenePreview";
import { useWornType } from "./wornType";

// A pack rendered as the builder's preview card (#334), in its own design,
// scene, colors, tune, fonts, type settings (#824), density (#1297), icons (#832) and
// status colors for one mode, light mode's own fonts and type where it has them (#1265),
// without touching the page: the resolver computes the same variables it paints on <html>,
// and they're set on a wrapper instead, with the design and mode classes the
// stylesheet keys its tokens on. The admin Themes tab shows every pack this
// way, so an edit is seen as visitors will see it. Its wallpaper is behind the
// scene, as on the page (#1480): one that loads was never seen here.
// `strip` is the same in one row, for a form too long to keep the card in
// sight (#1268).
export function PackPreview({ pack, mode, strip = false }: { pack: ThemePack; mode: Mode; strip?: boolean }) {
  const { ownDensityFor, ownIconsFor } = useLookPrefs();
  const typeOf = useWornType();
  const tones = useId().replace(/[^\w-]/g, "");
  const dark = mode === "dark";
  const cs = dark ? pack.dark : pack.light;
  // How it draws icons (#832): the site's own where it has none.
  const icons = pack.icons ?? ownIconsFor(mode);
  // Light mode has dark's until it has one of its own, as the page does.
  const wallpaper = (dark ? pack.wallpaper : pack.wallpaperLight ?? pack.wallpaper) ?? null;
  const wallpaperTone = useTone(wallpaper);
  const paint = themePaint.computePaint({
    dark,
    icons,
    background: cs.background,
    foreground: cs.foreground,
    accentFrom: cs.accentFrom,
    accentTo: cs.accentTo,
    tune: pack.tune ?? null,
    status: (dark ? pack.status : pack.statusLight ?? pack.status) ?? null,
    wallpaper,
    wallpaperTone,
  });
  const style: Record<string, string> = {};
  for (const [k, v] of Object.entries(paint.vars)) if (v !== null) style[k] = v;
  const from = dark ? cs.accentFrom : `rgb(${deepenForLight(cs.accentFrom)})`;
  const to = dark ? cs.accentTo : `rgb(${deepenForLight(cs.accentTo)})`;
  // Its words stand on the scene itself, which is quieter behind a page than
  // in a picker's swatch, most of all a light one (CardLookPreview).
  const drawn = (color: string) => `color-mix(in srgb, ${color} ${dark ? 45 : 28}%, transparent)`;
  // Set here, not by the classes the page has on <html>: what's inside an
  // element with one of those follows the page's own fonts, or the stock
  // one. Without a heading font there either, headings are in the text's.
  const { text, heading, typography } = typeOf(pack, mode);
  style["--font-sans"] = fontVar(text);
  style["--font-heading"] = heading ? displayFontVar(heading) : fontVar(text);
  // And its type settings, the same way.
  const type = typeScope(typography);
  Object.assign(style, type.style);
  // And its density (#1297), which the page's own is set on <html>.
  const density = pack.density ?? ownDensityFor(mode);
  style["--spacing"] = `${0.25 * (DENSITIES.find((d) => d.id === density)?.factor ?? 1)}rem`;
  const design = packDesign(pack, dark);
  const scene = packScene(pack, dark);
  const classes = [
    `theme-${mode}`,
    "design-preview",
    design === "glass" ? "" : `design-${design}`,
    // What its scene puts behind a card (#1273), as the page's class says it.
    scene === "aurora" ? "" : `scene-${scene}`,
    // A picture of the theme, which a contrast theme of the system's leaves.
    "type-scope relative isolate overflow-hidden rounded-lg text-fg forced-color-adjust-none",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={classes}
      style={{ ...(style as CSSProperties), background: cs.background, color: cs.foreground, fontFamily: "var(--font-sans), system-ui, sans-serif" }}
      data-testid={strip ? "pack-strip" : "pack-preview"}
      {...type.attrs}
    >
      <IconTones id={tones} mode={mode} />
      {wallpaper && <div className="wallpaper-layer in-picture" />}
      <div className="p-2" style={{ background: scenePreview(scene, drawn(from), drawn(to), "transparent") }}>
        {strip ? <PreviewStrip mode={mode} icons={icons} tones={tones} /> : <PreviewCard mode={mode} icons={icons} tones={tones} onScene />}
      </div>
    </div>
  );
}

// How bright and how dark the picture gets, for the words over it: once this
// browser has looked, as for the page's own (themeApply.ts).
function useTone(wallpaper: Wallpaper | null): WallpaperTone | null {
  const [seen, setSeen] = useState<(Pick<Wallpaper, "src" | "fit"> & { tone: WallpaperTone | null }) | null>(null);
  const { src, fit } = wallpaper ?? { src: "", fit: "cover" as const };
  useEffect(() => {
    if (!src) return;
    const picture = { src, fit, blur: 0, dim: 0 };
    let here = true;
    void Promise.resolve(knownTone(picture) ?? measureTone(picture)).then((tone) => here && setSeen({ src, fit, tone }));
    return () => {
      here = false;
    };
  }, [src, fit]);
  return seen && seen.src === src && seen.fit === fit ? seen.tone : null;
}

// What changes most as a theme is edited, in little height: which look it is
// and a section's label on the scene, then a card with an app's icon, a card's
// title, the text and a number in their fonts, and a button in the accent.
function PreviewStrip({ mode, icons, tones }: { mode: Mode; icons: IconStyle | null; tones: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-baseline justify-between gap-3 px-1 text-[10px] text-ink-70">
        <span className="on-page section-label font-semibold tracking-[0.2em] text-ink-60" style={HEADING_FACE}>
          Applications
        </span>
        <span className="on-page">{mode === "dark" ? "Dark" : "Light"}</span>
      </p>
      <div className="glass-card flex items-center gap-3 px-3 py-2">
        <SampleIcon name="play" icons={icons} tones={tones} className="[--glyph:1.25rem] [--tile-radius:0.5rem] [--tile:calc(var(--spacing)*8)]" />
        <span className="min-w-0 flex-1">
          <span className="type-heading block truncate text-base leading-tight font-semibold text-ink-90" style={HEADING_FACE}>
            Media
          </span>
          <span className="block truncate text-xs text-ink-60">
            Movies, up <span className="tabular-nums">99.98%</span>
          </span>
        </span>
        <span className={`${buttonClasses("primary", "sm")} shrink-0 pointer-events-none max-md:py-1.5`}>Button</span>
      </div>
    </div>
  );
}
