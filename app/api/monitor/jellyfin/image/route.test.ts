import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { startFakeServices, fakeIntegrations } from "../../../../../scripts/fake-services.mjs";

// Jellyfin's artwork through CtrlCenter (#545): the admin's, for an item id
// alone, and a raster image only.
let GET: typeof import("./route").GET;
let admin: string;
let sam: string;
let server: { base: string; close: () => Promise<void> };
const ITEM = "0123456789abcdef0123456789abcdef";
const image = (query: string, session?: string) => GET(request(`/api/monitor/jellyfin/image?${query}`, { session }));

beforeAll(async () => {
  server = await startFakeServices();
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  const integrations = fakeIntegrations(server.base).filter((i: { type: string }) => i.type === "jellyfin" || i.type === "sonarr");
  await fs.writeFile(configPath, YAML.dump({ integrations }), "utf8");
  ({ GET } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});
afterAll(() => server.close());

describe("GET /api/monitor/jellyfin/image", () => {
  it("is the admin's alone", async () => {
    expect((await image(`integration=jellyfin&item=${ITEM}`)).status).toBe(401);
    expect((await image(`integration=jellyfin&item=${ITEM}`, sam)).status).toBe(401);
  });

  it("passes on an item's poster", async () => {
    const res = await image(`integration=jellyfin&item=${ITEM}`, admin);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(new Uint8Array(await res.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
  });

  it("takes an item id alone, from a Jellyfin that's set up", async () => {
    expect((await image("integration=jellyfin&item=..%2F..%2FSystem%2FInfo", admin)).status).toBe(400);
    expect((await image(`integration=sonarr&item=${ITEM}`, admin)).status).toBe(409);
    expect((await image(`integration=nope&item=${ITEM}`, admin)).status).toBe(409);
  });
});
