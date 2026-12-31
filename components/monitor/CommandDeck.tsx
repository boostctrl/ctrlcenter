"use client";

import { useCallback, useState } from "react";
import { devicesDown } from "@/lib/services/unifi-devices";
import Link from "next/link";
import type { History } from "@/lib/monitor-history";
import { usePolling } from "@/components/usePolling";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import type { LiteSnapshot } from "@/lib/services/registry";
import { formatBytes, formatSpeed, formatUnraidUse, sizesWhole } from "@/lib/format";
import { INTEGRATIONS_PATH, integrationPath, STREAMS_PATH } from "@/lib/admin-nav";
import { countedElsewhere, liteStreams } from "@/lib/streams";
import { guardVerdict, portReaches } from "@/lib/vpn-guard";
import { SERVICE_LABELS } from "@/lib/services/ids";
import { arraySetUp } from "@/lib/services/unraid-health";
import { serviceTrouble } from "@/lib/service-errors";
import { serviceState, STATE_DOT, type ServiceState } from "./state";
import { containersWrong } from "./container-words";
import { arrWeek, tileContent } from "./glances";
import { formatCount, Glyph, Sparkline, TONE_TEXT, type Tone } from "./kit";
import { integrationTrouble, TROUBLE_ORDER, worstFirst, worthALook, type Trouble, type TroubleKind } from "./trouble";
import { useViewerZone } from "@/components/PrefsProvider";

// The Monitor's command deck (#520, after the health bar of #208 and #509):
// the whole homelab read at once, before the eye reaches any one tile. A
// status ring with one arc per integration, colored by its state (red where
// its tile alerts), around
// the count that are answering; beside it the verdict and the totals across
// services; under it whatever needs attention, each linking to the page
// that shows it. Everything is derived from the snapshot the tiles render,
// in the same state vocabulary, so an arc means what a tile's dot means.

const page = integrationPath;

const STATE_ARC: Record<ServiceState, string> = {
  live: "stroke-status-up",
  stale: "stroke-status-warning-mark",
  unreachable: "stroke-status-down",
  disabled: "text-fg/25",
  unconfigured: "text-fg/15",
};
const STATE_WORD: Record<ServiceState, string> = {
  live: "live",
  stale: "stale",
  unreachable: "offline",
  disabled: "off",
  unconfigured: "not set up",
};

// Those with no reading, in a word: offline, unless one of them answered,
// with an error, a refusal or a page that isn't its data (#1136).
const downWord = (errors: (string | null)[]) =>
  errors.some((e) => e !== null && serviceTrouble(e) !== "unreachable") ? "not working" : STATE_WORD.unreachable;

// The ring: an arc per integration in the configured order, a hairline
// inside it and a slow ring of ticks outside (stilled with the rest of the
// page's motion), and a glow in the verdict's color behind it all.
function StatusCore({
  entries,
  online,
  down,
  tone,
}: {
  entries: { label: string; state: ServiceState; alert: boolean; warn: boolean }[];
  down: string;
  online: number;
  tone: Tone;
}) {
  const R = 50;
  const C = 2 * Math.PI * R;
  const n = entries.length;
  const slot = n > 0 ? C / n : C;
  const gap = n > 1 ? Math.min(5, slot * 0.18) : 0;
  const glow = tone === "down" ? "bg-status-down" : tone === "warn" ? "bg-status-warning-mark" : tone === "up" ? "bg-status-up" : "bg-fg";
  return (
    <div
      role="img"
      // What the arcs' colours say too (#936): the count answering said
      // nothing of what's red or amber among them.
      aria-label={
        n > 0
          ? [
              `${online} of ${n} services answering`,
              // Counted as the legend beside it counts them.
              ...(
                [
                  [entries.filter((e) => e.state === "live" && e.alert).length, "need fixing"],
                  [entries.filter((e) => e.state === "live" && e.warn && !e.alert).length, "worth a look"],
                  [entries.filter((e) => e.state === "stale").length, "stale"],
                  [entries.filter((e) => e.state === "unreachable").length, down],
                ] as const
              ).map(([count, what]) => count > 0 && `${count} ${what}`),
            ]
              .filter(Boolean)
              .join(", ")
          : "No services connected"
      }
      className="relative mx-auto h-28 w-28 shrink-0 sm:h-44 sm:w-44 lg:h-48 lg:w-48"
    >
      <span aria-hidden className={`absolute inset-6 rounded-full opacity-25 blur-2xl forced-colors:hidden ${glow}`} />
      <svg aria-hidden viewBox="0 0 120 120" className="absolute inset-0 h-full w-full">
        <circle
          cx="60"
          cy="60"
          r="58"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="0.6 5.47"
          className="animate-spin-slow origin-center text-fg/30"
        />
        <circle cx="60" cy="60" r="41" fill="none" stroke="currentColor" strokeWidth="0.75" className="text-fg/15" />
        <g transform="rotate(-90 60 60)">
          {n === 0 ? (
            <circle cx="60" cy="60" r={R} fill="none" stroke="currentColor" strokeWidth="7" className="text-fg/10" />
          ) : (
            entries.map((e, i) => (
              <circle
                key={i}
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                strokeDasharray={`${(slot - gap).toFixed(2)} ${(C - slot + gap).toFixed(2)}`}
                strokeDashoffset={(-(i * slot) - gap / 2).toFixed(2)}
                // Red where its tile's gauge is: answering, but with trouble;
                // amber where its trouble is all worth a look (#804).
                className={`chart-motion ${e.alert ? "stroke-status-down" : e.warn ? "stroke-status-warning-mark" : STATE_ARC[e.state]}`}
              />
            ))
          )}
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        {/* Two figures of two digits are a little smaller on a phone's dial,
            which a wide font's ran over (#1267). */}
        <span className={`${n > 9 ? "text-2xl" : "text-3xl"} font-bold tracking-tight tabular-nums text-ink-90 sm:text-4xl`}>
          {online}
          {n > 0 && <span className="text-sm font-semibold text-ink-45 sm:text-lg">/{n}</span>}
        </span>
        <span className="mt-1.5 text-[10px] font-semibold tracking-[0.18em] text-ink-50 section-label">
          {n > 0 ? "online" : "connected"}
        </span>
      </div>
    </div>
  );
}

