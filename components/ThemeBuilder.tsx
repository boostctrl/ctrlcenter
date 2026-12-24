"use client";

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { DEFAULT_THEME_NAME, DENSITIES, packDesign, packKey, packScene, type ThemePack, type VisitorTheming } from "@/lib/theme";
import type { CustomTheme, Promote } from "@/lib/prefs";
import { buttonClasses } from "@/lib/buttons";
import { DESIGN_NAMES } from "./theme-builder/constants";
import { useThemeDraft, type ThemeDraft } from "./theme-builder/useThemeDraft";
import { OptionCard, OptionGrid } from "./theme-builder/OptionCard";
import { ThemeTile } from "./theme-builder/ThemeTile";
import ThemeEditor, { ModeSwitch, lookName } from "./theme-builder/ThemeEditor";
import type { Mode } from "./prefs/themeApply";

// Your themes (#639), in the admin's Themes pattern (#587): the site's themes
// and your own as tiles. Pressing one puts it on, and Edit opens its editor
// under its row (#717), with Dark and Light in the editor's header. A site theme is kept
// as it is: changing one saves a theme of your own. What may be changed
// follows Admin → Site look → Visitors can change (#335): under "themes
// only" the tiles are all there is.
//
// `promote` is only passed for an admin session: it offers "set as site
// theme" and "add to site themes" on your own themes, and carries the site
// default's mode, which promotion keeps.

// `own` is the look on screen when no theme holds it (#760).
type Open = { kind: "pack"; key: string } | { kind: "saved"; id: string } | { kind: "own" };
const tileKey = (o: Open) => (o.kind === "pack" ? `pack:${o.key}` : o.kind === "saved" ? `saved:${o.id}` : "own");

// Keeps `el` where it is on the screen through a change to the page about to
// be made (#826): a theme with a density of its own draws what's above its
// tile shorter or taller, which moved the tile by up to 240px on a phone.
// Once the change is drawn, and again once a font it brought has loaded,
// unless the page has been scrolled in between.
function holdInPlace(el: HTMLElement) {
  const top = el.getBoundingClientRect().top;
  const hold = () => {
    const moved = el.getBoundingClientRect().top - top;
    if (el.isConnected && Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: "instant" });
  };
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      hold();
      const at = window.scrollY;
      void document.fonts?.ready.then(() => {
        if (window.scrollY === at) hold();
      });
    })
  );
}

// A tile's preview, in the mode a theme goes on (#745). Before the look has
// hydrated React doesn't know that mode, but the inline theme script has
// marked <html> with .theme-light for the page it painted: both modes'
// previews are drawn and CSS shows that one, where a light preview showed
// on a dark device until the page had loaded.
function ForMode({ hydrated, mode, render }: { hydrated: boolean; mode: Mode; render: (mode: Mode) => ReactNode }) {
  if (hydrated) return render(mode);
  return (
    <>
      <span className="contents [.theme-light_&]:hidden">{render("dark")}</span>
      <span className="hidden [.theme-light_&]:contents">{render("light")}</span>
    </>
  );
}

// Which theme a mode is wearing, your own look, or the site's where that's
// none of its themes.
function wornName(d: ThemeDraft, packs: ThemePack[], mode: Mode): string {
  return d.wornTheme(packs, mode) ?? lookName(d, mode);
}

