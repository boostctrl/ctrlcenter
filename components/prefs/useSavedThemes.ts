"use client";

import { useCallback, useState } from "react";
import {
  saveThemes,
  saveDesign,
  saveScene,
  saveFont,
  saveTune,
  saveSceneFx,
  saveHeadingFont,
  saveDensity,
  saveStatusColors,
  saveWallpaper,
  newThemeId,
  keptThemeName,
  type HeadingChoice,
  type WallpaperChoice,
  type TuneChoice,
  type SceneFxChoice,
  type StatusChoice,
  type CustomTheme,
  type AccentOverrides,
  type ModePair,
} from "@/lib/prefs";
import type {
  ColorSet,
  Density,
  DesignId,
  ModeColors,
  SceneFx,
  SceneId,
  SemanticColors,
  Tune,
  Wallpaper,
} from "@/lib/theme";
import type { FontId } from "@/lib/fonts";
import { overrideFor, resolveAccent, type Accent, type Mode } from "./themeApply";
import type { UpdateLook } from "./lookState";

// A theme's content, id excluded — field by field, not JSON of the whole
// object, so the key can't silently start depending on key insertion order
// across the places themes are built. Imports de-dupe on it.
function themeKey(t: CustomTheme): string {
  const colorKey = (c: ColorSet) => [c.background, c.foreground, c.accentFrom, c.accentTo];
  return JSON.stringify([
    t.name,
    t.design,
    t.scene,
    t.font,
    t.designLight,
    t.sceneLight,
    t.fontLight,
    colorKey(t.dark),
    colorKey(t.light),
    t.tune ?? null,
    t.tuneLight ?? null,
    t.sceneFx ?? null,
    t.sceneFxLight ?? null,
    t.headingFont ?? null,
    t.headingFontLight ?? null,
    t.density ?? null,
    t.densityLight ?? null,
    t.status ?? null,
    t.statusLight ?? null,
    t.wallpaper ?? null,
    t.wallpaperLight ?? null,
  ]);
}