// `sums`: the integrations a total adds up, when it's two or more (#797). It
// opens their cards, where it linked to the first's page, which said a part
// of it. The ones it adds up, by id: not every one of their kinds, as one
// not reporting the figure, or turned off, isn't in it.
// `note`: a line under the rest on how it was counted, never in its tone.
type Vital = { label: string; value: string; sub?: string; note?: string; tone?: Tone; href: string; sums?: string[]; trend?: number[] };

// The reading each total's trend line follows over the last hour (#530),
// summed across the integrations of its type (the fullest pool for TrueNAS,
// and the fullest of those and Unraid's arrays, #1133).
// `as` adds a type's reading to another's line: Jellyfin's streams (#545)
// and Plex's own (#664) join Tautulli's in the one Streams total, and the
// lighter download clients' speeds qBittorrent's in Downloads (#1357).
const TREND: Partial<Record<MonitorEntry["type"], { key: string; combine: "sum" | "max"; as?: MonitorEntry["type"] }>> = {
  qbittorrent: { key: "down", combine: "sum" },
  transmission: { key: "down", combine: "sum", as: "qbittorrent" },
  deluge: { key: "down", combine: "sum", as: "qbittorrent" },
  sabnzbd: { key: "down", combine: "sum", as: "qbittorrent" },
  nzbget: { key: "down", combine: "sum", as: "qbittorrent" },
  tautulli: { key: "streams", combine: "sum" },
  jellyfin: { key: "streams", combine: "sum", as: "tautulli" },
  plex: { key: "streams", combine: "sum", as: "tautulli" },
  emby: { key: "streams", combine: "sum", as: "tautulli" },
  // DNS queries (#1441): AdGuard Home's, Pi-hole's and Technitium's.
  adguard: { key: "queries", combine: "sum" },
  pihole: { key: "queries-in-24-hours", combine: "sum", as: "adguard" },
  technitium: { key: "queries-in-24-hours", combine: "sum", as: "adguard" },
  unifi: { key: "clients", combine: "sum" },
  truenas: { key: "used", combine: "max" },
  unraid: { key: "used", combine: "max", as: "truenas" },
  portainer: { key: "running", combine: "sum" },
  docker: { key: "running", combine: "sum", as: "portainer" },
  seerr: { key: "pending", combine: "sum" },
};
// Empty for one on its way, whose room is kept (#1427).
type Trends = Partial<Record<MonitorEntry["type"], number[]>>;

// A lighter integration's field (#755), by the label its definition gives
// it, as a number: what the totals add of Pi-hole, Transmission and Deluge
// (#916). Null when it didn't say.
const liteNumber = (d: LiteSnapshot, label: string): number | null => d.fields.find((f) => f.label === label)?.number ?? null;


// The last hour of each trend, fetched once a minute for the integrations
// that answer. None for a type with fewer than two readings. Until the first
// fetch each is on its way.
function useTrends(snapshot: MonitorSnapshot): Trends {
  const [trends, setTrends] = useState<Trends | null>(null);
  const elsewhere = countedElsewhere(snapshot);
  const wanted = snapshot
    .filter((e) => TREND[e.type] && e.data !== null && !elsewhere.has(e.id))
    .map((e) => `${e.type}:${e.id}`)
    .join(",");
  const load = useCallback(
    async (signal: AbortSignal) => {
      const pairs = wanted ? wanted.split(",").map((w) => w.split(":") as [MonitorEntry["type"], string]) : [];
      const got = await Promise.all(
        pairs.map(async ([type, id]) => {
          try {
            const res = await fetch(`/api/monitor/${encodeURIComponent(id)}/history?range=hour`, { signal });
            return res.ok ? { type, history: (await res.json()) as History } : null;
          } catch {
            return null;
          }
        })
      );
      if (signal.aborted) return;
      // Combined per minute; a minute nobody recorded stays empty rather
      // than reading as zero.
      const combined: Partial<Record<MonitorEntry["type"], (number | null)[]>> = {};
      for (const hit of got) {
        if (!hit) continue;
        const rule = TREND[hit.type]!;
        const values = hit.history.series[rule.key];
        if (!values) continue;
        const line = rule.as ?? hit.type;
        const prev = combined[line];
        combined[line] = values.map((v, i) => {
          const p = prev?.[i] ?? null;
          if (v === null) return p;
          if (p === null) return v;
          return rule.combine === "max" ? Math.max(p, v) : p + v;
        });
      }
      // The line runs from the first reading to the last, holding its value
      // over a gap; it needs two readings to say anything.
      const next: Trends = {};
      for (const [type, values] of Object.entries(combined) as [MonitorEntry["type"], (number | null)[]][]) {
        const first = values.findIndex((v) => v !== null);
        const last = values.length - 1 - [...values].reverse().findIndex((v) => v !== null);
        if (first < 0 || last - first < 1) continue;
        let held = values[first] as number;
        next[type] = values.slice(first, last + 1).map((v) => (held = v ?? held));
      }
      setTrends(next);
    },
    [wanted]
  );
  usePolling(load, 60_000);
  if (trends) return trends;
  const types = wanted ? wanted.split(",").map((w) => w.split(":")[0] as MonitorEntry["type"]) : [];
  return Object.fromEntries(types.map((t) => [TREND[t]!.as ?? t, []]));
}

