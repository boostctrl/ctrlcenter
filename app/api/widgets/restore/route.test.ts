import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminSession, params, request, useScratchConfig } from "@/lib/testing/routes";
import { newInstance, type Board, type WidgetInstance } from "@/lib/schema";

// Undo for widgets removed on Boards & widgets (#1527).
let one: typeof import("../[id]/route");
let route: typeof import("./route");
let session: string;

const calendar = { ...newInstance("calendar", "cal-1"), url: "https://dav.example/cal", username: "me", password: "s3cret", visibility: "admin" } as WidgetInstance;
const notes = { ...newInstance("notes", "notes-1"), content: "keep me" } as WidgetInstance;
const todo = newInstance("todo", "todo-1");
const clock = newInstance("clock", "clock-1");
const row = (widget: string, more: object = {}) => ({ widget, span: 8, hidden: false, ...more });
const boards = [
  { id: "home", name: "Home", visibility: "public", layout: { sections: [row("cal-1", { hidden: true, span: 12 }), row("clock-1"), row("notes-1", { area: "s" })], areas: [{ id: "s", title: "Ours" }], phone: [{ widget: "notes-1" }, { widget: "clock-1" }] } },
  { id: "den", name: "Den", visibility: "private", layout: { sections: [row("todo-1", { hidden: true }), row("clock-1")] } },
] as Board[];

const config = async () => (await import("@/lib/config")).readConfigInternal();
const lists = () => import("@/lib/todo-lists");

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  one = await import("../[id]/route");
  route = await import("./route");
  session = await adminSession();
});
beforeEach(async () => {
  const { replaceWidgets, mutateForTest } = { ...(await import("@/lib/config")), mutateForTest: (await import("@/lib/config/store")).mutate };
  await replaceWidgets([calendar, notes, todo, clock]);
  await mutateForTest((c) => void (c.boards = structuredClone(boards)));
  await (await lists()).changeTodoList("todo-1", { do: "add", id: "milk", text: "Milk" });
});

const remove = (id: string, undo: string) => one.DELETE(request(`/api/widgets/${id}?undo=${undo}`, { method: "DELETE", session }), params({ id }));
const undo = (key: unknown, auth = true) => route.POST(request("/api/widgets/restore", { method: "POST", body: { undo: key }, session: auth ? session : undefined }));

describe("/api/widgets/restore", () => {
  it("is an admin's", async () => {
    await remove("notes-1", "r-1");
    expect((await undo("r-1", false)).status).toBe(401);
    expect((await undo("r-1")).status).toBe(200);
  });

  it("puts every widget back as it was: its password, who sees it, its places and its list", async () => {
    const was = await config();
    for (const id of ["cal-1", "notes-1", "todo-1"]) expect((await remove(id, "r-2")).status).toBe(204);
    expect((await config()).widgets.map((w) => w.id)).toEqual(["clock-1"]);
    expect((await (await lists()).readTodoList("todo-1")).items).toEqual([]);
    const res = await undo("r-2");
    expect(res.status).toBe(200);
    const now = await config();
    expect(now.widgets).toEqual(was.widgets);
    expect(now.boards).toEqual(was.boards);
    expect((await (await lists()).readTodoList("todo-1")).items).toEqual([{ id: "milk", text: "Milk", done: false }]);
    // The answer is for the admin's page, which never has a password (#382).
    const body = await res.text();
    expect(body).toContain("cal-1");
    expect(body).not.toContain("s3cret");
  });

  it("does it once, and only for what's still kept", async () => {
    await remove("notes-1", "r-3");
    expect((await undo("r-3")).status).toBe(200);
    expect((await undo("r-3")).status).toBe(404);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await remove("notes-1", "r-4");
      vi.setSystemTime(Date.now() + 61 * 60_000);
      expect((await undo("r-4")).status).toBe(404);
    } finally {
      vi.useRealTimers();
    }
    expect((await undo("")).status).toBe(400);
    expect((await one.DELETE(request("/api/widgets/clock-1?undo=no%20name", { method: "DELETE", session }), params({ id: "clock-1" }))).status).toBe(400);
  });

  it("leaves alone what has changed meanwhile", async () => {
    const { mutate } = await import("@/lib/config/store");
    await remove("notes-1", "r-5");
    await mutate((c) => {
      c.boards = c.boards.filter((b) => b.id !== "den");
      c.boards[0].layout.sections = [row("clock-1", { span: 24 })];
      c.boards[0].name = "Hall";
    });
    expect((await undo("r-5")).status).toBe(200);
    const [hall, ...rest] = (await config()).boards;
    expect(rest).toEqual([]);
    expect(hall.name).toBe("Hall");
    expect(hall.layout).toMatchObject({ sections: [{ widget: "clock-1", span: 24 }, { widget: "notes-1", area: "s" }], areas: [{ id: "s", title: "Ours" }] });
  });
});
