import { afterEach, describe, expect, it, vi } from "vitest";
import {
  approveRequest,
  approveRequestTo,
  declineRequest,
  forgetSeerrProfiles,
  getSeerrChoices,
  getSeerrDetail,
  getSeerrSnapshot,
  probeSeerr,
  mapSeerrRequest,
  requestMedia,
  requestStatus,
  searchSeerr,
  whereTo,
  withoutServers,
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
    expect((await getSeerrDetail(CFG)).available).toBe(41);
  });

  it("maps a 403 to an invalid-key message", async () => {
    stubApi({ fail: (url) => (url.includes("/request/count") ? 403 : null) });
    await expect(getSeerrSnapshot(CFG)).rejects.toThrow("Invalid API key");
  });
});

describe("Seerr actions", () => {
  it("approves and declines a waiting request at its own endpoint, with the key", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => Response.json(String(input).endsWith("/service/radarr") ? [] : { id: 101, status: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await approveRequest(CFG, 101);
    await declineRequest(CFG, 101);
    const sent = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST") as [RequestInfo, RequestInit][];
    expect(sent.map(([url]) => String(url))).toEqual(["http://seerr.local:5055/api/v1/request/101/approve", "http://seerr.local:5055/api/v1/request/101/decline"]);
    expect((sent[0][1].headers as Record<string, string>)["X-Api-Key"]).toBe("key123");
  });

  it("maps a 403 to an invalid-key message, and one for the approval alone to what it is", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("", { status: 403 })));
    await expect(approveRequest(CFG, 1)).rejects.toThrow("Invalid API key");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_, init) => (init?.method === "POST" ? new Response("", { status: 403 }) : Response.json({ id: 1, status: 1 }))));
    await expect(approveRequest(CFG, 1)).rejects.toThrow("HTTP 403");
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

// #985: what Seerr has to send a request to, as Overseerr 1.35.0, Jellyseerr
// 2.7.3 and Seerr 3.5.2 answer it.
const RADARRS = [
  { id: 0, name: "Radarr", is4k: false, isDefault: true, activeProfileId: 4, activeDirectory: "/movies" },
  { id: 1, name: "Radarr for the children", is4k: false, isDefault: false, activeProfileId: 3, activeDirectory: "/children" },
  { id: 2, name: "Radarr 4K", is4k: true, isDefault: true, activeProfileId: 5, activeDirectory: "/movies-4k" },
];

describe("where a request goes (#985)", () => {
  it("names the server a waiting one goes to: the one chosen for it, or its kind's default", () => {
    expect(whereTo({ status: 1 }, RADARRS)).toEqual({ server: "Radarr", to: "0:", choose: true });
    expect(whereTo({ status: 1, serverId: null }, RADARRS)).toEqual({ server: "Radarr", to: "0:", choose: true });
    expect(whereTo({ status: 1, is4k: true }, RADARRS)).toEqual({ server: "Radarr 4K", to: "2:", choose: true });
    // Seerr's list names the chosen profile; Overseerr's doesn't.
    expect(whereTo({ status: 1, serverId: 1, profileId: 3, profileName: "HD-720p" }, RADARRS)).toEqual({ server: "Radarr for the children", profile: "HD-720p", to: "1:", choose: true });
    expect(whereTo({ status: 1, serverId: 1, profileId: 3 }, RADARRS)).toEqual({ server: "Radarr for the children", to: "1:", choose: true });
  });

  it("names a profile that isn't its server's own, asked for or by a rule of Seerr's", () => {
    const lists = new Map([["radarr/0", [{ id: 4, name: "HD-1080p" }, { id: 6, name: "Any" }]]]);
    expect(whereTo({ status: 1, profileId: 6 }, RADARRS, lists)).toEqual({ server: "Radarr", profile: "Any", to: "0:6", choose: true });
    expect(whereTo({ status: 1, serverId: 0, profileId: 4 }, RADARRS, lists)).toEqual({ server: "Radarr", to: "0:", choose: true });
    expect(whereTo({ status: 2, profileId: 6, media: { status: 3, serviceId: 0 } }, RADARRS, lists)).toEqual({ server: "Radarr", profile: "Any" });
    // Nor passed over where its name can't be had.
    expect(whereTo({ status: 1, serverId: 1, profileId: 6 }, RADARRS, lists)).toMatchObject({ server: "Radarr for the children", profile: "not its default profile" });
  });

  it("says one that goes nowhere, and nothing where that isn't known", () => {
    // No default for 4K: Seerr leaves it approved, and sends it to none.
    expect(whereTo({ status: 1, is4k: true }, RADARRS.slice(0, 2))).toEqual({ to: "", nowhere: true });
    expect(whereTo({ status: 1, is4k: true }, [{ ...RADARRS[2], isDefault: false }])).toEqual({ to: "", nowhere: true, choose: true });
    // A server Seerr no longer has, or one of the other kind, which its
    // versions treat differently.
    expect(whereTo({ status: 1, serverId: 9 }, RADARRS)).toEqual({ to: "", gone: true, choose: true });
    expect(whereTo({ status: 1, serverId: 2 }, RADARRS)).toEqual({ to: "", gone: true, choose: true });
    // No servers at all, or none it could read.
    expect(whereTo({ status: 1 }, [])).toEqual({});
  });

  it("names the server an approved one went to, once Seerr says", () => {
    expect(whereTo({ status: 2, media: { status: 3, serviceId: 0, serviceId4k: 2 } }, RADARRS)).toEqual({ server: "Radarr" });
    expect(whereTo({ status: 2, is4k: true, media: { status: 3, serviceId: 0, serviceId4k: 2 } }, RADARRS)).toEqual({ server: "Radarr 4K" });
    expect(whereTo({ status: 5, serverId: 1, media: { status: 5, serviceId: 0 } }, RADARRS)).toEqual({ server: "Radarr for the children" });
    // Not there yet, failed on its way, or never sent.
    expect(whereTo({ status: 2, media: { status: 3, serviceId: null } }, RADARRS)).toEqual({});
    expect(whereTo({ status: 4, serverId: 1, media: { serviceId: 0 } }, RADARRS)).toEqual({});
    expect(whereTo({ status: 3, serverId: 1 }, RADARRS)).toEqual({});
  });
});

