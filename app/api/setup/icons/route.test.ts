import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { iconIndexOf } from "@/lib/discovery";

// Setup's pasted apps get their icons by name (#685).
const index = vi.hoisted(() => ({ current: null as Map<string, string> | null }));
vi.mock("@/lib/discovery-server", () => ({ iconSetIndex: async () => index.current }));

let route: typeof import("./route");
let admin: string;
let sam: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  admin = await adminSession();
  sam = await memberSession("sam");
});

const call = (session: string | undefined, body: unknown) =>
  route.POST(request("/api/setup/icons", { method: "POST", session, body }));

describe("/api/setup/icons", () => {
  it("matches each name to the icon set, by name and alias", async () => {
    index.current = iconIndexOf({ plex: {}, "home-assistant": {}, jellyfin: { aliases: ["jelly fin"] } });
    const res = await call(admin, { names: ["Plex", "Home Assistant", "192.168.1.10", "Jelly Fin"] });
    expect(await res.json()).toEqual({ icons: ["plex", "home-assistant", "", "jellyfin"] });
  });

  it("names none while the set can't be read", async () => {
    index.current = null;
    expect(await (await call(admin, { names: ["Plex"] })).json()).toEqual({ icons: [""] });
  });

  it("is the admin's alone, and takes only a list of names", async () => {
    expect((await call(sam, { names: ["Plex"] })).status).toBe(401);
    expect((await call(undefined, { names: ["Plex"] })).status).toBe(401);
    expect((await call(admin, { names: "Plex" })).status).toBe(400);
  });
});
