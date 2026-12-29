import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type WidgetInstance } from "@/lib/schema";
import { ConfirmProvider } from "./admin/Confirm";
import WidgetPanel from "./WidgetPanel";
import { BOARD_SHIFTED } from "./inSight";

// Removing a widget for good from its settings panel (#318).
const notes = { ...newInstance("notes", "notes-2"), content: "hi" };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ widget: notes, groups: [], tags: [], integrations: [], boards: ["Home", "Media"] });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function setup(kept?: string) {
  const onRemoved = vi.fn();
  const ui = () => (
    <ConfirmProvider>
      <WidgetPanel id="notes-2" label="Notes 2" kept={kept} onClose={vi.fn()} onSaved={vi.fn()} onRemoved={onRemoved} />
    </ConfirmProvider>
  );
  const { unmount, rerender } = render(ui());
  // Drawn again, as the board does with every change to it.
  return { onRemoved, unmount, drawn: () => rerender(ui()) };
}

describe("WidgetPanel Remove", () => {
  it("names the boards it comes off, says Undo can't bring it back, then deletes it", async () => {
    const user = userEvent.setup();
    const { onRemoved } = setup();
    await user.click(await screen.findByRole("button", { name: "Remove widget" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Home, Media");
    expect(dialog.textContent).toMatch(/Undo can't bring it back/);
    await user.click(within(dialog).getByRole("button", { name: "Remove widget" }));
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith("/api/widgets/notes-2", { method: "DELETE" });
  });

  // #1230's try-out: one just added wasn't "on any board right now".
  it("names the boards it's on by then, not when its settings opened", async () => {
    const user = userEvent.setup();
    let boards: string[] = [];
    fetchMock.mockImplementation(async () => Response.json({ widget: notes, groups: [], tags: [], integrations: [], boards }));
    setup();
    const remove = await screen.findByRole("button", { name: "Remove widget" });
    boards = ["Home"];
    await user.click(remove);
    expect((await screen.findByRole("alertdialog")).textContent).toContain("It comes off the Home board.");
    // What it knew serves when it can't ask.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    fetchMock.mockImplementation(async () => new Response(null, { status: 503 }));
    await user.click(remove);
    expect((await screen.findByRole("alertdialog")).textContent).toContain("It isn't on any board right now.");
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    const { onRemoved } = setup();
    await user.click(await screen.findByRole("button", { name: "Remove widget" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(onRemoved).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });
});

// Its card stays in sight while it's changed (#1324): on a phone the panel is a
// sheet, which was over the card, and on a desktop it covered the right of the
// board.
describe("WidgetPanel and its card", () => {
  const scrolled = vi.fn();
  const shift = () => document.documentElement.style.getPropertyValue("--board-shift");
  const box = (left: number, right: number) => ({ left, right, top: 0, bottom: 100, width: right - left, height: 100, x: left, y: 0 }) as DOMRect;
  // Where the board has the card, which goes with it as it's slid.
  const place = (at: DOMRect) =>
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const by = parseFloat(shift()) || 0;
      return this.hasAttribute("data-widget-panel") ? box(864, 1280) : box(at.left - by, at.right - by);
    });
  const open = (large: boolean, at: DOMRect = box(700, 1000)) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: large && query.includes("min-width"), addEventListener() {}, removeEventListener() {} }));
    place(at);
    Element.prototype.scrollIntoView = function (this: Element, opts) {
      scrolled(this.getAttribute("data-widget-id"), (opts as ScrollIntoViewOptions).block);
    };
    const card = document.createElement("div");
    card.dataset.widgetId = "notes-2";
    document.body.append(card);
    const { unmount, drawn } = setup();
    return {
      close: () => {
        unmount();
        card.remove();
      },
      drawn,
    };
  };
  beforeEach(() => scrolled.mockClear());
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelector("[data-widget-id]")?.remove();
  });

  it("brings it up above the sheet on a small screen", () => {
    open(false);
    expect(scrolled.mock.calls).toEqual([["notes-2", "start"]]);
    expect(shift()).toBe("");
  });

  it("slides the board aside on a large one, and back once it's closed", () => {
    const { close } = open(true);
    expect(scrolled).not.toHaveBeenCalled();
    expect(shift()).toBe("160px");
    close();
    expect(shift()).toBe("");
  });

  // The card's controls go by the room it leaves, whether or not that slid it.
  it("says when it has come, and gone", () => {
    const heard = vi.fn(() => document.documentElement.style.getPropertyValue("--editor-panel"));
    window.addEventListener(BOARD_SHIFTED, heard);
    const { close } = open(true, box(40, 600));
    expect(heard.mock.results.at(-1)?.value).toBe("26rem");
    close();
    expect(heard.mock.results.at(-1)?.value).toBe("");
    window.removeEventListener(BOARD_SHIFTED, heard);
  });

  it("moves nothing for a card that's clear of the panel, nor one as wide as the board past its start", () => {
    open(true, box(40, 600)).close();
    expect(shift()).toBe("");
    open(true, box(80, 1200));
    expect(shift()).toBe("56px");
  });

  // #1250: one at the right, made wider, dropped to the left of the board and
  // was off the screen.
  it("goes with the card to where it is now", () => {
    const { close, drawn } = open(true);
    expect(shift()).toBe("160px");
    place(box(40, 720));
    drawn();
    expect(shift()).toBe("");
    place(box(700, 1000));
    drawn();
    expect(shift()).toBe("160px");
    close();
    expect(shift()).toBe("");
  });
});

