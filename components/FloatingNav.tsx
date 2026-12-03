"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useEditMode } from "./EditMode";
import type { NavPages } from "@/lib/nav";
import Icon from "./Icon";
import { signOut } from "@/lib/sign-out";

// The floating corner control: the site's whole navigation, reachable from
// anywhere without touching the header. It opens on the menu's four groups,
// each labelled, in the order the page strip (PageNav) lists the same links:
// the boards, the pages, help and settings, and what is yours (your account,
// signing in or out, and an admin's portal, Integrations and Edit layout).
// Which pages and admin links appear is decided server-side (see navPages);
// Help and Settings always appear, and the current page is marked rather
// than left out. On a phone the menu spans the screen above the button, two
// groups to a row. Closes on outside click or Escape.

type Glyph = "board" | "weather" | "status" | "calendar" | "help" | "settings" | "account" | "admin" | "integrations" | "edit" | "signIn" | "signOut";

// One stroke icon per kind of link, drawn like the rest of the app's icons.
const GLYPHS: Record<Glyph, string> = {
  board: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  weather: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  status: "M3 12h4l3-8 4 16 3-8h4",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  admin: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
  integrations: "M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5",
  edit: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4",
  signIn: "M10 17l5-5-5-5M15 12H3M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5",
  signOut: "M14 17l5-5-5-5M19 12H8M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5",
};

function Glyph({ kind }: { kind: Glyph }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPHS[kind]} />
    </svg>
  );
}

// A row's look: its icon in a small tile, then its name. The current page
// is marked, and the rows are 40px tall, 44 on a phone.
const ROW =
  "flex min-h-10 items-center gap-3 rounded-lg px-2.5 text-sm transition-colors max-sm:min-h-11";
const ROW_IDLE = `${ROW} text-ink-75 hover:bg-fg/10 hover:text-fg`;
const ROW_CURRENT = `${ROW} bg-fg/10 font-semibold text-fg`;
const TILE = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-fg/[0.07] text-ink-70";

type Item =
  | { kind: "link"; key: string; href: string; label: string; glyph: Glyph; icon?: string }
  | { kind: "button"; key: string; label: string; glyph: Glyph; onClick: () => void };

export default function FloatingNav({ boards, weather, status, calendar, member, visitor, admin }: NavPages) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  // Present only on the home page (the provider lives there); everywhere else
  // the context defaults to a non-admin, so the edit item never shows.
  const { isAdmin, editing, setEditing } = useEditMode();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const link = (href: string, label: string, glyph: Glyph, icon?: string): Item => ({ kind: "link", key: href, href, label, glyph, icon });
  const button = (key: string, label: string, glyph: Glyph, onClick: () => void): Item => ({ kind: "button", key, label, glyph, onClick });
  const present = (items: (Item | null)[]): Item[] => items.filter((i): i is Item => i !== null);
  const groups = [
    // With one board it is the Dashboard, listed with the pages.
    { id: "boards", label: "Boards", items: boards.length > 1 ? boards.map((b) => link(b.href, b.name, "board", b.icon)) : [] },
    {
      id: "pages",
      label: "Pages",
      items: present([
        boards.length > 1 ? null : link("/", "Dashboard", "board"),
        weather ? link("/weather", "Weather", "weather") : null,
        status ? link("/status", "Status", "status") : null,
        calendar ? link("/calendar", "Calendar", "calendar") : null,
      ]),
    },
    // A visitor's own settings sit with Help; an account's are You (#638).
    {
      id: "help",
      label: visitor ? "Help and settings" : "Help",
      items: present([link("/help", "Help", "help"), visitor ? link("/you", "Settings", "settings") : null]),
    },
    {
      id: "you",
      label: admin ? "Admin" : "You",
      items: present([
        // Every signed-in account's own page (#423, #638): its look,
        // preferences and dashboard, its password, second factor, passkeys,
        // sessions and tokens. An admin's too: passkeys and tokens live
        // nowhere else it could find them (#572).
        visitor ? null : link("/you", "You", "account"),
        // A visitor's way in (#450), back to this page afterwards.
        visitor ? { ...link(`/login?next=${encodeURIComponent(pathname)}`, "Sign in", "signIn"), key: "/login" } : null,
        // Both admin links live under /admin and are offered to an admin
        // alone: anyone else would only be sent to sign in, or back here.
        admin ? link("/admin", "Admin portal", "admin") : null,
        admin ? link("/admin/integrations", "Integrations", "integrations") : null,
        isAdmin && !editing
          ? button("edit", "Edit layout", "edit", () => {
              setEditing(true);
              close();
            })
          : null,
        // A member's way out (#423): admins sign out from the portal.
        member
          ? button("signOut", "Sign out", "signOut", async () => {
              close();
              await signOut();
            })
          : null,
      ]),
    },
  ].filter((g) => g.items.length > 0);

  return (
    // On a larger screen the site bar's menu takes its place (#640).
    <div ref={ref} className="fixed right-5 bottom-5 z-40 flex flex-col items-end md:hidden">
      {open && (
        <nav
          aria-label="Site menu"
          className="mb-2 flex max-h-[calc(100vh-6rem)] w-64 flex-col overflow-y-auto rounded-2xl border border-fg/10 bg-[var(--background)]/95 p-1.5 shadow-lg backdrop-blur-xl max-sm:fixed max-sm:inset-x-3 max-sm:bottom-20 max-sm:mb-0 max-sm:grid max-sm:w-auto max-sm:grid-cols-2 max-sm:gap-x-2"
        >
          {groups.map((g) => (
            <div
              key={g.id}
              role="group"
              aria-labelledby={`floating-nav-${g.id}`}
              className="flex flex-col gap-0.5 border-b border-fg/10 py-1.5 last:border-b-0 max-sm:border-b-0"
            >
              <p id={`floating-nav-${g.id}`} className="px-2.5 pt-0.5 pb-1 text-[11px] font-semibold tracking-[0.15em] text-ink-60 uppercase">
                {g.label}
              </p>
              {g.items.map((item) => {
                const face = (
                  <>
                    <span className={TILE}>
                      {item.kind === "link" && item.icon ? <Icon icon={item.icon} name={item.label} size={18} /> : <Glyph kind={item.glyph} />}
                    </span>
                    <span className="min-w-0 truncate">{item.label}</span>
                  </>
                );
                if (item.kind === "button") {
                  return (
                    <button key={item.key} type="button" onClick={item.onClick} className={`${ROW_IDLE} text-left`}>
                      {face}
                    </button>
                  );
                }
                const current = item.href === pathname;
                return current ? (
                  <span key={item.key} aria-current="page" className={ROW_CURRENT}>
                    {face}
                  </span>
                ) : (
                  <Link key={item.key} href={item.href} onClick={close} className={ROW_IDLE}>
                    {face}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      )}
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open navigation menu"}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className="flex h-12 w-12 items-center justify-center rounded-full border border-fg/10 bg-fg/5 text-ink-60 shadow-lg backdrop-blur-xl transition-colors hover:bg-fg/10 hover:text-fg"
      >
        {open ? (
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        )}
      </button>
    </div>
  );
}
