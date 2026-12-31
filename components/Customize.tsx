"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { HEADING_FACE } from "@/lib/fonts";
import Link from "next/link";
import { useAccountSyncStatus, useMyDashboard, type Hidden } from "./PrefsProvider";
import { accountHref } from "@/lib/account-page";
import { replaceAddress } from "@/lib/replace-address";
import { appMatches } from "@/lib/groups";
import { customizeHref } from "@/lib/site-search";
import type { InstanceOf } from "@/lib/schema/instances";
import type { AccountSyncState } from "./prefs/useAccountSync";
import { ChipGroup } from "./ChipGroup";
import { useEditMode } from "./EditMode";
import { dropEditorSession } from "./editorSession";
import { FoldedApps, useFoldedApps } from "./FoldedApps";
import { focusLost, focusSiteMenu, handFocus } from "./handFocus";
import { useClearOfFocus } from "./useClearOfFocus";
import { useEscapeAround } from "./useEscapeAround";
import type { Openers } from "@/lib/visibility";
import type { PublicApp } from "@/lib/widgets/public";

// Customize (#642): your own changes to the dashboard, which only you see.
// A 44px pin on every app, so favorites can be made by touch (#633), and for
// a signed-in member a way to hide apps and whole groups (#643), and any
// other card on their home board (#716).
//
// Where the viewer can edit the board, Customize has two sides (#1389): Just
// for me, which is all of the above, and For everyone, the layout editor,
// which changes the board for everyone. One item in the menu opens it, on
// the side they were on last, and a switch at its start goes between them.
// `on` is Just for me's; the editor's is useEditMode's `editing`.
// `locked`: a board seen read-only (View as, #786), where nothing is
// customized and nothing offers to.
export type CustomizeFor = "me" | "everyone";

// Where an admin last was, in this browser.
export const CUSTOMIZE_FOR_KEY = "ctrlcenter:customize-for";

type CustomizeState = {
  on: boolean;
  set: (on: boolean) => void;
  locked?: boolean;
  // Open on either side.
  open: boolean;
  // The menu's Customize: open where they last were, or close either side.
  toggle: () => void;
  // Whether there's a For everyone: an admin who can edit this board.
  canChoose: boolean;
  // Go to a side, closing the other: the editor ends as its Done ends it.
  choose: (to: CustomizeFor) => void;
  // The editor asked before it closed for Just for me, and they stayed: its
  // next Done is only that.
  stay: () => void;
  // Whether the editor just closed for Just for me, whose switch then
  // takes the keyboard; asked once.
  takeSwitched: () => boolean;
};

const CustomizeContext = createContext<CustomizeState>({
  on: false,
  set: () => {},
  open: false,
  toggle: () => {},
  canChoose: false,
  choose: () => {},
  stay: () => {},
  takeSwitched: () => false,
});

export const useCustomize = () => useContext(CustomizeContext);

const LOCKED: CustomizeState = { on: false, set: () => {}, locked: true, open: false, toggle: () => {}, canChoose: false, choose: () => {}, stay: () => {}, takeSwitched: () => false };

function lastFor(): CustomizeFor {
  try {
    return window.localStorage.getItem(CUSTOMIZE_FOR_KEY) === "everyone" ? "everyone" : "me";
  } catch {
    return "me";
  }
}

function keepFor(side: CustomizeFor) {
  try {
    window.localStorage.setItem(CUSTOMIZE_FOR_KEY, side);
  } catch {
    // Not kept: it opens at Just for me.
  }
}

