"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePolling } from "@/components/usePolling";
import { Glyph } from "./glyphs";
import { CURRENT, ITEM, ITEM_ICON } from "./styles";

// The bell (#635): how many of this account's notifications are new, while
// an admin has members' notifications on. Seeded by the page, then asked
// again each minute; the feed says when it has marked them read.
export const NOTIFICATIONS_READ = "ctrlcenter:notifications-read";
const POLL_MS = 60_000;

export function useUnread(initial: number | null): number | null {
  const [unread, setUnread] = useState(initial);
  // The bar stays mounted from page to page: a new page's count is newer.
  const [seed, setSeed] = useState(initial);
  if (initial !== seed) {
    setSeed(initial);
    setUnread(initial);
  }
  const on = initial !== null;
  const load = useCallback(async (signal: AbortSignal) => {
    const res = await fetch("/api/account/notifications", { signal });
    if (!res.ok) return;
    const body = (await res.json()) as { unread?: unknown };
    if (!signal.aborted && typeof body.unread === "number") setUnread(body.unread);
  }, []);
  usePolling(load, POLL_MS, { enabled: on, immediate: false });
  useEffect(() => {
    if (!on) return;
    const read = () => setUnread(0);
    window.addEventListener(NOTIFICATIONS_READ, read);
    return () => window.removeEventListener(NOTIFICATIONS_READ, read);
  }, [on]);
  return on ? unread : null;
}

// "3 new", for a screen reader and the menu's item.
export const unreadWords = (n: number) => `${n > 99 ? "99+" : n} new`;

// A little bell with the count, at the corner of what it sits on (the
// menu's avatar, the account tab's), so it adds nothing to the bar's width.
export function BellBadge({ unread }: { unread: number | null }) {
  if (!unread) return null;
  return (
    <span
      aria-hidden
      data-bell
      className="absolute -top-1.5 -right-2 inline-flex h-[18px] min-w-[18px] items-center justify-center gap-0.5 rounded-full bg-fg px-1 text-[10px] leading-none font-bold text-[var(--background)] shadow-sm ring-2 ring-[var(--background)]"
    >
      <Glyph name="bell" size={9} />
      {unread > 99 ? "99+" : unread}
    </span>
  );
}

// The feed (#635), with how many are new.
export function NotificationsItem({ unread, current }: { unread: number; current: boolean }) {
  return (
    <Link href="/notifications" aria-current={current ? "page" : undefined} className={`${ITEM} ${current ? CURRENT : ""}`}>
      <span className={ITEM_ICON}>
        <Glyph name="bell" />
      </span>
      <span className="flex-1">Notifications</span>
      {unread > 0 && (
        <span className="rounded-full bg-fg/[0.09] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-80">{unreadWords(unread)}</span>
      )}
    </Link>
  );
}
