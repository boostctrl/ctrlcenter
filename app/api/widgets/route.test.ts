import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, staleSession } from "@/lib/testing/routes";
import { newInstance } from "@/lib/schema";

// Widget instances (#297): the admin replaces the whole list.
let route: typeof import("./route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  session = await adminSession();
});

const put = (body: unknown, auth = true) =>
  route.PUT(request("/api/widgets", { method: "PUT", body, session: auth ? session : undefined }));

describe("PUT /api/widgets", () => {
  it("requires a session", async () => {
    expect((await put([], false)).status).toBe(401);
  });

  it("rejects an invalid list with a readable 400", async () => {
    const res = await put([{ ...newInstance("feed", "f"), urls: ["ftp://x"] }]);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/http/);
  });

  it("replaces the list and persists it", async () => {
    const list = [
      { ...newInstance("notes", "n1"), content: "one" },
      { ...newInstance("notes", "n2"), content: "two" },
    ];
    const res = await put(list);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(list);
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).widgets.map((w) => w.id)).toEqual(["n1", "n2"]);
  });
});

// #1235: a script, or a page opened before a card was set for some, says
// nothing of who it's for, and would have opened it to everyone.
describe("who sees a card, once it's saved", () => {
  it("stays as it was until it's said, and leaves nothing in the file for everyone", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const one = await import("./[id]/route");
    const stored = async () => (await readConfigInternal()).widgets.map((w) => ("visibility" in w ? w.visibility : "unsaid"));
    const note = { ...newInstance("notes", "plans"), content: "Party" };
    const save = (w: object) => one.PUT(request("/api/widgets/plans", { method: "PUT", body: w, session }), { params: Promise.resolve({ id: "plans" }) });
    await put([note]);
    expect(await stored()).toEqual(["unsaid"]);
    expect((await save({ ...note, visibility: "members" })).status).toBe(200);
    expect(await stored()).toEqual(["members"]);
    expect(await (await save({ ...note, content: "Party on Friday" })).json()).toMatchObject({ content: "Party on Friday", visibility: "members" });
    expect((await put([{ ...note, title: "Plans" }])).status).toBe(200);
    expect((await put({ upsert: [{ ...note, title: "Plans" }] })).status).toBe(200);
    expect(await stored()).toEqual(["members"]);
    expect((await save({ ...note, visibility: "member" })).status).toBe(400);
    expect((await save({ ...note, visibility: "public" })).status).toBe(200);
    expect(await stored()).toEqual(["unsaid"]);
    // One that starts as the admins' keeps saying it.
    await put([{ ...newInstance("api", "meter"), visibility: "public" }]);
    expect(await stored()).toEqual(["public"]);
  });
});

