// The instrument content each service shows as a complication on the Monitor
// face (#208, #223, #226). One extractor per service turns the same snapshot
// the detail page renders into a compact tile: a headline center token + caption
// and one to three readout lines, plus a *purposeful* visual — a ring gauge where
// a real proportion exists, an upcoming bar strip or a breakdown bar where it
// doesn't. No tile shows a decorative ring around a bare count. The face stays
// glanceable; the full depth is one click away on /admin/monitor/[id].

import { formatCount } from "./kit/format";
import { devicesDown } from "@/lib/services/unifi-devices";
import type { ServiceId } from "@/lib/services/ids";
import type { LiteSnapshot, ServiceSnapshotMap } from "@/lib/services/registry";
import { LITE_IDS, type LiteServiceId } from "@/lib/services/catalog";
import { lowerFirst } from "@/lib/services/catalog/schema";
import type { MonitorEntry } from "@/lib/monitor";
import { serviceState, type ServiceState } from "@/lib/monitor-state";
import { formatBytes, formatEta, formatSpeed } from "@/lib/format";
import { guardVerdict } from "@/lib/vpn-guard";
import { daysBetween, localZone } from "@/lib/datetime";

// A service's tile visual — chosen so it always means something:
//   spark    — a line sparkline over a per-unit series (AdGuard query volume)
//   days     — a 7-day activity strip, normalized (Sonarr/Radarr recent grabs)
//   segments — a stacked breakdown bar (Seerr pending/processing/available)
export type GlanceVisual =
  | { kind: "spark"; values: number[] }
  | { kind: "days"; values: number[] }
  | { kind: "segments"; parts: { value: number; tone: SegmentTone }[] };