// `initial`: opened by its address (?customize=1), as the search does from
// another page (#1392).
export function CustomizeProvider({ locked = false, initial = false, children }: { locked?: boolean; initial?: boolean; children: ReactNode }) {
  const { isAdmin: canEdit, editing, setEditing, done } = useEditMode();
  const [on, set] = useState(initial && !editing);
  // Once: a reload, Back to it, or the board kept as a bookmark, opens as it
  // is. The keyboard starts at its bar, as from the menu.
  const opened = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("customize")) {
      // Back to it: Next puts back the page it kept for that address.
      if (initial && !opened.current) set(false);
      return;
    }
    opened.current = true;
    url.searchParams.delete("customize");
    replaceAddress(`${url.pathname}${url.search}${url.hash}`);
    if (focusLost()) handFocus(document.querySelector<HTMLElement>("[data-customize-banner]"));
  }, [initial]);
  const canChoose = canEdit && !locked;
  const switched = useRef(false);
  // Just for me, pressed while the editor finishes something first (a save
  // tried again, a change made elsewhere to choose about): Customize opens
  // once the editor has closed, rather than not at all.
  const [meNext, setMeNext] = useState(false);
  // One side at a time, however the editor opens: a save that failed or was
  // refused opens it again, which left Just for me's bar open over it.
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (editing && on) set(false);
    if (!editing && meNext) {
      setMeNext(false);
      set(true);
    }
  }
  // The editor's Undo, kept for coming back from Just for me, goes once
  // Customize is closed from there: it was for one time in Customize.
  // And when the board is left with Just for me open (#1389's review).
  const wasOn = useRef(on);
  useEffect(() => {
    if (wasOn.current && !on && !editing) dropEditorSession();
    wasOn.current = on;
  }, [on, editing]);
  useEffect(
    () => () => {
      if (wasOn.current) dropEditorSession();
    },
    []
  );
  // The side they're on, for next time, however it was opened: the menu,
  // Favorites' Customize, or a way into the editor (?edit=1).
  useEffect(() => {
    if (canChoose && (on || editing)) keepFor(editing ? "everyone" : "me");
  }, [canChoose, on, editing]);
  if (locked) return <CustomizeContext.Provider value={LOCKED}>{children}</CustomizeContext.Provider>;
  const choose = (to: CustomizeFor) => {
    setMeNext(false);
    if (to === "everyone") {
      if (!canChoose || editing) return;
      set(false);
      setEditing(true);
      return;
    }
    if (!editing) {
      set(true);
      return;
    }
    // As the editor's Done, which may finish something first, keeping its
    // Undo and Revert for coming back.
    switched.current = true;
    if (done(true)) set(true);
    else setMeNext(true);
  };
  const toggle = () => {
    setMeNext(false);
    if (editing) done();
    else if (on) set(false);
    else choose(canChoose ? lastFor() : "me");
  };
  const stay = () => {
    setMeNext(false);
    switched.current = false;
  };
  const takeSwitched = () => {
    const was = switched.current;
    switched.current = false;
    return was;
  };
  return (
    <CustomizeContext.Provider value={{ on, set, open: on || editing, toggle, canChoose, choose, stay, takeSwitched }}>{children}</CustomizeContext.Provider>
  );
}

// The switch at Customize's start (#1389), for an admin who can edit the
// board: Just for me, Customize's own bar, or For everyone, the layout
// editor. Its buttons choose with Enter or Space, as the app's other choices
// that act at once do: the arrows only move between them, since choosing by
// passing over For everyone would end the editor and its Undo (#1389's
// review). The keyboard goes with the choice to the switch in its new place.
// `who`: who can open the board, which its other side is named for.
export function CustomizeSwitch({ who = EVERYONE }: { who?: Openers }) {
  const { canChoose, choose } = useCustomize();
  const { editing } = useEditMode();
  if (!canChoose) return null;
  return (
    // Over the page's own colour on both its sides (#1392): on this bar's
    // tint the chosen one was faint in dark.
    <div data-customize-for className="w-fit shrink-0 rounded-lg bg-[var(--background)]">
      <ChipGroup
        label="Who sees your changes"
        size="md"
        fit
        options={[{ value: "me" as const, label: "Just for me" }, { value: "everyone" as const, label: forWhom(who).label }]}
        value={editing ? "everyone" : "me"}
        onChange={choose}
      />
    </div>
  );
}

const EVERYONE: Openers = { level: "everyone", named: 0 };

// Customize's other side, named for who opens the board, as Boards & widgets
// sums it up (#1389's try-outs): For everyone wasn't true on a private board,
// nor For admins on one shared with members. `whom`, in a sentence.
export function forWhom(who: Openers): { label: string; whom: string } {
  if (who.level === "everyone") return { label: "For everyone", whom: "everyone" };
  if (who.level === "members") return { label: "For members", whom: "members" };
  if (who.level === "some") return { label: `For admins and ${who.named} more`, whom: `admins and the ${who.named} more who can open it` };
  return { label: "For admins", whom: "admins" };
}

// What the editor's side says of it, beside the board's name, as Just for
// me's says "Only you see this." (#1389's try-out: only the switch's words
// said whose a change was).
export function forWhomLine(who: Openers): string {
  const opens = "Your changes here are for everyone who opens it";
  if (who.level === "everyone") return `${opens}, signed in or not.`;
  if (who.level === "members") return `${opens}: every signed-in account.`;
  if (who.level === "some") return `${opens}: admins and ${who.named} more.`;
  return `${opens}: admins only.`;
}

