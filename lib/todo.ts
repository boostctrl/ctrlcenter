// A to-do list card's list (#1438): what's on it, and the changes the people
// who share it make. Pure, for the server that keeps it (lib/todo-lists.ts)
// and the card that shows a change before the server has answered.
//
// A change says what someone did (ticked this, added that), never the list as
// they'd have it, and is made to the list as it is by then. So two people
// changing one list at once both have their way, and one sent twice counts
// once: an item is added under the id the card gave it.

// What a card with no title of its own is headed.
export const TODO_TITLE = "To-do list";
export const MAX_TODO_ITEMS = 100;
export const MAX_TODO_TEXT = 200;

export type TodoItem = { id: string; text: string; done: boolean };
// `at`: when it last changed, which only goes up, so a page that was drawn
// before a change doesn't take the card back to it.
export type TodoList = { at: number; items: TodoItem[] };

// `clear` names the ticked items whoever pressed it could see, so it takes
// none that were ticked, or put back, since.
export type TodoChange =
  | { do: "add"; id: string; text: string }
  | { do: "tick"; id: string; done: boolean }
  | { do: "remove"; id: string }
  | { do: "clear"; ids: string[] };

// An item's words as they're kept: on one line, whatever was pasted.
export const todoText = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_TODO_TEXT);

// Whether a change adds an item there's no room for.
export const todoFull = (items: readonly TodoItem[], change: TodoChange): boolean =>
  change.do === "add" && items.length >= MAX_TODO_ITEMS && !items.some((i) => i.id === change.id);

// The list with a change made to it, or as it was where there's nothing left
// to change: someone else has removed the item, say.
export function changedTodo(items: readonly TodoItem[], change: TodoChange): TodoItem[] {
  switch (change.do) {
    case "add": {
      const text = todoText(change.text);
      if (text === "" || items.some((i) => i.id === change.id) || todoFull(items, change)) return [...items];
      return [...items, { id: change.id, text, done: false }];
    }
    case "tick":
      return items.map((i) => (i.id === change.id ? { ...i, done: change.done } : i));
    case "remove":
      return items.filter((i) => i.id !== change.id);
    case "clear":
      return items.filter((i) => !(i.done && change.ids.includes(i.id)));
  }
}
