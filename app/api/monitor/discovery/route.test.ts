import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { startFakeServices, fakeIntegrations } from "../../../../scripts/fake-services.mjs";
import type { FoundService } from "@/lib/discovery";

// The services found on the admin's servers (#542), read from the sample
// TrueNAS and Portainer through the real clients. The icon set's index is
// the one thing not fetched.
vi.mock("@/lib/icon-cache", () => ({
  iconNames: async () => null,
  getCdnIconMetadata: vi.fn(async () =>
    JSON.stringify({ immich: {}, syncthing: {}, minio: {}, plex: {}, sonarr: {}, radarr: {}, traefik: {}, qbittorrent: {} })
  ),
}));

let GET: typeof import("./route").GET;
let POST: typeof import("./route").POST;
let admin: string;
let sam: string;
let configPath: string;
let server: { base: string; close: () => Promise<void> };

type Answer = { found: FoundService[]; sources: { integration: string; error?: string }[]; ignored: string[] };
const read = async (session?: string, fresh = false) => GET(request(`/api/monitor/discovery${fresh ? "?fresh=1" : ""}`, { session }));

beforeAll(async () => {
  server = await startFakeServices();
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  const integrations = fakeIntegrations(server.base).filter((i: { type: string }) => ["truenas", "portainer", "npm"].includes(i.type));
  await fs.writeFile(
    configPath,
    YAML.dump({ integrations, apps: [{ id: "jellyfin", name: "Jellyfin", url: "https://jellyfin.lan" }] }),
    "utf8"
  );
  ({ GET, POST } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});
afterAll(() => server.close());

describe("GET /api/monitor/discovery", () => {
  it("is the admin's alone", async () => {
    expect((await read()).status).toBe(401);
    expect((await read(sam)).status).toBe(401);
  });

  it("lists what TrueNAS and Portainer run, labelled containers first", async () => {
    const res = await read(admin);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Answer;
    expect(body.sources.map((s) => [s.integration, s.error])).toEqual([
      ["portainer", undefined],
      ["truenas", undefined],
      ["npm", undefined],
    ]);
    const byName = new Map(body.found.map((f) => [f.name, f]));
    // The containers: labelled, routed by Traefik or Caddy, or switched off.
    expect(byName.get("Plex")).toMatchObject({ url: "https://plex.home.lan", via: "label", icon: "plex", group: "Media" });
    expect(byName.get("Sonarr")).toMatchObject({ url: "https://sonarr.home.lan", via: "traefik", icon: "sonarr" });
    expect(byName.get("Radarr")).toMatchObject({ url: "https://radarr.home.lan", via: "caddy" });
    // qBittorrent is behind Nginx Proxy Manager (#653), which reaches it by
    // its container's name: its domain is offered, its port kept for an
    // integration.
    // Behind an access list, its sign-in page counts as up.
    expect(byName.get("qBittorrent")).toMatchObject({
      url: "https://qbit.home.lan",
      direct: "http://docker.home.lan:8080",
      via: "npm",
      subtitle: "Behind the VPN",
      check: { type: "http", signIn: true },
    });
    // A second proxy host to Tautulli is Tautulli's, not an app of its own.
    expect(byName.get("Plex Stats")).toBeUndefined();
    expect(body.found.some((f) => f.url.includes("home.lan") && f.name === "Ctrlcenter")).toBe(false);
    expect(body.found.some((f) => f.name === "Postgres")).toBe(false);
    // Known images (#543): qBittorrent's page, not its torrent port; Tautulli
    // by its image alone; Gluetun, which has no page, not at all.
    expect(byName.get("qBittorrent")).toMatchObject({ integration: "qbittorrent" });
    expect(byName.get("Tautulli")).toMatchObject({ url: "https://tautulli.home.lan", direct: "http://docker.home.lan:8181", via: "npm", integration: "tautulli" });
    expect(byName.get("Sonarr")?.integration).toBe("sonarr");
    expect(body.found.some((f) => f.name === "Gluetun")).toBe(false);
    // The TrueNAS apps, at their portals on TrueNAS's address, and one at
    // its port.
    expect(byName.get("Immich")).toMatchObject({ url: "https://photos.home.lan", direct: "http://127.0.0.1:30041", via: "npm", icon: "immich", source: "truenas" });
    // A label's or a Traefik route's address stays as the admin wrote it.
    expect(byName.get("Sonarr")?.via).toBe("traefik");
    // Proxy hosts that forward to nothing found are services of their own;
    // a turned-off one and a wildcard aren't.
    expect(byName.get("Requests")).toMatchObject({ source: "npm", url: "https://requests.home.lan", direct: "http://jellyseerr:5055", integration: "seerr" });
    expect(byName.get("Books")).toMatchObject({ source: "npm", url: "http://books.home.lan" });
    expect(body.found.some((f) => f.url.includes("old-wiki") || f.url.includes("apps.home.lan"))).toBe(false);
    // Vaultwarden has no portal (an app from YAML): found at a published
    // port on TrueNAS's address, behind a proxy host that forwards to it at
    // one of the NAS's own (#665). The proxy host isn't an app of its own.
    expect(byName.get("Vaultwarden")).toMatchObject({ url: "https://vault.home.lan", direct: "http://127.0.0.1:30032", via: "npm", source: "truenas" });
    expect(body.found.filter((f) => f.url === "https://vault.home.lan")).toHaveLength(1);
    expect(byName.get("Paperless Ngx With A Long Application Name")).toBeDefined();
    // Every app is listed; the Apps page leaves out the ones already added.
    expect(byName.get("Jellyfin")).toBeDefined();
    expect(body.ignored).toEqual([]);
  });

  it("says which source couldn't be read, and still lists the rest", async () => {
    const config = YAML.load(await fs.readFile(configPath, "utf8")) as { integrations: { type: string; apiKey: string }[] };
    config.integrations = config.integrations.map((i) => (i.type === "truenas" ? { ...i, apiKey: "wrong" } : i));
    await fs.writeFile(configPath, YAML.dump(config), "utf8");
    const body = (await (await read(admin)).json()) as Answer;
    expect(body.sources.find((s) => s.integration === "truenas")?.error).toMatch(/Invalid API key/);
    expect(body.found.some((f) => f.source === "docker")).toBe(true);
    expect(body.found.some((f) => f.source === "truenas")).toBe(false);
  });
});

describe("POST /api/monitor/discovery", () => {
  const ignore = (key: unknown, ignored: unknown, session?: string) =>
    POST(request("/api/monitor/discovery", { method: "POST", body: { key, ignored }, session }));

  it("is the admin's alone, and checks what it's sent", async () => {
    expect((await ignore("truenas:truenas:immich", true)).status).toBe(401);
    expect((await ignore("", true, admin)).status).toBe(400);
    expect((await ignore("x", "yes", admin)).status).toBe(400);
  });

  it("remembers an ignored service beside the config, and brings it back", async () => {
    const res = await ignore("truenas:truenas:immich", true, admin);
    expect(await res.json()).toEqual({ ignored: ["truenas:truenas:immich"] });
    const file = JSON.parse(await fs.readFile(path.join(path.dirname(configPath), "discovery.json"), "utf8"));
    expect(file).toEqual({ version: 1, ignored: ["truenas:truenas:immich"] });
    expect(((await (await read(admin)).json()) as Answer).ignored).toEqual(["truenas:truenas:immich"]);
    expect(await (await ignore("truenas:truenas:immich", false, admin)).json()).toEqual({ ignored: [] });
  });

  // #658: an ignore that couldn't be written isn't held either.
  it("keeps the list as it was when the ignore can't be written", async () => {
    const file = path.join(path.dirname(configPath), "discovery.json");
    await fs.rm(file, { force: true });
    await fs.mkdir(file);
    try {
      const res = await ignore("truenas:truenas:immich", true, admin);
      expect(res.status).toBe(500);
      expect(((await (await read(admin)).json()) as Answer).ignored).toEqual([]);
    } finally {
      await fs.rmdir(file);
    }
    expect(await (await ignore("truenas:truenas:immich", true, admin)).json()).toEqual({ ignored: ["truenas:truenas:immich"] });
  });

  it("reads again once a source's TLS setting changes (#658)", async () => {
    const { readingKey } = await import("@/lib/discovery-server");
    const config = YAML.load(await fs.readFile(configPath, "utf8")) as { integrations: Record<string, unknown>[] };
    const flipped = config.integrations.map((i) => (i.type === "truenas" ? { ...i, allowInsecureTls: true } : i));
    const { integrationSchema } = await import("@/lib/schema");
    const parse = (list: Record<string, unknown>[]) => ({ integrations: list.map((i) => integrationSchema.parse(i)) });
    expect(readingKey(parse(flipped))).not.toBe(readingKey(parse(config.integrations)));
  });
});

// #663: read in the background, and what waits counted for the Overview and
// the sidebar from the last reading, ignored ones never.
describe("the background look, and what waits", () => {
  it("counts what the Apps page lists, from the last reading, leaving out the ignored", async () => {
    const ds = await import("@/lib/discovery-server");
    const { readConfigInternal } = await import("@/lib/config");
    ds.resetDiscoveryState();
    // Immich is ignored by the tests above; TrueNAS's key is fixed again.
    const raw = YAML.load(await fs.readFile(configPath, "utf8")) as { integrations: { type: string; apiKey: string }[] };
    const good = fakeIntegrations(server.base).find((i: { type: string }) => i.type === "truenas");
    raw.integrations = raw.integrations.map((i) => (i.type === "truenas" ? { ...i, apiKey: good!.apiKey } : i));
    await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    const config = await readConfigInternal();
    // Nothing read yet: no count, and a look is started for the next ask.
    expect(await ds.waitingInInbox(config)).toBeNull();
    await vi.waitFor(async () => expect(await ds.waitingInInbox(config)).not.toBeNull(), { timeout: 5000 });
    const waiting = (await ds.waitingInInbox(config))!;
    expect(waiting).toEqual(expect.arrayContaining(["Plex", "Sonarr", "Vaultwarden"]));
    expect(waiting).not.toContain("Immich");
    // The same as the page's own list would say.
    const { inboxOf } = await import("@/lib/discovery");
    const answer = (await (await read(admin)).json()) as Answer;
    expect(waiting).toEqual(inboxOf(answer.found, config.apps, config.integrations, new Set(answer.ignored)).waiting.map((f) => f.name));
    // Once ignored, not counted.
    await POST(request("/api/monitor/discovery", { method: "POST", body: { key: answer.found.find((f) => f.name === "Plex")!.key, ignored: true }, session: admin }));
    expect(await ds.waitingInInbox(config)).not.toContain("Plex");
  });

  it("looks on its own, and forgets the reading once nothing is connected to read", async () => {
    const ds = await import("@/lib/discovery-server");
    const { readConfigInternal } = await import("@/lib/config");
    ds.resetDiscoveryState();
    await ds.lookInBackground();
    expect(await ds.waitingInInbox(await readConfigInternal())).not.toBeNull();
    const before = await fs.readFile(configPath, "utf8");
    try {
      await fs.writeFile(configPath, YAML.dump({ apps: [] }), "utf8");
      await ds.lookInBackground();
      expect(await ds.waitingInInbox(await readConfigInternal())).toBeNull();
    } finally {
      await fs.writeFile(configPath, before, "utf8");
    }
    // Connected again, the old reading isn't counted: a new one is started.
    expect(await ds.waitingInInbox(await readConfigInternal())).toBeNull();
  });
});

describe("GET /api/monitor/discovery, a Docker host (#650)", () => {
  const withDocker = async (over: Record<string, unknown>) => {
    const docker = { ...fakeIntegrations(server.base).find((i: { type: string }) => i.type === "docker"), ...over };
    await fs.writeFile(configPath, YAML.dump({ integrations: [docker] }), "utf8");
    const ds = await import("@/lib/discovery-server");
    ds.resetDiscoveryState();
    return (await (await read(admin)).json()) as Answer;
  };

  it("lists its containers by the same rules, its published ports at the address named", async () => {
    const body = await withDocker({});
    expect(body.sources.map((s) => [s.integration, s.error])).toEqual([["docker", undefined]]);
    const byName = new Map(body.found.map((f) => [f.name, f]));
    expect(byName.get("Home Assistant")).toMatchObject({ url: "http://compose.home.lan:8123", via: "port", source: "docker", from: "Compose box", group: "Home" });
    expect(byName.get("Pihole")).toMatchObject({ url: expect.stringMatching(/^https?:\/\/pihole\.home\.lan$/), via: "traefik" });
    // Neither labelled, nor routed, nor an image with an integration.
    expect(byName.get("Dockge")).toBeUndefined();
    expect(byName.get("Socket Proxy")).toBeUndefined();
  });

  it("with no address named, and a proxy a browser can't use, offers only what labels and routes give", async () => {
    const body = await withDocker({ portsHost: undefined });
    const names = body.found.map((f) => f.name);
    expect(names).toContain("Pihole");
    expect(names).not.toContain("Home Assistant");
  });
});
