import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { startFakeServices, fakeIntegrations } from "../../../../../scripts/fake-services.mjs";

// Plex's artwork through CtrlCenter (#664): the admin's, for an artwork
// path alone, and a raster image only.
let GET: typeof import("./route").GET;
let admin: string;
let sam: string;
let server: { base: string; close: () => Promise<void> };
const ART = encodeURIComponent("/library/metadata/1201/thumb/1733400000");
const image = (query: string, session?: string) => GET(request(`/api/monitor/plex/image?${query}`, { session }));

beforeAll(async () => {
  server = await startFakeServices();
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  const integrations = fakeIntegrations(server.base).filter((i: { type: string }) => i.type === "plex" || i.type === "sonarr");
  await fs.writeFile(configPath, YAML.dump({ integrations }), "utf8");
  ({ GET } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});
afterAll(() => server.close());

describe("GET /api/monitor/plex/image", () => {
  it("is the admin's alone", async () => {
    expect((await image(`integration=plex&path=${ART}`)).status).toBe(401);
    expect((await image(`integration=plex&path=${ART}`, sam)).status).toBe(401);
  });

  it("passes on an item's artwork", async () => {
    const res = await image(`integration=plex&path=${ART}`, admin);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(new Uint8Array(await res.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
  });

  it("takes an artwork path alone, from a Plex that's set up", async () => {
    for (const path of ["/status/sessions", "/library/metadata/1201/thumb/../../../status", "http://evil.example/x.png", "/library/metadata/1201/thumb?x=1"]) {
      expect((await image(`integration=plex&path=${encodeURIComponent(path)}`, admin)).status).toBe(400);
    }
    expect((await image(`integration=sonarr&path=${ART}`, admin)).status).toBe(409);
    expect((await image(`integration=nope&path=${ART}`, admin)).status).toBe(409);
  });
});
