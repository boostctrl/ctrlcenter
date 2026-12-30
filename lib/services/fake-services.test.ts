import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startFakeServices, fakeIntegrations } from "../../scripts/fake-services.mjs";
import { SERVICES, type LiteSnapshot } from "./registry";
import { LITE_CATALOG, LITE_IDS } from "./catalog";
import { withLiteWhich } from "./lite";
import { resolveIntegration } from "./resolve";
import { integrationSchema, type Integration } from "../schema";

// The sample data the smoke run and local development use (#507), read by
// the real service clients: every integration's snapshot and detail come
// back populated, so a client that starts calling an endpoint the fake
// server doesn't answer fails here, not as a blank screenshot.
let server: { base: string; close: () => Promise<void> };
let integrations: Integration[];

beforeAll(async () => {
  // Jellyfin's page asks GitHub for its newest release (#545): answered
  // here, so nothing leaves the machine.
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    String(url).startsWith("https://api.github.com/") ? Promise.resolve(Response.json({ tag_name: "v10.10.3" })) : real(url, init)
  );
  server = await startFakeServices();
  integrations = fakeIntegrations(server.base).map((i) => integrationSchema.parse(i));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await server.close();
});

const nonEmpty = (v: unknown) => JSON.stringify(v).length > 20;

describe("the fake services (#507)", () => {
  it("covers every integration type", () => {
    expect(new Set(integrations.map((i) => i.type))).toEqual(new Set(Object.keys(SERVICES)));
  });

  it.each(["sonarr", "radarr", "seerr", "tautulli", "jellyfin", "npm", "qbittorrent", "portainer", "docker", "truenas", "unraid", "proxmox", "homeassistant", "adguard", "unifi", "gluetun"])(
    "serves %s's snapshot and detail through the real client",
    async (type) => {
      const integration = integrations.find((i) => i.type === type)!;
      const service = SERVICES[integration.type] as {
        snapshot: (c: unknown) => Promise<unknown>;
        detail: (c: unknown) => Promise<unknown>;
      };
      const cfg = resolveIntegration(integration);
      const [snapshot, detail] = await Promise.all([service.snapshot(cfg), service.detail(cfg)]);
      expect(nonEmpty(snapshot)).toBe(true);
      expect(nonEmpty(detail)).toBe(true);
    }
  );

  // The lite integrations (#755): every field of every definition reads a
  // value through the engine, and Test connection passes, so a definition
  // that asks for something its sample doesn't hold fails here.
  it.each(LITE_IDS)("serves %s's fields through the engine, and its probe", async (type) => {
    const integration = integrations.find((i) => i.type === type)!;
    const cfg = resolveIntegration(integration);
    const snapshot = (await SERVICES[type].snapshot(cfg)) as LiteSnapshot;
    expect(snapshot.fields.filter((f) => f.value === null).map((f) => f.label)).toEqual([]);
    expect(snapshot.fields).toHaveLength(LITE_CATALOG[type].fields.length);
    // Nor a rule it couldn't check: Speedtest Tracker's sample said nothing of
    // how its last test went, and its page never could (#1442).
    expect(snapshot.unread ?? [], "rules unread").toEqual([]);
    const probe = await SERVICES[type].probe({ ...cfg });
    expect(probe).toMatchObject({ ok: true });
  });

  it("shows a lite integration's trouble from its sample", async () => {
    const read = async (type: (typeof LITE_IDS)[number]) =>
      ((await SERVICES[type].snapshot(resolveIntegration(integrations.find((i) => i.type === type)!))) as LiteSnapshot).trouble.map((t) => t.text);
    expect(await read("beszel")).toEqual(["1 system is down"]);
    expect(await read("scrutiny")).toEqual(["1 drive is failing SMART checks"]);
    expect(await read("uptimekuma")).toEqual(["1 monitor is down"]);
    expect(await read("prowlarr")).toEqual(["1 indexer is failing"]);
    // By its source, as a real one's (#1081): "IndexerCheck" is nobody's.
    expect(await read("lidarr")).toEqual(["Downloads may be held up"]);
    expect(await read("pihole")).toEqual([]);
    // Scrutiny: a drive passed by override (flag 8) isn't failing, and an
    // archived one isn't counted.
    const scrutiny = (await SERVICES.scrutiny.snapshot(resolveIntegration(integrations.find((i) => i.type === "scrutiny")!))) as LiteSnapshot;
    expect(scrutiny.fields.map((f) => [f.label, f.value])).toEqual([
      ["Failing", "1"],
      ["Drives", "6"],
      ["Hottest", "45 °C"],
    ]);
  });

  // #1442: which ones, on its page, by the requests only that makes.
  it("says which ones a problem is about, where its card only counts them", async () => {
    const page = async (type: (typeof LITE_IDS)[number]) => {
      const cfg = resolveIntegration(integrations.find((i) => i.type === type)!);
      const { trouble, page } = (await SERVICES[type].snapshot(cfg)) as LiteSnapshot;
      const { found, noted } = await withLiteWhich(type, cfg, page!, trouble.map((t) => t.rule));
      return [...trouble.map((t) => [t.text, ...(found[t.rule]?.names ?? [])]), ...noted.map((n) => [n.text, ...n.names])];
    };
    expect(await page("deluge")).toEqual([["1 torrent has errored", "Metropolis (1927): Failed to move download folder: No such file or directory"]]);
    expect(await page("bazarr")).toEqual([["1 provider is resting", "opensubtitlescom: TooManyRequests, back in 42 minutes"]]);
    expect(await page("netdata")).toEqual([
      ["1 critical alert", "Disk /mnt/media space usage: 98.2%"],
      ["2 warnings", "System memory utilization: 91.4%", "System CPU iowait time: 24%"],
    ]);
    expect(await page("prowlarr")).toEqual([
      ["1 indexer is failing", "Archive Books"],
      ["1 health warning", "Indexers unavailable due to failures: Archive Books"],
    ]);
    expect((await page("lidarr")).at(-1)).toEqual(["1 routine warning", "New update is available: 3.2.0.5120"]);
  });

  it("says plainly when Uptime Kuma's address isn't a status page's", async () => {
    const kuma = integrations.find((i) => i.type === "uptimekuma")!;
    await expect(SERVICES.uptimekuma.snapshot(resolveIntegration({ ...kuma, url: server.base }))).rejects.toThrow(
      "Use a status page's address, …/status/<name>"
    );
  });

  it("refuses a lite integration's wrong credentials in its own words", async () => {
    const pihole = integrations.find((i) => i.type === "pihole")!;
    const beszel = integrations.find((i) => i.type === "beszel")!;
    await expect(SERVICES.pihole.snapshot(resolveIntegration({ ...pihole, apiKey: "wrong" }))).rejects.toThrow(
      "Sign-in refused — check the app password"
    );
    await expect(SERVICES.beszel.snapshot(resolveIntegration({ ...beszel, password: "wrong" }))).rejects.toThrow("Sign-in refused — check the username and password");
  });

  it("answers a wrong key as the real service would", async () => {
    const sonarr = integrations.find((i) => i.type === "sonarr")!;
    await expect(SERVICES.sonarr.snapshot(resolveIntegration({ ...sonarr, apiKey: "wrong" }))).rejects.toThrow(
      "Invalid API key"
    );
  });
});
