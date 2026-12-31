import fs from "node:fs/promises";
import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";
import type { AppItem } from "@/lib/schema";

// Two people changing one app (#1529), each from the app as they opened it.
const YAML = `
schemaVersion: 3
groups:
  - { id: media, name: Media }
  - { id: tools, name: Tools }
apps:
  - id: plex
    name: Plex # the big one
    url: https://plex.test
    group: media
    # A newer version's.
    shine: [bright, brighter]
    private: true
    audience: { users: [sam], until: "2027-01-01" }
  - { id: job, name: Backup, checkType: push }
  - { id: nas, name: NAS, url: "https://nas.test" }
bookmarks:
  - { id: news, name: News, url: "https://news.test", group: tools }
`;

let apps: typeof import("./route");
let list: typeof import("../route");
let bookmarks: typeof import("../../bookmarks/[id]/route");
let config: typeof import("@/lib/config");
let file: string;
let session: string;
const fresh = async () => fs.writeFile(file, YAML, "utf8");

beforeAll(async () => {
  file = await useScratchConfig(YAML);
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  apps = await import("./route");
  list = await import("../route");
  bookmarks = await import("../../bookmarks/[id]/route");
  config = await import("@/lib/config");
  session = await adminSession();
});

const app = async (id = "plex") => (await config.readConfigInternal()).apps.find((a) => a.id === id)!;
const put = async (body: object, id = "plex") => {
  const res = await apps.PUT(request(`/api/apps/${id}`, { method: "PUT", body, session }), { params: Promise.resolve({ id }) });
  return { status: res.status, body: (await res.json()) as AppItem & { error?: string; changed?: string[]; now?: AppItem } };
};

describe("DELETE /api/apps/[id], and a bookmark's", () => {
  it("answers with what was stored, and where, for an Undo", async () => {
    await fresh();
    await put({ subtitle: "The TV's", was: await app() });
    const drop = async (at: { DELETE: (...args: Parameters<typeof apps.DELETE>) => Promise<Response> }, id: string) =>
      (await at.DELETE(request(`/api/apps/${id}`, { method: "DELETE", session }), { params: Promise.resolve({ id }) })).json();
    expect(await drop(apps, "plex")).toMatchObject({ ok: true, removed: { index: 0, item: { id: "plex", subtitle: "The TV's" } } });
    // Gone already, by somebody else.
    expect(await drop(apps, "plex")).toEqual({ ok: true, removed: null });
    expect(await drop(bookmarks, "news")).toMatchObject({ ok: true, removed: { index: 0, item: { id: "news" } } });
  });
});

