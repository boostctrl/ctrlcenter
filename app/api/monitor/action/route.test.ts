import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, otherAdminSession, latestAuditEntry } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// The action guard (#289): every gate before a dashboard action reaches a
// service, and the shape of the ids it carries there (#379). Only a
// well-formed action gets as far as the (stubbed) network.
let POST: typeof import("./route").POST;
let configPath: string;
let session: string;

async function writeIntegrations(integrations: Record<string, Record<string, unknown>>) {
  await fs.writeFile(configPath, YAML.dump({ settings: { integrations } }), "utf8");
}

const act = (body: unknown, auth = true) =>
  POST(request("/api/monitor/action", { method: "POST", body, session: auth ? session : undefined }));

// Real-shaped ids: a v1 info-hash, a v2 one, and a full Docker container id.
const HASH = "c9e15763f722f23e98a29decdfae341b98d53056";
const HASH_V2 = "6ad1e3f2b1d3c6c8b0a5f4e3d2c1b0a99887766554433221100ffeeddccbbaa9";
const CONTAINER = "4a3f1b2c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a";

// A 2.x-shaped config migrates each service's key to an integration with that
// id (#300).
const pause = { integration: "qbittorrent", service: "qbittorrent", action: "pause", hash: HASH };
const start = {
  integration: "portainer",
  service: "portainer",
  action: "start",
  endpoint: 2,
  container: CONTAINER,
};

// Answers every request as the services would — qBittorrent's login with a
// session cookie, any action with an empty success — and records them.
function stubServices() {
  const fetchMock = vi.fn<typeof fetch>(async (input) =>
    String(input).endsWith("/api/v2/auth/login")
      ? new Response("Ok.", { headers: { "set-cookie": "SID=s; path=/" } })
      : new Response(null, { status: 204 })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  ({ POST } = await import("./route"));
  session = await adminSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/monitor/action", () => {
  it("requires a session", async () => {
    await writeIntegrations({ qbittorrent: { enabled: true, url: "http://qb.lan", allowActions: true } });
    expect((await act(pause, false)).status).toBe(401);
  });

  it("rejects an unknown action", async () => {
    expect((await act({ ...pause, action: "format-disk" })).status).toBe(400);
    expect((await act({ service: "qbittorrent", action: "pause", hash: HASH })).status).toBe(400);
  });

  it("refuses an integration that isn't configured (409)", async () => {
    await writeIntegrations({ qbittorrent: { enabled: false } });
    expect((await act(pause)).status).toBe(409);
  });

  it("refuses actions until the admin opts in (403)", async () => {
    await writeIntegrations({ qbittorrent: { enabled: true, url: "http://qb.lan", allowActions: false } });
    const res = await act(pause);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/not enabled/);
  });

  it("refuses actions while two-factor authentication is off, even opted in (#367)", async () => {
    await writeIntegrations({ qbittorrent: { enabled: true, url: "http://qb.lan", allowActions: true } });
    const res = await act(pause);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/two-factor/);
  });
});

