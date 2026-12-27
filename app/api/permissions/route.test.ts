import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, staleSession, latestAuditEntry } from "@/lib/testing/routes";

// What people see (#1183), changed by an admin and nobody else.
let PUT: typeof import("./route").PUT;
let listAccounts: typeof import("../accounts/route").GET;
let admin: string;
let configPath: string;

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ PUT } = await import("./route"));
  ({ GET: listAccounts } = await import("../accounts/route"));
  admin = await adminSession();
  await memberSession("kim", ["family", "ops"]);
});

const put = (body: unknown, session: string | undefined = admin) => PUT(request("/api/permissions", { method: "PUT", body, session }));
const stored = async () => YAML.load(await fs.readFile(configPath, "utf8")) as { auth: { permissions?: object }; settings?: { media?: { who?: string } } };
const listed = async () => (await (await listAccounts(request("/api/accounts", { session: admin }))).json()).permissions;

describe("PUT /api/permissions", () => {
  it("is an admin's, who has confirmed it's them lately", async () => {
    const body = { everyone: ["counts", "playing"] };
    expect((await PUT(request("/api/permissions", { method: "PUT", body }))).status).toBe(401);
    expect((await put(body, await memberSession("sam"))).status).toBe(401);
    const old = await adminSession();
    await staleSession(old);
    expect((await put(body, old)).status).toBe(403);
    expect((await stored()).auth.permissions).toBeUndefined();
  });

  it("refuses what isn't a permission, a set or a group, and stores nothing of it", async () => {
    for (const body of [
      null,
      {},
      { groups: {} },
      { everyone: ["counts", "hosts"] },
      { everyone: "members" },
      { everyone: null },
      { admins: [] },
      { groups: { family: "admins" } },
      { groups: { "Not a name": ["counts"] } },
    ])
      expect((await put(body)).status, JSON.stringify(body)).toBe(400);
    expect((await put({ members: [], groups: { nobody: ["playing"] } })).status).toBe(404);
    expect((await stored()).auth.permissions).toBeUndefined();
  });

  it("changes the sets it's sent, group by group, and leaves the rest", async () => {
    expect(await listed()).toEqual({ everyone: ["counts", "calendarPage", "readingPage"], members: ["counts", "calendarPage", "readingPage", "mediaPage", "playing", "health"], groups: {} });
    const res = await put({ members: ["counts", "mediaPage"], groups: { family: ["playing"], ops: ["health"] } });
    expect(res.status).toBe(200);
    expect((await res.json()).permissions).toEqual({
      everyone: ["counts", "calendarPage", "readingPage"],
      members: ["counts", "calendarPage", "readingPage", "mediaPage"],
      groups: { family: ["playing"], ops: ["health"] },
    });
    expect(await latestAuditEntry()).toMatchObject({ kind: "permissions.changed", detail: "members, the group family, the group ops" });
    await put({ groups: { family: null } });
    expect((await listed()).groups).toEqual({ ops: ["health"] });
    await put({ groups: { ops: null } });
    expect((await stored()).auth.permissions).toEqual({ members: ["counts", "mediaPage"] });
  });

  it("keeps the Media page's own setting in step, for 3.9", async () => {
    await put({ everyone: ["counts", "mediaPage"] });
    expect((await stored()).settings?.media?.who).toBe("everyone");
    await put({ everyone: ["counts"] });
    expect((await stored()).settings?.media?.who).toBe("members");
  });
});
