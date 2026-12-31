import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// What a Portainer environment's containers take (#1445): behind the same gates
// as its list of them, and through Portainer's own way to that Docker.
let GET: typeof import("./route").GET;
let session: string;

const CONTAINER = "4a3f1b2c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a";
const figures = (integration: string, endpoint: string, auth = true) =>
  GET(request(`/api/monitor/portainer/figures?integration=${integration}&endpoint=${encodeURIComponent(endpoint)}&all=1`, { session: auth ? session : undefined }));

beforeAll(async () => {
  await useScratchConfig(
    YAML.dump({
      integrations: [
        { id: "pt", type: "portainer", url: "http://portainer.lan", apiKey: "k", allowActions: true },
        { id: "quiet", type: "portainer", url: "http://portainer-2.lan", apiKey: "k" },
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

describe("GET /api/monitor/portainer/figures", () => {
  it("reads each running container of the environment through Portainer", async () => {
    const stats = { cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 4_000, online_cpus: 4 }, precpu_stats: { cpu_usage: { total_usage: 100 }, system_cpu_usage: 2_000 }, memory_stats: { usage: 5_000 } };
    const fetchMock = vi.fn<typeof fetch>(async (input) => Response.json(String(input).endsWith("/containers/json") ? [{ Id: CONTAINER, State: "running" }, { Id: "b".repeat(64), State: "exited" }] : stats));
    vi.stubGlobal("fetch", fetchMock);
    const res = await figures("pt", "2");
    expect(await res.json()).toEqual({ figures: { [CONTAINER]: { cpu: 40, memory: 5_000 } }, cpus: 4, memory: null });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "http://portainer.lan/api/endpoints/2/docker/containers/json",
      `http://portainer.lan/api/endpoints/2/docker/containers/${CONTAINER}/stats?stream=false&one-shot=true`,
    ]);
    expect(fetchMock.mock.calls.every(([, init]) => new Headers(init?.headers).get("x-api-key") === "k")).toBe(true);
  });

  it("is behind the same gates as the list, before any request", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    expect((await figures("pt", "2", false)).status).toBe(401);
    expect((await figures("quiet", "2")).status).toBe(403);
    expect((await figures("none", "2")).status).toBe(409);
    for (const endpoint of ["", "0", "-1", "1/../2", "x"]) expect((await figures("pt", endpoint)).status, endpoint).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