describe("POST /api/monitor/action target ids (#379)", () => {
  beforeAll(async () => {
    await writeIntegrations({
      qbittorrent: { enabled: true, url: "http://qb.lan", allowActions: true },
      portainer: { enabled: true, url: "http://portainer.lan", apiKey: "k", allowActions: true },
    });
    // Actions need the second factor on (#367); the session is fresh, so the
    // destructive verbs' step-up (#366) passes too.
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
  });

  it("refuses anything but a container id, before any request", async () => {
    const fetchMock = stubServices();
    for (const container of [
      // A start that became POST …/docker/volumes/prune.
      "x/../../volumes/prune?filters=&",
      "../../volumes/prune",
      `${CONTAINER}/json?`,
      `${CONTAINER}?signal=KILL`,
      "abc/def",
      "my-container",
      "z".repeat(64),
      CONTAINER.slice(0, 20),
      CONTAINER.toUpperCase(),
      "",
    ]) {
      expect((await act({ ...start, container })).status, container).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses anything but an info-hash, before any request", async () => {
    const fetchMock = stubServices();
    // "all" and "a|b" are qBittorrent selectors for every / several torrents.
    for (const hash of ["all", `${HASH}|${HASH_V2}`, `${HASH}/../x`, `${HASH}?`, "g".repeat(40), "abc"]) {
      expect((await act({ ...pause, hash })).status, hash).toBe(400);
      expect((await act({ ...pause, action: "delete", hash, deleteFiles: true })).status, hash).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("acts on a real container id, full or short", async () => {
    const fetchMock = stubServices();
    expect((await act(start)).status).toBe(200);
    expect((await act({ ...start, action: "stop", container: CONTAINER.slice(0, 12) })).status).toBe(200);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `http://portainer.lan/api/endpoints/2/docker/containers/${CONTAINER}/start`,
      `http://portainer.lan/api/endpoints/2/docker/containers/${CONTAINER.slice(0, 12)}/stop`,
    ]);
  });

  it("credits the action to the admin who took it (#457)", async () => {
    stubServices();
    expect((await act(start)).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "action", account: FOUNDING_ACCOUNT_ID });
    const ada = await otherAdminSession("ada");
    // With no second factor of her own she can't act, whatever the founding
    // admin has (#1089); with her own authenticator she can.
    const refused = await POST(request("/api/monitor/action", { method: "POST", body: start, session: ada }));
    expect(refused.status).toBe(403);
    const { activateTotp } = await import("@/lib/config");
    await activateTotp("ada", "JBSWY3DPEHPK3PXP", []);
    const res = await POST(request("/api/monitor/action", { method: "POST", body: start, session: ada }));
    expect(res.status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "action", account: "ada" });
  });

  it("acts on a real info-hash, v1 or v2, either case", async () => {
    const fetchMock = stubServices();
    for (const hash of [HASH, HASH.toUpperCase(), HASH_V2]) {
      expect((await act({ ...pause, hash })).status, hash).toBe(200);
    }
    const sent = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/api/v2/torrents/stop"))
      .map(([, init]) => String(init?.body));
    expect(sent).toEqual([`hashes=${HASH}`, `hashes=${HASH.toUpperCase()}`, `hashes=${HASH_V2}`]);
  });

  // #798: the first step for an errored torrent.
  it("rechecks a torrent", async () => {
    const fetchMock = stubServices();
    expect((await act({ ...pause, action: "recheck" })).status).toBe(200);
    const sent = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/v2/torrents/recheck")).map(([, init]) => String(init?.body));
    expect(sent).toEqual([`hashes=${HASH}`]);
  });
});

describe("POST /api/monitor/action, a Seerr request (#546)", () => {
  beforeAll(async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({ settings: { integrations: { seerr: { enabled: true, url: "http://seerr.lan", apiKey: "k", allowActions: true } } } }),
      "utf8"
    );
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
  });

  it("asks for a title by its TMDB id, and needs one", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const ok = await act({ integration: "seerr", service: "seerr", action: "request", mediaType: "movie", mediaId: 693134 });
    expect(ok.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe("http://seerr.lan/api/v1/request");
    expect((await act({ integration: "seerr", service: "seerr", action: "request", mediaType: "movie" })).status).toBe(400);
    expect((await act({ integration: "seerr", service: "seerr", action: "approve" })).status).toBe(400);
  });
});

describe("POST /api/monitor/action, a Docker host (#650)", () => {
  beforeAll(async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({ integrations: [{ id: "compose", type: "docker", url: "http://10.0.0.5:2375", allowActions: true }] }),
      "utf8"
    );
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
  });
  const restart = { integration: "compose", service: "docker", action: "restart", container: CONTAINER };

  it("acts through the socket proxy, on a real container id only", async () => {
    const fetchMock = stubServices();
    expect((await act(restart)).status).toBe(200);
    expect((await act({ ...restart, container: "../../containers/create?" })).status).toBe(400);
    expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${String(url)}`)).toEqual([
      `POST http://10.0.0.5:2375/containers/${CONTAINER}/restart`,
    ]);
  });

  it("names the proxy's setting when it refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<h1>403 Forbidden</h1>", { status: 403 })));
    const res = await act({ ...restart, action: "stop" });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("The socket proxy doesn't allow stopping containers: set ALLOW_STOP=1 on it");
  });

  // A container can take longer to stop than it's waited for.
  it("is kept in Recent activity where it wasn't confirmed, as it may have been done", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new DOMException("late", "AbortError"))));
    expect((await act({ ...restart, action: "stop" })).status).toBe(502);
    expect(await latestAuditEntry()).toMatchObject({ kind: "action", account: FOUNDING_ACCOUNT_ID, detail: "docker stop (compose), not confirmed" });
  });

  it("isn't there where the service turned it down, or wasn't reached", async () => {
    const before = await latestAuditEntry();
    for (const answer of [async () => new Response("no", { status: 403 }), async () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }))]) {
      vi.stubGlobal("fetch", vi.fn(answer));
      expect((await act({ ...restart, action: "stop" })).status).toBe(502);
    }
    expect(await latestAuditEntry()).toEqual(before);
  });

  it("reaches only a Docker integration", async () => {
    stubServices();
    expect((await act({ ...restart, service: "portainer", endpoint: 1 })).status).toBe(409);
  });
});

