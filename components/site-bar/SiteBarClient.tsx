"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Icon from "@/components/Icon";
import { PAGE_COLUMN } from "@/components/kit/SitePage";
import { useEditMode } from "@/components/EditMode";
import { useCustomize } from "@/components/Customize";
import { signOut } from "@/lib/sign-out";
import { searchFieldName, type SearchIndex } from "@/lib/site-search";
import type { SearchAlign, SiteBarBackdrop } from "@/lib/schema";
import { Glyph, type GlyphName } from "./glyphs";
import { ResultsList, optionId, searchedBoard, useSiteSearchState } from "./Results";
import { CURRENT, DROP, GROUP, GROUP_NAME, ITEM, ITEM_ICON } from "./styles";
import BottomBar from "./BottomBar";
import { BellBadge, NotificationsItem, unreadWords, useUnread } from "./Bell";
import { UnsavedMark, WAITS_NOTE, useAccountMark, useWaitsForSignIn } from "./Unsaved";
import PlaceNote from "./PlaceNote";
import { useStoredSiteBar } from "./stored";
import ReauthDialog from "@/components/admin/ReauthDialog";

// The site bar (#640): along the top of every page on a larger screen, flush
// with the top edge, in place of the corner button and the page strip. The
// search field, in the middle unless the admin moves it (#672), finds apps,
// bookmarks, boards and pages as you type, with the results under it; Ctrl K
// or / opens it from anywhere. One menu on the right holds the boards and
// pages, and what is yours. It scrolls with the page. On a phone the bottom
// bar does its work (#641).

// `note` marks a place for the menu to say something of (My board's "Only
// you", #643); `unlessPinned`, not to someone with favorites pinned, who gets
// `pinned`, if anything (#1343).
export type MenuPlace = { id: string; name: string; href: string; icon?: string; glyph: GlyphName; current: boolean; note?: string; unlessPinned?: boolean; pinned?: string };
export type SiteBarProps = {
  index: SearchIndex;
  // The field is a setting; the bar and its menu stay without it.
  searchField: boolean;
  // Where the field sits: in the middle, on the left, or on the right next
  // to the menu (#672).
  searchAlign?: SearchAlign;
  backdrop: SiteBarBackdrop;
  boards: MenuPlace[];
  pages: MenuPlace[];
  // The signed-in account, or null for a visitor.
  you: { name: string; initials: string } | null;
  admin: boolean;
  // On a board, the menu has Customize, which for an admin who can edit it
  // opens the layout editor in place too (#1389); elsewhere an admin's
  // leads to the home board's.
  onBoard: boolean;
  // Where Sign in comes back to.
  here: string;
  // Where the page is: a board by its id, or a page (see SiteBar).
  current: string | null;
  // How many of their notifications are new (#635), while an admin has
  // members' notifications on; null when they're off, or for a visitor.
  unread?: number | null;
};

// The results drop under the field: centred under it in the middle, from
// the bar's left edge with it on the left, and to the bar's right edge, as
// the menu does, with it on the right.
const RESULTS_AT: Record<SearchAlign, string> = {
  left: "left-6 sm:left-10",
  center: "left-1/2 -translate-x-1/2",
  right: "right-6 sm:right-10",
};