// The totals across every integration of a type (#300), for the types that
// have answered. One of a kind links to its page; two or more say what they
// sum (`sums`), and open their cards (#797).
// Exported for the unit tests.
// `timeZone` sets the days of an *arr's week: the viewer's (#752).
export function vitalsOf(snapshot: MonitorSnapshot, now: number | null, trends: Trends = {}, timeZone?: string): Vital[] {
  const ofType = <K extends MonitorEntry["type"]>(type: K) =>
    snapshot.filter((e): e is Extract<MonitorEntry, { type: K }> => e.type === type && e.data !== null);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  // Where a total leads: the page of the one it reads, or the cards of the
  // ones it adds up when it's several.
  const opens = (entries: readonly MonitorEntry[]): Pick<Vital, "href" | "sums"> =>
    entries.length > 1 ? { href: INTEGRATIONS_PATH, sums: entries.map((e) => e.id) } : { href: page(entries[0].id) };
  const out: Vital[] = [];
  // A right-now total (streams, speeds) counts only what answered this
  // time, and says how many didn't (#1136): a SABnzbd that stopped
  // answering kept adding its last "15 MiB/s" to Downloads, and an Emby
  // that was down was left out of Streams without a word.
  const answered = <E extends MonitorEntry>(entries: E[]) => entries.filter((e) => e.error === null);
  const quiet = (types: readonly MonitorEntry["type"][]) =>
    snapshot.filter((e) => types.includes(e.type) && e.configured && (e.data === null || e.error !== null));
  const unanswered = (n: number) => (n > 0 ? ` · ${n} not answering` : "");
  // "Not answering" only when none did: one that answered with no figure to
  // give isn't quiet (#1136's review).
  const noneAnswered = (types: readonly MonitorEntry["type"][]) => !snapshot.some((e) => types.includes(e.type) && e.data !== null && e.error === null);

  // Plex's streams, read directly (#664) or through Tautulli, and
  // Jellyfin's (#545) and Emby's (#1116), as one total; a server that several
  // of them read counts once, by one that answered.
  const elsewhere = countedElsewhere(snapshot);
  const px = answered(ofType("plex")).filter((e) => !elsewhere.has(e.id));
  const tt = answered(ofType("tautulli")).filter((e) => !elsewhere.has(e.id));
  const jf = answered(ofType("jellyfin")).filter((e) => !elsewhere.has(e.id));
  const embys = answered(ofType("emby")).filter((e) => !elsewhere.has(e.id)).map((e) => liteStreams(e.data!));
  const emby = embys.filter((n): n is ReturnType<typeof liteStreams> & { streams: number } => n.streams !== null);
  // Missed only where no other counts its streams. A Tautulli with nothing
  // read is taken to watch a Plex that answers, as one usually does.
  const quietStreams = quiet(["plex", "jellyfin", "emby", "tautulli"]).filter(
    (e) => !elsewhere.has(e.id) && !(e.type === "tautulli" && e.data === null && px.length > 0)
  ).length + (embys.length - emby.length); // One whose sessions couldn't be read, too.
  if (px.length || tt.length || jf.length || emby.length || quietStreams) {
    const media = [...px, ...tt, ...jf];
    const streams = sum(media.map((e) => e.data!.streamCount)) + sum(emby.map((n) => n.streams));
    const transcodes = sum(media.map((e) => e.data!.transcodeCount)) + sum(emby.map((n) => n.transcoding));
    const unsaid = sum(emby.map((n) => n.unsaid)) + sum(jf.map((e) => e.data!.unsaid ?? 0));
    const counted = media.length + emby.length > 0;
    out.push({
      label: "Streams",
      value: counted ? String(streams) : "–",
      sub: !counted
        ? "Not answering"
        : (streams === 0 ? "Nothing playing" : transcodes > 0 ? `${transcodes} transcoding` : unsaid > 0 ? "Playing now" : "All direct") + unanswered(quietStreams),
      // Every one of them together (#721).
      href: STREAMS_PATH,
      trend: trends.tautulli,
    });
  }
  // AdGuard's, Pi-hole's and Technitium's together (#916, #1131). Pi-hole's
  // health rules are its blocking being off or failed to start: protection
  // off either way. Pi-hole says the share it blocked, Technitium how many.
  // Those that answered, as Downloads has it, so the figure is where its line
  // ends: one that stops takes its queries out of both.
  const servers = ["adguard", "pihole", "technitium"] as const;
  const ag = answered(ofType("adguard"));
  const ph = answered(ofType("pihole")).filter((e) => liteNumber(e.data!, "Queries in 24 hours") !== null);
  const technitium = answered(ofType("technitium")).filter((e) => liteNumber(e.data!, "Queries in 24 hours") !== null);
  const quietDns = quiet(servers);
  if (!ag.length && !ph.length && !technitium.length) {
    if (quietDns.length && noneAnswered(servers)) out.push({ label: "DNS queries", value: "–", sub: "Not answering", ...opens(quietDns) });
  } else {
    const piQueries = (d: LiteSnapshot) => liteNumber(d, "Queries in 24 hours") ?? 0;
    const queries =
      sum(ag.map((e) => e.data!.totalQueries)) +
      sum(ph.map((e) => piQueries(e.data!))) +
      sum(technitium.map((e) => liteNumber(e.data!, "Queries in 24 hours") ?? 0));
    const blocked =
      sum(ag.map((e) => e.data!.totalQueries * e.data!.blockedRatio)) +
      sum(ph.map((e) => (piQueries(e.data!) * (liteNumber(e.data!, "Blocked") ?? 0)) / 100)) +
      sum(technitium.map((e) => liteNumber(e.data!, "Blocked") ?? 0));
    const windows = new Set([...ag.flatMap((e) => (e.data!.windowLabel ? [e.data!.windowLabel] : [])), ...(ph.length + technitium.length > 0 ? ["last 24 hours"] : [])]);
    const [window] = windows;
    const dnsWindow = quietDns.length > 0 ? "" : windows.size > 1 ? ", over different times" : window ? `\u00a0· ${window}` : "";
    // Whose, where others still block: "Protection off" said it of them all.
    // The share they blocked stays; over what time goes, for the room, as it
    // does where one isn't answering.
    const off = [...ag.filter((e) => !e.data!.protectionEnabled), ...ph.filter((e) => e.data!.trouble.length > 0)];
    const share = `${queries > 0 ? Math.round((blocked / queries) * 100) : 0}% blocked`;
    out.push({
      label: "DNS queries",
      value: formatCount(queries),
      // Each counts its last 24 hours, but an AdGuard Home set to keep
      // longer: then the total says so (#1136).
      sub:
        (off.length === 0
          ? `${share}${dnsWindow}`
          : off.length === ag.length + ph.length + technitium.length
            ? "Protection off"
            : `${off.length === 1 ? `${off[0].label} isn't` : `${off.length} aren't`} blocking. ${share}`) + unanswered(quietDns.length),
      tone: off.length > 0 ? "down" : undefined,
      ...opens([...ag, ...ph, ...technitium]),
      trend: trends.adguard,
    });
  }
  const un = ofType("unifi");
  if (un.length) {
    const down = un.some((e) => !e.data!.internet.up);
    // Past the devices each allows offline (#723).
    const lost = sum(un.filter((e) => devicesDown(e.data!.devices)).map((e) => e.data!.devices.disconnected));
    out.push({
      label: "Network",
      value: `${sum(un.map((e) => e.data!.clients.total))} clients`,
      sub: down ? "Internet down" : lost > 0 ? `${lost} device${lost === 1 ? "" : "s"} down` : "Internet up",
      tone: down ? "down" : lost > 0 ? "warn" : undefined,
      ...opens(un),
      trend: trends.unifi,
    });
  }
  const vpn = ofType("gluetun");
  if (vpn.length) {
    const verdicts = vpn.map((e) => guardVerdict(e.data!));
    const worst = verdicts.find((v) => v.level === "bad") ?? verdicts.find((v) => v.level === "warn") ?? verdicts[0];
    const first = vpn[0].data!;
    // Up, with nothing wrong but its port.
    const offPort = worst.level === "ok" ? vpn.find((e) => portReaches(e.data!) === false) : undefined;
    out.push({
      label: "VPN",
      value: verdicts.every((v) => v.headline === "Tunnel up") ? "Tunnel up" : "Tunnel down",
      sub: worst.unguarded
        ? "Torrents moving without it"
        : worst.exposed
          ? "Torrents not behind it"
          : worst.level === "bad"
            ? "Nothing gets out"
            : offPort
              ? `${offPort.data!.guarding!.label} isn't on its port`
              : (first.location ?? first.publicIp ?? "Connected"),
      tone: worst.level === "bad" ? "down" : worst.level === "warn" || offPort ? "warn" : undefined,
      href: page((offPort ?? vpn[verdicts.indexOf(worst)]).id),
    });
  }
  // TrueNAS's pools and Unraid's arrays (#1133), together: what's free
  // across them, and the fullest. An array counts by its own used share,
  // never a disk's: Unraid fills its data disks one after another by
  // design, so a full disk in an array with room is how it's meant to be.
  // An array that isn't started has no space to count, and says so; one
  // not set up yet isn't counted at all.
  const tn = ofType("truenas");
  const ur = ofType("unraid").filter((e) => arraySetUp(e.data!));
  if (tn.length || ur.length) {
    const pools = tn.flatMap((e) => e.data!.pools);
    const arrays = ur.map((e) => e.data!.array);
    const stopped = arrays.filter((a) => !a.started).length;
    const ratios = [...pools.map((p) => p.usedRatio ?? 0), ...arrays.filter((a) => a.started).map((a) => a.usedRatio ?? 0)];
    const fullest = ratios.length ? Math.max(...ratios) : null;
    // "Fullest pool" with TrueNAS's alone, "Array" with one Unraid's.
    const what = arrays.length === 0 ? "Fullest pool" : pools.length === 0 && arrays.length === 1 ? "Array" : "Fullest";
    // As its service shows it: Unraid's alone in TB, any of TrueNAS's in TiB.
    // With both, Unraid's is said in each, as its own card says TB and the
    // two didn't add up to the total (#1484).
    const size = pools.length === 0 ? formatUnraidUse : formatBytes;
    const arraysFree = sum(arrays.map((a) => a.free ?? 0));
    const note = pools.length > 0 && arraysFree > 0 ? sizesWhole(`Unraid's ${formatUnraidUse(arraysFree)} is ${formatBytes(arraysFree)}`) : null;
    out.push({
      label: "Storage",
      value: `${size(sum(pools.map((p) => p.free ?? 0)) + arraysFree)} free`,
      sub:
        stopped > 0
          ? `${stopped === 1 ? "An array" : `${stopped} arrays`} not started`
          : fullest !== null
            ? `${what} ${Math.round(fullest * 100)}%${what === "Array" ? " used" : ""}`
            : undefined,
      ...(note ? { note } : {}),
      tone: stopped > 0 || (fullest !== null && fullest >= 0.9) ? "down" : fullest !== null && fullest >= 0.8 ? "warn" : undefined,
      ...opens([...tn, ...ur]),
      trend: trends.truenas,
    });
  }
  // Portainer's environments, Docker's hosts (#650) and Unraid's own
  // containers (#1133), counted together: an Unraid whose Docker answered.
  const pt = [...ofType("portainer"), ...ofType("docker")];
  const urc = ofType("unraid").filter((e) => !e.data!.unread?.includes("containers"));
  if (pt.length || urc.length) {
    const totals: { running: number; total: number; unhealthy: number; restarting?: number }[] = [...pt.map((e) => e.data!.totals), ...urc.map((e) => e.data!.containerTotals)];
    const running = sum(totals.map((t) => t.running));
    const total = sum(totals.map((t) => t.total));
    const wrong = containersWrong({ unhealthy: sum(totals.map((t) => t.unhealthy)), restarting: sum(totals.map((t) => t.restarting ?? 0)) });
    out.push({
      label: "Containers",
      value: `${running}/${total}`,
      sub: wrong || "running",
      tone: wrong ? "down" : undefined,
      ...opens([...pt, ...urc]),
      // The trend is Portainer's and Docker's history: with Unraid's in the
      // total, it would end somewhere else.
      trend: urc.length ? undefined : trends.portainer,
    });
  }
  const sr = ofType("seerr");
  if (sr.length) {
    const pending = sum(sr.map((e) => e.data!.pending));
    out.push({
      // Seerr's, named apart from the proxies' requests a second (#1159).
      label: "Media requests",
      value: `${pending} waiting`,
      sub: `${sum(sr.map((e) => e.data!.processing))} processing`,
      ...opens(sr),
      trend: trends.seerr,
    });
  }
  // Lidarr's too (#1081), a lighter one, whose count is its service's last
  // seven days rather than the viewer's.
  const lidarrWeek = (e: ReturnType<typeof ofType<"lidarr">>[number]) => {
    const [grabbed, imported] = ["Grabbed this week", "Imported this week"].map((label) => liteNumber(e.data!, label));
    return grabbed === null || imported === null ? null : grabbed + imported;
  };
  const ld = ofType("lidarr").filter((e) => lidarrWeek(e) !== null);
  const answering = [...ofType("sonarr"), ...ofType("radarr")];
  const arrs = answering.filter((e) => !e.data!.unread?.includes("history"));
  const counted = [...arrs, ...ld];
  // The week's count keeps one's last reading, but one with none isn't in
  // it, and is said not to be (#1100: three Radarrs down, without a word).
  const unreadArrs = snapshot.filter((e) => (e.type === "sonarr" || e.type === "radarr" || e.type === "lidarr") && e.configured && e.data === null);
  // Nor is one that answered, but not for its week.
  const uncounted = [...answering.filter((e) => !arrs.includes(e)), ...ofType("lidarr").filter((e) => lidarrWeek(e) === null)];
  const missed = [...unreadArrs, ...uncounted];
  if (counted.length || missed.length) {
    const week = (at: number) => sum(arrs.map((e) => arrWeek(e.data!, at, timeZone).thisWeek)) + sum(ld.map((e) => lidarrWeek(e) ?? 0));
    out.push({
      label: "Library",
      // Empty until mounted: the week is counted in the viewer's zone.
      value: counted.length === 0 || now === null ? "–" : String(week(now)),
      sub: counted.length
        ? `grabbed or imported this week${unanswered(unreadArrs.length)}${uncounted.length ? ` · ${uncounted.length} not counted` : ""}`
        : uncounted.length
          ? "Couldn't read this week"
          : "Not answering",
      ...opens(counted.length ? counted : missed),
    });
  }
  // Last, as downloads are among the cards (#876). qBittorrent's,
  // Transmission's and Deluge's together (#916), and SABnzbd's and NZBGet's
  // (#1131), which have only a download speed: Usenet uploads nothing.
  const qb = answered(ofType("qbittorrent"));
  const tr = answered(ofType("transmission")).filter((e) => liteNumber(e.data!, "Down") !== null);
  const dl = answered(ofType("deluge")).filter((e) => liteNumber(e.data!, "Down") !== null);
  const usenet = answered([...ofType("sabnzbd"), ...ofType("nzbget")]).filter((e) => liteNumber(e.data!, "Down") !== null);
  const clients = ["qbittorrent", "transmission", "deluge", "sabnzbd", "nzbget"] as const;
  const quietDownloads = quiet(clients);
  if (qb.length || tr.length || dl.length || usenet.length || (quietDownloads.length && noneAnswered(clients))) {
    const lite = [...tr, ...dl, ...usenet];
    const rate = (label: string) => sum(lite.map((e) => liteNumber(e.data!, label) ?? 0));
    // "downloading", not "active", which Gluetun's page says of seeding
    // and stalled torrents too (#733). Transmission says only how many are
    // active, seeding among them, so with one the count is left out rather
    // than said short.
    const downloading = tr.length
      ? null
      : sum(qb.map((e) => e.data!.counts.downloading)) + sum(dl.map((e) => liteNumber(e.data!, "Downloading") ?? 0));
    // With Usenet alone, its queue, as an upload speed would always be 0.
    const torrents = qb.length + tr.length + dl.length > 0;
    const queued = sum(usenet.map((e) => liteNumber(e.data!, "In the queue") ?? 0));
    const counted = qb.length + lite.length > 0;
    out.push({
      label: "Downloads",
      value: counted ? `↓ ${formatSpeed(sum(qb.map((e) => e.data!.downSpeed)) + rate("Down"))}` : "–",
      sub: !counted
        ? "Not answering"
        : (torrents
            ? `↑ ${formatSpeed(sum(qb.map((e) => e.data!.upSpeed)) + rate("Up"))}${downloading === null ? "" : ` · ${downloading} downloading`}`
            : `${queued} in the queue`) + unanswered(quietDownloads.length),
      ...opens(counted ? [...qb, ...lite] : quietDownloads),
      trend: trends.qbittorrent,
    });
  }
  return out;
}

