// What a Needs a look card lists of the integrations (#1230), built on the
// server so the page never receives a service's snapshot, only the finished
// lines: one an integration, as the Integrations page's Problems counts them.
// An admin's are by the deck's judgement (components/monitor/trouble.ts), of
// every integration. Anyone else's are of the integrations
// whose tile a board shows them (activeTiles, lib/nav.ts), or whose figures an
// app of theirs has (#1231), and say what that tile does, or that app's dot, so
// the card tells nobody anything new. The apps' lines come
// from the page's own status checks (components/widgets/AttentionWidget.tsx).
import { integrationPath, integrationSettings, problemAt } from "@/lib/admin-nav";
import { redWords, tileContent } from "@/components/monitor/glances";
import { amberCounts, amberWords, integrationTrouble, isPressing, worstFirst, worthALook } from "@/components/monitor/trouble";
import { channelItem, type OverviewFacts } from "../admin-overview";
import { troubleLine } from "../service-errors";
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { serviceState } from "../monitor-state";
import { activeTiles } from "../nav";
import type { Access } from "../permissions";
import type { SiteConfig } from "../config";
import type { AppItem, Integration } from "../schema";
import { SERVICE_META, guardedBy, integrationLabels } from "../services/ids";
import type { Viewing } from "../visibility";
import { ATTENTION_LISTED, type AttentionIntegrations, type AttentionLevel, type AttentionLine } from "./attention-shape";
import { cardFigures } from "./app-figures";
import { viewOf } from "./integration-tiles";

// The integrations a Needs a look card is about, for this viewer, and those
// they know of by an app's card alone. A member's card left out two whose dots
// were amber on their own board (#1230's try-out). `apps` are theirs.
export function attentionIntegrations(site: SiteConfig, viewer: Viewing | null, access: Access, apps: readonly AppItem[]): { integrations: Integration[]; byApp: ReadonlySet<string> } {
  const on = site.integrations.filter((i) => i.enabled);
  if (access.who === "admin") return { integrations: on, byApp: new Set() };
  const tiles = new Set(activeTiles(site, viewer, access).map((w) => w.integration));
  const byApp = new Set(
    apps.flatMap((a) => {
      const of = on.find((i) => i.id === a.integration);
      return of && !tiles.has(of.id) && cardFigures(a, of, access, site.settings.statusChecks).length > 0 ? [of.id] : [];
    })
  );
  return { integrations: on.filter((i) => tiles.has(i.id) || byApp.has(i.id)), byApp };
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
  { access, now, timeZone, byApp, channels = [] }: { access: Access; now: number; timeZone?: string; byApp?: ReadonlySet<string>; channels?: OverviewFacts["channels"] }
): Pick<AttentionIntegrations, "lines" | "beyond" | "of"> {
  const read = entries.filter((e) => !["disabled", "unconfigured"].includes(serviceState(e)));
  const found = access.who === "admin" ? [...channelLines(channels, now), ...adminLines(read, now)] : read.flatMap((e) => othersLine(e, byApp?.has(e.id) ?? false, access, now, timeZone) ?? []);
  const lines = LEVELS.flatMap((level) => found.filter((l) => l.level === level));
  return { lines: lines.slice(0, ATTENTION_LISTED), beyond: Math.max(0, lines.length - ATTENTION_LISTED), of: read.length };
}

// An alert channel whose alerts don't get through, as the Overview has it: with
// one, "nothing needs a look" could be all that anyone is told (#1490).
const channelLines = (channels: NonNullable<OverviewFacts["channels"]>, now: number): AttentionLine[] =>
  channels.flatMap((ch) => {
    const item = channelItem(ch, now, true);
    return item ? [{ level: item.level === "bad" ? "down" : "warn", name: item.title, says: item.detail, alerts: true, ...(item.href ? { href: item.href } : {}) } satisfies AttentionLine] : [];
  });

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
    ...(isStale(e) || serviceState(e) === "unreachable" ? { out: true as const } : {}),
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
        ...(isPressing(t) ? { pressing: true as const } : {}),
      })),
  ];
}

const isStale = (e: MonitorEntry) => serviceState(e) === "stale";

// Where an admin puts it right, as the Overview has it: its settings when it
// can't be read, its page when it says what's wrong, and its card on the
// Integrations page when it's a lighter one, which has none.
function whereOf(e: MonitorEntry): string {
  if (isStale(e) || serviceState(e) === "unreachable") return integrationSettings(e.id);
  return SERVICE_META[e.type].lite ? problemAt(e.id) : integrationPath(e.id);
}

// Everyone else's of one integration, in their tile's words. One they know of by
// an app's dot says as little as that does (figuresFrom, app-figures.ts): the
// admin chose which figures go on the card.
function othersLine(e: MonitorEntry, byApp: boolean, access: Access, now: number, timeZone?: string): AttentionLine | null {
  const view = viewOf(access);
  const tile = tileContent(e, now, view, timeZone);
  const line = (level: AttentionLevel, says: string): AttentionLine => ({ level, name: e.label, says });
  if (tile.state === "unreachable") return { ...line("down", tile.lines[0]), out: true };
  if (tile.alert) return line("down", byApp ? "Something needs fixing" : redWords(tile));
  // A tile whose last reading is kept has a dot for it, and says no more:
  // what it would say with none.
  if (tile.state === "stale") return { ...line("stale", tileContent({ ...e, data: null } as MonitorEntry, now, view).lines[0]), out: true };
  // What's worth a look takes Health in their set (#1183), as on the tile.
  return access.can.has("health") && worthALook(e, now) ? line("warn", byApp ? (amberCounts(e, now) ?? "Worth a look") : amberWords(e, now)) : null;
}
