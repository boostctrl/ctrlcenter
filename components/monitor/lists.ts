// A board card's list (#1232): what an integration's page lists first, a few
// rows of it, from the same snapshot its tile is made of. What's playing on a
// media server, what's coming to Sonarr and Radarr, Proxmox VE's nodes and
// busiest guests, Unraid's array, parity and disks, and the containers of a
// Docker host or a Portainer that are stopped or unhealthy.
//
// Rows have names in them, so who gets one goes by what the tile names to
// them (glances.ts): what's playing to those with that permission, the titles
// alone; the rest to an admin. What's coming to Sonarr and Radarr also goes to
// a member who may see it on the calendar (`releases`, #1487), as the calendar
// has it: a title, which episode, and when. Anyone else has no list (`listOf`
// is null) and gets the tile. lists.test.ts and
// lib/widgets/integration-tiles.test.ts hold every kind to that.
//
// No "use client": the server builds these, and only the rows reach a page.
import type { MonitorEntry } from "@/lib/monitor";
import { serviceState } from "@/lib/monitor-state";
import { formatBytes, formatUnraidSize, formatUnraidUse, uptimeLabel } from "@/lib/format";
import { LISTING_IDS, PLAYING_IDS, type ServiceId } from "@/lib/services/ids";
import type { LiteSnapshot, ServiceSnapshotMap } from "@/lib/services/registry";
import type { ArrUpcomingItem } from "@/lib/services/arr";
import type { ProxmoxGuest, ProxmoxNode } from "@/lib/services/proxmox";
import { guestId, haFailed, proxmoxPartsNotRead } from "@/lib/services/proxmox-health";
import type { ContainerHealth } from "@/lib/services/portainer";
import type { UnraidDisk } from "@/lib/services/unraid";
import { OPERATION_NAMES, arrayIssue, arraySetUp, arrayStateWords, crashedIssue, diskIssue, diskState, parityTimeLeft } from "@/lib/services/unraid-health";
import { METHOD_LABELS, streamMethodOf, type StreamMethod } from "@/lib/stream-method";
import { containersWrong, sinceRestart } from "./container-words";
import { arrComing, redWords, seesHealth, seesPlaying, tileContent, withRest, type TileView } from "./glances";
import type { GlyphName } from "./kit/glyphs";
import type { Tone } from "./kit/tone";
import { troubleLine } from "@/lib/service-errors";
import { amberWords, integrationTrouble, worthALook, type Trouble } from "./trouble";
import { diskHeat, durationLabel, fullness, parityPill, stoppedAt } from "./unraid-words";

export type ListRow = {
  key: string;
  title: string;
  // The line under it, in parts.
  facts: string[];
  // What it starts with: a glyph in its tone, or the day of `at`.
  lead: { glyph: GlyphName; tone: Tone } | "day";
  // When it's out, told in the viewer's zone; `whole` for a film's, a day
  // with no hour to it.
  at?: number | null;
  whole?: true;
  pill?: { tone: Tone; label: string };
  // At the row's end, under the pill: how far a stream has come.
  end?: string;
  bars?: { ratio: number; label?: string; tone?: Tone }[];
  // Its page in the service itself.
  href?: string;
};
export type ListContent = {
  // What it lists, beside the integration's name in the heading.
  of?: string;
  // What's wrong, or old, ahead of the rows: by count for anyone but an admin.
  notice?: { tone: "down" | "warn"; text: string };
  rows: ListRow[];
  // The line in the rows' place when there are none.
  empty?: string;
  // What the rows leave out, in a line under them.
  foot?: string;
};

// What only the list takes, read for it (lib/monitor.ts's listedContainers):
// the containers of a Portainer's environments that have one not running, by
// the environment's id. Null for one it couldn't list. `releases`: whether
// this viewer may read what's coming up, without being an admin (#1487), which
// lib/widgets/integration-tiles.ts says.
export type ListExtra = { containers?: Record<number, ListedContainer[] | null>; releases?: boolean };
export type ListedContainer = { name: string; state: string; status: string; health: ContainerHealth; project?: string };

