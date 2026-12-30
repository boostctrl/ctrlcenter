import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, staleSession, latestAuditEntry } from "@/lib/testing/routes";

// What people see (#1183), changed by an admin and nobody else.
let PATCH: typeof import("./route").PATCH;
let listAccounts: typeof import("../accounts/route").GET;
let admin: string;
let configPath: string;

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ PATCH } = await import("./route"));
  ({ GET: listAccounts } = await import("../accounts/route"));
  admin = await adminSession();
  await memberSession("kim", ["family", "ops"]);
});

const patch = (body: unknown, session: string | undefined = admin) => PATCH(request("/api/permissions", { method: "PATCH", body, session }));
const stored = async () => YAML.load(await fs.readFile(configPath, "utf8")) as { auth: { permissions?: object }; settings?: { media?: { who?: string } } };
const listed = async () => (await (await listAccounts(request("/api/accounts", { session: admin }))).json()).permissions;

describe("PATCH /api/permissions", () => {
  it("is an admin's, who has confirmed it's them lately", async () => {
    const body = { everyone: { give: ["playing"] } };
    expect((await PATCH(request("/api/permissions", { method: "PATCH", body }))).status).toBe(401);
    expect((await patch(body, await memberSession("sam"))).status).toBe(401);
    const old = await adminSession();
    await staleSession(old);
    expect((await patch(body, old)).status).toBe(403);
    expect((await stored()).auth.permissions).toBeUndefined();
  });

  it("refuses what isn't a permission, a set or a group, and stores nothing of it", async () => {
    for (const body of [
      null,
      {},
      { groups: {} },
      { everyone: { give: ["counts", "hosts"] } },
      { everyone: ["counts"] },
      { everyone: "members" },
      { everyone: null },
      { members: {} },
      { members: { give: [], take: [] } },
      { admins: { take: ["counts"] } },
      { groups: { family: "admins" } },
      { groups: { "Not a name": { give: ["counts"] } } },
    ])
      expect((await patch(body)).status, JSON.stringify(body)).toBe(400);
    const gone = await patch({ members: { take: ["playing"] }, groups: { nobody: { give: ["playing"] } } });
    expect(gone.status).toBe(404);
    expect((await gone.json()).error).toBe("There's no group called nobody now: it was renamed or removed. Nothing was changed.");
    expect((await stored()).auth.permissions).toBeUndefined();
  });

  it("gives and takes what it's sent, set by set, and leaves the rest", async () => {
    expect(await listed()).toEqual({ everyone: ["counts", "calendarPage", "readingPage"], members: ["counts", "calendarPage", "readingPage", "fullArticles", "mediaPage", "playing", "health"], groups: {} });
    const res = await patch({ members: { take: ["playing", "health"] }, groups: { family: { give: ["playing"] }, ops: { give: ["health"] } } });
    expect(res.status).toBe(200);
    expect((await res.json()).permissions).toEqual({
      everyone: ["counts", "calendarPage", "readingPage"],
      members: ["counts", "calendarPage", "readingPage", "fullArticles", "mediaPage"],
      groups: { family: ["playing"], ops: ["health"] },
    });
    expect(await latestAuditEntry()).toMatchObject({ kind: "permissions.changed", detail: "members lost What’s playing, Health; the group family got What’s playing; the group ops got Health" });
    await patch({ groups: { family: { take: ["playing"] } } });
    expect((await listed()).groups).toEqual({ ops: ["health"] });
    await patch({ groups: { ops: { take: ["health"] } } });
    expect((await stored()).auth.permissions).toEqual({ members: ["counts", "calendarPage", "readingPage", "fullArticles", "mediaPage"] });
  });

  // The try-out's: a tab open since before put back what another one took.
  it("doesn't undo a change made since the page was opened", async () => {
    await patch({ everyone: { take: ["readingPage"] } });
    await patch({ everyone: { give: ["health"] } });
    const now = await listed();
    expect(now.everyone).toEqual(["counts", "calendarPage", "health"]);
    // What everyone lost, members had, and keep.
    expect(now.members).toEqual(["counts", "calendarPage", "readingPage", "fullArticles", "mediaPage", "health"]);
  });

  it("keeps the Media page's own setting in step, for 3.9", async () => {
    await patch({ everyone: { give: ["mediaPage"] } });
    expect((await stored()).settings?.media?.who).toBe("everyone");
    await patch({ everyone: { take: ["mediaPage"] } });
    expect((await stored()).settings?.media?.who).toBe("members");
  });
});
