import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The signed-in account's own preferences (#637).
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

const call = (method: "GET" | "PUT" | "PATCH", session?: string, body?: unknown) =>
  route[method](request("/api/account/prefs", { method, session, body }));

describe("/api/account/prefs", () => {
  it("is for the signed-in only", async () => {
    expect((await call("GET")).status).toBe(401);
    expect((await call("PATCH", undefined, { values: { "ctrlcenter:theme": "dark" } })).status).toBe(401);
  });

  it("keeps each account's own, replaced whole or changed a key at a time", async () => {
    expect(await (await call("GET", sam)).json()).toEqual({ values: null });
    expect((await call("PUT", sam, { values: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } })).status).toBe(200);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "light", "ctrlcenter:favorites": null } })).status).toBe(200);
    expect(await (await call("GET", sam)).json()).toEqual({ values: { "ctrlcenter:theme": "light" } });
    // The admin's are the admin's.
    expect(await (await call("GET", admin)).json()).toEqual({ values: null });
  });

  it("takes only its own keys, as strings", async () => {
    expect((await call("PATCH", sam, { values: { "ctrlcenter:signin-name": "sam" } })).status).toBe(400);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": 3 } })).status).toBe(400);
    expect((await call("PUT", sam, { values: { "ctrlcenter:theme": null } })).status).toBe(400);
    expect((await call("PATCH", sam, "nope")).status).toBe(400);
  });

  it("says so when it's more than an account keeps", async () => {
    const res = await call("PATCH", sam, { values: { "ctrlcenter:themes": "x".repeat(200_000), "ctrlcenter:wallpaper": "y".repeat(100_000) } });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/more than an account keeps/);
    expect(await (await call("GET", sam)).json()).toEqual({ values: { "ctrlcenter:theme": "light" } });
  });
});