export const STREAMS_LISTED = 5;
export const UPCOMING_LISTED = 5;
export const PROXMOX_LISTED = 8;
export const DISKS_LISTED = 8;
export const CONTAINERS_LISTED = 8;

const PLAYS: ReadonlySet<ServiceId> = new Set(PLAYING_IDS);
const LISTS: ReadonlySet<ServiceId> = new Set(LISTING_IDS);

const COMING: ReadonlySet<ServiceId> = new Set(["sonarr", "radarr"]);

// Whether this viewer's card of this kind can be a list, or is its tile.
export const seesList = (type: ServiceId, view: TileView, releases = false): boolean =>
  LISTS.has(type) && (view === "admin" || (PLAYS.has(type) && seesPlaying(view)) || (COMING.has(type) && releases));

const NBSP = "\u00a0";
const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
const percent = (r: number) => `${Math.round(r * 100)}%`;
const together = (s: string) => s.replace(/ /g, NBSP);
const words = (parts: (string | null | false | undefined)[]): string[] => parts.filter((p): p is string => typeof p === "string" && p !== "");
const line = (parts: (string | null | false | undefined)[]): string | undefined => words(parts).join(" · ") || undefined;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const uptime = (secs: number): string => `up${NBSP}${uptimeLabel(secs)}`;
function ago(at: number, now: number): string {
  const hours = Math.max(0, Math.round((now - at) / 3_600_000));
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h${NBSP}ago`;
  const days = Math.round(hours / 24);
  return days < 14 ? `${days}d${NBSP}ago` : `${Math.round(days / 7)}w${NBSP}ago`;
}

// --- What's playing ---

// "Severance · S02E10 · Cold Harbor" as its show and its episode: a long
// show's name cut short took the episode with it.
function episodeOf(title: string): [show: string, episode?: string] {
  const at = title.search(/ · S\d+E\d+/);
  return at > 0 ? [title.slice(0, at), title.slice(at + 3)] : [title];
}

type Stream = {
  title: string;
  user?: string;
  paused?: boolean;
  state?: string;
  playback?: "direct" | "transcode";
  method?: StreamMethod;
  progress?: number;
  player?: string;
};
const isPaused = (s: Stream) => s.paused === true || s.state === "paused";

// Those playing first, then the paused ones, as the tile has them. Who's
// watching, on what and how is an admin's to read, and leaves nothing in
// anyone else's.
function playing(sessions: Stream[], count: number, transcoding: number, admin: boolean, extra?: string | null): ListContent {
  if (count === 0) return { rows: [], empty: "Nothing playing" };
  const rows = [...sessions]
    .sort((a, b) => Number(isPaused(a)) - Number(isPaused(b)))
    .slice(0, STREAMS_LISTED)
    .map((s, i): ListRow => {
      const paused = isPaused(s);
      const method = streamMethodOf(s);
      // Buffering, say: an admin's, as the titles alone are anyone else's.
      const doing = admin && s.state && s.state !== "playing" && s.state !== "paused" ? capital(s.state) : paused ? "Paused" : "Playing";
      const [title, episode] = episodeOf(s.title);
      return {
        key: `${i}-${s.title}`,
        title,
        lead: { glyph: paused ? "pause" : "play", tone: paused ? "muted" : "up" },
        facts: admin ? words([episode, s.user, doing, s.player]) : words([episode, doing]),
        ...(admin && method ? { pill: { tone: method === "transcode" ? "info" : "muted", label: METHOD_LABELS[method] } } : {}),
        ...(admin && s.progress !== undefined ? { end: `${Math.round(s.progress)}%`, bars: [{ ratio: s.progress / 100, ...(paused ? { tone: "muted" as const } : {}) }] } : {}),
      };
    });
  const more = count - rows.length;
  return {
    rows,
    // A server that counts streams it names none of.
    ...(rows.length === 0 ? { empty: `${plural(count, "stream")} playing` } : {}),
    foot: line([rows.length > 0 && more > 0 && `and ${more} more`, transcoding > 0 && (count > 1 ? `${transcoding} of ${count} transcoding` : !admin && "Transcoding"), admin && extra]),
  };
}
function lightPlaying(d: LiteSnapshot, admin: boolean): ListContent {
  const transcoding = d.fields.find((f) => f.label === "Transcoding")?.number ?? 0;
  return playing(d.playing ?? [], d.fields[0].number ?? 0, transcoding, admin);
}

// --- What's coming up ---

// A link into the service is an admin's.
function upcoming(d: ServiceSnapshotMap["sonarr"], film: boolean, admin: boolean): ListContent {
  const coming = arrComing(d);
  // Episodes of a show out together are one row: "S01E09 to S01E10".
  const rows: { first: ArrUpcomingItem; last: ArrUpcomingItem }[] = [];
  let listed = 0;
  for (const u of d.upcoming) {
    const same = film ? undefined : rows.find((r) => r.first.title === u.title && r.first.at === u.at);
    if (same) same.last = u;
    else if (rows.length === UPCOMING_LISTED) break;
    else rows.push({ first: u, last: u });
    listed += 1;
  }
  const more = (coming ?? 0) - listed;
  return {
    rows: rows.map(({ first: u, last }, i) => ({
      key: `${i}-${u.title}-${u.subtitle}`,
      title: u.title,
      lead: "day",
      facts: last === u ? words([u.subtitle, u.name]) : [`${u.subtitle} to ${last.subtitle}`],
      at: u.at,
      ...(film ? { whole: true } : {}),
      ...(admin && u.href ? { href: u.href } : {}),
    })),
    empty: coming === null ? "Couldn't read its calendar" : "Nothing scheduled in the next two weeks",
    ...(more > 0 ? { foot: `and ${more} more in the next two weeks` } : {}),
  };
}

// --- Machines and disks ---

const memory = (d: Pick<ProxmoxNode, "mem" | "maxmem">) => (d.mem !== null && d.maxmem ? d.mem / d.maxmem : null);

function nodeRow(n: ProxmoxNode): ListRow {
  const mem = memory(n);
  const off = n.online === false;
  return {
    key: `node-${n.name}`,
    title: n.name,
    lead: { glyph: "server", tone: off ? "down" : "muted" },
    facts: off ? ["Its figures come back with it"] : words([n.uptime !== null && uptime(n.uptime), mem !== null && together(`${formatBytes(n.mem ?? 0)} of ${formatBytes(n.maxmem ?? 0)} memory`)]),
    ...(n.online === true ? {} : { pill: { tone: off ? "down" : "muted", label: off ? "Offline" : "Unknown" } }),
    ...(off
      ? {}
      : {
          bars: [
            ...(n.cpu !== null ? [{ ratio: n.cpu, label: `CPU ${percent(n.cpu)}`, tone: fullness(n.cpu) }] : []),
            ...(mem !== null ? [{ ratio: mem, label: `Memory ${percent(mem)}`, tone: fullness(mem) }] : []),
          ],
        }),
  };
}
function guestRow(g: ProxmoxGuest, nodes: number): ListRow {
  const mem = memory(g);
  const failed = haFailed(g);
  return {
    key: `guest-${g.id}`,
    title: g.name,
    lead: { glyph: "box", tone: failed ? "down" : g.running ? "up" : "muted" },
    facts: words([together(guestId(g)), nodes > 1 && g.node, g.running && g.cpu !== null && `CPU${NBSP}${percent(g.cpu)}`, g.running && mem !== null && `memory${NBSP}${percent(mem)}`]),
    ...(failed ? { pill: { tone: "down", label: "HA error" } } : g.running ? {} : { pill: { tone: "muted", label: capital(g.status) } }),
  };
}
// The nodes, an offline one first, then as many of the busiest guests as
// there's room for: at least three, where a cluster has more nodes than fit.
function machines(d: ServiceSnapshotMap["proxmox"]): ListContent {
  const busy = d.busiest ?? [];
  const nodes = [...d.nodes].sort((a, b) => Number(b.online === false) - Number(a.online === false));
  const shown = nodes.slice(0, PROXMOX_LISTED - Math.min(busy.length, 3));
  const guests = busy.slice(0, PROXMOX_LISTED - shown.length);
  const running = d.guests.running - guests.filter((g) => g.running).length;
  const stopped = d.guests.total - d.guests.running - guests.filter((g) => !g.running).length;
  const unread = d.unread?.includes("guests") === true;
  return {
    rows: [...shown.map(nodeRow), ...guests.map((g) => guestRow(g, d.nodes.length))],
    foot: line([
      nodes.length > shown.length && `${plural(nodes.length - shown.length, "more node")}`,
      unread ? proxmoxPartsNotRead(d).find((p) => /guest|VM/i.test(p.line))?.line ?? "Its guests weren't read" : running > 0 && `${running} more running`,
      !unread && stopped > 0 && `${stopped} stopped`,
      !unread && d.guests.total === 0 && "No guests",
    ]),
  };
}

function diskRow(d: UnraidDisk, parity: ServiceSnapshotMap["unraid"]["parity"]): ListRow {
  const heat = diskHeat(d);
  const issue = diskIssue(d, parity) !== null;
  const state = diskState(d, parity);
  const used = d.fsSize && d.fsUsed !== null ? d.fsUsed / d.fsSize : null;
  return {
    key: `disk-${d.id || d.name}`,
    title: d.label,
    lead: { glyph: "disk", tone: issue ? "down" : (heat.tone ?? "muted") },
    facts: words([
      used !== null ? `${percent(used)} used${d.fsFree !== null ? `, ${together(formatUnraidUse(d.fsFree))} free` : ""}` : d.size !== null && together(`${formatUnraidSize(d.size)} ${d.ssd ? "SSD" : "HDD"}`),
      d.temperature !== null ? `${d.temperature}°C` : d.spunDown && d.device ? "spun down" : null,
    ]),
    ...(state
      ? { pill: { tone: "down", label: state.pill } }
      : d.errors > 0
        ? { pill: { tone: "down", label: plural(d.errors, "error") } }
        : heat.tone === "down"
          ? { pill: { tone: "down", label: "Hot" } }
          : used !== null && fullness(used) === "down"
            ? { pill: { tone: "down", label: "Nearly full" } }
            : heat.tone
              ? { pill: { tone: "warn", label: "Warm" } }
              : {}),
    ...(used !== null ? { bars: [{ ratio: used, tone: fullness(used) }] } : {}),
  };
}

// The array, its parity, then each disk with files on it, those in trouble
// first, then those that run hot or are nearly full. A parity disk has a row
// of its own only when something's wrong with it: the parity's says the
// rest, and the foot how many there are.
function storage(d: ServiceSnapshotMap["unraid"], now: number): ListContent {
  const { array: a, parity: p } = d;
  const unread = (part: string) => (d.unread as string[] | undefined)?.includes(part) === true;
  const parities = d.disks.filter((x) => x.kind === "parity");
  const going = p.running || p.paused;
  const setUp = arraySetUp(d);
  const array: ListRow = {
    key: "array",
    title: "Array",
    lead: { glyph: "server", tone: arrayIssue(d) || fullness(a.usedRatio ?? 0) === "down" ? "down" : "muted" },
    facts: a.started
      ? words([a.used !== null && a.size !== null && together(`${formatUnraidUse(a.used)} of ${formatUnraidSize(a.size)}`), a.free !== null && together(`${formatUnraidUse(a.free)} free`)])
      : [arrayStateWords(a.state)],
    ...(a.started ? (a.usedRatio !== null ? { end: percent(a.usedRatio), bars: [{ ratio: a.usedRatio, tone: fullness(a.usedRatio) }] } : {}) : { pill: { tone: setUp ? ("down" as const) : ("muted" as const), label: setUp ? "Stopped" : "Not set up" } }),
  };
  const pill = parityPill(p);
  const ended = stoppedAt(p);
  const last = p.startedAt !== null ? ago(p.startedAt, now) : null;
  const parity: ListRow = {
    key: "parity",
    title: going ? OPERATION_NAMES[p.operation] : "Parity",
    lead: { glyph: "check", tone: pill.tone === "down" ? "down" : "muted" },
    facts: unread("parity")
      ? ["Couldn't be read"]
      : going
        ? words([`${p.progress ?? 0}%`, parityTimeLeft(p, d.disks)?.replaceAll(" ", NBSP), p.speed !== null && p.running && together(`${p.speed} MB/s`)])
        : [ended ? `${ended}${last ? `, ${last}` : ""}` : last ? `Checked ${last}${p.duration ? `, took ${durationLabel(p.duration)}` : ""}` : "Never checked"],
    ...(unread("parity") ? {} : { pill }),
    ...(going ? { bars: [{ ratio: (p.progress ?? 0) / 100, tone: "info" as const }] } : {}),
  };
  const none = parities.length === 0 && !unread("disks:parity");
  const troubled = (x: UnraidDisk) => diskIssue(x, p) !== null;
  const RANKS: Partial<Record<Tone, number>> = { down: 2, warn: 1 };
  const rankOf = (x: UnraidDisk) =>
    troubled(x) || x.errors > 0 ? 3 : Math.max(RANKS[diskHeat(x).tone ?? "muted"] ?? 0, x.fsSize && x.fsUsed !== null ? (RANKS[fullness(x.fsUsed / x.fsSize) ?? "muted"] ?? 0) : 0);
  const disks = d.disks.filter((x) => x.kind !== "parity" || troubled(x)).sort((x, y) => rankOf(y) - rankOf(x));
  const shown = disks.slice(0, DISKS_LISTED);
  const quiet = parities.filter((x) => !troubled(x)).length;
  return {
    rows: [array, ...(none && !going ? (setUp ? [{ key: "parity", title: "Parity", lead: { glyph: "check", tone: "muted" }, facts: ["No parity disk protects the array"] } satisfies ListRow] : []) : [parity]), ...shown.map((x) => diskRow(x, p))],
    foot: line([disks.length > shown.length && `and ${plural(disks.length - shown.length, "more disk")}`, quiet > 0 && `${plural(quiet, "parity disk")} with nothing wrong`]),
  };
}

// --- Containers ---

// What stands in the way of "all running", the worst first: failing its
// health check or restarting over and over (#1528), stopped by something going
// wrong, neither running nor stopped, then stopped cleanly.
const STOPPED = new Set(["exited", "dead", "created"]);
const rankOf = (c: ListedContainer): number => (c.health === "unhealthy" || c.health === "restarting" ? 0 : c.health === "stopped" ? 1 : STOPPED.has(c.state) ? 3 : 2);
const well = (c: ListedContainer) => c.state === "running" && c.health !== "unhealthy" && c.health !== "restarting";

function containerRow(c: ListedContainer & { where?: string }, i: number): ListRow {
  const pill: ListRow["pill"] =
    c.health === "unhealthy"
      ? { tone: "down", label: "Unhealthy" }
      : c.health === "restarting"
        ? { tone: "down", label: "Keeps restarting" }
        : STOPPED.has(c.state)
          ? { tone: c.health === "stopped" ? "warn" : "muted", label: "Stopped" }
          : { tone: "warn", label: capital(c.state || "Unknown") };
  // Docker ends its line with what the pill says: "Up 3 hours (unhealthy)".
  const said = c.status.toLowerCase().endsWith(` (${pill.label.toLowerCase()})`) ? c.status.slice(0, -pill.label.length - 3) : c.status;
  const status = c.health === "restarting" ? sinceRestart(said) : said;
  return { key: `${i}-${c.name}`, title: c.name, lead: { glyph: "box", tone: pill.tone }, facts: words([c.where, c.project, status]), pill };
}
// `rest`: rows for what couldn't be listed.
function containers(all: (ListedContainer & { where?: string })[], totals: { running: number; total: number }, rest: ListRow[] = []): ListContent {
  if (totals.total === 0) return { rows: [], empty: "No containers" };
  const unwell = all.filter((c) => !well(c)).sort((a, b) => rankOf(a) - rankOf(b) || a.name.localeCompare(b.name));
  const rows = [...unwell.slice(0, CONTAINERS_LISTED).map(containerRow), ...rest];
  const more = unwell.length - Math.min(unwell.length, CONTAINERS_LISTED);
  if (rows.length === 0)
    return {
      rows,
      empty: totals.running >= totals.total ? (totals.total === 1 ? "Its one container is running" : `All ${totals.total} containers are running`) : `${totals.running} of ${plural(totals.total, "container")} running`,
    };
  return { rows, foot: line([more > 0 && `and ${more} more`, `${totals.running} running`]) };
}
// Whether a Portainer's environment has a container that isn't running well,
// by its counts: those are listed.
export const hasUnwell = (e: ServiceSnapshotMap["portainer"]["endpoints"][number]): boolean => e.hasSnapshot && e.id > 0 && (e.unhealthy > 0 || e.total > e.running);
// A Portainer's, from each environment listed; one with trouble that couldn't
// be is a row of its own, by its counts.
function environments(d: ServiceSnapshotMap["portainer"], lists: NonNullable<ListExtra["containers"]>): ListContent {
  const several = d.endpoints.length > 1;
  const read = d.endpoints.flatMap((e) => (lists[e.id] ? [{ e, list: lists[e.id]! }] : []));
  const unread = d.endpoints.filter((e) => hasUnwell(e) && !lists[e.id]);
  // Over the rows, as nothing is known of what's on it (#1487).
  const silent = d.endpoints.filter((e) => !e.hasSnapshot);
  const all = read.flatMap(({ e, list }) => list.map((c) => ({ ...c, ...(several ? { where: e.name } : {}) })));
  // Those listed are counted from their lists: Portainer's own counts are
  // some minutes old.
  const before = read.reduce((t, { e }) => ({ running: t.running + e.running, total: t.total + e.total }), { running: 0, total: 0 });
  const totals = {
    running: d.totals.running - before.running + all.filter((c) => c.state === "running").length,
    total: d.totals.total - before.total + all.length,
  };
  const body = containers(
    all,
    totals,
    unread.map((e) => ({
      key: `environment-${e.id}`,
      title: e.name,
      lead: { glyph: "server", tone: containersWrong(e) ? "down" : "warn" },
      facts: words([e.stopped > 0 && `${e.stopped} stopped`, containersWrong(e), "its containers couldn't be listed"]),
    }))
  );
  if (silent.length === 0) return body;
  return { ...body, notice: { tone: "warn", text: silent.length === 1 ? `${silent[0].name} isn’t reporting` : `${silent.length} environments aren’t reporting` } };
}

// --- One integration's ---

function bodyOf(entry: MonitorEntry & { data: unknown }, now: number, admin: boolean, extra: ListExtra): ListContent {
  switch (entry.type) {
    case "plex":
    case "jellyfin": {
      const d = entry.data as ServiceSnapshotMap["plex"];
      return playing(d.sessions, d.streamCount, d.transcodeCount, admin);
    }
    case "tautulli": {
      const d = entry.data as ServiceSnapshotMap["tautulli"];
      const kbps = d.totalBandwidthKbps;
      return playing(d.sessions, d.streamCount, d.transcodeCount, admin, kbps ? together(`${(kbps / 1000).toFixed(kbps >= 10_000 ? 0 : 1)} Mbps`) : null);
    }
    case "sonarr":
    case "radarr":
      return upcoming(entry.data as ServiceSnapshotMap["sonarr"], entry.type === "radarr", admin);
    case "proxmox":
      return machines(entry.data as ServiceSnapshotMap["proxmox"]);
    case "unraid":
      return storage(entry.data as ServiceSnapshotMap["unraid"], now);
    case "docker": {
      const d = entry.data as ServiceSnapshotMap["docker"];
      return containers(d.containers, d.totals);
    }
    case "portainer":
      return environments(entry.data as ServiceSnapshotMap["portainer"], extra.containers ?? {});
    default:
      return lightPlaying(entry.data as LiteSnapshot, admin);
  }
}

// What a kind's list is of, for its heading.
export function listCaption(type: ServiceId): string {
  if (PLAYS.has(type)) return "What’s playing";
  if (COMING.has(type)) return "Coming up";
  if (type === "proxmox") return "Nodes and guests";
  return type === "unraid" ? "Array and disks" : "Containers";
}

// What's wrong that no row says, for the admin: red before amber.
function noticeOf(entry: MonitorEntry, now: number): ListContent["notice"] {
  if (entry.type === "docker" || entry.type === "portainer") return undefined;
  // What turns Unraid's tile red is its array's, its parity's or a disk's,
  // each a row here, but for a VM that crashed.
  const crashed = entry.type === "unraid" && entry.data ? crashedIssue(entry.data) : null;
  const list: Pick<Trouble, "tone" | "message" | "count">[] = [
    ...(crashed ? [{ tone: "down" as const, message: crashed.says }] : []),
    ...integrationTrouble(entry, now).filter((t) => !(entry.type === "unraid" && t.kind === "tile")),
  ];
  const first = list.find((t) => t.tone === "down") ?? list[0];
  if (!first) return undefined;
  return { tone: first.tone, text: withRest(first.message, list.reduce((n, t) => (t === first ? n : n + (t.count ?? 1)), 0)) };
}

// The same for anyone else, in the words their tile and its dot have for it
// (#1487: a card of figures said "1 download stuck", and as a list nothing):
// how many, never what.
function othersNotice(entry: MonitorEntry, now: number, view: TileView): ListContent["notice"] {
  const tile = tileContent(entry, now, view);
  if (tile.alert) return { tone: "down", text: redWords(tile) };
  return seesHealth(view) && worthALook(entry, now) ? { tone: "warn", text: amberWords(entry, now) } : undefined;
}

// The list for a viewer, or null where theirs is the tile. What it says when
// the service can't be read is what the tile says of it to them.
export function listOf(entry: MonitorEntry, now: number, view: TileView, extra: ListExtra = {}): ListContent | null {
  if (!seesList(entry.type, view, extra.releases)) return null;
  const state = serviceState(entry);
  if (state !== "live" && state !== "stale") {
    const tile = tileContent(entry, now, view);
    // As the Integrations page's list has it: "Can't reach it: Connection
    // refused", where a tile has the one under a dial that says the other.
    if (state === "unreachable" && view === "admin") return { rows: [], notice: { tone: "down", text: troubleLine(entry.error) } };
    // Anyone else is told who can do something about it (#1487).
    const text = state === "unreachable" && view !== "admin" ? `${tile.lines[0]}. An admin can see why.` : tile.lines[0];
    return tile.alert ? { rows: [], notice: { tone: "down", text } } : { rows: [], empty: text };
  }
  const admin = view === "admin";
  const body = bodyOf(entry as MonitorEntry & { data: unknown }, now, admin, extra);
  const notice: ListContent["notice"] =
    state === "stale"
      ? { tone: "warn", text: admin ? tileContent(entry, now, view).lines[0] : "Its last reading, not up to date" }
      : admin
        ? (body.notice ?? noticeOf(entry, now))
        : othersNotice(entry, now, view);
  // `empty` only where there's nothing to list.
  const { empty, foot, rows } = body;
  return { of: listCaption(entry.type), rows, ...(notice ? { notice } : {}), ...(rows.length === 0 && empty ? { empty } : {}), ...(foot ? { foot } : {}) };
}
