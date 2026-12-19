"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useLookPrefs } from "../PrefsProvider";
import type { Mode } from "../prefs/themeApply";
import { useConfirm } from "../admin/Confirm";
import {
  colorSetsEqual,
  newThemeEntryKey,
  packDesign,
  packScene,
  resolveThemeGallery,
  sceneFxEqual,
  semanticEqual,
  tunesEqual,
  uniquePackName,
  wallpaperEqual,
} from "@/lib/theme";
import { derivePalette } from "@/lib/color";
import type { ModeColors, ThemePack } from "@/lib/theme";
import {
  decodeThemeCode,
  encodeThemeCode,
  nameFromElsewhere,
  newThemeId,
  packFromCustomTheme,
  parseThemesExport,
  sharedThemeHosts,
  siteThemeFromCustomTheme,
  themeName,
} from "@/lib/prefs";
import type { CustomTheme, ThemeColors } from "@/lib/prefs";
import { saveSettingsPatch } from "../admin/settingsApi";
import { apiErrorMessage } from "../admin/apiError";
import type { ThemeEntryConfig } from "@/lib/schema";
import { downloadJson } from "@/lib/download";
import { deepenForLight } from "../scenes/color";
import { DEFAULT_DRAFT, MODE_DEFAULTS } from "./constants";

