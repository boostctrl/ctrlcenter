"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Icon from "@/components/Icon";
import { useEditMode } from "@/components/EditMode";
import { signOut } from "@/lib/sign-out";
import { siteSearch, type SearchIndex, type SearchResult } from "@/lib/site-search";
import type { SiteBarBackdrop } from "@/lib/schema";

// The site bar (#640): along the top of every page on a larger screen, flush
// with the top edge, in place of the corner button and the page strip. The
// search field in the middle finds apps, bookmarks, boards and pages as you
// type, with the results under it; Ctrl K or / opens it from anywhere. One
// menu on the right holds the boards and pages, and what is yours. It
// scrolls with the page. On a phone the bottom bar does its work (#641).

export type MenuPlace = { id: string; name: string; href: string; icon?: string; glyph: GlyphName; current: boolean };
export type SiteBarProps = {
  index: SearchIndex;
  // The field is a setting; the bar and its menu stay without it.
  searchField: boolean;
  backdrop: SiteBarBackdrop;
  boards: MenuPlace[];
  pages: MenuPlace[];
  // The signed-in account, or null for a visitor.
  you: { name: string; initials: string } | null;
  admin: boolean;
  // On a board, Customize opens the layout editor in place; elsewhere it
  // leads to the home board's.
  onBoard: boolean;
  // Where Sign in comes back to.
  here: string;
};

type GlyphName = "board" | "status" | "weather" | "calendar" | "help" | "you" | "customize" | "admin" | "signOut" | "signIn" | "settings" | "link";
const GLYPHS: Record<GlyphName, string> = {
  board: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
  status: "M22 12h-4l-3 9L9 3l-3 9H2",
  weather: "M17.5 19a4.5 4.5 0 1 0-1.4-8.78A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z",
  calendar: "M3 5h18v16H3zM16 3v4M8 3v4M3 10h18",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  you: "M20 21a8 8 0 0 0-16 0M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  customize: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  admin: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  signOut: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  signIn: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3",
  settings: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
};

function Glyph({ name, size = 16 }: { name: GlyphName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPHS[name]} />
    </svg>
  );
}

const ITEM =
  "flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[0.95rem] text-fg transition-colors hover:bg-fg/[0.07] focus-visible:bg-fg/[0.07]";
const ITEM_ICON = "inline-flex h-[1.875rem] w-[1.875rem] shrink-0 items-center justify-center rounded-lg bg-fg/[0.06] text-ink-80";
const GROUP = "px-3 pt-2.5 pb-1 text-xs font-bold tracking-[0.14em] text-ink-60 uppercase";
const DROP = "absolute top-[3.375rem] z-40 rounded-2xl border border-fg/15 bg-[var(--background)] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.45)]";

