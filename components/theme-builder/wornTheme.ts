import {
  BASE_THEMES,
  DEFAULT_SCENE_FX,
  asBefore,
  colorSetsEqual,
  fromBefore,
  hadBefore,
  packBefore,
  packByColors,
  packDesign,
  packFont,
  packHeadingFont,
  packKey,
  packScene,
  packTypography,
  sceneFxEqual,
  statusAlike,
  tunesEqual,
  wallpaperEqual,
  type ColorSet,
  type ModeColors,
  type Palette,
  type SceneFx,
  type SceneId,
  type ThemePack,
} from "@/lib/theme";
import { iconsEqual } from "@/lib/icon-style";
import { typographyEqual } from "@/lib/typography";
import { GONE_REF, NEW_REF, SITE_REF, beforeRef, nameFromElsewhere, packRef, savedRef, themeIcons, type CustomTheme } from "@/lib/prefs";
import type { LookParts, LookValue } from "../prefs/useLook";
import type { Mode } from "../prefs/themeApply";
import { isSheet } from "./sceneFamilies";

// Which theme a mode's look is, read from what's on the page: the builder
// marks its tiles by it, and My account names the look by it. Its own
// reading of what's stored called a theme that differed only by its font by
// the name of the one it was made from (#823).

// Whether a mode matches a site theme exactly: design, scene, colors, tune,
// fonts, type settings, icons, status colors and wallpaper (#328, #824, #832), light
// mode by the theme's own fonts and type where it has them (#1265). What
// the theme leaves out is the site's own (#1289), as when it's put on. With
// `under`, a palette over it: everything but the colors (#937).
export function wearsPack(look: LookParts, p: ThemePack, mode: Mode, under?: Pick<Palette, "intensity">): boolean {
  const dark = mode === "dark";
  const scene = packScene(p, dark);
  return (
    look.designFor(mode) === packDesign(p, dark) &&
    look.sceneFor(mode) === scene &&
    (under !== undefined || colorSetsEqual(look.colorsFor(mode), p[mode])) &&
    tunesEqual(look.tuneFor(mode), p.tune ?? null) &&
    sceneFxEqual(look.sceneFxFor(mode), sceneFxUnder(null, scene, under)) &&
    look.fontFor(mode) === (packFont(p, dark) ?? look.ownFontFor(mode)) &&
    look.headingFontFor(mode) === (packHeadingFont(p, dark) ?? look.ownHeadingFontFor(mode)) &&
    typographyEqual(look.typographyFor(mode), packTypography(p, dark) ?? look.ownTypographyFor(mode)) &&
    // The site's icons are one set for both modes (#832), its default
    // theme's: a separate light theme is still the one its light mode wears.
    (hasPackIcons(look, p, mode) || (!dark && look.iconsFromSite(mode))) &&
    statusAlike(look.statusFor(mode), dark ? p.status : p.statusLight ?? p.status, mode) &&
    wallpaperEqual(look.wallpaperFor(mode), (dark ? p.wallpaper : p.wallpaperLight ?? p.wallpaper) ?? null)
  );
}

const hasPackIcons = (look: LookParts, p: ThemePack, mode: Mode) => iconsEqual(look.iconsFor(mode), p.icons ?? look.ownIconsFor(mode));

// The same, or as it was before an update gave it another look (#1381): put on
// before that, or the site's from before it, it's the update's doing and
// nobody's changes.
const wearsBefore = (look: LookParts, p: ThemePack, mode: Mode, under?: Pick<Palette, "intensity">): boolean => {
  const was = packBefore(p);
  return was !== undefined && wearsPack(look, was, mode, under);
};
export const wearsEither = (look: LookParts, p: ThemePack, mode: Mode, under?: Pick<Palette, "intensity">): boolean =>
  wearsPack(look, p, mode, under) || wearsBefore(look, p, mode, under);
