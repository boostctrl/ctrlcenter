"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useEditMode } from "@/components/EditMode";
import { buttonClasses } from "@/lib/buttons";
import { useCustomize } from "@/components/Customize";
import { Glyph, type GlyphName } from "./glyphs";
import { ResultsList, optionId, useSiteSearchState } from "./Results";
import { CURRENT, GROUP, ITEM, ITEM_ICON } from "./styles";
import type { MenuPlace, SiteBarProps } from "./SiteBarClient";
import PlaceNote from "./PlaceNote";
import { BellBadge, NotificationsItem, unreadWords } from "./Bell";
import { useFocusTrap } from "@/components/admin/useFocusTrap";

// The bottom bar (#641): the site bar's phone form, along the bottom edge
// in place of the floating corner button and the strip of page links.
// Home, Menu, Search, Status and You, the one you're on marked, each a
// 44px target and more. Menu opens a sheet of the boards and pages, and
// Sign in or the admin portal (named for what it holds, #793);
// Search the same search as the site bar, full screen. Pages end above it
// (globals.css pads the body), so nothing hides under it.

const TAB =
  "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors focus-visible:bg-fg/[0.06]";

function Tab({
  href,
  label,
  glyph,
  current,
  avatar,
  unread = null,
}: {
  href: string;
  label: string;
  glyph: GlyphName;
  current: boolean;
  avatar?: string;
  // The bell's count, on the account tab (#635).
  unread?: number | null;
}) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={`${TAB} ${current ? "text-fg" : "text-ink-60"}`}>
      {avatar ? (
        <span
          aria-hidden
          className="relative inline-flex h-6 w-6 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-[10px] font-extrabold text-[var(--accent-fg,#0b0712)]"
        >
          {avatar}
          <BellBadge unread={unread} />
        </span>
      ) : (
        <Glyph name={glyph} size={22} />
      )}
      {label}
      {unread ? <span className="sr-only">, {unreadWords(unread)} notifications</span> : null}
    </Link>
  );
}

export default function BottomBar({ props, unread = null }: { props: SiteBarProps; unread?: number | null }) {
  const { index, searchField, boards, pages, you, admin, onBoard, current, here } = props;
  const { setEditing, isAdmin: canEdit } = useEditMode();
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
  const sheetId = useId();
  const listId = useId();
  const search = useSiteSearchState(
    index,
    () => setSearching(false),
    () => inputRef.current?.focus()
  );

  // Home is the board at `/`: the first, or a member's start board (#643).
  const home = boards.find((b) => b.href === "/") ?? boards[0];
  const status = pages.find((p) => p.id === "status");
  // Menu is "where you are" on any other board.
  const onOtherBoard = boards.some((b) => b !== home && b.current);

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

  const closeSearch = () => {
    search.setQuery("");
    setSearching(false);
    searchButton.current?.focus();
  };

  const place = (p: MenuPlace) => (
    <Link key={p.id} href={p.href} aria-current={p.current ? "page" : undefined} className={`${ITEM} ${p.current ? CURRENT : ""}`}>
      <span className={ITEM_ICON}>
        <Glyph name={p.glyph} />
      </span>
      {/* Wraps: a long board name is read whole (#793). */}
      <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
      {p.note && <PlaceNote note={p.note} />}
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
            className="absolute inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] max-h-[70vh] overflow-y-auto rounded-t-2xl border border-b-0 border-fg/15 bg-[var(--background)] p-2 pb-3 shadow-[0_-16px_40px_rgba(0,0,0,0.35)]"
          >
            {/* Sign in and the admin portal first, above however many
                boards there are (#793). */}
            {admin && (
              <>
                <div className={GROUP}>Admin</div>
                <Link href="/admin" className={ITEM}>
                  <span className={ITEM_ICON}>
                    <Glyph name="admin" />
                  </span>
                  Admin portal
                </Link>
              </>
            )}
            {/* Signed out, Sign in, back to this page, where the larger
                screens' menu has it (#701). */}
            {!you && (
              <>
                <div className={GROUP}>Account</div>
                <Link href={`/login?next=${encodeURIComponent(here)}`} className={ITEM}>
                  <span className={ITEM_ICON}>
                    <Glyph name="signIn" />
                  </span>
                  Sign in
                </Link>
              </>
            )}
            <div className={GROUP}>Boards</div>
            {boards.map(place)}
            <div className={GROUP}>Pages</div>
            {pages.map(place)}
            {unread !== null && <NotificationsItem unread={unread} current={current === "notifications"} />}
            {/* Customize (#642, #643), yours alone, for anyone on a board;
                the layout editor, for everyone, the admin's. */}
            {onBoard && (
              <>
                <div className={GROUP}>This dashboard</div>
                <button type="button" aria-pressed={customize.on} onClick={() => customize.set(!customize.on)} className={ITEM}>
                  <span className={ITEM_ICON}>
                    <Glyph name="customize" />
                  </span>
                  Customize
                </button>
                {admin && canEdit && (
                  <button type="button" onClick={() => setEditing(true)} className={ITEM}>
                    <span className={ITEM_ICON}>
                      <Glyph name="edit" />
                    </span>
                    Edit this dashboard
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {searching && (
        <div role="dialog" aria-modal="true" aria-label="Search" className="fixed inset-0 z-50 flex flex-col bg-[var(--background)] md:hidden">
          <div className="flex items-center gap-2 border-b border-fg/10 p-3">
            <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-fg/[0.07] px-3">
              <Glyph name="search" size={18} />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label="Search apps, bookmarks, boards and pages"
                aria-expanded={search.query.trim() !== ""}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={search.activeResult ? optionId(listId, search.activeResult) : undefined}
                placeholder="Search or jump to…"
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
              className="min-h-0 flex-1 overflow-y-auto p-2"
            />
          )}
        </div>
      )}

      <nav
        aria-label="Main"
        data-bottom-bar
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-fg/10 bg-[color-mix(in_srgb,var(--background)_92%,transparent)] px-2 pt-0.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
      >
        {home && <Tab href={home.href} label="Home" glyph="home" current={home.current} />}
        <button
          ref={boardsButton}
          type="button"
          aria-expanded={sheet}
          aria-controls={sheet ? sheetId : undefined}
          aria-current={onOtherBoard ? "page" : undefined}
          onClick={() => setSheet((o) => !o)}
          className={`${TAB} ${sheet || onOtherBoard ? "text-fg" : "text-ink-60"}`}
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
        {status && <Tab href={status.href} label="Status" glyph="status" current={status.current} />}
        <Tab href="/account" label={you ? "My account" : "Settings"} glyph="account" current={current === "account"} avatar={you?.initials} unread={unread} />
      </nav>
    </>
  );
}
