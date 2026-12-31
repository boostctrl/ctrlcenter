// What's wrong with one integration, as a sentence each (#743): the
// Integrations deck's list and the Overview read the same judgement, so the
// ring, the deck's verdict, its list and the Overview agree. The deck's
// ring is red where a tile's `alert` is; each red tile says why here.
//
// No "use client": the Overview gathers it on the server.
import type { MonitorEntry } from "@/lib/monitor";
import type { DetailResult } from "@/lib/monitor-detail";
import { serviceState } from "@/lib/monitor-state";
import { troubleLine } from "@/lib/service-errors";
import { guardVerdict, portTrouble } from "@/lib/vpn-guard";
import { arrHealthLine, tileContent } from "./glances";
import { LITE_IDS, type LiteServiceId } from "@/lib/services/catalog";
import { SERVICE_META } from "@/lib/services/ids";
import { namedRule } from "@/lib/services/catalog/schema";
import { proxmoxBackupsUnsure, proxmoxNoBackup, proxmoxPartsNotRead } from "@/lib/services/proxmox-health";
import { haProblemList } from "@/lib/services/homeassistant-health";
import { crashedVms, unraidPartsNotRead } from "@/lib/services/unraid-health";

// Why it's on the list, which orders it there: a tripped VPN guard first,
// then a service's own alerts (TrueNAS's, the notifications Unraid raised
// at warning or alert that are still unread, Home Assistant's
// notifications), what can't be reached, a red
// tile's trouble or a repair Home Assistant has in red, an *arr's warnings
// that stop downloads, and errored torrents and stuck downloads last.
export type TroubleKind = "guard" | "alert" | "offline" | "tile" | "health" | "errored";
export const TROUBLE_ORDER: TroubleKind[] = ["guard", "alert", "offline", "tile", "health", "errored"];