// The site themes that a mode is under a palette, or with its accent Solid, as
// they are or as they were before.
const packsUnder = (look: LookParts, packs: readonly ThemePack[], mode: Mode, under: Pick<Palette, "intensity">) =>
  packs
    .filter((p) => wearsEither(look, p, mode, under) && atPackDensity(look, p, mode))
    .map((pack) => ({ kind: "pack" as const, pack, before: !wearsPack(look, pack, mode, under) }));

// Whether a mode has the density of a site theme that sets one (#1297). Not
// part of wearing it: a density chosen beside a theme stays when another
// theme is picked, and one set in the theme builder is a press to have again
// (#1371), so there's no look to lose, and the theme is still the one that's
// on. It's what tells two themes apart that differ by it alone,
// and a change that Undo takes back.
export const atPackDensity = (look: LookParts, p: ThemePack, mode: Mode): boolean =>
  p.density === undefined || look.densityFor(mode) === p.density;

// The site themes that have a mode's look: more than one where they're the same,
// and those with its icons, then those at its density, before others. A theme of your own that differs
// from a site theme by its density alone is the one worn, not both.
function packsAlike(look: LookValue, packs: readonly ThemePack[], mode: Mode): ThemePack[] {
  const alike = packs.filter((p) => wearsPack(look, p, mode));
  const drawn = alike.filter((p) => hasPackIcons(look, p, mode));
  const worn = drawn.length > 0 ? drawn : alike;
  const exact = worn.filter((p) => atPackDensity(look, p, mode));
  if (exact.length > 0) return exact;
  return worn.length > 0 && look.customThemes.some((t) => wearsSaved(look, t, mode)) ? [] : worn;
}

// A theme a mode could be wearing: a site's, or one of yours. `before`: the
// site's as it was before an update gave it another look (#1381).
export type Worn = { kind: "pack"; pack: ThemePack; theme?: undefined; before?: boolean } | { kind: "saved"; pack?: undefined; theme: CustomTheme; before?: undefined };
const refTo = (w: { pack?: ThemePack; theme?: CustomTheme; before?: boolean }): string | undefined =>
  w.pack ? (w.before ? beforeRef : packRef)(packKey(w.pack)) : w.theme && savedRef(w.theme.id);
export const refOf = (w: Worn): string => refTo(w)!;
const asPack = (pack: ThemePack) => ({ kind: "pack" as const, pack });
const asSaved = (theme: CustomTheme) => ({ kind: "saved" as const, theme });

// Which of the themes a mode's look could be it is (#1197): the one last put
// on; for a look from before that was kept, one of yours by the name it was
// put on under, or else the first, the site's before yours. All of them were
// marked as in use, and Edit opened the first: a site copy of a theme of
// yours, where yours couldn't be reached at all. None, once the one put on
// has been deleted, nor for a new theme (#1390), which is its own whatever
// has the same parts: the admin's New theme, added unchanged, was the one on.
function theOne<T extends { pack?: ThemePack; theme?: CustomTheme; before?: boolean }>(look: LookValue, found: readonly T[], mode: Mode): T | null {
  const ref = look.putOn[mode];
  if (ref === GONE_REF || ref === NEW_REF) return null;
  const name = look.lookNames[mode];
  return (
    found.find((f) => ref !== undefined && refTo(f) === ref) ??
    found.find((f) => name !== undefined && f.theme?.name === name) ??
    found.at(0) ??
    null
  );
}

// The theme of yours or the site's that a mode's look was last put on from,
// where it's here.
function putOnFrom(look: LookValue, packs: readonly ThemePack[], ref: string | null | undefined): Worn | null {
  if (!ref) return null;
  const pack = packs.find((p) => packRef(packKey(p)) === ref || beforeRef(packKey(p)) === ref);
  const theme = pack ? undefined : look.customThemes.find((t) => savedRef(t.id) === ref);
  if (!pack) return theme ? asSaved(theme) : null;
  // As it was, unless the site's own has gone back to that since.
  return { ...asPack(pack), before: ref === beforeRef(packKey(pack)) && packBefore(pack) !== undefined };
}

