import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { defaultSpanFor } from "@/lib/layout";
import { useScratchConfig, request, adminSession, params } from "@/lib/testing/routes";

// Boards (#298): the admin replaces the list; the layout editor saves one
// board's rows.
let route: typeof import("./route");
let layoutRoute: typeof import("./[id]/layout/route");
let session: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  layoutRoute = await import("./[id]/layout/route");
  session = await adminSession();
});

const put = (body: unknown, auth = true) =>
  route.PUT(request("/api/boards", { method: "PUT", body, session: auth ? session : undefined }));
const putLayout = (id: string, body: unknown, auth = true) =>
  layoutRoute.PUT(
    request(`/api/boards/${id}/layout`, { method: "PUT", body, session: auth ? session : undefined }),
    params({ id })
  );
const stored = async () => (await import("@/lib/config")).readConfigInternal();

describe("PUT /api/boards", () => {
  it("requires a session", async () => {
    expect((await put([], false)).status).toBe(401);
  });

  it("rejects an invalid list with a 400", async () => {
    expect((await put([])).status).toBe(400);
    expect((await put([{ id: "a b", name: "", visibility: "public" }])).status).toBe(400);
  });

  it("sets a board's icon, keeps it when a save leaves it out, and clears it with \"\" (#316)", async () => {
    const current = (await stored()).boards.map(({ id, name, visibility }) => ({ id, name, visibility }));
    const home = current[0].id;
    expect((await put(current.map((b) => (b.id === home ? { ...b, icon: "jellyfin" } : b)))).status).toBe(200);
    expect((await stored()).boards[0].icon).toBe("jellyfin");
    // The editor's board menu saves without icons.
    expect((await put(current)).status).toBe(200);
    expect((await stored()).boards[0].icon).toBe("jellyfin");
    expect((await put(current.map((b) => (b.id === home ? { ...b, icon: "" } : b)))).status).toBe(200);
    expect((await stored()).boards[0]).not.toHaveProperty("icon");
  });

  it("keeps a board's stored rows when none are sent, and starts a new board empty", async () => {
    const before = (await stored()).boards[0].layout;
    const res = await put([
      { id: "infra", name: "Infra", visibility: "private" },
      { id: "home", name: "Start", visibility: "public" },
    ]);
    expect(res.status).toBe(200);
    const { boards } = await stored();
    expect(boards.map((b) => [b.id, b.name, b.visibility])).toEqual([
      ["infra", "Infra", "private"],
      ["home", "Start", "public"],
    ]);
    expect(boards[1].layout).toEqual(before);
    expect(boards[0].layout.sections).toEqual([]);
  });

  it("replaces a board's rows when they're sent", async () => {
    await put([
      { id: "infra", name: "Infra", visibility: "private", layout: { sections: [{ widget: "notes", span: 12 }] } },
      { id: "home", name: "Start", visibility: "public" },
    ]);
    expect((await stored()).boards[0].layout.sections).toEqual([{ widget: "notes", span: 12 }]);
  });
});

describe("PUT /api/boards/<id>/layout", () => {
  it("requires a session", async () => {
    expect((await putLayout("home", { sections: [] }, false)).status).toBe(401);
  });

  it("404s an unknown board and 400s bad rows", async () => {
    expect((await putLayout("nope", { sections: [] })).status).toBe(404);
    expect((await putLayout("home", { sections: [{ widget: "apps", span: 30 }] })).status).toBe(400);
  });

  it("saves the board's rows and the site-wide page values", async () => {
    const sections = [{ widget: "apps", span: 12, hidden: false, cards: 3 }];
    const res = await putLayout("home", { sections, scale: 110, gap: 24 });
    expect(res.status).toBe(200);
    const config = await stored();
    expect(config.boards.find((b) => b.id === "home")?.layout.sections).toEqual(sections);
    expect(config.boards.find((b) => b.id === "infra")?.layout.sections).toEqual([{ widget: "notes", span: 12 }]);
    expect(config.settings.layout).toMatchObject({ scale: 110, gap: 24 });
  });
});

