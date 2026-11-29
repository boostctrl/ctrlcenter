"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ADMIN_NAV, adminPageAt, type AdminPage } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";
import { signOut } from "@/lib/sign-out";
import type { UpgradeSummary } from "@/lib/config/upgrade";
import { ToastProvider } from "./Toast";
import { ConfirmProvider } from "./Confirm";
import ReauthDialog from "./ReauthDialog";
import UpgradeBanner from "./UpgradeBanner";
import { AdminProvider, useAdmin, type AdminInitial } from "./AdminContext";
import { NO_ZONES, getBrowserZones, subscribeZonesNever } from "./settings/zones";

// The admin's frame (#584): one sidebar listing every page, in place of the
// site strip, the header buttons, the tabs and the Settings rail that used
// to stack on one page. Below 900px the sidebar gives way to a slim bar with
// a menu button, and the same list opens under it; it never stacks above the
// page, which would push every page's content a screen down.
//
// The frame also holds what the pages share (AdminProvider) and the one
// toast host, confirm dialog and "Confirm it's you" dialog they all use.
export default function AdminShell({
  initial,
  account,
  upgradeNotice = null,
  children,
}: {
  initial: AdminInitial;
  // Who is signed in, for the account menu.
  account: { id: string; name: string };
  // What the 2.x → 3.0 upgrade did, until the admin dismisses it (#306).
  upgradeNotice?: UpgradeSummary | null;
  children: ReactNode;
}) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AdminProvider initial={initial}>
          <Frame account={account} upgradeNotice={upgradeNotice}>
            {children}
          </Frame>
        </AdminProvider>
        {/* "Confirm it's you" for the sensitive saves (#366). */}
        <ReauthDialog />
      </ConfirmProvider>
    </ToastProvider>
  );
}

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

const itemClasses = (active: boolean, roomy: boolean) =>
  `flex items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors ${roomy ? "py-2.5" : "py-1.5"} ${
    active ? "bg-fg/10 font-medium text-fg" : "text-ink-70 hover:bg-fg/5 hover:text-fg"
  }`;

// The pages, grouped. `roomy` gives each a taller row for a finger, in the
// menu that opens on a narrow screen.
function NavList({ current, roomy = false, onNavigate }: { current: AdminPage | null; roomy?: boolean; onNavigate?: () => void }) {
  return (
    <>
      {ADMIN_NAV.map((group) => (
        <div key={group.title} className="flex flex-col gap-px">
          <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-ink-50 uppercase">{group.title}</p>
          {group.pages.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              aria-current={current?.id === p.id ? "page" : undefined}
              onClick={onNavigate}
              className={itemClasses(current?.id === p.id, roomy)}
            >
              <Glyph d={p.icon} />
              {p.label}
            </Link>
          ))}
        </div>
      ))}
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
        Your account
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

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2)).toUpperCase();
}

function Frame({
  account,
  upgradeNotice,
  children,
}: {
  account: { id: string; name: string };
  upgradeNotice: UpgradeSummary | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const current = adminPageAt(pathname);
  const { draft, leaveGuardRef } = useAdmin();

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

  // The menu on a narrow screen, and the account menu in the sidebar. Each
  // closes on Escape and on a press outside it; following a link closes it
  // too, and so does the page changing by any other route.
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setNavOpen(false);
    setAccountOpen(false);
  }
  const accountRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!navOpen && !accountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Back to the button that opened it, or the focus would be left on a
      // link that is no longer there.
      (navOpen ? menuButtonRef : accountButtonRef).current?.focus();
      setNavOpen(false);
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
    <div className="mx-auto flex min-h-screen w-full max-w-8xl flex-col min-[900px]:flex-row min-[900px]:items-start min-[900px]:gap-6 min-[900px]:px-6 min-[900px]:pt-6">
      {/* Shared zone suggestions for every `list="settings-tz"` input (the
          default time zone, the world clocks), here so no one page owns it. */}
      <datalist id="settings-tz">
        {zones.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>

      {/* Narrow screens: a bar with the menu button, in the page's own solid
          colour so nothing shows through it as the page scrolls beneath. */}
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-fg/10 bg-[var(--background)] px-3 py-2 min-[900px]:hidden">
        <button
          ref={menuButtonRef}
          type="button"
          aria-label={navOpen ? "Close menu" : "Menu"}
          aria-expanded={navOpen}
          aria-controls="admin-menu"
          onClick={() => setNavOpen((o) => !o)}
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
            id="admin-menu"
            aria-label="Admin"
            className="absolute top-full left-2 mt-1.5 flex max-h-[calc(100vh-5rem)] w-[min(20rem,calc(100vw-1rem))] flex-col gap-1 overflow-y-auto rounded-2xl border border-fg/10 bg-[var(--background)] p-2 shadow-lg"
          >
            <NavList current={current} roomy onNavigate={() => setNavOpen(false)} />
            <div className="mt-1 flex flex-col gap-px border-t border-fg/10 pt-2">
              <Link href="/" onClick={() => setNavOpen(false)} className={itemClasses(false, true)}>
                <Glyph d={HOME} />
                View dashboard
              </Link>
              <AccountLinks roomy onNavigate={() => setNavOpen(false)} />
            </div>
          </nav>
        )}
      </header>
      {navOpen && (
        <button
          type="button"
          aria-label="Close menu"
          tabIndex={-1}
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-20 cursor-default bg-black/10 min-[900px]:hidden"
        />
      )}

      {/* Wide screens: the sidebar, which stays put while the page scrolls.
          It doesn't lift on hover the way a card does. */}
      <aside className="glass-card sticky top-6 hidden max-h-[calc(100vh-3rem)] w-60 shrink-0 flex-col gap-1 overflow-y-auto p-2.5 [--surface-lift:0px] min-[900px]:flex">
        <div className="px-2.5 pt-1.5 pb-1">
          <p className="truncate text-sm font-semibold text-ink-90">{title}</p>
          <p className="text-xs text-ink-50">Admin</p>
        </div>
        <nav aria-label="Admin" className="flex flex-col gap-1">
          <NavList current={current} />
        </nav>
        <div className="mt-2 flex flex-col gap-px border-t border-fg/10 pt-2">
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
      </aside>

      <main id="main-content" className="flex min-w-0 flex-1 flex-col gap-6 px-4 pt-5 pb-24 sm:px-6 min-[900px]:px-0 min-[900px]:pt-1">
        {upgradeNotice && <UpgradeBanner notice={upgradeNotice} />}
        {children}
      </main>
    </div>
  );
}