// A Seerr with one waiting request, which keeps what's sent to it.
function stubSeerr({
  request = {},
  fail = {},
  show = {},
  servers = RADARRS,
  late = 0,
  forgets = false,
  pressed,
}: {
  servers?: Record<string, unknown>[];
  request?: Record<string, unknown>;
  fail?: Record<string, number>;
  show?: unknown;
  late?: number;
  forgets?: boolean;
  // What comes of approving it, in place of the answer: `keep` with what's
  // Seerr's to have by then.
  pressed?: (keep: (change: Record<string, unknown>) => void) => Response;
} = {}) {
  let held: Record<string, unknown> = { id: 7, status: 1, type: "movie", is4k: false, serverId: null, profileId: null, rootFolder: null, tags: null, languageProfileId: null, media: { tmdbId: 693134 }, ...request };
  const sent: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let saving: Record<string, unknown> | null = null;
  let waits = late;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const path = new URL(String(input)).pathname.replace("/api/v1", "");
      const method = init?.method ?? "GET";
      if (method !== "GET") sent.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (pressed && path.endsWith("/approve")) return pressed((change) => (held = { ...held, ...change }));
      const failed = fail[`${method} ${path}`];
      if (failed) return Response.json({ message: "Series Quota exceeded." }, { status: failed });
      if (method === "PUT") {
        saving = JSON.parse(String(init!.body)) as Record<string, unknown>;
        return Response.json({ ...held, ...saving });
      }
      if (path === "/request/7/approve") return Response.json((held = { ...held, status: 2 }));
      if (path === "/request/7") {
        if (saving && !forgets && waits-- <= 0) held = { ...held, ...saving };
        return Response.json(held);
      }
      if (path === "/service/radarr" || path === "/service/sonarr") return Response.json(servers);
      const server = /^\/service\/(?:radarr|sonarr)\/(\d+)$/.exec(path);
      if (server) return Response.json({ server: RADARRS[Number(server[1])], profiles: [{ id: 5, name: "Ultra-HD" }, { id: 4, name: "HD-1080p" }, { id: 3, name: "HD-720p" }], rootFolders: [] });
      if (path.startsWith("/tv/")) return Response.json(show);
      return new Response("", { status: 404 });
    })
  );
  return sent;
}