// The theme builder's state: the visitor-prefs actions it edits through, the
// color draft behind the pickers, the save/rename/import/promote flows and
// their status lines. One hook so every tab shares a single draft; each tab
// is its own component under ./theme-builder taking the result as `d`.
//
// `promote` is only passed for an admin session (see ThemeBuilder).
export function useThemeDraft(promote?: { siteMode: "system" | "light" | "dark" }) {
  const {
    designFor,
    setDesign,
    sceneFor,
    setScene,
    fontFor,
    defaultFontFor,
    defaultHeadingFontFor,
    setFont,
    tuneFor,
    setTune,
    sceneFxFor,
    setSceneFx,
    colorsFor,
    headingFontFor,
    setHeadingFont,
    densityFor,
    setDensity,
    statusFor,
    setStatusColors,
    wallpaperFor,
    setWallpaper,
    applyPack,
    customThemes,
    activeLook,
    lookNames,
    activeAccent,
    applyThemeColors,
    setBaseColors,
    setAccentOverride,
    saveNamedTheme,
    applyNamedTheme,
    captureTheme,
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
  } = useLookPrefs();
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

  // Which theme a mode matches exactly — design, scene, colors, tune and
  // scene effects — so the tiles can show an active state (#328). A pack is
  // per mode (it carries no font); a saved theme is both modes, font included.
  const packActive = (p: ThemePack, mode: Mode) =>
    designFor(mode) === packDesign(p, mode === "dark") &&
    sceneFor(mode) === packScene(p, mode === "dark") &&
    colorSetsEqual(colorsFor(mode), p[mode]) &&
    tunesEqual(tuneFor(mode), p.tune ?? null) &&
    sceneFxEqual(sceneFxFor(mode), null) &&
    fontFor(mode) === (p.font ?? defaultFontFor(mode)) &&
    headingFontFor(mode) === (p.headingFont ?? defaultHeadingFontFor(mode)) &&
    semanticEqual(statusFor(mode), (mode === "dark" ? p.status : p.statusLight ?? p.status) ?? null) &&
    wallpaperEqual(wallpaperFor(mode), (mode === "dark" ? p.wallpaper : p.wallpaperLight ?? p.wallpaper) ?? null);
  // Both modes, or with `only`, that one: the line that says what each mode
  // wears names a saved theme for a mode still wearing it (#660).
  const savedActive = (t: CustomTheme, only?: Mode) =>
    (only ? [only] : (["dark", "light"] as const)).every(
      (mode) =>
        designFor(mode) === (mode === "dark" ? t.design : t.designLight) &&
        sceneFor(mode) === (mode === "dark" ? t.scene : t.sceneLight) &&
        fontFor(mode) === (mode === "dark" ? t.font : t.fontLight) &&
        colorSetsEqual(colorsFor(mode), t[mode]) &&
        tunesEqual(tuneFor(mode), mode === "dark" ? t.tune : t.tuneLight) &&
        sceneFxEqual(sceneFxFor(mode), mode === "dark" ? t.sceneFx : t.sceneFxLight) &&
        headingFontFor(mode) === ((mode === "dark" ? t.headingFont : t.headingFontLight) ?? null) &&
        densityFor(mode) === ((mode === "dark" ? t.density : t.densityLight) ?? "comfortable") &&
        semanticEqual(statusFor(mode), (mode === "dark" ? t.status : t.statusLight) ?? null) &&
        wallpaperEqual(wallpaperFor(mode), (mode === "dark" ? t.wallpaper : t.wallpaperLight) ?? null)
    );
  const paletteActive = (p: ModeColors) =>
    colorSetsEqual(colorsFor("dark"), p.dark) && colorSetsEqual(colorsFor("light"), p.light);

  // The theme last applied from a tile (this visit), so the builder can say
  // what the look is based on and offer to go back to it once it's been
  // tweaked. A pack applies to one mode; a saved theme to both.
  type Applied = { kind: "pack"; pack: ThemePack; mode: Mode } | { kind: "saved"; id: string };
  const [applied, setApplied] = useState<Applied | null>(null);
  const appliedTheme = applied?.kind === "saved" ? customThemes.find((t) => t.id === applied.id) : undefined;
  const appliedName = applied?.kind === "pack" ? applied.pack.name : appliedTheme?.name;
  const appliedActive =
    applied?.kind === "pack"
      ? packActive(applied.pack, applied.mode)
      : appliedTheme
        ? savedActive(appliedTheme)
        : false;
  // Modified: a theme was applied and the look no longer matches it.
  const modified = !!appliedName && !appliedActive;
  function applyPackTracked(p: ThemePack, mode: Mode) {
    applyPack(p, mode);
    setApplied({ kind: "pack", pack: p, mode });
  }
  function applyNamedThemeTracked(id: string) {
    applyNamedTheme(id);
    setApplied({ kind: "saved", id });
  }
  function revertToApplied() {
    if (!applied) return;
    if (applied.kind === "pack") applyPack(applied.pack, applied.mode);
    else applyNamedTheme(applied.id);
  }

  const [draft, setDraft] = useState<ThemeColors>(DEFAULT_DRAFT);
  const [name, setName] = useState("");
  // Saving a theme can fail when the browser blocks local storage (private
  // mode, quota); say so instead of a button that silently does nothing.
  const [saveFailed, setSaveFailed] = useState(false);
  // Which saved theme's card is showing its inline rename field (null = none).
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // The outcome of the last import, shown in the Your-themes section.
  const [importStatus, setImportStatus] = useState<string | null>(null);
  // Outcome of the last "set as site theme" (admin only), same treatment.
  const [promoteStatus, setPromoteStatus] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  // Outcome of the last "add to site themes" (admin only, #334).
  const [galleryStatus, setGalleryStatus] = useState<string | null>(null);
  const [addingToGallery, setAddingToGallery] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Whether the accent editor shows one color well or a from→to pair. Solid is
  // just a gradient with two equal stops, so this is purely a UI simplification
  // for the common "I want one color" case.
  const [accentStyle, setAccentStyle] = useState<"gradient" | "solid">(() =>
    activeAccent.from.toLowerCase() === activeAccent.to.toLowerCase()
      ? "solid"
      : "gradient"
  );

  // Keep the pickers in sync with the edit mode's colorset. Background/text come
  // from the active look's chosen-mode variant (or that mode's defaults when
  // there's no custom look yet); activeAccent resolves for the edit mode too.
  useEffect(() => {
    const cs = activeLook ? activeLook[editMode] : null;
    const dflt = MODE_DEFAULTS[editMode];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft({
      background: cs?.background ?? dflt.background,
      foreground: cs?.foreground ?? dflt.foreground,
      accentFrom: activeAccent.from,
      accentTo: activeAccent.to,
    });
  }, [activeLook, editMode, activeAccent]);

  // Auto-pair (#332): a whole palette from the accent being edited — surfaces
  // tinted toward its hue, ink and the second stop fitted for contrast, and
  // the status colors to match — for both modes at once, applied like a
  // palette tile so it's one undoable step.
  function autoPair(hueShift?: number) {
    const derived = derivePalette(draft.accentFrom, hueShift === undefined ? {} : { hueShift });
    // Each setter paints from the latest state (#429), so the last paint
    // carries the colors and both status sets whatever the order.
    applyThemeColors({ dark: derived.dark, light: derived.light });
    setStatusColors(derived.status, "dark");
    setStatusColors(derived.statusLight, "light");
  }

  // Sharing as text (#329): the current look as a code on the clipboard, a
  // pasted code (or link) adopted into the saved list and applied, and a
  // /account#theme=<code> link (or an older /you or /settings one) handled once on arrival. Status lines sit in
  // the Your-themes section like the file import's.
  const [codeStatus, setCodeStatus] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  // A saved theme is copied as it's saved, not as the look on screen,
  // which may be changed and unsaved (#660); else the look on screen, under
  // the name being typed, or "Shared look".
  async function copyCode(saved?: CustomTheme) {
    const theme = saved ?? captureTheme(name.trim() || "Shared look", newThemeId());
    const code = encodeThemeCode(theme);
    try {
      await navigator.clipboard.writeText(code);
      setCodeStatus(
        saved
          ? `Copied “${saved.name}” as a code — paste it into another browser's theme builder.`
          : "Copied this look as a code — paste it into another browser's theme builder."
      );
    } catch {
      // No clipboard (plain HTTP, denied): show the code to copy by hand.
      setPasteText(code);
      setPasteOpen(true);
      setCodeStatus("Couldn't reach the clipboard — the code is in the box below, ready to copy.");
    }
  }
  function takeCode(text: string): boolean {
    const theme = decodeThemeCode(text);
    if (!theme) {
      setCodeStatus("That isn't a theme code.");
      return false;
    }
    const adopted = adoptTheme(theme);
    setCodeStatus(
      adopted
        ? `Applied “${adopted.name}”${adopted.id === theme.id ? " and saved it to your themes" : ""}.`
        : "Couldn't save the theme — your browser is blocking local storage (private mode or full storage)."
    );
    return !!adopted;
  }
  function pasteCode() {
    if (takeCode(pasteText)) {
      setPasteText("");
      setPasteOpen(false);
    }
  }
  // The link form: offered once the stored look has hydrated (this hook's
  // own mount effect runs before PrefsProvider's, when the saved list is
  // still the empty SSR state and would be clobbered), through latest-value
  // refs so the adopt sees the loaded list, and cleared from the address bar
  // first so a reload doesn't offer it again. Nothing is applied or saved
  // until the visitor accepts (#413): a code can carry a wallpaper hosted
  // anywhere, and once saved that image loads on every page view and reports
  // each visit to its host, so the prompt names such a host.
  const takeCodeRef = useRef(takeCode);
  useEffect(() => {
    takeCodeRef.current = takeCode;
  });
  function offerLink(hash: string) {
    const theme = decodeThemeCode(hash);
    if (!theme) {
      setCodeStatus("That link doesn't carry a theme code.");
      return;
    }
    const hosts = sharedThemeHosts(theme, window.location.host);
    const message =
      "It will be saved to your themes and applied in this browser, replacing your current look." +
      (hosts.length > 0
        ? ` It uses a wallpaper hosted at ${hosts.join(" and ")}, which will see this browser load it on every page.`
        : "");
    void confirm({
      title: `Apply the theme “${theme.name}” from this link?`,
      message,
      confirmLabel: "Apply and save",
    }).then((ok) => {
      if (ok) takeCodeRef.current(hash);
      else setCodeStatus("Left your look as it was.");
    });
  }
  const offerLinkRef = useRef(offerLink);
  useEffect(() => {
    offerLinkRef.current = offerLink;
  });
  const linkTaken = useRef(false);
  useEffect(() => {
    if (!hydrated || linkTaken.current || visitorTheming !== "all") return;
    const hash = window.location.hash;
    if (!hash.startsWith("#theme=")) return;
    linkTaken.current = true;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // The URL is the external system here; what follows is the outcome of
    // reading it, once.
    offerLinkRef.current(hash);
  }, [hydrated, visitorTheming]);

  // A palette or saved theme can bring in a two-color accent the Solid editor
  // can't represent — flip back to the gradient editor when that happens.
  useEffect(() => {
    if (draft.accentFrom.toLowerCase() !== draft.accentTo.toLowerCase()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAccentStyle("gradient");
    }
  }, [draft.accentFrom, draft.accentTo]);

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
    setAccentOverride({ from: next.accentFrom, to: next.accentTo }, editMode);
  }

  function chooseAccentStyle(style: "gradient" | "solid") {
    setAccentStyle(style);
    // Collapsing to solid keeps the start color; going back to gradient changes
    // nothing until an end color is picked.
    if (style === "solid" && draft.accentFrom !== draft.accentTo) {
      const next = { ...draft, accentTo: draft.accentFrom };
      setDraft(next);
      setAccentOverride({ from: next.accentFrom, to: next.accentTo }, editMode);
    }
  }

  async function saveTheme() {
    const trimmed = name.trim();
    if (!trimmed) return;
    // Saving under a name that's already taken updates that theme in place
    // (after confirming) rather than piling up a second copy under one name.
    const existing = customThemes.find(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      const ok = await confirm({
        title: `Update “${existing.name}”?`,
        message:
          "A saved theme with this name already exists — its saved look will be replaced with the one on screen now.",
        confirmLabel: "Update",
      });
      // Declined: keep the typed name so they can rename before saving.
      if (!ok) return;
    }
    // Captures the full current look — both modes' design, scene, font and
    // colors — so it restores as two complete, independent themes.
    const saved = saveNamedTheme(name, existing?.id);
    setSaveFailed(!saved);
    if (saved) setName("");
  }

  // Commit an inline rename. An empty field leaves the saved name untouched; a
  // failed write surfaces the same storage-blocked notice the save path uses.
  // RenameField suppresses the commit on an Escape cancel, so this only runs on
  // a real commit.
  // `next` comes trimmed from RenameField.
  function commitRename(id: string, next: string) {
    if (next) setSaveFailed(!renameNamedTheme(id, next));
    setRenamingId(null);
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

  // Snapshot a saved theme into the site default every visitor sees (#142).
  // The field mapping lives in lib/prefs.ts (siteThemeFromCustomTheme), where
  // a test pins it against the settings schema. The API is admin-gated; the
  // button only renders when the server said this session is an admin.
  async function promoteTheme(t: CustomTheme) {
    if (!promote || promoting) return;
    const ok = await confirm({
      title: `Make “${t.name}” the site theme?`,
      message:
        "This look becomes the default every visitor sees, in both light " +
        "and dark. It's a copy — later edits to this saved theme won't " +
        "follow — and visitors' own customizations still apply on top.",
      confirmLabel: "Set site theme",
    });
    if (!ok) return;
    setPromoting(true);
    try {
      await saveSettingsPatch(
        { theme: siteThemeFromCustomTheme(t, promote.siteMode) },
        { fallback: "Couldn't set the site theme." }
      );
      setPromoteStatus(`“${t.name}” is now the site theme.`);
    } catch (e) {
      setPromoteStatus(
        e instanceof Error ? e.message : "Couldn't set the site theme."
      );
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
  async function addToGallery(t: CustomTheme) {
    if (!promote || addingToGallery) return;
    setAddingToGallery(true);
    try {
      // Read first, so the question can say the name it will be added as
      // (#1094): a site theme's name holds 40 characters, so a longer one is
      // cut between words, and one a site theme has already gets a number.
      const res = await fetch("/api/themes");
      if (!res.ok) throw new Error("Couldn't read the site's themes.");
      const entries = (await res.json()) as ThemeEntryConfig[];
      const gallery = resolveThemeGallery(entries);
      const pack = packFromCustomTheme(t);
      const name = uniquePackName(pack.name, gallery.map((r) => r.pack.name));
      const whole = t.name.trim();
      const cut = themeName(whole, 40, "");
      const why =
        name === whole
          ? ""
          : name === cut
            ? ` A site theme's name holds 40 characters, so it's added as “${name}”.`
            : cut === whole
              ? ` A site theme already has that name, so it's added as “${name}”.`
              : ` A site theme's name holds 40 characters, and one already has “${cut}”, so it's added as “${name}”.`;
      const ok = await confirm({
        title: `Add “${t.name}” to the site's themes?`,
        message:
          "Every visitor can then pick it in their theme builder, and it can be " +
          "edited in Admin → Themes. It's a copy — later edits to this saved " +
          "theme won't follow." +
          why,
        confirmLabel: "Add to site themes",
      });
      if (!ok) return;
      const stored: ThemeEntryConfig[] = gallery.map((r) =>
        r.entry ? { ...r.entry, key: r.key, builtin: r.builtin } : { key: r.key, builtin: r.builtin }
      );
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
      setGalleryStatus(`“${name}” is now one of the site's themes.`);
    } catch (e) {
      setGalleryStatus(e instanceof Error ? e.message : "Couldn't add it to the site's themes.");
    } finally {
      setAddingToGallery(false);
    }
  }

  // Download the saved themes as a JSON file the visitor can carry to another
  // browser (or back it up).
  function exportThemes() {
    downloadJson("ctrlcenter-themes.json", customThemes);
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset first so picking the same file again still fires onChange.
    e.target.value = "";
    if (!file) return;
    let themes: CustomTheme[] = [];
    try {
      themes = parseThemesExport(JSON.parse(await file.text()));
    } catch {
      // Not JSON at all — treated the same as a file with no themes in it.
      themes = [];
    }
    if (themes.length === 0) {
      setImportStatus("That file doesn't contain any saved themes.");
      return;
    }
    const added = importNamedThemes(themes);
    if (added === null) {
      setImportStatus(
        "Couldn't import — your browser is blocking local storage (private mode or full storage)."
      );
    } else if (added === 0) {
      setImportStatus("Those themes are already saved.");
    } else {
      setImportStatus(`Imported ${added} theme${added === 1 ? "" : "s"}.`);
    }
  }

  return {
    // Whether the stored look has loaded (#745): until then, the mode on
    // screen is known only to the inline theme script, so what's chosen
    // for, and what's worn, aren't claimed.
    hydrated,
    chosenFor,
    designFor,
    setDesign,
    sceneFor,
    setScene,
    fontFor,
    setFont,
    tuneFor,
    setTune,
    sceneFxFor,
    setSceneFx,
    colorsFor,
    headingFontFor,
    setHeadingFont,
    densityFor,
    setDensity,
    statusFor,
    setStatusColors,
    wallpaperFor,
    setWallpaper,
    applyPack: applyPackTracked,
    customThemes,
    activeAccent,
    applyThemeColors,
    applyNamedTheme: applyNamedThemeTracked,
    deleteNamedTheme,
    saveNamedTheme,
    renameNamedTheme,
    packActive,
    savedActive,
    // The saved theme a mode wears that another browser keeps (#1051).
    nameFromElsewhere: (mode: Mode) => nameFromElsewhere(lookNames, mode, customThemes),
    paletteActive,
    appliedName,
    modified,
    revertToApplied,
    resetTheme,
    setPreviewMode,
    confirm,
    editMode,
    sceneFrom,
    sceneTo,
    draft,
    name,
    setName,
    saveFailed,
    renamingId,
    setRenamingId,
    importStatus,
    promoteStatus,
    promoting,
    galleryStatus,
    addingToGallery,
    codeStatus,
    pasteOpen,
    setPasteOpen,
    pasteText,
    setPasteText,
    copyCode,
    pasteCode,
    autoPair,
    fileInputRef,
    accentStyle,
    updateBase,
    updateAccent,
    chooseAccentStyle,
    saveTheme,
    commitRename,
    hasDuplicateNames,
    promoteTheme,
    addToGallery,
    exportThemes,
    handleImportFile,
  };
}

export type ThemeDraft = ReturnType<typeof useThemeDraft>;
