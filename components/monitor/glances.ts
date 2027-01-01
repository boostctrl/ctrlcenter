// The instrument content each service shows as a complication on the Monitor
// face (#208, #223, #226). One extractor per service turns the same snapshot
// the detail page renders into a compact tile: a headline center token + caption
// and one to three readout lines, plus a *purposeful* visual — a ring gauge where
// a real proportion exists, an upcoming bar strip or a breakdown bar where it
// doesn't. No tile shows a decorative ring around a bare count. The face stays
// glanceable; the full depth is one click away on /admin/monitor/[id].

import { formatCount } from "./kit/format";
import { devicesDown } from "@/lib/services/unifi-devices";
import { PLAYING_IDS, credentialWord, isLiteType, type ServiceId } from "@/lib/services/ids";
import type { LiteSnapshot, ServiceSnapshotMap } from "@/lib/services/registry";
import { LITE_IDS, type LiteServiceId } from "@/lib/services/catalog";
import { NAMED, listNames, lowerFirst, namedRule } from "@/lib/services/catalog/schema";
import type { MonitorEntry } from "@/lib/monitor";
import { serviceState, type ServiceState } from "@/lib/monitor-state";
import { sinceLabel } from "./state";
import { formatBytes, formatEta, formatSpeed, formatUnraidUse } from "@/lib/format";
import { guardVerdict, portReaches, portsForwarded } from "@/lib/vpn-guard";
import { sayError, serviceTrouble, TIMED_OUT } from "@/lib/service-errors";
import { daysBetween, localZone, weekdayBefore } from "@/lib/datetime";
import { METHOD_LABELS, streamMethodOf, type StreamMethod } from "@/lib/stream-method";
import { OPERATION_NAMES, UNRAID_FULL, arraySetUp, arrayStateWords, crashedIssue, unraidPartsNotRead, unraidProblemList, unraidTrouble } from "@/lib/services/unraid-health";
import { clusterUse, proxmoxBackupsUnsure, proxmoxNoBackup, proxmoxPartsNotRead, proxmoxProblemList, proxmoxTrouble } from "@/lib/services/proxmox-health";
import { containersTrouble, containersWrong } from "./container-words";
import { HELD_CARD, counted, grouped, haLead, haTrouble } from "@/lib/services/homeassistant-health";

// A service's tile visual — chosen so it always means something:
//   spark    — a line sparkline over a per-unit series (AdGuard query volume,
//              a lighter integration's headline over a day, #1441), and
//              `said`, what it's of
//   days     — a 7-day activity strip, normalized, each day's initial under
//              its bar (Sonarr/Radarr recent grabs); `days` are "Mon", "Tue"
//   segments — a stacked breakdown bar (Seerr pending/processing/available,
//              and the rest, so its parts come to its total, #1355);
//              `said`, the part whose count is the tile's headline
export type GlanceVisual =
  | { kind: "spark"; values: number[]; said: string }
  | { kind: "days"; values: number[]; days: string[] }
  | { kind: "segments"; parts: { value: number; tone: SegmentTone }[]; said?: SegmentTone };

export type SegmentTone = "pending" | "processing" | "available" | "declined" | "failed" | "closed";

// Every one of Seerr's requests by where it is, for its bar and the key under
// it. One that failed is something to see to and one declined isn't, so an
// admin has them apart; anyone else has both as closed, and not what became
// of them.
export function seerrParts(d: Pick<ServiceSnapshotMap["seerr"], "pending" | "processing" | "available" | "declined" | "totalRequests">, admin: boolean): { value: number; tone: SegmentTone }[] {
  const rest = Math.max(0, d.totalRequests - d.pending - d.processing - d.available);
  const declined = Math.min(rest, d.declined);
  return [
    { value: d.pending, tone: "pending" },
    { value: d.processing, tone: "processing" },
    { value: d.available, tone: "available" },
    ...(admin
      ? ([
          { value: declined, tone: "declined" },
          { value: rest - declined, tone: "failed" },
        ] as const)
      : ([{ value: rest, tone: "closed" }] as const)),
  ];
}