// The theme a mode is wearing, one alone, or null where it's none of them.
// One that was put on and changed since isn't another that now has the same
// look (#1353): a copy of Mariana in another density went by Mariana's name,
// with neither Undo nor Save.
export function worn(look: LookValue, packs: readonly ThemePack[], mode: Mode): Worn | null {
  const is = theOne<Worn>(look, [...packsAlike(look, packs, mode).map(asPack), ...look.customThemes.filter((t) => wearsSaved(look, t, mode)).map(asSaved)], mode);
  const from = putOnFrom(look, packs, look.putOn[mode]);
  return is && from && refOf(from) !== refOf(is) ? null : is;
}

// Whether any theme here has a mode's look, worn or not: one press has it back.
export const heldByAny = (look: LookValue, packs: readonly ThemePack[], mode: Mode): boolean =>
  packs.some((p) => wearsPack(look, p, mode)) || look.customThemes.some((t) => wearsSaved(look, t, mode));

// The name of the theme a mode's density is from (#1297): a site theme that
// sets one, or one of your own. Null where it's the site's, or chosen by
// itself.
export function densitySetBy(look: LookValue, packs: readonly ThemePack[], mode: Mode): string | null {
  const w = worn(look, packs, mode);
  if (w?.kind !== "pack") return w?.theme.name ?? null;
  // Another with the same look only where it isn't known which was put on.
  const could = look.putOn[mode] === refOf(w) ? [w.pack] : [w.pack, ...packsAlike(look, packs, mode)];
  return could.find((p) => p.density && atPackDensity(look, p, mode))?.name ?? null;
}

// The same of a theme of your own, which has every part, the density and
// the type settings too.
export function wearsSaved(look: LookValue, t: CustomTheme, mode: Mode, under?: Pick<Palette, "intensity">): boolean {
  const dark = mode === "dark";
  const scene = dark ? t.scene : t.sceneLight;
  return (
    look.designFor(mode) === (dark ? t.design : t.designLight) &&
    look.sceneFor(mode) === scene &&
    look.fontFor(mode) === (dark ? t.font : t.fontLight) &&
    (under !== undefined || colorSetsEqual(look.colorsFor(mode), t[mode])) &&
    tunesEqual(look.tuneFor(mode), dark ? t.tune : t.tuneLight) &&
    sceneFxEqual(look.sceneFxFor(mode), sceneFxUnder(dark ? t.sceneFx : t.sceneFxLight, scene, under)) &&
    look.headingFontFor(mode) === ((dark ? t.headingFont : t.headingFontLight) ?? null) &&
    look.densityFor(mode) === ((dark ? t.density : t.densityLight) ?? "comfortable") &&
    typographyEqual(look.typographyFor(mode), dark ? t.typography : t.typographyLight) &&
    iconsEqual(look.iconsFor(mode), themeIcons(t, dark)) &&
    statusAlike(look.statusFor(mode), dark ? t.status : t.statusLight, mode) &&
    wallpaperEqual(look.wallpaperFor(mode), (dark ? t.wallpaper : t.wallpaperLight) ?? null)
  );
}

// The name of the theme a mode is wearing: a site theme, one of yours (kept
// here, or in another browser, #1051), or null where it's none of them.
export function wornTheme(look: LookValue, packs: readonly ThemePack[], mode: Mode): string | null {
  const w = worn(look, packs, mode);
  return (w?.pack ?? w?.theme)?.name ?? (look.chosenFor(mode) ? nameFromElsewhere(look.lookNames, mode, look.customThemes) : null);
}

