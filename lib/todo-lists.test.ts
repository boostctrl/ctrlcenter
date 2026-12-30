import fs from "node:fs/promises";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useScratchConfig } from "./testing/routes";
import {
  TodoFullError,
  TodoUnreadableError,
  changeTodoList,
  exportTodoLists,
  importTodoLists,
  parseBundledTodoLists,
  pruneTodoLists,
  readTodoList,
  removeTodoLists,
} from "./todo-lists";
import { MAX_TODO_ITEMS } from "./todo";

// What's on a to-do list card (#1438), on the server.
let dir: string;
beforeAll(async () => {
  dir = path.join(path.dirname(await useScratchConfig()), "todo");
});
beforeEach(() => fs.rm(dir, { recursive: true, force: true }));

const add = (card: string, id: string, text = id) => changeTodoList(card, { do: "add", id, text });
const texts = async (card: string) => (await readTodoList(card)).items.map((i) => i.text);

describe("the to-do lists", () => {
  it("keep one file a card, readable by the server alone", async () => {
    expect(await readTodoList("shopping")).toEqual({ at: 0, items: [] });
    const list = await add("shopping", "a", "Milk");
    expect(list.items).toEqual([{ id: "a", text: "Milk", done: false }]);
    expect(await readTodoList("shopping")).toEqual(list);
    expect(await readTodoList("chores")).toEqual({ at: 0, items: [] });
    expect((await fs.stat(path.join(dir, "shopping.json"))).mode & 0o777).toBe(0o600);
  });

  it("have everyone's changes when they come at once", async () => {
    await add("shopping", "a", "Milk");
    await Promise.all([
      ...Array.from({ length: 20 }, (_, i) => add("shopping", `n${i}`)),
      changeTodoList("shopping", { do: "tick", id: "a", done: true }),
      ...Array.from({ length: 20 }, (_, i) => add("shopping", `m${i}`)),
    ]);
    const { items } = await readTodoList("shopping");
    expect(items).toHaveLength(41);
    expect(items[0]).toEqual({ id: "a", text: "Milk", done: true });
  });

  it("say when they last changed, which only goes up", async () => {
    const first = await add("shopping", "a");
    const second = await add("shopping", "b");
    expect(second.at).toBeGreaterThan(first.at);
    // Nothing changed: the same list.
    expect(await changeTodoList("shopping", { do: "remove", ids: ["gone"] })).toEqual(second);
    // The clock was ahead when it was last written.
    await fs.writeFile(path.join(dir, "shopping.json"), JSON.stringify({ version: 1, at: 9e15, items: second.items }));
    expect((await add("shopping", "c")).at).toBe(9e15 + 1);
  });

  it("take no more than they hold", async () => {
    await fs.mkdir(dir, { recursive: true });
    const items = Array.from({ length: MAX_TODO_ITEMS }, (_, i) => ({ id: `i${i}`, text: "x", done: false }));
    await fs.writeFile(path.join(dir, "full.json"), JSON.stringify({ version: 1, at: 1, items }));
    await expect(add("full", "more")).rejects.toBeInstanceOf(TodoFullError);
    // Nor does one that failed hold up the next.
    expect((await changeTodoList("full", { do: "remove", ids: ["i0"] })).items).toHaveLength(MAX_TODO_ITEMS - 1);
  });

  it("aren't written over where they can't be read", async () => {
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, "broken.json");
    for (const text of ['{"items": [', "3", "null", '{"items": "x"}']) {
      await fs.writeFile(file, text);
      await expect(add("broken", "a")).rejects.toBeInstanceOf(TodoUnreadableError);
      expect(await fs.readFile(file, "utf8")).toBe(text);
    }
    // One item that isn't takes no others with it.
    await fs.writeFile(file, JSON.stringify({ items: [{ id: "a", text: "Milk" }, { id: "../b", text: "x" }, { id: "a", text: "Again" }, 7] }));
    expect(await texts("broken")).toEqual(["Milk"]);
  });

  it("name no file but a card's", async () => {
    await expect(readTodoList("../config")).rejects.toThrow(/card's id/);
  });

  it("go with their cards", async () => {
    await Promise.all(["a", "b", "c"].map((card) => add(card, "x")));
    await removeTodoLists(["a", "never-was"]);
    expect((await fs.readdir(dir)).sort()).toEqual(["b.json", "c.json"]);
    await pruneTodoLists(["c", "d"]);
    expect(await fs.readdir(dir)).toEqual(["c.json"]);
  });
});

describe("the to-do lists in a backup", () => {
  it("come back as they were, on the cards there are", async () => {
    await add("shopping", "a", "Milk");
    await add("empty", "x");
    await changeTodoList("empty", { do: "remove", ids: ["x"] });
    const out = await exportTodoLists(["shopping", "empty", "never-used"]);
    expect(out).toEqual({ shopping: [{ id: "a", text: "Milk", done: false }] });

    const before = await add("shopping", "b", "Eggs");
    const bundle = parseBundledTodoLists(JSON.parse(JSON.stringify({ ...out, stranger: out.shopping })))!;
    await importTodoLists(bundle, ["shopping", "empty"]);
    expect(await texts("shopping")).toEqual(["Milk"]);
    expect((await readTodoList("shopping")).at).toBeGreaterThan(before.at);
    expect((await fs.readdir(dir)).sort()).toEqual(["empty.json", "shopping.json"]);
  });

  it("leaves out one that can't be read, and are put back over it", async () => {
    await add("shopping", "a", "Milk");
    await fs.writeFile(path.join(dir, "chores.json"), "{");
    expect(Object.keys(await exportTodoLists(["shopping", "chores"]))).toEqual(["shopping"]);
    await importTodoLists({ chores: [{ id: "d", text: "Dishes", done: true }] }, ["chores"]);
    expect(await texts("chores")).toEqual(["Dishes"]);
  });

  it("are refused when they aren't lists", () => {
    expect(parseBundledTodoLists(undefined)).toEqual({});
    for (const bad of [null, [], "x", { shopping: "x" }, { "../x": [] }]) expect(parseBundledTodoLists(bad)).toBeNull();
  });
});
