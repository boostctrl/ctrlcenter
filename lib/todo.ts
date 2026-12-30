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

// One of several put on the list together: at its end, or, for one that was
// taken off, back `at` the place it had, ticked as it was.
export type TodoPut = TodoItem & { at?: number };

// `clear` names the ticked items whoever pressed it could see, so it takes
// none that were ticked, or put back, since.
export type TodoChange =
  | { do: "add"; id: string; text: string }
  | { do: "put"; items: TodoPut[] }
  | { do: "tick"; id: string; done: boolean }
  | { do: "remove"; ids: string[] }
  | { do: "clear"; ids: string[] };

// An item's words as they're kept: on one line, whatever was pasted.
export const todoText = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_TODO_TEXT);

// What a pasted text would put on the list: each line that says something,
// without the dash, dot or box a list in a note has before it.
export const todoLines = (pasted: string): string[] =>
  pasted
    .split(/\r\n|\r|\n/)
    .map((line) => todoText(line.replace(/^\s*(?:[-*•]\s+)?(?:\[[ xX]?\]\s+)?/, "")))
    .filter(Boolean);

const added = (change: TodoChange): readonly TodoPut[] => (change.do === "put" ? change.items : change.do === "add" ? [{ id: change.id, text: change.text, done: false }] : []);

// Whether a change adds more than there's room for. None of it is made then.
export function todoFull(items: readonly TodoItem[], change: TodoChange): boolean {
  const more = added(change).filter((a) => !items.some((i) => i.id === a.id)).length;
  return more > 0 && items.length + more > MAX_TODO_ITEMS;
}

// The list with a change made to it, or as it was where there's nothing left
// to change: someone else has removed the item, say.
export function changedTodo(items: readonly TodoItem[], change: TodoChange): TodoItem[] {
  switch (change.do) {
    case "add":
    case "put": {
      const list = [...items];
      if (todoFull(items, change)) return list;
      for (const { id, text: words, done, at } of added(change)) {
        const text = todoText(words);
        if (text !== "" && !list.some((i) => i.id === id)) list.splice(at ?? list.length, 0, { id, text, done });
      }
      return list;
    }
    case "tick":
      return items.map((i) => (i.id === change.id ? { ...i, done: change.done } : i));
    case "remove":
      return items.filter((i) => !change.ids.includes(i.id));
    case "clear":
      return items.filter((i) => !(i.done && change.ids.includes(i.id)));
  }
}
