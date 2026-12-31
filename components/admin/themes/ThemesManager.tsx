"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  asBefore,
  DENSITIES,
  DESIGN_ROWS,
  SCENES,
  THEME_PACKS,
  DEFAULT_THEME_NAME,
  newThemeEntryKey,
  packByRef,
  packDesign,
  packKey,
  packScene,
  packWallpaper,
  packTypography,
  resolveThemeGallery,
  roleBefore,
  uniquePackName,
  type ColorSet,
  type Density,
  type DesignId,
  type ResolvedThemeEntry,
  type ThemePack,
} from "@/lib/theme";
import { buttonClasses } from "@/lib/buttons";
import { withTypography, type Typography } from "@/lib/typography";
import { ChipGroup } from "@/components/ChipGroup";
import { useLookPrefs, useViewerZone } from "@/components/PrefsProvider";
import { TuneFields } from "@/components/theme-builder/TuneFields";
import { tuneNotes } from "@/components/theme-builder/tuneNotes";
import { HeadingFields, OwnTextSizeNote, TextSizeField } from "@/components/theme-builder/TypeFields";
import { WallpaperFields } from "@/components/theme-builder/WallpaperFields";
import { PackPreview } from "@/components/theme-builder/PackPreview";
import { siteBefore, siteThemePack } from "@/lib/site-theme";
import { ThemeTile } from "@/components/theme-builder/ThemeTile";
import { useWornType } from "@/components/theme-builder/wornType";
import { isSheet } from "@/components/theme-builder/sceneFamilies";
import { useAdmin } from "../AdminContext";
import { PaletteField } from "./PaletteField";
import { SceneField } from "./SceneField";
import { AccentStyle, useAccentStyle } from "./AccentStyle";
import { paletteWith, sameColors } from "./paletteColors";
import { copyOwnColors, dropOwnColors } from "./ownColors";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { DragGrip, Hint, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import InPlaceEditor from "../editor/InPlaceEditor";
import { FontField } from "../FontField";
import type { FontId } from "@/lib/fonts";
import { useFontName } from "@/components/UploadedFonts";
import { ThemeIcons } from "./ThemeIcons";
import RowMenu from "../editor/RowMenu";
import { useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import {
  draftOfTheme,
  nameTaken,
  newThemeDraft,
  siteLookLine,
  storedTheme,
  themeSummaries,
  validateTheme,
  withCopy,
  withHidden,
  withMove,
  withNewTheme,
  withReset,
  withTheme,
  type Mode,
  type ThemeDraft,
} from "./themeDraft";

// The Themes page (#587): the gallery visitors pick from, as compact tiles,
// each opening into the shared in-place editor under its own row. Every
// theme's whole editor used to be open at once, a page about 4,600px tall.
//
// The gallery is the admin frame's (useThemeGallery), changed through
// its `commit`; a theme being edited is a draft here until it saves.

const BASE_COLORS: { key: keyof ColorSet; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "foreground", label: "Text & surfaces" },
];
// The accent's two ends, or its one color where that's all it is.
const GRADIENT: typeof BASE_COLORS = [
  { key: "accentFrom", label: "Accent start" },
  { key: "accentTo", label: "Accent end" },
];
const SOLID: typeof BASE_COLORS = [{ key: "accentFrom", label: "Accent" }];

const shippedOf = (r: ResolvedThemeEntry | undefined) => (r?.builtin === undefined ? undefined : THEME_PACKS.find((p) => p.name === r.builtin));

// The scenes with no glow to dull black and white.
const PLAIN = new Set(SCENES.filter((s) => s.id === "none" || isSheet(s.id)).map((s) => s.id));

const badge = "max-w-full rounded bg-fg/15 px-1 text-[9px] font-medium tracking-wide text-ink-70 uppercase";

export default function ThemesManager({ initialEdit, initialAdd }: { initialEdit?: string; initialAdd?: string }) {
  const { themes, themePacks, draft: site } = useAdmin();
  const { entries } = themes;
  const commit = (change: Parameters<typeof themes.commit>[0], opts?: Parameters<typeof themes.commit>[1]) => site.storeGallery(() => themes.commit(change, opts), opts);
  const { timeFormat } = useViewerZone();
  const confirm = useConfirm();
  const fontName = useFontName();
  const typeOf = useWornType();
  const toast = useToast();
  const gallery = useMemo(() => resolveThemeGallery(entries), [entries]);
  // Which look the open editor edits and previews: as the page is when one is
  // first opened (#1371), where it was always dark, and the one last chosen
  // from there on. It stays put should the device's mode change meanwhile, as
  // what's changed next would be the other look.
  const page = useLookPrefs();
  const [chosenMode, setMode] = useState<Mode | null>(null);
  const mode = chosenMode ?? "dark";
  const [dragKey, setDragKey] = useState<string | null>(null);

  // The theme the site's default look was taken from, if it still is one.
  const defaultPack = siteThemePack(site.settings.theme, themePacks);
  const isDefault = (pack: ThemePack) => !!defaultPack && packKey(defaultPack) === packKey(pack);
  // The one light mode has of its own, where it isn't the default's.
  const lightPack = packByRef(themePacks, site.settings.theme.presetLight);
  // Either as it was before an update (#1381), which its tile isn't.
  const before = siteBefore(site.settings.theme, themePacks);
  const named = (pack: ThemePack | undefined, old: ThemePack | undefined) => pack && (old ? asBefore(pack.name) : pack.name);
  const isLight = (pack: ThemePack) => !!lightPack && !isDefault(pack) && packKey(lightPack) === packKey(pack);

  // The ones it wears by day and by night (#1347), where that's switched on,
  // each the default's unless it has a theme of its own.
  const schedule = site.settings.themeSchedule;
  const dayPack = schedule.enabled ? packByRef(themePacks, schedule.day) : undefined;
  const nightPack = schedule.enabled ? packByRef(themePacks, schedule.night) : undefined;
  const now = page.themeSchedule?.phase;
  // What the site uses a theme as, for its tile's tags and its editor.
  function rolesOf(pack: ThemePack): string[] {
    const is = (p: ThemePack | undefined) => !!p && packKey(p) === packKey(pack);
    const by = { day: is(dayPack ?? defaultPack), night: is(nightPack ?? defaultPack) };
    const tag = (name: string, on: boolean) => (on ? `${name}, on now` : name);
    return [
      ...(isDefault(pack) ? [before.theme ? roleBefore("Site default") : "Site default"] : []),
      ...(isLight(pack) ? [before.light ? roleBefore("Light mode") : "Light mode look"] : []),
      // One for both is on now whichever it is, the default too (#1371).
      ...(!schedule.enabled
        ? []
        : by.day && by.night
          ? [tag("Day and night", !!now)]
          : [...(by.day ? [tag("Day", now === "day")] : []), ...(by.night ? [tag("Night", now === "night")] : [])]),
    ];
  }

  const failed = (e: unknown, what: string) => toast(`${what}.${e instanceof Error ? ` ${e.message}` : ""}`, "error");

  const othersThan = (key: string) => gallery.filter((r) => r.key !== key).map((r) => r.pack.name);
  const accent = useAccentStyle();
  // The key of a theme that couldn't be added, by the one it was copied from
  // ("new" for one made here), for the next try: the server may have stored
  // it and only its answer been lost, and a key of its own made it two (#1371).
  const tried = useRef<Record<string, string>>({});

  const editor = useItemEditor<ThemeDraft>({
    basePath: "/admin/themes",
    initialEdit,
    // ?add= (#735): a new theme's editor opens.
    initialAdd: initialAdd ? {} : undefined,
    draftOf: (target) => {
      if (target.kind === "new") {
        // What the last one had isn't this one's.
        dropOwnColors("new");
        return newThemeDraft();
      }
      const r = gallery.find((x) => x.key === target.id);
      return r ? draftOfTheme(r) : null;
    },
    stored: storedTheme,
    validate: (d, target) => {
      if (target.kind === "new") return validateTheme(d);
      return validateTheme(d, othersThan(target.id), gallery.find((r) => r.key === target.id)?.pack.name);
    },
    save: (key, d, opts) => commit((list) => withTheme(list, key, d), opts),
    add: async (d) => {
      const key = (tried.current.new ??= newThemeEntryKey());
      // Not stored, it isn't in the gallery either: it's still the draft, and
      // adding it again would make two.
      let name = d.pack.name.trim();
      await commit(
        (list) => {
          const next = withNewTheme(list, key, d);
          name = next[next.length - 1].name ?? name;
          return next;
        },
        { undo: (list) => list.filter((e) => e.key !== key) }
      );
      delete tried.current.new;
      copyOwnColors("new", key);
      toast(`Added “${name}”`);
      return { id: key };
    },
  });
  const { target, draft, state } = editor;
  const openKey = target?.kind === "item" ? target.id : null;
  // The one open now, for what goes on once a save is back.
  const openNow = useRef(openKey);
  useEffect(() => {
    openNow.current = openKey;
  }, [openKey]);
  const editing = target !== null;
  if (editing && chosenMode === null && page.hydrated) setMode(page.resolvedMode);
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });

  const move = (key: string, to: number) => void commit((list) => withMove(list, key, to)).catch((e) => failed(e, "Couldn't save the order"));

  // `edit`: from its editor, which goes on to the copy: it stayed on the
  // original, and what was done next was done to that (#1268).
  function duplicate(r: ResolvedThemeEntry, pack: ThemePack, edit = false) {
    let copy: ReturnType<typeof withCopy> = { list: [], name: "", key: "" };
    let kept = false;
    void commit(
      (list) => {
        copy = withCopy(list, r.key, pack, tried.current[r.key]);
        delete tried.current[r.key];
        return copy.list;
      },
      {
        // One that's open, or was changed since, stays with what was typed in
        // it, and goes out with the next save.
        undo: (list) => {
          const [now, made] = [list, copy.list].map((l) => l.find((e) => e.key === copy.key));
          kept = openNow.current === copy.key || JSON.stringify(now) !== JSON.stringify(made);
          return kept ? null : list.filter((e) => e.key !== copy.key);
        },
      }
    ).then(
      () => {
        const shipped = shippedOf(r);
        copyOwnColors(r.key, copy.key, shipped && !sameColors(pack, shipped) ? shipped : undefined);
        toast(`Added “${copy.name}”`);
        const made = edit && resolveThemeGallery(copy.list).find((x) => x.key === copy.key);
        if (made) editor.requestOpen({ kind: "item", id: made.key }, { seed: draftOfTheme(made), from: r.key });
      },
      (e) => {
        if (!kept) tried.current[r.key] = copy.key;
        toast(`Couldn't ${kept ? "save" : "add"} “${copy.name}”${kept ? " yet" : ""}. ${e instanceof Error ? e.message : ""}`.trim(), "error");
      }
    );
  }

  // Confirmed: discards every customization of the pack at once, with no undo
  // (aligned with the visitor-side destructive actions, #121). The entry
  // keeps its place and its hidden state.
  async function reset(r: ResolvedThemeEntry) {
    const ok = await confirm({
      title: `Reset “${r.pack.name}”?`,
      message: `Restores the built-in theme, discarding your edits to it.${r.hidden ? " It stays hidden from visitors." : ""}`,
      confirmLabel: "Reset",
      danger: true,
    });
    if (!ok) return;
    const shipped = resolveThemeGallery(withReset(entries, r.key)).find((x) => x.key === r.key);
    try {
      await commit((list) => withReset(list, r.key));
    } catch (e) {
      failed(e, "Couldn't reset it");
      return;
    }
    dropOwnColors(r.key);
    // Another theme's editor may have been opened while it was saved.
    if (shipped && openNow.current === r.key) {
      editor.adopt(draftOfTheme(shipped));
      // The button that did it goes, and the keyboard's place with it: it's on
      // the editor instead of the top of the page. On a slow device the button
      // may still be there a frame later, about to go.
      requestAnimationFrame(() => {
        const at = document.activeElement;
        if (at === document.body || at?.hasAttribute("data-theme-reset")) document.querySelector<HTMLElement>("[data-inplace-editor]")?.focus({ preventScroll: true });
      });
    }
    toast(`Reset “${r.pack.name}”`);
  }

  async function remove(r: ResolvedThemeEntry) {
    const named = isDefault(r.pack) ? "the site's default theme" : isLight(r.pack) ? "the site's light mode look" : null;
    // The day or night it's given (#1371), where the site goes back to its
    // default; that one keeps its look, by day and night too.
    const is = (p: ThemePack | undefined) => !!p && packKey(p) === packKey(r.pack);
    const phases = isDefault(r.pack) ? [] : [...(is(dayPack) ? ["day" as const] : []), ...(is(nightPack) ? ["night" as const] : [])];
    const by = phases.map((p) => `by ${p}`).join(" and ");
    const worn = by ? `It's the site's theme ${by}${now && phases.includes(now) ? ", on now" : ""}. The site goes back to its default look then. ` : "";
    const ok = await confirm({
      title: `Delete “${r.pack.name}”?`,
      // What the site keeps of it, said where it's the site's: "keeps its
      // colors" left out the design, the scene, the fonts and how the
      // type is set, all of which stay until another theme is chosen.
      message: worn + (named
        ? `It's ${named}. The site keeps the look it took from it, its fonts, text settings, density and icons too, until you choose another, but no longer names it. Visitors who applied it keep their copy.`
        : "Visitors who applied it keep their copy."),
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      // First the site, where it names this theme, notes which of the
      // fonts and type settings it wears are its own (#1289): with the
      // theme gone, nothing else could say, and the theme's would stay
      // the site's for good.
      await site.forgetTheme(r.pack);
      await commit((list) => list.filter((e) => e.key !== r.key));
    } catch (e) {
      failed(e, "Couldn't delete it");
      return;
    }
    dropOwnColors(r.key);
    editor.dropIfOpen(r.key);
    toast(`Deleted “${r.pack.name}”`);
  }

  function onDrop(e: DragEvent, targetKey: string) {
    e.preventDefault();
    const key = dragKey ?? e.dataTransfer.getData("text/plain");
    setDragKey(null);
    if (!key || key === targetKey) return;
    const to = gallery.findIndex((r) => r.key === targetKey);
    if (to >= 0) move(key, to);
  }

  const set = editor.update;
  const openEntry = openKey ? gallery.find((r) => r.key === openKey) : undefined;
  const editorNode = target && draft ? renderEditor(target, draft) : null;

  function renderEditor(target: Target, draft: ThemeDraft) {
    const isNew = target.kind === "new";
    const pack = draft.pack;
    const dark = mode === "dark";
    const cs = pack[mode];
    const lookIn = (d: boolean) => ({ design: packDesign(pack, d), scene: packScene(pack, d), mode: d ? ("dark" as const) : ("light" as const) });
    const field = (patch: Partial<ThemePack>) => set({ ...draft, pack: { ...pack, ...patch } });
    const palette = paletteWith(pack);
    const solid = accent.isSolid(pack, mode);
    const siteDefault = !isNew && isDefault(pack);
    const summaries = themeSummaries(draft, mode, (!isNew && rolesOf(pack).join(" · ")) || null, fontName);
    const taken = !isNew && nameTaken(pack.name, othersThan(target.id), openEntry?.pack.name);
    // A new one is given a number instead, which it did without a word (#1480).
    const names = gallery.map((x) => x.pack.name);
    const numbered = isNew && nameTaken(pack.name, names) ? uniquePackName(pack.name, names) : null;
    const wallpaper = (dark ? pack.wallpaper : pack.wallpaperLight) ?? null;
    // The look being edited's type settings (#824). A theme has its own
    // or leaves them to the site, as it does a font: the dark look says
    // which, and the light look has dark's until it's given its own. Its
    // own with everything standard is `{}`, which isn't none: that theme
    // is worn in standard type on a site set large.
    const type = packTypography(pack, dark) ?? {};
    const ownType = (dark ? pack.typography : pack.typographyLight) !== undefined;
    const setType = (patch: Typography) => {
      const next = withTypography(type, patch) ?? {};
      field(dark ? { typography: next } : { typographyLight: next });
    };
    // What a font left to the theme's other look says, in light.
    const asDark = (what: string, font: FontId | undefined) => ({
      name: font ? `Same as dark (${fontName(font)})` : "Same as dark",
      hint: `The light look's ${what} follows the dark look's`,
    });
    const idBase = `theme-${(openKey ?? "new").replace(/\W+/g, "-")}`;
    const r = openEntry;
    const shipped = shippedOf(r);
    return (
      <InPlaceEditor
        label={isNew ? "New theme" : `Edit ${r?.pack.name ?? pack.name}`}
        icon={
          <span
            aria-hidden
            className="h-6 w-6 rounded-full ring-1 ring-fg/15 forced-color-adjust-none"
            style={{ backgroundImage: `linear-gradient(135deg, ${pack.dark.accentFrom}, ${pack.dark.accentTo})` }}
          />
        }
        // By the name it will have: "Alpine" was headed so where it's added as
        // "Alpine 2" (#1480).
        title={numbered ?? (pack.name.trim() || "Unnamed theme")}
        statusLine={
          isNew
            ? "It joins the end of the gallery."
            : [r?.builtin ? (r.edited ? "Built-in, edited" : "Built-in") : "Yours", summaries.gallery].join(" · ")
        }
        listName="Themes"
        noun="theme"
        headerExtra={
          <div className="w-32 shrink-0 max-sm:w-28">
            <ChipGroup
              label="Look being edited"
              equal
              capitalize
              options={(["dark", "light"] as const).map((m) => ({ value: m, label: m }))}
              value={mode}
              onChange={setMode}
            />
          </div>
        }
        // The theme as visitors will see it, in the look being edited: it
        // follows every change as it is made.
        aside={<PackPreview pack={pack} mode={mode} />}
        asideStrip={<PackPreview pack={pack} mode={mode} strip />}
        footerActions={
          r && (
            <>
              <button type="button" onClick={() => duplicate(r, pack, true)} className={buttonClasses("ghost", "sm")}>
                Duplicate
              </button>
              {r.builtin !== undefined && r.edited && (
                <button type="button" data-theme-reset onClick={() => void reset(r)} className={buttonClasses("ghost", "sm")}>
                  Reset to original
                </button>
              )}
            </>
          )
        }
        state={state}
        adding={editor.adding}
        section={editor.section || "look"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={() => void editor.addNow()}
        onDelete={r && r.builtin === undefined ? () => void remove(r) : undefined}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={[
          {
            id: "look",
            label: "Look",
            summary: summaries.look,
            content: (
              <>
                <TextField
                  label="Name"
                  required
                  maxLength={40}
                  value={pack.name}
                  aria-invalid={taken || undefined}
                  hint={
                    taken ? (
                      <span className="text-status-warning">Another theme has this name, so it isn&apos;t saved.</span>
                    ) : numbered ? (
                      `Another theme has this name, so this one is added as “${numbered}”.`
                    ) : pack.name.length >= 40 ? (
                      "That's the 40 characters a name can have here."
                    ) : undefined
                  }
                  onChange={(e) => field({ name: e.target.value.slice(0, 40) })}
                />
                {/* Design and scene for the look being edited: light can
                    diverge from dark (#334); setting light to the same as
                    dark folds it back. Beside each other only where the
                    scene's name has room by its picture (#1287). */}
                <div className="@container">
                  <div className="grid gap-4 @[28rem]:grid-cols-2">
                    <SelectField
                      label="Design"
                      value={packDesign(pack, dark)}
                      onChange={(e) => {
                        const design = e.target.value as DesignId;
                        field(dark ? { design } : { designLight: design === pack.design ? undefined : design });
                      }}
                    >
                      {DESIGN_ROWS.map((row) => (
                        <optgroup key={row.id} label={row.name}>
                          {row.designs.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </SelectField>
                    <SceneField
                      key={idBase}
                      value={packScene(pack, dark)}
                      colors={cs}
                      mode={mode}
                      onPick={(scene) => field(dark ? { scene } : { sceneLight: scene === pack.scene ? undefined : scene })}
                    />
                  </div>
                </div>
                {dark && !(pack.designLight && pack.sceneLight) && (
                  <Hint>The light look has the same {pack.designLight ? "scene" : pack.sceneLight ? "design" : "design and scene"} until it&apos;s given its own.</Hint>
                )}
                {/* As Palette has the original colors first (#1371). */}
                {shipped && packScene(shipped, dark) !== packScene(pack, dark) && (
                  <Hint>
                    {shipped.name} came with {packScene(shipped, dark) === "none" ? "no scene" : `the ${SCENES.find((s) => s.id === packScene(shipped, dark))?.name} scene`}.
                  </Hint>
                )}
                {/* The builder's palettes (#937): a site theme's colors
                    could only be picked one by one, or made in your own
                    look and added from there. */}
                <PaletteField
                  key={idBase}
                  theme={openKey ?? "new"}
                  colors={pack}
                  shipped={shipped}
                  solid={accent.chosen(pack)}
                  onPick={(colors) => field(colors)}
                  note={palette?.intensity !== undefined && !PLAIN.has(packScene(pack, dark)) ? "Black and white read best over a Paper & texture scene, or none." : undefined}
                />
                <div role="group" aria-labelledby={`${idBase}-colors`} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                    <span id={`${idBase}-colors`} className={fieldLabelClasses}>
                      Colors of the {mode} look
                    </span>
                    <AccentStyle solid={solid} onChange={(one) => field({ [mode]: accent.choose(pack, mode, one, shipped) })} />
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
                    {[...BASE_COLORS, ...(solid ? SOLID : GRADIENT)].map((f) => (
                      <label key={f.key} className="flex items-center gap-2 text-xs">
                        {/* A finger's size on a phone (#1347). */}
                        <input
                          type="color"
                          value={cs[f.key]}
                          onChange={(e) => field({ [mode]: accent.colored(pack, mode, f.key, e.target.value) })}
                          className="h-8 w-8 shrink-0 cursor-pointer rounded border border-fg/10 bg-transparent max-md:h-11 max-md:w-11 pointer-coarse:h-11 pointer-coarse:w-11"
                        />
                        <span className="text-ink-70">{f.label}</span>
                      </label>
                    ))}
                  </div>
                  {!solid && cs.accentFrom.toLowerCase() === cs.accentTo.toLowerCase() && <Hint>Both ends are the same color, so it looks solid. Change one of them.</Hint>}
                </div>
                {/* The switch itself: on a phone the one in the header has
                    scrolled away by here, which this said was "above" (#1371). */}
                <Hint>
                  These are the {mode} look&apos;s.{" "}
                  <button type="button" onClick={() => setMode(dark ? "light" : "dark")} className="underline underline-offset-2 hover:text-ink-80 max-md:min-h-11 pointer-coarse:min-h-11">
                    Switch to the {dark ? "light" : "dark"} look
                  </button>
                </Hint>
              </>
            ),
          },
          {
            id: "fonts",
            label: "Fonts",
            summary: summaries.fonts,
            // Three or more things set were cut at the second.
            summaryWraps: true,
            content: (
              <>
                {/* Fonts a pack may carry (#330), for the look being edited
                    (#1265): one left to the site is worn in the site's own
                    (not the visitor's, as this once said), and the light
                    look follows the dark one until it has its own. */}
                <div className="grid gap-4">
                  <FontField
                    key={`${mode}-font`}
                    text
                    numberFont={type.numberFont}
                    label="Font"
                    value={dark ? pack.font : pack.fontLight}
                    onChange={(font) => field(dark ? { font } : { fontLight: font === pack.font ? undefined : font })}
                    none={dark ? { name: "The site's own", hint: "The theme is worn in the site's font" } : asDark("font", pack.font)}
                  />
                  <FontField
                    key={`${mode}-heading`}
                    label="Heading font"
                    value={dark ? pack.headingFont : pack.headingFontLight}
                    onChange={(headingFont) => field(dark ? { headingFont } : { headingFontLight: headingFont === pack.headingFont ? undefined : headingFont })}
                    none={dark ? { name: "The site's own", hint: "The theme is worn in the site's heading font" } : asDark("heading font", pack.headingFont)}
                  />
                  {/* And how the type is set (#824): a font for the
                      numbers, the text's size, the headings. They go
                      together, the site's own or the theme's, and the
                      choice is said: the controls read Standard beside a
                      preview in the site's large text, and one heading
                      setting dropped the site's number font. The light
                      look has the dark one's until it's given its own, as
                      on Site look. Left to the site or to dark, the
                      controls are away: they'd show what isn't worn. */}
                  <div className="flex flex-col gap-1.5 text-sm">
                    <span className={fieldLabelClasses}>Number font, text size and headings</span>
                    <ChipGroup
                      key={`${mode}-type`}
                      label={`The ${mode} look's number font, text size and headings`}
                      fit
                      options={[
                        { value: "same", label: dark ? "The site's own" : "Same as dark" },
                        { value: "own", label: "Its own" },
                      ]}
                      value={ownType ? "own" : "same"}
                      onChange={(v) => {
                        // Its own starts from what it had: dark's for the
                        // light look, standard for the dark one.
                        const own = v === "own" ? (dark ? {} : (pack.typography ?? {})) : undefined;
                        field(dark ? { typography: own } : { typographyLight: own });
                      }}
                    />
                  </div>
                  {ownType && (
                    <>
                      <FontField
                        key={`${mode}-numbers`}
                        numbers
                        label="Number font"
                        value={type.numberFont}
                        onChange={(numberFont) => setType({ numberFont })}
                        none={{ name: "Same as the text", hint: "The clock, stats and counts in the text's font" }}
                      />
                      <div className="flex flex-col gap-1.5 text-sm">
                        <span className={fieldLabelClasses}>Text size</span>
                        <TextSizeField value={type} onChange={setType} />
                        <OwnTextSizeNote />
                      </div>
                      <div className="flex flex-col gap-1.5 text-sm">
                        <span className={fieldLabelClasses}>Headings</span>
                        <HeadingFields value={type} onChange={setType} />
                      </div>
                    </>
                  )}
                </div>
                <Hint>
                  These are the {mode} look&apos;s. What&apos;s left as the site&apos;s own follows Site look, for everyone who picks this theme.
                </Hint>
              </>
            ),
          },
          {
            id: "tune",
            label: "Fine-tune",
            summary: summaries.tune,
            content: (
              <>
                {/* The pack's fine-tune over its design (#326), both modes. */}
                <TuneFields value={pack.tune ?? null} onChange={(tune) => field({ tune: tune ?? undefined })} idPrefix={idBase} notes={tuneNotes(lookIn(dark), lookIn(!dark))} compact />
                {/* Its density (#1297), both modes too. A list, as the design's
                    is: four chips took a second line on a phone. */}
                <SelectField
                  label="Density"
                  hint="How much room there is around everything, in both looks."
                  value={pack.density ?? ""}
                  onChange={(e) => field({ density: (e.target.value || undefined) as Density | undefined })}
                >
                  <option value="">The site&apos;s own</option>
                  {DENSITIES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </SelectField>
                {/* The pack's wallpaper (#333), per mode. */}
                <div className="flex flex-col gap-2">
                  <span className={fieldLabelClasses}>Wallpaper of the {mode} look</span>
                  <WallpaperFields
                    value={wallpaper}
                    onChange={(wp) => field(dark ? { wallpaper: wp ?? undefined } : { wallpaperLight: wp ?? undefined })}
                    idPrefix={`${idBase}-${mode}-wallpaper`}
                    canUpload
                    compact
                  />
                  {!dark && !wallpaper && pack.wallpaper && <Hint>Without one of its own, the light look has dark&apos;s.</Hint>}
                </div>
              </>
            ),
          },
          {
            id: "icons",
            label: "Icons",
            summary: summaries.icons,
            content: <ThemeIcons key={idBase} pack={pack} mode={mode} onChange={(icons) => field({ icons })} />,
          },
          {
            id: "gallery",
            label: "Gallery",
            summary: summaries.gallery,
            summaryWraps: true,
            content: (
              <>
                <ToggleRow
                  label="Shown to visitors"
                  hint="Off keeps it out of the theme builder's gallery. It can still be the site default."
                  checked={!draft.hidden}
                  onChange={(shown) => set({ ...draft, hidden: !shown })}
                />
                {!isNew && (
                  <ToggleRow
                    label="Site default"
                    hint={
                      siteDefault
                        ? "The look visitors get before they choose their own, and it follows your edits here. To change it, make another theme the default."
                        : "Make this the look visitors get before they choose their own."
                    }
                    checked={siteDefault}
                    disabled={siteDefault}
                    onChange={(on) => {
                      if (on) site.applyDefaultTheme(packKey(pack));
                    }}
                  />
                )}
                <Hint>
                  The default mode, a separate light-mode look, the day and night schedule and what visitors may change are on{" "}
                  <Link href="/admin/look" className="underline underline-offset-2 hover:text-ink-80">
                    Site look
                  </Link>
                  .
                </Hint>
              </>
            ),
          },
        ]}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div data-steps-aside className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* How the site uses the gallery, at a glance. */}
        <p className="on-page min-w-0 flex-1 basis-80 text-sm text-ink-70">
          {siteLookLine(
            site.settings,
            { name: named(defaultPack, before.theme), light: lightPack && (!isDefault(lightPack) || before.theme !== before.light) ? named(lightPack, before.light) : undefined, day: dayPack?.name, night: nightPack?.name },
            timeFormat
          ).join(" · ")}
          .{" "}
          <Link href="/admin/look" className="underline underline-offset-2 hover:text-fg">
            Site look
          </Link>
        </p>
        <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
          New theme
        </button>
      </div>

      {/* The tiles, as many across as fit. The editor a tile opens follows it
          in the markup and spans every column; the grid is dense, so it sits
          under the tile's own row and the tiles after it close the row up. */}
      <section aria-label="Themes" className="@container">
        <ul className="grid grid-flow-row-dense grid-cols-2 gap-3 @max-[19rem]:gap-2 @[40rem]:grid-cols-3 @[56rem]:grid-cols-4 @[72rem]:grid-cols-5">
          {gallery.map((r, index) => {
            const isOpen = r.key === openKey;
            // The open theme's tile follows its draft as it is edited.
            const pack = isOpen && draft ? draft.pack : r.pack;
            const hidden = isOpen && draft ? draft.hidden : r.hidden;
            const tags = [...rolesOf(r.pack), ...(hidden ? ["Hidden"] : [])];
            return (
              <Fragment key={r.key}>
                <li
                  data-card={r.key}
                  data-row={r.key}
                  data-steps-aside
                  onDragOver={(e) => {
                    if (dragKey && dragKey !== r.key) e.preventDefault();
                  }}
                  onDrop={(e) => onDrop(e, r.key)}
                  className={`glass-card relative flex flex-col gap-2 p-2 @max-[19rem]:p-1.5 [--surface-lift:0px] ${dragKey === r.key ? "opacity-50" : ""} ${
                    // Whose editor is open, plainly: at 45% it was hard to find.
                    isOpen ? "border-[color:var(--accent-from)] ring-1 ring-[color:var(--accent-from)]" : ""
                  }`}
                >
                  <div className="grid grid-cols-2 gap-1">
                    <ThemeTile tall design={packDesign(pack, true)} scene={packScene(pack, true)} wallpaper={packWallpaper(pack, true)} colors={pack.dark} mode="dark" type={typeOf(pack, "dark")} glow={pack.tune?.glow} />
                    <ThemeTile tall design={packDesign(pack, false)} scene={packScene(pack, false)} wallpaper={packWallpaper(pack, false)} colors={pack.light} mode="light" type={typeOf(pack, "light")} glow={pack.tune?.glow} />
                  </div>
                  {/* On the card's edge: beside the name, it sent the name onto
                      a second line for the moment it's there, and over the
                      pictures it hid one on a small phone (#1371). */}
                  {editor.flashId === r.key && (
                    <span role="status" className="saved-tag absolute -top-3 right-3 z-10 rounded-md bg-[var(--background)] px-1.5 py-0.5 text-xs font-semibold text-status-up">
                      Saved
                    </span>
                  )}
                  {/* The tags stand beside the name where there's room, and
                      under it where there isn't: beside a long one, "Site
                      default" left "Def…" of it (#1268). They have what
                      height the row leaves, so beside a tile that says more
                      the name is in the middle of it, not over an empty strip
                      (#1347). On a phone's two columns the name and the menu
                      share a line where they fit and the tags have the next:
                      at large text the menu hung out of the card and
                      "Mariana" was cut (#824). Keyed to the list's width,
                      which is what makes the cards narrow. */}
                  <div className="flex min-w-0 flex-1 items-center gap-x-1.5 gap-y-1 pl-1 @max-[27rem]:flex-wrap @max-[27rem]:content-start @max-[27rem]:gap-x-1 @max-[19rem]:gap-x-0 @max-[19rem]:pl-0.5">
                    {!editing && (
                      <DragGrip
                        draggable
                        onDragStart={(e) => {
                          setDragKey(r.key);
                          e.dataTransfer.setData("text/plain", r.key);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragKey(null)}
                        // Over the name's button, which covers the tile.
                        className="relative z-10 cursor-grab text-ink-40 select-none active:cursor-grabbing max-sm:hidden"
                      />
                    )}
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 @max-[27rem]:contents">
                      {/* The name is the button, stretched over the tile: whole,
                          on as many lines as it takes (#1094). */}
                      <button
                        type="button"
                        data-row-open
                        aria-label={isOpen ? `Close ${pack.name}` : `Edit ${pack.name}`}
                        aria-expanded={isOpen}
                        onClick={(e) => (isOpen ? editor.requestClose() : open({ kind: "item", id: r.key }, e.currentTarget.closest("[data-card]")))}
                        className="row-open min-w-0 text-left text-sm font-medium [overflow-wrap:anywhere] @max-[27rem]:flex-auto"
                      >
                        {pack.name}
                      </button>
                      {tags.length > 0 && (
                        <span data-tags className="flex min-w-0 flex-wrap gap-1 @max-[27rem]:order-last @max-[27rem]:basis-full">
                          {tags.map((tag) => (
                            <span key={tag} className={badge}>
                              {tag}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    {/* On a phone's two columns the button's blank left side is
                        given to the name, so a middling one ("Letterhead")
                        shares its line (#1371). */}
                    <span className="relative z-10 -my-1.5 @max-[27rem]:ml-auto @max-[27rem]:flex @max-[27rem]:w-8 @max-[27rem]:justify-end @max-[19rem]:-mr-2">
                      <RowMenu
                        label={`More for ${pack.name}`}
                        actions={[
                          { label: "Edit", onSelect: () => open({ kind: "item", id: r.key }) },
                          { label: "Move earlier", onSelect: () => move(r.key, index - 1), disabled: editing || index === 0 },
                          { label: "Move later", onSelect: () => move(r.key, index + 1), disabled: editing || index === gallery.length - 1 },
                          { label: "Move to start", onSelect: () => move(r.key, 0), disabled: editing || index === 0 },
                          { label: "Move to end", onSelect: () => move(r.key, gallery.length - 1), disabled: editing || index === gallery.length - 1 },
                          { label: "Duplicate", onSelect: () => duplicate(r, r.pack), disabled: editing },
                          {
                            label: r.hidden ? "Show to visitors" : "Hide from visitors",
                            onSelect: () => void commit((list) => withHidden(list, r.key, !r.hidden)).catch((e) => failed(e, "Couldn't save it")),
                            disabled: isOpen,
                          },
                          ...(r.builtin === undefined
                            ? [{ label: "Delete", onSelect: () => void remove(r), danger: true }]
                            : r.edited
                              ? [{ label: "Reset to original", onSelect: () => void reset(r), danger: true }]
                              : []),
                        ]}
                      />
                    </span>
                  </div>
                </li>
                {isOpen && <li className="col-span-full list-none">{editorNode}</li>}
              </Fragment>
            );
          })}
          {/* A new theme's editor opens at the end, where its tile will be. */}
          {target?.kind === "new" && <li className="col-span-full list-none">{editorNode}</li>}
        </ul>
      </section>
      <p data-steps-aside className="on-page text-xs text-ink-50">
        {gallery.filter((r) => r.builtin === DEFAULT_THEME_NAME).length > 0 ? "Default is the look CtrlCenter ships with. " : ""}
        Themes are offered to visitors in this order; <span className="max-sm:hidden">drag a tile by its handle, or use its menu,</span>
        <span className="sm:hidden">use a tile&apos;s menu</span> to move it.
      </p>
    </div>
  );
}