export default function SiteBarClient(given: SiteBarProps) {
  // In Admin, its settings as Site look has just stored them.
  const props: SiteBarProps = { ...given, ...useStoredSiteBar() };
  const { index, searchField, searchAlign = "center", backdrop, boards, pages, you, admin, onBoard, here } = props;
  const unread = useUnread(props.unread ?? null);
  // A change that hasn't reached the account (#1043), or wasn't kept.
  const accountMark = useAccountMark();
  const mark = you ? accountMark : null;
  const waits = useWaitsForSignIn(!you);
  // The board's editor is open, which shows the bar as locked.
  const { editing } = useEditMode();
  const customize = useCustomize();
  const [focused, setFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const menuId = useId();
  // Home (#679): the board at `/` (a member's start board, #643), else the
  // first, one click from the pill as the bottom bar's Home tab is (#641).
  const home = boards.find((b) => b.href === "/") ?? boards[0];

  const search = useSiteSearchState(
    index,
    // A result opened in a new tab leaves the keyboard in the field, its
    // results closed with it emptied: blurred, it was on nothing when this
    // tab was come back to (#794).
    (r) => {
      if (!r.newTab) inputRef.current?.blur();
    },
    () => inputRef.current?.focus(),
    searchedBoard(props)
  );
  const { query, setQuery, groups, results, activeResult, setActive, go, confirming, notice } = search;
  const open = focused && query.trim() !== "" && searchField;
  // Customize (#642, #643): your own changes to the board you're on, for
  // anyone, signed in or not, and for an admin who can edit it the board's
  // for everyone too (#1389), on the side they were on last. Lit while either
  // is open (#1392).
  const customizeItem = onBoard && (
    <button type="button" aria-pressed={customize.open} onClick={customize.toggle} className={`${ITEM} ${customize.open ? CURRENT : ""}`}>
      <span className={ITEM_ICON}>
        <Glyph name="customize" />
      </span>
      Customize
    </button>
  );

  // Ctrl K (⌘K) or / opens the search from anywhere, unless something else
  // is being typed in; not while the layout editor has the keyboard.
  useEffect(() => {
    if (!searchField) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      // Below the bar's breakpoint (md, 48rem) its field isn't shown: the
      // keys are the browser's then (#656).
      if (typeof window.matchMedia === "function" && !window.matchMedia("(min-width: 48rem)").matches) return;
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (e.key === "/" && !typing && !editing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchField, editing]);

  // The menu closes on Escape (back to its button), a press outside it, and
  // focus moving out of it: Tab past its last entry would otherwise land on
  // something the panel covers (#773).
  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    function onDown(e: PointerEvent) {
      if (!barRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function onFocus(e: FocusEvent) {
      if (!barRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("focusin", onFocus);
    };
  }, [menuOpen]);

  // The arrows move through the open menu, from its button too, as they do in a
  // row's: they scrolled the page, and the menu off the top of it.
  function onMenuArrow(e: ReactKeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const end = e.key === "Home" ? 0 : e.key === "End" ? -1 : null;
    if (!menuOpen || (step === 0 && end === null) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const items = [...(document.getElementById(menuId)?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)") ?? [])];
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = end !== null ? items.at(end) : at === -1 ? items.at(step > 0 ? 0 : -1) : items[(at + step + items.length) % items.length];
    next?.focus();
  }

  return (
    <>
      {/* Fade: a soft darkening of the scene at the top edge, under the page
          (the scene is at -z-10), so nothing on the page dims with it. */}
      {backdrop === "fade" && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-[9] hidden h-28 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--background)_70%,transparent),transparent)] md:block"
        />
      )}
      <header
        data-site-bar
        className={`relative z-30 hidden md:block ${
          backdrop === "toolbar" ? "bg-[color-mix(in_srgb,var(--background)_55%,transparent)] backdrop-blur-xl backdrop-saturate-150" : ""
        }`}
      >
        <div ref={barRef} className={`${PAGE_COLUMN} relative flex min-h-[3.25rem] items-center gap-4`}>
          {/* Three parts: what is on the left, the field, and the menu's group
              on the right. In the middle the two sides share what is left, so
              the field sits centred; on the left the field comes first; on the
              right the menu's group keeps only its own width, so the field
              sits next to it (#672). What the layout editor says beside it
              stays on a line, and the field gives way: on an upright tablet
              it was under them (#1250). */}
          <div className={`flex flex-1 items-center gap-2.5 ${editing ? "" : "min-w-0"}`}>
            {editing && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-fg/15 px-2.5 py-0.5 text-xs whitespace-nowrap text-ink-80">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                Site bar · always shown
              </span>
            )}
          </div>

          {searchField && (
            <div
              role="search"
              // Focused, the field wears the ring every control does (#274),
              // round the whole field rather than the bare input (#774).
              className={`@container flex h-8 min-w-0 flex-[0_1_30rem] items-center gap-2 rounded-[9px] pr-1.5 pl-3 transition-[background] ${
                searchAlign === "left" ? "order-first" : ""
              } ${
                focused ? "bg-fg/[0.09] outline-2 outline-offset-2 outline-[color:var(--scene-from)]" : "bg-fg/[0.055] hover:bg-fg/[0.07]"
              }`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-ink-50" aria-hidden>
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.3-4.3" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label={searchFieldName(Boolean(index.admin))}
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={open && activeResult ? optionId(listId, activeResult) : undefined}
                aria-keyshortcuts="Control+K /"
                placeholder="Search or jump to…"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => {
                  setFocused(true);
                  setMenuOpen(false);
                }}
                onBlur={() => setFocused(false)}
                onKeyDown={(e) => search.onKey(e, () => inputRef.current?.blur())}
                className="h-8 min-h-0 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-ink-50"
              />
              {/* Not where large text leaves the field's words no room (#1386). */}
              <kbd className="hidden h-5 shrink-0 @min-[14rem]:inline-flex items-center rounded-md border border-fg/15 px-1.5 text-[11px] font-normal text-ink-50">Ctrl K</kbd>
            </div>
          )}

          {/* As wide as what's in it at least: with large text the pill ran over
              the search box (#1386). */}
          <div className={`flex items-center justify-end gap-2.5 ${searchField && searchAlign !== "center" ? "flex-none" : "flex-1"}`}>
            {editing && (
              <Link href="/admin/general#settings-card-search" className="text-[0.8125rem] whitespace-nowrap text-ink-80 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4 hover:text-fg">
                Search settings
              </Link>
            )}
            {/* The pill: Home, then the menu, in one outline (#679). */}
            <div data-pill className="inline-flex h-[2.125rem] shrink-0 items-stretch rounded-full border border-fg/15 bg-fg/[0.04]">
            {home && (
              <>
                <Link
                  href={home.href}
                  aria-current={home.current ? "page" : undefined}
                  title="Home"
                  className={`marks-chosen inline-flex items-center rounded-l-full pr-2 pl-2.5 transition-colors hover:bg-fg/[0.09] hover:text-fg ${
                    home.current ? "text-fg" : "text-ink-80"
                  }`}
                >
                  <span className="sr-only">Home</span>
                  <Glyph name="home" size={16} />
                </Link>
                <span aria-hidden className="my-2 w-px bg-fg/15" />
              </>
            )}
            <button
              ref={menuButtonRef}
              type="button"
              data-site-menu
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((o) => !o)}
              onKeyDown={onMenuArrow}
              className={`inline-flex items-center gap-2 pr-1 text-ink-80 transition-colors hover:bg-fg/[0.09] hover:text-fg ${
                home ? "rounded-r-full pl-2" : "rounded-full pl-2.5"
              } ${menuOpen ? "bg-fg/[0.09] text-fg" : ""}`}
            >
              {/* Named in words, not by aria-label: a label that leaves out
                  the initials on show reads as a mismatch to voice control. */}
              <span className="sr-only">
                {you ? `Menu, ${you.name}` : "Menu"}
                {unread ? `, ${unreadWords(unread)} notifications` : ""}
                {mark ? mark.words : ""}
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
              <span
                aria-hidden
                title={mark?.tip}
                className="relative inline-flex h-[1.625rem] w-[1.625rem] items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-[10px] font-extrabold text-[var(--accent-fg,#0b0712)]"
              >
                {you ? you.initials : <Glyph name="account" size={14} />}
                <UnsavedMark on={mark !== null} />
                <BellBadge unread={unread} />
              </span>
            </button>
            </div>
          </div>

          {open && (
            <ResultsList
              id={listId}
              groups={groups}
              results={results}
              activeResult={activeResult}
              setActive={setActive}
              go={go}
              confirming={confirming}
              notice={notice}
              className={`${DROP} ${RESULTS_AT[searchAlign]} max-h-[27.5rem] w-[min(37.5rem,calc(100%-3rem))]`}
            />
          )}

          {menuOpen && (
            <nav
              id={menuId}
              aria-label="Site menu"
              onKeyDown={onMenuArrow}
              className={`${DROP} right-6 grid w-[32.5rem] grid-cols-2 gap-x-2 sm:right-10`}
              onClick={(e) => {
                // A choice closes the menu.
                if ((e.target as HTMLElement).closest("a,button")) setMenuOpen(false);
              }}
            >
              <div className="flex flex-col">
                <div className={GROUP}>Boards</div>
                {boards.map((b) => (
                  <MenuLink key={b.id} place={b} />
                ))}
                <div className={GROUP}>Pages</div>
                {pages.map((p) => (
                  <MenuLink key={p.id} place={p} />
                ))}
              </div>
              <div className="flex flex-col">
                <div className={GROUP_NAME}>{you ? you.name : "Not signed in"}</div>
                {you ? (
                  <>
                    <Link href="/account" className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="account" />
                      </span>
                      {/* At a large text size the note goes under the
                          name, rather than the name over two lines. */}
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="whitespace-nowrap">My account</span>
                        {mark && <PlaceNote note={mark.note} />}
                      </span>
                    </Link>
                    {unread !== null && <NotificationsItem unread={unread} current={props.current === "notifications"} />}
                    {customizeItem}
                    {/* Off a board, the home board's Customize, at For
                        everyone: its layout editor. */}
                    {admin && !onBoard && (
                      <Link href="/?edit=1" className={ITEM}>
                        <span className={ITEM_ICON}>
                          <Glyph name="customize" />
                        </span>
                        Customize the dashboard
                      </Link>
                    )}
                    {admin && (
                      <Link
                        href="/admin"
                        aria-current={props.current === "admin" ? "page" : undefined}
                        className={`${ITEM} ${props.current === "admin" ? CURRENT : ""}`}
                      >
                        <span className={ITEM_ICON}>
                          <Glyph name="admin" />
                        </span>
                        Admin portal
                      </Link>
                    )}
                    <button type="button" onClick={() => void signOut()} className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="signOut" />
                      </span>
                      Sign out
                    </button>
                  </>
                ) : (
                  <>
                    <Link href="/account" className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="settings" />
                      </span>
                      Settings
                    </Link>
                    {customizeItem}
                    <Link href={`/login?next=${encodeURIComponent(here)}`} className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="signIn" />
                      </span>
                      Sign in
                      {waits && <PlaceNote note={WAITS_NOTE} />}
                    </Link>
                  </>
                )}
              </div>
            </nav>
          )}
        </div>
      </header>
      <BottomBar props={props} unread={unread} />
      {/* The palette's destructive actions ask the admin to confirm it's
          them (#546), on any page. */}
      {index.actions && <ReauthDialog />}
    </>
  );
}

function MenuLink({ place }: { place: MenuPlace }) {
  return (
    <Link
      href={place.href}
      aria-current={place.current ? "page" : undefined}
      className={`${ITEM} ${place.current ? CURRENT : ""}`}
    >
      <span className={ITEM_ICON}>{place.icon ? <Icon icon={place.icon} name={place.name} size={18} className="icon-toned" /> : <Glyph name={place.glyph} />}</span>
      {/* Wraps, as in the phone's sheet (#793): a note beside it cut it short. */}
      <span className="min-w-0 [overflow-wrap:anywhere]">{place.name}</span>
      {place.note && <PlaceNote note={place.note} unlessPinned={place.unlessPinned} pinned={place.pinned} />}
    </Link>
  );
}