describe("choosing where a request goes (#985)", () => {
  it("offers the servers of its kind and the profiles of the one it goes to, with those it would have picked", async () => {
    stubSeerr();
    expect(await getSeerrChoices(CFG, 7)).toEqual({
      servers: [{ id: 0, name: "Radarr", usual: true }, { id: 1, name: "Radarr for the children" }],
      server: 0,
      profiles: [{ id: 3, name: "HD-720p" }, { id: 4, name: "HD-1080p", usual: true }, { id: 5, name: "Ultra-HD" }],
      profile: 4,
    });
    expect(await getSeerrChoices(CFG, 7, 1)).toMatchObject({ server: 1, profile: 3 });
  });

  it("offers a 4K request only 4K servers, and refuses one that isn't", async () => {
    stubSeerr({ request: { is4k: true } });
    expect((await getSeerrChoices(CFG, 7)).servers).toEqual([{ id: 2, name: "Radarr 4K", usual: true }]);
    await expect(getSeerrChoices(CFG, 7, 0)).rejects.toThrow("Seerr doesn't offer that server for it");
  });

  it("picks the profile it was asked for in, and an anime's own", async () => {
    stubSeerr({ request: { profileId: 5 } });
    expect((await getSeerrChoices(CFG, 7)).profile).toBe(5);
    // Another server's profiles have ids of their own.
    expect((await getSeerrChoices(CFG, 7, 1)).profile).toBe(3);
    const servers = [{ ...RADARRS[0], activeAnimeProfileId: 5 }];
    stubSeerr({ servers, request: { type: "tv" }, show: { keywords: [{ id: 210024, name: "anime" }] } });
    expect((await getSeerrChoices(CFG, 7)).profile).toBe(5);
    stubSeerr({ servers, request: { type: "tv" }, show: { keywords: [] } });
    expect((await getSeerrChoices(CFG, 7)).profile).toBe(4);
  });

  it("still offers the others when a server's profiles can't be read", async () => {
    stubSeerr({ fail: { "GET /service/radarr/0": 500 } });
    expect(await getSeerrChoices(CFG, 7)).toMatchObject({ server: 0, profiles: null, profile: null, servers: [{ id: 0 }, { id: 1 }] });
  });

  it("changes the request as Seerr's own page does, then approves it", async () => {
    const sent = stubSeerr({ request: { rootFolder: "/movies/festival", tags: [2] } });
    await approveRequestTo(CFG, 7, { server: 1, profile: 5 });
    // Another server's folder and tags are its own: "" and null are its defaults.
    expect(sent).toEqual([
      { method: "PUT", path: "/request/7", body: { mediaType: "movie", serverId: 1, profileId: 5, rootFolder: "", tags: null } },
      { method: "POST", path: "/request/7/approve" },
    ]);
  });

  it("keeps a request's folder, tags and seasons where only its profile is changed", async () => {
    const sent = stubSeerr({ request: { type: "tv", rootFolder: "/tv/shared", tags: [2], languageProfileId: 1, seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }] } });
    await approveRequestTo(CFG, 7, { server: 0, profile: 5 });
    expect(sent[0].body).toEqual({ mediaType: "tv", serverId: 0, profileId: 5, rootFolder: "/tv/shared", tags: [2], languageProfileId: 1, seasons: [1, 2] });
  });

  it("sends nothing Seerr doesn't offer for it", async () => {
    const sent = stubSeerr();
    await expect(approveRequestTo(CFG, 7, { server: 2, profile: 5 })).rejects.toThrow("Seerr doesn't offer that server for it");
    await expect(approveRequestTo(CFG, 7, { server: 9, profile: 5 })).rejects.toThrow("Seerr doesn't offer that server for it");
    await expect(approveRequestTo(CFG, 7, { server: 0, profile: 6 })).rejects.toThrow("that server has no such quality profile");
    expect(sent).toEqual([]);
    const gone = stubSeerr({ request: { status: 2 } });
    await expect(approveRequestTo(CFG, 7, { server: 0, profile: 5 })).rejects.toThrow("it's already approved");
    expect(gone).toEqual([]);
  });

  // Overseerr and Jellyseerr answer for a film before they've saved it, and
  // Seerr's answer to an edit it left undone is a 202.
  it("approves only once Seerr has kept the choice", async () => {
    vi.useFakeTimers();
    try {
      const sent = stubSeerr({ late: 2 });
      const done = approveRequestTo(CFG, 7, { server: 1, profile: 5 });
      await vi.runAllTimersAsync();
      await done;
      expect(sent.map((s) => s.method)).toEqual(["PUT", "POST"]);
      const lost = stubSeerr({ forgets: true });
      const refused = expect(approveRequestTo(CFG, 7, { server: 1, profile: 5 })).rejects.toThrow("it didn't keep the server and profile, so it wasn't approved");
      await vi.runAllTimersAsync();
      await refused;
      expect(lost.map((s) => s.method)).toEqual(["PUT"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says why Seerr refused: a quota, or someone else first", async () => {
    stubSeerr({ request: { type: "tv", seasons: [{ seasonNumber: 1 }] }, fail: { "PUT /request/7": 403 } });
    await expect(approveRequestTo(CFG, 7, { server: 0, profile: 5 })).rejects.toThrow("whoever asked for it is over their quota in Seerr");
    stubSeerr({ request: { serverId: 1 }, pressed: (keep) => (keep({ status: 2, modifiedBy: { displayName: "Sam" } }), new Response("", { status: 409 })) });
    await expect(approveRequest(CFG, 7)).rejects.toThrow("Sam has already approved it, and it went to Radarr for the children");
    // Changing it refused, with a key that has just read it.
    stubSeerr({ fail: { "PUT /request/7": 403 } });
    vi.stubGlobal("fetch", ((inner) => async (...a: Parameters<typeof fetch>) => (a[1]?.method === "PUT" ? new Response("{}", { status: 403 }) : inner(...a)))(globalThis.fetch));
    await expect(approveRequestTo(CFG, 7, { server: 0, profile: 5 })).rejects.toThrow("HTTP 403");
  });
});

// The page may be half a minute old, and Seerr's own page open beside it.
describe("one press, as Seerr has it at that moment", () => {
  it("approves nothing that somebody has decided on, and says who and what", async () => {
    const declined = stubSeerr({ request: { status: 3, modifiedBy: { displayName: "Sam" } } });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow(/^Sam has already declined it$/);
    expect(declined).toEqual([]);
    const approved = stubSeerr({ request: { status: 2, serverId: 1, modifiedBy: null } });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow(/^it's already approved, and it went to Radarr for the children$/);
    await expect(declineRequest(CFG, 7)).rejects.toThrow("it's already approved");
    expect(approved).toEqual([]);
  });

  it("sends nothing elsewhere than the page said, and says where it goes now", async () => {
    let sent = stubSeerr({ request: { serverId: 1 } });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("it goes to Radarr for the children now. Approve it again to send it there");
    expect(sent).toEqual([]);
    sent = stubSeerr({ servers: [{ ...RADARRS[0], isDefault: false }, RADARRS[1]] });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("it goes nowhere now, as Seerr has no server for movies to send it to");
    forgetSeerrProfiles();
    sent = stubSeerr({ request: { profileId: 3 } });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("it goes to Radarr (HD-720p) now");
    expect(sent).toEqual([]);
    // Nor when it can't be told: a page that said nothing goes by Seerr.
    stubSeerr({ fail: { "GET /service/radarr": 500 } });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("HTTP 500");
    expect(await approveRequest(CFG, 7)).toEqual({});
  });

  it("says where it went by Seerr's answer, nowhere too", async () => {
    stubSeerr();
    expect(await approveRequest(CFG, 7, "0:")).toEqual({ server: "Radarr" });
    stubSeerr({ pressed: (keep) => (keep({ status: 2, serverId: 1 }), Response.json({ id: 7, status: 2, serverId: 1 })) });
    expect(await approveRequest(CFG, 7, "0:")).toEqual({ server: "Radarr for the children" });
    stubSeerr({ servers: [RADARRS[1]] });
    expect(await approveRequest(CFG, 7, "")).toEqual({ nowhere: true });
    stubSeerr();
    expect(await approveRequestTo(CFG, 7, { server: 1, profile: 5 })).toEqual({ server: "Radarr for the children", profile: "Ultra-HD" });
  });

  // It answered after 25 seconds, approved, and the page had said it wasn't.
  it("asks what came of one that wasn't answered, or was with an error of Seerr's own", async () => {
    const late = () => {
      throw new DOMException("late", "AbortError");
    };
    stubSeerr({ pressed: (keep) => (keep({ status: 2 }), late()) });
    expect(await approveRequest(CFG, 7, "0:")).toEqual({ server: "Radarr" });
    stubSeerr({ pressed: (keep) => (keep({ status: 2 }), new Response("", { status: 500 })) });
    expect(await approveRequest(CFG, 7, "0:")).toEqual({ server: "Radarr" });
    // Still waiting: it may be on its way.
    stubSeerr({ pressed: late });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("No answer in time, and it may have been done");
    stubSeerr({ pressed: () => new Response("", { status: 500 }) });
    await expect(approveRequest(CFG, 7, "0:")).rejects.toThrow("HTTP 500");
  });
});

describe("the page's servers (#985)", () => {
  const api = (servers: () => Response) =>
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.includes("/service/")) return servers();
        if (url.includes("/request/count")) return Response.json(COUNT);
        return url.includes("/api/v1/request") ? Response.json(REQUESTS) : Response.json({ title: "T", name: "T" });
      })
    );

  it("are on its rows when asked for, and nowhere else", async () => {
    api(() => Response.json(RADARRS));
    const detail = await getSeerrDetail(CFG, { servers: true });
    expect(detail.waiting[0]).toMatchObject({ server: "Radarr", choose: true });
    expect(JSON.stringify(withoutServers(detail))).not.toContain("Radarr");
    expect(withoutServers(detail).waiting[0]).not.toHaveProperty("choose");
    expect(JSON.stringify([await getSeerrDetail(CFG), await getSeerrSnapshot(CFG)])).not.toContain("Radarr");
  });

  it("leave the page as it was when the key or a proxy keeps them back", async () => {
    for (const answer of [() => new Response("", { status: 403 }), () => new Response("<html>"), () => Response.json({ message: "no" })]) {
      api(answer);
      const detail = await getSeerrDetail(CFG, { servers: true });
      expect(detail).toEqual({ ...withoutServers(detail), serversUnread: true });
      expect(detail.waiting).toHaveLength(1);
    }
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