// A total's line in words, for a screen reader (#1482): where it's gone since
// it began, at most an hour ago.
export function trendSaid(trend: readonly number[]): string {
  const since = trend.length >= 55 ? "an hour ago" : `${trend.length - 1} minute${trend.length === 2 ? "" : "s"} ago`;
  const first = trend[0];
  const last = trend[trend.length - 1];
  const near = Math.abs(last - first) <= 0.05 * Math.max(Math.abs(first), Math.abs(last));
  return near ? `about as ${since}` : `${last > first ? "up from" : "down from"} ${since}`;
}

// How many totals to a row, so the last isn't alone on one: Downloads had a
// row to itself, three spaces empty beside it (#1136).
export function vitalColumns(n: number): string {
  if (n % 3 === 1) return n % 2 === 0 ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3 lg:grid-cols-4";
  return n % 4 === 1 ? "sm:grid-cols-3" : "sm:grid-cols-3 xl:grid-cols-4";
}

type Problem = { tone: "down" | "warn"; message: string; source: string; href: string };

// Names in a sentence: "Radarr", "Radarr and TrueNAS", "Radarr, TrueNAS
// and qBittorrent".
const namesSaid = (names: readonly string[]): string =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// Where the problems past the list's few are, so none goes unnamed (#743):
// ", from Radarr, TrueNAS and qBittorrent".
function hiddenFrom(rest: Problem[]): string {
  const names = [...new Set(rest.map((p) => p.source))];
  if (names.length === 0) return "";
  return `, from ${namesSaid(names)}`;
}

