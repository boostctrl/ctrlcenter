"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { formatInZone, normalizeIntlSpaces, withZone } from "@/lib/datetime";
import type { FeedEntry, FeedKind } from "@/lib/member-notifications";
import { useLocalePrefs } from "./PrefsProvider";
import { NOTIFICATIONS_READ } from "./site-bar/Bell";
import { useMounted } from "./monitor/kit/time";

// The feed the bell opens (#635): newest first, what came since it was last
// opened marked New. Opening it marks them read; Clear empties it.
const KIND: Record<FeedKind, { label: string; dot: string }> = {
  down: { label: "Down", dot: "bg-status-down" },
  up: { label: "Back up", dot: "bg-status-up" },
  maintenance: { label: "Maintenance", dot: "bg-status-warning" },
  announcement: { label: "Announcement", dot: "bg-[var(--accent-from)]" },
};

const CHOOSE = "/account?section=notifications";

export default function NotificationsFeed({ feed: initial, readAt, following }: { feed: FeedEntry[]; readAt: number; following: number }) {
  // Named where the reader's zone isn't the site's (#747).
  const { timezone, zoneTag } = useLocalePrefs();
  const [feed, setFeed] = useState(initial);
  // Times are the reader's, so they wait for the browser.
  const mounted = useMounted();
  const [error, setError] = useState("");

  // Seen: mark them read once the page is up, and tell the bell.
  useEffect(() => {
    if (!initial.some((e) => e.at > readAt)) return;
    void fetch("/api/account/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ read: true }),
    }).then((res) => {
      if (res.ok) window.dispatchEvent(new Event(NOTIFICATIONS_READ));
    });
  }, [initial, readAt]);

  async function clear() {
    setError("");
    const res = await fetch("/api/account/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => null);
    if (!res?.ok) return setError("Couldn't clear them just now. Try again.");
    setFeed([]);
    window.dispatchEvent(new Event(NOTIFICATIONS_READ));
  }

  const when = (at: number) =>
    mounted
      ? withZone(
          normalizeIntlSpaces(formatInZone(new Date(at), timezone, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })),
          zoneTag
        )
      : "";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Notifications</h1>
          <p className="mt-1 text-sm text-ink-60">
            The apps you follow going down and coming back, and the site&apos;s maintenance and announcements. Kept for 30 days.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={CHOOSE} className={buttonClasses("ghost", "sm")}>
            Choose what you&apos;re told
          </Link>
          {feed.length > 0 && (
            <button type="button" onClick={() => void clear()} className={buttonClasses("ghost", "sm")}>
              Clear all
            </button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
      {feed.length === 0 ? (
        <div className="glass-card flex flex-col items-center gap-3 px-6 py-14 text-center [--surface-lift:0px]">
          <h2 className="text-lg font-semibold">Nothing yet</h2>
          <p className="max-w-md text-sm text-ink-60">
            {following === 0
              ? "You don't follow any apps yet. Pick the ones you rely on, and when one goes down or comes back, it shows here."
              : "When an app you follow goes down or comes back, or the site has maintenance or an announcement, it shows here."}
          </p>
          {following === 0 && (
            <Link href={CHOOSE} className={buttonClasses("primary", "sm")}>
              Pick apps to follow
            </Link>
          )}
        </div>
      ) : (
        <ul className="glass-card divide-y divide-fg/[0.07] [--surface-lift:0px]">
          {feed.map((e) => {
            const k = KIND[e.kind];
            const fresh = e.at > readAt;
            return (
              <li key={e.id} className="flex items-start gap-3 px-5 py-3.5">
                <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${k.dot}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-[0.95rem] font-medium text-fg">
                    <span className="sr-only">{k.label}: </span>
                    {e.title}
                  </p>
                  {e.detail && <p className="mt-0.5 text-sm whitespace-pre-line text-ink-60">{e.detail}</p>}
                  {e.until !== undefined && mounted && <p className="mt-0.5 text-sm text-ink-60">Until {when(e.until)}</p>}
                  <p className="mt-1 text-xs text-ink-50">
                    {k.label}
                    {mounted && ` · ${when(e.at)}`}
                  </p>
                </div>
                {fresh && (
                  <span className="shrink-0 rounded-full bg-fg/[0.09] px-2 py-0.5 text-[11px] font-semibold text-ink-80">New</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
