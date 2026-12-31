// Typed client for the Tautulli v2 API (#195). Server-side only — calls
// happen inside admin-gated routes via the monitor cache, and the API key
// never reaches the browser. Tautulli takes the key as an `apikey` query
// parameter and answers every command on one endpoint (/api/v2?cmd=…);
// errors come back as HTTP 200 with response.result = "error".
//
// The card answers "who's watching Plex right now": stream count, total
// bandwidth, and a capped list of sessions with progress and whether each
// one is direct play or a transcode.

import {
  ServiceError,
  serviceBase,
  serviceJson,
  runProbe,
  type ProbeResult,
} from "./http";
import { createHash } from "node:crypto";
import { globalSingleton } from "../singleton";
import { tautulliStreamMethod, type StreamMethod, type StreamReason } from "../stream-method";
import { bandwidthOf, STREAMS_KEPT, tautulliDetails, type Bandwidth, type StreamDetails } from "../stream-details";

export type TautulliConfig = { url: string; apiKey: string };

export type TautulliSession = {
  user: string;
  title: string;
  state: "playing" | "paused" | "buffering";
  // Direct play and direct stream both count as "direct" — the interesting
  // signal is whether the server is burning CPU on a transcode.
  playback: "direct" | "transcode";
  // How it plays, and why it isn't direct play (#721).
  method?: StreamMethod;
  reasons?: StreamReason[];
  // Completion 0..100.
  progress: number;
  quality: string;
  // The device and app playing it, and whether it's outside the network.
  player: string;
  remote: boolean;
  // Its bandwidth and quality, and what converts it (#802).
  details?: StreamDetails;
  // On the page only (#522): the item's page in Tautulli.
  href?: string;
};

export type TautulliSnapshot = {
  streamCount: number;
  transcodeCount: number;
  // How many are paused, where it plays more than it lists: those listed say
  // it otherwise (pausedOf).
  pausedCount?: number;
  // Total streaming bandwidth in kbps; null when Tautulli doesn't report it.
  totalBandwidthKbps: number | null;
  // The same from the streams themselves, with how many of them say (#802).
  bandwidth?: Bandwidth;
  sessions: TautulliSession[];
  // The Plex server it watches, by its machine identifier (#664), so a Plex
  // integration for the same server is counted instead in the Streams
  // total; "" or absent when unread.
  server?: string;
};

export const TAUTULLI_SESSION_CAP = STREAMS_KEPT;

// One row of recent watch history (the detail page, #223): who watched what and
// when, and whether it was a transcode.
export type TautulliHistoryItem = {
  user: string;
  title: string;
  // When it was watched (epoch ms), or null when Tautulli omitted the date.
  at: number | null;
  playback: "direct" | "transcode";
  href?: string;
};

// The detail payload: the live activity snapshot plus a page of recent history.
export type TautulliDetail = TautulliSnapshot & {
  history: TautulliHistoryItem[];
  // The last 30 days in numbers, each list empty when Tautulli didn't
  // answer for it (#525).
  stats: TautulliStats;
};
export type TautulliStats = {
  topUsers: { name: string; plays: number; seconds: number }[];
  platforms: { name: string; plays: number }[];
  libraries: { name: string; kind: string; count: number }[];
  // Plays per day over the last two weeks, oldest first.
  playsByDay: { day: string; tv: number; movies: number; music: number }[];
};
export const TAUTULLI_STATS_DAYS = 30;
const STAT_ROWS = 5;

// How many recent history rows the detail page pulls.
export const TAUTULLI_HISTORY_CAP = 15;

// --- Raw API shapes (only the fields the snapshot uses). Tautulli reports
// most numbers as strings ("2", "42.5"), so everything goes through num(). ---

