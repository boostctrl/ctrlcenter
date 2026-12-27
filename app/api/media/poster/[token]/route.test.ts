import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { startFakeServices, FAKE_KEY } from "../../../../../scripts/fake-services.mjs";

// The Media page's posters (#840): only for whoever may open the page, only
// for a token that stands for an image a feeding integration listed, and
// fetched by the server from that integration alone.
let GET: typeof import("./route").GET;
let server: { base: string; close: () => Promise<void> };
let configPath: string;
let admin: string;
let sam: string;
let token: string;

// The media settings changed, and everything else (the accounts) kept.
async function write(media: object, permissions?: object) {
  const text = await fs.readFile(configPath, "utf8").catch(() => "");
  const config = ((text && YAML.load(text)) || {}) as Record<string, unknown>;
  await fs.writeFile(
    configPath,
    YAML.dump({
      ...config,
      auth: { ...(config.auth as object), permissions },
      settings: { ...((config.settings as object) ?? {}), media },
      integrations: ["plex", "radarr"].map((type) => ({ id: type, type, url: `${server.base}/${type}`, apiKey: FAKE_KEY })),
    }),
    "utf8"
  );
}
const poster = (t: string, session?: string) => GET(request(`/api/media/poster/${t}`, { session }), { params: Promise.resolve({ token: t }) });

beforeAll(async () => {
  server = await startFakeServices();
  configPath = await useScratchConfig();
  await write({ enabled: true, who: "everyone", integrations: ["plex", "radarr"] });
  ({ GET } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
  const { readMediaPage } = await import("@/lib/media");
  const { readConfigInternal } = await import("@/lib/config");
  const config = await readConfigInternal();
  const page = await readMediaPage(config.settings.media, config.integrations);
  token = page.movies.cards[0].poster!.split("/").pop()!;
});
afterAll(async () => {
  await server?.close();
});

describe("GET /api/media/poster/[token]", () => {
  it("answers a visitor with the poster when the page is for everyone", async () => {
    const res = await poster(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
  });

  it("is not found for a visitor when the page is for members, and found for a member", async () => {
    await write({ enabled: true, who: "members", integrations: ["plex", "radarr"] });
    expect((await poster(token)).status).toBe(404);
    expect((await poster(token, sam)).status).toBe(200);
    expect((await poster(token, admin)).status).toBe(200);
  });

  // #1183: by the sets where there are any, whatever 3.9's setting says.
  it("goes by the viewer's permission set", async () => {
    const media = { enabled: true, who: "everyone", integrations: ["plex", "radarr"] };
    await write(media, { everyone: [], members: [] });
    expect((await poster(token)).status).toBe(404);
    expect((await poster(token, sam)).status).toBe(404);
    expect((await poster(token, admin)).status).toBe(200);
    await write({ ...media, who: "members" }, { everyone: ["mediaPage"], members: [] });
    expect((await poster(token)).status).toBe(200);
    expect((await poster(token, sam)).status).toBe(200);
    // A set that can't be read gives nothing.
    await write(media, { everyone: "mediaPage", members: 3 });
    expect((await poster(token)).status).toBe(404);
    expect((await poster(token, sam)).status).toBe(404);
  });

  it("is not found for anyone while the page is off, an admin included", async () => {
    await write({ enabled: false, who: "everyone", integrations: ["plex", "radarr"] });
    for (const session of [undefined, sam, admin]) expect((await poster(token, session)).status).toBe(404);
  });

  it("is not found once the integration that listed it no longer feeds the page", async () => {
    await write({ enabled: true, who: "everyone", integrations: ["plex"] });
    expect((await poster(token)).status).toBe(404);
  });

  it("is not found for a token that stands for nothing, or a path in its place", async () => {
    await write({ enabled: true, who: "everyone", integrations: ["plex", "radarr"] });
    for (const t of ["0".repeat(32), "library%2Fmetadata%2F1%2Fthumb", encodeURIComponent(`${server.base}/radarr/api/v3/mediacover/30/poster-250.jpg`)]) {
      expect((await poster(t)).status).toBe(404);
    }
  });
});