describe("a phone's own arrangement (#828)", () => {
  const home = async () => (await stored()).boards.find((b) => b.id === "home")!.layout;
  const sections = [{ widget: "apps", span: 12 }, { widget: "notes", span: 12 }];
  const phone = [{ widget: "notes" }, { widget: "apps", hidden: true }];

  it("is stored with the rows, and only what it needs of a card", async () => {
    expect((await putLayout("home", { sections, phone: [{ widget: "notes", hidden: false }, { widget: "apps", hidden: true }] })).status).toBe(200);
    expect(await home()).toEqual({ sections, phone });
  });

  it("stays when a save leaves it out, from the editor or the boards' list", async () => {
    expect((await putLayout("home", { sections })).status).toBe(200);
    expect((await home()).phone).toEqual(phone);
    const boards = (await stored()).boards.map(({ id, name, visibility }) => ({ id, name, visibility, ...(id === "home" ? { layout: { sections } } : {}) }));
    expect((await put(boards)).status).toBe(200);
    expect((await home()).phone).toEqual(phone);
  });

  it("leaves the rows as they are when it's saved alone", async () => {
    expect((await putLayout("home", { phone: [{ widget: "notes" }] })).status).toBe(200);
    expect(await home()).toEqual({ sections, phone: [{ widget: "notes" }] });
    expect((await putLayout("home", { phone })).status).toBe(200);
  });

  it("goes with null, and is refused when it isn't a list of cards", async () => {
    expect((await putLayout("home", { sections, phone: [{ widget: 5 }] })).status).toBe(400);
    expect((await home()).phone).toEqual(phone);
    expect((await putLayout("home", { sections, phone: null })).status).toBe(200);
    expect(await home()).toEqual({ sections });
  });
});

