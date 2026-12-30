"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { useCustomize } from "@/components/Customize";
import { Glyph, type GlyphName } from "./glyphs";
import { ResultsList, optionId, searchedBoard, useSiteSearchState } from "./Results";
import { CURRENT, GROUP, GROUP_NAME, ITEM, ITEM_ICON } from "./styles";
import type { MenuPlace, SiteBarProps } from "./SiteBarClient";
import PlaceNote from "./PlaceNote";
import { BellBadge, NotificationsItem, unreadWords } from "./Bell";
import { UnsavedMark, WAITS_WORDS, useAccountMark, useWaitsForSignIn } from "./Unsaved";
import { useFocusTrap } from "@/components/admin/useFocusTrap";
import { searchFieldName } from "@/lib/site-search";
import { signOut } from "@/lib/sign-out";

// The bottom bar (#641): the site bar's phone form, along the bottom edge
// in place of the floating corner button and the strip of page links.
// Home, Menu, Search, Status and My account (Sign in, signed out), the one
// you're on marked, each a 44px target and more. Menu opens a sheet of the
// boards and pages the tabs don't name, the admin portal (named for what it
// holds, #793) and Sign out; Search the same search as the site bar, full
// screen. Pages end above it (globals.css pads the body), so nothing hides
// under it.
//
// Under View as (#953) it is the member's: their boards, pages and search,
// at View as's addresses, without their account tab, Sign in or the bell,
// which are theirs alone. Ctrl K or / opens their search on any screen,
// and the bar's Search button on a larger one, as the bar there is View
// as's own.

// What View as's bar sends to open the member's search (#953).
export const VIEW_AS_SEARCH = "ctrlcenter:view-as-search";

// The labels stay 11px at a theme's large text (#824), each on one line: a
// tab is a fifth of the screen, or as wide as its label where that's more, as
// "My account" is on a 320px phone (#1267).
const TAB =
  "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap text-[length:11px] font-semibold transition-colors focus-visible:bg-fg/[0.06]";

// A shade along the sheet's foot while more of it is below (#940): cut at a
// row's edge, nothing said that Help wasn't its end. The shade is fixed to
// the sheet's frame; a cover in the page's colour, carried with the sheet's
// end, hides it once the end is in view. The same at its head.
const SHEET_SHADES: React.CSSProperties = {
  background: [
    "linear-gradient(var(--background) 40%, transparent) center top / 100% 2rem no-repeat local",
    "linear-gradient(transparent, var(--background) 60%) center bottom / 100% 2rem no-repeat local",
    "radial-gradient(farthest-side at 50% 0, color-mix(in srgb, var(--fg) 22%, transparent), transparent) center top / 100% 0.875rem no-repeat scroll",
    "radial-gradient(farthest-side at 50% 100%, color-mix(in srgb, var(--fg) 22%, transparent), transparent) center bottom / 100% 0.875rem no-repeat scroll",
    "var(--background)",
  ].join(", "),
};

function Tab({
  href,
  label,
  glyph,
  current,
  dim = false,
  avatar,
  unread = null,
  marked = null,
}: {
  href: string;
  label: string;
  glyph: GlyphName;
  current: boolean;
  // While Menu's sheet is open, Menu alone is lit: Home lit beside it read
  // as two places at once (#940).
  dim?: boolean;
  avatar?: string;
  // The bell's count, on the account tab (#635).
  unread?: number | null;
  // What it's marked with, in words after its label: a change that hasn't
  // reached the account (#1043), wasn't kept, or waits for signing in.
  marked?: string | null;
}) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={`${TAB} ${current && !dim ? "marks-chosen text-fg" : "text-ink-60"}`}>
      {avatar ? (
        <span
          aria-hidden
          // The icons' 22px, so its label lines up with theirs (#940).
          className="relative inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-[10px] font-extrabold text-[var(--accent-fg,#0b0712)]"
        >
          {avatar}
          <UnsavedMark on={marked !== null} />
          <BellBadge unread={unread} />
        </span>
      ) : (
        <span className="relative inline-flex">
          <Glyph name={glyph} size={22} />
          {marked && <span aria-hidden data-unsaved className="absolute -top-1 -right-1.5 h-2 w-2 rounded-full bg-status-warning-mark" />}
        </span>
      )}
      {/* What a screen reader hears beyond the label goes in one piece of
          text with it: a part of its own in this column of the tab is read
          with a space before its comma ("My account , a change not
          saved…"). */}
      {unread || marked ? (
        <>
          <span aria-hidden="true">{label}</span>
          <span className="sr-only">
            {`${label}${unread ? `, ${unreadWords(unread)} notifications` : ""}${marked ?? ""}`}
          </span>
        </>
      ) : (
        label
      )}
    </Link>
  );
}

