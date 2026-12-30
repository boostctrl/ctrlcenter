"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ADMIN_NAV, ADMIN_OVERVIEW, adminPageAt, type AdminPage } from "@/lib/admin-nav";
import { JUMP_TARGETS, jumpHref, jumpMatches, jumpWhy, openAgain, ownTargets, type JumpTarget } from "@/lib/admin-search";
import type { NavBadge, Overview } from "@/lib/admin-overview";
import { buttonClasses } from "@/lib/buttons";
import { landsOn } from "@/lib/nav";
import { signOut } from "@/lib/sign-out";
import { paletteTheme } from "@/lib/site-theme";
import type { UpgradeSummary } from "@/lib/config/upgrade";
import { ToastProvider } from "./Toast";
import { ConfirmProvider } from "./Confirm";
import ReauthDialog from "./ReauthDialog";
import { useFocusTrap } from "./useFocusTrap";
import { showIn, useScrollFade } from "./useScrollFade";
import UpgradeBanner from "./UpgradeBanner";
import { AdminProvider, useAdmin, type AdminInitial } from "./AdminContext";
import { NO_ZONES, getBrowserZones, subscribeZonesNever } from "./settings/zones";
import { SiteNavigateContext, type SiteNavigate } from "../site-bar/navigate";
import { StoredSiteBarContext } from "../site-bar/stored";

// The admin's frame (#584): one sidebar listing every page, in place of the
// site strip, the header buttons, the tabs and the Settings rail that used
// to stack on one page. Below 768px the sidebar gives way to a slim bar with
// a menu button, and the same list opens under it; it never stacks above the
// page, which would push every page's content a screen down. 768px is where
// the site bar above takes its full width (#1085): on an upright iPad, a
// second bar under it took a tablet's height before any setting showed, so
// the sidebar stays there, with less room around it below 900px.
//
// The frame also holds what the pages share (AdminProvider) and the one
// toast host, confirm dialog and "Confirm it's you" dialog they all use.
//
// Above it, the site bar every other page has (#669): its menu takes the
// sidebar's way back to the dashboard and its account menu, and its search
// finds the admin's pages and settings, taking the place of "Jump to a
// setting" (which stays when the site's search field is off).
export default function AdminShell({
  initial,
  account,
  upgradeNotice = null,
  siteBar = null,
  children,
}: {
  initial: AdminInitial;
  // Who is signed in, for the account menu.
  account: { id: string; name: string };
  // What the 2.x → 3.0 upgrade did, until the admin dismisses it (#306).
  upgradeNotice?: UpgradeSummary | null;
  // The site bar, from the layout.
  siteBar?: ReactNode;
  children: ReactNode;
}) {
  // Kept here, above what AdminProvider puts up anew: someone back in Admin
  // had gone on to a setting or a page before what's stored was read again,
  // and it opened at its top, the focus on nothing (#1350).
  const goingRef = useRef<Going>({ card: null, heading: null });
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AdminProvider initial={initial}>
          <Frame account={account} upgradeNotice={upgradeNotice} siteBar={siteBar} goingRef={goingRef}>
            {children}
          </Frame>
        </AdminProvider>
        {/* "Confirm it's you" for the sensitive saves (#366). */}
        <ReauthDialog />
      </ConfirmProvider>
    </ToastProvider>
  );
}

// Where the frame is on its way to: the card of a setting picked in the search,
// and the page followed from the list, whose heading takes the keyboard, with
// the page it was followed from.
type Going = { card: { path: string; card: string } | null; heading: { path: string; from: string | null } | null };

