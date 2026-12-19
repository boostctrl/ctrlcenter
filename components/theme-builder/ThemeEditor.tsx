"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { ChipGroup } from "../ChipGroup";
import { RenameField } from "../InlineRename";
import { buttonClasses } from "@/lib/buttons";
import type { ThemePack } from "@/lib/theme";
import { keptThemeName, THEME_NAME_KEPT, type CustomTheme } from "@/lib/prefs";
import type { Mode } from "../prefs/themeApply";
import { TABS } from "./constants";
import type { ThemeDraft } from "./useThemeDraft";
import ColorsTab from "./ColorsTab";
import DesignTab from "./DesignTab";
import TuneTab from "./TuneTab";
import SceneTab from "./SceneTab";
import FontTab from "./FontTab";
import { PreviewCard } from "./PreviewCard";

// A theme's editor, under its tile's row (#639): which theme, whether the
// look still is it, Dark and Light, the parts of the theme as tabs that wrap
// rather than clip on a phone, and what saving does. A site theme is kept
// as it is: the changes become a theme of your own. One of yours saves over
// itself.

const EDIT_TABS = TABS.filter((t) => t.id !== "themes");
type EditTab = (typeof EDIT_TABS)[number]["id"];

const GLYPH = (mode: Mode) =>
  mode === "dark" ? (
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  ) : (
    <>
      <circle cx="12" cy="12" r="5" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </>
  );

// Which look is on screen and being changed: dark or light, previewed live
// without changing the mode you chose. Its name is on screen (#730): beside
// a mode's own Light and Dark, an unnamed one read as the same control.
// Which look, dark or light. Until the look has hydrated neither is
// pressed (#745): the mode on screen isn't known to React yet, and Light
// showed pressed on a dark device until the page had loaded.
export function ModeSwitch({ d, label, hint }: { d: ThemeDraft; label: string; hint: string }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span aria-hidden className="text-xs text-ink-60">
        {label}
      </span>
      <ChipGroup
      label={`${label}: ${hint}`}
      capitalize
      options={(["dark", "light"] as const).map((m): { value: Mode | ""; label: ReactNode } => ({
        value: m,
        label: (
          <>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {GLYPH(m)}
            </svg>
            {m}
          </>
        ),
      }))}
      value={d.hydrated ? d.editMode : ""}
      onChange={(m) => {
        if (m) d.setPreviewMode(m);
      }}
      />
    </div>
  );
}

