import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startFakeServices, FAKE_KEY } from "../../scripts/fake-services.mjs";
import { serviceOfImage } from "./ids";
import {
  ARTWORK_PATH,
  forgetPlexReadings,
  getPlexDetail,
  getPlexShelf,
  getPlexSnapshot,
  itemTitle,
  mapPlexRecent,
  mapPlexSessions,
  plexImage,
  probePlex,
} from "./plex";
import { getTautulliSnapshot } from "./tautulli";

// Plex (#664): who's watching, the libraries, what was added, the version
// and whether an update is waiting, read with a Plex token.
let server: { base: string; close: () => Promise<void> };
let cfg: { url: string; apiKey: string };
beforeAll(async () => {
  server = await startFakeServices();
  cfg = { url: `${server.base}/plex`, apiKey: FAKE_KEY };
});
afterAll(() => server.close());

const ART = "/library/metadata/1201/thumb/1733400000";

describe("Plex's answers, mapped", () => {
  it("names an episode by its show and number, a season by its show, a film by its year", () => {
    expect(itemTitle({ type: "episode", title: "Cold Harbor", grandparentTitle: "Severance", parentIndex: 2, index: 10 })).toBe("Severance · S02E10 · Cold Harbor");
    expect(itemTitle({ type: "season", title: "Season 2", parentTitle: "Severance" })).toBe("Severance · Season 2");
    expect(itemTitle({ type: "movie", title: "Flow", year: 2024 })).toBe("Flow (2024)");
    expect(itemTitle({ type: "album", title: "Romance", parentTitle: "Fontaines D.C." })).toBe("Fontaines D.C. · Romance");
    expect(itemTitle({ type: "track", title: "Starburster", grandparentTitle: "Fontaines D.C." })).toBe("Fontaines D.C. · Starburster");
    expect(itemTitle({})).toBe("(untitled)");
  });

  it("reads each session's playback, state, progress and place", () => {
    const m = mapPlexSessions({
      MediaContainer: {
        Metadata: [
          { type: "movie", title: "A", duration: 1000, viewOffset: 250, User: { title: "Ana" }, Player: { product: "Plex Web", title: "Chrome", state: "paused", local: true }, Session: { location: "lan" } },
          { type: "movie", title: "B", User: { title: "Bo" }, Player: { state: "playing", local: false }, TranscodeSession: { videoDecision: "copy", audioDecision: "transcode" } },
          { type: "movie", title: "C", Player: { state: "playing" }, Session: { location: "wan" }, TranscodeSession: { videoDecision: "copy", audioDecision: "copy" } },
        ],
      },
    });
    expect(m.streamCount).toBe(3);
    expect(m.transcodeCount).toBe(1);
    expect(m.sessions.map((s) => [s.user, s.playback, s.paused, s.progress, s.player, s.remote])).toEqual([
      ["Ana", "direct", true, 25, "Plex Web · Chrome", false],
      ["Bo", "transcode", false, 0, "", true],
      ["(unknown)", "direct", false, 0, "", true],
    ]);
    // How each plays, and why (#721).
    expect(m.sessions.map((s) => [s.method, s.reasons])).toEqual([
      ["direct-play", []],
      ["transcode", ["audio"]],
      ["direct-stream", ["container"]],
    ]);
    expect(mapPlexSessions(null)).toEqual({ streamCount: 0, transcodeCount: 0, sessions: [] });
  });

  it("keeps only an artwork path for an item's picture", () => {
    expect(ARTWORK_PATH.test(ART)).toBe(true);
    for (const bad of ["/status/sessions", "/library/metadata/1/thumb/../../x", "https://evil.example/a.png", "/library/metadata/1/thumb?x=1", "//evil/library/metadata/1/thumb"]) {
      expect(ARTWORK_PATH.test(bad)).toBe(false);
    }
    expect(mapPlexRecent({ MediaContainer: { Metadata: [{ ratingKey: "7", type: "movie", title: "X", thumb: "https://evil.example/a.png", addedAt: 10 }] } })).toEqual([
      { id: "7", title: "X", kind: "movie", at: 10_000, image: null },
    ]);
  });

  it("knows Plex's images, so discovery offers it", () => {
    expect(serviceOfImage("plexinc/pms-docker:latest")).toBe("plex");
    expect(serviceOfImage("lscr.io/linuxserver/plex")).toBe("plex");
    expect(serviceOfImage("plex")).toBe("plex");
  });
});

