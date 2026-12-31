import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "../admin/Toast";
import { OnWall } from "../useAppLink";
import TodoWidget from "./TodoWidget";
import { changedTodo, type TodoChange, type TodoItem, type TodoList } from "@/lib/todo";

// A list the household shares (#1438): what's changed on the card shows at
// once, and the server's answer has everyone else's changes in it.
const item = (id: string, text: string, done = false): TodoItem => ({ id, text, done });
const list = (at: number, ...items: TodoItem[]): TodoList => ({ at, items });
const card = (l: TodoList | null, over = {}) => (
  <ToastProvider>
    <TodoWidget id="shopping" title="Shopping" list={l} changeable {...over} />
  </ToastProvider>
);
// Two removals, by hand and one after the other.
const aWhile = () => new Promise((done) => setTimeout(done, 510));
const rows = () => screen.queryAllByRole("listitem").map((r) => r.textContent);

// A server with a list of its own, which answers when it's told to.
function server(start: TodoList) {
  let now = start;
  const waiting: (() => void)[] = [];
  const sent: TodoChange[] = [];
  let hold = false;
  let refuse: (() => Response | Promise<Response>) | null = null;
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const change = JSON.parse(String(init.body)) as TodoChange;
    sent.push(change);
    if (hold) await new Promise<void>((go) => waiting.push(go));
    if (refuse) return refuse();
    now = { at: now.at + 1, items: changedTodo(now.items, change) };
    return Response.json({ list: now });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    sent,
    elsewhere: (change: TodoChange) => (now = { at: now.at + 1, items: changedTodo(now.items, change) }),
    hold: () => (hold = true),
    answer: () => act(async () => waiting.shift()?.()),
    refuse: (how: typeof refuse) => (refuse = how),
  };
}
afterEach(() => vi.unstubAllGlobals());

