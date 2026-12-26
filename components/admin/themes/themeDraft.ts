import type { TimeFormat } from "@/lib/datetime";
import { clockLabel } from "@/lib/quiet-hours";
import type { Settings, ThemeEntryConfig } from "@/lib/schema";
import {
  DENSITIES,
  DESIGNS,
  SCENES,
  THEME_PACKS,
  VISITOR_THEMING,
  blankTheme,
  newThemeEntryKey,
  packDesign,
  packFields,
  packFont,
  packHeadingFont,
  packScene,
  packTypography,
  resolveThemeGallery,
  uniquePackName,
  type ResolvedThemeEntry,
  type ThemePack,
} from "@/lib/theme";
import { fontName, type FontId } from "@/lib/fonts";
import { iconsSummary } from "@/lib/icon-style";
import { materialize } from "@/lib/theme-patch";
import { typographySummary } from "@/lib/typography";

// A theme as its in-place editor holds it (#587): the pack, and whether
// visitors are offered it. Plain functions around the stored gallery, tested
// without a browser.
export type ThemeDraft = { pack: ThemePack; hidden: boolean };
export type Mode = "dark" | "light";

export const draftOfTheme = (r: ResolvedThemeEntry): ThemeDraft => ({ pack: r.pack, hidden: r.hidden });

// What is stored of a draft: drafts that store alike are alike.
export const storedTheme = (d: ThemeDraft) => ({ ...packFields(d.pack), name: d.pack.name.trim(), hidden: d.hidden });

// `others`: the names of the gallery's other themes; `was`: this one's, as
// it's stored. A new theme's is numbered as it's added, so it has none.
export function validateTheme(d: ThemeDraft, others: readonly string[] = [], was?: string): string | null {
  const name = d.pack.name.trim();
  if (!name) return "It needs a name.";
  return nameTaken(name, others, was) ? `Another theme is called “${name}”.` : null;
}

// Whether another theme goes by a name (#1353): two of one name can't be told
// apart, here or in the theme builder. Alike as uniquePackName has it, which
// numbers the ones that are added. A pair from before this still takes its
// other edits.
export function nameTaken(name: string, others: readonly string[], was?: string): boolean {
  const same = (a: string) => a.trim().toLowerCase() === name.trim().toLowerCase();
  return others.some(same) && !(was !== undefined && same(was));
}

const samePack = (a: ThemePack, b: ThemePack) => JSON.stringify(packFields(a)) === JSON.stringify(packFields(b));

// The gallery with one theme's draft written into it. A built-in as shipped,
// not changed by the draft or changed back by it, is a bare reference (so it
// follows the shipped pack); otherwise the entry is the whole pack.
export function withTheme(list: ThemeEntryConfig[], key: string, d: ThemeDraft): ThemeEntryConfig[] {
  const gallery = resolveThemeGallery(list);
  return materialize(gallery).map((e, i) => {
    if (e.key !== key) return e;
    const r = gallery[i];
    const hidden = d.hidden ? { hidden: true as const } : {};
    const base = THEME_PACKS.find((p) => p.name === e.builtin);
    if (base && samePack(base, d.pack)) return { key: e.key, builtin: e.builtin, ...hidden };
    // As shipped but for its name, which it keeps.
    if (!r.edited && samePack(r.pack, d.pack)) return { key: e.key, builtin: e.builtin, ...(e.name ? { name: e.name } : {}), ...hidden };
    return { key: e.key, builtin: e.builtin, ...packFields(d.pack), name: d.pack.name.trim(), ...hidden };
  });
}

// A new theme: the blank one (#1390), where it was a copy of Default, under a
// name of its own, until the admin makes it something else.
export function newThemeDraft(gallery: ResolvedThemeEntry[]): ThemeDraft {
  // Not "New theme": in the gallery, beside My account's New theme, a tile
  // and the button that starts one had one name (#1390's try-out).
  return { pack: blankTheme(uniquePackName("Untitled theme", gallery.map((x) => x.pack.name))), hidden: false };
}

// The gallery with a new theme at its end, under `key`.
export function withNewTheme(list: ThemeEntryConfig[], key: string, d: ThemeDraft): ThemeEntryConfig[] {
  const gallery = resolveThemeGallery(list);
  const name = uniquePackName(d.pack.name, gallery.map((x) => x.pack.name));
  return [...materialize(gallery), { key, ...packFields(d.pack), name, ...(d.hidden ? { hidden: true } : {}) }];
}

// A copy of `pack` as a theme of the admin's own, right after `key`. `as`: the
// key it's to have, for one tried before.
export function withCopy(list: ThemeEntryConfig[], key: string, pack: ThemePack, as = newThemeEntryKey()): { list: ThemeEntryConfig[]; name: string; key: string } {
  const gallery = resolveThemeGallery(list);
  const entries = materialize(gallery);
  const at = entries.findIndex((e) => e.key === key);
  // A copy of a copy is the next of them: "Ledger copy 2", not "Ledger copy
  // copy" or "Ledger copy 2 2".
  const name = uniquePackName(`${pack.name.replace(/ copy( \d+)?$/i, "")} copy`, gallery.map((x) => x.pack.name));
  const copy = { key: as, ...packFields(pack), name };
  return { list: [...entries.slice(0, at + 1), copy, ...entries.slice(at + 1)], name, key: copy.key };
}