// A service's glance:
//   center  — the headline token (the ring center, or the badge number)
//   caption — the tiny label under it ("blocked", "upcoming", "clients")
//   ring    — 0..1 gauge fill for services with a natural proportion; omitted →
//             a plain number badge (a count service shows its visual instead)
//   alert   — tint the gauge/number danger (near-full capacity, WAN down, …)
//   trouble — what made `alert` red, as a sentence for the Integrations
//             deck's list and the Overview (#743), where the tile's lines
//             are 34 characters; unset where those name it another way (a
//             tripped VPN guard, TrueNAS's own alerts, an offline service)
//   calm    — an alert whose headline isn't the trouble, so it isn't
//             drawn red (a lighter integration's "7 up", #755)
//   arc     — what the ring's arc is the share of, where the headline isn't
//             it: a line of its own after the others, keyed to the arc's
//             color (#1173: three streams' ring said nothing of its arc)
//   lines   — 1–3 readout lines beside the headline, a member's media tile
//             up to four; the first is the headline
//   counts  — what the headline counts, for a view that draws it large
//             beside one line (the kiosk's ambient view, #883): "Grabbed or
//             imported" under "20 this week", "15 wifi · 5 wired" under "20
//             clients"
//   wrong   — what turned the public tile red, of its own lines, for that
//             same view, which has room for one of them (#1138: "5 guests
//             running" with "5 problems" in grey)
//   outages — of what's wrong, what can't keep until morning (a power cut,
//             #1419), with no name in it, for a wall screen to say under its
//             clock
//   low     — a ring that's low (a battery's), not drawn as a full one is
//   unsure  — the service doesn't say what the headline is, so nothing here is
//             known to be well: no green dot
//   visual  — the purposeful bottom visual, when the service has one
export type Glance = {
  center: string;
  caption: string;
  ring?: number;
  alert?: boolean;
  calm?: boolean;
  trouble?: string;
  arc?: string;
  lines: string[];
  counts?: string;
  wrong?: string;
  outages?: string[];
  low?: boolean;
  unsure?: boolean;
  visual?: GlanceVisual;
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// "A container is" / "3 containers are", to start a trouble sentence.
const some = (n: number, one: string, many: string, is: string, are: string) => (n === 1 ? `A ${one} ${is}` : `${n} ${many} ${are}`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// A media server's lines under the top stream's title (#986): whose it is
// and how it plays (Direct Play, Direct Stream or Transcode, as its page
// says), then how many of all the streams are transcoding, so a transcode
// isn't pinned on the top stream's viewer: the ring's arc, when there are
// any. A long name is cut, never the words after it.
type Stream = { user: string; playback?: "direct" | "transcode"; method?: StreamMethod };
function streamLines(d: { streamCount: number; transcodeCount: number; unsaid?: number }, top: Stream | undefined, extra: string | null = null): { lines: string[]; arc?: string } {
  let own: string | null = null;
  if (top) {
    const method = streamMethodOf(top);
    // Nothing on how it plays, when its server didn't say (#1495).
    const how = method ? METHOD_LABELS[method] : "";
    const room = how ? 34 - how.length - 3 : 34;
    const name = top.user.length > room ? `${top.user.slice(0, Math.max(1, room - 1))}…` : top.user;
    own = [name, how].filter(Boolean).join(" · ");
  }
  const all = [d.streamCount > 1 || !top ? (d.transcodeCount > 0 ? `${d.transcodeCount} of ${d.streamCount} transcoding` : !d.unsaid && "None transcoding") : null, extra].filter(Boolean).join(" · ");
  const lines = [own, all].filter((l): l is string => Boolean(l)).map(line);
  // One stream, transcoding: how it plays is the arc's line.
  return d.transcodeCount === 0 ? { lines } : d.streamCount > 1 || !top ? { lines: own ? [own] : [], arc: line(all) } : { lines: extra ? [extra] : [], arc: own ?? undefined };
}

const DAY = 86_400_000;

// A relative "ago" label for a past event — "today", "2d ago" — by the
// viewer's days, as its page has it (#1398: just after midnight, an hour and a
// half before read "today"). Null when the
// time is missing, or before the client has mounted (`now` is null on the server
// render and first paint, so the string can't mismatch on hydration).
function agoLabel(at: number | null, now: number | null, timeZone: string = localZone()): string | null {
  if (at == null || now == null) return null;
  const days = daysBetween(at, now, timeZone);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return `${Math.round(days / 7)}w ago`;
}

// Trim to a clean line, kept short so the readout column never has to wrap.
const line = (s: string): string => (s.length > 34 ? `${s.slice(0, 33)}…` : s);

// A torrent client's ring: the torrents moving data, of them all, which is
// what qBittorrent calls active (#1398: seeders sending nothing were counted).
const activeRing = ({ active, total }: ServiceSnapshotMap["qbittorrent"]["counts"]): { ring: number; arc?: string } => ({
  ring: active / total,
  ...(active > 0 ? { arc: `${active} of ${total} active` } : {}),
});

// UniFi's devices: down past the number allowed offline (#723), else online,
// with the ones allowed offline said beside them.
function unifiDevicesLine(devices: ServiceSnapshotMap["unifi"]["devices"]): string {
  if (devicesDown(devices)) return `${plural(devices.disconnected, "device")} down`;
  const online = `${plural(devices.online, "device")} online`;
  return devices.disconnected > 0 ? `${online} · ${devices.disconnected} offline` : online;
}

// Its lines, the clients on wifi and wired keyed to the ring's arc, which is
// the share on wifi (#1173).
function unifiLines(d: ServiceSnapshotMap["unifi"], wan: string): { lines: string[]; arc?: string } {
  const clients = `${d.clients.wireless} wifi · ${d.clients.wired} wired`;
  const lines = [wan, unifiDevicesLine(d.devices)];
  return d.clients.wireless > 0 ? { lines, arc: clients } : { lines: [clients, ...lines] };
}

// Each red tile's trouble in a sentence (#743).
function npmTrouble(d: ServiceSnapshotMap["npm"]): string | undefined {
  const parts = [
    d.expired > 0 ? some(d.expired, "certificate", "certificates", "has", "have") + " expired" : null,
    d.offline > 0 ? some(d.offline, "proxy host", "proxy hosts", "is", "are") + " offline" : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? parts.map((x, i) => (i ? lower(x) : x)).join(", and ") : undefined;
}
function unifiTrouble(d: ServiceSnapshotMap["unifi"]): string | undefined {
  const parts = [
    d.internet.up ? null : "The internet is down",
    devicesDown(d.devices) ? some(d.devices.disconnected, "device", "devices", "is", "are") + " down" : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? parts.map((x, i) => (i ? lower(x) : x)).join(", and ") : undefined;
}
// The fullest pool past 90%, by name.
function truenasFull(pools: ServiceSnapshotMap["truenas"]["pools"]): string | undefined {
  const full = [...pools].sort((a, b) => (b.usedRatio ?? 0) - (a.usedRatio ?? 0))[0];
  if (!full || (full.usedRatio ?? 0) < 0.9) return undefined;
  return `Pool ${full.name} is ${Math.round((full.usedRatio ?? 0) * 100)}% full`;
}
// The first of several problems, and how many it stands for: "Disk 2 is
// disabled, and 2 more problems". Problems, as "1 target is down (and 1 more)"
// read as a second target (#1116's try-out).
// What the first already counts is counted with them, and the full stop it may
// end with goes.
export const withRest = (first: string, rest: number): string => {
  if (rest <= 0) return first;
  const [, said, counted] = /^(.*?)(?:, and (\d+) more problems?)?$/s.exec(first)!;
  return `${said.replace(/[.\s]+$/, "")}, and ${plural(rest + Number(counted ?? 0), "more problem")}`;
};
// An *arr's health errors, the first as it says it.
function arrTrouble(d: ServiceSnapshotMap["sonarr"]): string | undefined {
  const errors = d.health.filter((h) => h.type === "error");
  if (errors.length === 0) return undefined;
  return withRest(errors[0].message, errors.length - 1);
}

// Each extractor takes its snapshot slice and `now` (for relative dates and the
// upcoming strip). Most ignore `now`; only the *arr tiles need it.
export const GLANCES: {
  [K in ServiceId]: (data: ServiceSnapshotMap[K], now: number | null, timeZone?: string) => Glance;
} = {
  qbittorrent: (d) => {
    const { total, downloading, seeding, paused, errored, stalled } = d.counts;
    if (total === 0)
      return { center: "0", caption: "torrents", lines: ["No torrents"] };
    const speeds = `↓ ${formatSpeed(d.downSpeed)}  ↑ ${formatSpeed(d.upSpeed)}`;
    // The snapshot's torrents are active-first, so the first downloading one is
    // the headline transfer — a "now downloading" line with its progress/ETA.
    const top = d.torrents.find((t) => t.state === "downloading");
    // Stalled downloads aren't downloading (#722), but are still waiting,
    // and that is said while others download too: in place of the
    // headline's progress, which its page still shows.
    const waiting = [stalled > 0 ? `${stalled} stalled` : null, errored > 0 ? `${errored} errored` : null].filter(Boolean);
    const lines = [speeds];
    if (top) {
      lines.push(line(top.name));
      lines.push(
        waiting.length
          ? waiting.join(" · ")
          : `${Math.round(top.progress * 100)}%${top.eta != null ? ` · ${formatEta(top.eta)}` : ""}`
      );
    } else {
      lines.push(`${seeding} seeding · ${paused} paused`);
      if (waiting.length) lines.push(waiting.join(" · "));
    }
    return {
      center: String(downloading > 0 ? downloading : total),
      caption: downloading > 0 ? "downloading" : "torrents",
      ...activeRing(d.counts),
      lines,
    };
  },
  sonarr: (d, now, tz) => arrGlance(d, now, tz),
  radarr: (d, now, tz) => arrGlance(d, now, tz),
  seerr: (d) => {
    const parts = seerrParts(d, true);
    // Requests waiting for approval are the ones to act on, so they lead
    // when there are any (#868): "3 waiting", with the first of them. With
    // auto-approve there usually aren't, and the useful read is what's
    // being handled now and what was most recently requested.
    // The snapshot holds only the newest few requests, so the ones waiting
    // may not be among them: then it's said what they wait for, rather than
    // naming another request ("Oppenheimer · available") under "3 waiting".
    const waiting = d.pending > 0;
    const active = waiting
      ? d.requests.find((r) => r.status === "pending")
      : (d.requests.find((r) => r.status === "processing") ?? d.requests[0]);
    return {
      center: String(waiting ? d.pending : d.processing),
      // "processing" is Seerr's own term — the request is approved and being
      // handled, which may still be searching, not necessarily downloading yet.
      caption: waiting ? "waiting" : "processing",
      lines: [
        ...(active
          ? [line(active.title), line(`${active.requester} · ${active.status}`)]
          : waiting
            ? ["For approval in Seerr"]
            : ["No recent requests", `${d.totalRequests} total`]),
      ],
      visual: { kind: "segments", parts, said: waiting ? "pending" : "processing" },
    };
  },
  tautulli: (d) => {
    if (d.streamCount === 0)
      return { center: "0", caption: "streams", lines: ["Nothing playing"] };
    const top = d.sessions[0];
    const bandwidth =
      d.totalBandwidthKbps && d.totalBandwidthKbps > 0
        ? // In Mbps, as its page and Tautulli itself have it (#1398).
          `${(d.totalBandwidthKbps / 1000).toFixed(d.totalBandwidthKbps >= 10_000 ? 0 : 1)} Mbps`
        : null;
    const { lines, arc } = streamLines(d, top, bandwidth);
    return {
      center: String(d.streamCount),
      caption: d.streamCount === 1 ? "stream" : "streams",
      // The share of streams that are transcoding — the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      lines: [
        // Cut by the tile's width alone, with the whole in its tooltip
        // (#1170, #1178's try-out: "A Series With A Rather Long Name …").
        top ? top.title : `${plural(d.streamCount, "stream")} active`,
        // Three lines at most: the bandwidth joins the count when there is one.
        ...lines,
      ].filter(Boolean),
      arc,
    };
  },
  npm: (d, now) => {
    const days = d.soonest && now !== null ? Math.max(0, Math.floor((d.soonest.expiresAt - now) / DAY)) : null;
    return {
      center: String(d.enabled),
      caption: "proxy hosts",
      // The headline counts the hosts that are on, never the trouble (#1136).
      ...(d.expired > 0 || d.offline > 0 ? { alert: true, calm: true } : {}),
      trouble: npmTrouble(d),
      lines: [
        d.expired > 0
          ? `${plural(d.expired, "certificate")} expired`
          : d.expiring > 0
            ? `${plural(d.expiring, "certificate")} expiring`
            : days !== null
              ? `Next certificate ends in ${days}d`
              : d.certificates === 0
                ? "No certificates"
                : "Certificates valid",
        ...(d.offline > 0 ? [`${plural(d.offline, "host")} offline`] : []),
        ...(d.enabled < d.hosts ? [`${d.hosts - d.enabled} turned off`] : []),
      ],
    };
  },
  jellyfin: (d) => {
    if (d.streamCount === 0)
      return { center: "0", caption: "streams", lines: ["Nothing playing", ...(d.version ? [`Jellyfin ${d.version}`] : [])] };
    const top = d.sessions[0];
    const { lines, arc } = streamLines(d, top);
    return {
      center: String(d.streamCount),
      caption: d.streamCount === 1 ? "stream" : "streams",
      // The share of streams that are transcoding: the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      lines: [
        // Cut by the tile's width alone, with the whole in its tooltip
        // (#1170, #1178's try-out: "A Series With A Rather Long Name …").
        top ? top.title : `${plural(d.streamCount, "stream")} active`,
        ...lines,
      ].filter(Boolean),
      arc,
    };
  },
  plex: (d) => {
    if (d.streamCount === 0)
      return { center: "0", caption: "streams", lines: ["Nothing playing", ...(d.version ? [`Plex ${d.version}`] : [])] };
    const top = d.sessions[0];
    const { lines, arc } = streamLines(d, top);
    return {
      center: String(d.streamCount),
      caption: d.streamCount === 1 ? "stream" : "streams",
      // The share of streams that are transcoding: the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      lines: [
        // Cut by the tile's width alone, with the whole in its tooltip
        // (#1170, #1178's try-out: "A Series With A Rather Long Name …").
        top ? top.title : `${plural(d.streamCount, "stream")} active`,
        ...lines,
      ].filter(Boolean),
      arc,
    };
  },
  adguard: (d) => ({
    center: `${(d.blockedRatio * 100).toFixed(0)}%`,
    caption: "blocked",
    ring: d.blockedRatio,
    alert: !d.protectionEnabled,
    trouble: d.protectionEnabled ? undefined : "Protection is off, so nothing is being blocked",
    lines: [
      d.protectionEnabled ? `${formatCount(d.totalQueries)} queries` : "⚠ Protection off",
      ...(d.avgProcessingMs != null
        ? [`${d.avgProcessingMs.toFixed(0)} ms avg`]
        : d.topBlocked[0]
          ? [line(d.topBlocked[0].domain)]
          : []),
    ],
    visual: d.series.length > 1 ? { kind: "spark", values: d.series, said: `Queries${d.windowLabel ? `, ${d.windowLabel}` : ""}` } : undefined,
  }),
  unifi: (d) => {
    const { total, wireless } = d.clients;
    const wan = d.internet.up
      ? `${d.internet.isp ?? "Online"}${d.internet.latencyMs != null ? ` · ${d.internet.latencyMs} ms` : ""}`
      : "Internet down";
    return {
      center: String(total),
      caption: "clients",
      ring: total > 0 ? wireless / total : undefined,
      alert: !d.internet.up || devicesDown(d.devices),
      // Its ring is the clients on wifi: red, those looked like the trouble.
      calm: d.internet.up,
      trouble: unifiTrouble(d),
      counts: `${wireless} wifi · ${d.clients.wired} wired`,
      ...unifiLines(d, line(wan)),
    };
  },
  gluetun: (d) => {
    const v = guardVerdict(d);
    const up = d.tunnel === "running";
    const client = d.guarding;
    const ports = portsForwarded(d);
    return {
      center: v.level === "bad" ? "!" : "VPN",
      caption: !up ? "tunnel down" : v.exposed ? "exposed" : "tunnel up",
      // A whole ring, in the danger colour when the guard is broken: there
      // is no proportion to show, only whether it holds.
      ring: 1,
      alert: v.level === "bad",
      lines: [
        up ? line(d.publicIp ? `${d.publicIp}${d.location ? ` · ${d.location}` : ""}` : "Connected") : "VPN is down",
        ...(client
          ? [
              line(
                v.unguarded
                  ? `⚠ ${client.label} is moving data`
                  : v.exposed
                    ? `⚠ ${client.label} isn't behind it`
                    : `${client.label}: ${client.transferring ? "moving data" : client.active > 0 ? `${plural(client.active, "torrent")} running` : "idle"}`
              ),
            ]
          : []),
        ...(!up || ports.length === 0
          ? []
          : client && portReaches(d) === false
            ? [line(`${client.label} isn't on ${ports.length === 1 ? `port ${ports[0]}` : "its port"}`)]
            : [`${ports.length === 1 ? "Port" : "Ports"} ${ports.join(" and ")} forwarded`]),
      ],
    };
  },
  truenas: (d) => {
    const ratios = d.pools.map((p) => p.usedRatio ?? 0);
    const fullest = ratios.length > 0 ? Math.max(...ratios) : null;
    const running = d.apps.filter((a) => a.running).length;
    const down = d.apps.length - running;
    const upgrades = d.apps.filter((a) => a.upgradeAvailable).length;
    const containers = d.apps.reduce((sum, a) => sum + (a.containers ?? 0), 0);
    const critical = d.alerts.some((a) => a.level === "critical");
    const lines = [poolsLine(d)];
    if (d.apps.length > 0)
      lines.push(
        `${running}/${d.apps.length} apps up${down > 0 ? ` · ${down} down` : ""}`
      );
    // Third line, in priority order: trouble, then updates, then scale.
    if (d.alerts.length > 0) lines.push(plural(d.alerts.length, "alert"));
    else if (d.unread?.includes("alerts")) lines.push("Couldn't read its alerts");
    else if (upgrades > 0) lines.push(`${plural(upgrades, "update")} ready`);
    else if (containers > 0) lines.push(plural(containers, "container"));
    return {
      center: fullest != null ? `${Math.round(fullest * 100)}%` : String(d.pools.length),
      caption: fullest != null ? "capacity" : "pools",
      ring: fullest ?? undefined,
      alert: (fullest ?? 0) >= 0.9 || critical,
      // Its alerts are listed by the deck as they are; the capacity is said.
      trouble: truenasFull(d.pools),
      lines,
    };
  },
  unraid: unraidGlance,
  proxmox: proxmoxGlance,
  portainer: (d) => {
    const { running, stopped, total } = d.totals;
    const wrong = containersWrong(d.totals);
    return {
      center: String(running),
      caption: "running",
      ring: total > 0 ? running / total : undefined,
      alert: wrong !== "",
      // Its ring is the containers running, not the trouble (#1355), as
      // UniFi's is its clients on wifi.
      calm: wrong !== "",
      trouble: containersTrouble(d.totals),
      lines: [
        stopped > 0 ? `${stopped} stopped` : `${total} total`,
        ...(wrong
          ? [wrong]
          : d.endpoints.length > 1
            ? [`${plural(d.endpoints.length, "environment")}`]
            : []),
      ],
    };
  },
  docker: dockerGlance,
  homeassistant: homeAssistantGlance,
  ...liteGlances("admin"),
};

// Whether a problem's line gives a figure already: it opens with the value,
// and has the label's words in it, however many it counts.
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/s$/, ""));
export function saysFigure(text: string, value: string, label: string): boolean {
  if (!text.startsWith(`${value} `)) return false;
  const said = new Set(wordsOf(text));
  return wordsOf(label).every((w) => said.has(w));
}

