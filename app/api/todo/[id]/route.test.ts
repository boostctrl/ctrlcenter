import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminSession, memberSession, request, useScratchConfig } from "@/lib/testing/routes";
import { MAX_TODO_ITEMS, type TodoList } from "@/lib/todo";

// Who may change a to-do list (#1438): someone signed in who can see its card,
// on a board they can open, asked of the server at every change.
let configPath: string;
let route: typeof import("./route");
let admin: string;
let sam: string;
let kim: string;

const YAML_CONFIG = {
  widgets: ["shopping", "chores", "garage", "tucked", "nowhere"].map((id) => ({ id, type: "todo", title: id })).concat([{ id: "note", type: "notes", title: "Note" }]),
  boards: [
    { id: "home", name: "Home", layout: { sections: [{ widget: "shopping" }, { widget: "note" }, { widget: "tucked", hidden: true }] } },
    { id: "family", name: "Family", visibility: "private", audience: { groups: ["family"] }, layout: { sections: [{ widget: "chores" }] } },
    { id: "infra", name: "Infra", visibility: "private", layout: { sections: [{ widget: "garage" }] } },
  ],
};

beforeAll(async () => {
  configPath = await useScratchConfig(YAML.dump({ ...YAML_CONFIG, auth: { groups: [{ id: "family", name: "Family" }] } }));
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  admin = await adminSession();
  sam = await memberSession("sam");
  kim = await memberSession("kim", ["family"]);
});
beforeEach(() => fs.rm(path.join(path.dirname(configPath), "todo"), { recursive: true, force: true }));

const change = (id: string, session: string | undefined, body: unknown = { do: "add", id: "a", text: "Milk" }, headers: Record<string, string> = {}) =>
  route.PATCH(request(`/api/todo/${id}`, { method: "PATCH", session, body, headers }), { params: Promise.resolve({ id }) });
const files = () => fs.readdir(path.join(path.dirname(configPath), "todo")).catch(() => []);

describe("PATCH /api/todo/[id]", () => {
  it("isn't for a visitor, even on a board everyone sees", async () => {
    expect((await change("shopping", undefined)).status).toBe(401);
    expect(await files()).toEqual([]);
  });

  it("is for anyone signed in who can see the card, and answers with the list", async () => {
    const mine = await change("shopping", sam);
    expect(mine.status).toBe(200);
    expect(((await mine.json()) as { list: TodoList }).list.items).toEqual([{ id: "a", text: "Milk", done: false }]);
    // With what someone else did meanwhile.
    const theirs = (await (await change("shopping", admin, { do: "add", id: "b", text: "Eggs" })).json()) as { list: TodoList };
    expect(theirs.list.items.map((i) => i.text)).toEqual(["Milk", "Eggs"]);
  });

  it("says a card isn't there to someone who can't see it", async () => {
    expect((await change("chores", kim)).status).toBe(200);
    expect((await change("garage", admin)).status).toBe(200);
    // On a board that isn't theirs, tucked away on one that is, on no board,
    // another kind of card, and none at all: each the same answer.
    const said = await Promise.all(["chores", "garage", "tucked", "nowhere", "note", "never-was", "../config"].map(async (id) => {
      const res = await change(id, sam);
      return [res.status, await res.text()];
    }));
    expect(new Set(said.map(String)).size).toBe(1);
    expect(said[0][0]).toBe(404);
    expect((await files()).sort()).toEqual(["chores.json", "garage.json"]);
  });

  it("isn't for another site's page, or an API token", async () => {
    expect((await change("shopping", sam, undefined, { "sec-fetch-site": "cross-site" })).status).toBe(401);
    const { token } = await (await import("@/lib/api-tokens")).createToken("sam", "t", "actions", 30);
    expect((await change("shopping", undefined, undefined, { authorization: `Bearer ${token}` })).status).toBe(401);
    expect(await files()).toEqual([]);
  });

  it("takes a change and nothing else", async () => {
    for (const body of ["x", {}, { do: "add", id: "a" }, { do: "add", id: "a", text: "  " }, { do: "add", id: "../a", text: "x" }, { do: "tick", id: "a", done: "yes" }, { do: "put", items: [] }, { do: "put", items: [{ id: "a", text: "x", done: false, at: -1 }] }, { do: "remove", id: "a" }, { do: "set", items: [] }])
      expect((await change("shopping", sam, body)).status, JSON.stringify(body)).toBe(400);
    expect(await files()).toEqual([]);
  });

  it("puts back what was removed, where it was", async () => {
    for (const id of ["a", "b", "c"]) await change("shopping", sam, { do: "add", id, text: id });
    await change("shopping", sam, { do: "remove", ids: ["b"] });
    const res = await change("shopping", sam, { do: "put", items: [{ id: "b", text: "b", done: true, at: 1 }] });
    expect(((await res.json()) as { list: TodoList }).list.items).toEqual([{ id: "a", text: "a", done: false }, { id: "b", text: "b", done: true }, { id: "c", text: "c", done: false }]);
  });

  it("says why when the list is full, or can't be read", async () => {
    const dir = path.join(path.dirname(configPath), "todo");
    await fs.mkdir(dir, { recursive: true });
    const items = Array.from({ length: MAX_TODO_ITEMS }, (_, i) => ({ id: `i${i}`, text: "x", done: false }));
    await fs.writeFile(path.join(dir, "shopping.json"), JSON.stringify({ at: 1, items }));
    const full = await change("shopping", sam);
    expect([full.status, (await full.json()).error]).toEqual([409, expect.stringContaining("100 things at most")]);
    await fs.writeFile(path.join(dir, "shopping.json"), "{");
    expect((await change("shopping", sam)).status).toBe(503);
  });
});