describe("against the sample Plex", () => {
  it("reads the tile's snapshot, with the server's identifier", async () => {
    forgetPlexReadings();
    expect(await getPlexSnapshot(cfg)).toMatchObject({
      version: "1.41.3.9314",
      server: "5f0c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d",
      streamCount: 3,
      transcodeCount: 1,
    });
  });

  it("reads the page: libraries with counts, recent additions, the update waiting", async () => {
    forgetPlexReadings();
    const d = await getPlexDetail(cfg);
    expect(d).toMatchObject({ serverName: "plex-box", version: "1.41.3.9314", latest: "1.41.4.9463", updateAvailable: true });
    expect(d.libraries.map((l) => [l.name, l.kind, l.count])).toEqual([
      ["Movies", "movie", 1284],
      ["TV Shows", "show", 211],
      ["Music", "artist", 1876],
      ["Holiday photos from the long weekend in the mountains", "photo", 342],
    ]);
    expect(d.recent.map((r) => [r.title, r.kind])).toEqual([
      ["Conclave (2024)", "movie"],
      ["Severance · Season 2", "season"],
      ["Severance · S02E10 · Cold Harbor", "episode"],
      ["Anora (2024)", "movie"],
      ["Fontaines D.C. · Romance", "album"],
      ["The Brutalist (2024)", "movie"],
      ["Flow (2024)", "movie"],
      ["Nickel Boys (2024)", "movie"],
    ]);
    // An episode shows its show's poster.
    expect(d.recent[2].image).toMatch(/^\/library\/metadata\/1180\/thumb\/\d+$/);
    expect(d.recent[0].image).toMatch(/^\/library\/metadata\/1201\/thumb\/\d+$/);
    expect(d.sessions.find((s) => s.user === "Priya")).toMatchObject({ title: "Dune: Part Two (2024)", playback: "transcode", remote: true });
  });

  // #1151's try-out: a holiday's clips, left out, were all of the newest 200,
  // and the page said there was nothing new.
  it("reads on past a library left out, for what else is new", async () => {
    const all = [
      ...Array.from({ length: 450 }, (_, i) => ({ ratingKey: String(i + 1), type: "movie", title: `Clip ${i}`, librarySectionID: 5 })),
      { ratingKey: "900", type: "movie", title: "Conclave", librarySectionID: 1 },
    ];
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request) => {
      const q = new URL(String(url)).searchParams;
      const start = Number(q.get("X-Plex-Container-Start"));
      asked.push(String(start));
      return new Response(JSON.stringify({ MediaContainer: { Metadata: all.slice(start, start + Number(q.get("X-Plex-Container-Size"))) } }), { headers: { "content-type": "application/json" } });
    });
    try {
      expect((await getPlexShelf(cfg, ["5"])).map((i) => i.name)).toEqual(["Conclave"]);
      expect(asked).toEqual(["0", "200", "400"]);
      asked.length = 0;
      await getPlexShelf(cfg);
      expect(asked).toEqual(["0"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // As Jellyfin's (#659): the page polls every few seconds.
  it("reads what changes slowly once every few minutes, the sessions each time", async () => {
    forgetPlexReadings();
    const outer = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url));
      if (u.pathname.startsWith("/plex")) asked.push(u.pathname.replace(/^\/plex/, ""));
      return outer(url, init);
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await getPlexDetail(cfg);
      expect(asked).toEqual(expect.arrayContaining(["/", "/status/sessions", "/library/sections", "/library/recentlyAdded", "/updater/status"]));
      const all = asked.length;
      asked.length = 0;
      await getPlexDetail(cfg);
      await getPlexSnapshot(cfg);
      expect(asked).toEqual(["/status/sessions", "/status/sessions"]);
      vi.setSystemTime(Date.now() + 5 * 60_000);
      asked.length = 0;
      await getPlexDetail(cfg);
      expect(asked).toHaveLength(all);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  // #802: while Plex converts a video, the session has the picture as it's
  // sent, and the film's own page the file's.
  it("asks once what a converted film's file is, and doesn't wait long for it", async () => {
    forgetPlexReadings();
    const [direct, converted, copied] = (await getPlexSnapshot(cfg)).sessions;
    expect(direct.details).toEqual({ kbps: expect.any(Number), video: { size: "4K", codec: "HEVC" } });
    expect(converted.details).toEqual({ kbps: expect.any(Number), video: { size: "4K", codec: "HEVC" }, to: { size: "1080p", codec: "H.264" }, decoded: "hardware", encoded: "hardware" });
    // Paused, it takes none.
    expect(copied.details).toEqual({ video: { size: "1080p", codec: "H.264" } });

    const outer = globalThis.fetch;
    const asked: string[] = [];
    let late: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (late = resolve));
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(String(url));
      asked.push(pathname.replace(/^\/plex/, ""));
      if (pathname.includes("/library/metadata/")) await slow;
      return outer(url, init);
    });
    try {
      await getPlexSnapshot(cfg);
      expect(asked).toEqual(["/status/sessions"]);
      forgetPlexReadings();
      const first = await getPlexSnapshot(cfg);
      expect(first.sessions[1].details?.video).toEqual({ codec: "HEVC" });
      late();
      await vi.waitFor(async () => expect((await getPlexSnapshot(cfg)).sessions[1].details?.video).toEqual({ size: "4K", codec: "HEVC" }));
      expect(asked.filter((p) => p === "/library/metadata/1144")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      forgetPlexReadings();
    }
  });

  // Every stream is listed now, so many can need it at once.
  it("asks for a few of many converted films' files at a time", async () => {
    forgetPlexReadings();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request) => {
      const { pathname } = new URL(String(url));
      const item = /\/library\/metadata\/(\d+)$/.exec(pathname)?.[1];
      if (item) asked.push(item);
      const Media = [{ id: 1, videoResolution: "4k", videoCodec: "hevc" }];
      const Metadata = item ? [{ Media }] : Array.from({ length: 10 }, (_, i) => ({ ratingKey: String(i + 1), title: `Film ${i + 1}`, Media, TranscodeSession: { videoDecision: "transcode", videoCodec: "h264" } }));
      return Response.json({ MediaContainer: { machineIdentifier: "abc", Metadata } });
    });
    try {
      const known = async () => (await getPlexSnapshot(cfg)).sessions.filter((s) => s.details?.video?.size === "4K").length;
      expect([await known(), asked.length]).toEqual([6, 6]);
      expect([await known(), asked.length]).toEqual([10, 10]);
      expect([await known(), asked.length]).toEqual([10, 10]);
    } finally {
      vi.unstubAllGlobals();
      forgetPlexReadings();
    }
  });

  it("fetches an item's artwork as an image, and refuses a wrong token", async () => {
    const image = await plexImage(cfg, ART);
    expect(image.type).toBe("image/png");
    expect(image.body.slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    await expect(plexImage(cfg, "/status/sessions")).rejects.toThrow("Not artwork");
    forgetPlexReadings();
    await expect(getPlexSnapshot({ ...cfg, apiKey: "wrong" })).rejects.toThrow("Invalid token");
  });

  it("says what answered the connection check", async () => {
    expect(await probePlex(cfg)).toEqual({ ok: true, detail: "Plex Media Server 1.41.3.9314 on plex-box" });
    expect(await probePlex({ ...cfg, apiKey: "wrong" })).toMatchObject({ ok: false, error: "Invalid token" });
  });

  // So the Streams total counts the server once (#664).
  it("is the server the sample Tautulli watches, by the identifier both report", async () => {
    const plex = await getPlexSnapshot(cfg);
    const tautulli = await getTautulliSnapshot({ url: `${server.base}/tautulli`, apiKey: FAKE_KEY });
    expect(tautulli.server).toBe(plex.server);
  });
});