describe("POST /api/widgets", () => {
  const post = (body: unknown, auth = true) =>
    route.POST(request("/api/widgets", { method: "POST", body, session: auth ? session : undefined }));

  it("requires a session and a known type", async () => {
    expect((await post({ type: "notes" }, false)).status).toBe(401);
    expect((await post({ type: "nope" })).status).toBe(400);
  });

  it("adds a widget with its defaults and a fresh id, keeping the rest", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const before = (await readConfigInternal()).widgets.length;
    const res = await post({ type: "feed" });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({ type: "feed", urls: [""] });
    expect(created.id).toMatch(/^feed-[0-9a-f]{8}$/);
    const after = (await readConfigInternal()).widgets;
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)?.id).toBe(created.id);
  });

  it("makes a tile already set to its integration, and none for one that's gone (#1186)", async () => {
    const { mutate } = await import("@/lib/config/store");
    const { integrationSchema } = await import("@/lib/schema");
    await mutate((c) => void c.integrations.push(integrationSchema.parse({ id: "plex", type: "plex" })));
    expect(await (await post({ type: "integration", integration: "plex" })).json()).toMatchObject({ type: "integration", integration: "plex" });
    expect((await post({ type: "integration", integration: "gone" })).status).toBe(400);
  });

  it("copies a widget with all it's set to, credentials kept on the server and alerts off (#830)", async () => {
    const { readConfigInternal, replaceWidgets } = await import("@/lib/config");
    const kept = (await readConfigInternal()).widgets;
    const calendar = { ...newInstance("calendar", "cal"), url: "https://cal.lan/a.ics", username: "ada", password: "hunter2", visibility: "members" as const };
    const api = { ...newInstance("api", "power"), title: "Power", url: "http://nas.lan/p", alerts: true, look: { fill: "none", accent: "sky" } as const };
    await replaceWidgets([...kept, calendar, api]);
    expect((await post({ copyOf: "cal" }, false)).status).toBe(401);
    expect((await post({ copyOf: "nope" })).status).toBe(404);
    const res = await post({ copyOf: "cal" });
    expect(res.status).toBe(201);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
    // The 2.x calendar, whose password is the environment's.
    await replaceWidgets([...(await readConfigInternal()).widgets.filter((w) => w.id !== "calendar"), { ...newInstance("calendar", "calendar"), url: "https://dav.lan", username: "ada" }]);
    expect((await (await post({ copyOf: "calendar" })).json()).error).toContain("CTRLCENTER_CALDAV_PASS");
    await replaceWidgets((await readConfigInternal()).widgets.filter((w) => w.id !== "calendar"));
    await post({ copyOf: "power" });
    const [cal, power] = (await readConfigInternal()).widgets.slice(-2);
    expect(cal).toEqual({ ...calendar, id: cal.id });
    expect(cal.id).toMatch(/^calendar-[0-9a-f]{8}$/);
    // Its own look with it (#831).
    expect(power).toMatchObject({ type: "api", title: "Power", look: { fill: "none", accent: "sky" } });
    expect(power).not.toHaveProperty("alerts");
    await replaceWidgets(kept);
  });

  it("asks a stale session to confirm before re-pointing an API widget, not for other edits (#378)", async () => {
    const api = { ...newInstance("api", "api-1"), url: "http://nas.lan/stats" };
    expect((await put([api])).status).toBe(200);
    const stale = await adminSession();
    await staleSession(stale);
    const putAs = (body: unknown) => route.PUT(request("/api/widgets", { method: "PUT", body, session: stale }));
    expect((await putAs([{ ...api, title: "NAS" }])).status).toBe(200);
    const moved = await putAs([{ ...api, url: "https://evil.example/" }]);
    expect(moved.status).toBe(403);
    expect(await moved.json()).toMatchObject({ reauthRequired: true });
    expect((await putAs([{ ...api, headers: [{ name: "X-Leak", value: "${NAS_TOKEN}" }] }])).status).toBe(403);
    expect((await putAs([api, { ...newInstance("api", "api-2"), url: "http://x.lan" }])).status).toBe(403);
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).widgets).toEqual([{ ...api, title: "NAS" }]);
    // A recent confirmation lets it through.
    expect((await put([{ ...api, url: "https://other.lan/" }])).status).toBe(200);
  });
});