// The verdict's word on the integrations whose tiles are red for trouble of
// their own (#1072): "2 problems" named nothing, where the list under it
// does. Whose they are, the first few by name: "Prowlarr and Scrutiny need
// fixing", "Prowlarr, Scrutiny and 2 more need fixing".
const FIXING_NAMED = 3;
export function needFixing(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const shown = names.length > FIXING_NAMED ? [...names.slice(0, FIXING_NAMED - 1), `${names.length - FIXING_NAMED + 1} more`] : names;
  return `${namesSaid(shown)} ${names.length === 1 ? "needs" : "need"} fixing`;
}

// What an alert on the list is called: Unraid's amber ones are its
// warnings, not alerts (#1133), and Home Assistant's are its repairs and
// notifications (#651).
type AlertWord = "alert" | "warning" | NonNullable<Trouble["word"]>;
const alertWord = (t: { tone: "down" | "warn"; entry: MonitorEntry; word?: Trouble["word"] }): AlertWord =>
  t.word ?? (t.entry.type === "unraid" && t.tone === "warn" ? "warning" : "alert");

// The few problems the list shows (#804): the red first, up to five, and
// only when every red one is shown, up to three worth a look after them, so
// amber never takes the place of something that needs fixing. The rest are
// named under them. Exported for the unit tests.
const PROBLEM_CAP = 5;
const AMBER_ROOM = 3;
export function listedProblems(problems: Problem[]): { shown: Problem[]; rest: Problem[] } {
  const allRed = problems.filter((p) => p.tone === "down");
  const red = allRed.slice(0, PROBLEM_CAP);
  const amber = allRed.length > PROBLEM_CAP ? [] : problems.filter((p) => p.tone === "warn").slice(0, Math.max(AMBER_ROOM, PROBLEM_CAP - red.length));
  const shown = [...red, ...amber];
  return { shown, rest: problems.filter((p) => !shown.includes(p)) };
}