// A scene's effects under a palette: a high contrast one turns the scene
// down to its own intensity (#835), but not a still sheet, which is as
// faint already and would be gone.
export function sceneFxUnder(fx: SceneFx | null | undefined, scene: SceneId, palette?: Pick<Palette, "intensity">): SceneFx | null {
  const cap = palette?.intensity;
  const own = fx ?? DEFAULT_SCENE_FX;
  return cap === undefined || isSheet(scene) || own.intensity <= cap ? (fx ?? null) : { ...own, intensity: cap };
}

// The palette a mode's colors are: as it comes, or with the first of its
// accents alone, where the accent is Solid (#937).
export function paletteOf(colors: ColorSet, mode: Mode): Palette | null {
  return (
    BASE_THEMES.find((p) => {
      const cs = p[mode];
      return colorSetsEqual(colors, cs) || colorSetsEqual(colors, { ...cs, accentTo: cs.accentFrom });
    }) ?? null
  );
}

// A mode in a palette's colors that's otherwise a theme (#937): which
// palette, and the theme under it. One press of each has it back, so it
// goes by both their names and isn't a look that could be lost. `site`:
// only the colors were chosen, over the site's own look.
export type Recolored = { palette: Palette; name: string; colors: ColorSet; sceneFx: SceneFx | null } & (
  | { kind: "pack"; pack: ThemePack; theme?: undefined; before?: boolean }
  | { kind: "saved"; pack?: undefined; theme: CustomTheme; before?: undefined }
  | { kind: "site"; pack?: ThemePack; theme?: undefined; before?: boolean }
);

// The theme a mode is wearing, as a palette over it keeps it (#937): a site
// theme's gallery key or a saved one's id, or "site" where nothing's chosen,
// and null for a look none of them holds.
export function themeRef(look: LookValue, packs: readonly ThemePack[], mode: Mode): string | null {
  if (!look.chosenFor(mode)) return SITE_REF;
  const w = worn(look, packs, mode);
  const kept = w ? null : keptBefore(look, packs, mode);
  return w ? refOf(w) : kept && beforeRef(packKey(kept));
}
// The same for a theme whose accent has been made Solid, which a palette
// goes over as that theme: with its colors replaced, that's what's left of
// it, and Undo has the Solid accent back (#937).
export function solidRef(look: LookValue, packs: readonly ThemePack[], mode: Mode): string | null {
  const cs = look.colorsFor(mode);
  const solid = (t: ModeColors) => colorSetsEqual(cs, { ...t[mode], accentTo: t[mode].accentFrom });
  const w = theOne<Worn>(
    look,
    [
      ...packsUnder(look, packs.filter(solid), mode, {}),
      ...look.customThemes.filter((t) => solid(t) && wearsSaved(look, t, mode, {})).map(asSaved),
    ],
    mode
  );
  return w && refOf(w);
}
export const refUnder = (r: Recolored): string => (r.kind === "site" ? SITE_REF : refTo(r)!);