export default function ThemeBuilder({
  packs,
  policy = "all",
  promote,
  bothLooks = false,
}: {
  packs: ThemePack[];
  policy?: Exclude<VisitorTheming, "none">;
  promote?: Promote;
  // A theme goes on both looks, dark and light, with no switch for which
  // (#980): in the welcome, where someone picks one look for everything.
  bothLooks?: boolean;
}) {
  const packsOnly = policy === "packs";
  const d = useThemeDraft(promote);
  const { editMode, customThemes } = d;
  const [open, setOpen] = useState<Open | null>(null);
  // A site theme saved as one of yours: its editor follows it once the list
  // holds it.
  const [justSaved, setJustSaved] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const editorId = useId();
  const packsLabel = useId();
  const savedLabel = useId();

  useEffect(() => {
    if (!justSaved) return;
    const t = [...customThemes].reverse().find((x) => x.name === justSaved);
    if (!t) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the stored list
    setOpen({ kind: "saved", id: t.id });
    setJustSaved(null);
  }, [justSaved, customThemes]);

  const close = () => {
    setOpen(null);
    // Back to the mode you chose, after looking at the other one.
    d.setPreviewMode(null);
  };
  const isOpen = (o: Open) =>
    !!open &&
    (o.kind === "pack"
      ? open.kind === "pack" && open.key === o.key
      : o.kind === "saved"
        ? open.kind === "saved" && open.id === o.id
        : open.kind === "own");

  const line = `Dark: ${wornName(d, packs, "dark")} · Light: ${wornName(d, packs, "light")}.`;
  // What Edit is for: the theme whose editor is open, else the tile the
  // look being edited is wearing, else, a look of your own that no tile
  // holds, that look itself (#760), to save as a theme. The site's look is
  // one too where the admin made it, so nobody's left without Edit (#1285).
  const nameOf = (o: Open) =>
    o.kind === "pack"
      ? packs.find((p) => packKey(p) === o.key)?.name
      : o.kind === "saved"
        ? customThemes.find((t) => t.id === o.id)?.name
        : lookName(d, editMode);
  const wornPacks = d.wornPacks(packs, editMode);
  const wornPack = wornPacks.at(0);
  const wornSaved = wornPack ? undefined : customThemes.find((t) => d.savedActive(t, editMode));
  // A look of your own that no theme holds: once replaced it can't be
  // recovered (#121). The site's look, chosen by no one here, always can.
  const ownIn = (mode: Mode) => d.chosenFor(mode) && !d.wornTheme(packs, mode);
  const ownLook = d.hydrated && (bothLooks ? ownIn("dark") || ownIn("light") : d.chosenFor(editMode) && !wornPack && !wornSaved);
  const openName = open ? nameOf(open) : undefined;
  const worn: { open: Open; name: string } | null =
    open && openName
      ? { open, name: openName }
      : wornPack
        ? { open: { kind: "pack", key: packKey(wornPack) }, name: wornPack.name }
        : wornSaved
          ? { open: { kind: "saved", id: wornSaved.id }, name: wornSaved.name }
          : d.hydrated
            ? { open: { kind: "own" }, name: lookName(d, editMode) }
            : null;

  const editorFor = (o: Open) => {
    if (packsOnly) return null;
    if (o.kind === "own") return <ThemeEditor id={editorId} d={d} promote={promote} onClose={close} onSaved={setJustSaved} />;
    if (o.kind === "pack") {
      const pack = packs.find((p) => packKey(p) === o.key);
      return pack ? <ThemeEditor id={editorId} d={d} pack={pack} promote={promote} onClose={close} onSaved={setJustSaved} /> : null;
    }
    const theme = customThemes.find((t) => t.id === o.id);
    return theme ? <ThemeEditor id={editorId} d={d} theme={theme} promote={promote} onClose={close} onSaved={setJustSaved} /> : null;
  };

  // A tile puts its theme on, and nothing more (#717): pressing a theme
  // also opened its editor, which on a phone made the page some 3,900px
  // tall for someone only switching. With an editor already open, it moves
  // to the theme picked. A press always puts it on (#660), so one theme can
  // go on Dark and then on Light. Over a look no theme holds, it asks
  // first (#760), as Use the site's theme does.
  const press = async (o: Open, apply: () => void) => {
    // A theme another browser keeps (#1051) isn't one this browser can put
    // back either.
    const elsewhere = d.nameFromElsewhere(editMode);
    if (
      ownLook &&
      !(await d.confirm({
        title: `Use ${nameOf(o) ?? "this theme"}?`,
        message: `${
          elsewhere
            ? `Your ${editMode} look is ${elsewhere}, a theme saved in another browser, not this one, so here it can't be recovered once replaced.`
            : `Your ${bothLooks ? "" : `${editMode} `}look is your own, not saved as a theme, and can't be recovered once replaced.`
        }${packsOnly ? "" : " To keep it, close this, then Edit your own look and Save as my theme."}`,
        confirmLabel: `Use ${nameOf(o) ?? "this theme"}`,
        danger: true,
      }))
    )
      return;
    const tile = [...(root.current?.querySelectorAll<HTMLElement>("[data-theme-tile]") ?? [])].find((el) => el.dataset.themeTile === tileKey(o));
    if (tile) holdInPlace(tile);
    apply();
    if (!packsOnly && open && !isOpen(o)) setOpen(o);
  };

  const grid = "grid grid-flow-row-dense grid-cols-2 gap-2 @[28rem]:grid-cols-3 @[40rem]:grid-cols-4 @[56rem]:grid-cols-5";

  return (
    <div ref={root} className="@container flex flex-col gap-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_16rem] space-y-1">
          <h2 className="text-sm font-semibold text-ink-90">Theme</h2>
          <p className="text-[0.8125rem] leading-relaxed text-ink-60">
            {bothLooks ? "Press a theme to use it, in light and dark alike. My account can give each its own." : <>{line} {packsOnly ? `Press a theme to use it for your ${editMode} look.` : "Press a theme to use it, and Edit to change it."}</>}
          </p>
        </div>
        {/* With no editor open to hold it, the switch for which look a
            theme goes on sits here. */}
        {!bothLooks && (packsOnly || !open) && <ModeSwitch d={d} label="Theme for" hint="which look a theme goes on, dark or light" />}
        {/* The editor of the theme the look is wearing, as a second step
            (#717). Opened, it's under the theme's row, brought into view. */}
        {!packsOnly && worn && (
          <button
            type="button"
            aria-expanded={isOpen(worn.open)}
            aria-controls={editorId}
            onClick={() => {
              if (isOpen(worn.open)) return close();
              setOpen(worn.open);
              // Into view, and focus with it (#765): left on this button,
              // it was above the screen, and Tab went through the gallery.
              requestAnimationFrame(() => {
                const editor = document.getElementById(editorId);
                editor?.scrollIntoView?.({ block: "nearest" });
                editor?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
              });
            }}
            className={`${buttonClasses("ghost", "sm")} shrink-0`}
          >
            Edit {worn.name}
          </button>
        )}
      </div>

      {/* Your own look's editor, above the themes, as no tile holds it. */}
      {open?.kind === "own" && editorFor(open)}

      <div className="flex flex-col gap-2">
        <span id={packsLabel} className="text-[10px] font-semibold tracking-[0.15em] text-ink-50 section-label">
          The site&apos;s themes
        </span>
        {/* A named group around a plain list: the group's role on the list
            itself would leave its items orphaned. */}
        <OptionGrid labelledBy={packsLabel}>
        <ul className={grid}>
          {packs.map((p) => {
            const o: Open = { kind: "pack", key: packKey(p) };
            return (
              <Fragment key={o.key}>
                <li className="list-none" data-theme-tile={tileKey(o)}>
                  <OptionCard
                    onClick={() =>
                      press(o, () => {
                        // The one on screen last, for its undo.
                        if (bothLooks) d.applyPack(p, editMode === "dark" ? "light" : "dark");
                        d.applyPack(p, editMode);
                      })
                    }
                    // What's worn is known once the stored look has loaded.
                    selected={d.hydrated && wornPacks.includes(p)}
                    name={p.name}
                    // Its density too, where it sets one: no preview shows it.
                    title={[p.name, DESIGN_NAMES[packDesign(p, editMode === "dark")], DENSITIES.find((x) => x.id === p.density)?.name].filter(Boolean).join(" · ")}
                    badge={(p.builtin ?? p.name) === DEFAULT_THEME_NAME ? "Default" : undefined}
                  >
                    <ForMode
                      hydrated={d.hydrated}
                      mode={editMode}
                      render={(m) => <ThemeTile design={packDesign(p, m === "dark")} scene={packScene(p, m === "dark")} colors={p[m]} mode={m} />}
                    />
                  </OptionCard>
                </li>
                {isOpen(o) && <li className="col-span-full list-none">{editorFor(o)}</li>}
              </Fragment>
            );
          })}
        </ul>
        </OptionGrid>
      </div>

      {!packsOnly && <YourThemes d={d} labelId={savedLabel} grid={grid} isOpen={isOpen} press={press} editorFor={editorFor} />}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-fg/10 pt-4">
        <p className="text-[0.8125rem] text-ink-60">Back to the look the site gives everyone, in both modes.</p>
        <button
          type="button"
          onClick={async () => {
            // An unsaved look can't be recovered (#121).
            if (
              await d.confirm({
                title: "Use the site's theme?",
                message:
                  "Returns the colors, design, scene, fonts and icons to the site's, in both modes, and the look's density, text size, headings and number font with them. A look you haven't saved as a theme can't be recovered.",
                confirmLabel: "Use the site's theme",
                danger: true,
              })
            ) {
              d.resetTheme();
              close();
            }
          }}
          className={buttonClasses("ghost", "sm")}
        >
          Use the site&apos;s theme
        </button>
      </div>
    </div>
  );
}

// Your own themes (#639): tiles like the site's, a code pasted in or a file
// imported to add more, and the whole list exported to carry elsewhere.
function YourThemes({
  d,
  labelId,
  grid,
  isOpen,
  press,
  editorFor,
}: {
  d: ThemeDraft;
  labelId: string;
  grid: string;
  isOpen: (o: Open) => boolean;
  press: (o: Open, apply: () => void) => void;
  editorFor: (o: Open) => React.ReactNode;
}) {
  // Taken apart first: the draft holds a ref (the file input's), and reading
  // through it during render reads like reading that ref.
  const {
    customThemes,
    editMode,
    applyNamedTheme,
    savedActive,
    hasDuplicateNames,
    pasteOpen,
    setPasteOpen,
    pasteText,
    setPasteText,
    pasteCode,
    fileInputRef,
    exportThemes,
    handleImportFile,
    codeStatus,
    importStatus,
    promoteStatus,
    galleryStatus,
  } = d;
  const statuses = [codeStatus, importStatus, promoteStatus, galleryStatus].filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className="text-[10px] font-semibold tracking-[0.15em] text-ink-50 section-label">
        Your themes
      </span>
      {customThemes.length === 0 ? (
        <p className="text-[0.8125rem] text-ink-60">
          None yet. Change a theme above and save it as yours, paste a code, or import a file from another browser.
        </p>
      ) : (
        <OptionGrid labelledBy={labelId}>
        <ul className={grid}>
          {customThemes.map((t: CustomTheme) => {
            const o: Open = { kind: "saved", id: t.id };
            return (
              <Fragment key={t.id}>
                <li className="list-none" data-theme-tile={tileKey(o)}>
                  <OptionCard
                    onClick={() => press(o, () => applyNamedTheme(t.id))}
                    selected={savedActive(t)}
                    name={t.name}
                    title={`${t.name} · ${DESIGN_NAMES[t.design]}`}
                  >
                    <ThemeTile
                      design={editMode === "dark" ? t.design : t.designLight}
                      scene={editMode === "dark" ? t.scene : t.sceneLight}
                      colors={t[editMode]}
                      mode={editMode}
                    />
                  </OptionCard>
                </li>
                {isOpen(o) && <li className="col-span-full list-none">{editorFor(o)}</li>}
              </Fragment>
            );
          })}
        </ul>
        </OptionGrid>
      )}
      {/* Two of your themes can share a name (an import keeps any that
          differ); Save overwrites by id, so it's only a nudge (#144). */}
      {hasDuplicateNames && <p className="text-xs text-ink-55">Some of your themes share a name: rename one so you can tell them apart.</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={() => setPasteOpen(!pasteOpen)} aria-expanded={pasteOpen} className={buttonClasses("ghost", "sm")}>
          Paste a code
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} className={buttonClasses("ghost", "sm")}>
          Import a file
        </button>
        {customThemes.length > 0 && (
          <button type="button" onClick={exportThemes} className={buttonClasses("ghost", "sm")}>
            Export them all
          </button>
        )}
        <input ref={fileInputRef} type="file" accept="application/json,.json" onChange={handleImportFile} aria-label="Import themes file" className="hidden" />
      </div>
      {pasteOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pasteCode();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste a theme code or link"
            aria-label="Theme code"
            spellCheck={false}
            className="accent-focus min-w-0 flex-1 basis-56 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 font-mono text-xs text-fg outline-none transition-colors"
          />
          <button type="submit" disabled={!pasteText.trim()} className={buttonClasses("primary", "sm")}>
            Apply
          </button>
        </form>
      )}
      {statuses.map((s) => (
        <p key={s} role="status" className="text-xs text-ink-60">
          {s}
        </p>
      ))}
    </div>
  );
}