type RawEnvelope<T> = {
  response?: { result?: string; message?: string | null; data?: T };
};
type RawActivity = {
  stream_count?: unknown;
  total_bandwidth?: unknown;
  sessions?: RawSession[];
};
type RawSession = {
  friendly_name?: string;
  user?: string;
  full_title?: string;
  // What full_title is made from, to word it as Plex does (#1170).
  media_type?: string;
  title?: string;
  grandparent_title?: string;
  parent_media_index?: unknown;
  media_index?: unknown;
  year?: unknown;
  state?: string;
  transcode_decision?: string;
  video_decision?: string;
  audio_decision?: string;
  subtitle_decision?: string;
  progress_percent?: unknown;
  quality_profile?: string;
  rating_key?: unknown;
  player?: string;
  platform?: string;
  location?: string;
};
type RawHistory = { data?: RawHistoryRow[] };
type RawHistoryRow = Pick<RawSession, "full_title" | "media_type" | "title" | "grandparent_title" | "parent_media_index" | "media_index" | "year"> & {
  friendly_name?: string;
  user?: string;
  // Tautulli returns the watch time as a unix timestamp in seconds.
  date?: unknown;
  transcode_decision?: string;
  rating_key?: unknown;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

// What's playing, or was, worded as Plex words it (#1170: Plex said "Severance ·
// S02E10 · Cold Harbor" where Tautulli's full_title says "Severance - Cold
// Harbor", and "Dune: Part Two (2024)" without the year): an episode by its
// series and number, a film by its year, a song by its artist. Anything
// else, or a session without the parts, keeps Tautulli's full title.
export function sessionTitle(s: Pick<RawSession, "full_title" | "media_type" | "title" | "grandparent_title" | "parent_media_index" | "media_index" | "year">): string {
  const full = s.full_title?.trim() || "(unknown)";
  const name = s.title?.trim();
  if (!name) return full;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (s.media_type === "episode") {
    const season = num(s.parent_media_index);
    const episode = num(s.media_index);
    const code = season !== null && episode !== null ? `S${pad(season)}E${pad(episode)}` : "";
    return [s.grandparent_title?.trim(), code, name].filter(Boolean).join(" · ");
  }
  if (s.media_type === "movie") {
    const year = num(s.year);
    return year ? `${name} (${year})` : name;
  }
  if (s.media_type === "track") return [s.grandparent_title?.trim(), name].filter(Boolean).join(" · ");
  return full;
}

// Exported for the unit tests: fold get_activity's data into the snapshot.
// An item's page in Tautulli, from its Plex rating key.
const infoLink = (base: string | undefined, key: unknown): { href?: string } => {
  const k = typeof key === "number" ? String(key) : typeof key === "string" ? key.trim() : "";
  return base && /^\d{1,12}$/.test(k) ? { href: `${base}/info?rating_key=${k}` } : {};
};

export function mapTautulliActivity(raw: unknown, base?: string): TautulliSnapshot {
  const data = (raw ?? {}) as RawActivity;
  const rows = Array.isArray(data.sessions) ? data.sessions : [];
  const details = rows.map(tautulliDetails);
  const away = (s: RawSession) => s.location === "wan";
  const bandwidth = bandwidthOf(rows.map((s, i) => ({ details: details[i], remote: away(s) })));
  const sessions = rows.slice(0, TAUTULLI_SESSION_CAP).map(
    (s, i): TautulliSession => ({
      user: s.friendly_name?.trim() || s.user?.trim() || "(unknown)",
      title: sessionTitle(s),
      state:
        s.state === "paused"
          ? "paused"
          : s.state === "buffering"
            ? "buffering"
            : "playing",
      playback: s.transcode_decision === "transcode" ? "transcode" : "direct",
      ...tautulliStreamMethod(s),
      progress: Math.min(100, Math.max(0, num(s.progress_percent) ?? 0)),
      quality: s.quality_profile?.trim() || "",
      player: [s.player?.trim(), s.platform?.trim()].filter(Boolean).join(" · ").slice(0, 80),
      remote: away(s),
      ...(details[i] ? { details: details[i] } : {}),
      ...infoLink(base, s.rating_key),
    })
  );
  return {
    streamCount: num(data.stream_count) ?? rows.length,
    transcodeCount: rows.filter((s) => s.transcode_decision === "transcode")
      .length,
    totalBandwidthKbps: num(data.total_bandwidth),
    ...(rows.length > TAUTULLI_SESSION_CAP ? { pausedCount: rows.filter((s) => s.state === "paused").length } : {}),
    ...(bandwidth ? { bandwidth } : {}),
    sessions,
  };
}

// Exported for the unit tests: fold get_history's data into history rows.
export function mapTautulliHistory(raw: unknown, base?: string): TautulliHistoryItem[] {
  const rows = Array.isArray((raw as RawHistory)?.data)
    ? ((raw as RawHistory).data as RawHistoryRow[])
    : [];
  return rows.slice(0, TAUTULLI_HISTORY_CAP).map((r): TautulliHistoryItem => {
    const secs = num(r.date);
    return {
      user: r.friendly_name?.trim() || r.user?.trim() || "(unknown)",
      title: sessionTitle(r),
      at: secs !== null ? secs * 1000 : null,
      playback: r.transcode_decision === "transcode" ? "transcode" : "direct",
      ...infoLink(base, r.rating_key),
    };
  });
}

// Exported for the unit tests: fold get_home_stats, get_libraries and
// get_plays_by_date into the page's numbers. Anything missing is empty.
export function mapTautulliStats(home: unknown, libraries: unknown, plays: unknown): TautulliStats {
  const stat = (id: string): Record<string, unknown>[] => {
    const hit = Array.isArray(home) ? (home as { stat_id?: string; rows?: unknown }[]).find((s) => s?.stat_id === id) : null;
    return Array.isArray(hit?.rows) ? (hit.rows as Record<string, unknown>[]) : [];
  };
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
  const series = (name: string): number[] => {
    const all = (plays as { series?: { name?: string; data?: unknown }[] } | null)?.series;
    const hit = Array.isArray(all) ? all.find((x) => x?.name === name) : null;
    return Array.isArray(hit?.data) ? (hit.data as unknown[]).map((v) => num(v) ?? 0) : [];
  };
  const days = (plays as { categories?: unknown } | null)?.categories;
  const [tv, movies, music] = [series("TV"), series("Movies"), series("Music")];
  return {
    topUsers: stat("top_users")
      .slice(0, STAT_ROWS)
      .map((r) => ({
        name: text(r.friendly_name) || text(r.user) || "(unknown)",
        plays: num(r.total_plays) ?? 0,
        seconds: num(r.total_duration) ?? 0,
      })),
    platforms: stat("top_platforms")
      .slice(0, STAT_ROWS)
      .map((r) => ({ name: text(r.platform) || "(unknown)", plays: num(r.total_plays) ?? 0 })),
    libraries: (Array.isArray(libraries) ? (libraries as Record<string, unknown>[]) : [])
      .slice(0, 12)
      .map((l) => ({ name: text(l.section_name) || "(unnamed)", kind: text(l.section_type), count: num(l.count) ?? 0 })),
    playsByDay: (Array.isArray(days) ? (days as unknown[]) : []).slice(-14).map((d, i, kept) => {
      const at = (xs: number[]) => xs[xs.length - kept.length + i] ?? 0;
      return { day: text(d), tv: at(tv), movies: at(movies), music: at(music) };
    }),
  };
}

async function tautulliCmd<T>(cfg: TautulliConfig, cmd: string): Promise<T> {
  const base = serviceBase(cfg.url);
  const key = encodeURIComponent(cfg.apiKey);
  const envelope = await serviceJson<RawEnvelope<T>>(
    `${base}/api/v2?apikey=${key}&cmd=${cmd}`
  );
  const response = envelope.response;
  if (!response || response.result !== "success") {
    const message = response?.message ?? "";
    // Tautulli answers 200 for a bad key, with the failure in the body.
    if (/apikey|api key/i.test(message)) {
      throw new ServiceError("Invalid API key");
    }
    throw new ServiceError("Tautulli reported an error");
  }
  return (response.data ?? {}) as T;
}

// The Plex server's machine identifier, read once an hour a Tautulli (it
// changes only with the server), and after a failure again in five minutes.
// "" when it can't be read: the Streams total then counts this Tautulli as
// it always did.
const IDENTITY_MS = 3_600_000;
const IDENTITY_RETRY_MS = 5 * 60_000;
const identityState = globalSingleton<Map<string, { at: number; ttl: number; value: Promise<string> }>>(
  "__ctrlcenterTautulliIdentity",
  () => new Map()
);
function serverOf(cfg: TautulliConfig): Promise<string> {
  const key = createHash("sha256").update(`${serviceBase(cfg.url)}\n${cfg.apiKey}`).digest("hex");
  const hit = identityState.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const value = tautulliCmd<{ machine_identifier?: unknown }>(cfg, "get_server_identity")
    .then((d) => (typeof d?.machine_identifier === "string" ? d.machine_identifier.trim().slice(0, 80) : ""))
    .catch(() => "");
  const entry = { at: Date.now(), ttl: IDENTITY_MS, value };
  identityState.set(key, entry);
  void value.then((id) => {
    if (!id) entry.ttl = IDENTITY_RETRY_MS;
  });
  return value;
}

export async function getTautulliSnapshot(
  cfg: TautulliConfig
): Promise<TautulliSnapshot> {
  const [activity, server] = await Promise.all([tautulliCmd<RawActivity>(cfg, "get_activity"), serverOf(cfg)]);
  return { ...mapTautulliActivity(activity), ...(server ? { server } : {}) };
}

// The detail read (#223): live activity plus a page of recent watch history.
// A failed history fetch degrades to an empty list rather than blanking the
// page — the live activity is the more important half.
export async function getTautulliDetail(
  cfg: TautulliConfig
): Promise<TautulliDetail> {
  const quiet = <T,>(cmd: string) => tautulliCmd<T>(cfg, cmd).catch(() => null);
  const [activity, history, home, libraries, plays, server] = await Promise.allSettled([
    tautulliCmd<RawActivity>(cfg, "get_activity"),
    tautulliCmd<RawHistory>(
      cfg,
      `get_history&length=${TAUTULLI_HISTORY_CAP}&order_column=date&order_dir=desc`
    ),
    quiet<unknown>(`get_home_stats&time_range=${TAUTULLI_STATS_DAYS}&stats_count=${STAT_ROWS}`),
    quiet<unknown>("get_libraries"),
    quiet<unknown>("get_plays_by_date&time_range=14"),
    serverOf(cfg),
  ]);
  const settled = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : null);
  // If even the activity read failed, the service is down — surface that.
  if (activity.status === "rejected") throw activity.reason;
  const id = server.status === "fulfilled" ? server.value : "";
  return {
    ...mapTautulliActivity(activity.value, serviceBase(cfg.url)),
    ...(id ? { server: id } : {}),
    history:
      history.status === "fulfilled" ? mapTautulliHistory(history.value, serviceBase(cfg.url)) : [],
    stats: mapTautulliStats(settled(home), settled(libraries), settled(plays)),
  };
}

// Fresh reachability check for the admin's "Test connection" button: a
// key-authenticated command that names the Tautulli version, so success
// proves both the key and what's on the other end.
export async function probeTautulli(cfg: TautulliConfig): Promise<ProbeResult> {
  return runProbe("tautulli", async () => {
    const info = await tautulliCmd<{ tautulli_version?: string }>(
      cfg,
      "get_tautulli_info"
    );
    const version =
      typeof info.tautulli_version === "string" && info.tautulli_version !== ""
        ? ` ${info.tautulli_version}`
        : "";
    return `Tautulli${version}`;
  });
}