// View as's bar's Search, on a larger screen (#953): opens the member's
// search, which the bottom bar holds.
export function ViewAsSearchButton() {
  return (
    <button
      type="button"
      aria-keyshortcuts="Control+K /"
      onClick={() => window.dispatchEvent(new Event(VIEW_AS_SEARCH))}
      className={`${buttonClasses("ghost")} hidden min-h-11 shrink-0 items-center gap-2 md:inline-flex`}
    >
      <Glyph name="search" size={16} />
      Search
      {/* Not where there's no keyboard to press it on (#953's try-out). */}
      <kbd aria-hidden className="rounded border border-fg/15 px-1 font-mono text-[10px] text-ink-50 pointer-coarse:hidden">
        Ctrl K
      </kbd>
    </button>
  );
}

export default function BottomBar({
  props,
  unread = null,
  viewAs,
}: {
  props: SiteBarProps;
  unread?: number | null;
  // Under View as (#953): whose bar and search these are, by name.
  viewAs?: string;
}) {
  const { index, searchField, boards, pages, you, admin, onBoard, current, here } = props;
  // A change that hasn't reached the account (#1043), or wasn't kept, on
  // its tab; or on Sign in's, one waiting for it.
  const mark = useAccountMark();
  const waits = useWaitsForSignIn(!you && !viewAs);
  const customize = useCustomize();
  const [sheet, setSheet] = useState(false);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const boardsButton = useRef<HTMLButtonElement>(null);
  // The menu's sheet holds the focus while it's open, from its first item,
  // and gives it back to Menu when it closes (#793).
  const sheetRef = useFocusTrap<HTMLDivElement>(sheet);
  useEffect(() => {
    if (sheet) sheetRef.current?.querySelector<HTMLElement>("a[href], button")?.focus();
  }, [sheet, sheetRef]);
  const searchButton = useRef<HTMLButtonElement>(null);
  // What had the focus when the keys or View as's bar opened the search,
  // to give it back to (#953); else the Search tab.
  const opener = useRef<HTMLElement | null>(null);
  const sheetId = useId();
  const listId = useId();
  const search = useSiteSearchState(
    index,
    (r) => {
      setSearching(false);
      // A result opened in a new tab leaves this one where it was: the
      // keyboard goes back to what opened the search, as Close does, not
      // to nothing with the field (#794).
      if (r.newTab) {
        (opener.current ?? searchButton.current)?.focus();
        opener.current = null;
      }
    },
    () => inputRef.current?.focus(),
    viewAs ? undefined : searchedBoard(props)
  );

  // Home is the board at `/`: the first, or a member's start board (#643).
  const home = boards.find((b) => b.href === "/") ?? boards[0];
  const status = pages.find((p) => p.id === "status");
  // The sheet leaves out what a tab already offers under the same name:
  // Status, and the home board when it's called Home (#940). A home board
  // with a name of its own stays, as nothing else names it.
  const sheetBoards = boards.filter((b) => b !== home || b.name.trim().toLowerCase() !== "home");
  const sheetPages = pages.filter((p) => p !== status);
  // Menu is "where you are" on anything its sheet alone leads to: any other
  // board, a visitor's Settings, which are in it now that their tab is Sign
  // in (#940), and Weather, Calendar, Help, the notifications and the admin
  // portal, which marked no tab at all (#1074).
  const onOtherBoard = boards.some((b) => b !== home && b.current);
  const inMenu =
    onOtherBoard ||
    sheetPages.some((p) => p.current) ||
    (!you && !viewAs && current === "account") ||
    (unread !== null && current === "notifications") ||
    (admin && current === "admin");

  // Either overlay closes on Escape, back to the tab that opened it.
  useEffect(() => {
    if (!sheet && !searching) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // The sheet's focus trap gives the focus back to Menu as it closes.
      if (sheet) setSheet(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, searching]);

  useEffect(() => {
    if (searching) inputRef.current?.focus();
  }, [searching]);

  // Under View as, the search opens from the keyboard and from its bar
  // (#953): there's no site bar with a field above.
  useEffect(() => {
    if (!viewAs || !searchField) return;
    const open = () => {
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) opener.current = document.activeElement;
      setSheet(false);
      setSearching(true);
    };
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        open();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener(VIEW_AS_SEARCH, open);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(VIEW_AS_SEARCH, open);
    };
  }, [viewAs, searchField]);

  const closeSearch = () => {
    search.setQuery("");
    setSearching(false);
    (opener.current ?? searchButton.current)?.focus();
    opener.current = null;
  };

  const place = (p: MenuPlace) => (
    <Link key={p.id} href={p.href} aria-current={p.current ? "page" : undefined} className={`${ITEM} ${p.current ? CURRENT : ""}`}>
      <span className={ITEM_ICON}>
        <Glyph name={p.glyph} />
      </span>
      {/* Wraps: a long board name is read whole (#793). */}
      <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
      {p.note && <PlaceNote note={p.note} unlessPinned={p.unlessPinned} pinned={p.pinned} />}
    </Link>
  );

  return (
    <>
      {sheet && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setSheet(false)}>
          <div aria-hidden className="absolute inset-0 bg-black/40" />
          <div
            id={sheetId}
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            onClick={(e) => {
              e.stopPropagation();
              // A choice closes the sheet.
              if ((e.target as HTMLElement).closest("a,button")) setSheet(false);
            }}
            style={SHEET_SHADES}
            className="absolute inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] max-h-[70vh] overflow-y-auto bar-sheet border border-b-0 border-fg/15 bg-[var(--background)] p-2 pb-3 shadow-[0_-16px_40px_rgba(0,0,0,0.35)]"
          >
            {/* The admin portal, and a visitor's settings, first, above
                however many boards there are (#793). */}
            {admin && (
              <>
                <div className={GROUP}>Admin</div>
                {/* Where you are, in the admin, as the current board is (#940). */}
                <Link
                  href="/admin"
                  aria-current={current === "admin" ? "page" : undefined}
                  className={`${ITEM} ${current === "admin" ? CURRENT : ""}`}
                >
                  <span className={ITEM_ICON}>
                    <Glyph name="admin" />
                  </span>
                  Admin portal
                </Link>
              </>
            )}
            {/* Signed out, the settings a visitor keeps in this browser, as
                the larger screens' menu has them: the tab that led to them
                is Sign in (#940). Not under View as: their account is
                theirs alone (#953). */}
            {!you && !viewAs && (
              <>
                <div className={GROUP}>Not signed in</div>
                <Link
                  href="/account"
                  aria-current={current === "account" ? "page" : undefined}
                  className={`${ITEM} ${current === "account" ? CURRENT : ""}`}
                >
                  <span className={ITEM_ICON}>
                    <Glyph name="settings" />
                  </span>
                  Settings
                </Link>
              </>
            )}
            {/* Customize (#642, #643), yours alone, for anyone on a board,
                and for an admin who can edit it the board's for everyone
                too (#1389). Above the boards and pages, however many there
                are (#1392). */}
            {onBoard && (
              <>
                <div className={GROUP}>This dashboard</div>
                <button type="button" aria-pressed={customize.open} onClick={customize.toggle} className={`${ITEM} ${customize.open ? CURRENT : ""}`}>
                  <span className={ITEM_ICON}>
                    <Glyph name="customize" />
                  </span>
                  Customize
                </button>
              </>
            )}
            {sheetBoards.length > 0 && <div className={GROUP}>Boards</div>}
            {sheetBoards.map(place)}
            {(sheetPages.length > 0 || unread !== null) && <div className={GROUP}>Pages</div>}
            {sheetPages.map(place)}
            {unread !== null && <NotificationsItem unread={unread} current={current === "notifications"} />}
            {/* Signing out, as the larger screens' menu has it: a member's
                sheet had no account entry at all (#940). Their account is
                the bar's own tab. */}
            {you && !viewAs && (
              <>
                <div className={GROUP_NAME}>{you.name}</div>
                <button type="button" onClick={() => void signOut()} className={ITEM}>
                  <span className={ITEM_ICON}>
                    <Glyph name="signOut" />
                  </span>
                  Sign out
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {searching && (
        <div
          // Under View as, on a larger screen too (#953), as a panel under
          // the bar, over the page dimmed, as theirs drops under its field;
          // full screen there, it wasn't the search they'd see (#958). A
          // press on the page around it puts it away.
          className={`fixed inset-0 z-50 flex flex-col ${viewAs ? "md:items-center md:bg-black/40 md:pt-20" : "md:hidden"}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeSearch();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="flex min-h-0 flex-1 flex-col bg-[var(--background)] md:max-h-[70vh] md:w-[min(37.5rem,calc(100%-3rem))] md:flex-none md:overflow-hidden md:bar-drop md:border md:border-fg/15 md:shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
          >
            <div className="flex items-center gap-2 border-b border-fg/10 p-3">
              <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-fg/[0.07] px-3">
                <Glyph name="search" size={18} />
                <input
                  ref={inputRef}
                  type="text"
                  role="combobox"
                  // Under View as, whose search it is: it covers the bar that
                  // says so (#953's try-out).
                  aria-label={viewAs ? `Search ${viewAs}'s apps, bookmarks, boards and pages` : searchFieldName(Boolean(index.admin))}
                  aria-expanded={search.query.trim() !== ""}
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={search.activeResult ? optionId(listId, search.activeResult) : undefined}
                  placeholder={viewAs ? `Search as ${viewAs}…` : "Search or jump to…"}
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  value={search.query}
                  onChange={(e) => search.setQuery(e.target.value)}
                  onKeyDown={(e) => search.onKey(e, closeSearch)}
                  className="h-11 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-ink-50"
                />
              </div>
              <button type="button" onClick={closeSearch} className={`${buttonClasses("plain")} min-h-11 shrink-0`}>
                Cancel
              </button>
            </div>
            {search.query.trim() !== "" && (
              <ResultsList
                id={listId}
                groups={search.groups}
                results={search.results}
                activeResult={search.activeResult}
                setActive={search.setActive}
                go={search.go}
                confirming={search.confirming}
                notice={search.notice}
                className="min-h-0 flex-1 p-2"
              />
            )}
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        data-bottom-bar
        // Solid, as the admin's bar on a phone is: through 92% the page's
        // text showed under the tabs as ghost text (#936).
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-fg/10 bg-[var(--background)] px-2 pt-0.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden"
      >
        {home && <Tab href={home.href} label="Home" glyph="home" current={home.current} dim={sheet} />}
        <button
          ref={boardsButton}
          type="button"
          data-site-menu
          aria-expanded={sheet}
          aria-controls={sheet ? sheetId : undefined}
          aria-current={inMenu ? "page" : undefined}
          onClick={() => setSheet((o) => !o)}
          className={`marks-chosen ${TAB} ${sheet || inMenu ? "text-fg" : "text-ink-60"}`}
        >
          <Glyph name="menu" size={22} />
          Menu
        </button>
        {searchField && (
          <button
            ref={searchButton}
            type="button"
            onClick={() => {
              // Search takes the screen: the menu's sheet goes (#656).
              setSheet(false);
              setSearching(true);
            }}
            className={`${TAB} text-ink-60`}
          >
            <Glyph name="search" size={22} />
            Search
          </button>
        )}
        {status && <Tab href={status.href} label="Status" glyph="status" current={status.current} dim={sheet} />}
        {/* Signed out, Sign in, back to this page: it read Settings, and
            Sign in was found on a second try, under Menu (#940). */}
        {!viewAs &&
          (you ? (
            <Tab
              href="/account"
              label="My account"
              glyph="account"
              current={current === "account"}
              dim={sheet}
              avatar={you.initials}
              unread={unread}
              marked={mark?.words}
            />
          ) : (
            <Tab href={`/login?next=${encodeURIComponent(here)}`} label="Sign in" glyph="signIn" current={false} marked={waits ? WAITS_WORDS : null} />
          ))}
      </nav>
    </>
  );
}