export type SegmentTone = "pending" | "processing" | "available";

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
//   lines   — 1–3 readout lines beside the headline; the first is the headline
//   counts  — what the headline counts, where the first line is the headline
//             said again with it ("20 grabbed or imported" under "20 this
//             week"): for a view that draws the headline large beside one
//             line (the kiosk's ambient view, #883) to say without the
//             figure twice
//   visual  — the purposeful bottom visual, when the service has one
export type Glance = {
  center: string;
  caption: string;
  ring?: number;
  alert?: boolean;
  calm?: boolean;
  trouble?: string;
  lines: string[];
  counts?: string;
  visual?: GlanceVisual;
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// "A container is" / "3 containers are", to start a trouble sentence.
const some = (n: number, one: string, many: string, is: string, are: string) => (n === 1 ? `A ${one} ${is}` : `${n} ${many} ${are}`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// Every stream transcoding: the CPU-cost red of a media server's tile.
const allTranscoding = (streams: number) => (streams === 1 ? "Its one stream is transcoding" : `All ${streams} streams are transcoding`);

const DAY = 86_400_000;

// A relative "ago" label for a past event — "today", "2d ago". Null when the
// time is missing, or before the client has mounted (`now` is null on the server
// render and first paint, so the string can't mismatch on hydration).
function agoLabel(at: number | null, now: number | null): string | null {
  if (at == null || now == null) return null;
  const days = Math.round((now - at) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return `${Math.round(days / 7)}w ago`;
}

// Trim to a clean line, kept short so the readout column never has to wrap.
const line = (s: string): string => (s.length > 34 ? `${s.slice(0, 33)}…` : s);

// Each extractor takes its snapshot slice and `now` (for relative dates and the
// upcoming strip). Most ignore `now`; only the *arr tiles need it.
// UniFi's devices: down past the number allowed offline (#723), else online,
// with the ones allowed offline said beside them.
function unifiDevicesLine(devices: ServiceSnapshotMap["unifi"]["devices"]): string {
  if (devicesDown(devices)) return `${plural(devices.disconnected, "device")} down`;
  const online = `${plural(devices.online, "device")} online`;
  return devices.disconnected > 0 ? `${online} · ${devices.disconnected} offline` : online;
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
// An *arr's health errors, the first as it says it.
function arrTrouble(d: ServiceSnapshotMap["sonarr"]): string | undefined {
  const errors = d.health.filter((h) => h.type === "error");
  if (errors.length === 0) return undefined;
  return errors.length === 1 ? errors[0].message : `${errors[0].message} (and ${errors.length - 1} more)`;
}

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
      ring: (downloading + seeding) / total,
      lines,
    };
  },
  sonarr: (d, now, tz) => arrGlance(d, now, tz),
  radarr: (d, now, tz) => arrGlance(d, now, tz),
  seerr: (d) => {
    // With auto-approve, "pending" is usually zero — the useful read is what's
    // being downloaded now and what was most recently requested.
    const parts: { value: number; tone: SegmentTone }[] = [
      { value: d.pending, tone: "pending" },
      { value: d.processing, tone: "processing" },
      { value: d.available, tone: "available" },
    ];
    const active = d.requests.find((r) => r.status === "processing") ?? d.requests[0];
    return {
      center: String(d.processing),
      // "processing" is Seerr's own term — the request is approved and being
      // handled, which may still be searching, not necessarily downloading yet.
      caption: "processing",
      lines: [
        active ? line(active.title) : "No recent requests",
        active
          ? line(`${active.requester} · ${active.status}`)
          : `${d.totalRequests} total`,
      ],
      visual: { kind: "segments", parts },
    };
  },
  tautulli: (d) => {
    if (d.streamCount === 0)
      return { center: "0", caption: "streams", lines: ["Nothing playing"] };
    const top = d.sessions[0];
    const bandwidth =
      d.totalBandwidthKbps && d.totalBandwidthKbps > 0
        ? `${formatBytes((d.totalBandwidthKbps * 1000) / 8)}/s`
        : null;
    return {
      center: String(d.streamCount),
      caption: "streams",
      // The share of streams that are transcoding — the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      alert: d.transcodeCount > 0 && d.transcodeCount === d.streamCount,
      trouble: d.transcodeCount > 0 && d.transcodeCount === d.streamCount ? allTranscoding(d.streamCount) : undefined,
      lines: [
        top ? line(top.title) : `${plural(d.streamCount, "stream")} active`,
        line(
          [top?.user, d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : null]
            .filter(Boolean)
            .join(" · ")
        ) || "Direct play",
        ...(bandwidth ? [bandwidth] : []),
      ].filter(Boolean),
    };
  },
  npm: (d, now) => {
    const days = d.soonest && now !== null ? Math.max(0, Math.floor((d.soonest.expiresAt - now) / DAY)) : null;
    return {
      center: String(d.enabled),
      caption: "proxy hosts",
      alert: d.expired > 0 || d.offline > 0,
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
    return {
      center: String(d.streamCount),
      caption: "streams",
      // The share of streams that are transcoding: the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      alert: d.transcodeCount > 0 && d.transcodeCount === d.streamCount,
      trouble: d.transcodeCount > 0 && d.transcodeCount === d.streamCount ? allTranscoding(d.streamCount) : undefined,
      lines: [
        top ? line(top.title) : `${plural(d.streamCount, "stream")} active`,
        line([top?.user, d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : null].filter(Boolean).join(" · ")) ||
          "Direct play",
      ].filter(Boolean),
    };
  },
  plex: (d) => {
    if (d.streamCount === 0)
      return { center: "0", caption: "streams", lines: ["Nothing playing", ...(d.version ? [`Plex ${d.version}`] : [])] };
    const top = d.sessions[0];
    return {
      center: String(d.streamCount),
      caption: "streams",
      // The share of streams that are transcoding: the CPU-cost read.
      ring: d.transcodeCount / d.streamCount,
      alert: d.transcodeCount > 0 && d.transcodeCount === d.streamCount,
      trouble: d.transcodeCount > 0 && d.transcodeCount === d.streamCount ? allTranscoding(d.streamCount) : undefined,
      lines: [
        top ? line(top.title) : `${plural(d.streamCount, "stream")} active`,
        line([top?.user, d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : null].filter(Boolean).join(" · ")) ||
          "Direct play",
      ].filter(Boolean),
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
    visual: d.series.length > 1 ? { kind: "spark", values: d.series } : undefined,
  }),
  unifi: (d) => {
    const { total, wireless, wired } = d.clients;
    const wan = d.internet.up
      ? `${d.internet.isp ?? "Online"}${d.internet.latencyMs != null ? ` · ${d.internet.latencyMs} ms` : ""}`
      : "Internet down";
    return {
      center: String(total),
      caption: "clients",
      ring: total > 0 ? wireless / total : undefined,
      alert: !d.internet.up || devicesDown(d.devices),
      trouble: unifiTrouble(d),
      lines: [`${wireless} wifi · ${wired} wired`, line(wan), unifiDevicesLine(d.devices)],
    };
  },
  gluetun: (d) => {
    const v = guardVerdict(d);
    const up = d.tunnel === "running";
    const client = d.guarding;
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
        ...(up && d.forwardedPort ? [`Port ${d.forwardedPort} forwarded`] : []),
      ],
    };
  },
  truenas: (d) => {
    const ratios = d.pools.map((p) => p.usedRatio ?? 0);
    const fullest = ratios.length > 0 ? Math.max(...ratios) : null;
    const totalFree = d.pools.reduce((sum, p) => sum + (p.free ?? 0), 0);
    const running = d.apps.filter((a) => a.running).length;
    const down = d.apps.length - running;
    const upgrades = d.apps.filter((a) => a.upgradeAvailable).length;
    const containers = d.apps.reduce((sum, a) => sum + (a.containers ?? 0), 0);
    const critical = d.alerts.some((a) => a.level === "critical");
    const lines = [
      `${plural(d.pools.length, "pool")}${totalFree > 0 ? ` · ${formatBytes(totalFree)} free` : ""}`,
    ];
    if (d.apps.length > 0)
      lines.push(
        `${running}/${d.apps.length} apps up${down > 0 ? ` · ${down} down` : ""}`
      );
    // Third line, in priority order: trouble, then updates, then scale.
    if (d.alerts.length > 0) lines.push(plural(d.alerts.length, "alert"));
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
  portainer: (d) => {
    const { running, stopped, unhealthy, total } = d.totals;
    return {
      center: String(running),
      caption: "running",
      ring: total > 0 ? running / total : undefined,
      alert: unhealthy > 0,
      trouble: unhealthy > 0 ? some(unhealthy, "container", "containers", "is", "are") + " unhealthy" : undefined,
      lines: [
        stopped > 0 ? `${stopped} stopped` : `${total} total`,
        ...(unhealthy > 0
          ? [`${unhealthy} unhealthy`]
          : d.endpoints.length > 1
            ? [`${plural(d.endpoints.length, "environment")}`]
            : []),
      ],
    };
  },
  docker: dockerGlance,
  ...liteGlances(),
};

// A lite integration's tile (#755): its first field as the headline, with a
// ring when that's a percentage, the rest as lines, and what its health
// rules found ahead of them. The same for every audience: the fields are
// what the definition chose to show. Its trouble is an `alert`, which puts
// it on the deck's list, its ring and the Overview, but `calm`: the
// headline is often the good number ("7 up" beside "1 monitor is down"),
// and drawn red it read as an alarm across a room.
export function liteGlance(d: LiteSnapshot): Glance {
  const [head, ...rest] = d.fields;
  const texts = d.trouble.map((t) => t.text);
  const trouble = texts.length === 0 ? undefined : texts.length === 1 ? texts[0] : `${texts[0]} (and ${texts.length - 1} more)`;
  const lines = [
    ...texts.map(line),
    ...rest.filter((f) => f.value !== null).map((f) => line(`${f.label} ${f.value}`)),
  ].slice(0, 3);
  // The headline's unit goes to its caption, so the number fits its badge:
  // "912 Mbps" reads 912 over "Mbps download".
  const [figure, ...unit] = (head?.value ?? "–").split(" ");
  const caption = lowerFirst(head?.label ?? "");
  return {
    center: figure,
    caption: unit.length > 0 ? `${unit.join(" ")} ${caption}` : caption,
    ...(d.share !== null ? { ring: d.share } : {}),
    ...(trouble ? { alert: true, calm: true, trouble } : {}),
    lines: lines.length > 0 ? lines : ["Connected"],
  };
}

function liteGlances(): { [K in LiteServiceId]: (d: LiteSnapshot) => Glance } {
  return Object.fromEntries(LITE_IDS.map((id) => [id, liteGlance])) as { [K in LiteServiceId]: (d: LiteSnapshot) => Glance };
}

// A Docker host's containers (#650): running against the total, the same
// on the Monitor and on a public tile, as the counts are all it shows.
function dockerGlance(d: ServiceSnapshotMap["docker"]): Glance {
  const { running, stopped, unhealthy, total } = d.totals;
  return {
    center: String(running),
    caption: "running",
    ring: total > 0 ? running / total : undefined,
    alert: unhealthy > 0,
    trouble: unhealthy > 0 ? some(unhealthy, "container", "containers", "is", "are") + " unhealthy" : undefined,
    lines: [stopped > 0 ? `${stopped} stopped` : `${total} total`, ...(unhealthy > 0 ? [`${unhealthy} unhealthy`] : [])],
  };
}

// Its health in a line: the errors, else the warnings, and a notice as
// neither (#491).
function arrHealthLine(d: ServiceSnapshotMap["sonarr"]): string[] {
  const errors = d.health.filter((h) => h.type === "error").length;
  const warnings = d.health.filter((h) => h.type === "warning").length;
  return errors > 0 ? [plural(errors, "error")] : warnings > 0 ? [plural(warnings, "warning")] : [];
}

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
  const { thisWeek, values } = arrWeek(d, now, timeZone);
  const visual: GlanceVisual = { kind: "days", values };

  const latest = d.recent[0];
  if (latest) {
    const ago = agoLabel(latest.at, now);
    return {
      center: String(thisWeek),
      caption: "this week",
      alert: errors > 0,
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
  return {
    center: "0",
    caption: "this week",
    alert: errors > 0,
    trouble: arrTrouble(d),
    lines: [
      d.upcoming.length > 0 ? `${d.upcoming.length} upcoming` : "No recent activity",
      ...arrHealthLine(d),
    ],
    visual,
  };
}

// --- Public views (#301) -----------------------------------------------------
//
// What a board tile set to "Everyone" shows. Each type spells out its public
// view here, built only from counts, ratios and states: never a hostname, a
// file or torrent name, a title, a user or requester name, a domain, an ISP or
// an error message. The admin glances above stay admin-only (the Monitor, and
// board tiles left at "Only me"). lib/widgets/integration-tiles.test.ts holds
// every type to this with snapshots full of identifying strings.

// The week of grabs and imports, over the viewer's last seven days, oldest
// first: each day's count, and each day's imports and grabs apart; their
// sum, and the week's grabs and imports. The tile's strip and the
// integration page's (#508), and every "this week" there is, counted from
// the same days (#702): from every grab and import of the week, else from
// the list's rows. Empty until mounted. The days are `timeZone`'s: the
// viewer's on their screens, the site's on a board tile built on the
// server (#752); without one, this runtime's.
export type ArrWeek = { thisWeek: number; values: number[]; split: [imported: number, grabbed: number][]; grabbed: number; imported: number };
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
  return { thisWeek, values, split, grabbed, imported };
};

const arrPublic = (d: ServiceSnapshotMap["sonarr"], now: number | null, timeZone?: string): Glance => {
  const { thisWeek, values } = arrWeek(d, now, timeZone);
  const counts = "grabbed or imported";
  return {
    center: String(thisWeek),
    caption: "this week",
    alert: d.health.some((h) => h.type === "error"),
    lines: [
      `${thisWeek} ${counts}`,
      d.upcoming.length > 0 ? `${d.upcoming.length} upcoming` : "Nothing upcoming",
    ],
    counts,
    visual: { kind: "days", values },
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
      ring: (downloading + seeding) / total,
      lines: [`↓ ${formatSpeed(d.downSpeed)}  ↑ ${formatSpeed(d.upSpeed)}`, `${seeding} seeding · ${paused} paused`],
    };
  },
  sonarr: arrPublic,
  radarr: arrPublic,
  seerr: (d) => ({
    center: String(d.processing),
    caption: "processing",
    lines: [`${d.pending} pending`, `${d.totalRequests} total`],
    visual: {
      kind: "segments",
      parts: [
        { value: d.pending, tone: "pending" },
        { value: d.processing, tone: "processing" },
        { value: d.available, tone: "available" },
      ],
    },
  }),
  tautulli: (d) =>
    d.streamCount === 0
      ? { center: "0", caption: "streams", lines: ["Nothing playing"] }
      : {
          center: String(d.streamCount),
          caption: "streams",
          ring: d.transcodeCount / d.streamCount,
          lines: [
            `${plural(d.streamCount, "stream")} active`,
            d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : "Direct play",
          ],
        },
  npm: (d) => ({
    center: String(d.enabled),
    caption: "proxy hosts",
    alert: d.expired > 0 || d.offline > 0,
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
          caption: "streams",
          ring: d.transcodeCount / d.streamCount,
          lines: [
            `${plural(d.streamCount, "stream")} active`,
            d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : "Direct play",
          ],
        },
  plex: (d) =>
    d.streamCount === 0
      ? { center: "0", caption: "streams", lines: ["Nothing playing"] }
      : {
          center: String(d.streamCount),
          caption: "streams",
          ring: d.transcodeCount / d.streamCount,
          lines: [
            `${plural(d.streamCount, "stream")} active`,
            d.transcodeCount > 0 ? plural(d.transcodeCount, "transcode") : "Direct play",
          ],
        },
  adguard: (d) => ({
    center: `${(d.blockedRatio * 100).toFixed(0)}%`,
    caption: "blocked",
    ring: d.blockedRatio,
    alert: !d.protectionEnabled,
    lines: [
      d.protectionEnabled ? `${formatCount(d.totalQueries)} queries` : "Protection off",
      ...(d.avgProcessingMs != null ? [`${d.avgProcessingMs.toFixed(0)} ms avg`] : []),
    ],
    visual: d.series.length > 1 ? { kind: "spark", values: d.series } : undefined,
  }),
  unifi: (d) => {
    const { total, wireless, wired } = d.clients;
    return {
      center: String(total),
      caption: "clients",
      ring: total > 0 ? wireless / total : undefined,
      alert: !d.internet.up || devicesDown(d.devices),
      lines: [`${wireless} wifi · ${wired} wired`, d.internet.up ? "Internet up" : "Internet down", unifiDevicesLine(d.devices)],
    };
  },
  // A visitor sees whether the VPN is up, and nothing of where it comes out.
  gluetun: (d) => {
    const up = d.tunnel === "running";
    return {
      center: up ? "VPN" : "!",
      caption: up ? "tunnel up" : "tunnel down",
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
      lines: [
        plural(d.pools.length, "pool"),
        ...(d.apps.length > 0 ? [`${running}/${d.apps.length} apps up`] : []),
        ...(d.alerts.length > 0 ? [plural(d.alerts.length, "alert")] : []),
      ],
    };
  },
  portainer: (d) => {
    const { running, stopped, unhealthy, total } = d.totals;
    return {
      center: String(running),
      caption: "running",
      ring: total > 0 ? running / total : undefined,
      alert: unhealthy > 0,
      lines: [stopped > 0 ? `${stopped} stopped` : `${total} total`, ...(unhealthy > 0 ? [`${unhealthy} unhealthy`] : [])],
    };
  },
  docker: dockerGlance,
  ...liteGlances(),
};

// A tile's whole content: its state and glance, ready to render. Built on
// the server for board tiles (#301), so a board never ships the snapshot.
// `warn`: its trouble is all amber, worth a look (#804); set by whoever
// builds the tile, from trouble.ts's worthALook.
export type TileContent = Glance & { state: ServiceState; warn?: boolean };

// One integration's tile for an audience: "admin" gets the Monitor's glance
// (and an error message when it can't connect), "public" the type's public
// view and nothing that came from the service itself when it fails.
export function tileContent(entry: MonitorEntry, now: number | null, audience: "admin" | "public", timeZone?: string): TileContent {
  const state = serviceState(entry);
  if (state === "disabled") return { state, center: "Off", caption: "", lines: ["Turned off"] };
  if (state === "unconfigured") return { state, center: "+", caption: "set up", lines: ["Not connected"] };
  if (state === "unreachable")
    return {
      state,
      center: "!",
      caption: "offline",
      alert: true,
      lines: [audience === "admin" ? (entry.error ?? "Can’t reach") : "Can’t reach"],
    };
  const table = (audience === "admin" ? GLANCES : PUBLIC_GLANCES)[entry.type] as (
    data: unknown,
    now: number | null,
    timeZone?: string
  ) => Glance;
  return { state, ...table(entry.data, now, timeZone) };
}

