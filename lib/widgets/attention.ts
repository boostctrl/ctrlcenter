// What a Needs a look card lists of the integrations (#1230), built on the
// server so the page never receives a service's snapshot, only the finished
// lines: one an integration, as the Integrations page's Problems counts them.
// An admin's are by the deck's judgement (components/monitor/trouble.ts), of
// every integration. Anyone else's are of the integrations
// whose tile a board shows them (activeTiles, lib/nav.ts) and say what that
// tile does, so the card tells nobody anything new. The apps' lines come
// from the page's own status checks (components/widgets/AttentionWidget.tsx).
import { INTEGRATIONS_PATH, PROBLEMS_HREF, integrationPath } from "@/lib/admin-nav";
import { redWords, tileContent } from "@/components/monitor/glances";
import { amberWords, integrationTrouble, worstFirst, worthALook } from "@/components/monitor/trouble";
import { troubleLine } from "../service-errors";
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { serviceState } from "../monitor-state";
import { activeTiles } from "../nav";
import type { Access } from "../permissions";
import type { SiteConfig } from "../config";
import type { Integration } from "../schema";
import { SERVICE_META, guardedBy, integrationLabels } from "../services/ids";
import type { Viewing } from "../visibility";
import { ATTENTION_LISTED, type AttentionIntegrations, type AttentionLevel, type AttentionLine } from "./attention-shape";
import { viewOf } from "./integration-tiles";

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
  { access, now, timeZone }: { access: Access; now: number; timeZone?: string }
): Pick<AttentionIntegrations, "lines" | "beyond" | "of"> {
  const read = entries.filter((e) => !["disabled", "unconfigured"].includes(serviceState(e)));
  const found = access.who === "admin" ? adminLines(read, now) : read.flatMap((e) => othersLine(e, access, now, timeZone) ?? []);
  const lines = LEVELS.flatMap((level) => found.filter((l) => l.level === level));
  return { lines: lines.slice(0, ATTENTION_LISTED), beyond: Math.max(0, lines.length - ATTENTION_LISTED), of: read.length };
}

// The worst of each, in the deck's order, and how much more there is of it.
// What's amber behind something red counts, where the deck leaves it out: a
// leak that Home Assistant told of went unsaid behind an automation (#1230's
// try-out).
function adminLines(entries: MonitorEntry[], now: number): AttentionLine[] {
  const each = entries.flatMap((entry) => {
    const [first, ...rest] = worstFirst(integrationTrouble(entry, now));
    return first ? [{ ...first, entry, rest: rest.reduce((n, t) => n + (t.count ?? 1), 0) }] : [];
  });
  const line = (e: MonitorEntry, level: AttentionLevel, says: string, more: number): AttentionLine => ({
    level,
    name: e.label,
    says,
    ...(more > 0 ? { more } : {}),
    href: whereOf(e),
  });
  return [
    // One whose last reading is kept, amber or fine as of then: what's wrong
    // there may be old, and what's new goes unseen.
    ...entries.flatMap((e) => {
      const was = each.find((t) => t.entry === e);
      return isStale(e) && was?.tone !== "down" ? [line(e, "stale", troubleLine(e.error), was ? was.rest + (was.count ?? 1) : 0)] : [];
    }),
    ...worstFirst(each)
      .filter((t) => t.tone === "down" || !isStale(t.entry))
      .map((t) => ({
        ...line(t.entry, t.tone, t.message, t.rest + (isStale(t.entry) ? 1 : 0)),
        ...(t.tone === "down" && (t.kind === "guard" || t.kind === "alert" || t.pressing) ? { pressing: true as const } : {}),
      })),
  ];
}

const isStale = (e: MonitorEntry) => serviceState(e) === "stale";

// Where an admin puts it right, as the Overview has it: its settings when it
// can't be read, its page when it says what's wrong, and the list when it's a
// lighter one, which has none.
function whereOf(e: MonitorEntry): string {
  if (isStale(e) || serviceState(e) === "unreachable") return `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(e.id)}`;
  return SERVICE_META[e.type].lite ? PROBLEMS_HREF : integrationPath(e.id);
}

// Everyone else's of one integration, in their tile's words.
function othersLine(e: MonitorEntry, access: Access, now: number, timeZone?: string): AttentionLine | null {
  const view = viewOf(access);
  const tile = tileContent(e, now, view, timeZone);
  const line = (level: AttentionLevel, says: string): AttentionLine => ({ level, name: e.label, says });
  if (tile.state === "unreachable") return line("down", tile.lines[0]);
  if (tile.alert) return line("down", redWords(tile));
  // A tile whose last reading is kept has a dot for it, and says no more:
  // what it would say with none.
  if (tile.state === "stale") return line("stale", tileContent({ ...e, data: null } as MonitorEntry, now, view).lines[0]);
  // What's worth a look takes Health in their set (#1183), as on the tile.
  return access.can.has("health") && worthALook(e, now) ? line("warn", amberWords(e, now)) : null;
}