// Figures in the lines left for them: one to a line, and what's over beside
// the last, as long as that isn't cut. A problem's line used to push the
// last one off the card, often the figure it was about ("The root disk is
// over 95% full", and no Root disk; Prometheus's "1 up" with no "of 2",
// #1159).
function fitted(figures: string[], room: number): string[] {
  if (room <= 0) return [];
  const lines = figures.slice(0, room);
  for (const f of figures.slice(room)) {
    const together = `${lines[room - 1]} · ${f}`;
    if (together !== line(together)) break;
    lines[room - 1] = together;
  }
  return lines;
}

// Which ones a rule found, on a line of a card: as many as fit whole, and how
// many more. Cut at its end, it lost the count ("Home/Router, Home/NAS web
// UI, Med…", #1482). Past what a snapshot keeps apart, only what it says.
// `lead`, what's said before them.
function namesLine(t: LiteSnapshot["trouble"][number], lead = ""): string {
  const { found, names = "" } = t;
  const said = (s: string) => line(lead + s);
  if (!found || lead + names === said(names)) return said(names);
  for (let most = NAMED - 1; most > 0; most--) {
    const some = listNames(found, most)!;
    if (lead + some === said(some)) return said(some);
  }
  // One name that's too long by itself gives way to the count.
  const [first] = found.filter(Boolean);
  const more = listNames(found, 1)!.slice(first.length);
  return `${lead}${first.slice(0, 33 - lead.length - more.length).trimEnd()}…${more}`;
}