// An *arr health warning that means nothing can be fetched (#804): an
// indexer or a download client unavailable, a root folder missing. Amber,
// worth a look; the routine ones (an update, a branch) stay off the alarms,
// as #491 chose.
const STOPS_DOWNLOADS = [
  /indexers?\b.*\bunavailable/i,
  /no indexers? (are )?(available|enabled)/i,
  /download clients?\b.*\bunavailable/i,
  /no download clients? (is |are )?(available|enabled)/i,
  /root folder.*\b(missing|unavailable|does not exist|doesn't exist)/i,
  /missing root folder/i,
];
export const stopsDownloads = (message: string): boolean => STOPS_DOWNLOADS.some((r) => r.test(message));

// `down` is red (the deck's "Attention needed", the Overview's bad), `warn`
// amber.
// `count`: how many it stands for, where one line says several ("2 more
// unread alerts in Unraid"); one when unset. `word`: what an alert is
// called where it isn't an alert (Home Assistant's repairs and
// notifications, #651). `pressing`: a lighter integration's that can't wait
// (its rule's `pressing`), a failing drive or a critical alert.
export type Trouble = { kind: TroubleKind; tone: "down" | "warn"; message: string; count?: number; word?: "repair" | "notification"; pressing?: true };

// An entry of a lighter integration, whose snapshot is the engine's.
const LITE = new Set<string>(LITE_IDS);
const isLite = (e: MonitorEntry): e is Extract<MonitorEntry, { type: LiteServiceId }> => LITE.has(e.type);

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
    // Known in an admin's reading alone (lib/monitor.ts's `ports`).
    const port = portTrouble(e.data);
    if (port) out.push({ kind: "health", tone: "warn", message: port.says });
  }
  if (e.type === "truenas")
    for (const a of e.data.alerts) out.push({ kind: "alert", tone: a.level === "critical" ? "down" : "warn", message: a.message });
  if (e.type === "unraid") {
    const { unread, notices } = e.data.notifications;
    for (const n of notices) out.push({ kind: "alert", tone: n.level === "alert" ? "down" : "warn", message: n.message });
    // Those counted, but further back than the latest it read: said by count.
    const alerts = unread.alert - notices.filter((n) => n.level === "alert").length;
    const warnings = unread.warning - notices.filter((n) => n.level === "warning").length;
    if (alerts > 0) out.push({ kind: "alert", tone: "down", message: `${alerts} more unread alert${alerts === 1 ? "" : "s"} in Unraid`, count: alerts });
    if (warnings > 0) out.push({ kind: "alert", tone: "warn", message: `${warnings} more unread warning${warnings === 1 ? "" : "s"} in Unraid`, count: warnings });
  }
  // Home Assistant's repairs (#651), red where it calls them an error or
  // critical, and the notifications it shows, amber: each as it titles it,
  // and those past the ones listed by count. Then its amber problems: an
  // integration that keeps retrying, safe mode. Its red ones turn its tile
  // red, below.
  if (e.type === "homeassistant") {
    const d = e.data;
    for (const r of d.repairs) out.push({ kind: "alert", tone: r.severity === "warning" ? "warn" : "down", message: r.title, word: "repair" });
    const red = d.repairCounts.red - d.repairs.filter((r) => r.severity !== "warning").length;
    const amber = d.repairCounts.amber - d.repairs.filter((r) => r.severity === "warning").length;
    if (red > 0) out.push({ kind: "alert", tone: "down", message: `${red} more repair${red === 1 ? "" : "s"} in Home Assistant`, count: red, word: "repair" });
    if (amber > 0) out.push({ kind: "alert", tone: "warn", message: `${amber} more repair${amber === 1 ? "" : "s"} in Home Assistant`, count: amber, word: "repair" });
    for (const n of d.notifications) out.push({ kind: "alert", tone: "warn", message: n.title, word: "notification" });
    const notices = d.notificationCount - d.notifications.length;
    if (notices > 0) out.push({ kind: "alert", tone: "warn", message: `${notices} more notification${notices === 1 ? "" : "s"} in Home Assistant`, count: notices, word: "notification" });
    // Its amber problems, a part the WebSocket API didn't give among them:
    // unread, a repair at error or an integration that failed would go
    // unseen, so that's worth a look, with what to change.
    for (const p of haProblemList(d)) if (p.tone === "warn") out.push({ kind: "health", tone: "warn", message: p.says });
  }
  // A client's errored torrents (#722): amber, the tile isn't red for them.
  if (e.type === "qbittorrent" && e.data.counts.errored > 0) {
    const count = e.data.counts.errored;
    const shown = e.data.errored.map((t) => t.name).slice(0, ERRORED_NAMED);
    const rest = count - shown.length;
    const list = rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(" and ");
    out.push({ kind: "errored", tone: "warn", message: count === 1 ? `A torrent errored: ${list}` : `${count} torrents errored: ${list}` });
  }
  if (e.type === "sonarr" || e.type === "radarr")
    for (const h of e.data.health)
      if (h.type === "warning" && stopsDownloads(h.message)) out.push({ kind: "health", tone: "warn", message: h.message });
  // A download that failed or can't be imported (#1475), named as an errored
  // torrent is. Amber: it waits for someone, and nothing else stops for it.
  if ((e.type === "sonarr" || e.type === "radarr") && e.data.downloads && e.data.downloads.stuck.length > 0) {
    const { stuck } = e.data.downloads;
    const names = stuck.map((d) => d.name).slice(0, ERRORED_NAMED);
    const rest = stuck.length - names.length;
    const list = rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(" and ");
    out.push({ kind: "errored", tone: "warn", message: stuck.length === 1 ? `A download is stuck: ${list}` : `${stuck.length} downloads are stuck: ${list}` });
  }
  // A part not read (#1138): Unraid's, TrueNAS's alerts, an *arr's health.
  // Amber, as nothing is known to be wrong, but what's wrong there would go
  // unseen, where the card and the page read green. TrueNAS's apps don't
  // count: an older one has none to list.
  if (e.type === "unraid") for (const p of unraidPartsNotRead(e.data)) out.push({ kind: "health", tone: "warn", message: p.says });
  if (e.type === "truenas" && e.data.unread?.includes("alerts"))
    out.push({ kind: "health", tone: "warn", message: "TrueNAS didn't send its alerts this time, so a new one goes unseen until it does" });
  if ((e.type === "sonarr" || e.type === "radarr") && e.data.unread?.includes("health"))
    out.push({ kind: "health", tone: "warn", message: `${SERVICE_META[e.type].label} didn't send its health checks this time, so a problem goes unseen until it does` });
  // A Proxmox VE part the token can't read, or that didn't answer, and a
  // node whose backups of the day weren't all read, none of those read
  // failed (#651): amber, as nothing is known to be wrong, but what's wrong
  // there would go unseen.
  if (e.type === "proxmox") {
    for (const p of proxmoxPartsNotRead(e.data)) out.push({ kind: "health", tone: "warn", message: p.says });
    for (const says of [proxmoxBackupsUnsure(e.data), proxmoxNoBackup(e.data)]) if (says) out.push({ kind: "health", tone: "warn", message: says });
  }
  // A lighter integration's amber rules (#1131's try-out): downloads
  // paused, a provider resting. Its red ones turn its tile red, below. Only
  // an admin reads these, so they say which ones (#1160).
  if (isLite(e)) for (const t of e.data.trouble) if (t.warn) out.push({ kind: "health", tone: "warn", message: namedRule(t) });
  // Whatever else turned its tile red, in its own words.
  const tile = tileContent(e, now, "admin");
  if (tile.alert && tile.trouble) {
    const pressing = isLite(e) && e.data.trouble.some((t) => t.pressing);
    out.push({ kind: "tile", tone: "down", message: tile.trouble, ...(pressing ? { pressing } : {}) });
  }
  return out;
}