// Two editors of one board: the second's save put it back as that editor had
// loaded it, with the first's change gone.
describe("a board changed elsewhere since the editor had it (#1314)", () => {
  const home = async () => (await stored()).boards.find((b) => b.id === "home")!.layout;
  const row = (widget: string, more = {}) => ({ widget, span: 12, hidden: false, ...more });
  const [apps, notes, clock] = ["apps", "notes", "clock"].map((id) => row(id));
  const loaded = { sections: [apps, notes, clock] };
  const shown = async () => (await home()).sections.filter((r) => !r.hidden).map((r) => r.widget);
  beforeEach(async () => {
    expect((await putLayout("home", { ...loaded, phone: null, areas: null })).status).toBe(200);
  });

  it("keeps both changes when they're to different cards, and answers with the board", async () => {
    expect((await putLayout("home", { sections: [clock, apps, notes], was: [loaded] })).status).toBe(200);
    const res = await putLayout("home", { sections: [apps, row("notes", { span: 24 }), clock], was: [loaded] });
    expect(res.status).toBe(200);
    expect(await shown()).toEqual(["clock", "apps", "notes"]);
    expect((await home()).sections.find((r) => r.widget === "notes")?.span).toBe(24);
    const { layout } = await res.json();
    expect(layout.sections.slice(0, 3)).toMatchObject([{ id: "clock", type: "clock" }, { id: "apps" }, { id: "notes", span: 24 }]);
  });

  it("stores nothing when they can't both be kept, and answers with the newer board", async () => {
    await putLayout("home", { sections: [clock, apps, notes], was: [loaded] });
    const before = await stored();
    const res = await putLayout("home", { sections: [notes, apps, clock], scale: 90, was: [loaded] });
    expect(res.status).toBe(409);
    const { error, layout } = await res.json();
    expect(error).toMatch(/changed elsewhere/);
    expect(layout.sections.slice(0, 3).map((w: { id: string }) => w.id)).toEqual(["clock", "apps", "notes"]);
    expect(await stored()).toEqual(before);
    // Made to the newer one, it goes over it.
    expect((await putLayout("home", { sections: [notes, apps, clock], was: [{ sections: [clock, apps, notes] }] })).status).toBe(200);
    expect(await shown()).toEqual(["notes", "apps", "clock"]);
  });

  it("keeps the wide screen's arrangement and a phone's apart", async () => {
    await putLayout("home", { sections: [clock, apps, notes], was: [loaded] });
    const phone = [{ widget: "notes" }, { widget: "apps" }, { widget: "clock" }];
    expect((await putLayout("home", { phone, was: [loaded] })).status).toBe(200);
    expect([await shown(), (await home()).phone]).toEqual([["clock", "apps", "notes"], phone]);
    expect((await putLayout("home", { phone: [{ widget: "clock" }, { widget: "notes" }, { widget: "apps" }], was: [loaded] })).status).toBe(409);
  });

  it("answers with no board while nobody else changed it, however quick its saves are", async () => {
    const [first, second] = [[notes, apps, clock], [notes, clock, apps]];
    expect(await (await putLayout("home", { sections: first, was: [loaded] })).json()).toEqual({ ok: true });
    // The first one's answer was lost: it's stored, though the editor can't know.
    expect(await (await putLayout("home", { sections: second, was: [loaded, { sections: first }] })).json()).toEqual({ ok: true });
    expect(await shown()).toEqual(["notes", "clock", "apps"]);
    // And taken back, with its answer lost too.
    expect((await putLayout("home", { ...loaded, was: [{ sections: first }, { sections: second }] })).status).toBe(200);
    expect(await shown()).toEqual(["apps", "notes", "clock"]);
  });

  // #1374: the later save's went in with nothing said.
  it("holds for the site's scale and spacing, each of them one value", async () => {
    const had = { scale: 100, gap: 24, topGap: 24 };
    const layout = async () => (({ scale, gap, topGap }) => ({ scale, gap, topGap }))((await stored()).settings.layout);
    expect((await putLayout("home", had)).status).toBe(200);
    expect(await (await putLayout("home", { scale: 90, pageWas: [had] })).json()).toEqual({ ok: true });
    // Another of them: both are kept, and the answer has the first.
    expect(await (await putLayout("home", { gap: 32, pageWas: [had] })).json()).toEqual({ ok: true, page: { ...had, scale: 90, gap: 32 } });
    // The same one: nothing is stored, the rows sent with it included.
    const refused = await putLayout("home", { scale: 110, sections: [clock, apps, notes], was: [loaded], pageWas: [had] });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ page: { ...had, scale: 90, gap: 32 }, layout: { sections: expect.any(Array) } });
    expect([await layout(), await shown()]).toEqual([{ ...had, scale: 90, gap: 32 }, ["apps", "notes", "clock"]]);
    // Both made it the same, one of its own saves got no answer, or an older
    // page says nothing of what it had: stored.
    expect((await putLayout("home", { scale: 90, pageWas: [had] })).status).toBe(200);
    expect((await putLayout("home", { scale: 110, pageWas: [had, { ...had, scale: 90 }] })).status).toBe(200);
    expect((await putLayout("home", { scale: 100 })).status).toBe(200);
    expect((await layout()).scale).toBe(100);
  });

  it("isn't changed by a widget added or deleted elsewhere, or a file written by hand", async () => {
    const { addWidget, removeWidget } = await import("@/lib/config");
    // Rows as someone writes them: the widths are the widgets' own.
    const plain = { sections: [{ widget: "apps" }, { widget: "notes" }] };
    expect((await putLayout("home", plain)).status).toBe(200);
    const page = { sections: [row("apps", { span: defaultSpanFor("apps") }), row("notes", { span: defaultSpanFor("notes") })] };
    const added = await addWidget("notes");
    expect(await (await putLayout("home", { sections: page.sections.toReversed(), was: [page] })).json()).toEqual({ ok: true });
    await removeWidget(added.id);
    const gone = { sections: [...page.sections.toReversed(), row("deleted-since")] };
    expect(await (await putLayout("home", { ...page, was: [gone] })).json()).toEqual({ ok: true });
    expect(await shown()).toEqual(["apps", "notes"]);
  });

  it("still saves an older page, which says nothing of what it had", async () => {
    await putLayout("home", { sections: [clock, apps, notes], was: [loaded] });
    expect((await putLayout("home", { sections: [notes, apps, clock] })).status).toBe(200);
    expect(await shown()).toEqual(["notes", "apps", "clock"]);
  });

  it("holds for Boards & widgets too, which says so in words", async () => {
    await putLayout("home", { sections: [clock, apps, notes], areas: null, was: [loaded] });
    const save = (sections: object[]) => put({ upsert: [{ id: "home", name: "Start", visibility: "public", layout: { sections, was: [loaded] } }] });
    expect((await save([apps, row("notes", { hidden: true }), clock])).status).toBe(200);
    expect(await shown()).toEqual(["clock", "apps"]);
    const refused = await save([notes, apps, clock]);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatch(/^Start was changed elsewhere since you opened this page\. Reload/);
    expect(await shown()).toEqual(["clock", "apps"]);
  });
});