// A lite integration's tile (#755): its first field as the headline, with a
// ring when that's a percentage, the rest as lines, and what its health
// rules found ahead of them. The fields are what the definition chose to
// show, for every audience; an amber rule's line isn't a visitor's
// (`amber` false), as what's worth a look is for those signed in, the
// maintainer's call on #1176 (#935). A red rule's trouble is an `alert`,
// which puts it on the deck's list, its ring and the Overview, but `calm`
// unless the headline is the trouble: it's often the good number ("7 up"
// beside "1 monitor is down"), and drawn red it read as an alarm across a
// room. An amber rule's
// (`warn`) is a line here, and worth a look there (trouble.ts). Which ones
// a rule found (`names`: a server, a check, often an internal address) is
// an admin's to know, and leaves nothing in anyone else's (#1160). Under them
// is the headline's last day (#1441), for whoever has the headline
// (withoutHours, for whose it isn't).
export function liteGlance(d: LiteSnapshot, audience: "admin" | "member" | "public" = "member"): Glance {
  const [head, ...rest] = d.fields;
  const admin = audience === "admin";
  const reds = d.trouble.filter((t) => !t.warn);
  const red = reds.map((t) => t.text);
  // Two said in full: "1 target is down (and 1 more)" hid the critical alert
  // it was (#1116's try-out).
  const full = reds.map((t) => (admin ? namedRule(t) : t.text));
  const trouble =
    full.length === 0
      ? undefined
      : full.length <= 2
        ? full.map((t, i) => (i === 0 ? t : lowerFirst(t))).join("; ")
        : withRest(full[0], full.length - 1);
  // The headline can be the problem itself: "1 critical alert" under
  // Netdata's "1 critical" said it twice (#1355), so its line goes, and the
  // headline is drawn red.
  const isHead = (text: string) => head?.value != null && saysFigure(text, head.value, head.label);
  const told = d.trouble.filter((t) => audience !== "public" || !t.warn);
  const said = told.filter((t) => !isHead(t.text)).map((t) => t.text);
  const wrong = red.find((text) => !isHead(text));
  // The three a card has room for; a fifth field is read beside them. Ahead
  // of them, that there's none of what the headline counts.
  // Nor that it isn't reported, to an admin, where nothing wrong says why, and
  // then not of the others too (#1419: "Your UPS doesn't say", twice).
  const unknown = head?.note !== undefined && head.value === null && !head.since;
  const none = head?.note && (head.number === 0 || head.since || (unknown && admin && told.length === 0)) ? [head.note] : [];
  const figures = rest.slice(0, 3).flatMap((f) => {
    // How it is, in place of what it was: "Scanning now", not "Last scan 3d
    // ago". An admin's, as nobody else was told it.
    if (admin && f.state) return [f.state];
    if (f.value === null) return admin && f.note && !unknown ? [f.note] : [];
    // Not a second time: "Down 1" under "1 monitor is down", "Servers down
    // 1" under "1 server is down behind it" (#1159).
    if (said.some((t) => saysFigure(t, f.value!, f.label))) return [];
    if (!f.of) return [line(`${f.label} ${f.value}`)];
    // A part of another field: "1 of 3 transcoding" (#1159), or nothing
    // when there's nothing it could be a part of.
    const whole = d.fields.find((w) => w.label === f.of);
    // Nor that none are, when one doesn't say (#1482).
    if (!whole?.value || whole.number === 0 || (f.number === 0 && d.unsaid)) return [];
    return [line(f.number === 0 ? `None ${lowerFirst(f.label)}` : `${f.value} of ${whole.value} ${lowerFirst(f.label)}`)];
  });
  // Whose each is, of several, for an admin (#1419), as long as that takes no
  // figure's room: "Load 12% (office)".
  const whose = figures.map((said) => {
    const of = admin ? rest.find((f) => f.whose?.name && said === line(`${f.label} ${f.value}`))?.whose : undefined;
    return of ? `${said} (${of.name})` : said;
  });
  const withFigures = (before: string[], room: number): string[] => {
    const lines = fitted([...before, ...whose], room);
    const all = whose.every((w) => w === line(w) && lines.some((l) => l.split(" · ").includes(w)));
    return all ? lines : fitted([...before, ...figures], room);
  };
  // And whose the headline is, and how that one is.
  const of = admin ? head?.whose : undefined;
  const state = admin ? head?.state : undefined;
  const about = of ? [line([of.name ? `${of.most}: ${of.name}` : `${of.most} of several`, ...(state ? [lowerFirst(state)] : [])].join(", "))] : state ? [state] : [];
  // Which ones, for an admin: beside what's wrong where that fits, else on a
  // line under it, as long as every problem has its own. The deck and the
  // Overview have the whole of them.
  // And what a media server plays, as a member's tile says it (#1177), with
  // its figures after: an admin's says no less (#1482). It has no health
  // rules, so nothing comes before it.
  const playing = admin && d.playing?.length ? titlesPlaying(d.playing, head?.number ?? 0) : [];
  // What's news and no problem (#1415): which containers have an update, for
  // an admin, and otherwise that some have, where the headline doesn't say it.
  // Under a problem's names, said to be news: they'd read as more of those.
  const news = (d.news ?? []).flatMap((t) => (admin && t.names ? [namesLine(t, told.length > 0 ? "New: " : "")] : isHead(t.text) ? [] : [line(t.text)]));
  let room = 3 - said.length;
  // While something can't keep until morning, each problem has a line and two
  // of them the card, so that the figures keep the last: a cut's names took
  // the time left off it (#1419's second try-out).
  const cut = told.some((t) => t.outage);
  const problems = told.flatMap((t) => {
    const own = isHead(t.text) ? [] : [line(t.text)];
    if (cut) {
      const whole = admin ? namedRule(t) : t.text;
      return [admin && t.names && t.short && whole !== line(whole) ? namesLine(t, `${t.short}: `) : line(whole)];
    }
    if (!admin || !t.names) return own;
    const together = namedRule(t);
    if (own.length > 0 && together === line(together)) return [together];
    if (room <= 0) return own;
    room -= 1;
    // Named, a problem is said even under a headline that counts it: a name
    // alone ("sdd", #1482) doesn't say what it's the name of.
    if (own.length > 0 || room <= 0) return [...own, namesLine(t)];
    room -= 1;
    return [line(t.text), namesLine(t)];
  }).slice(0, cut ? 2 : 3);
  const first = [...problems, ...playing, ...news].slice(0, 3);
  const left = Math.max(playing.length > 0 ? 1 : 0, 3 - first.length);
  const under = withFigures([...none, ...(told.length === 0 ? about : [])], left);
  // Beside what's wrong, only where there's a line for it.
  const lines = [...first, ...under, ...(told.length > 0 && under.length < left ? about : [])];
  const outages = d.trouble.flatMap((t) => t.wall ?? []);
  const status = {
    ...(trouble ? { alert: true, ...(red.some(isHead) ? {} : { calm: true }), trouble, ...(wrong ? { wrong: line(wrong) } : {}) } : {}),
    ...(outages.length > 0 ? { outages } : {}),
    ...(head?.low ? { low: true } : {}),
    ...(unknown && told.length === 0 ? { unsure: true } : {}),
  };
  // The headline's unit goes to its caption, so the number fits its badge:
  // "912 Mbps" reads 912 over "Mbps download", and "8.7k/s" 8.7k over
  // "requests a second" (#818's try-out: "8.8k…").
  const [shown, ...unit] = (head?.value ?? "–").split(" ");
  // A moment is how long since it: "3h" over "since last message" (#1166).
  const [when, ...ago] = head?.since && head.value ? head.value.split(" ") : [];
  if (head && when) {
    const what = lowerFirst(head.label);
    const [center, caption] = when === "in" ? [ago[0], `until ${what}`] : when === "just" ? ["now", what] : [when, `since ${what}`];
    return { center, caption, ...status, lines: lines.length > 0 ? lines : ["Connected"] };
  }
  // The largest part of a duration, which is all its badge holds.
  if (/^\d+[dhm] \d+[hms]$/.test(head?.value ?? "")) unit.length = 0;
  const perSecond = unit.length === 0 && shown.endsWith("/s");
  const figure = perSecond ? shown.slice(0, -2) : shown;
  // "1 stream", not "1 streams" (#1159).
  const named = lowerFirst((head?.number === 1 && head.one) || (head?.label ?? ""));
  const caption = perSecond ? `${named} a second` : named;
  // Not while something's wrong: the line and what it's of took the room of
  // that, and its page has it.
  const visual = head && told.length === 0 ? dayVisual(d, overADay(head)) : undefined;
  return {
    center: figure,
    caption: unit.length > 0 ? `${unit.join(" ")} ${caption}` : caption,
    ...(d.share !== null ? { ring: d.share } : {}),
    ...status,
    lines: lines.length > 0 ? lines : ["Connected"],
    ...(visual ? { visual } : {}),
  };
}

// The headline's line over the last day (#1441), or as much of one as has
// been recorded. One that never moved enough to see is no line: "7 up" all
// day drew a rule across the card.
const MOVED = 0.04;
export function hasMoved(values: readonly number[]): boolean {
  const top = Math.max(...values);
  return top > 0 && top - Math.min(...values) >= top * MOVED;
}

// A figure's label over a day of it: "Queries in 24 hours, last 24 hours" said
// it twice, and "Down, last 24 hours" read as an outage.
export function overADay({ label, value }: Pick<LiteSnapshot["fields"][number], "label" | "value">): string {
  if (value?.endsWith("/s") && (label === "Down" || label === "Up")) return `${label}load speed`;
  return label.replace(/ in 24 hours$/, "");
}