// The switch's chosen side, wherever it is on the page.
export function focusCustomizeSwitch(): boolean {
  return handFocus(document.querySelector<HTMLElement>('[data-customize-for] [aria-pressed="true"]'));
}

// What Customize's bar says: focused, the bar is called by it. The board says
// it aloud when the keyboard stays somewhere else (`onSay`).
export const customizingWords = () => document.querySelector("[data-customize-said]")?.textContent ?? "";

// Says Customize is on, and ends it. `apps`: the board has an app to pin or
// hide; `cards`: it's the account's home board, where any card can be hidden
// (#716), with one on it; it promised both on a board with neither (#1392).
// `pins`: its Favorites has one to unpin, whatever else is on it.
// `home`: that board, or this one's own. For an admin who can edit the board,
// its switch to For everyone is at its start (#1389).
//
// Turned on from the site's Menu, the keyboard goes to it, and turned off
// with what went away (its Done, the menu's item), back to Menu, where
// Customize is (#794): the menu item went with the menu, and Done with the
// banner, and the focus fell to the page with no ring anywhere. A toggle
// that stays (Favorites' Customize) keeps it.
// `onMyBoard`: on My board itself, which is arranged on My account.
export function CustomizeBanner({
  apps,
  cards,
  pins = false,
  home,
  boardName = "",
  who = EVERYONE,
  onMyBoard = false,
  onSay,
}: {
  apps: boolean;
  cards: boolean;
  pins?: boolean;
  home: boolean;
  boardName?: string;
  who?: Openers;
  onMyBoard?: boolean;
  onSay?: (words: string) => void;
}) {
  const { on, set, canChoose } = useCustomize();
  const { canHide, mine } = useMyDashboard();
  const here = boardName || "this board";
  const said = useId();
  const ref = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const was = useRef(on);
  useEffect(() => {
    if (was.current === on) return;
    was.current = on;
    // The bottom bar's sheet gives the keyboard back to its Menu as it
    // closes.
    const fromMenu = focusLost() || !!document.activeElement?.closest("[data-site-menu]");
    if (on && fromMenu) handFocus(ref.current);
    // A live region that arrives with its words in it isn't always read out
    // (#1392).
    else if (on) onSay?.(customizingWords());
    if (on) {
      // Turned on from further down the page, it's brought into view
      // (#819: Favorites' Customize, at the foot of a phone's board, put
      // this at the top, off the screen, and nothing near the thumb
      // changed). From the Menu too, by touch: the focus is handed to it
      // without moving the page, which a keyboard's ring then scrolls to,
      // and a finger's doesn't (the review of #819: a wall screen's board
      // tells the household "Menu, then Customize").
      const el = ref.current;
      const at = el?.getBoundingClientRect();
      if (el && at && (at.top < 0 || at.bottom > window.innerHeight)) {
        // Still under CtrlCenter's own Reduce motion too, as the browser's.
        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
        el.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
      }
    } else if (!on && focusLost()) focusSiteMenu();
  }, [on, onSay]);
  if (!on) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      data-customize-banner
      // Focused from the Menu, it's called by its sentence, not read out
      // whole, switch and all (#1389's review).
      role="group"
      aria-labelledby={said}
      className="flex scroll-mt-20 flex-col gap-2 rounded-2xl border outline-offset-2 focus-visible:outline-2 focus-visible:outline-[color:var(--scene-from)] border-[color-mix(in_srgb,var(--accent-from)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent-from)_12%,transparent)] py-2 pr-2 pl-4 text-sm has-[[data-customize-for]]:pl-2 md:flex-row md:items-center md:gap-3"
    >
      <CustomizeSwitch who={who} />
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div className="min-w-0">
          {/* What's heard as it opens: the bar whole, switch and all, was
              read out each time (#1389's try-out). */}
          <span id={said} data-customize-said>
            <strong>Customizing.</strong>{" "}
            <span className="text-ink-60">
              {apps
                ? !canHide
                  ? "Press the star on an app to pin it. Only you see this."
                  : cards
                    ? "Pin an app with its star, or hide an app, a group or any other card. Only you see this."
                    : "Pin an app with its star, or hide it or its whole group. Only you see this."
                : pins
                  ? `Unpin a favorite with its star${canHide && cards ? ", or hide any card you don't need" : ""}. Only you see this.`
                  : !canHide
                    ? `There's nothing to pin on ${here}.`
                    : cards
                      ? "Hide any card you don't need. Only you see this."
                      : `There's nothing to pin or hide on ${here}.`}
              {canHide && !apps && !cards && !home && (
                <>
                  {" "}Any card can be hidden on{" "}
                  <Link href={customizeHref("/")} className="underline underline-offset-2 hover:text-ink-90">
                    your home board
                  </Link>
                  .
                </>
              )}
              {/* Customize hides and pins; arranging cards your own way is My
                  board's (#1218: a member on a phone looked here for it). An
                  admin moves them with the switch beside this, and My board is
                  arranged on My account, not by making it again (#1389's
                  try-out). */}
              {canChoose ? (
                <> To move or resize cards for {forWhom(who).whom}, choose {forWhom(who).label}.</>
              ) : onMyBoard ? (
                <>
                  {" "}To arrange My board, go to{" "}
                  <Link href={accountHref({}, "dashboard")} className="underline underline-offset-2 hover:text-ink-90">
                    Your dashboard
                  </Link>{" "}
                  on My account.
                </>
              ) : (
                canHide && (
                  <>
                    {" "}To choose cards and their order, {mine ? "arrange" : "make"}{" "}
                    <Link href={accountHref({}, "dashboard")} className="underline underline-offset-2 hover:text-ink-90">
                      My board
                    </Link>{" "}
                    on My account.
                  </>
                )
              )}
            </span>
          </span>
          {canHide && <NotSaved />}
        </div>
        <EndOnEscape end={() => set(false)} />
        <button ref={doneRef} type="button" onClick={() => set(false)} className={DONE}>
          Done
        </button>
      </div>
      <FloatingDone bar={doneRef} end={() => set(false)} />
    </div>
  );
}

