import { describe, it, expect } from "vitest";
import { MAX_TODO_ITEMS, MAX_TODO_TEXT, changedTodo, todoFull, todoLines, todoText, type TodoItem } from "./todo";

const item = (id: string, done = false): TodoItem => ({ id, text: id, done });

describe("a change to a to-do list (#1438)", () => {
  it("is made to the list as it is by then", () => {
    const list = [item("milk"), item("eggs", true)];
    expect(changedTodo(list, { do: "add", id: "tea", text: "  Green\n tea " })).toEqual([...list, { id: "tea", text: "Green tea", done: false }]);
    expect(changedTodo(list, { do: "tick", id: "milk", done: true })).toEqual([item("milk", true), item("eggs", true)]);
    expect(changedTodo(list, { do: "remove", ids: ["milk"] })).toEqual([item("eggs", true)]);
    // What someone else removed stays removed.
    expect(changedTodo(list, { do: "tick", id: "bread", done: true })).toEqual(list);
  });

  it("counts once when it's sent twice", () => {
    const add = { do: "add", id: "tea", text: "Tea" } as const;
    expect(changedTodo(changedTodo([], add), add)).toHaveLength(1);
  });

  it("puts back what was taken off where it was, and once", () => {
    const list = [item("a"), item("b", true), item("c"), item("d", true)];
    const back = { do: "put", items: [{ ...item("b", true), at: 1 }, { ...item("d", true), at: 3 }] } as const;
    const left = changedTodo(list, { do: "clear", ids: ["b", "d"] });
    expect(changedTodo(left, { ...back, items: [...back.items] })).toEqual(list);
    expect(changedTodo(list, { ...back, items: [...back.items] })).toEqual(list);
    // The rest has gone meanwhile: at the end.
    expect(changedTodo([], { do: "put", items: [{ ...item("d", true), at: 3 }] })).toEqual([item("d", true)]);
  });

  it("has a thing for each line that says something", () => {
    expect(todoLines("Flour\r\n\r\n - Sugar\r* Butter\n[ ] Yeast\n- [x] Salt\n-5 °C pizza\n[brown] rice\n -\n")).toEqual(["Flour", "Sugar", "Butter", "Yeast", "Salt", "-5 °C pizza", "[brown] rice", "-"]);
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
    // Several go on together, or none of them do.
    const two = { do: "put", items: [item("x"), item("y")] } as const;
    expect(changedTodo(full.slice(1), { ...two, items: [...two.items] })).toHaveLength(MAX_TODO_ITEMS - 1);
    expect(changedTodo(full.slice(2), { ...two, items: [...two.items] })).toHaveLength(MAX_TODO_ITEMS);
    expect(todoText("x".repeat(MAX_TODO_TEXT + 5))).toHaveLength(MAX_TODO_TEXT);
  });
});