function dayVisual({ day }: LiteSnapshot, label: string): GlanceVisual | undefined {
  if (!day || !hasMoved(day.values)) return undefined;
  return { kind: "spark", values: day.values, said: `${label}, last ${day.hours === 1 ? "hour" : `${day.hours} hours`}` };
}

function liteGlances(audience: "admin" | "member" | "public"): { [K in LiteServiceId]: (d: LiteSnapshot) => Glance } {
  return Object.fromEntries(
    LITE_IDS.map((id) => [id, (d: LiteSnapshot) => liteGlance(audience !== "admin" && PLAYING_IDS.includes(id) ? withoutHours(d) : d, audience)])
  ) as {
    [K in LiteServiceId]: (d: LiteSnapshot) => Glance;
  };
}

// A media server's streams over the last day say when someone was watching,
// which its count now doesn't: an admin's alone.
const withoutHours = ({ day: _day, ...d }: LiteSnapshot): LiteSnapshot => (void _day, d);

// A TrueNAS's pools and what's free in them all, as Unraid's array says its own,
// for whoever sees the tile (#1484): a number, and no pool's name.
function poolsLine(d: ServiceSnapshotMap["truenas"]): string {
  const free = d.pools.flatMap((p) => p.free ?? []);
  return `${plural(d.pools.length, "pool")}${free.length > 0 ? ` · ${formatBytes(free.reduce((sum, f) => sum + f, 0))} free` : ""}`;
}

// An Unraid (#1133): how full the array is, its lines led by what's wrong
// when anything is (a red card says why), then its space, a parity check
// under way or the containers, and the unread alerts and warnings (listed
// by the deck as they are). A stopped array is its headline; its capacity
// otherwise, which is `calm` when the trouble is something else, so a
// wall's view doesn't show "66% capacity" in red. A server not yet set up
// is neither.
function unraidGlance(d: ServiceSnapshotMap["unraid"]): Glance {
  const a = d.array;
  const n = d.notifications.unread;
  const t = d.containerTotals;
  const p = d.parity;
  const dataDisks = d.disks.filter((x) => x.kind === "data").length;
  // Not set up: no array to speak of, but an unread alert is still red
  // and still said, as the deck says it (#1133's review).
  if (!a.started && !arraySetUp(d)) {
    const unread = [n.alert > 0 ? plural(n.alert, "alert") : null, n.warning > 0 ? plural(n.warning, "warning") : null].filter(Boolean).join(" · ");
    return {
      center: "–",
      caption: "no array",
      ...(n.alert > 0 ? { alert: true, calm: true, trouble: `${plural(n.alert, "unread alert")} in Unraid` } : {}),
      lines: [...(n.alert > 0 ? [unread] : []), arrayStateWords(a.state), "Assign disks to it in Unraid", ...(n.alert > 0 || !unread ? [] : [unread])].map(line).slice(0, 3),
    };
  }
  const crashed = crashedIssue(d);
  const problems = [...unraidProblemList(d), ...(crashed ? [crashed] : [])];
  const parity = p.running || p.paused ? `${OPERATION_NAMES[p.operation]} ${p.progress ?? 0}%${p.paused ? " · paused" : ""}` : null;
  const containers = t.total > 0 ? `${t.running}/${t.total} containers up` : null;
  const notices = [n.alert > 0 ? plural(n.alert, "alert") : null, n.warning > 0 ? plural(n.warning, "warning") : null].filter(Boolean).join(" · ");
  const updates = d.containers.filter((c) => c.updateAvailable).length;
  const space = a.started ? `${a.free !== null ? `${formatUnraidUse(a.free)} free · ` : ""}${plural(dataDisks, "data disk")}` : null;
  // First what's wrong (a red card names it): the problems, else the unread
  // alerts, then what wasn't read (#1138). Then its space, a check under way
  // or else the containers, and what's unread, else the containers the check
  // put off, else updates.
  const lead = [...(problems.length > 0 ? problems.map((x) => x.line) : n.alert > 0 ? [notices] : []), ...unraidPartsNotRead(d).map((x) => x.line)];
  const rest = [space, parity ?? containers, lead.includes(notices) ? null : notices || null, parity ? containers : null, updates > 0 ? `${plural(updates, "update")} ready` : null];
  const lines = [...lead, ...rest.filter((x): x is string => Boolean(x))].map(line).slice(0, 3);
  const ratio = a.started ? a.usedRatio : null;
  const alert = problems.length > 0 || n.alert > 0;
  // The headline is the trouble when the array is stopped or full.
  const headlineIsTrouble = !a.started || (ratio ?? 0) >= UNRAID_FULL;
  return {
    center: !a.started ? "!" : ratio !== null ? `${Math.round(ratio * 100)}%` : d.unread?.includes("disks:data") ? "—" : String(dataDisks),
    caption: !a.started ? "array stopped" : ratio !== null ? "capacity" : "data disks",
    ring: ratio ?? undefined,
    alert,
    ...(alert && !headlineIsTrouble ? { calm: true } : {}),
    trouble: unraidTrouble(d),
    lines,
  };
}

// A Proxmox VE cluster's nodes in a line: "3 nodes online", "2 of 3 nodes
// online", or a node on its own.
function proxmoxNodesLine(d: ServiceSnapshotMap["proxmox"]): string {
  const online = d.nodes.filter((n) => n.online === true).length;
  const total = d.nodes.length;
  if (d.cluster.standalone === true && total === 1) return online === 1 ? "A single node, online" : "A single node";
  return online === total ? `${plural(total, "node")} online` : `${online} of ${plural(total, "node")} online`;
}

// A Proxmox VE cluster (#651): the guests running, its lines led by what's
// wrong when anything is (a red card says why), then what's worth a look,
// then the nodes, the CPU and memory in use, and how many guests in all
// with the version, which says it's Proxmox VE whatever it's named. What's
// wrong that doesn't fit is counted ("and 3 more"). The headline is a
// count, never the trouble, so a red card's is `calm`: a wall's view
// doesn't show "14 running" in red. Nothing is said of the guests while
// the token can't read them.
function proxmoxGlance(d: ServiceSnapshotMap["proxmox"]): Glance {
  const problems = proxmoxProblemList(d);
  const g = d.guests;
  const unread = d.unread?.includes("guests") === true;
  const use = clusterUse(d.nodes);
  const lead = [
    ...problems.map((p) => p.line),
    // Amber, after what's red: a part not read, so not watched, and
    // backups not all read, none seen failed.
    ...proxmoxPartsNotRead(d).map((p) => p.line),
    proxmoxBackupsUnsure(d) ? "Not all backups read" : null,
    proxmoxNoBackup(d) ? "No backup in the last day" : null,
  ].filter((x): x is string => Boolean(x));
  const version = d.version ? `Proxmox VE ${d.version}` : "Proxmox VE";
  // What it is ahead of what it's using, so a card with a problem on it
  // still says it's Proxmox VE whatever it's named.
  const info = [
    proxmoxNodesLine(d),
    unread ? version : `${plural(g.total, "guest")} · ${version}`,
    use.cpu !== null && use.mem !== null ? `CPU ${Math.round(use.cpu * 100)}% · memory ${Math.round(use.mem * 100)}%` : null,
  ].filter((x): x is string => Boolean(x));
  const lines = (lead.length > 3 ? [...lead.slice(0, 2), `and ${lead.length - 2} more`] : [...lead, ...info].slice(0, 3)).map(line);
  return {
    center: unread ? "–" : String(g.running),
    caption: "guests running",
    alert: problems.length > 0,
    ...(problems.length > 0 ? { calm: true } : {}),
    trouble: proxmoxTrouble(d),
    lines,
  };
}

// A Home Assistant (#651): how many entities it has, its lines led by what
// needs fixing (a red card says why), then what's worth a look, then the
// entities not reporting, the automations and the updates waiting. Its
// headline is never the trouble, so it's `calm` when red: a wall's view
// doesn't show "1,234 entities" in red.
function homeAssistantGlance(d: ServiceSnapshotMap["homeassistant"]): Glance {
  // Starting, stopping, recovery or safe mode, with no last reading to
  // stand by: nothing it says now is taken as it stands, and the card says
  // which.
  if (d.held && d.carriedFrom === undefined) {
    const held = HELD_CARD[d.held];
    return { center: "–", caption: held.caption, alert: d.held === "recovery", trouble: haTrouble(d), lines: [...held.lines] };
  }
  // What's wrong, the worst first, each line worded to fit the card, never
  // cut (#651's try-out).
  const lead = haLead(d);
  const a = d.automations;
  const info = [
    d.entities.unavailable > 0 ? `${counted(d.entities.unavailable, "entity", "entities")} unavailable` : "All entities available",
    a.total > 0 ? `${grouped(a.on)} of ${counted(a.total, "automation")} on` : null,
    d.updateCount > 0 ? `${counted(d.updateCount, "update")} ready` : d.lowBatteries > 0 ? `${counted(d.lowBatteries, "battery", "batteries")} low` : `Home Assistant ${d.version}`,
  ];
  // Starting or stopping, its last reading stands, said as that, and keeps
  // its colour: the card didn't turn green for a restart.
  const now = d.held ? [`${HELD_CARD[d.held].lines[0]}: its last reading`] : [];
  const lines = [...now, ...lead.map((l) => l.line), ...info].filter((x): x is string => Boolean(x)).map(line).slice(0, 3);
  const alert = lead.some((l) => l.tone === "down");
  return {
    center: entitiesCenter(d.entities.total),
    caption: d.entities.total === 1 ? "entity" : "entities",
    alert,
    ...(alert ? { calm: true } : {}),
    trouble: haTrouble(d),
    lines,
  };
}