function Glyph({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

// Roomy, on a phone's menu: 44px rows, a finger's width (#940).
const itemClasses = (active: boolean, roomy: boolean) =>
  `marks-chosen flex items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors ${roomy ? "min-h-11 py-2.5" : "py-1.5"} ${
    active ? "bg-fg/10 font-medium text-fg" : "text-ink-70 hover:bg-fg/5 hover:text-fg"
  }`;

// A count beside a page's name (#591): what the Overview lists for it, in
// the colour of the worst of them.
const BADGE: Record<NavBadge["level"], string> = {
  bad: "nav-count-bad",
  warn: "nav-count-warn",
  info: "bg-fg/10 text-ink-70",
};

// "down" and "new" fit beside any page's name.
const SHORT_WORD = 4;

function NavItem({
  page,
  current,
  roomy,
  badge,
  onNavigate,
  onFollow,
}: {
  page: AdminPage;
  current: boolean;
  roomy: boolean;
  badge?: NavBadge;
  onNavigate?: () => void;
  // The page's link was followed, for the frame to take the keyboard to it.
  onFollow: (href: string) => void;
}) {
  // "26 problems", "1 down", "3".
  const [, count = "", word = ""] = /^(\d+)(?: (.+))?$/.exec(badge?.text ?? "") ?? [];
  return (
    <Link
      href={page.href}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        // Not into a new tab or window, which leaves this page be.
        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) onFollow(page.href);
        onNavigate?.();
      }}
      className={itemClasses(current, roomy)}
    >
      {/* A badge too wide to stand beside the name, as in a mono font, goes
          under it. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
        <span className="flex flex-1 items-center gap-2.5">
          <Glyph d={page.icon} />
          {page.label}
        </span>
        {badge && (
          <span
            data-nav-badge={page.id}
            title={count && word.length > SHORT_WORD ? badge.text : undefined}
            className={`ml-auto shrink-0 rounded-full px-2 py-px text-[11px] font-semibold whitespace-nowrap ${BADGE[badge.level]}`}
          >
            {/* "3" alone says little read out after the page's name. A longer
                word is only read out in the sidebar: "26 problems" took a line
                of its own there (#1308). */}
            {!count ? (
              badge.text
            ) : (
              <>
                {count}
                <span className={!word || (!roomy && word.length > SHORT_WORD) ? "sr-only" : undefined}> {word || "to look at"}</span>
              </>
            )}
          </span>
        )}
      </span>
    </Link>
  );
}

const SEARCH = "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3";

