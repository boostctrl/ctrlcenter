// What a Needs a look card lists of the integrations (#1230), built on the
// server so the page never receives a service's snapshot, only the finished
// lines. An admin's are the Integrations deck's own (components/monitor/
// trouble.ts), of every integration. Anyone else's are of the integrations
// whose tile a board shows them (activeTiles, lib/nav.ts) and say what that
// tile does, so the card tells nobody anything new. The apps' lines come
// from the page's own status checks (components/widgets/AttentionWidget.tsx).
import { integrationPath } from "@/lib/admin-nav";
import { redWords, tileContent } from "@/components/monitor/glances";
import { amberWords, snapshotTrouble, worstFirst, worthALook } from "@/components/monitor/trouble";
import { troubleLine } from "../service-errors";
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { serviceState } from "../monitor-state";
import { activeTiles } from "../nav";
import type { Access } from "../permissions";
import type { SiteConfig } from "../config";
import type { Integration } from "../schema";
import { guardedBy, integrationLabels } from "../services/ids";
import type { Viewing } from "../visibility";
import { ATTENTION_LISTED, type AttentionIntegrations, type AttentionLevel, type AttentionLine } from "./attention-shape";
import { opensService, viewOf } from "./integration-tiles";

// The integrations a Needs a look card is about, for this viewer.
export function attentionIntegrations(site: SiteConfig, viewer: Viewing | null, access: Access): Integration[] {
  const on = site.integrations.filter((i) => i.enabled);
  if (access.who === "admin") return on;
  const theirs = new Set(activeTiles(site, viewer, access).map((w) => w.integration));
  return on.filter((i) => theirs.has(i.id));
}

// One of them, through the Monitor's shared cache, as a board's tile is: with
// the client a Gluetun guards for the admin, whose line says what that does.
// A read that throws is of one that can't be reached: left out, it would
// count as fine.
export async function readForAttention(i: Integration, all: Integration[], access: Access): Promise<MonitorEntry> {
  const behind = access.who === "admin" ? guardedBy(i, all) : null;
  try {
    return (await getMonitorSnapshot(behind ? [i, behind] : [i], false, { all }))[0];
  } catch {
    return { id: i.id, type: i.type, label: integrationLabels(all)[i.id], configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: null, error: null, at: null } as MonitorEntry;
  }
}

const LEVELS: readonly AttentionLevel[] = ["down", "stale", "warn"];

export function attentionLines(
  entries: MonitorEntry[],
  { access, integrations, now, timeZone }: { access: Access; integrations: readonly Integration[]; now: number; timeZone?: string }
): Pick<AttentionIntegrations, "lines" | "beyond" | "of"> {
  const read = entries.filter((e) => !["disabled", "unconfigured"].includes(serviceState(e)));
  const found = access.who === "admin" ? adminLines(read, integrations, now) : read.flatMap((e) => othersLines(e, access, now, timeZone));
  const lines = LEVELS.flatMap((level) => found.filter((l) => l.level === level));
  return { lines: lines.slice(0, ATTENTION_LISTED), beyond: Math.max(0, lines.length - ATTENTION_LISTED), of: read.length };
}

function adminLines(entries: MonitorEntry[], integrations: readonly Integration[], now: number): AttentionLine[] {
  const line = (e: MonitorEntry, level: AttentionLevel, says: string): AttentionLine => ({
    level,
    name: e.label,
    says,
    href: integrationPath(e.id),
    ...(opensService(e, integrations) ? { newTab: true as const } : {}),
  });
  return [
    ...worstFirst(snapshotTrouble(entries, now)).map((t) => line(t.entry, t.tone, t.message)),
    // What the deck counts as stale: what's wrong there may be old, and
    // what's new goes unseen.
    ...entries.filter((e) => serviceState(e) === "stale").map((e) => line(e, "stale", troubleLine(e.error))),
  ];
}

// Everyone else's of one integration, in their tile's words.
function othersLines(e: MonitorEntry, access: Access, now: number, timeZone?: string): AttentionLine[] {
  const view = viewOf(access);
  const tile = tileContent(e, now, view, timeZone);
  const line = (level: AttentionLevel, says: string): AttentionLine => ({ level, name: e.label, says });
  if (tile.state === "unreachable") return [line("down", tile.lines[0])];
  // A tile whose last reading is kept has a dot for it, and says no more:
  // what it would say with none.
  const stale = tile.state === "stale" ? [line("stale", tileContent({ ...e, data: null } as MonitorEntry, now, view).lines[0])] : [];
  if (tile.alert) return [line("down", redWords(tile)), ...stale];
  // What's worth a look takes Health in their set (#1183), as on the tile.
  return access.can.has("health") && worthALook(e, now) ? [...stale, line("warn", amberWords(e, now))] : stale;
}