export default function SiteBarClient(props: SiteBarProps) {
  const { index, searchField, backdrop, boards, pages, you, admin, onBoard, here } = props;
  const router = useRouter();
  const { editing, setEditing } = useEditMode();
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const menuId = useId();

  const groups = useMemo(() => siteSearch(query, index), [query, index]);
  const results = groups.flatMap((g) => g.results);
  const open = focused && query.trim() !== "" && searchField;
  const activeResult = results[Math.min(active, results.length - 1)];

  // Ctrl K (⌘K) or / opens the search from anywhere, unless something else
  // is being typed in; not while the layout editor has the keyboard.
  useEffect(() => {
    if (!searchField) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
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

  // The menu closes on Escape (back to its button) and a press outside it.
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
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [menuOpen]);

  function go(r: SearchResult) {
    setQuery("");
    inputRef.current?.blur();
    if (r.newTab) window.open(r.href, "_blank", "noopener,noreferrer");
    else router.push(r.href);
  }

  function onSearchKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (e.key === "Enter") {
      if (activeResult) {
        e.preventDefault();
        go(activeResult);
      }
    } else if (e.key === "Escape") {
      if (query) setQuery("");
      else inputRef.current?.blur();
    }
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
        <div ref={barRef} className="relative mx-auto flex min-h-[3.25rem] max-w-8xl items-center gap-4 px-6 sm:px-10">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {editing && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-fg/15 px-2.5 py-0.5 text-xs text-ink-80">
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
              className={`flex h-8 min-w-0 flex-[0_1_30rem] items-center gap-2 rounded-[9px] pr-1.5 pl-3 transition-[background,box-shadow] ${
                focused ? "bg-fg/[0.09] shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent-from)_45%,transparent)]" : "bg-fg/[0.055] hover:bg-fg/[0.07]"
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
                aria-label="Search apps, bookmarks, boards and pages"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={open && activeResult ? `${listId}-${activeResult.id}` : undefined}
                aria-keyshortcuts="Control+K /"
                placeholder="Search or jump to…"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onFocus={() => {
                  setFocused(true);
                  setMenuOpen(false);
                }}
                onBlur={() => setFocused(false)}
                onKeyDown={onSearchKey}
                className="h-8 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder-fg/45 outline-none"
              />
              <kbd className="inline-flex h-5 shrink-0 items-center rounded-md border border-fg/15 px-1.5 text-[11px] font-normal text-ink-50">Ctrl K</kbd>
            </div>
          )}

          <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5">
            {editing && (
              <Link href="/admin/general#settings-card-search" className="text-[0.8125rem] text-[var(--accent-from)] underline-offset-2 hover:underline">
                Search settings
              </Link>
            )}
            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((o) => !o)}
              className={`inline-flex h-[2.125rem] shrink-0 items-center gap-2 rounded-full border border-fg/15 pr-1 pl-2.5 text-ink-80 transition-colors hover:bg-fg/[0.09] hover:text-fg ${
                menuOpen ? "bg-fg/[0.09] text-fg" : "bg-fg/[0.04]"
              }`}
            >
              {/* Named in words, not by aria-label: a label that leaves out
                  the initials on show reads as a mismatch to voice control. */}
              <span className="sr-only">{you ? `Menu, ${you.name}` : "Menu"}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
              <span
                aria-hidden
                className="inline-flex h-[1.625rem] w-[1.625rem] items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--accent-from),var(--accent-to))] text-[10px] font-extrabold text-[var(--accent-fg,#0b0712)]"
              >
                {you ? you.initials : <Glyph name="you" size={14} />}
              </span>
            </button>
          </div>

          {open && (
            <div
              id={listId}
              role="listbox"
              aria-label="Results"
              // Results are picked with a press; keep the field's focus until then.
              onMouseDown={(e) => e.preventDefault()}
              className={`${DROP} left-1/2 max-h-[27.5rem] w-[min(37.5rem,calc(100%-3rem))] -translate-x-1/2 overflow-y-auto`}
            >
              {groups.length === 0 ? (
                <p className="px-3 py-4 text-sm text-ink-60">Nothing here matches.</p>
              ) : (
                groups.map((g) => (
                  <div key={g.name} role="group" aria-label={g.name}>
                    <div className={GROUP} aria-hidden>
                      {g.name}
                    </div>
                    {g.results.map((r) => {
                      const on = r === activeResult;
                      return (
                        <div
                          key={r.id}
                          id={`${listId}-${r.id}`}
                          role="option"
                          aria-selected={on}
                          onClick={() => go(r)}
                          onMouseEnter={() => setActive(results.indexOf(r))}
                          className={`${ITEM} cursor-pointer ${on ? "bg-[color-mix(in_srgb,var(--accent-from)_16%,transparent)]" : ""}`}
                        >
                          <span className={ITEM_ICON} aria-hidden>
                            {r.kind === "app" || r.kind === "bookmark" ? (
                              <Icon icon={r.icon ?? ""} name={r.label} size={20} />
                            ) : (
                              <Glyph name={r.kind === "board" ? "board" : r.kind === "page" ? "link" : r.kind === "web" ? "help" : "link"} />
                            )}
                          </span>
                          <span className="min-w-0 truncate">{r.label}</span>
                          {r.meta && <span className="ml-auto shrink-0 pl-3 text-[0.8125rem] text-ink-55">{r.meta}</span>}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          )}

          {menuOpen && (
            <nav
              id={menuId}
              aria-label="Site menu"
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
                <div className={`${GROUP} truncate normal-case tracking-normal`}>{you ? you.name : "Not signed in"}</div>
                {you ? (
                  <>
                    <Link href="/you" className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="you" />
                      </span>
                      You
                    </Link>
                    {admin &&
                      (onBoard ? (
                        <button type="button" onClick={() => setEditing(true)} className={ITEM}>
                          <span className={ITEM_ICON}>
                            <Glyph name="customize" />
                          </span>
                          Customize this dashboard
                        </button>
                      ) : (
                        <Link href="/?edit=1" className={ITEM}>
                          <span className={ITEM_ICON}>
                            <Glyph name="customize" />
                          </span>
                          Customize the dashboard
                        </Link>
                      ))}
                    {admin && (
                      <Link href="/admin" className={ITEM}>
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
                    <Link href="/you" className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="settings" />
                      </span>
                      Settings
                    </Link>
                    <Link href={`/login?next=${encodeURIComponent(here)}`} className={ITEM}>
                      <span className={ITEM_ICON}>
                        <Glyph name="signIn" />
                      </span>
                      Sign in
                    </Link>
                  </>
                )}
              </div>
            </nav>
          )}
        </div>
      </header>
    </>
  );
}

function MenuLink({ place }: { place: MenuPlace }) {
  return (
    <Link
      href={place.href}
      aria-current={place.current ? "page" : undefined}
      className={`${ITEM} ${place.current ? "bg-[color-mix(in_srgb,var(--accent-from)_16%,transparent)]" : ""}`}
    >
      <span className={ITEM_ICON}>{place.icon ? <Icon icon={place.icon} name={place.name} size={18} /> : <Glyph name={place.glyph} />}</span>
      <span className="min-w-0 truncate">{place.name}</span>
    </Link>
  );
}