// #1250: a card as wide as the board has its tag behind the panel.
describe("WidgetPanel's head", () => {
  it("says what of the card isn't for those the board is open to, under its name", () => {
    setup("2 not for visitors");
    const dialog = screen.getByRole("dialog", { name: "Notes 2" });
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)!.textContent).toBe("2 not for visitors");
    expect(dialog.textContent).toContain("Notes 22 not for visitors");
  });

  it("says nothing where they get all of it", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Notes 2" }).hasAttribute("aria-describedby")).toBe(false);
  });
});

// The manual option beside the panel's autosave (#589), as on the admin's
// pages.
describe("WidgetPanel Save now", () => {
  const puts = () => fetchMock.mock.calls.filter(([url, init]) => url === "/api/widgets/notes-2" && init?.method === "PUT");

  it("has nothing to do until the widget is changed, then sends it at once", async () => {
    const user = userEvent.setup();
    setup();
    const saveNow = (await screen.findByRole("button", { name: "Save now" })) as HTMLButtonElement;
    expect(saveNow.disabled).toBe(true);
    screen.getByText("Changes save as you make them");
    const title = screen.getByRole("textbox", { name: "Card title" });
    // Kept once saved, so a load of the page to show another device's change
    // loses nothing; not while it waits to be (whenFree.ts).
    const kept = () => title.closest("[data-text-kept]")?.getAttribute("data-text-kept");
    expect(kept()).toBe("true");
    await user.type(title, "!");
    expect(kept()).toBe("false");
    expect(saveNow.disabled).toBe(false);
    await user.click(saveNow);
    // At once: well inside the pause the autosave would have waited out.
    await vi.waitFor(() => expect(puts()).toHaveLength(1), { timeout: 300 });
    expect(JSON.parse(String(puts()[0][1].body))).toEqual({ ...notes, title: `${notes.title}!` });
    await vi.waitFor(() => expect(saveNow.disabled).toBe(true));
    screen.getByText("Saved");
    expect(kept()).toBe("true");
  });
});

// A barcode scanner or a text expander types like this. A letter went missing
// at each 50th key, with React's "Maximum update depth exceeded" (#1262).
describe("WidgetPanel, typed into with no pause between the keys", () => {
  it("keeps every letter", async () => {
    setup();
    const title = await screen.findByRole<HTMLInputElement>("textbox", { name: "Card title" });
    const thrown = vi.fn((e: ErrorEvent) => e.preventDefault());
    window.addEventListener("error", thrown);
    // As in a browser, where React draws in its own time.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const type = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      const typed = Array.from({ length: 200 }, (_, i) => i % 10).join("");
      type.call(title, "");
      title.dispatchEvent(new Event("input", { bubbles: true }));
      for (const letter of typed) {
        type.call(title, title.value + letter);
        title.dispatchEvent(new Event("input", { bubbles: true }));
      }
      expect(thrown).not.toHaveBeenCalled();
      expect(title.value).toBe(typed);
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
      window.removeEventListener("error", thrown);
    }
  });
});

// A card's own look (#831), for every kind of card and saved with the rest of
// it.
describe("WidgetPanel Look", () => {
  const show = (widget: WidgetInstance, onLook = vi.fn()) => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method === "PUT" ? { ok: true } : { widget, groups: [], tags: [], integrations: [], boards: ["Home"] })
    );
    render(
      <ConfirmProvider>
        <WidgetPanel id={widget.id} label="Card" onLook={onLook} onClose={vi.fn()} onSaved={vi.fn()} onRemoved={vi.fn()} />
      </ConfirmProvider>
    );
    return onLook;
  };
  const puts = (id: string) => fetchMock.mock.calls.filter(([url, init]) => url === `/api/widgets/${id}` && init?.method === "PUT");

  it("shows a choice on the board at once, and saves it as part of the widget", async () => {
    const user = userEvent.setup();
    const onLook = show(notes);
    const look = await screen.findByRole("region", { name: "Look" });
    await user.click(within(within(look).getByRole("group", { name: "Fill" })).getByRole("button", { name: "None" }));
    expect(onLook).toHaveBeenLastCalledWith({ fill: "none" });
    await user.click(screen.getByRole("button", { name: "Save now" }));
    await vi.waitFor(() => expect(puts("notes-2")).toHaveLength(1));
    expect(JSON.parse(String(puts("notes-2")[0][1].body))).toEqual({ ...notes, look: { fill: "none" } });
  });

  it("is there for a card with nothing else to set", async () => {
    const user = userEvent.setup();
    const clock = newInstance("clock", "clock");
    show(clock);
    const look = await screen.findByRole("region", { name: "Look" });
    await user.click(within(within(look).getByRole("group", { name: "Accent" })).getByRole("button", { name: "Sky" }));
    await user.click(screen.getByRole("button", { name: "Save now" }));
    await vi.waitFor(() => expect(puts("clock")).toHaveLength(1));
    expect(JSON.parse(String(puts("clock")[0][1].body))).toEqual({ ...clock, look: { accent: "sky" } });
  });
});