describe("POST /api/monitor/action, Unraid (#1133)", () => {
  // Unraid's container ids: its server's own (a sha256), a colon, Docker's.
  const SERVER = "f".repeat(64);
  beforeAll(async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({ integrations: [{ id: "tower", type: "unraid", url: "http://tower.lan", apiKey: "k", allowActions: true }] }),
      "utf8"
    );
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
  });
  const stop = { integration: "tower", service: "unraid", action: "stop", container: `${SERVER}:${CONTAINER}` };
  const answer = (body: unknown) => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(body));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("sends the action as a GraphQL mutation, for a real container id only", async () => {
    const fetchMock = answer({ data: { docker: { stop: { id: stop.container, state: "EXITED", status: "Exited (0)" } } } });
    expect((await act(stop)).status).toBe(200);
    expect((await act({ ...stop, container: CONTAINER })).status).toBe(200);
    for (const container of ["../graphql", `${SERVER}:`, `${SERVER}:${CONTAINER}:x`, "a".repeat(63), `${SERVER.slice(1)}:${CONTAINER}`, ""]) {
      expect((await act({ ...stop, container })).status, container).toBe(400);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://tower.lan/graphql");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("k");
    const sent = JSON.parse(String(init?.body));
    expect(sent.variables).toEqual({ id: stop.container });
    expect(sent.query).toMatch(/^mutation UnraidStopContainer/);
  });

  it("says when the key may only read", async () => {
    answer({ errors: [{ message: "Forbidden resource", extensions: { code: "FORBIDDEN" } }], data: null });
    const res = await act({ ...stop, action: "start" });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("The API key can't start containers: in Unraid, give it Docker's update permission, or the Admin role");
  });

  it("reaches only an Unraid integration", async () => {
    answer({ data: {} });
    expect((await act({ ...stop, service: "docker", container: CONTAINER })).status).toBe(409);
  });
});

// #985: approved to a server and a profile of one's choosing, which Seerr is
// asked about rather than told.
describe("POST /api/monitor/action, a Seerr approval that says where", () => {
  beforeAll(async () => {
    await fs.writeFile(configPath, YAML.dump({ integrations: [{ id: "seerr", type: "seerr", url: "http://seerr.lan", apiKey: "k", allowActions: true }] }), "utf8");
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
  });
  const approve = { integration: "seerr", service: "seerr", action: "approve", id: 7 };
  const seerr = () => {
    let request: Record<string, unknown> = { id: 7, status: 1, type: "movie", is4k: false, serverId: null };
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const { pathname } = new URL(String(input));
      if (init?.method === "PUT") return Response.json((request = { ...request, ...JSON.parse(String(init.body)) }));
      if (init?.method === "POST") return Response.json((request = { ...request, status: 2 }));
      if (pathname === "/api/v1/request/7") return Response.json(request);
      if (pathname === "/api/v1/service/radarr") return Response.json([{ id: 0, name: "Radarr", isDefault: true }, { id: 1, name: "Radarr 4K", is4k: true }]);
      return Response.json({ profiles: [{ id: 4, name: "HD-1080p" }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    return () => fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => `${init!.method} ${new URL(String(url)).pathname}`);
  };

  it("approves with one request when nothing's chosen, and changes it first when something is", async () => {
    let sent = seerr();
    const res = await act({ ...approve, to: "0:" });
    expect([res.status, await res.json()]).toEqual([200, { ok: true, went: { server: "Radarr" } }]);
    expect(sent()).toEqual(["POST /api/v1/request/7/approve"]);
    // A second one sends nothing, and says so.
    const again = await act({ ...approve, to: "0:" });
    expect([again.status, await again.json()]).toEqual([502, { error: "it's already approved" }]);
    expect(sent()).toHaveLength(1);
    sent = seerr();
    expect((await act({ ...approve, server: 0, profile: 4 })).status).toBe(200);
    expect(sent()).toEqual(["PUT /api/v1/request/7", "POST /api/v1/request/7/approve"]);
  });

  it("sends Seerr nothing it doesn't offer, nor half a choice", async () => {
    const sent = seerr();
    for (const [choice, status] of [
      [{ server: 1, profile: 4 }, 502],
      [{ server: 0, profile: 9 }, 502],
      [{ server: 0 }, 400],
      [{ profile: 4 }, 400],
      [{ server: "0/../../settings", profile: 4 }, 400],
      [{ action: "decline", server: 0, profile: 4 }, 400],
      // Nor where the page didn't say.
      [{ to: "1:" }, 502],
      [{ to: "Radarr" }, 400],
    ] as const) {
      expect((await act({ ...approve, ...choice })).status, JSON.stringify(choice)).toBe(status);
    }
    expect(sent()).toEqual([]);
  });
});
