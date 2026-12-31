// What the integrations add to an admin's status line (#916): Uptime Kuma's
// monitor that's down or Scrutiny's failing drive, where the line said "All
// systems operational". Only what's broken: what's worth a look is the Needs a
// look card's and the Integrations page's to say. Decided on #1075: for a
// signed-in admin alone.
import { integrationTrouble } from "@/components/monitor/trouble";
import type { MonitorEntry } from "./monitor";
import { serviceState } from "./monitor-state";
import type { StatusTrouble } from "./status";

// How long one that answered before goes unread before it counts: a refresh
// that failed once is no outage.
const OUT_MS = 5 * 60_000;

export function statusTrouble(entries: readonly MonitorEntry[], now: number): StatusTrouble | null {
  const wrong = entries.flatMap((e) => {
    // Not read yet, as just after a start: nothing's known of it.
    if (e.at === null) return [];
    if (integrationTrouble(e, now).some((t) => t.tone === "down")) return [{ name: e.label, broken: true }];
    return serviceState(e) === "stale" && now - (e.readAt ?? e.at) > OUT_MS ? [{ name: e.label, broken: false }] : [];
  });
  if (wrong.length === 0) return null;
  return { count: wrong.length, ...(wrong.length === 1 ? { name: wrong[0].name } : {}), broken: wrong.some((w) => w.broken) };
}