// The entities counted on the card: "1,952", and "12.3k" past what fits.
export const entitiesCenter = (n: number) => (n < 10_000 ? grouped(n) : formatCount(n));

// A Docker host's containers (#650): running against the total, the same
// on the Monitor and on a public tile, as the counts are all it shows.
function dockerGlance(d: ServiceSnapshotMap["docker"]): Glance {
  const { running, stopped, total } = d.totals;
  const wrong = containersWrong(d.totals);
  return {
    center: String(running),
    caption: "running",
    ring: total > 0 ? running / total : undefined,
    alert: wrong !== "",
    // As Portainer's.
    calm: wrong !== "",
    trouble: containersTrouble(d.totals),
    ...(wrong ? { wrong } : {}),
    lines: [stopped > 0 ? `${stopped} stopped` : `${total} total`, ...(wrong ? [wrong] : [])],
  };
}

// Its health in a line: the errors, else the warnings, and a notice as
// neither (#491), then how many downloads are stuck (#1475: ten were, and its
// card said "1 error"). Unread, it says so (#1138).
export function arrHealthLine(d: Pick<ServiceSnapshotMap["sonarr"], "health" | "unread" | "downloads">): string[] {
  const errors = d.health.filter((h) => h.type === "error").length;
  const warnings = d.health.filter((h) => h.type === "warning").length;
  const stuck = d.downloads?.stuck.length ?? 0;
  const said = [
    d.unread?.includes("health") ? "Couldn't read its health" : errors > 0 ? plural(errors, "error") : warnings > 0 ? plural(warnings, "warning") : null,
    stuck > 0 ? `${plural(stuck, "download")} stuck` : null,
  ].filter(Boolean);
  return said.length > 0 ? [said.join(" · ")] : [];
}

// How many episodes or films are due in the next two weeks, or null when that
// couldn't be read: the list has only the soonest few.
export const arrComing = (d: Pick<ServiceSnapshotMap["sonarr"], "upcoming" | "coming" | "unread">): number | null =>
  d.unread?.includes("calendar") ? null : (d.coming ?? d.upcoming.length);

// Sonarr and Radarr share a glance oriented around what actually landed: recent
// grabs/imports over the last week (a "calendar" of upcoming releases isn't much
// use when you don't grab everything it lists). The headline is this week's
// activity count, the lines are the latest grab, and the strip is the daily
// cadence over the last seven days.
function arrGlance(d: ServiceSnapshotMap["sonarr"], now: number | null, timeZone?: string): Glance {
  // Only a health *error* alarms red; a warning (a stale branch, an update)
  // is routine and shouldn't read as a failure, and one that stops
  // downloads is amber, from trouble.ts (#491, #804).
  const errors = d.health.filter((h) => h.type === "error").length;

  // The week's grabs and imports by day (index 0 = six days ago … index 6 =
  // today). Before the client mounts `now` is null, so every bar is empty —
  // matching the server render, then filling in once mounted.
  const { thisWeek, values, days } = arrWeek(d, now, timeZone);
  const visual: GlanceVisual = { kind: "days", values, days };

  const latest = d.recent[0];
  if (latest) {
    const ago = agoLabel(latest.at, now, timeZone);
    return {
      center: String(thisWeek),
      caption: "this week",
      alert: errors > 0,
      // The week's count isn't the trouble: in red, "12 this week" read as
      // twelve errors (#1169). The dot and "Needs fixing" say it.
      calm: true,
      trouble: arrTrouble(d),
      lines: [
        line(latest.title),
        line([latest.event, ago].filter(Boolean).join(" · ")) || latest.event,
        // Its health, whether or not something landed (#804).
        ...arrHealthLine(d),
      ],
      visual,
    };
  }
  // Nothing has landed recently — fall back to what's scheduled, if anything.
  // Not nothing, when what landed couldn't be read.
  const unread = d.unread?.includes("history");
  const coming = arrComing(d);
  return {
    center: unread ? "–" : "0",
    caption: "this week",
    alert: errors > 0,
    calm: true,
    trouble: arrTrouble(d),
    lines: [
      unread ? "Couldn't read its history" : coming ? `${coming} upcoming` : "No recent activity",
      ...arrHealthLine(d),
    ],
    visual,
  };
}

// --- Public views (#301) -----------------------------------------------------
//
// What a signed-out visitor sees of a board tile set to "Everyone". Each
// type spells out its public view here, built only from counts, ratios and
// states: never a hostname, a file or torrent name, a title, a user or
// requester name, a domain, an ISP or an error message. The admin glances
// above are an admin's alone (the Monitor, and any board tile they see);
// anyone else signed in sees this view with a little more, a media
// server's titles and the *arr apps' health counts (MEMBER_GLANCES, #1165,
// #1178).
// lib/widgets/integration-tiles.test.ts holds
// every type to this with snapshots full of identifying strings.

// The week of grabs and imports, over the viewer's last seven days, oldest
// first: each day's count, and each day's imports and grabs apart; their
// sum, and the week's grabs and imports. The tile's strip and the
// integration page's (#508), and every "this week" there is, counted from
// the same days (#702): from every grab and import of the week, else from
// the list's rows. Empty until mounted. The days are `timeZone`'s: the
// viewer's on their screens, the site's on a board tile built on the
// server (#752); without one, this runtime's. `days`: each one's weekday,
// "Mon".
export type ArrWeek = { thisWeek: number; values: number[]; days: string[]; split: [imported: number, grabbed: number][]; grabbed: number; imported: number };
export const arrWeek = (d: ServiceSnapshotMap["sonarr"], now: number | null, timeZone: string = localZone()): ArrWeek => {
  const values = Array<number>(7).fill(0);
  const split = Array.from({ length: 7 }, (): [number, number] => [0, 0]);
  let [thisWeek, grabbed, imported] = [0, 0, 0];
  if (now != null) {
    for (const it of d.week ?? d.recent) {
      if (it.at == null) continue;
      const back = daysBetween(it.at, now, timeZone);
      if (back < 0 || back >= 7) continue;
      values[6 - back] += 1;
      thisWeek += 1;
      if (it.event === "imported") {
        split[6 - back][0] += 1;
        imported += 1;
      } else {
        split[6 - back][1] += 1;
        grabbed += 1;
      }
    }
  }
  const days = values.map((_, i) => (now === null ? "" : weekdayBefore(now, 6 - i, timeZone)));
  return { thisWeek, values, days, split, grabbed, imported };
};

// How a media server's streams play, for a view that doesn't say what they
// are: the ring's arc, when it has one.
// `unsaid`: how many don't say how they play, so aren't all direct (#1482).
const howStreamed = (d: { streamCount: number; transcodeCount: number; unsaid?: number }): { lines: string[]; arc?: string } =>
  d.transcodeCount === 0 ? { lines: d.unsaid ? [] : ["Direct play"] } : { lines: [], arc: d.streamCount === 1 ? "Transcoding" : `${d.transcodeCount} of ${d.streamCount} transcoding` };

const arrPublic = (d: ServiceSnapshotMap["sonarr"], now: number | null, timeZone?: string): Glance => {
  const { thisWeek, values, days, grabbed, imported } = arrWeek(d, now, timeZone);
  const unread = d.unread?.includes("history");
  const coming = arrComing(d);
  return {
    center: unread ? "–" : String(thisWeek),
    caption: "this week",
    alert: d.health.some((h) => h.type === "error"),
    calm: true,
    lines: [
      // The two that add up to the headline, not its figure again (#1187).
      unread
        ? "Couldn't read its history"
        : [imported > 0 ? `${imported} imported` : null, grabbed > 0 ? `${grabbed} grabbed` : null].filter(Boolean).join(" · ") || "Nothing grabbed or imported",
      coming === null ? "Couldn't read its calendar" : coming > 0 ? `${coming} upcoming` : "Nothing upcoming",
    ],
    counts: "grabbed or imported",
    visual: { kind: "days", values, days },
  };
};