// The sidebar's content (#584, #591): "Jump to a setting", then the pages,
// grouped, the Overview above the groups. Typing in the field swaps the
// pages for what it finds, in place: the pages and the settings on them by
// name, Enter going to the first (or the one the arrow keys chose). `roomy`
// gives each row a finger's height, in the menu that opens on a narrow
// screen.
function NavList({
  current,
  overview,
  roomy = false,
  field = true,
  inputRef,
  onNavigate,
  onFollow,
  onJump,
}: {
  current: AdminPage | null;
  overview: Overview | null;
  roomy?: boolean;
  // With the site bar's search above, the list has no field of its own
  // (#669).
  field?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onNavigate?: () => void;
  onFollow: (href: string) => void;
  // A result was chosen: the frame lands on its card once the page is up.
  onJump: (target: JumpTarget) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  // The admin's own integrations and channels too, by name (#784).
  const { draft, themePacks } = useAdmin();
  const channels = draft.settings.alerts.channels;
  const theme = paletteTheme(draft.settings.theme, themePacks);
  const targets = useMemo(
    () => [...JUMP_TARGETS, ...ownTargets({ integrations: draft.integrations, channels, theme })],
    [draft.integrations, channels, theme]
  );
  // The first eight, and how many more there are (#875).
  const matches = useMemo(() => jumpMatches(query, targets), [query, targets]);
  const results = matches.slice(0, 8);
  const more = matches.length - results.length;
  const active = Math.min(picked, Math.max(0, results.length - 1));
  const listId = useId();
  const searching = query.trim() !== "";
  const badges = overview?.badges ?? {};

  // The sidebar's scrolls when it's taller than the window: it fades where it
  // goes on, and the page you're on is in sight. A phone's menu scrolls whole.
  const list = useRef<HTMLDivElement>(null);
  useScrollFade(list, !roomy);
  useEffect(() => {
    const here = list.current?.querySelector('[aria-current="page"]');
    if (list.current && here) showIn(list.current, here);
  }, [current]);

  const go = (target: JumpTarget) => {
    setQuery("");
    setPicked(0);
    onJump(target);
    onNavigate?.();
  };

  return (
    <>
      {field && (
        <label
          className={`flex items-center gap-2 rounded-lg border border-fg/10 bg-fg/[0.06] px-2.5 text-ink-60 transition-colors focus-within:border-[var(--accent-to)] hover:border-fg/25 ${
            roomy ? "min-h-11 py-2.5" : "py-1.5"
          }`}
        >
          <Glyph d={SEARCH} className="h-4 w-4" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Jump to a page or setting"
            aria-keyshortcuts="/"
            aria-expanded={searching}
            aria-controls={searching ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={searching && results.length > 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Jump to a setting"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPicked(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                if (results.length === 0) return;
                e.preventDefault();
                setPicked((active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
              } else if (e.key === "Enter") {
                if (!searching) return;
                e.preventDefault();
                // A real click on the link, so the frame's leave guard is asked
                // as it is for any link.
                document.getElementById(`${listId}-${active}`)?.click();
              } else if (e.key === "Escape" && query !== "") {
                // The first Escape clears what was typed; the menu around the
                // field closes on the next.
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setQuery("");
                setPicked(0);
              }
            }}
            className="min-h-0 min-w-0 flex-1 bg-transparent text-sm text-ink-90 outline-none placeholder:text-ink-50"
          />
          {!searching && (
            <kbd aria-hidden className="rounded-md border border-fg/15 px-1.5 font-mono text-[11px] leading-[18px] text-ink-50 pointer-coarse:hidden">
              /
            </kbd>
          )}
        </label>
      )}

      {/* The pages scroll between the field and the links under them, which
          stay put however short the window is. */}
      <div ref={list} className={`flex flex-col gap-1 ${roomy ? "" : "-mx-1 min-h-0 flex-1 scroll-py-10 overflow-y-auto px-1"}`}>
        {searching ? (
          <>
            <div id={listId} role="listbox" aria-label="Pages and settings" className="flex flex-col gap-px pt-1">
              {results.map((t, i) => {
                // Why a page was found, when its name doesn't say (#875).
                const why = jumpWhy(t, query);
                const href = jumpHref(t, query);
                return (
                  <Link
                    key={t.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    tabIndex={-1}
                    href={href}
                    onClick={(e) => {
                      if (openAgain(href)) e.preventDefault();
                      go(t);
                    }}
                    onMouseMove={() => setPicked(i)}
                    className={`${itemClasses(i === active, roomy)} justify-between`}
                  >
                    <span className="min-w-0">
                      {t.label}
                      {why && <span className="line-clamp-2 text-xs font-normal text-ink-50">{why}</span>}
                    </span>
                    <span className="shrink-0 text-xs font-normal text-ink-50">{t.where}</span>
                  </Link>
                );
              })}
            </div>
            <p role="status" className={results.length === 0 || more > 0 ? "px-2.5 py-2 text-[13px] text-ink-50" : "sr-only"}>
              {results.length === 0
                ? "No page or setting by that name."
                : more > 0
                  ? `${more} more. Type more to narrow it down.`
                  : `${results.length} found. Enter opens the first.`}
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-px">
              <NavItem page={ADMIN_OVERVIEW} current={current?.id === "overview"} roomy={roomy} badge={badges.overview} onNavigate={onNavigate} onFollow={onFollow} />
            </div>
            {ADMIN_NAV.map((group) => (
              <div key={group.title} className="flex flex-col gap-px">
                <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-ink-50 section-label">{group.title}</p>
                {group.pages.map((p) => (
                  <NavItem key={p.id} page={p} current={current?.id === p.id} roomy={roomy} badge={badges[p.id]} onNavigate={onNavigate} onFollow={onFollow} />
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

const HOME = "M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z";
const PERSON = "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z";
const HELP = "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3 M12 17h.01";
const LEAVE = "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9";

// The way out of the admin and the signed-in account's own links: the
// dashboard, its account page (password, two-factor, passkeys, tokens),
// Help, and signing out.
function AccountLinks({ roomy = false, onNavigate }: { roomy?: boolean; onNavigate?: () => void }) {
  return (
    <>
      <Link href="/account" onClick={onNavigate} className={itemClasses(false, roomy)}>
        <Glyph d={PERSON} />
        My account
      </Link>
      <Link href="/help" onClick={onNavigate} className={itemClasses(false, roomy)}>
        <Glyph d={HELP} />
        Help
      </Link>
      <button type="button" onClick={() => void signOut()} className={`${itemClasses(false, roomy)} w-full text-left`}>
        <Glyph d={LEAVE} />
        Sign out
      </button>
    </>
  );
}

// How long a card or row named in the address is looked for, as the page
// it's on fills in.
const LANDING_WAIT_MS = 5000;

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2)).toUpperCase();
}

function Frame({
  account,
  upgradeNotice,
  siteBar,
  goingRef,
  children,
}: {
  account: { id: string; name: string };
  upgradeNotice: UpgradeSummary | null;
  siteBar: ReactNode;
  goingRef: RefObject<Going>;
  children: ReactNode;
}) {
  const { draft, leaveGuardRef, overview, refreshOverview, rereading, siteBar: storedBar } = useAdmin();
  // Under the site bar, the sidebar is the admin's pages alone; it keeps its
  // own field only when the site bar has none.
  const inSite = siteBar !== null && siteBar !== undefined;
  const field = !(inSite && storedBar.searchField);
  // A labelled region rather than a second banner (#669).
  const SlimBar = inSite ? "section" : "header";
  const pathname = usePathname();
  const current = adminPageAt(pathname);

  // A page with an in-place editor open gets a say before a link takes the
  // admin away from it (#585): it saves what is pending first, and asks
  // before dropping what can't be saved. Asked here, once, for every link in
  // the frame and the page alike. Holding the click is enough: a Next link
  // leaves a click alone once its default is prevented.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const guard = leaveGuardRef.current;
      if (!guard || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      // Another site, or a new tab, unloads or keeps this page: the browser's
      // own "leave site?" covers the first. A link within this page (a card's
      // anchor) goes nowhere.
      if (to.origin !== window.location.origin) return;
      if (to.pathname === window.location.pathname && to.search === window.location.search) return;
      if (!guard(to.pathname + to.search + to.hash)) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [leaveGuardRef]);

  const title = draft.settings.title.trim() || "CtrlCenter";
  const who = account.name || account.id;

  // A move between pages is a moment something may have been fixed: the
  // counts are re-read then, as well as every minute.
  const readFor = useRef(pathname);
  useEffect(() => {
    if (readFor.current === pathname) return;
    readFor.current = pathname;
    refreshOverview();
  }, [pathname, refreshOverview]);

  // "Jump to a setting" (#591) lands on the card a setting is in: scrolled
  // to and marked for a moment, once the page it is on is up. Not on one
  // held while what's stored is read again: that one is about to go.
  const land = useCallback((card: string) => {
    // A checklist row comes once the page has read the checklist in, which
    // can be a while on a slow server: it's looked for by the clock, where
    // 180 frames ran out in 1.5 s on a 120 Hz screen.
    const until = performance.now() + LANDING_WAIT_MS;
    const attempt = () => {
      const el = document.getElementById(card);
      if (!el) {
        if (performance.now() < until) requestAnimationFrame(attempt);
        return;
      }
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
      // No further than it takes to show the card: one already on screen
      // stays where it is, under the page's heading. One taller than the
      // window shows from its top, and so does a heading, which stands for
      // the list under it (Apps' own, #1101).
      let mine = true;
      const show = () => {
        if (!mine || !el.isConnected) return;
        const fits = el.tagName !== "H2" && el.getBoundingClientRect().height <= window.innerHeight - 96;
        el.scrollIntoView({ block: fits ? "nearest" : "start", behavior: still ? "auto" : "smooth" });
      };
      show();
      // The page may still be filling in (a card above reading its list),
      // which moves the card after the first look: it is shown again as the
      // page settles, unless the admin has taken the scrolling over.
      const settle = [300, 700, 1200].map((ms) => window.setTimeout(show, ms));
      const taken = () => {
        mine = false;
      };
      const signs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
      // From the next turn: the Enter that chose this is still on its way
      // up the page.
      window.setTimeout(() => {
        for (const type of signs) window.addEventListener(type, taken, { once: true, passive: true });
      }, 0);
      // The keyboard goes with it, so Tab carries on into the card's fields
      // and not back through the sidebar.
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.setAttribute("data-jump-landed", "");
      window.setTimeout(() => {
        el.removeAttribute("data-jump-landed");
        settle.forEach((t) => window.clearTimeout(t));
        for (const type of signs) window.removeEventListener(type, taken);
      }, 2000);
    };
    attempt();
  }, []);
  // A page followed from the list (#794): the keyboard goes to its heading,
  // where the page starts, as Skip to content takes it to the page. Left on
  // the link, the next Tab went on down the list, and Apps' New app was
  // some 37 presses away. Once the page is up; for the page that's already
  // open, once the narrow screen's menu has given the keyboard back to its
  // button as it closes. The heading draws no ring, as the page doesn't
  // after Skip to content (globals.css): the next Tab goes on from it. A
  // move by any other route forgets it.
  const headingFocus = useCallback(() => {
    const heading = document.querySelector<HTMLElement>("#main-content h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, []);
  const onFollow = useCallback(
    (href: string) => {
      if (href === pathname && !rereading) requestAnimationFrame(headingFocus);
      else goingRef.current.heading = { path: href, from: href === pathname ? null : pathname };
    },
    [pathname, headingFocus, rereading, goingRef]
  );
  const jumpTo = useCallback(
    (href: string, card?: string) => {
      // A page found by the search, or gone to from the site's menu, as one
      // followed from the list (#1400): the first Tab went to the search.
      // Not one opened on something (?edit=), which takes the keyboard.
      if (!card) {
        if (!href.includes("?")) onFollow(href);
        return;
      }
      if (href === window.location.pathname && !rereading) land(card);
      else goingRef.current.card = { path: href, card };
    },
    [land, rereading, goingRef, onFollow]
  );
  const onJump = useCallback((target: JumpTarget) => jumpTo(target.href, target.card), [jumpTo]);
  useEffect(() => {
    const want = goingRef.current.heading;
    // Not left yet: this is the frame put up anew.
    if (rereading || !want || want.from === pathname) return;
    goingRef.current.heading = null;
    if (want.path === pathname) headingFocus();
  }, [pathname, headingFocus, rereading, goingRef]);
  useEffect(() => {
    const due = goingRef.current.card;
    if (rereading || !due || due.path !== pathname) return;
    goingRef.current.card = null;
    land(due.card);
  }, [pathname, land, rereading, goingRef]);
  // A setting the site search found from outside the admin names its card
  // in the address (#669), and the Overview's item for a checklist row its
  // row (#960): looked for on each page the frame arrives at, as a link
  // from the Overview stays in the frame.
  useEffect(() => {
    let card: string;
    try {
      card = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      // Not a card's, and not even an escape ("#50%"): it threw, and took
      // the admin down with it.
      return;
    }
    if (landsOn(card)) land(card);
  }, [land, pathname]);
  // The site search goes through the frame (#669): the page's leave guard
  // is asked, as for a link, and a setting's card is landed on.
  const navigate = useCallback<SiteNavigate>(
    (href, card) => {
      const to = new URL(href, window.location.href);
      const guard = leaveGuardRef.current;
      const away = to.pathname !== window.location.pathname || to.search !== window.location.search;
      if (away && guard && !guard(to.pathname + to.search)) return false;
      if (openAgain(href)) return false;
      jumpTo(card ? to.pathname : to.pathname + to.search + to.hash, card);
      return true;
    },
    [leaveGuardRef, jumpTo]
  );

  // The menu on a narrow screen, and the account menu in the sidebar. Each
  // closes on Escape and on a press outside it; following a link closes it
  // too, and so does the page changing by any other route.
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // The menu was opened by "/": the keyboard goes to its field.
  const [jumpOnOpen, setJumpOnOpen] = useState(false);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setNavOpen(false);
    setJumpOnOpen(false);
    setAccountOpen(false);
  }
  const closeNav = () => {
    setNavOpen(false);
    setJumpOnOpen(false);
  };
  const accountRef = useRef<HTMLDivElement>(null);
  const jumpRef = useRef<HTMLInputElement>(null);
  const menuJumpRef = useRef<HTMLInputElement>(null);
  // "/" puts the keyboard in the field, from anywhere that isn't typing: the
  // sidebar's, or on a narrow screen the menu's, opened for it.
  useEffect(() => {
    // Under the site bar, "/" is its search's.
    if (!field) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
      // A dialog over the page has the keyboard to itself.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      const field = jumpRef.current;
      if (field && field.offsetParent !== null) {
        field.focus();
        return;
      }
      setJumpOnOpen(true);
      setNavOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [field]);
  useEffect(() => {
    if (!navOpen || !jumpOnOpen) return;
    menuJumpRef.current?.focus();
  }, [navOpen, jumpOnOpen]);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  // The menu on a narrow screen holds the focus while it's open, from its
  // first page, and gives it back to its button when it closes (#940): Tab
  // walked out into the page behind it. Not its field, whose keyboard would
  // cover the list on a phone; "/" goes there.
  const navRef = useFocusTrap<HTMLElement>(navOpen);
  useEffect(() => {
    if (!navOpen || jumpOnOpen) return;
    navRef.current?.querySelector<HTMLElement>("a[href]")?.focus();
  }, [navOpen, jumpOnOpen, navRef]);
  // A press anywhere outside it closes it, the bottom bar's tabs among
  // them, which sit above its dimmed backdrop: Menu opened its sheet over
  // this one, and both stayed open (#940).
  useEffect(() => {
    if (!navOpen) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Node;
      if (navRef.current?.contains(at) || menuButtonRef.current?.contains(at)) return;
      setNavOpen(false);
      setJumpOnOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [navOpen, navRef]);
  useEffect(() => {
    if (!navOpen && !accountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Back to the button that opened it, or the focus would be left on a
      // link that is no longer there.
      (navOpen ? menuButtonRef : accountButtonRef).current?.focus();
      setNavOpen(false);
      setJumpOnOpen(false);
      setAccountOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [navOpen, accountOpen]);

  // Empty on the server and during hydration, the browser's own list after
  // mount: see the NO_ZONES/getBrowserZones comment in ./settings/zones.
  const zones = useSyncExternalStore(subscribeZonesNever, getBrowserZones, () => NO_ZONES);

  return (
    <>
      {inSite && (
        <StoredSiteBarContext.Provider value={storedBar}>
          <SiteNavigateContext.Provider value={navigate}>{siteBar}</SiteNavigateContext.Provider>
        </StoredSiteBarContext.Provider>
      )}
      <div className="mx-auto flex min-h-screen w-full max-w-8xl flex-col md:flex-row md:items-start md:gap-4 md:px-4 md:pt-6 min-[900px]:gap-6 min-[900px]:px-6">
        {/* Shared zone suggestions for every `list="settings-tz"` input (the
            default time zone, the world clocks), here so no one page owns it. */}
        <datalist id="settings-tz">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>

        {/* Narrow screens: a bar with the menu button, in the page's own solid
            colour so nothing shows through it as the page scrolls beneath. */}
        <SlimBar data-admin-bar aria-label={inSite ? "Admin pages" : undefined} className="sticky top-0 z-30 flex items-center gap-2 border-b border-fg/10 bg-[var(--background)] px-3 py-2 md:hidden">
          <button
            ref={menuButtonRef}
            type="button"
            aria-label={navOpen ? "Close admin pages" : "Admin pages"}
            aria-expanded={navOpen}
            aria-controls="admin-menu"
            onClick={() => (navOpen ? closeNav() : setNavOpen(true))}
            className={buttonClasses("ghost", "icon")}
          >
            <Glyph d={navOpen ? "M18 6L6 18 M6 6l12 12" : "M4 6h16 M4 12h16 M4 18h16"} className="h-5 w-5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-90">
            {title} <span className="font-normal text-ink-50">admin</span>
          </p>
          {navOpen && (
            // The menu itself is solid, over a light dim of the page: a
            // see-through panel over a dark overlay read as a dark smudge.
            <nav
              ref={navRef}
              id="admin-menu"
              aria-label="Admin"
              className="absolute top-full left-2 mt-1.5 flex max-h-[calc(100vh-5rem)] w-[min(20rem,calc(100vw-1rem))] flex-col gap-1 overflow-y-auto rounded-2xl border border-fg/10 bg-[var(--background)] p-2 shadow-lg"
            >
              <NavList current={current} overview={overview} roomy field={field} inputRef={menuJumpRef} onNavigate={closeNav} onFollow={onFollow} onJump={onJump} />
              {/* Under the site bar its menu, or the bottom bar's tabs, have these. */}
              {!inSite && (
                <div className="mt-1 flex flex-col gap-px border-t border-fg/10 pt-2">
                  <Link href="/" onClick={closeNav} className={itemClasses(false, true)}>
                    <Glyph d={HOME} />
                    View dashboard
                  </Link>
                  <AccountLinks roomy onNavigate={closeNav} />
                </div>
              )}
            </nav>
          )}
        </SlimBar>
        {navOpen && (
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            onClick={closeNav}
            // Dimmed as the bottom bar's sheet dims it, so what's behind
            // doesn't read as part of the menu (#940).
            className="fixed inset-0 z-20 cursor-default bg-black/40 md:hidden"
          />
        )}

        {/* Wide screens: the sidebar, which stays put while the page scrolls.
            It doesn't lift on hover the way a card does. */}
        <aside className="glass-card sticky top-6 hidden max-h-[calc(100vh-3rem)] w-60 shrink-0 flex-col gap-1 p-2.5 [--surface-lift:0px] md:flex">
          <div className="px-2.5 pt-1.5 pb-1">
            <p className="truncate text-sm font-semibold text-ink-90">{title}</p>
            <p className="text-xs text-ink-50">Admin</p>
          </div>
          <nav aria-label="Admin" className="flex min-h-0 flex-1 flex-col gap-1">
            <NavList current={current} overview={overview} field={field} inputRef={jumpRef} onFollow={onFollow} onJump={onJump} />
          </nav>
          {!inSite && (
            <div className="mt-1 flex flex-col gap-px border-t border-fg/10 pt-2">
              <Link href="/" className={itemClasses(false, false)}>
                <Glyph d={HOME} />
                View dashboard
              </Link>
              <div ref={accountRef} className="relative">
                <button
                  ref={accountButtonRef}
                  type="button"
                  aria-expanded={accountOpen}
                  aria-controls="admin-account-links"
                  onClick={() => setAccountOpen((o) => !o)}
                  className={`${itemClasses(accountOpen, false)} w-full text-left`}
                >
                  <span
                    aria-hidden
                    className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-fg/10 text-[10px] font-bold text-ink-90"
                  >
                    {initialsOf(who)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{who}</span>
                  <Glyph d="M6 15l6-6 6 6" className="h-3.5 w-3.5" />
                </button>
                {accountOpen && (
                  <div
                    id="admin-account-links"
                    className="absolute right-0 bottom-full left-0 mb-1 flex flex-col gap-px rounded-xl border border-fg/10 bg-[var(--background)] p-1 shadow-lg"
                  >
                    <AccountLinks onNavigate={() => setAccountOpen(false)} />
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>

        <main id="main-content" tabIndex={-1} inert={rereading} className="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-5 pb-24 sm:px-6 md:px-0 md:pt-1">
          {upgradeNotice && <UpgradeBanner notice={upgradeNotice} />}
          {children}
        </main>
      </div>
    </>
  );
}
