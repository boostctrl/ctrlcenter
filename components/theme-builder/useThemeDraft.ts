"use client";

import { createElement, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useLookPrefs } from "../PrefsProvider";
import type { Mode } from "../prefs/themeApply";
import type { LookValue } from "../prefs/useLook";
import { useConfirm } from "../admin/Confirm";
import {
  BASE_THEMES,
  DEFAULT_SCENE_FX,
  DENSITIES,
  blankTheme,
  newThemeEntryKey,
  resolveThemeGallery,
  colorSetsEqual,
  packBefore,
  SAFE_SEMANTIC,
  sceneFxEqual,
  semanticEqual,
  uniquePackName,
} from "@/lib/theme";
import { derivePalette } from "@/lib/color";
import { iconsEqual, type IconStyle } from "@/lib/icon-style";
import { goneFonts, listed, named } from "@/lib/theme-missing";
import { useUploadedFonts } from "@/components/UploadedFonts";
import type { ModeColors, Palette, SceneId, ThemePack } from "@/lib/theme";
import {
  decodeThemeCode,
  encodeThemeCode,
  isThemeCode,
  GONE_REF,
  NEW_REF,
  savedRef,
  THEME_NAME_MAX,
  themeCodeNotes,
  nameFromElsewhere,
  packFromCustomTheme,
  parseThemesExport,
  sharedThemeHosts,
  siteThemeFromCustomTheme,
  themesExport,
} from "@/lib/prefs";
import type { ColorParts, CustomTheme, FontAskedFor, Promote, SceneFxChoice, StatusChoice, ThemeColors, UnderPalettes } from "@/lib/prefs";
import { saveSettingsPatch } from "../admin/settingsApi";
import { apiErrorMessage } from "../admin/apiError";
import type { ThemeEntryConfig } from "@/lib/schema";
import { downloadJson } from "@/lib/download";
import { deepenForLight } from "../scenes/color";
import { DEFAULT_DRAFT } from "./constants";
import { OfferedTheme } from "./OfferedTheme";
import { isSheet } from "./sceneFamilies";
import { asTheSite, atPackDensity, baseName, baseOf, heldByAny, keptBefore, lookLabel, paletteOf, recolored, refUnder, sceneFxUnder, solidRef, themeRef, wearsEither, wearsPack, wearsSaved, worn, wornBefore, type Base } from "./wornTheme";

// A new theme as it starts (#1390), whatever it's to be called.
const BLANK = blankTheme("");

// The theme builder's state: the visitor-prefs actions it edits through, the
// color draft behind the pickers, the save/rename/import/promote flows and
// their status lines. One hook so every tab shares a single draft; each tab
// is its own component under ./theme-builder taking the result as `d`.
//
// `promote` is only passed for an admin session (see ThemeBuilder). `packs`
// are the site's themes, which a look in a palette's colors is one of, and
// `siteChanged` is told when an admin adds to them or changes the default.
const BOTH: readonly Mode[] = ["dark", "light"];
const otherMode = (mode: Mode): Mode => (mode === "dark" ? "light" : "dark");
// Why two themes begin alike (#1353): one whose name 3.8.0 cut, changed since
// then, beside the one of its whole name.
const besideWords = (names: readonly string[]): string =>
  names.length === 0
    ? ""
    : ` ${named(names)} ${names.length === 1 ? "is kept too: its name was cut short, and its look is" : "are kept too: their names were cut short, and their looks are"} different.`;
