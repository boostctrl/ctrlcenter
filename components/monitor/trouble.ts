// What's wrong with one integration, as a sentence each (#743): the
// Integrations deck's list and the Overview read the same judgement, so the
// ring, the deck's verdict, its list and the Overview agree. The deck's
// ring is red where a tile's `alert` is; each red tile says why here.
//
// No "use client": the Overview gathers it on the server.
import type { MonitorEntry } from "@/lib/monitor";
import { serviceState } from "@/lib/monitor-state";
import { troubleLine } from "@/lib/service-errors";
import { guardVerdict } from "@/lib/vpn-guard";
import { tileContent } from "./glances";

// Why it's on the list, which orders it there: a tripped VPN guard first,
// then TrueNAS's own alerts, what can't be reached, a red tile's trouble,
// and errored torrents last.
export type TroubleKind = "guard" | "alert" | "offline" | "tile" | "errored";
export const TROUBLE_ORDER: TroubleKind[] = ["guard", "alert", "offline", "tile", "errored"];

// `down` is red (the deck's "Attention needed", the Overview's bad), `warn`
// amber.
export type Trouble = { kind: TroubleKind; tone: "down" | "warn"; message: string };

// The names an errored-torrent problem gives, past which it counts.
const ERRORED_NAMED = 2;

export function integrationTrouble(e: MonitorEntry, now: number | null): Trouble[] {
  const state = serviceState(e);
  if (state === "disabled" || state === "unconfigured") return [];
  // Out of reach, or refusing its key (#704): nothing else can be read.
  if (state === "unreachable") return [{ kind: "offline", tone: "down", message: troubleLine(e.error) }];
  if (!e.data) return [];
  const out: Trouble[] = [];
  // A VPN that is down, or torrents moving outside it (#205).
  if (e.type === "gluetun") {
    const v = guardVerdict(e.data);
    if (v.level === "bad") out.push({ kind: "guard", tone: "down", message: `${v.headline}. ${v.detail}` });
  }
  if (e.type === "truenas")
    for (const a of e.data.alerts) out.push({ kind: "alert", tone: a.level === "critical" ? "down" : "warn", message: a.message });
  // A client's errored torrents (#722): amber, the tile isn't red for them.
  if (e.type === "qbittorrent" && e.data.counts.errored > 0) {
    const count = e.data.counts.errored;
    const shown = e.data.errored.map((t) => t.name).slice(0, ERRORED_NAMED);
    const rest = count - shown.length;
    const list = rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(" and ");
    out.push({ kind: "errored", tone: "warn", message: count === 1 ? `A torrent errored: ${list}` : `${count} torrents errored: ${list}` });
  }
  // Whatever else turned its tile red, in its own words.
  const tile = tileContent(e, now, "admin");
  if (tile.alert && tile.trouble) out.push({ kind: "tile", tone: "down", message: tile.trouble });
  return out;
}
