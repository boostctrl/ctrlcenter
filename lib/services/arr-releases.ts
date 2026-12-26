// What Sonarr and Radarr have coming, for the calendar page (#839): episodes
// by when they air, and a movie's releases by date. On the terms agreed for
// what the integrations show the household (#840, 2026-12-06): read only,
// and nothing that names a server. The series key stays on the server.
// A viewer gets no address, path, service id, poster or link into the
// service. The page decides who sees the releases
// (lib/calendar-page-load.ts); this only reads. Server-side only.

import { globalSingleton } from "../singleton";
import { swrCache } from "../swr-cache";
import { DAY_MS } from "../calendar";
import { serviceBase, serviceRequest, parseJson, throwForStatus } from "./http";
import { episodeSeries, type ArrConfig, type ArrKind } from "./arr";

export type ArrRelease = {
  kind: "episode" | "movie";
  // Only the loader uses this key to recognise the same show across feeds.
  series?: string;
  season?: number;
  episode?: number;
  // The series or the movie.
  title: string;
  // "S02E03 · The episode's name", or "Digital release".
  detail: string;
  // When: an episode's air time, or a movie's date as that day's UTC
  // midnight (`allDay`), as the calendar's own all-day events are kept.
  at: number;
  allDay: boolean;
};

// How far back and ahead the releases are read: last month's, to look back
// at, and the next three's.
export const RELEASES_BACK_DAYS = 31;
export const RELEASES_AHEAD_DAYS = 92;
// What one service gives the page at most.
export const MAX_RELEASES = 400;
const MAX_TITLE = 120;
// With `includeSeries`, Sonarr sends each episode with its whole series: a
// busy quarter is past the 4 MB the other reads keep to.
const RELEASES_MAX_BYTES = 16 * 1024 * 1024;
const RELEASES_TTL_MS = 10 * 60_000;

type RawEpisode = {
  airDateUtc?: unknown;
  seasonNumber?: unknown;
  episodeNumber?: unknown;
  title?: unknown;
  series?: { title?: unknown; year?: unknown; tvdbId?: unknown };
};
type RawMovie = { title?: unknown; inCinemas?: unknown; digitalRelease?: unknown; physicalRelease?: unknown };

const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE) : "");
const instant = (v: unknown): number | null => {
  if (typeof v !== "string" || v === "") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};
const pad2 = (n: number) => String(n).padStart(2, "0");

// Exported for the unit tests.
export function mapEpisodes(raw: unknown, from: number, to: number): ArrRelease[] {
  const out: ArrRelease[] = [];
  for (const e of Array.isArray(raw) ? (raw as RawEpisode[]) : []) {
    const at = instant(e?.airDateUtc);
    const title = text(e?.series?.title);
    if (at === null || at < from || at > to || !title) continue;
    const numbers =
      typeof e.seasonNumber === "number" && typeof e.episodeNumber === "number"
        ? { season: e.seasonNumber, episode: e.episodeNumber }
        : undefined;
    const code = numbers ? `S${pad2(numbers.season)}E${pad2(numbers.episode)}` : "";
    // Sonarr calls an episode without a name yet "TBA".
    const name = text(e.title);
    const series = episodeSeries(title, e.series?.year, e.series?.tvdbId);
    out.push({ kind: "episode", title, series, ...numbers, detail: [code, /^tba$/i.test(name) ? "" : name].filter(Boolean).join(" · "), at, allDay: false });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_RELEASES);
}

const MOVIE_DATES = [
  ["inCinemas", "In cinemas"],
  ["digitalRelease", "Digital release"],
  ["physicalRelease", "On disc"],
] as const;

// A movie is on the calendar once for each of its dates in the range.
export function mapMovies(raw: unknown, from: number, to: number): ArrRelease[] {
  const out: ArrRelease[] = [];
  for (const m of Array.isArray(raw) ? (raw as RawMovie[]) : []) {
    const title = text(m?.title);
    if (!title) continue;
    for (const [field, detail] of MOVIE_DATES) {
      const t = instant(m[field]);
      if (t === null) continue;
      // Radarr keeps a date as an instant; the day is the one it names.
      const at = Math.floor(t / DAY_MS) * DAY_MS;
      if (at < from - DAY_MS || at > to) continue;
      out.push({ kind: "movie", title, detail, at, allDay: true });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_RELEASES);
}

// Each service's releases, kept ten minutes and served stale while they're
// read again (lib/swr-cache.ts): by its kind and address, and the day, as
// the range moves on with it.
const releases = swrCache<ArrRelease[]>("arrReleases", RELEASES_TTL_MS);
// When a service's cold read fails, it isn't asked again for a minute, as a
// calendar or a feed isn't (lib/calendar-fetch.ts, lib/feed.ts): one that's
// down, or whose host is off and takes seconds to fail, costs one try a
// minute, and the calendar page says it can't be read instead of waiting on
// it each time it's drawn. Only the cold path looks here; one with an
// answer kept refreshes behind it anyway. Keyed as the releases are.
const RELEASES_FAILURE_TTL_MS = 60_000;
const releaseFailures = globalSingleton("__ctrlcenterArrReleaseFailures", () => new Map<string, number>());

// The releases around `now`, or null when the service can't be read and
// never has been. Never throws.
export async function getArrReleases(kind: ArrKind, cfg: ArrConfig, now: number): Promise<ArrRelease[] | null> {
  let base: string;
  try {
    base = serviceBase(cfg.url);
  } catch {
    return null;
  }
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const from = today - RELEASES_BACK_DAYS * DAY_MS;
  const to = today + RELEASES_AHEAD_DAYS * DAY_MS;
  const key = `${kind}|${base}|${today}`;
  if (!releases.peek(key)) {
    const failedAt = releaseFailures.get(key);
    if (failedAt !== undefined && Date.now() - failedAt < RELEASES_FAILURE_TTL_MS) return null;
  }
  const value = await releases.get(key, async () => {
    try {
      const query = `start=${encodeURIComponent(new Date(from).toISOString())}&end=${encodeURIComponent(new Date(to).toISOString())}`;
      const path = kind === "sonarr" ? `/api/v3/calendar?${query}&includeSeries=true` : `/api/v3/calendar?${query}`;
      const { res, text: body } = await serviceRequest(`${base}${path}`, { headers: { "X-Api-Key": cfg.apiKey } }, RELEASES_MAX_BYTES);
      throwForStatus(res, { 401: "Invalid API key" });
      const raw = parseJson<unknown>(body);
      if (!Array.isArray(raw)) throw new Error("Not a calendar");
      const rows = kind === "sonarr" ? mapEpisodes(raw, from, to) : mapMovies(raw, from, to);
      releaseFailures.delete(key);
      return rows;
    } catch {
      // The last answer stands; the Monitor's own card says what's wrong.
      releaseFailures.set(key, Date.now());
      return undefined;
    }
  });
  return value ?? null;
}
