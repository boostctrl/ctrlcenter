"use client";

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DENSITIES, isRenewed, newParts, packBefore, packDesign, packKey, packScene, packWallpaper, roleBefore, uniquePackName, type ThemePack, type VisitorTheming } from "@/lib/theme";
import type { SiteThemeTile } from "@/lib/site-theme";
import { THEME_NAME_MAX, themeName, type CustomTheme, type Promote } from "@/lib/prefs";
import { ACCOUNT_MARK_KEY } from "@/lib/account-prefs-keys";
import { buttonClasses } from "@/lib/buttons";
import { DESIGN_NAMES } from "./theme-builder/constants";
import { useThemeDraft, type KeptLook, type ThemeDraft } from "./theme-builder/useThemeDraft";
import { OptionCard, OptionGrid } from "./theme-builder/OptionCard";
import { ThemeTile } from "./theme-builder/ThemeTile";
import { savedType, useWornType } from "./theme-builder/wornType";
import { focusWhereLost } from "./focusWhereLost";
import ThemeEditor, { ModeSwitch, lookName, type EditTab } from "./theme-builder/ThemeEditor";
import type { Base } from "./theme-builder/wornTheme";
import { useLookPrefs } from "./PrefsProvider";
import { resolveDark, type Mode } from "./prefs/themeApply";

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

// `own` is the look on screen when no theme holds it (#760), and `new` a
// theme started from the blank one, by the name it's offered (#1390), with
// what each look had on before, kept whole, and what that's called: closed
// unsaved, it goes back to that. `typed`: the name it's been given since, and
// `own` the looks that were no theme's before it, which go once it's saved.
// `above`: one of yours that was a new one when its editor was opened, which
// stays where it is (#1393): it went to its tile, 1,000px down the page.
type Open =
  | { kind: "pack"; key: string }
  | { kind: "saved"; id: string; above?: boolean }
  | { kind: "own" }
  | { kind: "new"; name: string; typed?: string; kept: KeptLook; was: Record<Mode, string>; own?: Mode[] };
const tileKey = (o: Open) => (o.kind === "pack" ? `pack:${o.key}` : o.kind === "saved" ? `saved:${o.id}` : o.kind);

// A new theme being made (#1390), kept in this browser while its editor is
// open: after a look at the dashboard, a reload or the tab closed, its
// editor was shut, and what it replaced couldn't be had back (its
// try-outs). Kept with whose it is, the account signed in here (or none),
// and which tab's page keeps it. It's opened again for that account alone,
// where a look still has it on: another's Close put back the first one's
// look on theirs. And only the page that keeps it lets it go: Look open in
// another tab, or the welcome, let it go while it was open here (its
// review).
type Fresh = Extract<Open, { kind: "new" }>;
type KeptFresh = { o: Fresh; tab: string; whose: string | null };
const FRESH_KEY = "ctrlcenter:new-theme";
function signedInHere(): string | null {
  try {
    return window.localStorage.getItem(ACCOUNT_MARK_KEY);
  } catch {
    return null;
  }
}
function readFresh(): KeptFresh | null {
  try {
    const k = JSON.parse(window.localStorage.getItem(FRESH_KEY) ?? "null") as KeptFresh | null;
    return k?.o?.kind === "new" && typeof k.tab === "string" ? k : null;
  } catch {
    return null;
  }
}
function keepFresh(o: Fresh, tab: string) {
  try {
    window.localStorage.setItem(FRESH_KEY, JSON.stringify({ o, tab, whose: signedInHere() } satisfies KeptFresh));
  } catch {
    // Not kept: coming back, it's a look of your own, as before.
  }
}
// Let go by the page that keeps it, or by any, given none.
function dropFresh(tab: string | null) {
  const k = readFresh();
  if (!k || (tab !== null && k.tab !== tab)) return;
  try {
    window.localStorage.removeItem(FRESH_KEY);
  } catch {}
}
const BOTH: readonly Mode[] = ["dark", "light"];
// What Edit opens for a look: the theme it is, or was made from.
const openOf = (w: Base | null): Open =>
  w?.pack ? { kind: "pack", key: packKey(w.pack) } : w?.theme ? { kind: "saved", id: w.theme.id } : { kind: "own" };