// The worst first: red before amber, as only the first few show, then by
// kind, each kind in the integrations' order. A failing drive or a critical
// alert goes with a NAS's own alerts, ahead of what can't be reached: they
// were in "and 14 more" (#1136). A board's Needs a look card is in this order
// too (#1230), whose try-out found an automation that wouldn't start above a
// server that was down: a red repair comes after those.
const orderedAs = (t: Trouble): TroubleKind => (t.pressing ? "alert" : t.word === "repair" && t.tone === "down" ? "tile" : t.kind);
// Red, and ahead of what's down or can't be reached.
export const isPressing = (t: Trouble): boolean => t.tone === "down" && TROUBLE_ORDER.indexOf(orderedAs(t)) < TROUBLE_ORDER.indexOf("offline");
export function worstFirst<T extends Trouble>(found: readonly T[]): T[] {
  const red = (t: Trouble) => (t.tone === "down" ? 0 : 1);
  const rank = (t: Trouble) => TROUBLE_ORDER.indexOf(orderedAs(t));
  return [...found].sort((a, b) => red(a) - red(b) || rank(a) - rank(b));
}

// The same judgement for an integration's own page (#936), whose status
// read "Live" in green while its Health card warned that nothing could be
// fetched: red, amber, or neither. A page's detail is its snapshot and
// more, except qBittorrent's, which lists its torrents rather than naming
// the errored ones; they're named from the list.
export function detailLevel(result: DetailResult, now: number | null): "down" | "warn" | null {
  if (result.data === null) return null;
  // A VM that crashed (#1138), by the page's own list of them, which may be
  // older than the rest.
  if (result.service === "unraid" && crashedVms(result.data).length > 0) return "down";
  const data =
    result.service === "qbittorrent"
      ? {
          ...result.data,
          errored: result.data.torrents.filter((t) => t.state === "error").map(({ hash, name }) => ({ hash, name })),
          stalled: result.data.torrents.filter((t) => t.state === "stalled").map(({ hash, name }) => ({ hash, name })),
          external: null,
        }
      : result.data;
  const entry = {
    id: result.id,
    type: result.service,
    label: result.label,
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: result.actionsAllowed,
    data,
    error: result.error,
    at: null,
  } as MonitorEntry;
  const trouble = integrationTrouble(entry, now);
  // Or an alert of its own that's on would say so (#1443).
  const standing = result.standing ?? [];
  return trouble.some((t) => t.tone === "down") || standing.some((s) => !s.warn) ? "down" : trouble.length + standing.length > 0 || result.vpnPort ? "warn" : null;
}

// Amber, worth a look (#804): an integration whose every trouble is amber,
// none of it red. Its dot and the deck's ring go amber, the Integrations
// page's Problems filter shows it, and a board tile of it for signed-in
// people does the same.
export function worthALook(e: MonitorEntry, now: number | null): boolean {
  const trouble = integrationTrouble(e, now);
  return trouble.length > 0 && trouble.every((t) => t.tone === "warn");
}

// What makes it worth a look, counted and never named, for a members' tile
// (#1165's try-out: qBittorrent's turned amber over "5 seeding · 1 paused"):
// "2 errored torrents", "1 repair · 2 notifications". Null where the tile's
// own lines say it already, a lighter one's and Sonarr's or Radarr's.
export function amberCounts(e: MonitorEntry, now: number | null): string | null {
  if (isLite(e) || e.type === "sonarr" || e.type === "radarr") return null;
  const counts = new Map<string, number>();
  for (const t of integrationTrouble(e, now)) {
    if (t.tone !== "warn") continue;
    const [noun, n] =
      t.kind === "errored" && e.type === "qbittorrent" && e.data
        ? ["errored torrent", e.data.counts.errored]
        : [t.word ?? (t.kind === "alert" ? "alert" : "problem"), t.count ?? 1];
    counts.set(noun, (counts.get(noun) ?? 0) + n);
  }
  if (counts.size === 0) return null;
  return [...counts].map(([noun, n]) => `${n} ${noun}${n === 1 ? "" : "s"}`).join(" · ");
}

// The same in words wherever it's amber, for a line with no tile beside it
// (#1230): where the tile's own lines say it, what they say. Names nothing,
// as above.
export function amberWords(e: MonitorEntry, now: number | null): string {
  const counts = amberCounts(e, now);
  if (counts) return counts;
  if (isLite(e) && e.data) {
    const [first, ...more] = e.data.trouble.filter((t) => t.warn).map((t) => t.text);
    if (first) return more.length > 0 ? `${first}, and ${more.length} more` : first;
  }
  return ((e.type === "sonarr" || e.type === "radarr") && e.data && arrHealthLine(e.data)[0]) || "Needs a look";
}