// What the deck says is wrong, each linking to the page that shows it: a
// VPN guard tripped, the TrueNAS alerts, any integration that can't be
// reached (#509) or that answered and refused its key (#704), whatever
// else turned a tile red, in its own words (#743), and a client's errored
// torrents (#722). The judgement is integrationTrouble's, which the
// Overview reads too. `attention` is the deck's red: anything red on the
// list, so the ring, the verdict and the list agree. `degraded` is its
// amber: an integration answering with old data, or anything amber on the
// list (torrents in error, an *arr that can't fetch, #804).
// Exported for the unit tests.
export function deckTrouble(
  snapshot: MonitorSnapshot,
  now: number | null = null
): {
  counts: Record<TroubleKind, number>;
  // Whose the alerts are, in the deck's order, and what they're called: "2
  // TrueNAS alerts", "1 Unraid alert", "2 Unraid warnings" (TrueNAS calls
  // its every level an alert; Unraid doesn't). By the kind of integration
  // where there's one of it, else by each one's name (#1138: "4 Unraid
  // alerts" for a Tower with three and a Backup with one).
  // TrueNAS's red ones are its critical ones: "1 TrueNAS alert" stood over a
  // card with 2, the other amber.
  alerts: { of: string; word: AlertWord; critical?: true; count: number }[];
  // The integrations whose own trouble turned their tile red, in order.
  fixing: string[];
  attention: boolean;
  degraded: boolean;
  problems: Problem[];
} {
  const stale = snapshot.filter((e) => serviceState(e) === "stale").length;
  // A red integration's amber trouble isn't listed: it's red, and says why.
  const found = snapshot.flatMap((e) => {
    const all = integrationTrouble(e, now);
    const isRed = all.some((t) => t.tone === "down");
    return all.filter((t) => !isRed || t.tone === "down").map((t) => ({ ...t, entry: e }));
  });
  const sorted = worstFirst(found);
  // A line that stands for several counts as them (Unraid's unread past
  // the latest it read).
  const weight = (list: { count?: number }[]) => list.reduce((n, t) => n + (t.count ?? 1), 0);
  const counts = Object.fromEntries(TROUBLE_ORDER.map((k) => [k, weight(found.filter((t) => t.kind === k))])) as Record<TroubleKind, number>;
  const single = (type: MonitorEntry["type"]) => snapshot.filter((e) => e.type === type && e.configured).length < 2;
  const alerting = found.flatMap((t) =>
    t.kind === "alert" ? [{ ...t, of: single(t.entry.type) ? SERVICE_LABELS[t.entry.type] : t.entry.label, called: alertWord(t), ...(t.entry.type === "truenas" && t.tone === "down" ? { critical: true as const } : {}) }] : []
  );
  return {
    counts,
    alerts: alerting
      .filter((t, i) => alerting.findIndex((x) => x.of === t.of && x.called === t.called) === i)
      .map(({ of, called, critical }) => ({ of, word: called, ...(critical ? { critical } : {}), count: weight(alerting.filter((t) => t.of === of && t.called === called)) })),
    // Not one whose alerts are said beside it: counted twice, they came to
    // more than the ring's.
    fixing: [...new Set(found.filter((t) => t.kind === "tile" && !alerting.some((a) => a.entry === t.entry)).map((t) => t.entry.label))],
    attention: found.some((t) => t.tone === "down"),
    degraded: stale > 0 || found.some((t) => t.tone === "warn"),
    problems: sorted.map((t) => ({
      tone: t.tone,
      message: t.message,
      source: t.entry.label,
      href: page(t.entry.id),
    })),
  };
}