// Which theme is under the palette: the one that was on when it was pressed,
// while the rest of the look is still that theme's. For a look from before
// that was kept, it's the one theme the rest of the look is. Where that's
// more than one, in different colors, it's none of them: a guess would name
// the look after a theme it never was, and put that one back (#937).
export function recolored(look: LookValue, packs: readonly ThemePack[], mode: Mode): Recolored | null {
  // Nor a new theme (#1390), in whatever colors: one of yours that differs
  // from it by those, and the scene it was given, was the theme under them.
  if (!look.hydrated || !look.chosenFor(mode) || look.putOn[mode] === NEW_REF) return null;
  const palette = paletteOf(look.colorsFor(mode), mode);
  if (!palette) return null;
  const known = look.under[mode];
  if (known ? known.theme === null : wornTheme(look, packs, mode) !== null) return null;
  const dark = mode === "dark";
  const here = packsUnder(look, packs, mode, palette);
  // Over the site's look, it's the site's theme that's under it, if it has
  // one, whatever else is drawn alike.
  const site = look.siteUnder(mode);
  if ((!known || known.theme === SITE_REF) && site && sceneFxEqual(look.sceneFxFor(mode), sceneFxUnder(site.sceneFx, look.sceneFor(mode), palette))) {
    const its = here.find((h) => colorSetsEqual(h.pack[mode], site.colors));
    return { kind: "site", pack: its?.pack, before: its?.before, palette, name: its?.pack.name ?? "the site's look", ...site };
  }
  const found: Recolored[] = [
    ...here.filter((h) => !known || known.theme === refOf(h)).map((h) => ({ ...h, palette, name: h.pack.name, colors: h.pack[mode], sceneFx: null })),
    ...look.customThemes
      .filter((t) => (!known || known.theme === savedRef(t.id)) && wearsSaved(look, t, mode, palette))
      .map((theme) => ({ kind: "saved" as const, theme, palette, name: theme.name, colors: theme[mode], sceneFx: (dark ? theme.sceneFx : theme.sceneFxLight) ?? null })),
  ];
  const first = theOne(look, found, mode);
  return first && found.every((f) => colorSetsEqual(f.colors, first.colors)) ? first : null;
}

// The site's theme a mode has with nothing chosen, where it's one of these.
export function siteTheme(look: LookValue, packs: readonly ThemePack[], mode: Mode): ThemePack | undefined {
  const alike = packs.filter((p) => wearsPack(look.siteParts, p, mode));
  return alike.find((p) => atPackDensity(look.siteParts, p, mode)) ?? alike[0];
}
// The site theme that a mode looks like as it was before an update (#1381).
// Not where it's another that was put on, one of yours say, and changed since
// until it looks like that.
export function wornBefore(look: LookValue, packs: readonly ThemePack[], mode: Mode): ThemePack | null {
  const pack = worn(look, packs, mode) ? undefined : packs.find((p) => wearsBefore(look, p, mode));
  if (!pack) return null;
  const [ref, key] = [look.putOn[mode], packKey(pack)];
  const is =
    !look.chosenFor(mode) ||
    (ref === undefined ? look.lookNames[mode] === undefined : ref === SITE_REF ? wearsBefore(look.siteParts, pack, mode) : ref === beforeRef(key) || ref === packRef(key));
  return is ? pack : null;
}
// The same where it's been that all along: put on by then, or the site's. Made
// to look like it since, from the theme as it is now, it's changes, that Undo
// takes back and another theme would lose.
export const keptBefore = (look: LookValue, packs: readonly ThemePack[], mode: Mode): ThemePack | null => {
  const pack = wornBefore(look, packs, mode);
  return pack && look.chosenFor(mode) && look.putOn[mode] === packRef(packKey(pack)) ? null : pack;
};
// Whether a mode looks as the site has it, whatever was chosen on the way.
// Its density counts only where the site's look has one (atPackDensity).
export function asTheSite(look: LookValue, mode: Mode): boolean {
  const site = look.siteParts;
  return (
    look.designFor(mode) === site.designFor(mode) &&
    look.sceneFor(mode) === site.sceneFor(mode) &&
    colorSetsEqual(look.colorsFor(mode), site.colorsFor(mode)) &&
    tunesEqual(look.tuneFor(mode), site.tuneFor(mode)) &&
    sceneFxEqual(look.sceneFxFor(mode), site.sceneFxFor(mode)) &&
    look.fontFor(mode) === site.fontFor(mode) &&
    look.headingFontFor(mode) === site.headingFontFor(mode) &&
    typographyEqual(look.typographyFor(mode), site.typographyFor(mode)) &&
    iconsEqual(look.iconsFor(mode), site.iconsFor(mode)) &&
    statusAlike(look.statusFor(mode), site.statusFor(mode), mode) &&
    wallpaperEqual(look.wallpaperFor(mode), site.wallpaperFor(mode)) &&
    (!site.densitySet(mode) || look.densityFor(mode) === site.densityFor(mode))
  );
}

