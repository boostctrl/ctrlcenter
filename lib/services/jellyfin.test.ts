import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startFakeServices, FAKE_KEY } from "../../scripts/fake-services.mjs";
import {
  forgetJellyfinReadings,
  getJellyfinDetail,
  getJellyfinLibraries,
  getJellyfinSnapshot,
  isBehind,
  itemTitle,
  jellyfinImage,
  mapJellyfinRecent,
  mapJellyfinSessions,
  mapJellyfinTasks,
  probeJellyfin,
} from "./jellyfin";

// Jellyfin (#545): who's watching, the libraries, what was added, the
// version and the failed tasks, read with an API key.
let server: { base: string; close: () => Promise<void> };
let cfg: { url: string; apiKey: string };
beforeAll(async () => {
  server = await startFakeServices();
  cfg = { url: `${server.base}/jellyfin`, apiKey: FAKE_KEY };
  // The newest release, as GitHub would say it; nothing leaves the machine.
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    String(url).startsWith("https://api.github.com/") ? Promise.resolve(Response.json({ tag_name: "v10.10.7" })) : real(url, init)
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await server.close();
});

const ID = "0123456789abcdef0123456789abcdef";

describe("reading Jellyfin's answers", () => {
  it("names an episode by its series and number, a film by its year", () => {
    expect(itemTitle({ Name: "Pilot", Type: "Episode", SeriesName: "Show", ParentIndexNumber: 1, IndexNumber: 2 })).toBe("Show · S01E02 · Pilot");
    expect(itemTitle({ Name: "Arrival", Type: "Movie", ProductionYear: 2016 })).toBe("Arrival (2016)");
    expect(itemTitle({ Name: "Song", Type: "Audio", AlbumArtist: "Band" })).toBe("Band · Song");
  });

  it("counts the sessions playing something, and which are transcoding", () => {
    const s = mapJellyfinSessions([
      {
        UserName: "a",
        NowPlayingItem: { Name: "X", RunTimeTicks: 100 },
        PlayState: { PositionTicks: 25, PlayMethod: "Transcode" },
        TranscodingInfo: { TranscodeReasons: ["AudioCodecNotSupported"] },
        RemoteEndPoint: "8.8.8.8",
      },
      { UserName: "b", NowPlayingItem: { Name: "Y" }, PlayState: { IsPaused: true, PlayMethod: "DirectStream" }, RemoteEndPoint: "10.0.0.2" },
      { UserName: "c" },
    ]);
    expect(s.streamCount).toBe(2);
    expect(s.transcodeCount).toBe(1);
    expect(s.sessions[0]).toMatchObject({ user: "a", playback: "transcode", progress: 25, remote: true, paused: false });
    expect(s.sessions[1]).toMatchObject({ playback: "direct", paused: true, remote: false, progress: 0 });
    // How each plays, and why (#721).
    expect(s.sessions.map((x) => [x.method, x.reasons])).toEqual([
      ["transcode", ["audio"]],
      ["direct-stream", ["container"]],
    ]);
  });

  // #1495: it counted as direct play.
  it("counts apart a session that doesn't say how it plays", () => {
    const playing = (PlayState: object | null) => ({ UserName: "a", NowPlayingItem: { Name: "X" }, PlayState });
    const s = mapJellyfinSessions([playing({ PositionTicks: 1 }), playing(null), playing({ PlayMethod: "DirectPlay" })]);
    expect(s).toMatchObject({ streamCount: 3, transcodeCount: 0, unsaid: 2 });
    expect(s.sessions.map((x) => [x.playback, x.method])).toEqual([[undefined, undefined], [undefined, undefined], ["direct", "direct-play"]]);
    expect("unsaid" in mapJellyfinSessions([playing({ PlayMethod: "DirectPlay" })])).toBe(false);
  });

  it("shows an episode's series poster, and keeps only ids that are Jellyfin's", () => {
    expect(
      mapJellyfinRecent({
        Items: [
          { Id: ID, Name: "Ep", Type: "Episode", SeriesId: "ffffffffffffffffffffffffffffffff", SeriesPrimaryImageTag: "t", DateCreated: "2026-11-01T10:00:00Z" },
          { Id: "../../etc", Name: "Bad" },
          { Id: ID.replace("0", "1"), Name: "Film", Type: "Movie" },
        ],
      })
    ).toEqual([
      { id: ID, title: "Ep", kind: "Episode", at: Date.parse("2026-11-01T10:00:00Z"), image: "ffffffffffffffffffffffffffffffff" },
      { id: ID.replace("0", "1"), title: "Film", kind: "Movie", at: null, image: null },
    ]);
  });

  it("lists the tasks that failed or were aborted, not hidden ones", () => {
    expect(
      mapJellyfinTasks([
        { Name: "Scan", LastExecutionResult: { Status: "Completed" } },
        { Name: "Chapters", LastExecutionResult: { Status: "Failed", ErrorMessage: "boom" } },
        { Name: "Hidden", IsHidden: true, LastExecutionResult: { Status: "Failed" } },
        { Name: "Stopped", LastExecutionResult: { Status: "Aborted" } },
      ]).map((t) => [t.name, t.error])
    ).toEqual([
      ["Chapters", "boom"],
      ["Stopped", "Aborted"],
    ]);
  });

  it("knows a version behind the latest", () => {
    expect(isBehind("10.10.3", "10.10.7")).toBe(true);
    expect(isBehind("10.11.0", "10.10.7")).toBe(false);
    expect(isBehind("10.10.7", "10.10.7")).toBe(false);
    expect(isBehind("10.10.3", null)).toBe(false);
  });
});

