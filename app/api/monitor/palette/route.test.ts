import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The palette's actions (#546): an admin's alone.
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

describe("/api/monitor/palette", () => {
  it("answers an admin, and no one else", async () => {
    expect((await route.GET(request("/api/monitor/palette"))).status).toBe(401);
    expect((await route.GET(request("/api/monitor/palette", { session: sam }))).status).toBe(401);
    const res = await route.GET(request("/api/monitor/palette", { session: admin }));
    expect(res.status).toBe(200);
    // No integration has actions on here.
    expect(await res.json()).toEqual({ actions: [] });
  });
});
