import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import type { Pickable } from "@/lib/widgets/sensors";
import { startFakeServices, FAKE_KEY } from "../../../../scripts/fake-services.mjs";

// The entities an admin picks a card's from (#1233): theirs alone to read,
// and only of a Home Assistant that's connected.
let GET: typeof import("./route").GET;
let server: { base: string; close: () => Promise<void> };
let admin: string;
let sam: string;

const ask = async (integration: string, session?: string) => {
  const res = await GET(request(`/api/integrations/entities?integration=${integration}`, { session }));
  return { status: res.status, body: (await res.json()) as { entities: Pickable[]; others: string[]; error?: string } };
};

beforeAll(async () => {
  server = await startFakeServices();
  const configPath = await useScratchConfig();
  await fs.writeFile(
    configPath,
    YAML.dump({
      integrations: [
        { id: "ha", type: "homeassistant", url: `${server.base}/homeassistant`, apiKey: FAKE_KEY },
        { id: "shed", type: "homeassistant", url: `${server.base}/homeassistant`, apiKey: "wrong" },
        { id: "off", type: "homeassistant", enabled: false, url: `${server.base}/homeassistant`, apiKey: FAKE_KEY },
        { id: "sonarr", type: "sonarr", url: `${server.base}/sonarr`, apiKey: FAKE_KEY },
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

describe("GET /api/integrations/entities", () => {
  it("lists them for an admin alone, by name, with what each says", async () => {
    const { status, body } = await ask("ha", admin);
    expect(status).toBe(200);
    expect(body.entities.find((e) => e.id === "lock.front_door")).toEqual({ id: "lock.front_door", name: "Front door", says: "Locked" });
    // To the one decimal Home Assistant shows it with, in the site's units.
    expect(body.entities.find((e) => e.id === "sensor.outside_temperature")?.says).toBe("38.9 °F");
    expect(body.entities.map((e) => e.name)).toEqual(body.entities.map((e) => e.name).toSorted((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" })));
    // A scene has nothing to say, and nobody's told the address or the token.
    expect(JSON.stringify(body.entities)).not.toContain("scene.");
    expect(body.others).toContain("scene.dinner");
    expect(JSON.stringify(body)).not.toContain("127.0.0.1");
    expect(JSON.stringify(body)).not.toContain(FAKE_KEY);
    for (const session of [sam, undefined]) expect(await ask("ha", session)).toEqual({ status: 401, body: { error: "Unauthorized" } });
  });
  it("has none of what isn't a Home Assistant that's on", async () => {
    for (const id of ["sonarr", "off", "nothing", ""]) expect(await ask(id, admin)).toEqual({ status: 404, body: { error: "Home Assistant is off, or isn’t connected" } });
  });
  it("says why one couldn't be read", async () => {
    const { status, body } = await ask("shed", admin);
    expect([status, body.error]).toEqual([502, expect.stringContaining("Can’t read Home Assistant 2: ")]);
  });
});
