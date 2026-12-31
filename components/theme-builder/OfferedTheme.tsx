"use client";

import type { CustomTheme } from "@/lib/prefs";
import { themeIcons } from "@/lib/prefs";
import { siteWallpaper, type ThemePack } from "@/lib/theme";
import type { Mode } from "../prefs/themeApply";
import { PackPreview } from "./PackPreview";
import { savedType } from "./wornType";

// The theme a link offers, in both looks, the one on the page now first: it
// replaces yours, and there was only its name to go by (#1480). A wallpaper
// from another site is left out until it's said yes to, as fetching it tells
// that site who looked (#413).
export function OfferedTheme({ theme, mode }: { theme: CustomTheme; mode: Mode }) {
  return (
    <div className="flex flex-col gap-2">
      {([mode, mode === "dark" ? "light" : "dark"] as const).map((m) => (
        // On a phone on its side the first alone, which leaves the question's
        // buttons in sight.
        <div key={m} className={m === mode ? undefined : "[@media(max-height:30rem)]:hidden"}>
          <PackPreview pack={asWorn(theme, m)} mode={m} strip />
        </div>
      ))}
    </div>
  );
}

// One look of a saved theme, whole: what a site theme leaves out is the
// site's, and what this one doesn't have it goes without.
function asWorn(t: CustomTheme, mode: Mode): ThemePack {
  const dark = mode === "dark";
  const type = savedType(t, mode);
  return {
    name: t.name,
    design: dark ? t.design : t.designLight,
    scene: dark ? t.scene : t.sceneLight,
    dark: t.dark,
    light: t.light,
    tune: (dark ? t.tune : t.tuneLight) ?? undefined,
    font: type.text,
    headingFont: type.heading ?? type.text,
    typography: type.typography ?? {},
    density: (dark ? t.density : t.densityLight) ?? "comfortable",
    icons: themeIcons(t, dark) ?? {},
    status: (dark ? t.status : t.statusLight) ?? undefined,
    wallpaper: siteWallpaper(dark ? t.wallpaper : t.wallpaperLight) ?? undefined,
  };
}