// `onShowProblems` makes the list's "and N more" a button that shows the
// rest (#936): the Integrations page's Problems filter. `onShowSums` does
// the same for a total of several services (#797): the cards of the ones it
// adds up.
export default function CommandDeck({
  snapshot,
  now,
  onShowProblems,
  onShowSums,
}: {
  snapshot: MonitorSnapshot;
  now: number | null;
  onShowProblems?: () => void;
  onShowSums?: (label: string, ids: string[]) => void;
}) {
  const entries = snapshot.map((e) => ({
    label: e.label,
    state: serviceState(e),
    alert: tileContent(e, now, "admin").alert === true,
    warn: worthALook(e, now),
    red: integrationTrouble(e, now).some((t) => t.tone === "down"),
  }));
  const n = (s: ServiceState) => entries.filter((x) => x.state === s).length;
  const live = n("live");
  const stale = n("stale");
  const offline = n("unreachable");
  const down = downWord(snapshot.filter((e) => serviceState(e) === "unreachable").map((e) => e.error));
  const disabled = n("disabled");
  const connected = live + stale + offline;

  const { counts, alerts, fixing, attention, degraded, problems } = deckTrouble(snapshot, now);
  const tone: Tone = attention ? "down" : degraded ? "warn" : connected > 0 ? "up" : "muted";
  const verdict = attention
    ? "Attention needed"
    : degraded
      ? "Running degraded"
      : connected > 0
        ? "All systems normal"
        : "No integrations connected";
  const showProblems = (attention || degraded) && problems.length > 0;
  const listed = listedProblems(problems);
  const summary = attention
    ? [
        offline ? `${offline} ${down}` : null,
        counts.guard ? "VPN guard" : null,
        // A NAS's own alerts, the only ones counted here, said as whose
        // they are: "2 alerts" didn't say (#936). Unraid calls its own
        // notifications (#1133).
        ...alerts.map(({ of, word, critical, count }) => `${count} ${critical ? "critical " : ""}${of} ${word}${count === 1 ? "" : "s"}`),
        // A red tile for another reason (#743), said whose (#1072).
        needFixing(fixing),
      ]
        .filter(Boolean)
        .join(" · ")
    : connected === 0
      ? "Connect a service to get started."
      : `${connected} of ${snapshot.length} integrations connected`;
  const trends = useTrends(snapshot);
  const { timezone } = useViewerZone();
  const vitals = vitalsOf(snapshot, now, trends, timezone);
  // Live and worth a look counted apart, as the ring draws them (#804).
  // Answering, but red or worth a look: counted apart from the live ones.
  const red = entries.filter((x) => x.state === "live" && x.red).length;
  const amber = entries.filter((x) => x.state === "live" && x.warn && !x.red).length;
  const legend: [ServiceState, number][] = [
    ["live", live - red - amber],
    ["stale", stale],
    ["unreachable", offline],
    ["disabled", disabled],
  ];

  return (
    <section aria-label="System health" className="glass-card flex flex-col overflow-hidden [--surface-lift:0px]">
      {/* On a phone a smaller ring sits beside the verdict, so the numbers
          start on the first screen (#772). */}
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-5 gap-y-5 p-5 sm:grid-cols-1 sm:items-stretch sm:gap-x-10 sm:gap-y-6 sm:p-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-center lg:p-8">
        {/* A stale one's refresh is failing: it isn't answering (#1136:
            "49 of 49 services answering" beside "7 stale"). */}
        <StatusCore entries={entries} online={live} down={down} tone={tone} />

        <div className="contents sm:flex sm:min-w-0 sm:flex-col sm:gap-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-[0.18em] text-ink-50 section-label">System status</p>
              <h2 className={`mt-1 text-2xl font-bold tracking-tight sm:text-3xl ${tone === "muted" ? "text-ink-90" : TONE_TEXT[tone]}`}>
                {verdict}
              </h2>
              <p className="mt-1 text-sm text-ink-55">{summary}</p>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-60">
              {legend.map(
                ([state, count]) =>
                  count > 0 && (
                    <li key={state} className="inline-flex items-center gap-1.5">
                      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${STATE_DOT[state]}`} />
                      <span className="even-figures">
                        {count} {state === "unreachable" ? down : STATE_WORD[state]}
                      </span>
                    </li>
                  )
              )}
              {red > 0 && (
                <li className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-status-down" />
                  <span className="even-figures">{red} need fixing</span>
                </li>
              )}
              {amber > 0 && (
                <li className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-status-warning-mark" />
                  <span className="even-figures">{amber} worth a look</span>
                </li>
              )}
            </ul>
          </div>

          {vitals.length > 0 && (
            <ul className={`col-span-2 grid grid-cols-2 gap-2.5 sm:col-span-1 ${vitalColumns(vitals.length)}`}>
              {vitals.map((v) => {
                const look =
                  "flex h-full w-full flex-col rounded-[var(--control-radius)] border-l-2 border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)] bg-fg/[0.04] px-3.5 py-2.5 text-left transition-colors hover:bg-fg/[0.08]";
                const body = (
                  <>
                    <span className="block truncate text-[10px] font-semibold tracking-[0.14em] text-ink-50 section-label">
                      {v.label}
                    </span>
                    {/* Two lines on a phone's narrow tiles, not one cut short (#772). */}
                    <span className="mt-0.5 block text-lg font-semibold tracking-tight tabular-nums text-ink-90 max-sm:line-clamp-2 sm:truncate">
                      {v.value}
                    </span>
                    {/* Up to three lines at any width: Library's "grabbed or
                        imported this week" was cut short on a desktop's
                        four across (#878, #936), and "2 not answering"
                        after it on a phone (#1138). Balanced, so "week"
                        doesn't sit alone on the second (#1100). */}
                    {v.sub && (
                      <span className={`line-clamp-3 text-xs text-balance ${v.tone ? TONE_TEXT[v.tone] : "text-ink-50"}`}>
                        {v.sub}
                      </span>
                    )}
                    {v.note && <span className="text-xs text-balance text-ink-50">{v.note}</span>}
                    {/* The last hour, when there's a line to draw (#530). Its
                        room is there before it is: the list under the deck
                        moved down as the lines came (#1427). */}
                    {v.trend?.length === 0 && <span className="mt-1.5 h-5" />}
                    {v.trend && v.trend.length > 0 && (
                      <>
                        <Sparkline data={v.trend} points={60} area whole className="mt-1.5 h-5 w-full" />
                        <span className="sr-only">, {trendSaid(v.trend)}</span>
                      </>
                    )}
                  </>
                );
                const sums = v.sums;
                return (
                  <li key={v.label} className="min-w-0">
                    {/* A total of several shows their cards, here on the
                        page, where it opened the first one's (#797). */}
                    {sums && onShowSums ? (
                      <button type="button" onClick={() => onShowSums(v.label, sums)} className={look}>
                        {body}
                      </button>
                    ) : (
                      <Link href={v.href} className={look}>
                        {body}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {/* Nothing said what a line was of (#1482); once for all of them. */}
          {vitals.some((v) => v.trend) && (
            <p aria-hidden className={`col-span-2 -mt-3 text-xs text-ink-45 sm:col-span-1 sm:-mt-4 ${vitals.some((v) => v.trend?.length) ? "" : "invisible"}`}>
              Each line is its last hour.
            </p>
          )}
        </div>
      </div>

      {showProblems && (
        <ul className="divide-y divide-fg/[0.07] border-t border-fg/[0.07]">
          {listed.shown.map((p, i) => (
            <li key={`${p.href}-${i}`}>
              <Link
                href={p.href}
                className="flex items-center gap-3 px-6 py-3 transition-colors -outline-offset-2 hover:bg-fg/[0.03] lg:px-8"
              >
                <span className={`shrink-0 ${TONE_TEXT[p.tone]}`}>
                  <Glyph name={p.tone === "down" ? "error" : "alert"} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm text-ink-85" title={p.message}>
                    {/* The icon's color says how bad; a screen reader hears it (#518). */}
                    <span className="sr-only">{p.tone === "down" ? "Critical: " : "Warning: "}</span>
                    {p.message}
                  </span>
                  <span className="block text-xs text-ink-50">{p.source}</span>
                </span>
                <span className="shrink-0 text-ink-40">
                  <Glyph name="chevron" />
                </span>
              </Link>
            </li>
          ))}
          {listed.rest.length > 0 && (
            <li>
              {onShowProblems ? (
                // Pressed, by mouse or keyboard, it opens them all (#936).
                <button
                  type="button"
                  onClick={onShowProblems}
                  className="flex min-h-11 w-full items-center gap-3 px-6 py-2.5 text-left text-xs text-ink-60 transition-colors -outline-offset-2 hover:bg-fg/[0.03] hover:text-ink-85 lg:px-8"
                >
                  <span className="min-w-0 flex-1">
                    and {listed.rest.length} more{hiddenFrom(listed.rest)}
                  </span>
                  <span className="shrink-0 text-ink-40">
                    <Glyph name="chevron" />
                  </span>
                </button>
              ) : (
                <p className="px-6 py-2.5 text-xs text-ink-50 lg:px-8">
                  and {listed.rest.length} more{hiddenFrom(listed.rest)}
                </p>
              )}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