const DONE = "btn-accent min-h-11 shrink-0 rounded-[var(--control-radius)] px-4 font-bold";

// A pin or a hide that isn't on the account yet, said where it was made
// (#1392): with the server down, only a ring on the avatar told of it.
function NotSaved() {
  const { state } = useAccountSyncStatus();
  return (
    <p role="status" className="text-ink-80">
      {state === "unsent"
        ? "Not saved to your account yet: it's kept in this browser, and sent when it can be."
        : state === "off"
          ? "Not syncing with your account on this page: load it again to try once more."
          : state === "signed-out" && (
              <>
                Not saved: you&apos;ve been signed out here.{" "}
                <Link href={`/login?next=${encodeURIComponent(window.location.pathname)}`} className="underline underline-offset-2 hover:text-ink-90">
                  Sign in again
                </Link>
                , and it&apos;s sent.
              </>
            )}
    </p>
  );
}

const NOT_SAVED: { [state in AccountSyncState]?: string } = {
  unsent: "Not saved to your account yet",
  off: "Not syncing with your account",
  "signed-out": "Not saved: you're signed out here",
};

// Done in reach however far down the page (#1392), as the editor's is: the
// bar is at its top alone. Clear of a phone's bottom bar.
function FloatingDone({ bar, end }: { bar: { current: HTMLElement | null }; end: () => void }) {
  const { canHide } = useMyDashboard();
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!bar.current || typeof IntersectionObserver === "undefined") return;
    // Under the site bar, which stays at the top, it's out of sight too.
    const seen = new IntersectionObserver((entries) => setAway(!entries.at(-1)!.isIntersecting), { rootMargin: "-56px 0px 0px" });
    seen.observe(bar.current);
    return () => seen.disconnect();
  }, [bar]);
  const { state } = useAccountSyncStatus();
  // A Hide the keyboard reaches is scrolled clear of it, not left under it.
  const pill = useRef<HTMLDivElement>(null);
  useClearOfFocus(pill, away);
  if (!away) return null;
  return (
    <div ref={pill} className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-fg/15 bg-[var(--background)] py-1.5 pr-1.5 pl-4 shadow-lg md:right-6 md:bottom-6">
      {/* What the bar out of sight says of the account, in short: heard from
          it, so only seen here. */}
      <span className="min-w-0 text-ink-70">{(canHide && NOT_SAVED[state]) || "Customizing"}</span>
      <button type="button" onClick={end} className={DONE}>
        Done
      </button>
    </div>
  );
}