// The visitor's saved (named) themes: the list itself and its CRUD — save the
// current look, restore one, rename, delete, import. The live look these read
// and write (colors, per-mode design/scene/font) stays in useLook and is
// passed in, so restoring a theme goes through the same state as any edit.
export function useSavedThemes({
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
  resolveStatus,
  resolveWallpaper,
}: {
  activeLook: ModeColors | null;
  seedColorSet: (dark: boolean) => ColorSet;
  accentOverride: AccentOverrides;
  defaultAccent: Accent;
  resolveDesign: (dark: boolean) => DesignId;
  resolveScene: (dark: boolean) => SceneId;
  resolveFont: (dark: boolean) => FontId;
  resolveTune: (dark: boolean) => Tune | null;
  resolveSceneFx: (dark: boolean) => SceneFx | null;
  applyThemeColors: (colors: ModeColors, mode?: Mode, name?: string) => void;
  // The look state's writer and the chrome paint (see useLook): both work
  // from the latest state, so a restore's parts are what they paint.
  update: UpdateLook;
  paintChrome: () => void;
  // The look's name follows a saved theme renamed, deleted or saved over
  // here (#1051): to the new name, or none when the theme is gone.
  renameLook: (from: string, to: string | null) => void;
  resolveHeading: (dark: boolean) => FontId | null;
  resolveDensity: (dark: boolean) => Density;
  resolveStatus: (dark: boolean) => SemanticColors | null;
  resolveWallpaper: (dark: boolean) => Wallpaper | null;
}) {
  const [customThemes, setCustomThemes] = useState<CustomTheme[]>([]);

  // Persist-before-commit for every saved-themes mutation: a list that can't
  // be stored would vanish on reload, so state only advances (and true is only
  // returned) when the write lands.
  const commitThemes = useCallback((next: CustomTheme[]) => {
    if (!saveThemes(next)) return false;
    setCustomThemes(next);
    return true;
  }, []);

  // A theme's old name, once no theme kept here has it, isn't the look's
  // any more: a device that doesn't keep the theme would show a name
  // that's gone, and this one would call it "saved in another browser".
  const followName = useCallback(
    (from: string, next: CustomTheme[], to: string | null) => {
      if (from === to || next.some((t) => t.name === from)) return;
      renameLook(from, to);
    },
    [renameLook]
  );

  // Capture the current full look — both modes' design/scene/font, colors,
  // tune and scene effects — as a theme object, baking each mode's effective
  // accent into its colorset so it restores exactly as shown. Saving stores
  // it; "Copy as code" (#329) encodes it without storing.
  const captureTheme = useCallback(
    (name: string, id: string): CustomTheme => {
      const look =
        activeLook ?? { dark: seedColorSet(true), light: seedColorSet(false) };
      const withAccent = (cs: ColorSet, dark: boolean): ColorSet => {
        const a = resolveAccent(overrideFor(accentOverride, dark), cs, defaultAccent);
        return { ...cs, accentFrom: a.from, accentTo: a.to };
      };
      const entry: CustomTheme = {
        id,
        name: keptThemeName(name) || "Custom",
        design: resolveDesign(true),
        scene: resolveScene(true),
        font: resolveFont(true),
        designLight: resolveDesign(false),
        sceneLight: resolveScene(false),
        fontLight: resolveFont(false),
        dark: withAccent(look.dark, true),
        light: withAccent(look.light, false),
      };
      const tune = resolveTune(true);
      const tuneLight = resolveTune(false);
      if (tune) entry.tune = tune;
      if (tuneLight) entry.tuneLight = tuneLight;
      const fx = resolveSceneFx(true);
      const fxLight = resolveSceneFx(false);
      if (fx) entry.sceneFx = fx;
      if (fxLight) entry.sceneFxLight = fxLight;
      // Typography (#330): the heading face when one is set, the density
      // when it isn't the default.
      const heading = resolveHeading(true);
      const headingLight = resolveHeading(false);
      if (heading) entry.headingFont = heading;
      if (headingLight) entry.headingFontLight = headingLight;
      const density = resolveDensity(true);
      const densityLight = resolveDensity(false);
      if (density !== "comfortable") entry.density = density;
      if (densityLight !== "comfortable") entry.densityLight = densityLight;
      // Semantic colors (#331), when a mode has its own.
      const status = resolveStatus(true);
      const statusLight = resolveStatus(false);
      if (status) entry.status = status;
      if (statusLight) entry.statusLight = statusLight;
      // Wallpaper (#333), when a mode shows one.
      const wallpaper = resolveWallpaper(true);
      const wallpaperLight = resolveWallpaper(false);
      if (wallpaper) entry.wallpaper = wallpaper;
      if (wallpaperLight) entry.wallpaperLight = wallpaperLight;
      return entry;
    },
    [
      activeLook,
      seedColorSet,
      accentOverride,
      defaultAccent,
      resolveDesign,
      resolveScene,
      resolveFont,
      resolveTune,
      resolveSceneFx,
      resolveHeading,
      resolveDensity,
      resolveStatus,
      resolveWallpaper,
    ]
  );

  const saveNamedTheme = useCallback(
    (name: string, overwriteId?: string) => {
      // Overwriting keeps the target's id (and its slot in the list); everything
      // else — name and both modes' parts — is recaptured fresh, exactly as a
      // new save would.
      const existing = overwriteId
        ? customThemes.find((t) => t.id === overwriteId)
        : undefined;
      const entry = captureTheme(name, existing ? existing.id : newThemeId());
      const next = existing ? customThemes.map((t) => (t.id === existing.id ? entry : t)) : [...customThemes, entry];
      if (!commitThemes(next)) return false;
      if (existing) followName(existing.name, next, entry.name);
      return true;
    },
    [customThemes, commitThemes, captureTheme, followName]
  );

  // Restore a saved theme: both modes' parts, then the colors (which paint
  // the look) and the chrome for whichever mode is displayed now. Both paints
  // read the latest state, which the update just made the theme's own — not
  // this render's, which would re-apply the old chrome, tune and effects
  // until a mode toggle or reload (#120, #329, #429). A theme restores
  // exactly as it was captured: a part it doesn't carry was the design as
  // drawn, the scene as designed, the standard status colors, the body font
  // or no wallpaper when it was saved, so each is cleared outright with its
  // sentinel rather than left to the site default (#395).
  const applyTheme = useCallback(
    (t: CustomTheme) => {
      const designs = { dark: t.design, light: t.designLight };
      const scenes = { dark: t.scene, light: t.sceneLight };
      const fonts = { dark: t.font, light: t.fontLight };
      const tunes: ModePair<TuneChoice | null> = { dark: t.tune ?? "none", light: t.tuneLight ?? "none" };
      const sceneFxs: ModePair<SceneFxChoice | null> = {
        dark: t.sceneFx ?? "none",
        light: t.sceneFxLight ?? "none",
      };
      const headings: ModePair<HeadingChoice | null> = {
        dark: t.headingFont ?? "body",
        light: t.headingFontLight ?? "body",
      };
      const densities: ModePair<Density | null> = {
        dark: t.density ?? "comfortable",
        light: t.densityLight ?? "comfortable",
      };
      const statuses: ModePair<StatusChoice | null> = {
        dark: t.status ?? "none",
        light: t.statusLight ?? "none",
      };
      const wallpapers: ModePair<WallpaperChoice | null> = {
        dark: t.wallpaper ?? "none",
        light: t.wallpaperLight ?? "none",
      };
      update({ designs, scenes, fonts, tunes, sceneFxs, headings, densities, statuses, wallpapers });
      saveDesign(designs);
      saveScene(scenes);
      saveFont(fonts);
      saveTune(tunes);
      saveSceneFx(sceneFxs);
      saveHeadingFont(headings);
      saveDensity(densities);
      saveStatusColors(statuses);
      saveWallpaper(wallpapers);
      // With its name, for a device it isn't kept on (#1051).
      applyThemeColors({ dark: t.dark, light: t.light }, undefined, t.name);
      paintChrome();
    },
    [update, applyThemeColors, paintChrome]
  );

  const applyNamedTheme = useCallback(
    (id: string) => {
      const t = customThemes.find((x) => x.id === id);
      if (t) applyTheme(t);
    },
    [customThemes, applyTheme]
  );

  const deleteNamedTheme = useCallback(
    (id: string) => {
      const gone = customThemes.find((t) => t.id === id);
      const next = customThemes.filter((t) => t.id !== id);
      saveThemes(next);
      setCustomThemes(next);
      if (gone) followName(gone.name, next, null);
    },
    [customThemes, followName]
  );

  // Rename one saved theme in place, leaving the rest of its look untouched.
  const renameNamedTheme = useCallback(
    (id: string, name: string) => {
      const trimmed = keptThemeName(name);
      const was = customThemes.find((t) => t.id === id);
      if (!trimmed || !was) return false;
      const next = customThemes.map((t) => (t.id === id ? { ...t, name: trimmed } : t));
      if (!commitThemes(next)) return false;
      followName(was.name, next, trimmed);
      return true;
    },
    [customThemes, commitThemes, followName]
  );

  // Append imported themes (already sanitized by parseThemesExport), skipping
  // any that duplicate one already saved or an earlier one in the same import.
  // Ids differ by construction, so de-dupe on content with the id excluded —
  // field by field, not JSON of the whole object, so the key can't silently
  // start depending on key insertion order across the places themes are built.
  const importNamedThemes = useCallback(
    (themes: CustomTheme[]) => {
      const seen = new Set(customThemes.map(themeKey));
      const added: CustomTheme[] = [];
      for (const t of themes) {
        const key = themeKey(t);
        if (seen.has(key)) continue;
        seen.add(key);
        added.push(t);
      }
      // Nothing new: the stored list is already correct, so this is a success
      // with a zero count, not a storage failure.
      if (added.length === 0) return 0;
      return commitThemes([...customThemes, ...added]) ? added.length : null;
    },
    [customThemes, commitThemes]
  );

  // Take in a theme from a code or link (#329): save it unless an identical
  // one is already saved, then apply it. Returns the theme now in the list,
  // or null when it couldn't be stored.
  const adoptTheme = useCallback(
    (t: CustomTheme): CustomTheme | null => {
      const key = themeKey(t);
      const existing = customThemes.find((x) => themeKey(x) === key);
      const theme = existing ?? t;
      if (!existing && !commitThemes([...customThemes, t])) return null;
      applyTheme(theme);
      return theme;
    },
    [customThemes, commitThemes, applyTheme]
  );

  return {
    customThemes,
    setCustomThemes,
    captureTheme,
    saveNamedTheme,
    applyTheme,
    applyNamedTheme,
    adoptTheme,
    renameNamedTheme,
    deleteNamedTheme,
    importNamedThemes,
  };
}
