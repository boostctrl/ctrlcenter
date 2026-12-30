"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ChipGroup } from "../ChipGroup";
import { RenameField } from "../InlineRename";
import { buttonClasses } from "@/lib/buttons";
import { AS_BEFORE, asBefore, blankTheme, colorSetsEqual, newParts, type ThemePack } from "@/lib/theme";
import { THEME_NAME_MAX, themeName, themeNameCut, type CustomTheme, type Promote } from "@/lib/prefs";
import type { Mode } from "../prefs/themeApply";
import { listed } from "@/lib/theme-missing";
import { TABS } from "./constants";
import type { ThemeDraft } from "./useThemeDraft";
import ColorsTab from "./ColorsTab";
import DesignTab from "./DesignTab";
import TuneTab from "./TuneTab";
import SceneTab from "./SceneTab";
import FontTab from "./FontTab";
import IconsTab from "./IconsTab";
import { PreviewCard } from "./PreviewCard";
import { useLookPrefs } from "../PrefsProvider";
import { useClearOfFocus } from "../useClearOfFocus";
import { useEscapeAround } from "../useEscapeAround";
import { focusWhereLost } from "../focusWhereLost";

// A theme's editor, under its tile's row (#639): which theme, whether the
// look still is it, Dark and Light, the parts of the theme as tabs that wrap
// rather than clip on a phone, and what saving does. A site theme is kept
// as it is: the changes become a theme of your own. One of yours saves over
// itself.

const BOTH: readonly Mode[] = ["dark", "light"];
const otherOf = (mode: Mode): Mode => (mode === "dark" ? "light" : "dark");
const capital = (mode: Mode) => (mode === "dark" ? "Dark" : "Light");
const EDIT_TABS = TABS.filter((t) => t.id !== "themes");
export type EditTab = (typeof EDIT_TABS)[number]["id"];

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
      {/* Without it where there's no room for both: in the editor on a 320px
          phone, the button to close it stood out over the edge. */}
      <span aria-hidden className="text-xs text-ink-60 @max-[15.5rem]:hidden">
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

// What to call a look that no theme holds: yours, or the site's while you
// haven't chosen one.
export const lookName = (d: ThemeDraft, mode: ThemeDraft["editMode"]) => (d.chosenFor(mode) ? "your own look" : "the site's look");

// A name longer than is kept, said rather than cut in silence.
const tooLong = (typed: string) =>
  themeNameCut(typed) ? `A name is kept up to ${THEME_NAME_MAX} characters, so the end of this one is cut.` : null;

const NotStored = ({ did }: { did: "save" | "delete" }) => (
  <p role="status" className="w-full text-xs text-status-down">
    Couldn&apos;t {did} it: your browser is blocking storage (private mode, or full).
  </p>
);

// Saved beside the theme it was to be saved over, which another tab had
// changed since (#1371): what that comes to, or undefined where it wasn't.
const saidBeside = (over: CustomTheme, saved: CustomTheme): string | undefined =>
  saved.id === over.id ? undefined : `“${over.name}” was changed in another tab, so it's kept as it is there, and yours is saved beside it as “${saved.name}”`;

// Whether an element is in sight, where the browser can say.
function useInSight(ref: { current: HTMLElement | null }): boolean {
  const [inSight, setInSight] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => setInSight(entry.isIntersecting), { threshold: 1 });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return inSight;
}

// What a new theme starts as (#1390).
const BLANK = blankTheme("");

