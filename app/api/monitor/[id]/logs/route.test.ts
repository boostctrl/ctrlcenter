import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// A Docker host's log tail (#650), through its socket proxy: behind the
// actions' gates, and only for a real container id (#379), so it can't be
// steered to another Docker endpoint.
let GET: typeof import("./route").GET;
let session: string;

const CONTAINER = "4a3f1b2c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a";

const logs = (id: string, container: string, auth = true) =>
  GET(request(`/api/monitor/${id}/logs?container=${encodeURIComponent(container)}`, { session: auth ? session : undefined }), {
    params: Promise.resolve({ id }),
  });

beforeAll(async () => {
  await useScratchConfig(
    YAML.dump({
      integrations: [
        { id: "compose", type: "docker", url: "http://socket-proxy:2375", allowActions: true },
        { id: "quiet", type: "docker", url: "http://other-proxy:2375" },
        { id: "sonarr", type: "sonarr", url: "http://sonarr.lan", apiKey: "k", allowActions: true },
      ],
    })
  );
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  ({ GET } = await import("./route"));
  session = await adminSession();
  const { activateTotp } = await import("@/lib/config");
  await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/monitor/[id]/logs", () => {
  it("tails a container's logs through the proxy", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("line one\n"));
    vi.stubGlobal("fetch", fetchMock);
    const res = await logs("compose", CONTAINER);
    expect(res.status).toBe(200);
    expect((await res.json()).logs).toBe("line one\n");
    expect(String(fetchMock.mock.calls[0][0])).toMatch(new RegExp(`^http://socket-proxy:2375/containers/${CONTAINER}/logs\\?`));
  });

  it("refuses anything but a container id, before any request", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(""));
    vi.stubGlobal("fetch", fetchMock);
    for (const container of [`${CONTAINER}/json?`, "../../info?", "abc", ""]) {
      expect((await logs("compose", container)).status, container).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is behind the actions' gates, for a Docker integration only", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(""));
    vi.stubGlobal("fetch", fetchMock);
    expect((await logs("compose", CONTAINER, false)).status).toBe(401);
    expect((await logs("quiet", CONTAINER)).status).toBe(403);
    expect((await logs("sonarr", CONTAINER)).status).toBe(409);
    expect((await logs("nothing", CONTAINER)).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("names the setting when the proxy refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Forbidden", { status: 403 })));
    const res = await logs("compose", CONTAINER);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/CONTAINERS=1/);
  });
});
