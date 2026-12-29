// Board tiles for integrations (#301): the same tile the Monitor shows,
// built on the server so a board page never receives a service's snapshot,
// only the finished tile. Who sees it says who gets the tile at all: one
// left at "Admins only" reaches only an admin, one set to "Members"
// (#1165) anyone signed in, one set to "Everyone" a visitor too. Each gets
// it at their own level (the maintainer's ladder, #1178): a visitor the
// type's public view (counts and states, components/monitor/glances.ts),
// anyone signed in the members' view, an admin the Monitor's.
import { integrationPath } from "@/lib/admin-nav";
import type { InstanceOf, Integration } from "../schema";
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { guardedBy, integrationLabels, SERVICE_META } from "../services/ids";
import { tileContent, type TileContent, type TileView } from "@/components/monitor/glances";
import { amberCounts, worthALook } from "@/components/monitor/trouble";

export type IntegrationTile = TileContent & {
  // The integration's name, as the Monitor and admin call it.
  label: string;
  // Its Monitor detail page, for the admin only.
  href?: string;
  // Where href leads is the service itself, in a tab of its own: a
  // lighter integration's, which has no page here (#755), as its card's
  // Open does (#1169).
  newTab?: true;
};

// Who's looking, and whether they may receive a tile: lib/visibility's, so
// the navigation can ask it without loading the Monitor.
import type { Access } from "../permissions";
import { tileShownTo } from "../visibility";
export { tileShownTo };

// The view a viewer gets of any tile they may receive: theirs, whatever
// the tile is set to (#1178). Everyone, Members and Admins nest, each
// seeing at least what the one before does: a visitor counts and states,
// anyone signed in only very safe details besides (what's playing, how
// many problems), an admin everything. The members' view names no one, no
// server and no error.
// Which of those details they see is their permission set's to say (#1183):
// Members have both unless an admin changed it.
export const viewOf = ({ who, can }: Access): TileView => {
  if (who === "admin") return "admin";
  if (can.has("playing")) return can.has("health") ? "member" : "playing";
  return can.has("health") ? "health" : "public";
};

// Whether an integration's page is the service itself, in a tab of its own: a
// lighter one's, with a web page of its own (#1169). Only while it has an
// address to lead to: without one its page sends the admin to its settings,
// here (#1169's review).
export const opensService = (e: Pick<MonitorEntry, "id" | "type" | "configured">, integrations: readonly Integration[]): boolean =>
  Boolean(e.configured && SERVICE_META[e.type].lite && (!SERVICE_META[e.type].noWebUi || integrations.find((i) => i.id === e.id)?.openUrl));

// Whether a signed-out visitor may receive this widget at all.
export const shownToGuests = (w: InstanceOf<"integration">): boolean => w.visibility === "public";

// The integrations with these ids as the Monitor reads them, through its
// shared cache, so a board and the Monitor cost a service one fetch per
// window between them. Read-only: a board has no action controls, whatever
// the opt-in.
//
// The admin's Gluetun says what the client it guards is doing, which the
// Monitor reads beside it: read with it, now that each of a board's tiles is
// read alone (#1171's review). Not for anyone else, whose Gluetun says only
// whether the tunnel's up, and who isn't to have a service they don't get a
// tile of read for them.
export async function readEntries(ids: Iterable<string>, integrations: Integration[], isAdmin: boolean): Promise<MonitorEntry[]> {
  const wanted = new Set(ids);
  if (isAdmin) {
    for (const i of integrations) {
      const behind = wanted.has(i.id) ? guardedBy(i, integrations) : null;
      if (behind) wanted.add(behind.id);
    }
  }
  const targets = integrations.filter((i) => wanted.has(i.id));
  return targets.length > 0 ? getMonitorSnapshot(targets, false) : [];
}

export async function integrationTiles(
  widgets: InstanceOf<"integration">[],
  integrations: Integration[],
  { access, now, timeZone }: { access: Access; now: number; timeZone?: string }
): Promise<Record<string, IntegrationTile>> {
  const isAdmin = access.who === "admin";
  const visible = widgets.filter((w) => tileShownTo(w, access));
  const entries = await readEntries(visible.map((w) => w.integration), integrations, isAdmin);
  // Labels come from the whole list, so "Sonarr 2" reads the same here as on
  // the Monitor.
  const labels = integrationLabels(integrations);
  const out: Record<string, IntegrationTile> = {};
  for (const w of visible) {
    const entry = entries.find((e) => e.id === w.integration);
    if (!entry) continue;
    const view = viewOf(access);
    const health = isAdmin || access.can.has("health");
    const content = tileContent(entry, now, view, timeZone);
    // Turned off, or with no address yet, it's the admin's to see: anyone
    // else got a dashed "Off · Turned off" tile they could do nothing
    // with (#1169).
    if (view !== "admin" && (content.state === "disabled" || content.state === "unconfigured")) continue;
    // Amber as the admin's card is (#804), for anyone signed in, so a line
    // that something's wrong doesn't sit beside a green dot (#1165's
    // try-out). Not for a visitor, whose view says nothing worth a look
    // (#935, #1176).
    const warn = health && worthALook(entry, now);
    // For a member, with why by count first: their lines are mostly the
    // public's, which don't say (#1165's second try-out).
    const why = warn && !isAdmin ? amberCounts(entry, now) : null;
    out[w.id] = {
      ...content,
      ...(why ? { lines: [why, ...content.lines].slice(0, 3) } : {}),
      ...(warn ? { warn: true } : {}),
      label: labels[entry.id],
      ...(isAdmin ? { href: integrationPath(entry.id) } : {}),
      ...(isAdmin && opensService(entry, integrations) ? { newTab: true as const } : {}),
    };
  }
  return out;
}
