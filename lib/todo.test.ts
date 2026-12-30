import { describe, it, expect } from "vitest";
import { MAX_TODO_ITEMS, MAX_TODO_TEXT, changedTodo, todoFull, todoText, type TodoItem } from "./todo";

const item = (id: string, done = false): TodoItem => ({ id, text: id, done });

describe("a change to a to-do list (#1438)", () => {
  it("is made to the list as it is by then", () => {
    const list = [item("milk"), item("eggs", true)];
    expect(changedTodo(list, { do: "add", id: "tea", text: "  Green\n tea " })).toEqual([...list, { id: "tea", text: "Green tea", done: false }]);
    expect(changedTodo(list, { do: "tick", id: "milk", done: true })).toEqual([item("milk", true), item("eggs", true)]);
    expect(changedTodo(list, { do: "remove", id: "milk" })).toEqual([item("eggs", true)]);
    // What someone else removed stays removed.
    expect(changedTodo(list, { do: "tick", id: "bread", done: true })).toEqual(list);
  });

  it("counts once when it's sent twice", () => {
    const add = { do: "add", id: "tea", text: "Tea" } as const;
    expect(changedTodo(changedTodo([], add), add)).toHaveLength(1);
  });

  it("clears what whoever pressed it saw ticked, and is ticked still", () => {
    const list = [item("a", true), item("b"), item("c", true)];
    expect(changedTodo(list, { do: "clear", ids: ["a", "b"] })).toEqual([item("b"), item("c", true)]);
  });

  it("adds nothing without words, or past the most a list holds", () => {
    expect(changedTodo([], { do: "add", id: "x", text: " \n " })).toEqual([]);
    const full = Array.from({ length: MAX_TODO_ITEMS }, (_, i) => item(`i${i}`));
    const more = { do: "add", id: "more", text: "One more" } as const;
    expect(todoFull(full, more)).toBe(true);
    expect(changedTodo(full, more)).toEqual(full);
    // One that's there already takes no room.
    expect(todoFull(full, { ...more, id: "i3" })).toBe(false);
    expect(todoText("x".repeat(MAX_TODO_TEXT + 5))).toHaveLength(MAX_TODO_TEXT);
  });
});
