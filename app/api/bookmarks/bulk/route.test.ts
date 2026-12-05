import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";

// Bulk change and delete for apps and bookmarks (#594), and the Undo that
// puts a bulk delete back.
let appsBulk: typeof import("../../apps/bulk/route");
let appsRestore: typeof import("../../apps/restore/route");
let bulk: typeof import("./route");
let restore: typeof import("../restore/route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  appsBulk = await import("../../apps/bulk/route");
  appsRestore = await import("../../apps/restore/route");
  bulk = await import("./route");
  restore = await import("../restore/route");
  session = await adminSession();
});

const send = <T extends (r: ReturnType<typeof request>) => Promise<Response>>(
  handler: T,
  path: string,
  method: string,
  body: unknown,
  on = true
) => handler(request(path, { method, body, session: on ? session : undefined }));

async function seed() {
  const config = await import("@/lib/config");
  const { appInputSchema, bookmarkInputSchema } = await import("@/lib/schema");
  const apps = [];
  for (const name of ["a", "b", "c"]) {
    // Everyone's, to start from: a new one is the members' (#720).
    apps.push(await config.createApp(appInputSchema.parse({ name, url: `https://${name}.example.com`, private: false })));
  }
  const bookmarks = [];
  for (const name of ["x", "y", "z"]) {
    bookmarks.push(
      await config.createBookmark(bookmarkInputSchema.parse({ groupName: "Dev", name, url: `https://${name}.example.com`, private: false }))
    );
  }
  return { apps, bookmarks };
}

describe("bulk routes (#594)", () => {
  it("require a session", async () => {
    expect((await send(bulk.PATCH, "/api/bookmarks/bulk", "PATCH", { ids: ["a"], private: true }, false)).status).toBe(401);
    expect((await send(bulk.DELETE, "/api/bookmarks/bulk", "DELETE", { ids: ["a"] }, false)).status).toBe(401);
    expect((await send(appsBulk.DELETE, "/api/apps/bulk", "DELETE", { ids: ["a"] }, false)).status).toBe(401);
  });

  it("refuse a change that changes nothing, and an empty delete", async () => {
    const none = await send(bulk.PATCH, "/api/bookmarks/bulk", "PATCH", { ids: ["a"] });
    expect(none.status).toBe(400);
    expect((await none.json()).error).toBe("Nothing to change");
    expect((await send(appsBulk.DELETE, "/api/apps/bulk", "DELETE", { ids: [] })).status).toBe(400);
  });

  it("change who sees several apps and bookmarks", async () => {
    const { apps, bookmarks } = await seed();
    const res = await send(appsBulk.PATCH, "/api/apps/bulk", "PATCH", {
      ids: [apps[0].id, apps[1].id],
      private: true,
      audience: { users: ["sam"] },
    });
    expect(res.status).toBe(200);
    const { apps: after } = await res.json();
    expect(after.slice(0, 3).map((x: { private: boolean }) => x.private)).toEqual([true, true, false]);
    expect(after[0].audience).toEqual({ users: ["sam"] });

    const bm = await send(bulk.PATCH, "/api/bookmarks/bulk", "PATCH", { ids: [bookmarks[2].id], private: true });
    expect(bm.status).toBe(200);
    expect((await bm.json()).bookmarks.find((b: { id: string }) => b.id === bookmarks[2].id).private).toBe(true);
  });

  it("delete several, and one Undo puts them all back in place", async () => {
    const config = await import("@/lib/config");
    const before = (await config.listBookmarks()).map((b) => b.id);
    const ids = [before[0], before[2]];
    const res = await send(bulk.DELETE, "/api/bookmarks/bulk", "DELETE", { ids });
    expect(res.status).toBe(200);
    const { removed } = await res.json();
    expect(removed.map((r: { index: number }) => r.index)).toEqual([0, 2]);
    expect((await config.listBookmarks()).map((b) => b.id)).toEqual(before.filter((id) => !ids.includes(id)));

    const undo = await send(restore.POST, "/api/bookmarks/restore", "POST", { items: removed });
    expect(undo.status).toBe(200);
    expect((await undo.json()).map((b: { id: string }) => b.id)).toEqual(before);

    const appsBefore = (await config.listApps()).map((a) => a.id);
    const gone = await (await send(appsBulk.DELETE, "/api/apps/bulk", "DELETE", { ids: appsBefore.slice(1) })).json();
    expect(await config.listApps()).toHaveLength(1);
    const back = await send(appsRestore.POST, "/api/apps/restore", "POST", { items: gone.removed });
    expect((await back.json()).map((a: { id: string }) => a.id)).toEqual(appsBefore);
  });

  it("still restores a single row, and 400s a bad list", async () => {
    expect((await send(restore.POST, "/api/bookmarks/restore", "POST", { items: [] })).status).toBe(400);
    expect((await send(appsRestore.POST, "/api/apps/restore", "POST", { items: [{ item: {}, index: 0 }] })).status).toBe(400);
  });
});
