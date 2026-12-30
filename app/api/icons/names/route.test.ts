import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The icon picker's list (#1370), which the server gets from the CDN.
let route: typeof import("./route");
let admin: string;
let sam: string;
const cdn = vi.fn(async (_url: string) => new Response(JSON.stringify({ svg: ["plex.svg"], png: ["plex.png", "ghost.png"] })));

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  admin = await adminSession();
  sam = await memberSession("sam");
});
beforeEach(() => vi.stubGlobal("fetch", cdn));

const call = (session?: string) => route.GET(request("/api/icons/names", { session }));

describe("/api/icons/names", () => {
  it("is the admin's alone, and the CDN isn't asked for anyone else", async () => {
    expect((await call(sam)).status).toBe(401);
    expect((await call()).status).toBe(401);
    expect(cdn).not.toHaveBeenCalled();
  });

  it("says it has none when the list can't be had", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    expect((await call(admin)).status).toBe(502);
  });

  it("names the icons that are drawings and those that are only a PNG", async () => {
    expect(await (await call(admin)).json()).toEqual({ names: ["ghost", "plex"] });
  });
});
