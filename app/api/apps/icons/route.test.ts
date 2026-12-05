import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";
import { iconIndexOf } from "@/lib/discovery";

// The icon set's icons for app names, as setup's pasted apps start with them
// (#685).
vi.mock("@/lib/discovery-server", () => ({
  iconSetIndex: vi.fn(async () =>
    iconIndexOf({ jellyfin: {}, nextcloud: {}, plex: {}, "home-assistant": { aliases: ["hass"] } })
  ),
}));

let route: typeof import("./route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  session = await adminSession();
});

const ask = (query: string, s?: string) => route.GET(request(`/api/apps/icons?${query}`, { session: s }));

describe("GET /api/apps/icons", () => {
  it("is for an admin only", async () => {
    expect((await ask("name=Plex")).status).toBe(401);
  });

  it("names the icon for each app name the set has one for", async () => {
    const res = await ask("name=Jellyfin&name=Nextcloud&name=Home%20Assistant&name=192.168.1.10&name=Plex", session);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      icons: { Jellyfin: "jellyfin", Nextcloud: "nextcloud", "Home Assistant": "home-assistant", Plex: "plex" },
    });
  });
});
