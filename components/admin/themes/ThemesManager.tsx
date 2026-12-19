"use client";

import Link from "next/link";
import { Fragment, useMemo, useState, type DragEvent } from "react";
import {
  DESIGNS,
  SCENES,
  DEFAULT_THEME_NAME,
  newThemeEntryKey,
  packByRef,
  packDesign,
  packKey,
  packScene,
  resolveThemeGallery,
  type ColorSet,
  type DesignId,
  type ResolvedThemeEntry,
  type SceneId,
  type ThemePack,
} from "@/lib/theme";
import { FONTS, fontVar, type FontId } from "@/lib/fonts";
import { buttonClasses } from "@/lib/buttons";
import { ChipGroup } from "@/components/ChipGroup";
import { TuneFields } from "@/components/theme-builder/TuneFields";
import { WallpaperFields } from "@/components/theme-builder/WallpaperFields";
import { PackPreview } from "@/components/theme-builder/PackPreview";
import { ThemeTile } from "@/components/theme-builder/ThemeTile";
import { useAdmin } from "../AdminContext";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { Hint, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import {
  draftOfTheme,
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
// The gallery is the admin frame's (useThemeGallery), stored whole through
// its `commit`; a theme being edited is a draft here until it saves.

const COLOR_FIELDS: { key: keyof ColorSet; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "foreground", label: "Text & surfaces" },
  { key: "accentFrom", label: "Accent start" },
  { key: "accentTo", label: "Accent end" },
];

const badge = "shrink-0 rounded bg-fg/15 px-1 text-[9px] font-medium tracking-wide text-ink-70 uppercase";

export default function ThemesManager({ initialEdit, initialAdd }: { initialEdit?: string; initialAdd?: string }) {
  const { themes, themePacks, draft: site } = useAdmin();
  const { entries, commit } = themes;
  const confirm = useConfirm();
  const toast = useToast();
  const gallery = useMemo(() => resolveThemeGallery(entries), [entries]);
  // Which look the open editor edits and previews.
  const [mode, setMode] = useState<Mode>("dark");
  const [dragKey, setDragKey] = useState<string | null>(null);

  // The theme the site's default look was taken from, if it still names one.
  const defaultPack = packByRef(themePacks, site.settings.theme.preset);
  const isDefault = (pack: ThemePack) => !!defaultPack && packKey(defaultPack) === packKey(pack);

  const failed = (e: unknown, what: string) => toast(e instanceof Error ? e.message : what, "error");

  const editor = useItemEditor<ThemeDraft>({
    basePath: "/admin/themes",
    initialEdit,
    // ?add= (#735): a new theme's editor opens.
    initialAdd: initialAdd ? {} : undefined,
    draftOf: (target) => {
      if (target.kind === "new") return newThemeDraft(gallery);
      const r = gallery.find((x) => x.key === target.id);
      return r ? draftOfTheme(r) : null;
    },
    stored: storedTheme,
    validate: validateTheme,
    save: async (key, d, opts) => {
      const before = gallery.find((x) => x.key === key);
      await commit((list) => withTheme(list, key, d), opts);
      // The site's own copy of its default theme follows the edit.
      if (before) site.followDefaultTheme(before.pack, { ...d.pack, key: before.pack.key });
    },
    add: async (d) => {
      const key = newThemeEntryKey();
      await commit((list) => withNewTheme(list, key, d));
      toast("Theme added");
      return { id: key };
    },
  });
  const { target, draft, state } = editor;
  const openKey = target?.kind === "item" ? target.id : null;
  const editing = target !== null;
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });

  const move = (key: string, to: number) => void commit((list) => withMove(list, key, to)).catch((e) => failed(e, "Couldn't save the order"));

  function duplicate(r: ResolvedThemeEntry, pack: ThemePack) {
    let name = "";
    void commit((list) => {
      const copy = withCopy(list, r.key, pack);
      name = copy.name;
      return copy.list;
    }).then(
      () => toast(`Added “${name}”`),
      (e) => failed(e, "Couldn't duplicate it")
    );
  }

  // Confirmed: discards every customization of the pack at once, with no undo
  // (aligned with the visitor-side destructive actions, #121). The entry
  // keeps its place and its hidden state.
  async function reset(r: ResolvedThemeEntry) {
    const ok = await confirm({
      title: `Reset “${r.pack.name}”?`,
      message: "Restores the built-in theme, discarding your edits to it.",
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
    if (shipped) {
      if (openKey === r.key) editor.adopt(draftOfTheme(shipped));
      site.followDefaultTheme(r.pack, shipped.pack);
    }
    toast(`Reset “${r.pack.name}”`);
  }

  async function remove(r: ResolvedThemeEntry) {
    const ok = await confirm({
      title: `Delete “${r.pack.name}”?`,
      message:
        "Visitors who applied it keep their copy; the site's default theme, if it was this one, keeps its colors but no longer names it.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await commit((list) => list.filter((e) => e.key !== r.key));
    } catch (e) {
      failed(e, "Couldn't delete it");
      return;
    }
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
    const field = (patch: Partial<ThemePack>) => set({ ...draft, pack: { ...pack, ...patch } });
    const siteDefault = !isNew && isDefault(pack);
    const summaries = themeSummaries(draft, mode, siteDefault);
    const wallpaper = (dark ? pack.wallpaper : pack.wallpaperLight) ?? null;
    const idBase = `theme-${(openKey ?? "new").replace(/\W+/g, "-")}`;
    const r = openEntry;
    return (
      <InPlaceEditor
        label={isNew ? "New theme" : `Edit ${r?.pack.name ?? pack.name}`}
        icon={
          <span
            aria-hidden
            className="h-6 w-6 rounded-full ring-1 ring-fg/15"
            style={{ backgroundImage: `linear-gradient(135deg, ${pack.dark.accentFrom}, ${pack.dark.accentTo})` }}
          />
        }
        title={pack.name.trim() || "Unnamed theme"}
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
        footerActions={
          r && (
            <>
              <button type="button" onClick={() => duplicate(r, pack)} className={buttonClasses("ghost", "sm")}>
                Duplicate
              </button>
              {r.builtin !== undefined && r.edited && (
                <button type="button" onClick={() => void reset(r)} className={buttonClasses("ghost", "sm")}>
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
                <TextField label="Name" required maxLength={40} value={pack.name} onChange={(e) => field({ name: e.target.value.slice(0, 40) })} />
                {/* Design and scene for the look being edited: light can
                    diverge from dark (#334); setting light to the same as
                    dark folds it back. */}
                <div className="grid gap-4 @[520px]:grid-cols-2">
                  <SelectField
                    label="Design"
                    value={packDesign(pack, dark)}
                    onChange={(e) => {
                      const design = e.target.value as DesignId;
                      field(dark ? { design } : { designLight: design === pack.design ? undefined : design });
                    }}
                  >
                    {DESIGNS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label="Scene"
                    value={packScene(pack, dark)}
                    onChange={(e) => {
                      const scene = e.target.value as SceneId;
                      field(dark ? { scene } : { sceneLight: scene === pack.scene ? undefined : scene });
                    }}
                  >
                    {SCENES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div role="group" aria-labelledby={`${idBase}-colors`} className="flex flex-col gap-2">
                  <span id={`${idBase}-colors`} className={fieldLabelClasses}>
                    Colors of the {mode} look
                  </span>
                  <div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-4">
                    {COLOR_FIELDS.map((f) => (
                      <label key={f.key} className="flex items-center gap-2 text-xs">
                        <input
                          type="color"
                          value={cs[f.key]}
                          onChange={(e) => field({ [mode]: { ...cs, [f.key]: e.target.value } })}
                          className="h-8 w-8 shrink-0 cursor-pointer rounded border border-fg/10 bg-transparent"
                        />
                        <span className="text-ink-70">{f.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <Hint>These are the {mode} look&apos;s. Switch to {dark ? "Light" : "Dark"} above for the other.</Hint>
              </>
            ),
          },
          {
            id: "fonts",
            label: "Fonts",
            summary: summaries.fonts,
            content: (
              <>
                {/* Fonts a pack may carry (#330); "Visitor's choice" leaves
                    them alone. */}
                <div className="grid gap-4 @[520px]:grid-cols-2">
                  <SelectField
                    label="Font"
                    value={pack.font ?? ""}
                    onChange={(e) => field({ font: (e.target.value || undefined) as FontId | undefined })}
                    style={pack.font ? { fontFamily: fontVar(pack.font) } : undefined}
                  >
                    <option value="">Visitor&apos;s choice</option>
                    {FONTS.map((f) => (
                      <option key={f.id} value={f.id} style={{ fontFamily: fontVar(f.id) }}>
                        {f.name}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label="Heading font"
                    value={pack.headingFont ?? ""}
                    onChange={(e) => field({ headingFont: (e.target.value || undefined) as FontId | undefined })}
                    style={pack.headingFont ? { fontFamily: fontVar(pack.headingFont) } : undefined}
                  >
                    <option value="">Visitor&apos;s choice</option>
                    {FONTS.map((f) => (
                      <option key={f.id} value={f.id} style={{ fontFamily: fontVar(f.id) }}>
                        {f.name}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <Hint>A theme without fonts of its own keeps whichever the visitor, or the site, has chosen.</Hint>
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
                <TuneFields value={pack.tune ?? null} onChange={(tune) => field({ tune: tune ?? undefined })} idPrefix={idBase} compact />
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
                </div>
              </>
            ),
          },
          {
            id: "gallery",
            label: "Gallery",
            summary: summaries.gallery,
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
        <p className="min-w-0 flex-1 basis-80 text-sm text-ink-70">
          {siteLookLine(site.settings, defaultPack?.name ?? null).join(" · ")}.{" "}
          <Link href="/admin/look" className="underline underline-offset-2 hover:text-fg">
            Site look
          </Link>
        </p>
        <button type="button" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
          New theme
        </button>
      </div>

      {/* The tiles, as many across as fit. The editor a tile opens follows it
          in the markup and spans every column; the grid is dense, so it sits
          under the tile's own row and the tiles after it close the row up. */}
      <section aria-label="Themes" className="@container">
        <ul className="grid grid-flow-row-dense grid-cols-2 gap-3 @[40rem]:grid-cols-3 @[56rem]:grid-cols-4 @[72rem]:grid-cols-5">
          {gallery.map((r, index) => {
            const isOpen = r.key === openKey;
            // The open theme's tile follows its draft as it is edited.
            const pack = isOpen && draft ? draft.pack : r.pack;
            const hidden = isOpen && draft ? draft.hidden : r.hidden;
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
                  className={`glass-card relative flex flex-col gap-2 p-2 [--surface-lift:0px] ${dragKey === r.key ? "opacity-50" : ""} ${
                    isOpen ? "border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)]" : ""
                  }`}
                >
                  <div className="grid grid-cols-2 gap-1">
                    <ThemeTile tall design={packDesign(pack, true)} scene={packScene(pack, true)} colors={pack.dark} mode="dark" />
                    <ThemeTile tall design={packDesign(pack, false)} scene={packScene(pack, false)} colors={pack.light} mode="light" />
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 pl-1">
                    {!editing && (
                      <span
                        draggable
                        onDragStart={(e) => {
                          setDragKey(r.key);
                          e.dataTransfer.setData("text/plain", r.key);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragKey(null)}
                        title="Drag to reorder"
                        aria-hidden
                        className="relative z-10 cursor-grab text-ink-40 select-none"
                      >
                        ⋮⋮
                      </span>
                    )}
                    {/* The name is the button, stretched over the tile. */}
                    <button
                      type="button"
                      data-row-open
                      aria-label={isOpen ? `Close ${pack.name}` : `Edit ${pack.name}`}
                      aria-expanded={isOpen}
                      onClick={(e) => (isOpen ? editor.requestClose() : open({ kind: "item", id: r.key }, e.currentTarget.closest("[data-card]")))}
                      title={pack.name}
                      className="row-open min-w-0 flex-1 text-left text-sm font-medium [overflow-wrap:anywhere]"
                    >
                      {/* Whole, over as many lines as it takes: a name holds
                          40 characters, and cut to one line or two on a
                          phone, two alike lost what told them apart (#1094). */}
                      {pack.name}
                    </button>
                    {isDefault(r.pack) && <span className={badge}>Site default</span>}
                    {hidden && <span className={badge}>Hidden</span>}
                    {editor.flashId === r.key && (
                      <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                        Saved
                      </span>
                    )}
                    <span className="relative z-10 -my-1.5">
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
      <p data-steps-aside className="text-xs text-ink-50">
        {gallery.filter((r) => r.builtin === DEFAULT_THEME_NAME).length > 0 ? "Default is the look CtrlCenter ships with. " : ""}
        Themes are offered to visitors in this order; drag a tile by its handle, or use its menu, to move it.
      </p>
    </div>
  );
}