// Escape ends Customize as its Done does (#1215), from anywhere on the page
// but what answers Escape itself: there while Customize is on.
const NOWHERE = { current: null };
function EndOnEscape({ end }: { end: () => void }) {
  useEscapeAround(NOWHERE, end);
  return null;
}

// A section that folds on a phone (#642): its title is a button there,
// with how many it holds, and the content shows or hides; on a larger
// screen it's the plain title over the content, always open. The content
// is handed its id and classes rather than wrapped, so it stays the
// section's last box, which a widget at a set height scrolls (#353).
export function PhoneFold({
  title,
  count,
  apps,
  initiallyOpen,
  action,
  desktopTitle,
  children,
}: {
  title: string;
  count: string;
  // The ids of the apps in it, for what it says of them while it's folded.
  apps: readonly string[];
  initiallyOpen: boolean;
  // Beside the fold's button, not in it: Customize's Hide (#643).
  action?: ReactNode;
  // The title as a larger screen shows it (hidden on a phone, by its own
  // class), or nothing when the widget hides its label.
  desktopTitle: ReactNode;
  children: (box: { id: string; className: string }) => ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  // Open too (#1400): a phone's tile marks one that's down with a dot or a
  // ring, and opening the group took the words away.
  const said = useFoldedApps(apps);
  return (
    <>
      {/* Folded, no room is kept for the content under it, and the next
          folded group's heading sits close (globals.css, #900). */}
      <div data-phone-fold={open ? "open" : "closed"} className={`flex items-center gap-2 off-phone:hidden ${open ? "mb-2.5" : ""}`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
        >
          {/* "12 apps" stays on one line beside a long name (#900). With more
              to say it goes under one it would squeeze (#1221). */}
          <span className={`flex min-w-0 items-center gap-x-2 ${said.length > 0 ? "flex-wrap" : ""}`}>
            <span style={HEADING_FACE} className="card-title min-w-0 text-sm font-semibold tracking-[0.2em] text-ink-60 section-label [overflow-wrap:anywhere]">{title}</span>
            <span className={`text-[0.8125rem] text-ink-55 ${said.length > 0 ? "" : "shrink-0 whitespace-nowrap"}`}>
              {count}
              <FoldedApps said={said} />
            </span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="ml-auto shrink-0 text-ink-55">
            <path d={open ? "M6 9l6 6 6-6" : "M9 18l6-6-6-6"} />
          </svg>
        </button>
        {action}
      </div>
      {desktopTitle}
      {children({ id, className: open ? "" : "on-phone:hidden" })}
    </>
  );
}

// Customize's Hide for a whole group of apps (#643): an apps widget, by its
// id, leaves this member's dashboard; on a hidden one, Show brings it back.
// Nothing outside Customize, or for a visitor.
export function GroupHide({ id, name }: { id: string; name: string }) {
  const { on } = useCustomize();
  const { canHide, hiddenGroups, hideGroup, showGroup } = useMyDashboard();
  if (!on || !canHide) return null;
  const hidden = hiddenGroups.has(id);
  return (
    <button
      type="button"
      onClick={() => (hidden ? showGroup(id) : hideGroup(id))}
      aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
      title={hidden ? "Show it again" : "Hide it, just for you"}
      className="min-h-11 shrink-0 rounded-lg px-2 text-sm font-semibold tracking-normal text-ink-90 normal-case underline md:min-h-0 decoration-[var(--accent-from)] decoration-2 underline-offset-4"
    >
      {hidden ? "Show" : "Hide"}
    </button>
  );
}

// How many of a board's groups a member hid that Customize can show again:
// not one the admin hid for everyone, which isn't theirs to show (#660).
export function hiddenGroupsOn(sections: readonly { id: string; type: string; hidden: boolean }[], hidden: ReadonlySet<string>): number {
  return sections.filter((w) => w.type === "apps" && !w.hidden && hidden.has(w.id)).length;
}

// How many of the hidden apps this board would show (#1026): ones a group
// of apps on it takes. A board without one hides no apps, whatever was
// hidden elsewhere.
export function hiddenAppsOn(
  sections: readonly { id: string; type: string; hidden: boolean }[],
  instances: Readonly<Record<string, { type: string } | undefined>>,
  apps: readonly PublicApp[],
  hidden: ReadonlySet<string>
): number {
  return appsOn(sections, instances, apps).filter((a) => hidden.has(a.id)).length;
}

// The apps a board's groups of apps show, whatever this member hid: what
// there is on it to pin (#819: a board with none offered pinning all the
// same).
export function appsOn(
  sections: readonly { id: string; type: string; hidden: boolean }[],
  instances: Readonly<Record<string, { type: string } | undefined>>,
  apps: readonly PublicApp[]
): PublicApp[] {
  const filters = sections
    .filter((w) => w.type === "apps" && !w.hidden)
    .map((w) => instances[w.id])
    .filter((i): i is InstanceOf<"apps"> => i?.type === "apps")
    .map((i) => i.filter);
  return apps.filter((a) => filters.some((f) => appMatches(a, f)));
}

// Any card but a group of apps, which hides from beside its title, can be
// hidden on the account's own home board, the one its / opens (#716): a
// member changes no other board. Kept with the groups, by the card's id.
export const cardHideable = (type: string, ownHome: boolean) => ownHome && type !== "apps";

// How many of the home board's other cards a member hid, as above.
export function hiddenCardsOn(sections: readonly { id: string; type: string; hidden: boolean }[], hidden: ReadonlySet<string>): number {
  return sections.filter((w) => w.type !== "apps" && !w.hidden && hidden.has(w.id)).length;
}

// Customize's Hide for one of those cards (#716), over its top corner, as a
// sibling of the card's content so a sized cell's rules still reach it; on a
// hidden one, Show. The cell fades what else it holds.
// A strip over the card while customizing: its name, and Hide or Show. Its
// own row, never over the card, so it covers none of what the card shows
// nor a control of its own (a group's Hide, Favorites' link).
export function CardHide({ id, name }: { id: string; name: string }) {
  const { on } = useCustomize();
  const { canHide, hiddenGroups, hideGroup, showGroup } = useMyDashboard();
  if (!on || !canHide) return null;
  const hidden = hiddenGroups.has(id);
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-dashed border-fg/20 py-0.5 pr-0.5 pl-3">
      <span className="min-w-0 truncate text-sm text-ink-70">
        {name}
        {hidden && <span className="text-ink-55"> · hidden</span>}
      </span>
      <button
        type="button"
        data-card-hide
        onClick={() => (hidden ? showGroup(id) : hideGroup(id))}
        aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
        title={hidden ? "Show it again" : "Hide it, just for you"}
        className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-ink-90 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4 hover:bg-fg/[0.06] md:min-h-9"
      >
        {hidden ? "Show" : "Hide"}
      </button>
    </div>
  );
}

// Back to the site's layout, and its Undo (#1392): one press showed all that
// was hidden, on every board, with no word and no way back.
export function useBackToSite(): { done: boolean; back: () => void; undo: () => void } {
  const { hiddenApps, hiddenGroups, showAll, hideAgain } = useMyDashboard();
  const [was, setWas] = useState<Hidden | null>(null);
  // Something hidden since has a line of its own.
  if (was && hiddenApps.size + hiddenGroups.size > 0) setWas(null);
  return {
    done: was !== null,
    back: () => {
      setWas({ apps: [...hiddenApps], groups: [...hiddenGroups] });
      showAll();
    },
    undo: () => {
      if (was) hideAgain(was);
      setWas(null);
    },
  };
}
export const ALL_BACK = "Everything you'd hidden is back, on every board.";
// Said before it's pressed too (#1392).
export const BACK_TO_SITE = "Back to the site's layout, on every board";

// What this member hid (#643), under the page, with the way back to the
// site's layout. Counts the apps they can see, and this board's groups and,
// on their home board, its other cards (#716), all cards to them (#1392: the
// Applications card was "1 group"); nothing when none are hidden.
export function HiddenLine({ apps, groups, cards = 0 }: { apps: number; groups: number; cards?: number }) {
  const { canHide } = useMyDashboard();
  const { done, back, undo } = useBackToSite();
  const all = groups + cards;
  if (!canHide || (apps + all === 0 && !done)) return null;
  const parts = [apps > 0 ? `${apps} ${apps === 1 ? "app" : "apps"}` : "", all > 0 ? `${all} ${all === 1 ? "card" : "cards"}` : ""].filter(Boolean);
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 text-sm text-ink-60">
      <span role="status">{done ? ALL_BACK : `${parts.join(" and ")} hidden just for you.`}</span>
      {/* One button, which keeps the keyboard through both. */}
      <button
        type="button"
        onClick={done ? undo : back}
        className="min-h-11 rounded-lg px-1 font-semibold text-ink-90 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4"
      >
        {done ? "Undo" : BACK_TO_SITE}
      </button>
    </p>
  );
}
