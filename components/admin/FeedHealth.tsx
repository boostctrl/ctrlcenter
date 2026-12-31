"use client";

import { useEffect, useState } from "react";
import type { FeedHealth } from "@/lib/feed";

// Passive per-feed diagnostics for the admin RSS section: what the home
// page's own fetches last saw for each URL ("OK · 12 entries · 3 min ago" /
// "HTTP 500 · 2 h ago"). Complements FeedTest, which probes fresh on demand —
// this answers "which of my feeds broke, and when?" without a click. The map
// only covers URLs the server has actually fetched, so a just-added row shows
// nothing until the home page loads it.

export function useFeedHealth(
  enabled: boolean
): Record<string, FeedHealth> | null {
  const [health, setHealth] = useState<Record<string, FeedHealth> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch("/api/feed/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.health) setHealth(data.health);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return health;
}

function agoLabel(at: number): string {
  const mins = Math.round((Date.now() - at) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

// The sites that give this server no story after story, for a card that has its
// stories' articles fetched (#1437).
export function SitesAway({ health }: { health?: FeedHealth }) {
  const [first, ...rest] = health?.away ?? [];
  if (!first) return null;
  const who = rest.length === 0 ? `${first} doesn't` : `${rest.length === 1 ? `${first} and ${rest[0]}` : `${first} and ${rest.length} other sites`} don't`;
  return (
    <span className="text-xs text-ink-60 [overflow-wrap:anywhere]">
      {who} give CtrlCenter {rest.length === 0 ? "its" : "their"} articles, so {rest.length === 0 ? "its" : "their"} stories open there.
    </span>
  );
}

export function FeedHealthBadge({ health }: { health?: FeedHealth }) {
  if (!health) return null;
  return health.ok ? (
    <span className="text-xs text-ink-45">
      OK · {health.count ?? 0} entr{health.count === 1 ? "y" : "ies"} ·{" "}
      {agoLabel(health.at)}
    </span>
  ) : (
    <span className="text-xs text-status-down/90">
      {health.error} · {agoLabel(health.at)}
    </span>
  );
}
