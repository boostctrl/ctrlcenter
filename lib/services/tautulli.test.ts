import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getTautulliSnapshot,
  getTautulliDetail,
  probeTautulli,
  mapTautulliActivity,
  mapTautulliStats,
  mapTautulliHistory,
  sessionTitle,
  TAUTULLI_SESSION_CAP,
  TAUTULLI_HISTORY_CAP,
} from "./tautulli";

// Trailing slash on purpose: the client must trim it before joining paths.
const CFG = { url: "http://tautulli.local:8181/", apiKey: "key123" };

const ACTIVITY = {
  stream_count: "2",
  total_bandwidth: "12500",
  sessions: [
    {
      friendly_name: "elliott",
      full_title: "Severance - Hello, Ms. Cobel",
      state: "playing",
      transcode_decision: "direct play",
      progress_percent: "42",
      quality_profile: "1080p",
    },
    {
      user: "guest",
      full_title: "Dune: Part Two",
      state: "paused",
      transcode_decision: "transcode",
      progress_percent: "87.5",
      quality_profile: "720p",
    },
  ],
};

const HISTORY = {
  data: [
    { friendly_name: "elliott", full_title: "The Bear - Napkins", date: 1_700_000_400, transcode_decision: "transcode" },
    { user: "guest", full_title: "Dune: Part Two", date: 1_699_900_000, transcode_decision: "direct play" },
  ],
};

const ok = (data: unknown) =>
  JSON.stringify({ response: { result: "success", message: null, data } });

function stubApi(opts: {
  activity?: unknown;
  history?: unknown;
  info?: unknown;
  body?: (cmd: string) => string | null;
  status?: number;
}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (opts.status) return new Response("boom", { status: opts.status });
    const cmd = /[?&]cmd=([^&]+)/.exec(url)?.[1] ?? "";
    const custom = opts.body?.(cmd);
    if (custom !== null && custom !== undefined) return new Response(custom);
    if (cmd === "get_activity") return new Response(ok(opts.activity ?? ACTIVITY));
    if (cmd === "get_history") return new Response(ok(opts.history ?? HISTORY));
    if (cmd === "get_tautulli_info")
      return new Response(ok(opts.info ?? { tautulli_version: "v2.13.4" }));
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getTautulliSnapshot", () => {
  it("maps activity, coercing Tautulli's string numbers", async () => {
    const fetchMock = stubApi({});
    const snap = await getTautulliSnapshot(CFG);
    expect(snap.streamCount).toBe(2);
    expect(snap.transcodeCount).toBe(1);
    expect(snap.totalBandwidthKbps).toBe(12500);
    expect(snap.sessions).toEqual([
      {
        user: "elliott",
        title: "Severance - Hello, Ms. Cobel",
        state: "playing",
        playback: "direct",
        method: "direct-play",
        reasons: [],
        progress: 42,
        quality: "1080p",
        player: "",
        remote: false,
      },
      {
        user: "guest",
        title: "Dune: Part Two",
        state: "paused",
        playback: "transcode",
        // Played at less than its own quality (#721).
        method: "transcode",
        reasons: ["bandwidth"],
        progress: 87.5,
        quality: "720p",
        player: "",
        remote: false,
      },
    ]);
    // The key rides the query string; the trailing slash is trimmed.
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toMatch(/^http:\/\/tautulli\.local:8181\/api\/v2\?apikey=key123&/);
  });

  it("reports a bad key from Tautulli's 200-with-error envelope", async () => {
    stubApi({
      body: () =>
        JSON.stringify({
          response: { result: "error", message: "Invalid apikey" },
        }),
    });
    await expect(getTautulliSnapshot(CFG)).rejects.toThrow("Invalid API key");
  });

  it("reports other envelope errors generically", async () => {
    stubApi({
      body: () =>
        JSON.stringify({ response: { result: "error", message: "boom" } }),
    });
    await expect(getTautulliSnapshot(CFG)).rejects.toThrow(
      "Tautulli reported an error"
    );
  });
});

describe("mapTautulliActivity", () => {
  it("caps the session list and tolerates missing fields", () => {
    const sessions = Array.from({ length: TAUTULLI_SESSION_CAP + 4 }, () => ({}));
    const snap = mapTautulliActivity({ sessions });
    expect(snap.sessions).toHaveLength(TAUTULLI_SESSION_CAP);
    expect(snap.sessions[0]).toEqual({
      user: "(unknown)",
      title: "(unknown)",
      state: "playing",
      playback: "direct",
      method: "direct-play",
      reasons: [],
      progress: 0,
      quality: "",
      player: "",
      remote: false,
    });
    // No stream_count in the payload — fall back to the session rows.
    expect(snap.streamCount).toBe(TAUTULLI_SESSION_CAP + 4);
    expect(snap.totalBandwidthKbps).toBeNull();
  });
});

