import { afterEach, describe, expect, it, vi } from "vitest";
import {
  approveRequest,
  declineRequest,
  getSeerrSnapshot,
  probeSeerr,
  mapSeerrRequest,
  requestMedia,
  requestStatus,
  searchSeerr,
} from "./seerr";

const CFG = { url: "http://seerr.local:5055/", apiKey: "key123" };

const COUNT = { pending: 3, processing: 1, available: 40, total: 52 };
const REQUESTS = {
  results: [
    {
      id: 101,
      status: 1,
      type: "movie",
      createdAt: "2026-07-20T10:00:00.000Z",
      media: { tmdbId: 693134, mediaType: "movie", status: 2 },
      requestedBy: { displayName: "Elliott", username: "e" },
    },
    {
      id: 102,
      status: 2,
      type: "tv",
      createdAt: "2026-07-19T08:00:00.000Z",
      media: { tmdbId: 95396, mediaType: "tv", status: 5 },
      requestedBy: { username: "guest" },
    },
  ],
};

function stubApi(opts: {
  count?: unknown;
  requests?: unknown;
  status?: unknown;
  titles?: Record<string, unknown>;
  fail?: (url: string) => number | null;
}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const failStatus = opts.fail?.(url) ?? null;
    if (failStatus) return new Response("nope", { status: failStatus });
    if (url.includes("/api/v1/request/count")) {
      return new Response(JSON.stringify(opts.count ?? COUNT));
    }
    if (url.includes("/api/v1/request")) {
      return new Response(JSON.stringify(opts.requests ?? REQUESTS));
    }
    if (url.includes("/api/v1/status")) {
      return new Response(JSON.stringify(opts.status ?? { version: "1.0.0" }));
    }
    const movie = /\/api\/v1\/movie\/(\d+)/.exec(url)?.[1];
    if (movie) {
      return new Response(
        JSON.stringify(opts.titles?.[`movie/${movie}`] ?? { title: `Movie ${movie}` })
      );
    }
    const tv = /\/api\/v1\/tv\/(\d+)/.exec(url)?.[1];
    if (tv) {
      return new Response(
        JSON.stringify(opts.titles?.[`tv/${tv}`] ?? { name: `Show ${tv}` })
      );
    }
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

describe("getSeerrSnapshot", () => {
  it("maps counts and resolves each request's title", async () => {
    const fetchMock = stubApi({});
    const snap = await getSeerrSnapshot(CFG);
    expect(snap).toMatchObject({
      pending: 3,
      processing: 1,
      available: 40,
      totalRequests: 52,
    });
    expect(snap.requests).toEqual([
      {
        id: 101,
        title: "Movie 693134",
        requester: "Elliott",
        type: "movie",
        status: "pending",
        at: Date.parse("2026-07-20T10:00:00.000Z"),
      },
      {
        id: 102,
        title: "Show 95396",
        requester: "guest",
        type: "tv",
        status: "available",
        at: Date.parse("2026-07-19T08:00:00.000Z"),
      },
    ]);
    // The key rides X-Api-Key on every call.
    for (const [, init] of fetchMock.mock.calls) {
      const headers = (init as RequestInit).headers as Record<string, string>;
      expect(headers["X-Api-Key"]).toBe("key123");
    }
  });

  it("falls back to a placeholder when a title lookup fails", async () => {
    stubApi({ fail: (url) => (url.includes("/api/v1/movie/") ? 500 : null) });
    const snap = await getSeerrSnapshot(CFG);
    expect(snap.requests[0].title).toBe("Movie #693134");
    // A failed title lookup must not blank the other request.
    expect(snap.requests[1].title).toBe("Show 95396");
  });

  // #1355: Seerr leaves a request out of `available` once it's completed.
  it("counts the requests Seerr has completed as available", async () => {
    stubApi({ count: { pending: 3, approved: 5, processing: 4, declined: 2, available: 1, completed: 40, total: 52 } });
    expect(await getSeerrSnapshot(CFG)).toMatchObject({ processing: 4, available: 41, declined: 2, totalRequests: 52 });
    const { getSeerrDetail } = await import("./seerr");
    expect((await getSeerrDetail(CFG)).available).toBe(41);
  });

  it("maps a 403 to an invalid-key message", async () => {
    stubApi({ fail: (url) => (url.includes("/request/count") ? 403 : null) });
    await expect(getSeerrSnapshot(CFG)).rejects.toThrow("Invalid API key");
  });
});

describe("Seerr actions", () => {
  function stubAction(status = 200) {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("", { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("approves a request by POSTing to its approve endpoint with the key", async () => {
    const fetchMock = stubAction();
    await approveRequest(CFG, 101);
    const [url, init] = fetchMock.mock.calls[0] as [RequestInfo, RequestInit];
    expect(String(url)).toBe("http://seerr.local:5055/api/v1/request/101/approve");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Api-Key"]).toBe("key123");
  });

  it("declines a request by POSTing to its decline endpoint", async () => {
    const fetchMock = stubAction();
    await declineRequest(CFG, 102);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://seerr.local:5055/api/v1/request/102/decline"
    );
  });

  it("maps a 403 to an invalid-key message", async () => {
    stubAction(403);
    await expect(approveRequest(CFG, 1)).rejects.toThrow("Invalid API key");
  });
});

describe("requestStatus", () => {
  it("prefers declined/pending, else reflects media progress", () => {
    expect(requestStatus({ status: 3 })).toBe("declined");
    expect(requestStatus({ status: 1 })).toBe("pending");
    expect(requestStatus({ status: 2, media: { status: 5 } })).toBe("available");
    expect(requestStatus({ status: 2, media: { status: 3 } })).toBe("processing");
  });

  it("says what became of one that failed, or is completed", () => {
    expect(requestStatus({ status: 4, media: { status: 3 } })).toBe("failed");
    expect(requestStatus({ status: 5, media: { status: 7 } })).toBe("available");
  });

  // #1072: Seerr's count calls every approved request processing until its
  // media is there; the rows called those not yet sent "Approved".
  it("calls an approved request processing until it's available, as Seerr counts it", () => {
    expect(requestStatus({ status: 2, media: { status: 2 } })).toBe("processing");
    expect(requestStatus({ status: 2, media: { status: 1 } })).toBe("processing");
    expect(requestStatus({ status: 2 })).toBe("processing");
    expect(requestStatus({ status: 2, media: { status: 4 } })).toBe("processing");
  });

  it("reads a 4K request by its 4K copy", () => {
    expect(requestStatus({ status: 2, is4k: true, media: { status: 5, status4k: 3 } })).toBe("processing");
    expect(requestStatus({ status: 2, is4k: true, media: { status: 3, status4k: 5 } })).toBe("available");
    expect(requestStatus({ status: 2, media: { status: 5, status4k: 3 } })).toBe("available");
  });
});

describe("mapSeerrRequest", () => {
  it("prefers displayName, then plexUsername, then username", () => {
    expect(
      mapSeerrRequest(
        { requestedBy: { plexUsername: "plex", username: "u" } },
        "T"
      ).requester
    ).toBe("plex");
    expect(mapSeerrRequest({ requestedBy: {} }, "T").requester).toBe("(unknown)");
  });

  // #800: what Seerr shows before approving.
  it("keeps 4K and a series' seasons", () => {
    const r = mapSeerrRequest({ type: "tv", is4k: true, seasons: [{ seasonNumber: 3 }, { seasonNumber: 1 }, { seasonNumber: 1 }] }, "T");
    expect(r).toMatchObject({ is4k: true, seasons: [1, 3] });
    expect(mapSeerrRequest({ type: "movie", is4k: false }, "T")).not.toHaveProperty("is4k");
  });
});

describe("probeSeerr", () => {
  it("names the version that answered", async () => {
    stubApi({});
    expect(await probeSeerr(CFG)).toEqual({ ok: true, detail: "Seerr 1.0.0" });
  });

  it("folds an unreachable service into the result shape", async () => {
    stubApi({ fail: () => 502 });
    expect(await probeSeerr(CFG)).toEqual({ ok: false, error: "HTTP 502" });
  });
});


describe("getSeerrDetail (#511)", () => {
  it("lists what's waiting for approval apart from the latest, looking each title up once", async () => {
    const { getSeerrDetail } = await import("./seerr");
    // A Seerr that ignores the filter: the pending read returns everything,
    // and only the pending rows are listed as waiting.
    const fetchMock = stubApi({});
    const detail = await getSeerrDetail(CFG);
    expect(detail.waiting.map((r) => r.id)).toEqual([101]);
    expect(detail.requests.map((r) => r.id)).toEqual([101, 102]);
    expect(detail.pending).toBe(3);
    const pendingCall = fetchMock.mock.calls.find(([u]) => String(u).includes("filter=pending"));
    expect(String(pendingCall?.[0])).toContain("/api/v1/request?take=20&skip=0&sort=added&filter=pending");
    // Both reads name the same two media: one lookup each.
    const lookups = fetchMock.mock.calls.filter(([u]) => /\/api\/v1\/(movie|tv)\/\d+/.test(String(u)));
    expect(lookups).toHaveLength(2);
  });

  it("gives each row its poster and its page in Seerr (#522)", async () => {
    const { getSeerrDetail, getSeerrSnapshot } = await import("./seerr");
    stubApi({
      titles: {
        "movie/693134": { title: "Dune: Part Two", posterPath: "/abc123.jpg" },
        "tv/95396": { name: "Severance", posterPath: "javascript:alert(1)" },
      },
    });
    const detail = await getSeerrDetail(CFG);
    expect(detail.requests.map((r) => [r.title, r.poster, r.href])).toEqual([
      ["Dune: Part Two", "https://image.tmdb.org/t/p/w154/abc123.jpg", "http://seerr.local:5055/movie/693134"],
      // A poster path that isn't one is left out.
      ["Severance", undefined, "http://seerr.local:5055/tv/95396"],
    ]);
    // From where its Open leads, when that's elsewhere (#1409).
    expect((await getSeerrDetail({ ...CFG, openUrl: "https://requests.example.com" })).requests[1].href).toBe("https://requests.example.com/tv/95396");
    // The tile's snapshot carries neither.
    const snapshot = await getSeerrSnapshot(CFG);
    expect(snapshot.requests[0]).not.toHaveProperty("href");
    expect(snapshot.requests[0]).not.toHaveProperty("poster");
  });
});

describe("requesting from the command palette (#546)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("finds the movies and series that can still be asked for", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          { id: 693134, mediaType: "movie", title: "Dune: Part Two", releaseDate: "2024-02-27" },
          { id: 438631, mediaType: "movie", title: "Dune", releaseDate: "2021-09-15", mediaInfo: { status: 5 } },
          { id: 90228, mediaType: "tv", name: "Dune: Prophecy", firstAirDate: "2024-11-17", mediaInfo: { status: 4 } },
          { id: 1, mediaType: "person", name: "Denis Villeneuve" },
        ],
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await searchSeerr(CFG, "dune part")).toEqual([
      { mediaType: "movie", mediaId: 693134, title: "Dune: Part Two", year: "2024" },
      { mediaType: "tv", mediaId: 90228, title: "Dune: Prophecy", year: "2024" },
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://seerr.local:5055/api/v1/search?query=dune%20part&page=1");
  });

  it("asks for a movie, and a series whole", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await requestMedia(CFG, "movie", 693134);
    await requestMedia(CFG, "tv", 90228);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)));
    expect(bodies).toEqual([
      { mediaType: "movie", mediaId: 693134 },
      { mediaType: "tv", mediaId: 90228, seasons: "all" },
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://seerr.local:5055/api/v1/request");
  });
});