// A built-in back to what it shipped as, keeping its place and whether it is
// hidden, and the name it has where another theme has taken its own (#1353).
export function withReset(list: ThemeEntryConfig[], key: string): ThemeEntryConfig[] {
  const gallery = resolveThemeGallery(list);
  return materialize(gallery).map((e, i) => {
    if (e.key !== key) return e;
    const taken = e.builtin !== undefined && nameTaken(e.builtin, gallery.filter((x) => x.key !== key).map((x) => x.pack.name));
    return { key: e.key, builtin: e.builtin, ...(taken ? { name: gallery[i].pack.name } : {}), ...(e.hidden ? { hidden: true } : {}) };
  });
}

export function withMove(list: ThemeEntryConfig[], key: string, to: number): ThemeEntryConfig[] {
  const entries = materialize(resolveThemeGallery(list));
  const from = entries.findIndex((e) => e.key === key);
  if (from < 0 || to < 0 || to >= entries.length || from === to) return list;
  const next = [...entries];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function withHidden(list: ThemeEntryConfig[], key: string, hidden: boolean): ThemeEntryConfig[] {
  return materialize(resolveThemeGallery(list)).map((e) => {
    if (e.key !== key) return e;
    const { hidden: _drop, ...rest } = e;
    void _drop;
    return hidden ? { ...rest, hidden: true } : rest;
  });
}

const nameOf = <T extends { id: string; name: string }>(list: readonly T[], id: string) => list.find((x) => x.id === id)?.name ?? id;

// The line under each section's name. `nameOfFont` knows the fonts uploaded
// here (#825).
// `role` is what the site uses it as, if anything.
export function themeSummaries(d: ThemeDraft, mode: Mode, role: string | null, nameOfFont: (id: FontId) => string = (id) => fontName(id, [])) {
  const dark = mode === "dark";
  const look = `${nameOf(DESIGNS, packDesign(d.pack, dark))} · ${nameOf(SCENES, packScene(d.pack, dark))}`;
  // The fonts of the look being edited (#1265), then how its type is set
  // (#824): the settings that aren't standard, or that it's standard where
  // that's the theme's own and not left to the site. With nothing of its
  // own, the theme is worn in the site's: not the visitor's, as this said.
  const faces = [packFont(d.pack, dark), packHeadingFont(d.pack, dark)].filter((f) => f !== undefined).map(nameOfFont);
  const own = packTypography(d.pack, dark);
  const set = typographySummary(own, nameOfFont);
  const type = own && set.length === 0 ? ["Standard text and headings"] : set;
  // Once each: a font that's been deleted has no name to tell it by (#825).
  const fonts = [...new Set([...faces, ...type])].join(" · ") || "The site's own";
  const wallpaper = dark ? d.pack.wallpaper : d.pack.wallpaperLight;
  const tune = [d.pack.tune ? "Adjusted" : null, d.pack.density ? nameOf(DENSITIES, d.pack.density) : null, wallpaper ? "Wallpaper" : null].filter(Boolean).join(" · ") || "Not adjusted";
  const gallery = [role, d.hidden ? "Hidden from visitors" : "Shown to visitors"].filter(Boolean).join(" · ");
  const icons = d.pack.icons ? iconsSummary(d.pack.icons).join(" · ") || "Standard icons" : "The site's own";
  return { look, fonts, tune, icons, gallery };
}

// One line on the site's default look, for the strip above the gallery. By
// day and night, which theme it wears when (#1347); `day` and `night` are the
// names of the ones it's given for those, none where that's the default.
export function siteLookLine(settings: Settings, theme: { name?: string; light?: string; day?: string; night?: string }, format: TimeFormat = "12h"): string[] {
  const mode = settings.theme.mode === "system" ? "follows the device" : `${settings.theme.mode} mode`;
  const schedule = settings.themeSchedule;
  const phase = (name: string | undefined, in_: Settings["themeSchedule"]["dayMode"]) =>
    `${name ?? theme.name ?? "the default look"}${in_ && in_ !== "system" ? ` in ${in_} mode` : ""}`;
  const [day, night] = [phase(theme.day, schedule.dayMode), phase(theme.night, schedule.nightMode)];
  const [rise, set] = schedule.mode === "sun" ? ["sunrise", "sunset"] : [clockLabel(schedule.dayStart, format), clockLabel(schedule.nightStart, format)];
  const dayNight = !schedule.enabled
    ? "Day and night: off"
    : day !== night
      ? `Day and night: ${day} from ${rise}, ${night} from ${set}`
      : theme.day || theme.night
        ? `Day and night: both ${day}`
        : `Day and night: ${schedule.mode === "sun" ? "by sunrise and sunset" : `${rise} and ${set}`}`;
  const visitors = `Visitors can change: ${(VISITOR_THEMING.find((v) => v.id === settings.visitorTheming)?.name ?? "everything").toLowerCase()}`;
  return [`Site default: ${theme.name ?? "a custom look"}${theme.light ? ` (${theme.light} in light mode)` : ""}, ${mode}`, dayNight, visitors];
}