export default function ThemeEditor({
  id,
  d,
  pack,
  theme,
  promote,
  onClose,
  onSaved,
}: {
  id: string;
  d: ThemeDraft;
  pack?: ThemePack;
  theme?: CustomTheme;
  promote?: { siteMode: "system" | "light" | "dark" };
  onClose: () => void;
  // A site theme saved as one of yours, by the name it was saved under.
  onSaved: (name: string) => void;
}) {
  // Neither: the look on screen, colors of your own that no theme holds
  // (#760), to be saved as a theme.
  const own = !pack && !theme;
  const [tab, setTab] = useState<EditTab>("colors");
  // Kept whole, as a saved theme's name is (#1094).
  const [saveName, setSaveName] = useState(() => (pack ? keptThemeName(`My ${pack.name}`) : own ? "My look" : ""));
  const [renaming, setRenaming] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const name = theme?.name ?? pack?.name ?? "your own look";
  // Whether the look on screen is still the theme as it is.
  const same = theme ? d.savedActive(theme) : pack ? d.packActive(pack, d.editMode) : true;

  function revert() {
    if (theme) d.applyNamedTheme(theme.id);
    else if (pack) d.applyPack(pack, d.editMode);
  }

  async function saveAsMine() {
    // The name as it's kept: whole, up to THEME_NAME_KEPT, and cut between
    // words only where it's shown (#1032, #1094).
    const n = keptThemeName(saveName);
    if (!n) return;
    // A name you already use updates that theme, once confirmed, rather
    // than adding a second under the same name.
    const existing = d.customThemes.find((t) => t.name.toLowerCase() === n.toLowerCase());
    if (
      existing &&
      !(await d.confirm({
        title: `Update “${existing.name}”?`,
        message: "One of your themes already has this name. It will be replaced with the look on screen now, both modes.",
        confirmLabel: "Update",
      }))
    )
      return;
    const ok = d.saveNamedTheme(n, existing?.id);
    setSaveFailed(!ok);
    if (ok) onSaved(n);
  }

  async function remove() {
    if (!theme) return;
    const ok = await d.confirm({
      title: `Delete “${theme.name}”?`,
      message: "It can't be recovered. The look on screen stays as it is.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    d.deleteNamedTheme(theme.id);
    onClose();
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: EDIT_TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = EDIT_TABS[(to + EDIT_TABS.length) % EDIT_TABS.length].id;
    setTab(next);
    document.getElementById(`tb-tab-${next}`)?.focus();
  }

  return (
    <section
      id={id}
      aria-label={`Editing ${name}`}
      className="@container flex flex-col gap-4 rounded-2xl border border-[color-mix(in_srgb,var(--accent-from)_35%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_6%,transparent)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_14rem] space-y-1">
          {renaming && theme ? (
            <RenameField
              initialValue={theme.name}
              label={`Rename ${theme.name}`}
              maxLength={THEME_NAME_KEPT}
              onCommit={(v) => {
                if (v) setSaveFailed(!d.renameNamedTheme(theme.id, v));
                setRenaming(false);
              }}
              onCancel={() => setRenaming(false)}
              className="accent-focus w-full rounded-md border border-fg/15 bg-fg/5 px-2 py-1 text-base font-bold text-fg outline-none"
            />
          ) : (
            // The whole name, which a card shows cut (#1094).
            <h3 className="text-base font-bold [overflow-wrap:anywhere]">Editing {name}</h3>
          )}
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-60" role="status">
            {own ? "Not saved as a theme yet" : same ? (theme ? "As you saved it" : "As the site has it") : theme ? "Changed, not saved yet" : "Changed"}
            {!same && (
              <button type="button" onClick={revert} className="underline underline-offset-2 hover:text-ink-90">
                Undo the changes
              </button>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ModeSwitch d={d} label="Editing" hint="which look, dark or light" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the editor"
            className={`${buttonClasses("ghost", "icon")} shrink-0`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Wraps onto a second line on a narrow phone, so no part is out of
          sight (#125). */}
      <div role="tablist" aria-label="Parts of the theme" className="flex flex-wrap gap-1">
        {EDIT_TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tb-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`tb-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={`min-h-9 rounded-full border px-3.5 text-xs font-medium transition-colors pointer-coarse:min-h-11 ${
              tab === t.id ? "border-fg/25 bg-fg/10 text-fg" : "border-fg/10 text-ink-60 hover:bg-fg/5 hover:text-ink-90"
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="grid gap-5 @[44rem]:grid-cols-[minmax(0,1fr)_15rem] @[44rem]:items-start">
        <div className="min-w-0">
          {tab === "colors" && <ColorsTab d={d} />}
          {tab === "design" && <DesignTab d={d} />}
          {tab === "tune" && <TuneTab d={d} />}
          {tab === "scene" && <SceneTab d={d} canUpload={!!promote} />}
          {tab === "font" && <FontTab d={d} />}
        </div>
        {/* The look as it stands, beside the controls where there's room;
            on a phone the page itself is the preview. */}
        <div className="hidden @[44rem]:sticky @[44rem]:top-4 @[44rem]:block">
          <PreviewCard mode={d.editMode} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-fg/10 pt-4">
        {pack || own ? (
          <>
            <p className="w-full text-xs text-ink-60">
              {pack
                ? "A site theme is kept as it is: your changes become a theme of your own, both modes."
                : "Save it to keep it: a theme of your own, both modes, to put back on whenever you like."}
            </p>
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveAsMine();
              }}
              aria-label="Name for your theme"
              maxLength={THEME_NAME_KEPT}
              className="accent-focus min-w-0 flex-1 basis-48 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-fg outline-none transition-colors"
            />
            <button type="button" onClick={() => void saveAsMine()} disabled={!saveName.trim()} className={buttonClasses("primary", "sm")}>
              Save as my theme
            </button>
          </>
        ) : theme ? (
          <>
            <button
              type="button"
              onClick={() => setSaveFailed(!d.saveNamedTheme(theme.name, theme.id))}
              disabled={same}
              className={buttonClasses("primary", "sm")}
            >
              Save
            </button>
            <button type="button" onClick={() => void d.copyCode(theme)} className={buttonClasses("ghost", "sm")}>
              Copy as code
            </button>
            <button type="button" onClick={() => setRenaming(true)} className={buttonClasses("ghost", "sm")}>
              Rename
            </button>
            {promote && (
              <>
                <button type="button" onClick={() => void d.addToGallery(theme)} disabled={d.addingToGallery} className={buttonClasses("ghost", "sm")}>
                  Add to site themes
                </button>
                <button type="button" onClick={() => void d.promoteTheme(theme)} disabled={d.promoting} className={buttonClasses("ghost", "sm")}>
                  Set as site theme
                </button>
              </>
            )}
            <span className="flex-1" />
            <button type="button" onClick={() => void remove()} className={buttonClasses("danger", "sm")}>
              Delete
            </button>
          </>
        ) : null}
        {saveFailed && (
          <p role="status" className="w-full text-xs text-status-down">
            Couldn&apos;t save it: your browser is blocking storage (private mode, or full).
          </p>
        )}
      </div>
    </section>
  );
}
