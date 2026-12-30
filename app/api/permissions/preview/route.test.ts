import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import { useScratchConfig, request, adminSession, memberSession, otherAdminSession } from "@/lib/testing/routes";

// Permissions that aren't saved yet (#1404), kept for the admin trying them.
let route: typeof import("./route");
let save: typeof import("../route").PATCH;
let admin: string;
let configPath: string;

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  route = await import("./route");
  ({ PATCH: save } = await import("../route"));
  admin = await adminSession();
  await memberSession("kim", ["family"]);
});

const at = "/api/permissions/preview";
const post = (body: unknown, session?: string, headers?: Record<string, string>) => route.POST(request(at, { method: "POST", body, session, headers }));
const held = async (session?: string) => {
  const res = await route.GET(request(at, { session }));
  return res.ok ? ((await res.json()) as { change: unknown }).change : res.status;
};
const change = { everyone: { take: ["counts"] }, groups: { family: { give: ["playing"] } } };

describe("/api/permissions/preview", () => {
  it("is kept for the session that sent it, and writes nothing", async () => {
    const before = await fs.readFile(configPath, "utf8");
    expect((await post(change, admin)).status).toBe(200);
    expect(await fs.readFile(configPath, "utf8")).toBe(before);
    expect(await held(admin)).toEqual(change);
    // The same admin elsewhere, another admin, and those who aren't one.
    expect(await held(await adminSession())).toBeNull();
    expect(await held(await otherAdminSession("mo"))).toBeNull();
    expect(await held(await memberSession("sam"))).toBe(401);
    expect(await held()).toBe(401);
  });

  it("takes them from an admin on this site and nobody else", async () => {
    const other = { everyone: { give: ["health"] } };
    expect((await post(other)).status).toBe(401);
    expect((await post(other, await memberSession("sam"))).status).toBe(401);
    expect((await post(other, admin, { "sec-fetch-site": "cross-site" })).status).toBe(401);
    expect(await held(admin)).toEqual(change);
  });

  it("refuses what a save would", async () => {
    for (const body of [null, { everyone: { give: ["hosts"] } }, { admins: { take: ["counts"] } }, { members: {} }]) expect((await post(body, admin)).status, JSON.stringify(body)).toBe(400);
    const gone = await post({ groups: { nobody: { give: ["playing"] } } }, admin);
    expect(gone.status).toBe(404);
    expect((await gone.json()).error).toContain("There's no group called nobody now");
    expect(await held(admin)).toEqual(change);
  });

  it("goes when that admin puts them back, and for nobody else", async () => {
    const end = async (session?: string, headers?: Record<string, string>) => (await route.DELETE(request(at, { method: "DELETE", session, headers }))).status;
    expect([await end(), await end(await memberSession("sam")), await end(admin, { "sec-fetch-site": "cross-site" })]).toEqual([401, 401, 401]);
    expect(await end(await adminSession())).toBe(200);
    expect(await held(admin)).toEqual(change);
    expect(await end(admin)).toBe(200);
    expect(await held(admin)).toBeNull();
    expect((await post(change, admin)).status).toBe(200);
  });

  it("goes once they're saved", async () => {
    expect((await save(request("/api/permissions", { method: "PATCH", body: change, session: admin }))).status).toBe(200);
    expect(await held(admin)).toBeNull();
  });
});