describe("a board's sections (#829)", () => {
  const home = async () => (await stored()).boards.find((b) => b.id === "home")!.layout;
  const sections = [{ widget: "apps", span: 12, area: "s" }, { widget: "notes", span: 12 }];
  const areas = [{ id: "s", title: "Films", collapsed: true }];

  it("are stored with the rows, without one that has no card, and stay when a save leaves them out", async () => {
    expect((await putLayout("home", { sections, areas: [...areas, { id: "t", title: "Nothing in it" }] })).status).toBe(200);
    expect(await home()).toEqual({ sections, areas });
    expect((await putLayout("home", { sections: [...sections].reverse() })).status).toBe(200);
    expect((await home()).areas).toEqual(areas);
    const boards = (await stored()).boards.map(({ id, name, visibility }) => ({ id, name, visibility, ...(id === "home" ? { layout: { sections } } : {}) }));
    expect((await put(boards)).status).toBe(200);
    expect(await home()).toEqual({ sections, areas });
  });

  it("can be named alone, and refuse one with no title", async () => {
    expect((await putLayout("home", { areas: [{ id: "s", title: "Cinema", collapsed: false }] })).status).toBe(200);
    expect(await home()).toEqual({ sections, areas: [{ id: "s", title: "Cinema" }] });
    expect((await putLayout("home", { areas: [{ id: "s", title: "  " }] })).status).toBe(400);
  });

  it("stay when another tab, which never heard of one, names its own", async () => {
    const both = [{ widget: "apps", span: 12, area: "s" }, { widget: "notes", span: 12, area: "t" }];
    expect((await putLayout("home", { sections: both, areas: [{ id: "s", title: "Films" }, { id: "t", title: "Made since" }] })).status).toBe(200);
    expect((await putLayout("home", { areas: [{ id: "s", title: "Cinema" }] })).status).toBe(200);
    expect(await home()).toEqual({ sections: both, areas: [{ id: "s", title: "Cinema" }, { id: "t", title: "Made since" }] });
  });

  it("go with their last card, or with null, and no row is left naming one", async () => {
    expect((await putLayout("home", { sections: [{ widget: "apps", span: 12 }, { widget: "notes", span: 12, area: "gone" }] })).status).toBe(200);
    expect(await home()).toEqual({ sections: [{ widget: "apps", span: 12 }, { widget: "notes", span: 12 }] });
    expect((await putLayout("home", { sections, areas })).status).toBe(200);
    expect((await putLayout("home", { areas: null })).status).toBe(200);
    expect(await home()).toEqual({ sections: [{ widget: "apps", span: 12 }, { widget: "notes", span: 12 }] });
  });
});

describe("PUT /api/boards with a patch (#396)", () => {
  it("touches only the boards named, so another tab's board and its visibility survive", async () => {
    const current = (await stored()).boards.map(({ id, name, visibility }) => ({ id, name, visibility }));
    const home = current[0].id;
    // Tab B: a private board, and the home board set private.
    expect(
      (await put([...current.map((b) => (b.id === home ? { ...b, visibility: "private" } : b)), { id: "infra-396", name: "Infra 396", visibility: "private" }])).status
    ).toBe(200);
    // Tab A, from its page-load copy: renames the home board with a patch.
    const res = await put({ upsert: [{ id: home, name: "Front", visibility: "private" }] });
    expect(res.status).toBe(200);
    const boards = (await stored()).boards;
    expect(boards.map((b) => [b.id, b.name, b.visibility])).toEqual(
      expect.arrayContaining([[home, "Front", "private"], ["infra-396", "Infra 396", "private"]])
    );
    // Remove and reorder, and the last board can't go.
    expect((await put({ remove: ["infra-396"] })).status).toBe(200);
    expect((await stored()).boards.some((b) => b.id === "infra-396")).toBe(false);
    const ids = (await stored()).boards.map((b) => b.id);
    if (ids.length > 1) {
      expect((await put({ order: [...ids].reverse() })).status).toBe(200);
      expect((await stored()).boards.map((b) => b.id)).toEqual([...ids].reverse());
    }
    expect((await put({ remove: (await stored()).boards.map((b) => b.id) })).status).toBe(400);
    expect((await put({ upsert: "nope" })).status).toBe(400);
  });
});