export const PUBLIC_GLANCES: {
  [K in ServiceId]: (data: ServiceSnapshotMap[K], now: number | null, timeZone?: string) => Glance;
} = {
  qbittorrent: (d) => {
    const { total, downloading, seeding, paused } = d.counts;
    if (total === 0) return { center: "0", caption: "torrents", lines: ["No torrents"] };
    return {
      center: String(downloading > 0 ? downloading : total),
      caption: downloading > 0 ? "downloading" : "torrents",
      ...activeRing(d.counts),
      lines: [`↓ ${formatSpeed(d.downSpeed)}  ↑ ${formatSpeed(d.upSpeed)}`, `${seeding} seeding · ${paused} paused`],
    };
  },
  sonarr: arrPublic,
  radarr: arrPublic,
  // Waiting for approval first, when there are any (#868).
  seerr: (d) => ({
    center: String(d.pending > 0 ? d.pending : d.processing),
    caption: d.pending > 0 ? "waiting" : "processing",
    // The bar's key counts those waiting, processing and available.
    lines: [...(d.pending > 0 ? [] : ["None waiting"]), plural(d.totalRequests, "request")],
    counts: d.pending > 0 ? `${d.processing} processing` : undefined,
    visual: {
      kind: "segments",
      parts: seerrParts(d, false),
      said: d.pending > 0 ? "pending" : "processing",
    },
  }),
  tautulli: (d) =>
    d.streamCount === 0
      ? { center: "0", caption: "streams", lines: ["Nothing playing"] }
      : {
          center: String(d.streamCount),
          caption: d.streamCount === 1 ? "stream" : "streams",
          ring: d.transcodeCount / d.streamCount,
          ...howStreamed(d),
        },
  npm: (d) => ({
    center: String(d.enabled),
    caption: "proxy hosts",
    ...(d.expired > 0
      ? { alert: true, calm: true, wrong: "A certificate expired" }
      : d.offline > 0
        ? { alert: true, calm: true, wrong: `${plural(d.offline, "host")} offline` }
        : {}),
    lines: [
      d.expired > 0 ? "A certificate expired" : d.expiring > 0 ? `${plural(d.expiring, "certificate")} expiring` : "Certificates valid",
      ...(d.offline > 0 ? [`${plural(d.offline, "host")} offline`] : []),
    ],
  }),
  jellyfin: (d) =>
    d.streamCount === 0
      ? { center: "0", caption: "streams", lines: ["Nothing playing"] }
      : {
          center: String(d.streamCount),
          caption: d.streamCount === 1 ? "stream" : "streams",
          ring: d.transcodeCount / d.streamCount,
          ...howStreamed(d),
        },
  plex: (d) =>
    d.streamCount === 0
      ? { center: "0", caption: "streams", lines: ["Nothing playing"] }
      : {
          center: String(d.streamCount),
          caption: d.streamCount === 1 ? "stream" : "streams",
          ring: d.transcodeCount / d.streamCount,
          ...howStreamed(d),
        },
  adguard: (d) => ({
    center: `${(d.blockedRatio * 100).toFixed(0)}%`,
    caption: "blocked",
    ring: d.blockedRatio,
    alert: !d.protectionEnabled,
    ...(d.protectionEnabled ? {} : { wrong: "Protection off" }),
    lines: [
      d.protectionEnabled ? `${formatCount(d.totalQueries)} queries` : "Protection off",
      ...(d.avgProcessingMs != null ? [`${d.avgProcessingMs.toFixed(0)} ms avg`] : []),
    ],
    // Its period where that's one of the client's own words for it (#1476).
    visual:
      d.series.length > 1
        ? { kind: "spark", values: d.series, said: /^last \d+ (hours|days?)$/.test(d.windowLabel ?? "") ? `Queries, ${d.windowLabel}` : "Queries over time" }
        : undefined,
  }),
  unifi: (d) => {
    const { total, wireless } = d.clients;
    return {
      center: String(total),
      caption: "clients",
      ring: total > 0 ? wireless / total : undefined,
      alert: !d.internet.up || devicesDown(d.devices),
      calm: d.internet.up,
      counts: `${wireless} wifi · ${d.clients.wired} wired`,
      ...(!d.internet.up ? { wrong: "Internet down" } : devicesDown(d.devices) ? { wrong: unifiDevicesLine(d.devices) } : {}),
      ...unifiLines(d, d.internet.up ? "Internet up" : "Internet down"),
    };
  },
  // A visitor sees whether the VPN is up, and nothing of where it comes out.
  gluetun: (d) => {
    const up = d.tunnel === "running";
    return {
      center: up ? "VPN" : "!",
      // With nothing else to say, its one line says it, and not the caption
      // too (#1355).
      caption: "",
      ring: 1,
      alert: !up,
      lines: [up ? "Connected" : "VPN is down"],
    };
  },
  truenas: (d) => {
    const ratios = d.pools.map((p) => p.usedRatio ?? 0);
    const fullest = ratios.length > 0 ? Math.max(...ratios) : null;
    const running = d.apps.filter((a) => a.running).length;
    return {
      center: fullest != null ? `${Math.round(fullest * 100)}%` : String(d.pools.length),
      caption: fullest != null ? "capacity" : "pools",
      ring: fullest ?? undefined,
      alert: (fullest ?? 0) >= 0.9 || d.alerts.some((a) => a.level === "critical"),
      ...(d.alerts.some((a) => a.level === "critical") ? { wrong: plural(d.alerts.length, "alert") } : {}),
      lines: [
        poolsLine(d),
        ...(d.apps.length > 0 ? [`${running}/${d.apps.length} apps up`] : []),
        ...(d.alerts.length > 0 ? [plural(d.alerts.length, "alert")] : []),
      ],
    };
  },
  // A visitor sees how full and how well the array is, and counts: no
  // disk's, container's or notification's name.
  unraid: (d) => {
    const g = unraidGlance(d);
    const n = d.notifications.unread;
    const t = d.containerTotals;
    return {
      center: g.center,
      caption: g.caption,
      ring: g.ring,
      alert: g.alert,
      ...(g.calm ? { calm: true } : {}),
      ...(n.alert > 0 ? { wrong: plural(n.alert, "alert") } : {}),
      lines: [
        d.array.started ? (d.array.free !== null ? `${formatUnraidUse(d.array.free)} free` : "Array started") : arraySetUp(d) ? "Array stopped" : "No array yet",
        ...(t.total > 0 ? [`${t.running}/${t.total} containers up`] : []),
        ...(n.alert > 0 ? [plural(n.alert, "alert")] : []),
      ],
    };
  },
  // A visitor sees the guests running, the nodes online and how many
  // problems there are: no node's, guest's or storage's name.
  proxmox: (d) => {
    const g = proxmoxGlance(d);
    const problems = proxmoxProblemList(d).length;
    const unread = d.unread?.includes("guests") === true;
    return {
      center: g.center,
      caption: g.caption,
      alert: g.alert,
      ...(g.calm ? { calm: true } : {}),
      ...(g.alert && problems > 0 ? { wrong: plural(problems, "problem") } : {}),
      lines: [
        ...(problems > 0 ? [plural(problems, "problem")] : []),
        proxmoxNodesLine(d),
        ...(unread ? [] : [`${plural(d.guests.total, "guest")} in all`]),
      ].slice(0, 3),
    };
  },
  portainer: (d) => {
    const { running, stopped, total } = d.totals;
    const wrong = containersWrong(d.totals);
    return {
      center: String(running),
      caption: "running",
      ring: total > 0 ? running / total : undefined,
      alert: wrong !== "",
      calm: wrong !== "",
      ...(wrong ? { wrong } : {}),
      lines: [stopped > 0 ? `${stopped} stopped` : `${total} total`, ...(wrong ? [wrong] : [])],
    };
  },
  docker: dockerGlance,
  // A visitor sees how many entities and what needs fixing, counted: no
  // repair's, notification's, integration's or entity's name, and nothing
  // of what's on, which would say whether anyone's home.
  homeassistant: (d) => {
    const g = homeAssistantGlance(d);
    if (d.held && d.carriedFrom === undefined) return { center: g.center, caption: g.caption, alert: g.alert, lines: [HELD_CARD[d.held].lines[0]] };
    // Only what turns its card red is counted, as Unraid's alerts are: what's
    // worth a look stays the admin's (#935).
    const failed = d.integrations.failed > 0 ? `${counted(d.integrations.failed, "integration")} didn't set up` : null;
    const repairs = d.repairCounts.red > 0 ? `${counted(d.repairCounts.red, "repair")} needed` : null;
    const wrong = g.alert ? (failed ?? repairs) : null;
    const lines = [
      // Restarting, its last counts stand, said as that.
      d.held ? HELD_CARD[d.held].lines[0] : null,
      failed,
      repairs,
      d.updateCount > 0 ? `${counted(d.updateCount, "update")} ready` : null,
      d.automations.total > 0 ? `${counted(d.automations.total, "automation")}` : null,
    ].filter((x): x is string => x !== null);
    return {
      center: g.center,
      caption: g.caption,
      alert: g.alert,
      ...(g.calm ? { calm: true } : {}),
      ...(wrong ? { wrong } : {}),
      lines: lines.length > 0 ? lines.slice(0, 3) : ["Connected"],
    };
  },
  ...liteGlances("public"),
};