// What a mode's look is, or was made from (#1353, #1347): the theme it's
// wearing or is in a palette's colors, else the one its changes were made
// over, for as long as they aren't saved. Changed and left, the look was
// "your own", with no way back to its theme and none to save into it.
// `site`: changes made straight over the site's look, which is one of its
// themes or its own. `before`: that theme as it was before an update gave it
// another look (#1381). Null for a look from before this was kept that nothing
// tells the theme of, or whose theme isn't here any more.
export type Base = Worn | { kind: "site"; pack?: ThemePack; theme?: undefined; before?: boolean };
export function baseOf(look: LookValue, packs: readonly ThemePack[], mode: Mode): Base | null {
  const site = (): Base => {
    const now = siteTheme(look, packs, mode);
    const was = now ? undefined : packs.find((p) => wearsBefore(look.siteParts, p, mode));
    return { kind: "site", pack: now ?? was, before: was !== undefined };
  };
  // Beneath a palette, the name is kept with what comes back.
  const name = look.lookNames[mode] ?? look.under[mode]?.was.name;
  const is = worn(look, packs, mode) ?? recolored(look, packs, mode);
  if (is) {
    // The site's theme, where it's there as the site's look and only a part
    // of it that's no part of wearing it was chosen, its density: put back,
    // it follows the site again, and isn't that theme for good (#1353).
    const overSite = look.putOn[mode] === SITE_REF || (look.putOn[mode] === undefined && name === undefined && !look.wearsWhole(mode));
    const its = site();
    return overSite && is.kind === "pack" && is.pack === its.pack && !is.before === !its.before ? its : is;
  }
  if (!look.chosenFor(mode)) return site();
  // A palette over a look no theme holds says nothing of what's under that.
  const ref = look.under[mode]?.theme ?? look.putOn[mode];
  if (ref === SITE_REF) return site();
  if (ref) return putOnFrom(look, packs, ref);
  // From before the theme was kept with the look: one of yours by its name.
  const theme = name === undefined ? undefined : look.customThemes.find((t) => t.name === name);
  if (theme) return asSaved(theme);
  if (name !== undefined) return null;
  if (!look.wearsWhole(mode)) return site();
  // Or a site theme's, whose colors say which, those under a palette put on
  // since too: one put on back then stays as it was when an update gives the
  // theme another card (#1381). In a palette's colors since back then, it's
  // told by the card and scene that theme had.
  const colors = look.under[mode]?.was.colors ?? look.colorsFor(mode);
  const dark = mode === "dark";
  const pack = paletteOf(colors, mode)
    ? packs.find((p) => {
        const was = packBefore(p);
        return was && look.designFor(mode) === packDesign(was, dark) && look.sceneFor(mode) === packScene(was, dark);
      })
    : packByColors(packs, colors, mode);
  return pack ? { ...asPack(pack), before: hadBefore(pack, look.designFor(mode), dark) } : null;
}
export const baseName = (b: Base | null): string | null => {
  const name = (b?.pack ?? b?.theme)?.name;
  return name === undefined ? null : b?.before ? fromBefore(name) : name;
};

// What a mode's look goes by: the theme it's wearing, that theme as it was
// before an update, in a palette's colors or with changes that aren't saved,
// or null for a look
// that's none of these.
export function lookLabel(look: LookValue, packs: readonly ThemePack[], mode: Mode): string | null {
  const is = wornTheme(look, packs, mode);
  if (is) return is;
  const before = wornBefore(look, packs, mode);
  if (before) return asBefore(before.name);
  const r = recolored(look, packs, mode);
  if (r) return `${r.before ? fromBefore(r.name) : r.name} in ${r.palette.name} colors`;
  const from = look.chosenFor(mode) ? baseName(baseOf(look, packs, mode)) : null;
  return from && `${from} with changes`;
}