describe("against the sample Jellyfin", () => {
  it("reads the tile's snapshot", async () => {
    expect(await getJellyfinSnapshot(cfg)).toMatchObject({ version: "10.10.3", server: expect.stringMatching(/^[0-9a-f]{32}$/), streamCount: 2, transcodeCount: 1 });
  });

  it("reads the page: libraries with counts, recent additions, failed tasks", async () => {
    const d = await getJellyfinDetail(cfg);
    expect(d).toMatchObject({ serverName: "media-box", latest: "10.10.7", updateAvailable: true });
    expect(d.libraries.map((l) => [l.name, l.kind, l.count])).toEqual([
      ["Movies", "movies", 812],
      ["TV Shows", "tvshows", 143],
      ["Music", "music", 1204],
      ["Family videos from the old camcorder tapes", "homevideos", 96],
    ]);
    expect(d.recent[0]).toMatchObject({ title: "Dune: Part Two (2024)", kind: "Movie" });
    expect(d.recent[1].title).toBe("Shogun · S01E01 · Chapter 3");
    expect(d.failedTasks).toEqual([expect.objectContaining({ name: "Extract Chapter Images" })]);
  });

  it("fetches a poster as an image, and refuses a wrong key", async () => {
    const image = await jellyfinImage(cfg, ID);
    expect(image.type).toBe("image/png");
    expect(new Uint8Array(image.body).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    await expect(jellyfinImage(cfg, "../x")).rejects.toThrow("Not an item");
    await expect(getJellyfinSnapshot({ ...cfg, apiKey: "wrong" })).rejects.toThrow("Invalid API key");
  });

  it("offers every film and show library of a server with many of music and photos before them", async () => {
    const folder = (i: number, CollectionType: string) => ({ ItemId: String(i).padStart(32, "0"), Name: `${CollectionType} ${i}`, CollectionType });
    const outer = globalThis.fetch;
    vi.stubGlobal("fetch", async () => Response.json([...Array.from({ length: 60 }, (_, i) => folder(i, "music")), folder(60, "movies"), folder(61, "tvshows")]));
    try {
      expect((await getJellyfinLibraries(cfg)).map((l) => l.name)).toEqual(["movies 60", "tvshows 61"]);
    } finally {
      vi.stubGlobal("fetch", outer);
    }
  });

  // #659: the page polls every few seconds; what changes slowly isn't read
  // each time.
  it("reads what changes slowly once every few minutes, the sessions each time", async () => {
    forgetJellyfinReadings();
    const outer = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url));
      if (u.pathname.startsWith("/jellyfin")) asked.push(u.pathname.replace(/^\/jellyfin/, ""));
      return outer(url, init);
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await getJellyfinDetail(cfg);
      expect(asked).toContain("/Library/VirtualFolders");
      const all = asked.length;
      asked.length = 0;
      const again = await getJellyfinDetail(cfg);
      expect(asked).toEqual(["/Sessions"]);
      expect(again.libraries).toHaveLength(4);
      vi.setSystemTime(Date.now() + 5 * 60_000);
      asked.length = 0;
      await getJellyfinDetail(cfg);
      expect(asked).toHaveLength(all);
    } finally {
      vi.useRealTimers();
      vi.stubGlobal("fetch", outer);
    }
  });

  it("reads a poster no further than its cap, and lets go of one it refuses (#659)", async () => {
    const outer = globalThis.fetch;
    const stream = (chunks: number, size: number) => {
      const s = { pulled: 0, cancelled: false };
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (s.pulled++ < chunks) c.enqueue(new Uint8Array(size));
          else c.close();
        },
        cancel() {
          s.cancelled = true;
        },
      });
      return { s, body };
    };
    try {
      const big = stream(8, 512 * 1024);
      vi.stubGlobal("fetch", async () => new Response(big.body, { headers: { "content-type": "image/png" } }));
      await expect(jellyfinImage(cfg, ID)).rejects.toThrow("Response too large");
      expect(big.s.cancelled).toBe(true);
      expect(big.s.pulled).toBeLessThan(8);
      const refused = stream(1, 10);
      vi.stubGlobal("fetch", async () => new Response(refused.body, { status: 401 }));
      await expect(jellyfinImage(cfg, ID)).rejects.toThrow();
      expect(refused.s.cancelled).toBe(true);
    } finally {
      vi.stubGlobal("fetch", outer);
    }
  });

  it("says what answered the connection check", async () => {
    expect(await probeJellyfin(cfg)).toEqual({ ok: true, detail: "Jellyfin 10.10.3 on media-box" });
  });
});