describe("a to-do list", () => {
  it("shows a change at once, and then what others did meanwhile", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"));
    const s = server(start);
    s.hold();
    render(card(start));
    await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    expect((screen.getByRole("checkbox", { name: "Milk" }) as HTMLInputElement).checked).toBe(true);
    s.elsewhere({ do: "add", id: "c", text: "Bread" });
    await s.answer();
    expect(rows()).toEqual(["Milk", "Eggs", "Bread"]);
    expect((screen.getByRole("checkbox", { name: "Milk" }) as HTMLInputElement).checked).toBe(true);
  });

  it("adds what's typed, one after another, and keeps the field", async () => {
    const s = server(list(0));
    s.hold();
    render(card(list(0)));
    expect(screen.getByText("Nothing on the list.")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Add to Shopping" });
    await userEvent.type(field, "Milk{Enter}Eggs{Enter}  {Enter}");
    expect(rows()).toEqual(["Milk", "Eggs"]);
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole("status").textContent).toBe("Added Eggs");
    // The second waits for the first's answer.
    expect(s.sent).toHaveLength(1);
    await s.answer();
    await waitFor(() => expect(s.sent).toHaveLength(2));
    await s.answer();
    expect(rows()).toEqual(["Milk", "Eggs"]);
  });

  it("keeps the field for the next thing when Add is pressed, and says when the list is full", async () => {
    const start = list(1, ...Array.from({ length: 98 }, (_, i) => item(`i${i}`, `Thing ${i}`)));
    server(start);
    render(card(start));
    const field = screen.getByRole("textbox");
    await userEvent.type(field, "Milk");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(document.activeElement).toBe(field);
    await userEvent.type(field, "Eggs");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.activeElement?.textContent).toMatch(/^The list is full/);
  });

  it("says when what's ticked had been removed by someone else", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"));
    const s = server(start);
    render(card(start));
    s.elsewhere({ do: "remove", ids: ["a"] });
    await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    expect(await screen.findByText("Someone has removed Milk from the list")).toBeTruthy();
    expect(rows()).toEqual(["Eggs"]);
  });

  it("removes one, and clears what's ticked", async () => {
    const start = list(1, item("a", "Milk", true), item("b", "Eggs"), item("c", "Bread", true));
    const s = server(start);
    render(card(start));
    await userEvent.click(screen.getByRole("button", { name: "Remove Milk" }));
    expect(rows()).toEqual(["Eggs", "Bread"]);
    // The keyboard goes to the next one's.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove Eggs" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear 1 ticked" }));
    expect(rows()).toEqual(["Eggs"]);
    // Not to the field, which would bring up a phone's keyboard.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(s.sent.at(-1)).toEqual({ do: "clear", ids: ["c"] }));
    expect(screen.queryByRole("button", { name: /^Clear/ })).toBeNull();
  });

  it("puts back what was removed or cleared, where it was, and ticked as it was", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs", true), item("c", "Bread"), item("d", "Tea", true));
    const s = server(start);
    s.hold();
    render(card(start));
    await userEvent.click(screen.getByRole("button", { name: "Remove Eggs" }));
    // Not before it's so.
    expect(screen.queryByText("Removed Eggs")).toBeNull();
    s.elsewhere({ do: "add", id: "e", text: "Jam" });
    await s.answer();
    expect(rows()).toEqual(["Milk", "Bread", "Tea", "Jam"]);
    expect(screen.getByText("Removed Eggs")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("status").textContent).toBe("Put back Eggs");
    await s.answer();
    expect(rows()).toEqual(["Milk", "Eggs", "Bread", "Tea", "Jam"]);

    await userEvent.click(screen.getByRole("button", { name: "Clear 2 ticked" }));
    await s.answer();
    expect(rows()).toEqual(["Milk", "Bread", "Jam"]);
    expect(screen.getByText("Removed 2 ticked things")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await s.answer();
    expect(rows()).toEqual(["Milk", "Eggs", "Bread", "Tea", "Jam"]);
    expect(screen.getAllByRole("checkbox").map((b) => (b as HTMLInputElement).checked)).toEqual([false, true, false, true, false]);
  });

  // The next row moves up under the pointer, and its Remove has the keyboard.
  it("removes one thing for a press made twice", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"), item("c", "Bread"), item("d", "Tea"));
    server(start);
    render(card(start));
    await userEvent.dblClick(screen.getByRole("button", { name: "Remove Milk" }));
    expect(rows()).toEqual(["Eggs", "Bread", "Tea"]);
    await act(aWhile);
    screen.getByRole("button", { name: "Remove Eggs" }).focus();
    await userEvent.keyboard("{Enter}{Enter}");
    expect(rows()).toEqual(["Bread", "Tea"]);
    await act(aWhile);
    await userEvent.keyboard("{Enter}");
    expect(rows()).toEqual(["Tea"]);
    // The last by a key: on to the field.
    await act(aWhile);
    await userEvent.keyboard("{Enter}");
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
  });

  it("takes back what the server refused, says why, and gives back what was typed", async () => {
    const start = list(1, item("a", "Milk"));
    const s = server(start);
    s.refuse(() => Response.json({ error: "A list holds 100 things at most." }, { status: 409 }));
    render(card(start));
    const field = screen.getByRole("textbox") as HTMLInputElement;
    await userEvent.type(field, "Eggs{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("A list holds 100 things at most.");
    expect(rows()).toEqual(["Milk"]);
    expect(field.value).toBe("Eggs");
    // Sent again as it was, it's the same item, in case the first did arrive.
    s.refuse(null);
    await userEvent.type(field, "{Enter}");
    await waitFor(() => expect(rows()).toEqual(["Milk", "Eggs"]));
    expect(screen.queryByRole("alert")).toBeNull();
    const ids = s.sent.map((c) => c.do === "add" && c.id);
    expect(ids[0]).toBe(ids[1]);

    s.refuse(() => Promise.reject(new TypeError("offline")));
    await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't answer");
    expect((screen.getByRole("checkbox", { name: "Milk" }) as HTMLInputElement).checked).toBe(false);
  });

  // On a phone, the words were 4,000px under the row that unticked itself.
  it("says a change wasn't saved on the row it was made on", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"), item("c", "Bread"));
    const s = server(start);
    s.refuse(() => Promise.reject(new TypeError("offline")));
    const { rerender } = render(card(start));
    await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Bread" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    const said = () => screen.queryAllByRole("alert").map((a) => a.closest("li")?.querySelector("label")?.textContent);
    expect(said()).toEqual(["Milk", "Bread"]);
    // Bread is still there: nothing says it was removed.
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    // Someone else ticked it meanwhile.
    rerender(card(list(2, item("a", "Milk", true), item("b", "Eggs"), item("c", "Bread"))));
    expect(said()).toEqual(["Bread"]);
    // And took that back again, which is no failure of the one here.
    rerender(card(start));
    expect(said()).toEqual(["Bread"]);
    s.refuse(null);
    await act(aWhile);
    await userEvent.click(screen.getByRole("button", { name: "Remove Bread" }));
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  it("says it over the page where the row is out of sight, to try again there", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"));
    const s = server(start);
    s.refuse(() => Promise.reject(new TypeError("offline")));
    const seen = vi.fn((): Element | null => null);
    Object.assign(document, { elementFromPoint: seen });
    try {
      render(card(start));
      await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
      expect(await screen.findByText("Milk: CtrlCenter didn't answer, so that wasn't saved.")).toBeTruthy();
      s.refuse(null);
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect((screen.getByRole("checkbox", { name: "Milk" }) as HTMLInputElement).checked).toBe(true));
      expect(screen.queryByRole("alert")).toBeNull();
      // Signed out: trying again here won't do it. In sight, it's said once.
      s.refuse(() => Response.json({ error: "Unauthorized" }, { status: 401 }));
      await userEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
      expect(await screen.findByText(/^Eggs: You're signed out/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      seen.mockImplementation(() => document.querySelector('[data-failed="a"]'));
      await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
      await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
      expect(screen.queryByText(/^Milk: /)).toBeNull();
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("adds each line of what's pasted, and takes them all off again", async () => {
    const s = server(list(1, item("a", "Milk")));
    render(card(list(1, item("a", "Milk"))));
    const field = screen.getByRole("textbox") as HTMLInputElement;
    await userEvent.type(field, "Te");
    await userEvent.paste("Flour\r\n\n- [ ] Sugar\n  • Butter\n* Yeast  ");
    expect(rows()).toEqual(["Milk", "Flour", "Sugar", "Butter", "Yeast"]);
    // What was being typed is there still, and one line goes in beside it.
    await userEvent.paste("a\n");
    expect(field.value).toBe("Tea");
    expect(s.sent).toHaveLength(1);
    expect(screen.getByText("Added 4 things")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(rows()).toEqual(["Milk"]));
  });

  it("adds as much of what's pasted as there's room for, and says so", async () => {
    const start = list(1, ...Array.from({ length: 98 }, (_, i) => item(`i${i}`, `Thing ${i}`)));
    server(start);
    render(card(start));
    await userEvent.click(screen.getByRole("textbox"));
    await userEvent.paste("Flour\nSugar\nButter\nYeast");
    expect(await screen.findByText("Added 2 of 4 things. A list holds 100 at most.")).toBeTruthy();
    expect(rows().slice(98)).toEqual(["Flour", "Sugar"]);
  });

  it("offers an Undo that wasn't saved again", async () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs"));
    const s = server(start);
    render(card(start));
    await userEvent.click(screen.getByRole("button", { name: "Remove Milk" }));
    s.refuse(() => Promise.reject(new TypeError("offline")));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    // The button says to try again, and says it once.
    expect((await screen.findByRole("alert")).textContent).toBe("CtrlCenter didn't answer, so that wasn't saved.Try again");
    expect(rows()).toEqual(["Eggs"]);
    s.refuse(null);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(rows()).toEqual(["Milk", "Eggs"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("isn't taken back by a board drawn before its answer, and follows the next", async () => {
    const start = list(5, item("a", "Milk"));
    server(start);
    const { rerender } = render(card(start));
    await userEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    await act(async () => {});
    const ticked = () => (screen.getByRole("checkbox", { name: "Milk" }) as HTMLInputElement).checked;
    rerender(card(list(5, item("a", "Milk"))));
    expect(ticked()).toBe(true);
    // Drawn again, older still: it was put back from a backup.
    rerender(card(list(5, item("a", "Milk"))));
    expect(ticked()).toBe(false);
    rerender(card(list(9, item("a", "Milk"), item("b", "Eggs"))));
    expect(rows()).toEqual(["Milk", "Eggs"]);
  });

  it("is only to read for whoever can't change it", () => {
    render(card(list(1, item("a", "Milk"), item("b", "Eggs", true)), { changeable: false }));
    expect(rows()).toEqual(["Milk", "Eggs, done"]);
    for (const role of ["checkbox", "button", "textbox"]) expect(screen.queryByRole(role)).toBeNull();
    // Its ticks look like ones to press.
    expect(screen.getByText("To change it, sign in.")).toBeTruthy();
  });

  it("has only what's left on a wall screen", () => {
    const start = list(1, item("a", "Milk"), item("b", "Eggs", true));
    const { rerender } = render(<OnWall>{card(start, { changeable: false })}</OnWall>);
    expect(rows()).toEqual(["Milk"]);
    expect(screen.queryByText(/sign in/)).toBeNull();
    rerender(<OnWall>{card(list(2, item("a", "Milk", true)), { changeable: false })}</OnWall>);
    expect(screen.getByText("Nothing left to do.")).toBeTruthy();
    rerender(<OnWall>{card(list(3), { changeable: false })}</OnWall>);
    expect(screen.getByText("Nothing on the list.")).toBeTruthy();
  });

  it("says when it can't be read, or is full, and goes by its kind without a title", () => {
    const { rerender } = render(card(null, { title: " " }));
    expect(screen.getByText(/can't be read/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "To-do list" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    rerender(card(list(2, ...Array.from({ length: 100 }, (_, i) => item(`i${i}`, `Thing ${i}`))), { showTitle: false }));
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(within(screen.getAllByRole("listitem")[99]).getByText("Thing 99")).toBeTruthy();
    expect(screen.getByText(/The list is full/)).toBeTruthy();
  });
});