describe("DELETE /api/boards/<id> (#827)", () => {
  it("deletes the board, and only when asked the cards on no other one", async () => {
    const { DELETE } = await import("./[id]/route");
    const { mutate } = await import("@/lib/config/store");
    const { newInstance, boardSchema } = await import("@/lib/schema");
    const del = (id: string, query = "", auth = true) => DELETE(request(`/api/boards/${id}${query}`, { method: "DELETE", session: auth ? session : undefined }), params({ id }));
    const board = (id: string, sections: unknown[]) => boardSchema.parse({ id, name: id, layout: { sections } });
    const before = await stored();
    await mutate((c) => {
      for (const id of ["own", "shared", "off"]) c.widgets.push(newInstance("notes", id));
      c.boards.push(
        board("one", [{ widget: "own" }, { widget: "shared" }, { widget: "off", hidden: true }, { widget: "gone" }]),
        board("two", [{ widget: "shared" }, { widget: "own", hidden: true }]),
        board("three", [{ widget: "shared" }])
      );
    });
    expect((await del("one", "", false)).status).toBe(401);
    expect((await del("nope")).status).toBe(404);
    expect(await (await del("one", "?cards=own")).json()).toEqual({ widgets: ["own"] });
    let now = await stored();
    expect(now.boards.map((b) => b.id)).toEqual([...before.boards.map((b) => b.id), "two", "three"]);
    expect(now.widgets.slice(before.widgets.length).map((w) => w.id)).toEqual(["shared", "off"]);
    expect(now.boards.find((b) => b.id === "two")!.layout.sections.map((r) => r.widget)).toEqual(["shared"]);
    expect(await (await del("two")).json()).toEqual({ widgets: [] });
    now = await stored();
    expect(now.widgets.some((w) => w.id === "shared")).toBe(true);
    await mutate((c) => {
      c.widgets = before.widgets;
      c.boards = before.boards.slice(0, 1);
    });
    expect((await del(before.boards[0].id, "?cards=own")).status).toBe(400);
    await mutate((c) => void (c.boards = before.boards));
  });
});

describe("POST /api/boards (#827)", () => {
  const post = (body: unknown, auth = true) => route.POST(request("/api/boards", { method: "POST", body, session: auth ? session : undefined }));

  it("requires a session, a name and a template it knows", async () => {
    expect((await post({ name: "Lab", template: "lab" }, false)).status).toBe(401);
    expect((await post({ name: "  " })).status).toBe(400);
    expect((await post({ name: "Lab", template: "nope" })).status).toBe(400);
    expect((await post({ name: "Media", template: "media", tiles: "all" })).status).toBe(400);
  });

  it("adds a board with cards of its own, and changes nothing already there", async () => {
    const before = await stored();
    const res = await post({ name: "Family", template: "family" });
    expect(res.status).toBe(201);
    const made = await res.json();
    const after = await stored();
    expect(after.boards.slice(0, -1)).toEqual(before.boards);
    expect(after.widgets.slice(0, before.widgets.length)).toEqual(before.widgets);
    expect(after.boards.at(-1)).toEqual(made.board);
    const added = after.widgets.slice(before.widgets.length).map((w) => w.id);
    expect(made.board.layout.sections.map((r: { widget: string }) => r.widget)).toEqual(added);
    expect(new Set(after.widgets.map((w) => w.id)).size).toBe(after.widgets.length);
    // A phone has the time under the weather, not past the calendar (#1294).
    expect(made.board.layout.phone).toEqual([{ widget: added[0] }, { widget: added[2] }]);
    expect(added[2]).toMatch(/^clock-/);
    // The same name again is a board of its own.
    expect((await (await post({ name: "Family" })).json()).board).toMatchObject({ id: "family-2", layout: { sections: [] } });
  });

  it("refuses a template there's no room for, and stores none of it", async () => {
    const { mutate } = await import("@/lib/config/store");
    const { MAX_WIDGET_INSTANCES, newInstance } = await import("@/lib/schema");
    await mutate((c) => {
      while (c.widgets.length < MAX_WIDGET_INSTANCES - 2) c.widgets.push(newInstance("notes", `filler-${c.widgets.length}`));
    });
    const before = await stored();
    const res = await post({ name: "Office", template: "office" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("adds 5 widgets, and there's room for 2");
    expect((await stored()).boards).toEqual(before.boards);
    expect((await stored()).widgets).toEqual(before.widgets);
    expect((await post({ name: "Plain" })).status).toBe(201);
  });
});
