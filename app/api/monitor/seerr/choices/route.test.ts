import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// Where a waiting Seerr request can go (#985), for who may approve it.
let GET: typeof import("./route").GET;
let configPath: string;
let session: string;

const connect = (over: Record<string, unknown> = {}) =>
  fs.writeFile(configPath, YAML.dump({ settings: { integrations: { seerr: { enabled: true, url: "http://seerr.lan", apiKey: "k", allowActions: true, ...over } } } }), "utf8");
const choices = (query: string, auth = true) => GET(request(`/api/monitor/seerr/choices?integration=seerr&${query}`, { session: auth ? session : undefined }));

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  ({ GET } = await import("./route"));
  session = await adminSession();
});
afterEach(() => vi.unstubAllGlobals());

function stubSeerr() {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/api/v1/request/7") return Response.json({ id: 7, status: 1, type: "movie" });
    if (pathname === "/api/v1/service/radarr") return Response.json([{ id: 0, name: "Radarr", isDefault: true, activeProfileId: 4, activeDirectory: "/movies" }]);
    if (pathname === "/api/v1/service/radarr/0") return Response.json({ profiles: [{ id: 4, name: "HD-1080p" }], rootFolders: [{ id: 1, path: "/movies" }] });
    return new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("GET /api/monitor/seerr/choices", () => {
  it("is for who may approve: an admin, with actions on and a second factor", async () => {
    const fetchMock = stubSeerr();
    await connect();
    expect((await choices("request=7", false)).status).toBe(401);
    // No second factor yet (#367).
    expect((await choices("request=7")).status).toBe(403);
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    await connect({ allowActions: false });
    expect((await choices("request=7")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("has the names to choose from, and not the folders", async () => {
    stubSeerr();
    await connect();
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    const res = await choices("request=7");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ servers: [{ id: 0, name: "Radarr", usual: true }], server: 0, profiles: [{ id: 4, name: "HD-1080p", usual: true }], profile: 4 });
  });

  it("refuses what isn't an id, and passes on why Seerr didn't say", async () => {
    const fetchMock = stubSeerr();
    for (const query of ["", "request=7/../../settings", "request=-1", "request=7&server=x", "request=7&server="]) expect((await choices(query)).status, query).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    const gone = await choices("request=8");
    expect([gone.status, await gone.json()]).toEqual([502, { error: "the request isn't in Seerr any more" }]);
  });
});
