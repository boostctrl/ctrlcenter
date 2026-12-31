import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";

// What a Docker host's containers take (#1445), for the list on its page: for
// whoever sees that page, with its actions on or off.
let GET: typeof import("./route").GET;
let session: string;

const CONTAINER = "4a3f1b2c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a";
const figures = (id: string, auth = true) => GET(request(`/api/monitor/${id}/figures`, { session: auth ? session : undefined }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  await useScratchConfig(
    YAML.dump({
      integrations: [
        { id: "compose", type: "docker", url: "http://socket-proxy:2375" },
        { id: "off", type: "docker", url: "http://other:2375", enabled: false },
        { id: "sonarr", type: "sonarr", url: "http://sonarr.lan", apiKey: "k" },
      ],
    })
  );
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  ({ GET } = await import("./route"));
  session = await adminSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/monitor/[id]/figures", () => {
  // The proxy's own refusal: the page has its list, and no figures.
  it("gives none where the socket proxy passes on the list alone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => (String(input).endsWith("/containers/json") ? Response.json([{ Id: CONTAINER, State: "running" }]) : new Response("<html>403 Forbidden</html>", { status: 403 })))
    );
    const res = await figures("compose");
    expect([res.status, await res.json()]).toEqual([200, { figures: {}, cpus: null, memory: null, none: "refused" }]);
  });

  it("fails in a word where the host can't be read", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("no", { status: 403 })));
    expect((await figures("compose")).status).toBe(502);
  });

  it("is for a signed-in admin, and a Docker host that's on", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    expect((await figures("compose", false)).status).toBe(401);
    for (const id of ["off", "sonarr", "none"]) expect((await figures(id)).status, id).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