const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useThemeDraft(promote?: Promote, packs: readonly ThemePack[] = [], siteChanged: () => void = () => {}) {
  const look = useLookPrefs();
  const uploaded = useUploadedFonts();
  const {
    designFor,
    setDesign,
    sceneFor,
    setScene,
    fontFor,
    defaultFontFor,
    setFont,
    tuneFor,
    setTune,
    sceneFxFor,
    setSceneFx,
    colorsFor,
    headingFontFor,
    setHeadingFont,
    densityFor,
    setLookDensity,
    typographyFor,
    defaultTypographyFor,
    setTypography,
    iconsFor,
    setIconPart,
    statusFor,
    setStatusColors,
    wallpaperFor,
    setWallpaper,
    applyPack,
    customThemes,
    lookNames,
    activeAccent,
    under,
    along,
    setAlong,
    arrived,
    siteParts,
    colorPartsFor,
    wearColorParts,
    iconsChosen,
    setIcons,
    clearMode,
    keepLook,
    wearKept,
    sceneFxAs,
    setBaseColors,
    setAccentOverride,
    saveNamedTheme,
    applyNamedTheme,
    adoptTheme,
    renameNamedTheme,
    deleteNamedTheme,
    importNamedThemes,
    resetTheme,
    resolvedMode,
    setPreviewMode,
    hydrated,
    chosenFor,
    visitorTheming,
    themeSchedule,
  } = look;
  const confirm = useConfirm();

  // Always edit the mode that's actually on screen, so what you tweak is what you
  // see. The Editing toggle in the header switches modes by previewing them live
  // (see setPreviewMode) rather than keeping a separate, hidden edit target.
  const editMode = resolvedMode;

  // Scene swatches paint the accent over the previewed surface, so on light they
  // must deepen it the same way the real scenes do (prefs/themeApply / scenes/color)
  // — otherwise the swatch washes out while the live scene behind it pops.
  const sceneFrom =
    editMode === "light"
      ? `rgb(${deepenForLight(activeAccent.from)})`
      : activeAccent.from;
  const sceneTo =
    editMode === "light"
      ? `rgb(${deepenForLight(activeAccent.to)})`
      : activeAccent.to;

  // The preview is display-only and never persisted, so dropping it when the
  // builder unmounts returns the visitor to their saved Appearance mode the
  // moment they leave the page. A latest-value ref keeps this an unmount-only
  // cleanup that still calls the current setPreviewMode (whose identity changes
  // as theme state updates), so it applies the up-to-date look, not a stale one.
  const dropPreview = useRef(setPreviewMode);
  useEffect(() => {
    dropPreview.current = setPreviewMode;
  });
  useEffect(() => () => dropPreview.current(null), []);

  // Whether a mode's look is still a site theme as it is, for its editor (#328).
  const packActive = (p: ThemePack, mode: Mode) => wearsPack(look, p, mode) && atPackDensity(look, p, mode);
  const paletteActive = (p: Palette) => BOTH.every((mode) => paletteOf(colorsFor(mode), mode) === p);
  // The accent Gradient was asked for on while it was one color, whose second
  // is still to be picked.
  const accentKey = (mode: Mode, from: string, to: string) => `${mode} ${from} ${to}`.toLowerCase();
  const [asGradient, setAsGradient] = useState<string | null>(null);
  // Whether a mode's accent is one color, by choice or by its theme: a
  // palette with one accent of its own says nothing of that.
  const solidIn = (mode: Mode) => {
    const cs = colorsFor(mode);
    const worn = paletteOf(cs, mode)?.[mode];
    return cs.accentFrom.toLowerCase() === cs.accentTo.toLowerCase() && asGradient !== accentKey(mode, cs.accentFrom, cs.accentTo) && !(worn && worn.accentFrom === worn.accentTo);
  };
  // A palette as it goes on: with a Solid accent, of its first accent alone
  // (#937). It turned Solid back to Gradient without a word.
  const asWorn = (p: Palette): ModeColors => {
    const side = (mode: Mode) => (solidIn(mode) ? { ...p[mode], accentTo: p[mode].accentFrom } : p[mode]);
    return { dark: side("dark"), light: side("light") };
  };

  // The theme a palette is on, in a mode, for its name and for Undo (#937).
  const recoloredIn = (mode: Mode) => recolored(look, packs, mode);

  // What Undo puts back in a mode, and what the next palette goes over: what
  // was on when the palette was pressed, or after a reload, the theme it's
  // recognised as. A part no palette touched is left as it is now, as it may
  // have been changed by hand since. Null where there's no palette to undo.
  type Beneath = { was: ColorParts; theme: string | null; full: SceneFxChoice | null };
  function beneath(mode: Mode): Beneath | null {
    const now = colorPartsFor(mode);
    const known = under[mode];
    if (known) {
      const { was, put, theme } = known;
      return {
        theme,
        was: { ...was, sceneFx: alike(put.sceneFx, was.sceneFx) ? now.sceneFx : was.sceneFx, status: alike(put.status, was.status) ? now.status : was.status },
        // Set by hand since, it's what the next palette starts from.
        full: alike(now.sceneFx, put.sceneFx) ? known.full : now.sceneFx,
      };
    }
    const r = recoloredIn(mode);
    if (!r) return null;
    const fx = r.kind === "site" ? null : (r.sceneFx ?? "none");
    return {
      theme: refUnder(r),
      was: { colors: r.kind === "site" ? null : r.colors, accent: null, name: r.kind === "saved" ? r.name : undefined, sceneFx: fx, status: now.status },
      full: fx,
    };
  }
  // The scene's effects for a mode as they'd be with no palette. One that's
  // at just what the palette on it allows was turned down by it (#835).
  function fullFx(mode: Mode, scene: SceneId): SceneFxChoice | null {
    const known = beneath(mode);
    if (known) return known.full;
    const now = colorPartsFor(mode).sceneFx;
    const fx = sceneFxFor(mode);
    if (!fx || isSheet(scene) || paletteOf(colorsFor(mode), mode)?.intensity !== fx.intensity) return now;
    // Back to the site's own, unless the motion is one you chose.
    return fx.motion === DEFAULT_SCENE_FX.motion ? null : { ...fx, intensity: DEFAULT_SCENE_FX.intensity };
  }
  // A high contrast palette turns the scene down too, to no more than its own
  // intensity, and the next one gives that back (#835). A still sheet needs
  // no turning down (isSheet), and would be gone at 30%: it keeps its
  // strength under such a palette, and one chosen under it gets it back.
  function fxUnder(full: SceneFxChoice | null, mode: Mode, scene: SceneId, p?: Palette): SceneFxChoice | null {
    const fx = sceneFxAs(full, mode);
    const turned = sceneFxUnder(fx, scene, p);
    return sceneFxEqual(turned, fx) ? full : (turned ?? "none");
  }
  // Colors for both modes at once, a palette's or one built from an accent,
  // over what each mode wears.
  function wearPalette(colors: ModeColors, p?: Palette, status?: Record<Mode, StatusChoice>) {
    const parts: Partial<Record<Mode, ColorParts>> = {};
    const over: UnderPalettes = {};
    for (const mode of BOTH) {
      const now = colorPartsFor(mode);
      const known = under[mode];
      // Colors changed by hand since the last palette are a look of their
      // own, which this one is over.
      const byHand = known && !(alike(now.colors, known.put.colors) && alike(now.accent, known.put.accent));
      const full = fullFx(mode, sceneFor(mode));
      const { was, theme } = (!byHand && beneath(mode)) || { was: now, theme: themeRef(look, packs, mode) ?? solidRef(look, packs, mode) };
      const put: ColorParts = { colors: colors[mode], accent: null, sceneFx: fxUnder(full, mode, sceneFor(mode), p), status: status?.[mode] ?? now.status };
      parts[mode] = put;
      over[mode] = { was, theme, full, put };
    }
    wearColorParts(parts, over);
  }
  const applyPalette = (p: Palette) => wearPalette(asWorn(p), p);
  // The modes a palette comes off with `mode`'s: it went on both at once, so
  // the other too, unless that one has been changed since.
  const wearsPalette = (mode: Mode) => {
    const known = under[mode];
    return known ? alike(colorPartsFor(mode).colors, known.put.colors) : recoloredIn(mode) !== null;
  };
  const canUndoPalette = (mode: Mode) => {
    const b = beneath(mode);
    return !!b && !alike(colorPartsFor(mode), b.was);
  };
  // Takes a palette off again: the colors, the scene's strength and the
  // status colors as they were. `others` alone: the other mode's, where this
  // one is being put back whole.
  function takeOffPalette(mode: Mode, others = false) {
    if (!canUndoPalette(mode)) return;
    const parts: Partial<Record<Mode, ColorParts>> = {};
    for (const m of BOTH) {
      const b = (m === mode ? !others : wearsPalette(m)) ? beneath(m) : null;
      if (b) parts[m] = b.was;
    }
    wearColorParts(parts);
  }
  // Whether the palette is the only thing between a mode and this theme, so
  // taking it off has the theme back as it was, chosen or the site's.
  const onlyPalette = (t: ThemePack | CustomTheme, mode: Mode) => {
    const r = recoloredIn(mode);
    if (!r || !colorSetsEqual(r.colors, t[mode])) return false;
    return "id" in t ? wearsSaved(look, t, mode, r.palette) : wearsEither(look, t, mode, r.palette) && atPackDensity(look, t, mode);
  };
  function chooseScene(scene: SceneId, mode: Mode) {
    const p = BASE_THEMES.find(paletteActive);
    // Only between a sheet and a scene that isn't one: from one scene to
    // another, the strength is as it was left.
    const turns = p?.intensity !== undefined && isSheet(scene) !== isSheet(sceneFor(mode));
    const full = turns ? fullFx(mode, sceneFor(mode)) : null;
    setScene(scene, mode);
    if (!turns) return;
    const sceneFx = fxUnder(full, mode, scene, p);
    const known = under[mode];
    // In another scene, it isn't the theme by its name once it's back.
    if (known) wearColorParts({ [mode]: { ...colorPartsFor(mode), sceneFx } }, { [mode]: { ...known, was: { ...known.was, name: undefined }, full, put: { ...known.put, sceneFx } } });
    else setSceneFx(sceneFx, mode);
  }

  // The theme a mode's look is, or was changed from (#1353), and whether it
  // has changes: what's told apart from the theme as it is. A density chosen
  // beside it isn't one where it has none of its own, but one set here is
  // (#1371): it goes with the rest when another theme is put on.
  const base = (mode: Mode): Base | null => baseOf(look, packs, mode);
  const changedIn = (mode: Mode): boolean => {
    const b = base(mode);
    if (!b) return false;
    if (!b.theme && !(b.kind === "pack" ? b.pack.density !== undefined : siteParts.densitySet(mode)) && look.densitySetInLook(mode)) return true;
    if (keptBefore(look, packs, mode)) return false;
    return b.theme ? !wearsSaved(look, b.theme, mode) : b.pack ? !packActive(b.pack, mode) : chosenFor(mode) && !asTheSite(look, mode);
  };

  // The color-blind safe status colors (#833) and the icons (#832) go on
  // dark and light at once, so Undo takes them off both, as it does a
  // palette (#1353): `along` is what each look had before the first press,
  // until a theme is put on it or saved.
  const isSafe = (choice: StatusChoice | null, mode: Mode) =>
    semanticEqual(choice === null ? siteParts.statusFor(mode) : choice === "none" ? null : choice, SAFE_SEMANTIC[mode]);
  const safe = BOTH.every((mode) => semanticEqual(statusFor(mode), SAFE_SEMANTIC[mode]));
  // Whether these status colors are what a press made a mode's: the safe set,
  // or the standard ones over a safe set of the site's. Not ones picked since.
  const byPress = (mode: Mode, status: StatusChoice | null) => {
    const was = along.status[mode];
    return was !== undefined && !alike(status, was) && (status === "none" ? isSafe(was, mode) : status !== null && isSafe(status, mode));
  };
  function toggleSafe() {
    if (!safe) {
      // One that has the safe set still, the other being changed since, keeps
      // what it had before that.
      const before = (mode: Mode) => {
        const now = colorPartsFor(mode).status;
        return byPress(mode, now) ? (along.status[mode] ?? null) : now;
      };
      // One put on before a palette, which has gone and is put on again: what
      // the first took the place of would go with it, and Undo left the other
      // look in the palette's status colors (#1371). So it's what the palette
      // is over.
      const parts: Partial<Record<Mode, ColorParts>> = {};
      const over: UnderPalettes = {};
      for (const mode of BOTH) {
        const known = under[mode];
        const now = colorPartsFor(mode);
        if (!known || !alike(now.status, known.put.status) || alike(known.put.status, known.was.status) || !byPress(mode, known.was.status)) continue;
        parts[mode] = now;
        over[mode] = { ...known, was: { ...known.was, status: along.status[mode] ?? null } };
      }
      if (over.dark || over.light) wearColorParts(parts, over);
      setAlong({ ...along, status: { dark: before("dark"), light: before("light") } });
      for (const mode of BOTH) setStatusColors(SAFE_SEMANTIC[mode], mode);
      return;
    }
    // What the safe set took the place of, or with none kept, the theme's
    // own. Where those are the safe set too, as the site's can be, it's the
    // standard colors, or it never went off (#1353).
    const back = (mode: Mode) => (along.status[mode] === undefined ? ownStatus(mode) : along.status[mode]) ?? null;
    const was = { dark: back("dark"), light: back("light") };
    const still = BOTH.every((mode) => isSafe(was[mode], mode));
    setAlong({ ...along, status: still ? was : {} });
    for (const mode of BOTH) setStatusColors(still ? "none" : was[mode], mode);
  }
  // The status colors of the theme a mode's look is from.
  function ownStatus(mode: Mode): StatusChoice | null {
    const b = base(mode);
    if (b?.kind === "site") return null;
    const dark = mode === "dark";
    return (b?.theme ? (dark ? b.theme.status : b.theme.statusLight) : dark ? b?.pack?.status : (b?.pack?.statusLight ?? b?.pack?.status)) ?? "none";
  }
  function changeIcons(patch: IconStyle, mode: Mode) {
    if (along.icons.dark === undefined || along.icons.light === undefined) setAlong({ ...along, icons: { dark: iconsChosen("dark"), light: iconsChosen("light") } });
    setIconPart(patch, mode);
  }
  // Which of the other look's parts a press here changed with this one's, for
  // Undo to put back: not one that's been given its own since, nor one that
  // went on before the theme that's on here did.
  const wentAlong = (mode: Mode) => {
    const other = otherMode(mode);
    // As it is once a palette is off it too.
    const status = ((wearsPalette(other) && beneath(other)?.was) || colorPartsFor(other)).status;
    return {
      status: along.status[mode] !== undefined && byPress(other, status),
      icons: along.icons[mode] !== undefined && along.icons[other] !== undefined && iconsEqual(iconsFor(other), iconsFor(mode)) && !alike(along.icons[other], iconsChosen(other)),
    };
  };
  // The parts of the other look that Undo in a mode puts back too, in words.
  const goesAlong = (mode: Mode): string[] => {
    const { status, icons } = wentAlong(mode);
    const colors = canUndoPalette(mode) && wearsPalette(otherMode(mode)) && canUndoPalette(otherMode(mode));
    return [colors && "colors", status && "status colors", icons && "icons"].filter((x) => x !== false);
  };
  // A mode back to the theme it was changed from, or to the site's own look,
  // as that was before the changes, and the other look too in what changed
  // with it. One that was the site's follows it again.
  function putBack(mode: Mode, to: Base | null) {
    const other = otherMode(mode);
    const { status, icons } = wentAlong(mode);
    takeOffPalette(mode, true);
    if (status) setStatusColors(along.status[other] ?? null, other);
    if (icons) setIcons(along.icons[other] ?? null, other);
    if (status || icons) setAlong({ status: status ? {} : along.status, icons: icons ? {} : along.icons });
    if (to?.theme) applyNamedTheme(to.theme.id, mode);
    // As it was put on, not on to cards nobody chose (#1381).
    else if (to?.kind === "pack") applyPack((to.before && packBefore(to.pack)) || to.pack, mode);
    else clearMode(mode);
  }

  // The look as it is in a mode once the palette on it is off.
  function beforePalette(mode: Mode): LookValue {
    const was = beneath(mode)?.was;
    if (!was) return look;
    const cs = was.colors ?? siteParts.colorsFor(mode);
    const colors = was.accent ? { ...cs, accentFrom: was.accent.from, accentTo: was.accent.to } : cs;
    return {
      ...look,
      colorsFor: () => colors,
      sceneFxFor: () => sceneFxAs(was.sceneFx, mode),
      statusFor: () => (was.status === null ? siteParts.statusFor(mode) : was.status === "none" ? null : was.status),
    };
  }

  // Whether a mode has a new theme on (#1390), not saved yet.
  const isNew = (mode: Mode) => look.putOn[mode] === NEW_REF;
  // And changed from the blank one it started as, a palette too: closed, a
  // palette picked went with nothing asked (its second try-out). One that
  // has the blank's colors, over others picked by hand, is a change as well.
  const changedNew = (mode: Mode) => isNew(mode) && !(wearsPack(look, BLANK, mode) && !look.densitySetInLook(mode) && !(under[mode] && !alike(under[mode].was.colors, BLANK[mode])));
  // The theme of yours that a mode's look was put on from, by its name, where
  // it's here and the look hasn't been changed by hand since.
  const savedAs = ({ putOn, lookNames, customThemes }: LookValue, mode: Mode): CustomTheme | undefined => {
    const [ref, name] = [putOn[mode], lookNames[mode]];
    return name === undefined ? undefined : customThemes.find((t) => t.name === name && (ref ?? savedRef(t.id)) === savedRef(t.id));
  };
  // Whether a mode's look is one that's lost once another is put over it:
  // yours, and no theme's here, on screen or under a palette that Undo
  // takes off (#937). Not the look of a theme that's here by its name, but
  // looks another way since the site changed (#1270), nor the one that a
  // deleted theme left: that was asked when it was deleted (#1353).
  const ownLook = (mode: Mode) => {
    if (!chosenFor(mode)) return false;
    // A new theme (#1390) is yours whatever it's like, once it isn't as it
    // started, as New theme has that back. A palette picked for it counts
    // (#1393): closing it asked, and another theme pressed didn't.
    if (isNew(mode)) return changedNew(mode);
    const held = () => themeRef(look, packs, mode) !== null || recoloredIn(mode) !== null || heldByAny(look, packs, mode);
    if (under[mode]?.theme === null) return !heldByAny(beforePalette(mode), packs, mode);
    if (under[mode]) return !held();
    // The site's, with a density of the reader's own beside it at most: Use
    // the site's theme has it back.
    if (asTheSite(look, mode)) return false;
    if (look.putOn[mode] === GONE_REF || savedAs(look, mode)) return false;
    return !held();
  };
  // Where only the site's themes may be picked (#1371), the reader's own look
  // that waits in a mode, or null where there's none, or it's one of the
  // site's. What Look says is kept and what a question says goes are both this:
  // by a rule each, a theme in a palette's colors was said to be kept, and went
  // unasked. A press has that back where everything is theirs to change, but
  // not here. `name`: "" for one that has none. `saved`: among their themes
  // still, so nothing's lost; or in another browser's.
  type Waits = { name: string; saved: "here" | "elsewhere" | null };
  const waits = (mode: Mode): Waits | null => {
    const w = look.waiting;
    if (!w?.chosenFor(mode) || asTheSite(w, mode) || worn(w, packs, mode)?.pack || keptBefore(w, packs, mode)) return null;
    const theme = worn(w, packs, mode)?.theme ?? savedAs(w, mode);
    if (theme) return { name: `“${theme.name}”`, saved: "here" };
    const away = nameFromElsewhere(w.lookNames, mode, w.customThemes);
    return away ? { name: `“${away}”`, saved: "elsewhere" } : { name: lookLabel(w, packs, mode) ?? "", saved: null };
  };
  // What a new theme replaced (#1390): the look, whole, a palette and what's
  // under it too, and the theme each mode was or was made from. The theme
  // alone put back Ledger without the Navy over it.
  type Kept = { look: ReturnType<typeof keepLook>; base: Record<Mode, Base | null> };
  // One of yours that a look was or was made from, deleted since, here or on
  // another device: gone, as it is from every look that hadn't it on then.
  // Put on by its id, it was nothing, and the look stayed the blank one.
  const goneSince = (kept: Kept, mode: Mode): CustomTheme | null => {
    const t = kept.base[mode]?.theme;
    return t && !customThemes.some((x) => x.id === t.id) ? t : null;
  };
  // A new theme let go: each look that has it on back to what it replaced,
  // or to the site's where that's a theme of yours that's gone.
  function dropNew(kept: Kept) {
    const modes = BOTH.filter(isNew);
    wearKept(kept.look, modes.filter((mode) => !goneSince(kept, mode)));
    for (const mode of modes) if (goneSince(kept, mode)) clearMode(mode);
    unsay();
  }

  // Which of these modes' looks would be lost, and that said, or null where
  // none would. A theme another browser keeps (#1051) isn't one this browser
  // can put back either. Both looks are said as one where they're the same.
  // `is`: what they are, without that they go.
  function wouldLose(modes: readonly Mode[]): { lost: Mode[]; one: boolean; is: string; says: string } | null {
    if (look.waiting) return waitingLost(modes);
    const lost = hydrated ? modes.filter(ownLook) : [];
    if (lost.length === 0) return null;
    const from = lost.map((mode) => nameFromElsewhere(lookNames, mode, customThemes));
    const is = from.map((name, i) => {
      const made = baseName(base(lost[i]));
      return name ? `${name}, a theme saved in another browser, not this one,` : made ? `${made} with changes that aren't saved as a theme,` : "your own, not saved as a theme,";
    });
    const one = is.every((x) => x === is[0]);
    const bare = is.map((x) => x.replace(/,$/, ""));
    return {
      lost,
      one,
      is: one ? `Your ${lost.length === 2 ? "" : `${lost[0]} `}look is ${bare[0]}.` : `Your ${lost[0]} look is ${bare[0]}, and your ${lost[1]} look is ${bare[1]}.`,
      says: one
        ? `Your ${lost.length === 2 ? "" : `${lost[0]} `}look is ${is[0]} ${from[0] ? "so here it" : "and"} can't be recovered once replaced.`
        : `Your ${lost[0]} look is ${is[0]} and your ${lost[1]} look is ${is[1]} so here they can't be recovered once replaced.`,
    };
  }

  // The same where theirs waits (#1371): what goes, that it's for good, and
  // what stays, in that order. "Is kept until making your own is on again. This
  // lets it go for good" read as if it went then.
  function waitingLost(modes: readonly Mode[]): ReturnType<typeof wouldLose> {
    const going = modes.flatMap((mode) => {
      const is = hydrated ? waits(mode) : null;
      return is && is.saved !== "here" ? [{ mode, ...is }] : [];
    });
    if (going.length === 0) return null;
    const lost = going.map((g) => g.mode);
    const [first, second] = going;
    const one = !second || (first.name === second.name && first.saved === second.saved);
    const called = ({ mode, name }: (typeof going)[number], both = false) => {
      const look = both ? "look" : `${mode} look`;
      return name ? `your ${look}, ${name}` : `the ${look} you made`;
    };
    const is = one ? called(first, !!second) : `${called(first)}, and ${called(second)}`;
    const end = is.endsWith("you made") ? "" : ",";
    const away = going.filter((g) => g.saved === "elsewhere");
    const says =
      away.length === going.length
        ? ` will be gone from here: ${one ? "it's" : "they're"} saved in another browser, not in this one.`
        : ` will be gone for good, even if making your own is on again.${away.length ? ` ${away[0].name} is saved in another browser, not in this one.` : ""}`;
    // The one that isn't pressed for.
    const stays = modes.length > 1 ? "" : ` Your ${otherMode(modes[0])} look ${waits(otherMode(modes[0])) ? "is still kept" : "stays as it is"}.`;
    const all = `${is[0].toUpperCase()}${is.slice(1)}${end}${says}${stays}`;
    return { lost, one, is: all, says: all };
  }

  const [draft, setDraft] = useState<ThemeColors>(DEFAULT_DRAFT);
  // What came of the last thing done with your themes: a code copied or
  // pasted, a link, an import, or an admin's "set as site theme" and "add to
  // site themes". One line for them all, so the last import's isn't still
  // there beside the next thing's (#1197).
  // Counted, so the same words said again are heard again. `wrong`: what was
  // asked for wasn't done, which looks like it (#1353).
  const [status, setStatus] = useState<{ text: string; n: number; wrong: boolean }>({ text: "", n: 0, wrong: false });
  const say = (text: string, wrong = false) => setStatus((s) => ({ text, n: s.n + 1, wrong }));
  // Taken away, where it isn't so any more, or is of a theme before the one
  // that's put on now (#1353): with nothing new said, the page stays where it
  // is.
  const unsay = () => setStatus((s) => ({ ...s, text: "" }));
  const [promoting, setPromoting] = useState(false);
  // An admin's "add to site themes" (#334).
  const [addingToGallery, setAddingToGallery] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Whether the accent editor shows one color well or a from→to pair. Solid is
  // just a gradient with two equal stops, so this is purely a UI simplification
  // for the common "I want one color" case: read off the accent, which a
  // reload brings in after the first draw (#937: it said Gradient, with two
  // of the same color), unless Gradient was asked for on that very accent.
  const accentStyle: "gradient" | "solid" =
    activeAccent.from.toLowerCase() === activeAccent.to.toLowerCase() && asGradient !== accentKey(editMode, activeAccent.from, activeAccent.to) ? "solid" : "gradient";

  // Keep the pickers in sync with the edit mode's colorset. Background/text come
  // from what that mode wears, the site's own where nothing's chosen: they
  // showed the app's, and changing one stored the other (#1353);
  // activeAccent resolves for the edit mode too.
  const { background: wornBackground, foreground: wornForeground } = colorsFor(editMode);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft({ background: wornBackground, foreground: wornForeground, accentFrom: activeAccent.from, accentTo: activeAccent.to });
  }, [wornBackground, wornForeground, editMode, activeAccent]);

  // Auto-pair (#332): a whole palette from the accent being edited — surfaces
  // tinted toward its hue, ink and the second stop fitted for contrast, and
  // the status colors to match — for both modes at once, applied like a
  // palette tile so it's one undoable step.
  function autoPair(hueShift?: number) {
    const derived = derivePalette(draft.accentFrom, hueShift === undefined ? {} : { hueShift });
    wearPalette({ dark: derived.dark, light: derived.light }, undefined, { dark: derived.status, light: derived.statusLight });
  }

  // Sharing as text (#329): a saved theme as a code on the clipboard, a
  // pasted code (or link) adopted into the saved list and applied, and a
  // /account#theme=<code> link (or an older /you or /settings one) handled once on arrival.
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  // A saved theme is copied as it's saved, not as the look on screen,
  // which may be changed and unsaved (#660).
  // `as`: the code, or a link to this site that offers it (#1371).
  async function copyTheme(saved: CustomTheme, as: "code" | "link") {
    const code = encodeThemeCode(saved, uploaded);
    const text = as === "link" ? `${window.location.origin}/account#theme=${code}` : code;
    try {
      await navigator.clipboard.writeText(text);
      say(
        as === "link"
          ? `Copied a link to “${saved.name}”. Whoever opens it here is asked whether to put it on.`
          : `Copied “${saved.name}” as a code — paste it into another browser's theme builder.`
      );
    } catch {
      // No clipboard (plain HTTP, denied): show it to copy by hand.
      setPasteText(text);
      setPasteOpen(true);
      say(`Couldn't reach the clipboard — the ${as} is in the box, ready to copy.`);
    }
  }
  // The theme in the box, or what's wrong with what's there (#1197).
  function readPasted(): CustomTheme | null {
    const theme = decodeThemeCode(pasteText);
    if (!theme) say(isThemeCode(pasteText) ? "That code is damaged or cut short. Copy all of it again, then paste it here." : "That isn't a theme code. One starts with “ctc1.”", true);
    return theme;
  }
  const notHere = (font: FontAskedFor) => !uploaded.some((f) => f.id === font.id);
  // How a theme differs from the code it came in: a part this version
  // doesn't have (#1353), which had another in its place with no word of it,
  // a font uploaded where it was made, which stays there (#825), and a name
  // that's cut or isn't there.
  function lacks(code: string): string {
    const { cut, unnamed, missing, fonts } = themeCodeNotes(code);
    const gone = fonts.filter(notHere);
    return [
      missing.length > 0 && ` It has ${listed(missing)} this version doesn't have, so it looks different here.`,
      gone.length > 0 && ` It uses ${goneFonts(gone)}.`,
      cut && ` Its name had more than ${THEME_NAME_MAX} characters, so the end of it is cut.`,
      unnamed && " It came without a name.",
    ]
      .filter(Boolean)
      .join("");
  }
  // Who else sees a theme on every page: the hosts of its wallpapers. Of a
  // file's themes, which it doesn't put on, by name (#1371).
  function hostsNote(theme: CustomTheme): string {
    const hosts = sharedThemeHosts(theme, window.location.host);
    if (hosts.length === 0) return "";
    const [what, it] = hosts.length > 1 ? ["wallpapers", "them"] : ["a wallpaper", "it"];
    return ` It uses ${what} hosted at ${hosts.join(" and ")}, which will see this browser load ${it} on every page.`;
  }
  function hostsOf(themes: readonly CustomTheme[]): string {
    const from = themes.filter((t) => sharedThemeHosts(t, window.location.host).length > 0);
    const hosts = [...new Set(from.flatMap((t) => sharedThemeHosts(t, window.location.host)))];
    if (hosts.length === 0) return "";
    const [what, it] = hosts.length > 1 || from.length > 1 ? ["wallpapers", "them"] : ["a wallpaper", "it"];
    const where = listed(hosts.length > 3 ? [...hosts.slice(0, 3), `${hosts.length - 3} more`] : hosts);
    return `${named(from.map((t) => t.name))} ${from.length === 1 ? "uses" : "use"} ${what} hosted at ${where}, which will see this browser load ${it} on every page while ${from.length === 1 ? "it's" : "one's"} on.`;
  }
  // Saved among yours, and put on: a theme, from the code it came in.
  function takeTheme(theme: CustomTheme, code: string): CustomTheme | null {
    const taken = adoptTheme(theme);
    const adopted = taken?.theme ?? null;
    say(
      adopted
        ? `Applied “${adopted.name}”${adopted.id === theme.id ? " and saved it to your themes" : ""}.${lacks(code)}${besideWords(taken?.beside ?? [])}`
        : "Couldn't save the theme — your browser is blocking local storage (private mode or full storage).",
      !adopted
    );
    if (adopted) {
      setPasteText("");
      setPasteOpen(false);
    }
    return adopted;
  }
  // The link form: offered once the stored look has hydrated (this hook's
  // own mount effect runs before PrefsProvider's, when the saved list is
  // still the empty SSR state and would be clobbered), through latest-value
  // refs so the adopt sees the loaded list, and cleared from the address bar
  // first so a reload doesn't offer it again. Nothing is applied or saved
  // until the visitor accepts (#413): a code can carry a wallpaper hosted
  // anywhere, and once saved that image loads on every page view and reports
  // each visit to its host, so the prompt names such a host.
  const takeThemeRef = useRef(takeTheme);
  useEffect(() => {
    takeThemeRef.current = takeTheme;
  });
  function offerLink(hash: string) {
    if (visitorTheming !== "all") {
      say("You can pick only from the site's own themes here, so the theme in that link wasn't put on.", true);
      return;
    }
    const theme = decodeThemeCode(hash);
    if (!theme) {
      say(isThemeCode(hash) ? "That link's theme code is damaged or cut short, so your look is as it was. Ask for the link again." : "That link doesn't carry a theme code.", true);
      return;
    }
    const risk = wouldLose(BOTH);
    const message =
      "It will be saved to your themes and put on, in dark and light, replacing your current look." +
      (risk ? ` ${risk.says}` : "") +
      lacks(hash) +
      hostsNote(theme) +
      (sharedThemeHosts(theme, window.location.host).length > 0 ? " The picture here goes without it." : "");
    void confirm({
      title: `Apply the theme “${theme.name}” from this link?`,
      picture: createElement(OfferedTheme, { theme, mode: resolvedMode }),
      message,
      unasked: true,
      confirmLabel: "Apply and save",
      danger: risk !== null,
    }).then((ok) => {
      if (ok) takeThemeRef.current(theme, hash);
      else say("Left your look as it was.");
    });
  }
  const offerLinkRef = useRef(offerLink);
  useEffect(() => {
    offerLinkRef.current = offerLink;
  });
  // One pasted over the address of the page that's open doesn't load it
  // again, and nothing happened (#1371).
  useEffect(() => {
    if (!hydrated) return;
    const read = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#theme=")) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      // The URL is the external system here; what follows is the outcome of
      // reading it, once.
      offerLinkRef.current(hash);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [hydrated]);

  function updateBase(key: "background" | "foreground", value: string) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    setBaseColors(next.background, next.foreground, editMode === "dark");
  }

  function updateAccent(key: "accentFrom" | "accentTo", value: string) {
    const next =
      accentStyle === "solid"
        ? { ...draft, accentFrom: value, accentTo: value }
        : { ...draft, [key]: value };
    setDraft(next);
    // Two ends that meet while one is being picked are still two.
    if (accentStyle === "gradient") setAsGradient(accentKey(editMode, next.accentFrom, next.accentTo));
    setAccentOverride({ from: next.accentFrom, to: next.accentTo }, editMode);
  }

  function chooseAccentStyle(style: "gradient" | "solid") {
    setAsGradient(style === "gradient" ? accentKey(editMode, activeAccent.from, activeAccent.to) : null);
    // Collapsing to solid keeps the start color; going back to gradient brings
    // a palette's second color back, and else changes nothing until an end
    // color is picked.
    if (style === "gradient" && solidIn(editMode)) {
      const p = paletteOf(colorsFor(editMode), editMode)?.[editMode];
      if (p) setAccentOverride({ from: p.accentFrom, to: p.accentTo }, editMode);
    }
    if (style === "solid" && draft.accentFrom !== draft.accentTo) {
      const next = { ...draft, accentTo: draft.accentFrom };
      setDraft(next);
      setAccentOverride({ from: next.accentFrom, to: next.accentTo }, editMode);
    }
  }

  // Two saved themes can share a name — saves before 1.9.3 could, and an
  // import still can (it skips only exact copies) — so flag it, keeping Save's
  // update-in-place unambiguous (#144).
  const nameCounts = new Map<string, number>();
  for (const t of customThemes) {
    const key = t.name.trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  const hasDuplicateNames = [...nameCounts.values()].some((n) => n > 1);
  // Alike for having been cut to 40 characters, as 3.8.0 kept them (#1094).
  const cutNamesShared = [...nameCounts].some(([name, n]) => n > 1 && name.length <= 40 && name.endsWith("…"));

  // Snapshot a saved theme into the site default every visitor sees (#142).
  // The field mapping lives in lib/prefs.ts (siteThemeFromCustomTheme), where
  // a test pins it against the settings schema. The API is admin-gated; the
  // button only renders when the server said this session is an admin.
  // `changed`: it's on, and changed since it was saved, here as in Add to
  // site themes.
  async function promoteTheme(t: CustomTheme, changed = false) {
    if (!promote || promoting) return;
    const ok = await confirm({
      title: `Make “${t.name}” the site theme?`,
      message:
        "This look becomes the default every visitor sees, in both light " +
        `and dark${changed ? ", as you last saved it, without the changes since" : ""}. It's a copy — later edits to this saved theme won't ` +
        "follow — and visitors' own customizations still apply on top. " +
        "Site look calls it “Custom”: for it to keep its name, use Add to " +
        "site themes, then choose it there." +
        (themeSchedule ? " Day and night is on, and a theme set for the time of day shows instead of this one." : ""),
      confirmLabel: "Set site theme",
    });
    if (!ok) return;
    setPromoting(true);
    try {
      await saveSettingsPatch(
        { theme: siteThemeFromCustomTheme(t, promote.siteMode, promote.own) },
        { fallback: "Couldn't set the site theme." }
      );
      say(`“${t.name}” is now the site theme.`);
      siteChanged();
    } catch (e) {
      say(e instanceof Error ? e.message : "Couldn't set the site theme.", true);
    } finally {
      setPromoting(false);
    }
  }

  // Put a saved theme in the site's theme gallery (#334), as a theme of the
  // admin's own every visitor can pick: both modes' design, scene and
  // colors, and its tune, fonts, status colors and wallpapers. A copy — later
  // edits to the saved theme don't follow; the Themes tab edits the gallery
  // one. The whole gallery is read and written back, as the admin Themes tab
  // does, with the name made unique among the packs.
  async function addToGallery(t: CustomTheme, changed = false) {
    if (!promote || addingToGallery) return;
    // What it'll be called there (#1094), by the themes on the page: asked at
    // the press, as a question that waited for an answer from the site could
    // open over something else.
    const told = uniquePackName(t.name, packs.map((p) => p.name));
    const short = uniquePackName(t.name, []);
    const why = [short !== t.name && "a site theme's name has 40 characters at most", told !== short && `one there has ${short === t.name ? "its" : "that"} name already`].filter(Boolean).join(", and ");
    const ok = await confirm({
      title: `Add “${t.name}” to the site's themes?`,
      message:
        (told === t.name ? "" : `It'll be called “${told}” there, as ${why}. `) +
        (changed ? "It's added as you last saved it, without the changes since. " : "") +
        "Every visitor can then pick it in their theme builder, and it can be " +
        "edited in Admin → Themes. It's a copy — later edits to this saved " +
        "theme won't follow.",
      confirmLabel: "Add to site themes",
    });
    if (!ok) return;
    setAddingToGallery(true);
    say(`Adding “${t.name}” to the site's themes…`);
    try {
      const res = await fetch("/api/themes");
      if (!res.ok) throw new Error("Couldn't read the site's themes.");
      const gallery = resolveThemeGallery((await res.json()) as ThemeEntryConfig[]);
      const name = uniquePackName(t.name, gallery.map((r) => r.pack.name));
      const stored: ThemeEntryConfig[] = gallery.map((r) =>
        r.entry ? { ...r.entry, key: r.key, builtin: r.builtin } : { key: r.key, builtin: r.builtin }
      );
      const pack = packFromCustomTheme(t);
      stored.push({ key: newThemeEntryKey(), ...pack, name });
      const put = await fetch("/api/themes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stored),
      });
      if (!put.ok) {
        const data = await put.json().catch(() => null);
        throw new Error(apiErrorMessage(data, "Couldn't add it to the site's themes."));
      }
      // One that's hidden from visitors, or new since, isn't on the page.
      say(`“${name}” is now one of the site's themes.${name === told ? "" : ` One there had the name “${told}” already.`}`);
      // The site's themes are the page's, from the server: it showed the new
      // one only once it was reloaded (#1197).
      siteChanged();
    } catch (e) {
      // The browser's own words for no answer are "Failed to fetch".
      say(e instanceof TypeError ? `Couldn't reach the server, so “${t.name}” isn't added. Try again.` : e instanceof Error ? e.message : "Couldn't add it to the site's themes.", true);
    } finally {
      setAddingToGallery(false);
    }
  }

  // Download the saved themes as a JSON file the visitor can carry to another
  // browser (or back it up).
  function exportThemes() {
    downloadJson("ctrlcenter-themes.json", themesExport(customThemes, uploaded));
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset first so picking the same file again still fires onChange.
    e.target.value = "";
    if (!file) return;
    let read: ReturnType<typeof parseThemesExport>;
    try {
      read = parseThemesExport(JSON.parse(await file.text()));
    } catch {
      say("That file can't be read: it's damaged, cut short, or not a themes export. Nothing was imported.", true);
      return;
    }
    const { themes, unreadable, unreadableNames, cut, unnamed, missing, fonts } = read;
    // Which they are, as far as they have names (#1353).
    const which = unreadableNames.length > 0 ? ` (${named(unreadableNames, unreadable)})` : "";
    if (themes.length === 0) {
      say(
        unreadable === 0
          ? "That file doesn't contain any saved themes."
          : `Nothing was imported: ${unreadable === 1 ? "the one theme in that file can't be read" : `none of the ${unreadable} themes in that file can be read`}${which}.`,
        true
      );
      return;
    }
    const taken = importNamedThemes(themes);
    if (taken === null) {
      say("Couldn't import — your browser is blocking local storage (private mode or full storage).", true);
      return;
    }
    // What was left out, and why: "Imported 38 themes." of 40 said neither.
    // The rest is of the ones taken in alone (#1353): "Untitled theme" was
    // said of one that was left out.
    const { renamed, beside } = taken;
    const added = taken.added.length;
    const had = themes.length - added - renamed;
    const isIn = (id: string) => taken.added.some((t) => t.id === id);
    const cutIn = cut.filter(isIn).length;
    const unnamedIn = taken.added.filter((t) => unnamed.includes(t.id)).map((t) => t.name);
    const lacking = taken.added.filter((t) => missing[t.id]);
    const fontless = taken.added.filter((t) => fonts[t.id]?.some(notHere));
    const gone = fontless.flatMap((t) => fonts[t.id].filter(notHere));
    const left = [had && `${had} already in your themes`, unreadable && `${unreadable} that can't be read${which}`].filter(Boolean).join(" and ");
    const said = [
      added > 0 && `Imported ${added} theme${added === 1 ? "" : "s"}.`,
      renamed > 0 && `Gave ${renamed} you already have ${renamed === 1 ? "its whole name" : "their whole names"}.`,
      !added && !renamed && "Nothing new to import.",
      left && `Left out ${left}.`,
      cutIn > 0 && `${cutIn === 1 ? "A name" : `${cutIn} names`} had more than ${THEME_NAME_MAX} characters, so the end is cut.`,
      unnamedIn.length > 0 && `${unnamedIn.length === 1 ? "One came without a name, so it's" : `${unnamedIn.length} came without a name, so they're`} called ${named(unnamedIn)}.`,
      lacking.length === 1 && `${named([lacking[0].name])} has ${listed(missing[lacking[0].id])} this version doesn't have, so it looks different here.`,
      lacking.length > 1 && `${named(lacking.map((t) => t.name))} have parts this version doesn't have, so they look different here.`,
      fontless.length > 0 && `${named(fontless.map((t) => t.name))} ${fontless.length === 1 ? "uses" : "use"} ${goneFonts(gone, fontless.length)}.`,
      hostsOf(taken.added),
    ];
    say(said.filter(Boolean).join(" ") + besideWords(beside));
  }

  // The reader's own density, set above in My account, which Use the site's
  // theme takes too (#1371): said there, or "" where it's as the site's.
  function ownDensitySaid(): string {
    const [dark, light] = (["dark", "light"] as const).map((m) => {
      const own = look.ownDensity(m);
      return own !== null && own !== siteParts.densityFor(m) ? DENSITIES.find((x) => x.id === own)!.name : "";
    });
    if (!dark && !light) return "";
    return `Your own density${dark === light ? `, ${dark},` : ""} goes back to the site's too.`;
  }

  return {
    ownDensitySaid,
    // Whether the stored look has loaded (#745): until then, the mode on
    // screen is known only to the inline theme script, so what's chosen
    // for, and what's worn, aren't claimed.
    hydrated,
    chosenFor,
    designFor,
    setDesign,
    sceneFor,
    setScene: chooseScene,
    fontFor,
    defaultFontFor,
    setFont,
    tuneFor,
    setTune,
    sceneFxFor,
    setSceneFx,
    colorsFor,
    headingFontFor,
    setHeadingFont,
    densityFor,
    setDensity: setLookDensity,
    typographyFor,
    defaultTypographyFor,
    setTypography,
    iconsFor,
    setIconPart: changeIcons,
    statusFor,
    setStatusColors,
    safe,
    toggleSafe,
    wallpaperFor,
    setWallpaper,
    applyPack: (pack: ThemePack, mode: Mode) => {
      applyPack(pack, mode);
      unsay();
    },
    // A new theme (#1390): the blank one on both looks, marked as new until
    // it's saved or another goes on, and what it replaced, to go back to.
    startNew: (): Kept => {
      const kept = { look: keepLook(), base: { dark: base("dark"), light: base("light") } };
      for (const mode of BOTH) applyPack(BLANK, mode, true);
      unsay();
      return kept;
    },
    isNew,
    changedNew,
    // A new theme back as it started, on these looks: its Undo (#1390's
    // third try-out, where Undo took off a palette and left the cards and
    // scene picked since, saying it was blank again).
    blankAgain: (modes: readonly Mode[]) => {
      for (const mode of modes) applyPack(BLANK, mode, true);
      unsay();
    },
    goneSince,
    dropNew,
    customThemes,
    activeAccent,
    // On both looks, or one of them.
    applyNamedTheme: (id: string, mode?: Mode) => {
      applyNamedTheme(id, mode);
      unsay();
    },
    deleteNamedTheme,
    saveNamedTheme,
    // What was said of a theme had its old name (#1353).
    renameNamedTheme: (id: string, name: string) => {
      const ok = renameNamedTheme(id, name);
      if (ok) unsay();
      return ok;
    },
    packActive,
    base,
    changedIn,
    arrived,
    goesAlong,
    putBack,
    // The one theme a mode is wearing, whatever else has the same look (#1197).
    worn: (mode: Mode) => worn(look, packs, mode),
    // The theme a mode is, in a palette's colors (#937), and what the look
    // goes by: a theme, one in a palette's colors, or null.
    recolored: recoloredIn,
    ownLook,
    wouldLose,
    takeOffPalette,
    onlyPalette,
    // Whether Undo can put back a mode's look as it was before a palette, and
    // the palette its colors are.
    canUndoPalette,
    paletteOn: (mode: Mode) => paletteOf(colorsFor(mode), mode),
    asWorn,
    lookLabel: (mode: Mode) => lookLabel(look, packs, mode),
    // The theme a mode has as it was before an update (#1381).
    before: (mode: Mode) => wornBefore(look, packs, mode),
    savedIn: (t: CustomTheme, mode: Mode) => wearsSaved(look, t, mode),
    paletteActive,
    applyPalette,
    resetTheme,
    setPreviewMode,
    confirm,
    editMode,
    sceneFrom,
    sceneTo,
    draft,
    status,
    say,
    unsay,
    promoting,
    addingToGallery,
    pasteOpen,
    setPasteOpen,
    pasteText,
    setPasteText,
    copyTheme,
    readPasted,
    hostsNote,
    takeTheme,
    waits,
    autoPair,
    fileInputRef,
    accentStyle,
    updateBase,
    updateAccent,
    chooseAccentStyle,
    hasDuplicateNames,
    cutNamesShared,
    promoteTheme,
    addToGallery,
    exportThemes,
    handleImportFile,
  };
}

export type ThemeDraft = ReturnType<typeof useThemeDraft>;
export type KeptLook = ReturnType<ThemeDraft["startNew"]>;