// A media server's tile for anyone signed in (#1165): what's playing and
// how many streams, but not who watches, the server's name or version, or
// an error. How they play is the ring's arc, as on the admin's, on a line of
// its own: "and 1 more · 1 of 3 transcoding" read as the one more (#1187).
//
// A title is cut by the tile's width alone, never here (#1170: Jellyfin's
// "A Series With A Rather Long Name …" arrived cut with a tablet's row to
// spare, and its "…" sat alone on a phone's second line); the tile's
// tooltip has the whole of it. A paused stream says so, after those
// playing (#1170: a paused film was listed among what's playing).
type Playing = { title: string; paused?: boolean; state?: string };
const isPaused = (s: Playing): boolean => s.paused === true || s.state === "paused";
function titlesPlaying(sessions: Playing[], count: number): string[] {
  const titles = [...sessions]
    .sort((a, b) => Number(isPaused(a)) - Number(isPaused(b)))
    .slice(0, 2)
    .map((s) => (isPaused(s) ? `${s.title} · paused` : s.title));
  const more = count - titles.length;
  // Tautulli can count streams it lists none of: no "and 2 more" alone.
  return [...titles, ...(titles.length > 0 && more > 0 ? [`and ${more} more`] : [])];
}
function memberStreams(d: { streamCount: number; transcodeCount: number; unsaid?: number; sessions: Playing[] }): Glance {
  if (d.streamCount === 0) return { center: "0", caption: "streams", lines: ["Nothing playing"] };
  const { lines, arc } = howStreamed(d);
  return {
    center: String(d.streamCount),
    caption: d.streamCount === 1 ? "stream" : "streams",
    ring: d.transcodeCount / d.streamCount,
    lines: [...titlesPlaying(d.sessions, d.streamCount), ...lines],
    arc,
  };
}
// A lighter media server's the same way (#1177): Emby's as Jellyfin's is,
// and Audiobookshelf's and Navidrome's, which say nothing of transcoding,
// their titles over their counts. With nothing playing, what a visitor sees: its headline
// says that, and its counts are still worth having.
function memberPlaying(d: LiteSnapshot): Glance {
  const g = liteGlance(withoutHours(d), "member");
  const count = d.fields[0].number ?? 0;
  if (count === 0 || !d.playing?.length) return g;
  const transcoding = d.fields.find((f) => f.label === "Transcoding");
  if (transcoding) return memberStreams({ streamCount: count, transcodeCount: transcoding.number ?? 0, unsaid: d.unsaid, sessions: d.playing });
  return { ...g, lines: [...titlesPlaying(d.playing, count), ...g.lines].slice(0, 3) };
}

// Sonarr's or Radarr's for anyone signed in: the public view, and how many
// health problems it has, so a red or amber tile says why (its try-out), but
// not what they are.
const arrMember = (d: ServiceSnapshotMap["sonarr"], now: number | null, timeZone?: string): Glance => {
  const g = arrPublic(d, now, timeZone);
  const health = arrHealthLine(d);
  return { ...g, ...(g.alert ? { wrong: health[0] } : {}), lines: [...g.lines, ...health] };
};

// The members' view: the public one, with a media server's titles, the
// *arr apps' health, and a lighter one's amber lines.
const MEMBER_GLANCES: typeof PUBLIC_GLANCES = {
  ...PUBLIC_GLANCES,
  ...liteGlances("member"),
  ...Object.fromEntries(PLAYING_IDS.map((id) => [id, isLiteType(id) ? memberPlaying : memberStreams])),
  sonarr: arrMember,
  radarr: arrMember,
};
// Those whose members' view is what's playing; the others' is their health.
const PLAYS: ReadonlySet<ServiceId> = new Set(PLAYING_IDS);

// A tile's whole content: its state and glance, ready to render. Built on
// the server for board tiles (#301), so a board never ships the snapshot.
// `warn`: its trouble is all amber, worth a look (#804); set by whoever
// builds the tile, from trouble.ts's worthALook.
// `needs`: what a red one says of itself to whoever can't mend it (#1535).
export type TileContent = Glance & { state: ServiceState; warn?: boolean; needs?: string };
// "Needs fixing" left a visitor with something to fix, and no word of whose it
// is. What it shows may work all the same.
export const NEEDS_ADMIN = "Needs an admin";

// Whose view a tile is: an admin's, a visitor's, or one with a little more,
// by the viewer's permission set (#1183): what's playing, how healthy it
// is, or both, which is what Members have ("member") until that's changed.
export type TileView = "admin" | "member" | "playing" | "health" | "public";
export const seesPlaying = (view: TileView): boolean => view === "member" || view === "playing";
export const seesHealth = (view: TileView): boolean => view === "member" || view === "health";

// What a service turned down, by what it signs in with: "Key refused" was
// said of a username and a password too (#1419).
const REFUSED_WORDS = { key: "Key refused", token: "Token refused", password: "Sign-in refused" };

// One integration's tile for an audience: "admin" gets the Monitor's glance
// (and an error message when it can't connect), "public" the type's public
// view and nothing that came from the service itself when it fails, and
// "member" the same but what a media server plays (#1165).
export function tileContent(entry: MonitorEntry, now: number | null, audience: TileView, timeZone?: string): TileContent {
  const state = serviceState(entry);
  if (state === "disabled") return { state, center: "Off", caption: "", lines: ["Turned off"] };
  if (state === "unconfigured") return { state, center: "+", caption: "set up", lines: ["Not connected"] };
  if (state === "unreachable") {
    // A service that answered and turned down the key isn't offline
    // (#1099), nor one that answered with an error or a page it couldn't
    // read (Mealie's try-out, #1116: "HTTP 500 · offline"). A member's tile
    // says only that it isn't working, never why (#1165's try-out: a 404
    // read "offline"). A tile for everyone says neither, in words true of
    // any failure (#1180: "Can't reach" of one that answered).
    if (audience !== "admin" && !seesHealth(audience)) return { state, center: "!", caption: "", alert: true, lines: ["Not available right now"] };
    const trouble = entry.error !== null ? serviceTrouble(entry.error) : "unreachable";
    if (audience !== "admin" && trouble !== "unreachable") {
      return { state, center: "!", caption: "not working", alert: true, lines: ["It answers, but not as it should"] };
    }
    return {
      state,
      center: "!",
      // Not "offline", which a port CtrlCenter won't ask, or a certificate
      // it doesn't trust, isn't (#1187).
      caption: trouble === "refused" ? "refused" : trouble === "other" ? "not working" : audience === "admin" && entry.error === TIMED_OUT ? "no answer" : "out of reach",
      alert: true,
      lines: [audience === "admin" && entry.error !== null ? sayError(entry.error) : "CtrlCenter can’t reach it"],
    };
  }
  const table = (audience === "admin" ? GLANCES : (PLAYS.has(entry.type) ? seesPlaying(audience) : seesHealth(audience)) ? MEMBER_GLANCES : PUBLIC_GLANCES)[entry.type] as (
    data: unknown,
    now: number | null,
    timeZone?: string
  ) => Glance;
  const glance = table(entry.data, now, timeZone);
  // Its last reading while a refresh fails: the admin's card said only
  // "Stale" beside it, never that the service can't be reached (#1138), so
  // why comes first.
  if (state === "stale" && audience === "admin" && entry.error !== null) {
    const trouble = serviceTrouble(entry.error);
    const why = entry.error === TIMED_OUT ? "No answer" : trouble === "unreachable" ? "Can’t reach" : trouble === "refused" ? REFUSED_WORDS[credentialWord(entry.type)] : "Not working";
    // And how old it is (#1136: STALE never said since when), once mounted.
    const age = entry.readAt != null && now !== null ? ` ${sinceLabel(now - entry.readAt)}` : "";
    return { state, ...glance, lines: [`${why} · last reading${age}`, ...glance.lines].slice(0, 3) };
  }
  return { state, ...glance, ...(glance.alert && audience !== "admin" ? { needs: NEEDS_ADMIN } : {}) };
}

// What turned a tile red, as a line with no tile beside it says it (#1230:
// "TrueNAS · at 93% capacity"): in the tile's own words, so it tells a viewer
// no more than their tile does. A headline that's a sign, not a figure ("!"),
// leaves it to the line under it.
export function redWords(tile: TileContent): string {
  const own = tile.trouble ?? tile.wrong;
  if (own) return own;
  if (tile.calm) return tile.needs ?? "Something needs fixing";
  if (tile.caption && /\d/.test(tile.center)) return tile.caption === "capacity" ? `At ${tile.center} capacity` : `${tile.center} ${tile.caption}`;
  return tile.lines[0] ?? tile.needs ?? "Something needs fixing";
}
