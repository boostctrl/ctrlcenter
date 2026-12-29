import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { startFakeServices, FAKE_KEY } from "../../../../scripts/fake-services.mjs";

// The libraries an admin chooses from for the Media page (#1151): theirs
// alone to read, and only of a Plex or a Jellyfin that's connected.
let GET: typeof import("./route").GET;
let server: { base: string; close: () => Promise<void> };
let admin: string;
let sam: string;

const ask = async (integration: string, session?: string) => {
  const res = await GET(request(`/api/media/libraries?integration=${integration}`, { session }));
  return [res.status, (await res.json()) as unknown];
};

beforeAll(async () => {
  server = await startFakeServices();
  const configPath = await useScratchConfig();
  await fs.writeFile(
    configPath,
    YAML.dump({
      integrations: [
        { id: "plex", type: "plex", url: `${server.base}/plex`, apiKey: FAKE_KEY },
        { id: "den", type: "jellyfin", url: `${server.base}/jellyfin`, apiKey: "wrong" },
        { id: "sonarr", type: "sonarr", url: `${server.base}/sonarr`, apiKey: FAKE_KEY },
        { id: "new", type: "plex", url: "", apiKey: "" },
      ],
    }),
    "utf8"
  );
  ({ GET } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});
afterAll(async () => {
  await server?.close();
});

describe("GET /api/media/libraries", () => {
  it("lists a server's libraries of films and shows for an admin alone", async () => {
    expect(await ask("plex", admin)).toEqual([200, { libraries: [{ id: "1", name: "Movies" }, { id: "2", name: "TV Shows" }] }]);
    for (const session of [sam, undefined]) expect(await ask("plex", session)).toEqual([401, { error: "Unauthorized" }]);
  });
  it("has none of what isn't connected, isn't set up, or has no libraries", async () => {
    for (const id of ["sonarr", "new", "nothing", ""]) expect(await ask(id, admin)).toEqual([404, { error: "Not found" }]);
  });
  it("says why one couldn't be read", async () => {
    expect(await ask("den", admin)).toEqual([502, { error: "Refused the sign-in: Invalid API key" }]);
  });
});