describe("getTautulliDetail", () => {
  it("returns the activity snapshot plus mapped watch history", async () => {
    stubApi({});
    const detail = await getTautulliDetail(CFG);
    expect(detail.streamCount).toBe(2);
    expect(detail.history).toEqual([
      { user: "elliott", title: "The Bear - Napkins", at: 1_700_000_400_000, playback: "transcode" },
      { user: "guest", title: "Dune: Part Two", at: 1_699_900_000_000, playback: "direct" },
    ]);
  });

  it("degrades to empty history when only the history call fails", async () => {
    stubApi({
      body: (cmd) =>
        cmd === "get_history"
          ? JSON.stringify({ response: { result: "error", message: "boom" } })
          : null,
    });
    const detail = await getTautulliDetail(CFG);
    expect(detail.streamCount).toBe(2);
    expect(detail.history).toEqual([]);
  });

  it("throws when the activity read itself fails", async () => {
    stubApi({ status: 502 });
    await expect(getTautulliDetail(CFG)).rejects.toThrow();
  });
});

describe("mapTautulliHistory", () => {
  it("caps the list and converts the unix-second date to ms", () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({
      full_title: `Item ${i}`,
      date: 1_700_000_000 + i,
    }));
    const out = mapTautulliHistory({ data: rows });
    expect(out).toHaveLength(TAUTULLI_HISTORY_CAP);
    expect(out[0]).toEqual({
      user: "(unknown)",
      title: "Item 0",
      at: 1_700_000_000_000,
      playback: "direct",
    });
  });

  it("tolerates a missing/blank date", () => {
    expect(mapTautulliHistory({ data: [{ full_title: "X" }] })[0].at).toBeNull();
    // The media persona (#1402): "Severance - Episode 1" was of no season.
    expect(mapTautulliHistory({ data: [{ full_title: "Severance - Half Loop", media_type: "episode", title: "Half Loop", grandparent_title: "Severance", parent_media_index: "1", media_index: "2" }] })[0].title).toBe("Severance · S01E02 · Half Loop");
  });
});

describe("probeTautulli", () => {
  it("names the version that answered", async () => {
    stubApi({});
    expect(await probeTautulli(CFG)).toEqual({
      ok: true,
      detail: "Tautulli v2.13.4",
    });
  });

  it("folds an unreachable service into the result shape", async () => {
    stubApi({ status: 502 });
    expect(await probeTautulli(CFG)).toEqual({ ok: false, error: "HTTP 502" });
  });
});

describe("mapTautulliStats (#525)", () => {
  it("folds the home stats, libraries and plays by date, and is empty for whatever is missing", () => {
    const stats = mapTautulliStats(
      [
        { stat_id: "top_users", rows: [{ friendly_name: "Alex", total_plays: "12", total_duration: "7200" }] },
        { stat_id: "top_platforms", rows: [{ platform: "Apple TV", total_plays: 9 }] },
      ],
      [{ section_name: "Movies", section_type: "movie", count: "412" }],
      { categories: ["2026-11-13", "2026-11-14"], series: [{ name: "TV", data: [3, 4] }, { name: "Movies", data: ["1", 0] }] }
    );
    expect(stats).toEqual({
      topUsers: [{ name: "Alex", plays: 12, seconds: 7200 }],
      platforms: [{ name: "Apple TV", plays: 9 }],
      libraries: [{ name: "Movies", kind: "movie", count: 412 }],
      playsByDay: [
        { day: "2026-11-13", tv: 3, movies: 1, music: 0 },
        { day: "2026-11-14", tv: 4, movies: 0, music: 0 },
      ],
    });
    expect(mapTautulliStats(null, null, null)).toEqual({ topUsers: [], platforms: [], libraries: [], playsByDay: [] });
  });
});

describe("Tautulli links (#522)", () => {
  it("links a stream and a watched item to its page in Tautulli, only with a base", () => {
    const activity = { stream_count: "1", sessions: [{ full_title: "Arrival", rating_key: "4242" }] };
    expect(mapTautulliActivity(activity, "http://tautulli.lan").sessions[0].href).toBe("http://tautulli.lan/info?rating_key=4242");
    expect(mapTautulliActivity(activity).sessions[0]).not.toHaveProperty("href");
    const history = { data: [{ full_title: "Arrival", rating_key: 77 }, { full_title: "Odd", rating_key: "../x" }] };
    expect(mapTautulliHistory(history, "http://tautulli.lan").map((h) => h.href)).toEqual([
      "http://tautulli.lan/info?rating_key=77",
      undefined,
    ]);
  });
});

// #1170: Plex said "Severance · S02E10 · Cold Harbor" of the stream Tautulli
// called "Severance - Cold Harbor".
describe("sessionTitle", () => {
  it("words an episode, a film and a song as Plex does", () => {
    expect(
      sessionTitle({ full_title: "Severance - Cold Harbor", media_type: "episode", grandparent_title: "Severance", parent_media_index: "2", media_index: "10", title: "Cold Harbor" })
    ).toBe("Severance · S02E10 · Cold Harbor");
    expect(sessionTitle({ full_title: "Dune: Part Two", media_type: "movie", title: "Dune: Part Two", year: "2024" })).toBe("Dune: Part Two (2024)");
    expect(sessionTitle({ full_title: "Track - Artist", media_type: "track", grandparent_title: "Artist", title: "Track" })).toBe("Artist · Track");
  });

  it("keeps Tautulli's full title without the parts, or for anything else", () => {
    expect(sessionTitle({ full_title: "Severance - Cold Harbor" })).toBe("Severance - Cold Harbor");
    expect(sessionTitle({ full_title: "A clip", media_type: "clip", title: "Clip" })).toBe("A clip");
    expect(sessionTitle({})).toBe("(unknown)");
  });
});