describe("PUT /api/apps/[id], from the app as it was", () => {
  it("changes that field alone, whatever else was changed since, and keeps what this version doesn't know", async () => {
    await fresh();
    const was = await app();
    expect((await put({ name: "Films", was })).status).toBe(200);
    const { status, body } = await put({ subtitle: "The TV's", was });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "Films", subtitle: "The TV's", audience: { users: ["sam"] } });
    expect((await put({ private: true, audience: { users: ["sam", "kim"] }, was })).status).toBe(200);
    const text = await fs.readFile(file, "utf8");
    expect(text).toMatch(/name: Films # the big one/);
    expect(text).toContain("shine: [ bright, brighter ]");
    expect(text).toContain('until: "2027-01-01"');
  });

  it("puts nothing back that's sent as it was", async () => {
    await fresh();
    const was = await app();
    await put({ name: "Films", was });
    // All of it, as a script that read the app would send it.
    const { status, body } = await put({ ...was, groupName: "Media", subtitle: "The TV's", was });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "Films", subtitle: "The TV's" });
  });

  it("refuses one changed in both places, naming it, with the app as it's stored", async () => {
    await fresh();
    const was = await app();
    await put({ name: "Films", was });
    const { status, body } = await put({ name: "Telly", subtitle: "The TV's", was });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: "This was changed elsewhere since you opened it here", changed: ["name"], now: { id: "plex", name: "Films", subtitle: "" } });
    expect(await app()).toMatchObject({ name: "Films", subtitle: "" });
    // Made from what's stored now, it's taken.
    expect((await put({ name: "Telly", subtitle: "The TV's", was: body.now })).status).toBe(200);
    expect(await app()).toMatchObject({ name: "Telly", subtitle: "The TV's" });
  });

  // #1532.
  it("keeps the tags each put on, and takes off what either did", async () => {
    await fresh();
    await put({ tags: ["tv", "old"] });
    const was = await app();
    expect((await put({ tags: ["tv", "old", "films"], was })).status).toBe(200);
    expect(await put({ tags: ["tv", "home"], was })).toMatchObject({ status: 200, body: { tags: ["tv", "films", "home"] } });
    // The order somebody puts them in is theirs, with nobody else's in it.
    const now = await app();
    expect((await put({ tags: ["home", "tv", "films"], was: now })).body.tags).toEqual(["home", "tv", "films"]);
    // The same change again, as after a reload: nothing.
    expect(await put({ tags: ["home", "tv", "films"], was: now })).toMatchObject({ status: 200, body: { tags: ["home", "tv", "films"] } });
  });

  it("does as it did without it", async () => {
    await fresh();
    await put({ name: "Films" });
    expect((await put({ name: "Plex", subtitle: "x" })).body).toMatchObject({ name: "Plex", subtitle: "x" });
    expect((await put({ name: "x" }, "gone")).status).toBe(404);
    expect((await put({ name: "x", was: "Plex" })).status).toBe(400);
  });

  it("lets one of several at once through where they change the same field, and all where they don't", async () => {
    await fresh();
    const was = await app();
    const names = await Promise.all(["A", "B", "C", "D"].map((name) => put({ name, was })));
    expect(names.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    const taken = names.find((r) => r.status === 200)!.body.name;
    expect((await app()).name).toBe(taken);
    for (const r of names) if (r.status === 409) expect(r.body.now?.name).toBe(taken);
    const all = await Promise.all([put({ subtitle: "S", was }), put({ icon: "plex", was }), put({ monitor: false, was }), put({ groupName: "Tools", was })]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await app()).toMatchObject({ name: taken, subtitle: "S", icon: "plex", monitor: false, group: "tools" });
  });

  it("takes a renamed group for the group it was", async () => {
    await fresh();
    const was = await app();
    await config.replaceGroups([{ id: "media", name: "Films" }, { id: "tools", name: "Tools" }]);
    expect((await put({ groupName: "Tools", was })).body.group).toBe("tools");
    const { body } = await put({ groupName: "Films", was: await app() });
    expect(body.group).toBe("media");
    expect((await put({ groupName: "New one", was })).status).toBe(200);
    // Nothing was made for a change that's refused.
    expect((await put({ groupName: "Another", was })).status).toBe(409);
    expect((await config.readConfigInternal()).groups.map((g) => g.name)).toEqual(["Films", "Tools", "New one"]);
  });

  it("says nothing of a push check's token", async () => {
    await fresh();
    await put({ interval: 60 }, "job");
    const was = await app("job");
    expect(was.pushToken).not.toBe("");
    await put({ name: "Nightly" }, "job");
    const { status, body } = await put({ name: "Weekly", was }, "job");
    expect(status).toBe(409);
    expect(JSON.stringify(body)).not.toContain(was.pushToken);
    expect(body.now).not.toHaveProperty("pushToken");
  });

  it("asks about the URL where it went elsewhere and the push check here", async () => {
    await fresh();
    await put({ url: "https://job.test" }, "job");
    const was = await app("job");
    await put({ url: "" }, "job");
    const { status, body } = await put({ checkType: "http", was }, "job");
    expect(status).toBe(409);
    expect(body.changed).toEqual(["url"]);
    // One that never had one is still told so.
    expect((await put({ checkType: "http", was: await app("job") }, "job")).body.error).toBe("It needs a URL: only a push check can go without one");
  });

  it("says one is gone, and adds it again as it's sent, once, in its place", async () => {
    await fresh();
    await put({ interval: 60 }, "job");
    const was = await app("job");
    await config.deleteApp("job");
    expect((await put({ name: "Nightly", was }, "job")).status).toBe(404);
    const again = { name: "Nightly", groupName: "Media", was, restoreAt: 1 };
    const both = await Promise.all([put(again, "job"), put({ ...again, name: "Nightly" }, "job")]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const { apps: now } = await config.readConfigInternal();
    expect(now.map((a) => a.id)).toEqual(["plex", "job", "nas"]);
    expect(now[1]).toMatchObject({ name: "Nightly", group: "media", pushToken: was.pushToken, interval: 60 });
    // Nothing in it that says who sees it: no one new does.
    await config.deleteApp("job");
    await put({ name: "Nightly", was: { name: "x", checkType: "push" }, restoreAt: 0 }, "job");
    expect(await app("job")).toMatchObject({ private: true });
    // It has to be one.
    expect((await put({ name: "x", was: {}, restoreAt: 0 }, "never")).status).toBe(400);
  });

  it("asks who's there as it did", async () => {
    await fresh();
    const res = await apps.PUT(request("/api/apps/plex", { method: "PUT", body: { name: "x", was: {}, restoreAt: 0 } }), { params: Promise.resolve({ id: "plex" }) });
    expect(res.status).toBe(401);
    expect(((await (await list.GET(request("/api/apps", { session }))).json()) as AppItem[]).length).toBe(3);
  });
});

describe("PUT /api/bookmarks/[id], from the bookmark as it was", () => {
  const bookmark = async () => (await config.readConfigInternal()).bookmarks[0];
  const send = async (body: object) => {
    const res = await bookmarks.PUT(request("/api/bookmarks/news", { method: "PUT", body, session }), { params: Promise.resolve({ id: "news" }) });
    return { status: res.status, body: await res.json() };
  };

  it("does the same: a field alone, one changed in both, and one that's gone", async () => {
    await fresh();
    const was = await bookmark();
    const all = await Promise.all([send({ name: "Papers", was }), send({ icon: "news", was }), send({ groupName: "Media", was })]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await bookmark()).toMatchObject({ name: "Papers", icon: "news", group: "media" });
    expect(await send({ url: "https://papers.test", name: "Press", was })).toMatchObject({ status: 409, body: { changed: ["name"], now: { name: "Papers", url: "https://news.test" } } });
    await config.deleteBookmark("news");
    expect((await send({ name: "Press", was })).status).toBe(404);
    expect((await send({ name: "Press", was, restoreAt: 9 })).status).toBe(200);
    expect(await bookmark()).toMatchObject({ id: "news", name: "Press", group: "tools" });
  });
});
