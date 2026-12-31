import { describe, it, expect, beforeEach, vi } from "vitest";
import { configSchema } from "./schema";
import { checkApp, checkSignature } from "./status-check";
import { clearLatestChecks, publishChecks } from "./status-latest";
import { swrCache } from "./swr-cache";
import { currentStatuses } from "./status-current";

// Each app's current status as the server knows it (#278, #591): what
// /api/status answers with and the admin's Overview counts. The route's own
// tests cover who sees what; these cover the reading itself.
vi.mock("./status-check", async (orig) => ({
  ...(await orig<typeof import("./status-check")>()),
  checkApp: vi.fn(async () => ({ up: true, status: 200, ms: 12 })),
}));

const HOUR = 3_600_000;
const config = configSchema.parse({
  settings: {
    statusChecks: true,
    statusAnnouncements: [
      { id: "w", kind: "maintenance", title: "Window", startsAt: new Date(Date.now() - HOUR).toISOString(), endsAt: new Date(Date.now() + HOUR).toISOString(), apps: ["nas"] },
    ],
  },
  apps: [
    { id: "plex", name: "Plex", url: "https://plex.example.com" },
    { id: "nas", name: "NAS", url: "https://nas.example.com" },
  ],
});
const down = (id: string) => ({ id, up: false, status: 503, ms: 9 });

beforeEach(() => {
  vi.mocked(checkApp).mockReset();
  vi.mocked(checkApp).mockImplementation(async () => ({ up: true, status: 200, ms: 12 }));
  clearLatestChecks();
  swrCache("status-probe", 0).deleteWhere(() => true);
});

describe("currentStatuses", () => {
  it("works a push check out as it stands, whatever the poller last had (#1192)", async () => {
    const push = { ...config.apps[0], id: "job", checkType: "push" as const };
    publishChecks([{ result: down("job"), at: Date.now() - 1000, signature: checkSignature(push) }], ["job"]);
    expect((await currentStatuses([push], config.settings)).results.get("job")).toMatchObject({ up: true });
    // Waiting for its first ping, it has none.
    vi.mocked(checkApp).mockImplementation(async () => ({ up: false, status: null, ms: 0, pending: true }));
    expect((await currentStatuses([push], config.settings)).results.has("job")).toBe(false);
  });

  it("serves the poller's checks, a down app inside its maintenance window marked so", async () => {
    const at = Date.now() - 30_000;
    publishChecks(
      config.apps.map((a) => ({ result: down(a.id), at, signature: checkSignature(a) })),
      config.apps.map((a) => a.id)
    );
    const now = await currentStatuses(config.apps, config.settings);
    expect(now.results.get("plex")).toEqual(down("plex"));
    expect(now.results.get("nas")).toEqual({ ...down("nas"), maintenance: true });
    expect([...now.checkedAt]).toEqual([
      ["plex", at],
      ["nas", at],
    ]);
    expect(now.probedAt).toBeNull();
    expect(checkApp).not.toHaveBeenCalled();
  });

  it("says an app that still answers is in its window too, and that it's up (#1486)", async () => {
    const up = (id: string) => ({ id, up: true, status: 200, ms: 9 });
    publishChecks(
      config.apps.map((a) => ({ result: up(a.id), at: Date.now() - 30_000, signature: checkSignature(a) })),
      config.apps.map((a) => a.id)
    );
    const { results } = await currentStatuses(config.apps, config.settings);
    expect(results.get("plex")).toEqual(up("plex"));
    // Not `maintenance`, which is an app that's down: it counts as up.
    expect(results.get("nas")).toEqual({ ...up("nas"), planned: true });
  });

  it("probes what the poller has nothing current for, once for callers in the window", async () => {
    // Plex was checked; the NAS's address has changed since its check.
    publishChecks(
      [
        { result: down("plex"), at: Date.now() - 1_000, signature: checkSignature(config.apps[0]) },
        { result: down("nas"), at: Date.now() - 1_000, signature: "an older address" },
      ],
      ["plex", "nas"]
    );
    const first = await currentStatuses(config.apps, config.settings);
    expect(first.results.get("nas")).toMatchObject({ id: "nas", up: true });
    expect(first.results.get("plex")).toMatchObject({ up: false });
    expect(first.probedAt).not.toBeNull();
    await currentStatuses(config.apps, config.settings);
    expect(checkApp).toHaveBeenCalledTimes(1);
  });

  it("with a wait, leaves a slow probe to finish on its own", async () => {
    let finish: () => void = () => {};
    vi.mocked(checkApp).mockImplementation(() => new Promise((resolve) => (finish = () => resolve({ up: true, status: 200, ms: 1 }))));
    const early = await currentStatuses([config.apps[0]], config.settings, Date.now(), { waitMs: 20 });
    expect(early.results.size).toBe(0);
    expect(early.probedAt).toBeNull();
    // Its answer is there for the next read, without a second probe.
    finish();
    await vi.waitFor(async () => {
      const later = await currentStatuses([config.apps[0]], config.settings, Date.now(), { waitMs: 20 });
      expect(later.results.get("plex")).toMatchObject({ up: true });
    });
    expect(checkApp).toHaveBeenCalledTimes(1);
  });
});
