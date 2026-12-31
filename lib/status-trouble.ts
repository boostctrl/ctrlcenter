// What the integrations add to an admin's status line (#916): Uptime Kuma's
// monitor that's down or Scrutiny's failing drive, where the line said "All
// systems operational". Only what's broken: what's worth a look is the Needs a
// look card's and the Integrations page's to say. Decided on #1075: for a
// signed-in admin alone.
import { integrationTrouble } from "@/components/monitor/trouble";
import type { MonitorEntry } from "./monitor";
import { serviceState } from "./monitor-state";
import { COULDNT_CONNECT, noAnswer } from "./service-errors";
import type { StatusTrouble } from "./status";

// How long one that answered before goes unread before it counts: a refresh
// that failed once is no outage.
const OUT_MS = 5 * 60_000;

export function statusTrouble(entries: readonly MonitorEntry[], now: number): StatusTrouble | null {
  const wrong = entries.flatMap((e) => {
    // Not read yet, as just after a start: nothing's known of it.
    if (e.at === null) return [];
    const red = integrationTrouble(e, now).filter((t) => t.tone === "down");
    if (red.length === 0 && !(serviceState(e) === "stale" && now - (e.readAt ?? e.at) > OUT_MS)) return [];
    // One that was never read, as after a restart, is on the list as red. A
    // server that's off is nothing to fix in it, and its page says no answer; a
    // key it turned down, or its certificate, is.
    return [{ name: e.label, silent: red.every((t) => t.kind === "offline") && noAnswer(e.error ?? COULDNT_CONNECT) }];
  });
  if (wrong.length === 0) return null;
  const how = wrong.every((w) => w.silent) ? "silent" : wrong.some((w) => w.silent) ? "both" : "broken";
  return { count: wrong.length, ...(wrong.length === 1 ? { name: wrong[0].name } : {}), how };
}