describe("PUT /api/widgets with the admin's placeholders (#382)", () => {
  it("answers with placeholders for header values and keeps the stored ones when they come back", async () => {
    const { SECRET_PLACEHOLDER } = await import("@/lib/schema");
    const api = { ...newInstance("api", "secretapi"), url: "http://x", headers: [{ name: "Authorization", value: "Bearer t" }] };
    const res = await put([api]);
    expect(res.status).toBe(200);
    expect((await res.json())[0].headers[0].value).toBe(SECRET_PLACEHOLDER);
    // Saved back as the form holds it, from a stale session: the value stays
    // and nothing moved, so no confirmation is asked.
    const stale = await adminSession();
    await staleSession(stale);
    const again = await route.PUT(
      request("/api/widgets", { method: "PUT", body: [{ ...api, headers: [{ name: "Authorization", value: SECRET_PLACEHOLDER }] }], session: stale })
    );
    expect(again.status).toBe(200);
    // One that was typed asks, the same as the stored one too. A patch that
    // leaves the card alone doesn't.
    const sent = (body: unknown) => route.PUT(request("/api/widgets", { method: "PUT", body, session: stale }));
    expect((await sent([api])).status).toBe(403);
    expect((await sent({ upsert: [api] })).status).toBe(403);
    expect((await sent({ upsert: [newInstance("clock", "clock-1")] })).status).toBe(200);
    expect((await sent({ remove: ["clock-1"] })).status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    const stored = (await readConfigInternal()).widgets.find((w) => w.id === "secretapi");
    expect(stored?.type === "api" && stored.headers[0].value).toBe("Bearer t");
  });
});

describe("PUT /api/widgets with a patch (#396)", () => {
  it("keeps an instance added elsewhere, applies edits by id, and drops a removed one's rows", async () => {
    const a = { ...newInstance("notes", "p-a"), content: "a" };
    const b = { ...newInstance("notes", "p-b"), content: "b" };
    expect((await put([a, b])).status).toBe(200);
    // The layout editor adds one meanwhile (POST), and places it.
    const added = await (await route.POST(request("/api/widgets", { method: "POST", body: { type: "notes" }, session }))).json();
    const { readConfigInternal, replaceBoards } = await import("@/lib/config");
    const boards = (await readConfigInternal()).boards;
    await replaceBoards(boards.map((bd, i) => ({
      id: bd.id, name: bd.name, visibility: bd.visibility,
      ...(i === 0 ? { layout: { sections: [{ widget: "p-b", span: 1 }, { widget: added.id, span: 1 }] } } : {}),
    })));
    // A list patch from before the add: edits a, removes b.
    const res = await put({ upsert: [{ ...a, content: "a2" }], remove: ["p-b"] });
    expect(res.status).toBe(200);
    const stored = (await readConfigInternal());
    expect(stored.widgets.map((w) => w.id)).toEqual(["p-a", added.id]);
    expect(stored.widgets[0].type === "notes" && stored.widgets[0].content).toBe("a2");
    expect(stored.boards[0].layout.sections.map((r) => r.widget)).toEqual([added.id]);
    // The caps still hold over the combined list.
    const feeds = Array.from({ length: 9 }, (_, i) => ({ ...newInstance("feed", `f${i}`), urls: ["https://x/${i}"] }));
    expect((await put({ upsert: feeds })).status).toBe(400);
  });
});

describe("PUT /api/widgets over a cap (#426)", () => {
  it("lets a patch edit and trim a list already past the feed-card cap, not grow it", async () => {
    const { replaceWidgets, readConfigInternal } = await import("@/lib/config");
    const { MAX_FEED_CARDS } = await import("@/lib/schema");
    // As the 3.0 upgrade leaves a 2.x file with more feed cards than fit.
    const feeds = Array.from({ length: MAX_FEED_CARDS + 2 }, (_, i) => ({
      ...newInstance("feed", `f${i}`),
      urls: ["https://a.example/feed"],
    }));
    await replaceWidgets(feeds);
    expect((await put({ upsert: [{ ...feeds[0], count: 3 }] })).status).toBe(200);
    expect((await put({ remove: ["f1"] })).status).toBe(200);
    // A card of another kind is added as ever.
    const other = await route.POST(request("/api/widgets", { method: "POST", body: { type: "notes" }, session }));
    expect(other.status).toBe(201);
    expect((await put({ remove: [(await other.json()).id] })).status).toBe(200);
    const res = await put({ upsert: [{ ...newInstance("feed", "f-more"), urls: ["https://b.example/feed"] }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(`At most ${MAX_FEED_CARDS} RSS feed cards`);
    const stored = (await readConfigInternal()).widgets;
    expect(stored.map((w) => w.id)).toEqual(feeds.filter((w) => w.id !== "f1").map((w) => w.id));
    expect(stored[0]).toMatchObject({ count: 3 });
  });
});

describe("PUT /api/widgets over the cap on the whole list (#438)", () => {
  it("lets a patch edit and trim a list already past it, not grow it, naming the limit", async () => {
    const { replaceWidgets, readConfigInternal } = await import("@/lib/config");
    const { MAX_WIDGET_INSTANCES } = await import("@/lib/schema");
    const limit = `At most ${MAX_WIDGET_INSTANCES} widgets`;
    // As the 3.0 upgrade leaves a 2.x file with more widgets than fit.
    const notes = Array.from({ length: MAX_WIDGET_INSTANCES + 2 }, (_, i) => newInstance("notes", `n${i}`));
    await replaceWidgets(notes);
    expect((await put({ upsert: [{ ...notes[0], content: "edited" }] })).status).toBe(200);
    expect((await put({ remove: ["n1"] })).status).toBe(200);
    const res = await put({ upsert: [newInstance("notes", "n-more")] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(limit);
    // The palette's add is refused the same way, not with zod's own words.
    const added = await route.POST(request("/api/widgets", { method: "POST", body: { type: "notes" }, session }));
    expect(added.status).toBe(400);
    expect((await added.json()).error).toBe(limit);
    const stored = (await readConfigInternal()).widgets;
    expect(stored.map((w) => w.id)).toEqual(notes.filter((w) => w.id !== "n1").map((w) => w.id));
    expect(stored[0]).toMatchObject({ content: "edited" });
    // The whole list sent back replaces it as long as it doesn't grow.
    expect((await put([...stored, newInstance("notes", "n-more")])).status).toBe(400);
    expect((await put(stored.slice(1))).status).toBe(200);
    expect((await readConfigInternal()).widgets).toHaveLength(MAX_WIDGET_INSTANCES);
  });
});