// Keeps `el` where it is on the screen through a change to the page about to
// be made (#826): a theme with a density of its own draws what's above its
// tile shorter or taller, which moved the tile by up to 240px on a phone.
// Once the change is drawn, and again once a font it brought has loaded,
// unless the page has been scrolled in between. `top`: where it was, for one
// asked about first.
function holdInPlace(el: HTMLElement, top = el.getBoundingClientRect().top) {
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

// Which theme a mode is wearing, and in which palette's colors (#937), your
// own look, or the site's where that's none of its themes.
const wornName = (d: ThemeDraft, mode: Mode): string => d.lookLabel(mode) ?? lookName(d, mode);

export default function ThemeBuilder({
  packs,
  policy = "all",
  promote,
  siteTheme,
  bothLooks = false,
}: {
  packs: ThemePack[];
  policy?: Exclude<VisitorTheming, "none">;
  promote?: Promote;
  // The theme the site gives everyone, tagged on its tile.
  siteTheme?: SiteThemeTile;
  // A theme goes on both looks, dark and light, with no switch for which
  // (#980): in the welcome, where someone picks one look for everything.
  bothLooks?: boolean;
}) {
  const packsOnly = policy === "packs";
  const router = useRouter();
  const d = useThemeDraft(promote, packs, () => router.refresh());
  const { editMode, customThemes } = d;
  const { theme: mode, themeSchedule } = useLookPrefs();
  const [open, setOpen] = useState<Open | null>(null);
  // Back to a new theme left open, where a look still has it on, once the
  // look's known; and from then on, kept by this page while it's open.
  const [pageId] = useState(() => Math.random().toString(36).slice(2));
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!d.hydrated || restored) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRestored(true);
    const kept = packsOnly ? null : readFresh();
    if (!kept || kept.whose !== signedInHere()) return;
    if (BOTH.some(d.isNew)) setOpen(kept.o);
    // Its look isn't a new theme any more: saved or let go elsewhere.
    else dropFresh(null);
  }, [d.hydrated, restored, packsOnly, d.isNew]);
  useEffect(() => {
    if (!restored) return;
    if (open?.kind === "new") keepFresh(open, pageId);
    else dropFresh(pageId);
  }, [restored, open, pageId]);
  // The browser asks before a reload, or the tab's closing, leaves it on
  // unsaved, as the board editor does: the new theme is the look on every
  // device until it's saved or let go (its second try-out).
  const making = open?.kind === "new" && BOTH.some(d.isNew);
  useEffect(() => {
    if (!making) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [making]);
  const typeOf = useWornType();
  // The part of the theme that's open in its editor, and the theme a look
  // was just saved as: the editor goes on to it, where it was (#1270).
  const [tab, setTab] = useState<EditTab>("colors");
  const [justSaved, setJustSaved] = useState<{ id: string; says: string; here: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const editorId = useId();
  const packsLabel = useId();
  const savedLabel = useId();

  // `goesOn`: another theme's editor takes its place, on the same look.
  const close = (goesOn = false) => {
    setOpen(null);
    setJustSaved(null);
    // Back to the mode you chose, after looking at the other one.
    if (!goesOn) d.setPreviewMode(null);
  };
  const tileOf = (key: string) => [...(root.current?.querySelectorAll<HTMLElement>("[data-theme-tile]") ?? [])].find((el) => el.dataset.themeTile === key);
  const toTile = (key: string) => tileOf(key)?.querySelector<HTMLElement>("button");
  // Closed from inside: focus goes to the tile it was under, or where that's
  // gone too, to the last of yours, which has what's said in sight below it on
  // a phone, or the button that brings one in; your own look's is under Edit
  // (#1197).
  const leave = async () => {
    const at = open;
    if (at?.kind === "new") {
      // To New theme, which opened it.
      if (await dropNew()) focusWhereLost(() => root.current?.querySelector<HTMLElement>("[data-new-theme]"));
      return;
    }
    close();
    focusWhereLost(() =>
      at && at.kind !== "own"
        ? (toTile(tileKey(at)) ?? [...(root.current?.querySelectorAll<HTMLElement>('[data-theme-tile^="saved:"] [data-rove-item]') ?? [])].at(-1) ?? root.current?.querySelector<HTMLElement>("[data-paste]"))
        : root.current?.querySelector<HTMLElement>("[data-edit]")
    );
  };
  // A new theme closed unsaved is let go (#1390), and each look that has it
  // on goes back to what it had on before, or to the site's where that was a
  // theme of yours that's been deleted since. Asked first where what was made
  // of it would be lost: not as it started. It can be saved there and then
  // (#1393): Save was at the far end of its editor. True once it's closed.
  //
  // `next`: another theme, pressed while it's open, and the looks it goes on.
  // The other look goes back all the same, where it stayed the blank one's.
  const dropNew = async (next?: { name: string; on: readonly Mode[] }): Promise<boolean> => {
    if (open?.kind !== "new") return true;
    const modes = BOTH.filter(d.isNew);
    const gone = (mode: Mode) => d.goneSince(open.kept, mode)?.name;
    const back = (mode: Mode) => (gone(mode) ? `the site's look, as ${gone(mode)} has been deleted since` : open.was[mode]);
    const [first, second] = modes.filter((m) => !next?.on.includes(m));
    const goesOn = next ? ` ${next.name} goes on ${next.on.length === 2 ? "in dark and light" : `in ${next.on[0]}`}.` : "";
    const to = !first ? "" : !second || back(first) === back(second) ? ` Your ${second ? "" : `${first} `}look goes back to ${back(first)}.` : ` Your dark look goes back to ${back("dark")}, and your light look to ${back("light")}.`;
    // What was on before it, where that was no theme's, and won't be back.
    const before = (open.own ?? []).filter((m) => next?.on.includes(m) && d.isNew(m));
    const name = themeName(open.typed ?? "") || open.name;
    // A name typed for it is something made of it too (#1480).
    const changed = modes.some(d.changedNew) || (modes.length > 0 && name !== open.name);
    const saving = !next ? "it stays on" : first ? `your ${first} look keeps it` : "it's one to go back to";
    const asked = changed || before.length > 0;
    let save = false;
    if (asked) {
      const ok = await d.confirm({
        title: changed ? `Save “${name}”?` : `Use ${next!.name}?`,
        message: [
          changed && `It isn't one of your themes yet.${goesOn} Save it, and ${saving}. Discard it, and it can't be recovered.${to}`,
          before.length > 0 && `The ${before.length === 2 ? "look" : `${before[0]} look`} you had before the new theme isn't saved as one, so it goes${changed ? " either way" : " too"}.`,
          !changed && `${goesOn}${to}`.trim(),
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: changed ? "Discard it" : "Use it",
        danger: true,
        ...(changed ? { instead: { label: "Save it", choose: () => (save = true) } } : {}),
      });
      if (!ok && !save) return false;
    }
    if (save) {
      const kept = d.saveNamedTheme(uniquePackName(name, customThemes.map((t) => t.name), THEME_NAME_MAX));
      if (!kept) {
        d.say("Couldn't save it: your browser is blocking storage (private mode, or full).", true);
        return false;
      }
      close(!!next);
      d.say(kept.name === name ? `Saved “${name}” as one of your themes.` : `You have a theme called “${name}” already, so this one is saved as “${kept.name}”.`);
      return true;
    }
    d.dropNew(open.kept);
    close(!!next);
    // Where nothing was asked, what's gone is said.
    const lost = modes.filter(gone);
    const names = [...new Set(lost.map(gone))];
    if (!asked && lost.length > 0)
      d.say(`${names.map((n) => `“${n}”`).join(" and ")} ${names.length === 1 ? "has" : "have"} been deleted since you started the new theme, so your ${lost.length === 1 ? `${lost[0]} look is` : "looks are"} the site's.`);
    return true;
  };
  // New theme (#1390): the blank one on both looks, and its editor above the
  // themes, on its Colors. Over a look that's no theme's it says first what
  // becomes of that (#1393: it said it couldn't be recovered, and closing the
  // new one had it back). Pressed again, it's closed as from inside.
  const startNew = async () => {
    if (open?.kind === "new") return void dropNew();
    const name = uniquePackName("My theme", customThemes.map((t) => t.name), THEME_NAME_MAX);
    const risk = d.wouldLose(BOTH);
    const it = risk && risk.lost.length === 2 && !risk.one ? "them" : "it";
    if (
      risk &&
      !(await d.confirm({
        title: "Start a new theme?",
        message: `${risk.is} Close the new theme without saving it and you have ${it} back. Once it's saved, or another theme is on, ${it === "it" ? "it's" : "they're"} gone. ${toKeep(risk)}`,
        confirmLabel: "Start it",
      }))
    )
      return;
    const was = { dark: wornName(d, "dark"), light: wornName(d, "light") };
    setOpen({ kind: "new", name, kept: d.startNew(), was, own: risk?.lost ?? [] });
    setJustSaved(null);
    setTab("colors");
    toEditor();
  };
  // Into view, and focus with it (#765): left on the button that opened it,
  // it was above the screen, and Tab went through the gallery.
  const toEditor = () =>
    requestAnimationFrame(() => {
      const editor = document.getElementById(editorId);
      editor?.scrollIntoView?.({ block: "nearest" });
      editor?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
  const isOpen = (o: Open) =>
    !!open &&
    (o.kind === "pack"
      ? open.kind === "pack" && open.key === o.key
      : o.kind === "saved"
        ? open.kind === "saved" && open.id === o.id
        : open.kind === o.kind);

  // Once where it's the same in both (#1353): a long name was there twice. A
  // new theme goes by its name here too (#1393), not "your own look".
  const madeName = open?.kind === "new" ? themeName(open.typed ?? "") || open.name : null;
  const inLook = (mode: Mode) => (madeName && d.isNew(mode) ? `${madeName}, not saved yet` : wornName(d, mode));
  const [inDark, inLight] = [inLook("dark"), inLook("light")];
  const names = inDark === inLight ? `Dark and light: ${inDark}` : `Dark: ${inDark} · Light: ${inLight}`;
  // A name 3.8.0 cut ends the sentence with its own "…".
  const line = names.endsWith("…") ? names : `${names}.`;
  // Theirs, where the admin has since kept visitors to the site's themes: it
  // had gone, back to the site's look, with no word of why (#1371).
  const mine = packsOnly ? d.waits(editMode) : null;
  const called = !mine?.name ? "The look you made" : mine.saved ? `${mine.name}, which you had on,` : mine.name.startsWith("the ") ? `T${mine.name.slice(1)}` : `Your ${mine.name}`;
  const kept = !mine ? "" : ` ${called} ${mine.saved === "here" ? "stays among your themes for when" : "is kept, and comes back if"} that's on again.`;
  // Where the site's look is on, it can change by itself (#1371).
  const changes = themeSchedule?.follow && (bothLooks || (d.hydrated && !BOTH.every(d.chosenFor)));
  // What Edit is for: the theme whose editor is open, else the one the look
  // being edited is wearing or was made from (#1353), to go on with, save
  // into or go back to; else, a look of your own that came from none, that
  // look itself (#760), to save as a theme. The site's look is one too where
  // the admin made it, so nobody's left without Edit (#1285).
  // How to keep looks that would go.
  const toKeep = ({ lost, one }: { lost: readonly Mode[]; one: boolean }): string => {
    const over = lost.includes(editMode) ? "" : `switch to ${lost[0] === "dark" ? "Dark" : "Light"}, `;
    return `To keep ${one ? "it" : "them"}, close this, ${over}then ${open ? "save" : "press Edit and save"} ${one ? "it" : "them"} as a theme.`;
  };
  const nameOf = (o: Open) =>
    o.kind === "pack"
      ? packs.find((p) => packKey(p) === o.key)?.name
      : o.kind === "saved"
        ? customThemes.find((t) => t.id === o.id)?.name
        : o.kind === "new"
          ? (madeName ?? o.name)
          : lookName(d, editMode);
  const wearing = d.worn(editMode);
  const from = d.base(editMode);
  const openName = open ? nameOf(open) : undefined;
  const on = openOf(from);
  // How the look stands with the theme it was made from, on that one's tile
  // (#1347): with none marked, nothing said which it was.
  const inPalette = d.recolored(editMode)?.palette.name;
  const madeInto = d.hydrated && !wearing && d.chosenFor(editMode) ? (inPalette ? `In ${inPalette} colors` : "Changed") : undefined;
  // Or as it was before an update gave it another look (#1381), which a press
  // on it brings: to the other look as well, where that has been the same, or
  // one press left dark and light in two kinds of card. One that follows the
  // site, under a look that was chosen, goes on following it.
  const before = d.hydrated ? d.before(editMode) : null;
  const away = editMode === "dark" ? "light" : "dark";
  const alike = d.chosenFor(away) === d.chosenFor(editMode) && !d.ownLook(away);
  const bothBefore = before !== null && d.before(away) === before && alike;
  // And back from there to the look before (#1381): another theme put on in
  // between, and the theme again, had its new cards with no way to the ones
  // someone knew. Under "themes only" a theme is as the site has it.
  const renewed = d.hydrated && !packsOnly && !bothLooks && wearing?.pack && isRenewed(wearing.pack) ? wearing.pack : null;
  const earlier = renewed && packBefore(renewed);
  const bothRenewed = renewed !== null && d.worn(away)?.pack === renewed && alike;
  // One of the site's, on for the look on screen and not the other, where the
  // device or the site goes from one to the other: said on its tile, as what
  // says which look it goes on is off a phone's screen by then. In the
  // evening the theme was gone.
  const one = d.hydrated && !bothLooks && mode === "system" && wearing?.pack && d.worn(away)?.pack !== wearing.pack ? wearing.pack : null;
  // While the other look is only being looked at (Theme for, or an editor's
  // switch), the page goes back to its own: a dark theme pressed by day was
  // "saved", and Home was as light as before (#1546).
  const visiting = d.hydrated && !bothLooks && resolveDark(mode) !== (editMode === "dark");
  const onlyHere = visiting && wearing?.pack && d.chosenFor(editMode) && d.worn(away)?.pack !== wearing.pack ? wearing.pack : null;
  const alone = one ?? onlyHere;
  const worn: { open: Open; name: string } | null =
    open && openName ? { open, name: openName } : d.hydrated || on.kind !== "own" ? { open: on, name: nameOf(on) ?? lookName(d, editMode) } : null;

  // The look saved as one of yours: the editor follows it there, but for a
  // new one's, which stays where it is.
  const saved = (t: CustomTheme, says?: string) => {
    const stays = open?.kind === "new" || (open?.kind === "saved" && open.above);
    const foot = document.getElementById(editorId)?.getBoundingClientRect().bottom;
    setOpen({ kind: "saved", id: t.id, ...(stays ? { above: true } : {}) });
    const here = !!stays && !says && foot !== undefined;
    setJustSaved({ id: t.id, says: says ?? "Saved as one of your themes", here });
    // With nothing more to say than that, it's said where the button was, at
    // the foot of the one that stays: on a phone, its title is some 2,200px
    // up (#1480).
    if (!here) return toEditor();
    requestAnimationFrame(() => {
      const editor = document.getElementById(editorId);
      if (!editor) return;
      window.scrollBy({ top: editor.getBoundingClientRect().bottom - foot, behavior: "instant" });
      editor.querySelector<HTMLElement>("[data-just-saved]")?.focus({ preventScroll: true });
    });
  };
  // Your own look's editor, a new theme's, and that one's once it's saved,
  // are above the themes.
  const above = open !== null && (open.kind === "own" || open.kind === "new" || (open.kind === "saved" && !!open.above));
  const editorFor = (o: Open) => {
    if (packsOnly) return null;
    const editor = (of: { pack?: ThemePack; theme?: CustomTheme; fresh?: { offered: string; typed?: string; onType: (typed: string) => void } }) => (
      <ThemeEditor key={tileKey(o)} id={editorId} d={d} {...of} promote={promote} tab={tab} onTab={setTab} justSaved={of.theme && of.theme.id === justSaved?.id ? justSaved : undefined} onClose={() => void leave()} onSaved={saved} />
    );
    if (o.kind === "own") return editor({});
    if (o.kind === "new") return editor({ fresh: { offered: o.name, typed: o.typed, onType: (typed) => setOpen((now) => (now?.kind === "new" ? { ...now, typed } : now)) } });
    if (o.kind === "pack") {
      const pack = packs.find((p) => packKey(p) === o.key);
      return pack ? editor({ pack }) : null;
    }
    const theme = customThemes.find((t) => t.id === o.id);
    return theme ? editor({ theme }) : null;
  };

  // A tile puts its theme on, and nothing more (#717): pressing a theme
  // also opened its editor, which on a phone made the page some 3,900px
  // tall for someone only switching. With an editor already open, it moves
  // to the theme picked. A press always puts it on (#660), so one theme can
  // go on Dark and then on Light. Over a look no theme holds, it asks
  // first (#760), as Use the site's theme does.
  const press = async (o: Open, apply: () => void) => {
    // Over changes made to it as it was before an update, it's more than those
    // that go: it comes with the update's cards (#1371).
    const newer = o.kind === "pack" && from?.before && packKey(from.pack!) === o.key ? ` ${from.pack!.name} now comes with ${newParts(from.pack!)}.` : "";
    const both = bothLooks || o.kind === "saved";
    const tile = tileOf(tileKey(o));
    const top = tile?.getBoundingClientRect().top;
    // Over a new theme, that's let go first (#1393): it was replaced with
    // nothing asked where only a palette had been picked for it. Its editor
    // above the tiles goes with it, and saving it adds a tile.
    if (open?.kind === "new") {
      if (!(await dropNew({ name: nameOf(o) ?? "This theme", on: both ? BOTH : [editMode] }))) return;
    } else if (!(await askFirst(nameOf(o) ?? "this theme", both, "", newer))) return;
    if (tile) holdInPlace(tile, top);
    apply();
    if (!packsOnly && open && !isOpen(o)) {
      setOpen(o);
      setJustSaved(null);
    }
  };
  // Whether a theme may go on: yes, unless it would replace a look that
  // can't be had back, and then as answered. One of yours goes on both
  // looks, so the one not on screen counts too, and so does a pasted code's
  // (#1197): each was lost without a word. `note`: something else to say
  // first, which is asked about by itself too. `also`: what's only said where
  // there's a question.
  const askFirst = async (name: string, both: boolean, note = "", also = ""): Promise<boolean> => {
    const ask = { title: `Use ${name}?`, confirmLabel: "Use it" };
    const risk = d.wouldLose(both ? BOTH : [editMode]);
    if (!risk) return !note || d.confirm({ ...ask, message: note.trim() });
    return d.confirm({ ...ask, message: risk.says + (packsOnly ? "" : ` ${toKeep(risk)}`) + note + also, danger: true });
  };
  // A pasted code's theme, put on: the editor open on another follows it, as
  // for a press, and focus goes to its tile.
  const paste = async () => {
    const theme = d.readPasted();
    // Whose wallpaper it brings is said first (#1353), as for a link.
    if (!theme || !(await askFirst(theme.name, true, d.hostsNote(theme)))) return;
    const taken = d.takeTheme(theme, d.pasteText);
    if (!taken) return;
    if (open) setOpen({ kind: "saved", id: taken.id });
    focusWhereLost(() => toTile(`saved:${taken.id}`));
  };

  const grid = "grid grid-flow-row-dense grid-cols-2 gap-2 @[28rem]:grid-cols-3 @[40rem]:grid-cols-4 @[56rem]:grid-cols-5";

  return (
    <div ref={root} className="@container flex flex-col gap-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_16rem] space-y-1">
          <h2 className="text-sm font-semibold text-ink-90">Theme</h2>
          <p className="text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere] text-ink-60">
            {bothLooks ? (
              <>
                {changes && "This site changes its theme by day and night, until you choose one. "}
                Press a theme to use it, in light and dark alike. My account can give each its own.
              </>
            ) : <>{line} {visiting && inDark !== inLight && `You're in ${away} mode, so your pages are still ${away}: this shows you ${editMode}. `}{changes && `The site's changes by day and night: this is its ${themeSchedule.phase === "day" ? "daytime" : "night"} one. `}{before && `Press ${before.name} again for its ${newParts(before)}${bothBefore ? ", in dark and light" : ""}. `}{packsOnly ? `Press a theme to use it for your ${editMode} look. Making one of your own is off on this site.${kept}` : `Press a theme to use it for your ${editMode} look, Edit to change it, or New theme to start one from blank.`}</>}
          </p>
          {earlier && (
            <button
              type="button"
              onClick={() => {
                if (bothRenewed) d.applyPack(earlier, away);
                d.applyPack(earlier, editMode);
                // This button goes with it.
                focusWhereLost(() => root.current?.querySelector<HTMLElement>("[data-edit]"));
              }}
              className={`${buttonClasses("ghost", "sm")} mt-1`}
            >
              Use its look from before 3.9
            </button>
          )}
          {alone && !open && (
            <button
              type="button"
              onClick={async () => {
                if (!(await askFirst(alone.name, true))) return;
                d.applyPack(alone, away);
                focusWhereLost(() => toTile(`pack:${packKey(alone)}`));
              }}
              className={`${buttonClasses("ghost", "sm")} mt-1`}
            >
              Use {alone.name} in {away} mode too
            </button>
          )}
        </div>
        {/* With no editor open to hold it, the switch for which look a
            theme goes on sits here. */}
        {!bothLooks && (packsOnly || !open) && <ModeSwitch d={d} label="Theme for" hint="which look a theme goes on, dark or light" />}
        {/* The editor of the theme the look is wearing, as a second step
            (#717). Opened, it's under the theme's row, brought into view.
            And beside it, New theme, where someone looking to make a theme
            looks: under Your themes, it was below the whole of the site's
            gallery (#1390's try-out). The two stay together. */}
        {!packsOnly && (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {/* Not beside a new one's: New theme closes that, and both said
                they had it open (#1393). */}
            {worn && worn.open.kind !== "new" && (
              <button
                type="button"
                data-edit
                aria-expanded={isOpen(worn.open)}
                aria-controls={editorId}
                onClick={() => {
                  if (isOpen(worn.open)) return close();
                  setOpen(worn.open);
                  setTab("colors");
                  toEditor();
                }}
                className={`${buttonClasses("ghost", "sm")} max-w-full`}
              >
                {/* The line beside it has the name whole. */}
                <span className="inline-block max-w-56 truncate align-bottom">Edit {worn.name}</span>
              </button>
            )}
            <button type="button" data-new-theme onClick={() => void startNew()} aria-expanded={open?.kind === "new"} aria-controls={open?.kind === "new" ? editorId : undefined} className={buttonClasses("primary", "sm")}>
              New theme
            </button>
          </div>
        )}
      </div>

      {/* Your own look's editor, and a new theme's, above the themes, as no
          tile holds them: a new one's goes to its tile once it's saved. */}
      {above && open && editorFor(open)}

      <div className="flex flex-col gap-2">
        {/* What came of a link, where there are no themes of yours to say it
            under (#1371). */}
        {packsOnly && <SaidLine status={d.status} />}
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
                        if (bothLooks || (bothBefore && before === p)) d.applyPack(p, away);
                        d.applyPack(p, editMode);
                      })
                    }
                    // What's worn is known once the stored look has loaded.
                    selected={d.hydrated && wearing?.pack === p}
                    madeInto={before === p ? "Yours is from before 3.9" : onlyHere === p ? `For ${editMode} mode. You're in ${away}.` : one === p ? `In ${editMode} mode only` : from?.pack === p ? madeInto : undefined}
                    name={p.name}
                    // Its density too, where it sets one: no preview shows it.
                    title={[p.name, DESIGN_NAMES[packDesign(p, editMode === "dark")], DENSITIES.find((x) => x.id === p.density)?.name].filter(Boolean).join(" · ")}
                    badge={packKey(p) !== siteTheme?.key ? undefined : siteTheme.before ? roleBefore("Site default") : "Site default"}
                  >
                    <ForMode
                      hydrated={d.hydrated}
                      mode={editMode}
                      render={(m) => <ThemeTile design={packDesign(p, m === "dark")} scene={packScene(p, m === "dark")} wallpaper={packWallpaper(p, m === "dark")} colors={p[m]} mode={m} type={typeOf(p, m)} glow={p.tune?.glow} />}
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

      {!packsOnly && (
        <YourThemes
          d={d}
          labelId={savedLabel}
          grid={grid}
          isOpen={isOpen}
          press={press}
          paste={paste}
          editorFor={(o) => (above ? null : editorFor(o))}
          madeInto={from?.theme && madeInto ? { id: from.theme.id, how: madeInto } : null}
          fresh={open?.kind === "new"}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-fg/10 pt-4">
        <p className="text-[0.8125rem] text-ink-60">Back to the look the site gives everyone, in both modes.</p>
        <button
          type="button"
          onClick={async () => {
            // An unsaved look can't be recovered (#121). Said where there is
            // one: it warned of it over a look a press has back (#1353).
            const risk = d.wouldLose(["dark", "light"]);
            if (
              await d.confirm({
                title: "Use the site's theme?",
                message: [
                  // Under "Themes only" there's only a theme to go back, and what
                  // else goes was at the end of a list of its parts (#1371).
                  packsOnly
                    ? "Dark and light both go back to the site's theme."
                    : "Returns the colors, design, scene, fonts and icons to the site's, in both modes, and the look's density, text size, headings and number font with them.",
                  // It waits under "Themes only".
                  !packsOnly && d.ownDensitySaid(),
                  risk?.says,
                ]
                  .filter(Boolean)
                  .join(" "),
                confirmLabel: "Use the site's theme",
                danger: risk !== null,
              })
            ) {
              d.resetTheme();
              d.unsay();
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

// A name as it's searched: "cafe" finds "Café Noël" (#1353).
const folded = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
// More of your themes than are found at a glance: about three rows of tiles.
const MANY = 12;

// What came of the last thing done with your themes. Always there, so what's
// put in it is read out. Brought into view as it's said, clear of a phone's
// bars: it was under them, or below a long list; clear of My account's line,
// which comes over the foot of the screen a moment later.
function SaidLine({ status }: { status: ThemeDraft["status"] }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (status.n) line.current?.scrollIntoView?.({ block: "nearest" });
  }, [status.n]);
  return (
    <p ref={line} role="status" className="scroll-mb-16 max-md:scroll-mb-2 text-xs [overflow-wrap:anywhere] text-ink-60 empty:-mt-2">
      {status.text && (
        <span key={status.n} className={status.wrong ? "text-status-down" : undefined}>
          {status.text}
        </span>
      )}
    </p>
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
  paste,
  editorFor,
  madeInto,
  fresh,
}: {
  d: ThemeDraft;
  labelId: string;
  grid: string;
  isOpen: (o: Open) => boolean;
  press: (o: Open, apply: () => void) => void;
  paste: () => void;
  editorFor: (o: Open) => React.ReactNode;
  // The one the look was made from, and how it stands with it.
  madeInto: { id: string; how: string } | null;
  // Whether a new theme is being made (#1390).
  fresh: boolean;
}) {
  // Taken apart first: the draft holds a ref (the file input's), and reading
  // through it during render reads like reading that ref.
  const {
    customThemes,
    editMode,
    applyNamedTheme,
    worn,
    hasDuplicateNames,
    cutNamesShared,
    pasteOpen,
    setPasteOpen,
    pasteText,
    setPasteText,
    fileInputRef,
    exportThemes,
    handleImportFile,
    status,
  } = d;
  // Once for them all: each look at it goes through every theme there is.
  const wornId = worn(editMode)?.theme?.id;
  // Found by name once there are many (#1353): a file can bring hundreds.
  // One just added, with its tile gone to, is in sight whatever was searched
  // for before; the one being edited too, or its editor would go.
  const many = customThemes.length > MANY;
  const [query, setQuery] = useState("");
  const [had, setHad] = useState(customThemes.length);
  if (had !== customThemes.length) {
    setHad(customThemes.length);
    if (customThemes.length > had) setQuery("");
  }
  const q = many ? query.trim() : "";
  const words = folded(q).split(/\s+/);
  const found = customThemes.filter((t) => words.every((w) => folded(t.name).includes(w)));
  const listed = customThemes.filter((t) => found.includes(t) || isOpen({ kind: "saved", id: t.id }));
  const pasteButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className="text-[10px] font-semibold tracking-[0.15em] text-ink-50 section-label">
        Your themes
      </span>
      {/* The switch above is for the site's: one of these brings its own
          dark and light, and took the other look's theme off unsaid (#1197). */}
      {customThemes.length > 0 && <p className="text-xs text-ink-55">One of these goes on both looks, dark and light.</p>}
      {many && (
        <>
          <label className="accent-focus-within flex h-11 items-center gap-2.5 rounded-lg border border-fg/10 bg-fg/5 px-3 transition-colors md:not-pointer-coarse:h-9">
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search your themes"
              placeholder="Search your themes"
              className="h-full min-h-0 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-ink-50 md:text-sm"
            />
          </label>
          <p role="status" className={q && found.length === 0 ? "text-xs text-ink-60" : "sr-only"}>
            {/* The one being edited stays, found or not: it was one more than
                was said (#1371). */}
            {q
              ? (found.length === 0 ? `None of your themes has “${query.trim()}” in its name.` : `${found.length} ${found.length === 1 ? "theme" : "themes"} found.`) +
                (listed.length > found.length ? " The one you're editing is shown too." : "")
              : ""}
          </p>
        </>
      )}
      {customThemes.length === 0 ? (
        // While one is being started, that it goes here: the heading stood
        // over nothing (#1393).
        <p className="text-[0.8125rem] text-ink-60">
          {fresh ? "None yet. The new one goes here once you save it." : "None yet. Start one with New theme, change one above and save it as yours, paste a code, or import a file."}
        </p>
      ) : (
        <OptionGrid labelledBy={labelId}>
        <ul className={grid}>
          {listed.map((t: CustomTheme) => {
            const o: Open = { kind: "saved", id: t.id };
            return (
              <Fragment key={t.id}>
                <li className="list-none" data-theme-tile={tileKey(o)}>
                  <OptionCard
                    onClick={() => press(o, () => applyNamedTheme(t.id))}
                    selected={wornId === t.id}
                    madeInto={madeInto?.id === t.id ? madeInto.how : undefined}
                    name={t.name}
                    title={`${t.name} · ${DESIGN_NAMES[t.design]}`}
                  >
                    <ThemeTile
                      design={editMode === "dark" ? t.design : t.designLight}
                      scene={editMode === "dark" ? t.scene : t.sceneLight}
                      wallpaper={editMode === "dark" ? t.wallpaper : t.wallpaperLight}
                      colors={t[editMode]}
                      mode={editMode}
                      type={savedType(t, editMode)}
                      glow={(editMode === "dark" ? t.tune : t.tuneLight)?.glow}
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
      {hasDuplicateNames && <p className="text-xs text-ink-55">Some of your themes share a name: {cutNamesShared ? "import the file they came from again for their whole names, or rename one" : "rename one"} so you can tell them apart.</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button ref={pasteButton} type="button" data-paste onClick={() => setPasteOpen(!pasteOpen)} aria-expanded={pasteOpen} className={buttonClasses("ghost", "sm")}>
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
            paste();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
            e.preventDefault();
            pasteButton.current?.focus();
            setPasteOpen(false);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            // Ready to paste over, or to copy, where the clipboard couldn't be.
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste a theme code or link"
            aria-label="Theme code"
            spellCheck={false}
            className="accent-focus min-w-0 flex-1 basis-56 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 font-mono text-xs text-fg outline-none transition-colors max-md:placeholder:font-sans"
          />
          <button type="submit" disabled={!pasteText.trim()} className={buttonClasses("primary", "sm")}>
            Apply
          </button>
        </form>
      )}
      <SaidLine status={status} />
    </div>
  );
}