export default function ThemeEditor({
  id,
  d,
  pack,
  theme,
  fresh,
  promote,
  tab,
  onTab,
  justSaved,
  onClose,
  onSaved,
}: {
  id: string;
  d: ThemeDraft;
  pack?: ThemePack;
  theme?: CustomTheme;
  // A new theme, started from the blank one (#1390): the name it's offered,
  // and the one typed since, which is told as it's typed, so it goes by it
  // everywhere (#1393). The look on screen is it, as for your own look.
  fresh?: { offered: string; typed?: string; onType: (typed: string) => void };
  promote?: Promote;
  // The part that's open, which outlives this editor: saving a look as a
  // theme goes on in that theme's (#1270).
  tab: EditTab;
  onTab: (tab: EditTab) => void;
  // Opened on a look that was just saved as this theme: what's said of that,
  // under its name, or `here`, at its foot, where the button was (#1480).
  justSaved?: { says: string; here: boolean };
  onClose: () => void;
  // The look saved as one of yours: that theme, and what to say of it where
  // it isn't the one that was asked for.
  onSaved: (theme: CustomTheme, says?: string) => void;
}) {
  // Neither: the look on screen, colors of your own that no theme holds
  // (#760), to be saved as a theme, or the site's look before you change it.
  const own = !pack && !theme;
  const mode = d.editMode;
  const { textSize: ownTextSize } = useLookPrefs();
  const offered = fresh?.offered ?? (pack ? themeName(`My ${pack.name}`) : "My look");
  const [saveName, setSaveNameHere] = useState(fresh?.typed ?? offered);
  const setSaveName = (typed: string) => {
    setSaveNameHere(typed);
    fresh?.onType(typed);
  };
  const [renaming, setRenaming] = useState(false);
  // The name as it's being typed, for what's wrong with it.
  const [typing, setTyping] = useState("");
  const name = theme?.name ?? pack?.name ?? (fresh ? themeName(saveName) || offered : lookName(d, mode));
  // One of yours is in both looks, but each can have another theme on: what's
  // changed is the look that was made from this one, and Undo and Save are
  // for that alone (#1353). A site theme on dark was called a change to
  // yours, and Save wrote it over yours.
  const isIn = (m: Mode) => !theme || d.savedIn(theme, m) || d.base(m)?.theme?.id === theme.id;
  // A new one's changes are from the blank one it started as (#1390's third
  // try-out): only a palette was, and cards, a scene or a tune said nothing.
  const isNewOne = fresh !== undefined;
  const isChanged = (m: Mode) => (theme ? isIn(m) && !d.savedIn(theme, m) : isNewOne ? d.changedNew(m) : d.changedIn(m));
  // The look the changes are in: the one on screen, or only the other.
  const at = (theme || isNewOne) && !isChanged(mode) && isChanged(otherOf(mode)) ? otherOf(mode) : mode;
  const other = otherOf(at);
  // Where that look comes from: the theme this is, or another one, after the
  // switch to a look that has its own.
  const from = d.base(at);
  // What Undo goes back to: the theme, the blank one a new one started as,
  // or the one the look was made from.
  const back = theme ?? (isNewOne ? BLANK : from?.pack);
  // Over a look from no theme, a palette is the only change there is to
  // undo (#937). It's named where it's not the theme's own colors.
  const changed = theme || isNewOne ? isChanged(at) : d.changedIn(mode) ? !from?.theme : own && d.canUndoPalette(mode);
  // Another theme's, on this look (#1353): it said "Changed", and Undo put
  // this one in its place.
  // Not a new one's, which is the look on screen whatever it's like.
  const away = theme ? !isIn(mode) : pack && !d.packActive(pack, mode) ? from?.pack !== pack : own && !fresh && !!(from?.theme ?? (from?.pack && d.chosenFor(mode)));
  const nameOf = (m: Mode) => d.lookLabel(m) ?? lookName(d, m);
  const palette = changed && at === mode && !(back && colorSetsEqual(d.colorsFor(mode), back[mode])) ? d.paletteOn(mode) : null;
  // Never a new one's: its Undo has every look that's changed blank again,
  // the palette with the rest.
  const paletteAlone = !!palette && !isNewOne && (back ? d.onlyPalette(back, mode) : !from || d.recolored(mode) !== null);
  // Which looks Undo puts back whole, and what of the other one goes back
  // with it, having changed along with it.
  const undone = theme || isNewOne ? BOTH.filter(isChanged) : [mode];
  // Not a new one's: what it puts back are its looks, whole.
  const along = changed && !isNewOne && undone.length === 1 ? d.goesAlong(at) : [];
  const where = undone.length === 2 || along.length > 0 ? " in dark and light" : at === mode ? "" : ` in ${at}`;
  const how = paletteAlone ? `In ${palette.name} colors` : `Changed${where}${palette ? `, in ${palette.name} colors` : ""}`;
  // How the look on screen stands with the theme.
  const elsewhere = theme && isIn(mode) && !isIn(otherOf(mode)) ? `. ${capital(otherOf(mode))} has ${nameOf(otherOf(mode))} on.` : "";
  const standing = away
    ? `${capital(mode)} has ${nameOf(mode)} on, so a change here is to that.`
    : own
      ? d.chosenFor(mode)
        ? changed
          ? `${how}, not saved as a theme yet`
          : "Not saved as a theme yet"
        : "As the site has it"
      : !changed
        ? theme
          ? `As you saved it${elsewhere}`
          : pack && d.before(mode) === pack
            ? `${AS_BEFORE}. Press its tile for its ${newParts(pack)}.`
            : "As the site has it"
        : theme
          ? `${how}, not saved yet${elsewhere}`
          : how;
  // What a rename or a save came to, where the look's own line doesn't say:
  // said until that has something new to say.
  const [said, setSaid] = useState<{ text: string; over: string } | null>(justSaved ? { text: justSaved.says, over: standing } : null);
  if (said && said.over !== standing) setSaid(null);
  const atFoot = justSaved?.here && said?.text === justSaved.says ? said.text : null;
  // What the browser wouldn't store.
  const [notStored, setNotStored] = useState<"save" | "delete" | null>(null);
  // The looks that had changes when this was opened, or were given some by
  // another device since: not made here just now, so Undo asks before
  // they're gone (#1353). One that's been put back since starts over.
  const [seen, setSeen] = useState(d.arrived);
  const [found, setFound] = useState<Record<Mode, boolean>>(() => ({ dark: isChanged("dark"), light: isChanged("light") }));
  const stillFound = (m: Mode) => (found[m] || seen[m] !== d.arrived[m]) && isChanged(m);
  const [darkFound, lightFound] = [stillFound("dark"), stillFound("light")];
  if (found.dark !== darkFound || found.light !== lightFound) setFound({ dark: darkFound, light: lightFound });
  if (seen !== d.arrived) setSeen(d.arrived);
  // The look as it is once a question is answered: another device's can have
  // come in while it was open.
  const latest = useRef(d);
  useEffect(() => {
    latest.current = d;
  });
  const nameField = useRef<HTMLTextAreaElement>(null);
  const pressed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // The part last used, which is just before the strip for someone at the
  // keyboard.
  const lastAt = useRef<HTMLElement | null>(null);
  // What's kept of the name, where that isn't what's typed: said as it is,
  // not once it's saved.
  const kept = themeName(saveName);
  const nameNote = kept ? tooLong(saveName) : "Give it a name to save it.";
  const typingNote = !renaming ? null : themeName(typing) ? tooLong(typing) : "A name can't be blank.";
  const nameNoteId = useId();
  const bar = useRef<HTMLDivElement>(null);
  useClearOfFocus(bar, changed);
  const section = useRef<HTMLElement>(null);
  useEscapeAround(section, onClose);
  const nameInSight = useInSight(nameField);

  // The strip goes once there's nothing changed, and focus with it: to the
  // tab it was in. Pressed from the keyboard (a click of no count), back to
  // the part it came from, in sight: the tab was above the screen.
  function leaveStrip(e: MouseEvent, asked = false) {
    const part = e.detail === 0 && lastAt.current?.isConnected ? lastAt.current : null;
    const tabButton = () => document.getElementById(`tb-tab-${tab}`);
    // Once a question has closed, and handed focus back to what asked it.
    if (asked) focusWhereLost(() => (part?.isConnected ? part : tabButton()));
    else if (part) part.focus();
    else tabButton()?.focus({ preventScroll: true });
  }

  async function revert(e: MouseEvent) {
    // A new one goes back to the blank one, whatever's changed.
    if (isNewOne) return blankAgain(e);
    // A palette goes on dark and light at once, and comes off both, leaving
    // each as it was before it. Over changes that were there already, it
    // comes off by itself first.
    if (d.canUndoPalette(mode) && (paletteAlone || !from || (palette && found[mode]))) {
      if (paletteAlone || !from) leaveStrip(e);
      return d.takeOffPalette(mode);
    }
    // More than that changed, the theme goes back on. Asked first where that
    // takes what wasn't changed just now (#1353), but not a palette's colors,
    // which one press has back.
    const gone = undone.filter((m) => !d.recolored(m));
    const lost = gone.some((m) => found[m]) ? gone : [];
    // As it was before an update (#1381), where that's what it was made from.
    const goesTo = theme ? `“${theme.name}”` : from?.pack ? (from.before ? asBefore : String)(from.pack.name) : "the site's look";
    const looks = (modes: readonly Mode[]) => (modes.length === 2 ? "dark and light looks" : `${modes[0]} look`);
    const ok =
      lost.length === 0 ||
      (await d.confirm({
        title: `Go back to ${goesTo}?`,
        message: [
          `Your ${looks(lost)} ${lost.length === 2 ? "have" : "has"} changes that aren't saved as a theme, so they can't be recovered.`,
          `Undo makes ${lost.length < undone.length ? "both looks" : lost.length === 2 ? "them" : "it"} ${goesTo} again${theme ? ", as you saved it" : from?.pack && !(from.before && from.kind === "pack") ? ", as the site has it" : ""}.`,
          along.length > 0 && `Your ${other} look's ${listed(along)} go back to what they were too.`,
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: "Undo the changes",
        danger: true,
      }));
    if (!ok) return;
    leaveStrip(e, lost.length > 0);
    if (theme && undone.length === 2) latest.current.applyNamedTheme(theme.id);
    else latest.current.putBack(at, theme ? { kind: "saved", theme } : from);
  }

  // A new theme as it started, on the looks it's changed on. Asked first
  // where those changes weren't made just now: from before a reload.
  async function blankAgain(e: MouseEvent) {
    const lost = undone.filter((m) => found[m]);
    const ok =
      lost.length === 0 ||
      (await d.confirm({
        title: "Go back to the blank theme?",
        message: `Your ${lost.length === 2 ? "dark and light looks have" : `${lost[0]} look has`} changes that aren't saved as a theme, so they can't be recovered.`,
        confirmLabel: "Undo the changes",
        danger: true,
      }));
    if (!ok) return;
    leaveStrip(e, lost.length > 0);
    // Only the looks still new: one saved as a theme on another device while
    // this asked is that theme now.
    latest.current.blankAgain(undone.filter(latest.current.isNew));
  }

  // The theme, on the look that has another one on: its own half of it could
  // be seen and changed nowhere else.
  async function putOnHere() {
    const risk = d.wouldLose([mode]);
    const ok =
      !risk ||
      (await d.confirm({
        title: `Use ${name} in ${mode}?`,
        message: risk.says,
        confirmLabel: "Use it",
        danger: true,
      }));
    if (!ok) return;
    if (theme) latest.current.applyNamedTheme(theme.id, mode);
    else if (pack) latest.current.applyPack(pack, mode);
    // The button goes once it's on.
    if (risk) focusWhereLost(() => heading.current);
    else heading.current?.focus({ preventScroll: true });
  }

  async function saveAsMine() {
    const n = kept;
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
    const saved = latest.current.saveNamedTheme(n, existing?.id);
    setNotStored(saved ? null : "save");
    if (saved) onSaved(saved, existing && saidBeside(existing, saved));
  }

  function saveOver(e: MouseEvent) {
    if (!theme) return;
    // The half of it that another theme is on stays as it was saved.
    const saved = d.saveNamedTheme(theme.name, theme.id, isIn(other) ? undefined : at);
    setNotStored(saved ? null : "save");
    const beside = saved && saidBeside(theme, saved);
    if (beside) onSaved(saved, beside);
    else if (saved) leaveStrip(e);
  }

  function endRename(typed: string) {
    if (!theme) return;
    const blank = !themeName(typed);
    if (!blank) setNotStored(d.renameNamedTheme(theme.id, typed) ? null : "save");
    const note = blank ? `A name can't be blank, so it's still “${theme.name}”.` : tooLong(typed);
    setSaid(note ? { text: note, over: standing } : null);
    setRenaming(false);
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
    const gone = latest.current.deleteNamedTheme(theme.id);
    setNotStored(gone ? null : "delete");
    if (!gone) return;
    d.say(`Deleted “${theme.name}”.`);
    onClose();
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: EDIT_TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = EDIT_TABS[(to + EDIT_TABS.length) % EDIT_TABS.length].id;
    onTab(next);
    document.getElementById(`tb-tab-${next}`)?.focus();
  }

  return (
    <section
      ref={section}
      id={id}
      aria-label={`Editing ${name}`}
      // As the admin's editors do (#1197). Not a dialog's own, opened from in
      // here but drawn elsewhere, nor one already answered, nor the one that
      // takes back what's being composed or clears a search.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
        if (e.target instanceof HTMLInputElement && e.target.type === "search" && e.target.value) return;
        e.preventDefault();
        onClose();
      }}
      // Clear of the window's edge once it's gone to (#1393).
      className="@container flex scroll-my-4 flex-col gap-4 rounded-2xl border border-[color-mix(in_srgb,var(--accent-from)_35%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_6%,transparent)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_14rem] space-y-1">
          {renaming && theme ? (
            <RenameField
              initialValue={theme.name}
              label={`Rename ${theme.name}`}
              onType={setTyping}
              onCommit={endRename}
              onCancel={() => setRenaming(false)}
              // To the name, where it was: Rename is a screen or more below,
              // and what came of it is said here.
              back={() => heading.current}
              wraps
              className="accent-focus w-full rounded-md border border-fg/15 bg-fg/5 px-2 py-1 text-base font-bold text-fg outline-none"
            />
          ) : (
            <h3 ref={heading} tabIndex={-1} className="accent-focus rounded text-base font-bold [overflow-wrap:anywhere] outline-none">Editing {name}</h3>
          )}
          <p className="text-xs [overflow-wrap:anywhere] text-ink-60" role="status">
            {typingNote ?? (atFoot ? null : said?.text) ?? standing}
          </p>
          {away && !own && !renaming && (
            <button type="button" onClick={() => void putOnHere()} className={`${buttonClasses("ghost", "sm")} mt-1.5`}>
              Use {name} in {mode}
            </button>
          )}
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
            onClick={() => onTab(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={`marks-chosen min-h-9 rounded-full border px-3.5 text-xs font-medium transition-colors pointer-coarse:min-h-11 ${
              tab === t.id ? "border-fg/25 bg-fg/10 text-fg" : "border-fg/10 text-ink-60 hover:bg-fg/5 hover:text-ink-90"
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="grid gap-5 @[40rem]:grid-cols-[minmax(0,1fr)_15rem] @[40rem]:items-start">
        {/* Its own width, which the tabs lay out by: by the screen's, an
            upright tablet's page, which gives the editor half of it, cut
            their colors' names and printed one line over another (#1390's
            try-out). */}
        <div className="@container min-w-0" onFocus={(e) => (lastAt.current = e.target)}>
          {tab === "colors" && <ColorsTab d={d} />}
          {tab === "design" && <DesignTab d={d} />}
          {tab === "tune" && <TuneTab d={d} />}
          {tab === "scene" && <SceneTab d={d} canUpload={!!promote} />}
          {tab === "font" && <FontTab d={d} canUpload={!!promote} />}
          {tab === "icons" && <IconsTab d={d} />}
        </div>
        {/* The look as it stands, beside the controls where there's room, at
            any density on a desktop (#1393: it was there at Compact alone);
            on a phone the page itself is the preview. */}
        <div className="hidden @[40rem]:sticky @[40rem]:top-4 @[40rem]:block">
          {/* At the theme's text size where the reader has their own
              (#824), which the page is drawn at. */}
          <PreviewCard mode={d.editMode} textSize={ownTextSize ? (d.typographyFor(d.editMode)?.textSize ?? "standard") : undefined} />
        </div>
      </div>

      {/* What's changed is on your pages at once, so it's said here, with the
          way back and the way to keep it (#937): in sight wherever the tab
          is scrolled to, where Undo was a screen above a palette on a phone
          and Save two below it. */}
      {changed && (
        <div
          ref={bar}
          data-changed-bar
          className="glass-card-solid within sticky bottom-[var(--stuck-line,0px)] z-[5] -mx-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-fg/10 px-4 py-2.5 max-md:bottom-[calc(3.625rem+max(0.375rem,env(safe-area-inset-bottom))+var(--stuck-line,0px))] sm:-mx-5 sm:px-5"
        >
          <p className="min-w-0 flex-1 basis-40 text-xs text-ink-70">
            {how}, on your pages now. {theme ? "Not saved in the theme." : "Not saved as a theme."}
            {theme && !isIn(other) && ` ${capital(other)} has another look on, so Save is for ${at} alone.`}
          </p>
          <button type="button" onClick={revert} className={buttonClasses("ghost", "sm")}>
            Undo the changes
          </button>
          {theme ? (
            <button type="button" onClick={saveOver} className={buttonClasses("primary", "sm")}>
              Save
            </button>
          ) : (
            // Save as my theme is what it goes to, so not beside it (#1347).
            !nameInSight && (
              <button
                type="button"
                onClick={() => {
                  nameField.current?.scrollIntoView?.({ block: "center" });
                  nameField.current?.focus({ preventScroll: true });
                }}
                className={buttonClasses("primary", "sm")}
              >
                Name and save
              </button>
            )
          )}
          {theme && notStored && <NotStored did={notStored} />}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-fg/10 pt-4">
        {pack || own ? (
          <>
            <p className="w-full text-xs text-ink-60">
              {pack
                ? "A site theme is kept as it is: your changes become a theme of your own, both modes."
                : "Save it to keep it: a theme of your own, both modes, to put back on whenever you like."}{" "}
              It has every part as it is now, the fonts too, whatever the site changes later.
            </p>
            {/* On as many lines as the name takes, as Rename is. */}
            <textarea
              ref={nameField}
              rows={1}
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              // Tabbed into, its text is selected to type over, as in a field
              // of one line; a press puts the caret where it is.
              onPointerDown={() => (pressed.current = true)}
              onFocus={(e) => {
                if (!pressed.current) e.currentTarget.select();
                pressed.current = false;
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveAsMine();
                } else if (e.key === "Escape" && saveName !== offered) {
                  // What's typed goes first, as in Rename, and the editor
                  // with the next (#1353).
                  e.preventDefault();
                  setSaveName(offered);
                }
              }}
              aria-label="Name for your theme"
              aria-describedby={nameNote ? nameNoteId : undefined}
              className="accent-focus field-sizing-content min-w-0 flex-1 resize-none basis-48 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-fg outline-none transition-colors"
            />
            <button type="button" onClick={() => void saveAsMine()} disabled={!kept} className={buttonClasses("primary", "sm")}>
              Save as my theme
            </button>
            {nameNote && (
              <p id={nameNoteId} className="w-full text-xs text-ink-60">
                {nameNote}
              </p>
            )}
          </>
        ) : theme ? (
          <>
            {atFoot && (
              <p data-just-saved tabIndex={-1} className="accent-focus w-full rounded text-xs [overflow-wrap:anywhere] text-ink-60 outline-none">
                {atFoot}
              </p>
            )}
            <button type="button" onClick={() => void d.copyTheme(theme, "code")} className={buttonClasses("ghost", "sm")}>
              Copy as code
            </button>
            <button type="button" onClick={() => void d.copyTheme(theme, "link")} className={buttonClasses("ghost", "sm")}>
              Copy as link
            </button>
            <button
              type="button"
              onClick={() => {
                setSaid(null);
                setTyping(theme.name);
                setRenaming(true);
              }}
              className={buttonClasses("ghost", "sm")}
            >
              Rename
            </button>
            {/* Not disabled while they're at it: that takes focus off them. */}
            {promote && (
              <>
                <button type="button" onClick={() => void d.addToGallery(theme, changed)} aria-disabled={d.addingToGallery} className={`${buttonClasses("ghost", "sm")} aria-disabled:opacity-60`}>
                  Add to site themes
                </button>
                <button type="button" onClick={() => void d.promoteTheme(theme, changed)} aria-disabled={d.promoting} className={`${buttonClasses("ghost", "sm")} aria-disabled:opacity-60`}>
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
        {notStored && !(theme && changed) && <NotStored did={notStored} />}
      </div>
    </section>
  );
}
