import type { Settings, ThemeEntryConfig } from "@/lib/schema";
import {
  DEFAULT_THEME_NAME,
  DESIGNS,
  SCENES,
  VISITOR_THEMING,
  newThemeEntryKey,
  packDesign,
  packFields,
  packScene,
  resolveThemeGallery,
  uniquePackName,
  type ResolvedThemeEntry,
  type ThemePack,
} from "@/lib/theme";
import { FONTS } from "@/lib/fonts";

// A theme as its in-place editor holds it (#587): the pack, and whether
// visitors are offered it. Plain functions around the stored gallery, tested
// without a browser.
export type ThemeDraft = { pack: ThemePack; hidden: boolean };
export type Mode = "dark" | "light";

// The stored list with every pack in the gallery present (#334): the entries
// as they are, plus a bare reference for each built-in the list didn't
// mention, in the gallery's order — so a move, hide or edit of any pack has
// an entry to land on and the order is written out whole.
export function materialize(gallery: ResolvedThemeEntry[]): ThemeEntryConfig[] {
  return gallery.map((r) => (r.entry ? { ...r.entry, key: r.key, builtin: r.builtin } : { key: r.key, builtin: r.builtin }));
}

export const draftOfTheme = (r: ResolvedThemeEntry): ThemeDraft => ({ pack: r.pack, hidden: r.hidden });

// What is stored of a draft: drafts that store alike are alike.
export const storedTheme = (d: ThemeDraft) => ({ ...packFields(d.pack), name: d.pack.name.trim(), hidden: d.hidden });

export function validateTheme(d: ThemeDraft): string | null {
  return d.pack.name.trim() ? null : "It needs a name.";
}

const samePack = (a: ThemePack, b: ThemePack) => JSON.stringify(packFields(a)) === JSON.stringify(packFields(b));

// The gallery with one theme's draft written into it. A built-in still as
// shipped, and not changed by the draft either, stays a bare reference (so it
// keeps following the shipped pack); otherwise the entry is the whole pack.
export function withTheme(list: ThemeEntryConfig[], key: string, d: ThemeDraft): ThemeEntryConfig[] {
  const gallery = resolveThemeGallery(list);
  return materialize(gallery).map((e, i) => {
    if (e.key !== key) return e;
    const r = gallery[i];
    const hidden = d.hidden ? { hidden: true as const } : {};
    if (!r.edited && samePack(r.pack, d.pack)) return { key: e.key, builtin: e.builtin, ...hidden };
    return { key: e.key, builtin: e.builtin, ...packFields(d.pack), name: d.pack.name.trim(), ...hidden };
  });
}

// A new theme: the stock look under a name of its own, until the admin makes
// it something else.
export function newThemeDraft(gallery: ResolvedThemeEntry[]): ThemeDraft {
  const stock = gallery.find((x) => x.builtin === DEFAULT_THEME_NAME)?.pack ?? gallery[0].pack;
  return {
    pack: { ...packFields(stock), name: uniquePackName("New theme", gallery.map((x) => x.pack.name)) },
    hidden: false,
  };
}

// The gallery with a new theme at its end, under `key`.
export function withNewTheme(list: ThemeEntryConfig[], key: string, d: ThemeDraft): ThemeEntryConfig[] {
  const gallery = resolveThemeGallery(list);
  const name = uniquePackName(d.pack.name, gallery.map((x) => x.pack.name));
  return [...materialize(gallery), { key, ...packFields(d.pack), name, ...(d.hidden ? { hidden: true } : {}) }];
}

// A copy of `pack` as a theme of the admin's own, right after `key`.
export function withCopy(list: ThemeEntryConfig[], key: string, pack: ThemePack): { list: ThemeEntryConfig[]; name: string } {
  const gallery = resolveThemeGallery(list);
  const entries = materialize(gallery);
  const at = entries.findIndex((e) => e.key === key);
  const name = uniquePackName(`${pack.name} copy`, gallery.map((x) => x.pack.name));
  const copy: ThemeEntryConfig = { key: newThemeEntryKey(), ...packFields(pack), name };
  return { list: [...entries.slice(0, at + 1), copy, ...entries.slice(at + 1)], name };
}

// A built-in back to what it shipped as, keeping its place and whether it is
// hidden.
export function withReset(list: ThemeEntryConfig[], key: string): ThemeEntryConfig[] {
  return materialize(resolveThemeGallery(list)).map((e) =>
    e.key === key ? { key: e.key, builtin: e.builtin, ...(e.hidden ? { hidden: true } : {}) } : e
  );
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

// The line under each section's name.
export function themeSummaries(d: ThemeDraft, mode: Mode, isDefault: boolean) {
  const dark = mode === "dark";
  const look = `${nameOf(DESIGNS, packDesign(d.pack, dark))} · ${nameOf(SCENES, packScene(d.pack, dark))}`;
  const fonts = d.pack.font || d.pack.headingFont
    ? [d.pack.font, d.pack.headingFont].filter(Boolean).map((f) => nameOf(FONTS, f as string)).join(" · ")
    : "Visitor's choice";
  const wallpaper = dark ? d.pack.wallpaper : d.pack.wallpaperLight;
  const tune = [d.pack.tune ? "Adjusted" : null, wallpaper ? "Wallpaper" : null].filter(Boolean).join(" · ") || "As the design ships";
  const gallery = [isDefault ? "Site default" : null, d.hidden ? "Hidden from visitors" : "Shown to visitors"].filter(Boolean).join(" · ");
  return { look, fonts, tune, gallery };
}

// One line on the site's default look, for the strip above the gallery.
export function siteLookLine(settings: Settings, defaultName: string | null): string[] {
  const mode = settings.theme.mode === "system" ? "follows the device" : `${settings.theme.mode} mode`;
  const schedule = settings.themeSchedule;
  const dayNight = !schedule.enabled
    ? "Day and night: off"
    : schedule.mode === "sun"
      ? "Day and night: by sunrise and sunset"
      : `Day and night: ${schedule.dayStart} and ${schedule.nightStart}`;
  const visitors = `Visitors can change: ${(VISITOR_THEMING.find((v) => v.id === settings.visitorTheming)?.name ?? "everything").toLowerCase()}`;
  return [`Site default: ${defaultName ?? "a custom look"}, ${mode}`, dayNight, visitors];
}
