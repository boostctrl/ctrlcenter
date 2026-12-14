import { describe, it, expect, vi } from "vitest";
import { cleanup as cleanupFrame, render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmProvider } from "./admin/Confirm";
import { EditToolbar, WidgetFrame, cardAcross } from "./LayoutEditor";

// The edit-layout toolbar (#271): its controls and the guarded Reset.
function setup(overrides: Partial<Parameters<typeof EditToolbar>[0]> = {}) {
  const props = {
    status: "idle" as const,
    error: null,
    scale: 100,
    onScale: vi.fn(),
    gap: 32,
    onGap: vi.fn(),
    topGap: 64,
    onTopGap: vi.fn(),
    canUndo: false,
    onUndo: vi.fn(),
    canRedo: false,
    onRedo: vi.fn(),
    onRevert: vi.fn(),
    onReset: vi.fn(),
    resetsToEmpty: false,
    onDone: vi.fn(),
    ...overrides,
  };
  render(
    <ConfirmProvider>
      <EditToolbar {...props} />
    </ConfirmProvider>
  );
  return { props, toolbar: screen.getByRole("toolbar", { name: "Layout editor" }) };
}

describe("EditToolbar", () => {
  it("offers Done, and Undo only when there is something to undo", () => {
    const { props, toolbar } = setup();
    expect(within(toolbar).getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
    expect(within(toolbar).getByRole("button", { name: "Redo" })).toHaveProperty("disabled", true);
    fireEvent.click(within(toolbar).getByRole("button", { name: "Done" }));
    expect(props.onDone).toHaveBeenCalledOnce();
  });

  it("offers Redo only when there is something to redo (#314)", () => {
    const onRedo = vi.fn();
    const { toolbar } = setup({ canRedo: true, onRedo });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Redo" }));
    expect(onRedo).toHaveBeenCalledOnce();
  });

  it("steps the UI scale up from the current value", () => {
    const onScale = vi.fn<(scale: number) => void>();
    setup({ scale: 100, onScale });
    const larger = screen.getByRole("button", { name: "Larger UI" });
    fireEvent.pointerDown(larger);
    fireEvent.pointerUp(larger);
    fireEvent.click(larger);
    expect(onScale).toHaveBeenCalled();
    expect(onScale.mock.calls.every(([v]) => v > 100)).toBe(true);
  });

  it("opens the page steppers from Size and spacing, and closes them again (#746)", async () => {
    const user = userEvent.setup();
    setup();
    // One set of steppers serves every width; only the button is extra.
    expect(screen.getAllByRole("button", { name: "Larger UI" })).toHaveLength(1);
    const button = screen.getByRole("button", { name: "Size and spacing" });
    const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
    expect(panel?.contains(screen.getByRole("button", { name: "Larger UI" }))).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.className).toMatch(/lg:max-xl:hidden/);
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.className).toMatch(/lg:max-xl:absolute/);
    // Using a stepper keeps it open; Escape closes it and returns focus.
    await user.click(screen.getByRole("button", { name: "Larger UI" }));
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
    // A press anywhere else closes it too.
    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  // #796: from lg up, CSS order drew Done last but left it third in Tab
  // order, before the board menu and the steppers.
  it("tabs through its controls in the order they're drawn, Done last", () => {
    const { toolbar } = setup({ canUndo: true, canRedo: true, leading: <button type="button">Add widget</button> });
    const buttons = within(toolbar).getAllByRole("button");
    const names = buttons.map((b) => b.textContent?.replace(/[↶↷]/g, "").trim());
    expect(names[0]).toBe("Add widget");
    expect(names.slice(-5)).toEqual(["Revert", "Reset", "Undo", "Redo", "Done"]);
    // Nothing that takes the focus is moved by CSS order, at any width.
    for (const b of buttons) {
      for (let el: HTMLElement | null = b; el && el !== toolbar; el = el.parentElement) {
        expect(el.className).not.toMatch(/(^|\s)([a-z0-9-]+:)*order-/);
      }
    }
  });

  it("resets only after the confirm dialog is accepted", async () => {
    const user = userEvent.setup();
    const { props } = setup();
    await user.click(screen.getByRole("button", { name: "Reset" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(props.onReset).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Reset" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset layout" })
    );
    expect(props.onReset).toHaveBeenCalledOnce();
  });

  it("words Reset as clearing on a board other than the home board", async () => {
    const user = userEvent.setup();
    const { props } = setup({ resetsToEmpty: true });
    await user.click(screen.getByRole("button", { name: "Reset" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Clear this board?")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Clear board" }));
    expect(props.onReset).toHaveBeenCalledOnce();
  });
});

// A card in the editor (#313): selected by click or Enter, controls only when
// selected, arrow keys move it and Shift+arrows resize it.
function frame(overrides: Partial<Parameters<typeof WidgetFrame>[0]> = {}) {
  // jsdom has no matchMedia; report a large screen.
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  const props = {
    widget: { id: "notes-1", type: "notes" as const, span: 8, hidden: false },
    label: "Notes",
    index: 1,
    count: 3,
    cellClass: "",
    node: <a href="https://example.com">a link</a>,
    fillTo: 8,
    titled: true,
    previewClass: "",
    selected: false,
    onSelect: vi.fn(),
    onAnnounce: vi.fn(),
    onMove: vi.fn(),
    onSpan: vi.fn(),
    onCards: vi.fn(),
    onHeight: vi.fn(),
    onSpace: vi.fn(),
    onToggleHidden: vi.fn(),
    onToggleLabel: vi.fn(),
    onConfigure: vi.fn(),
    onGrab: vi.fn(),
    clickEndsDrag: () => false,
    ...overrides,
  };
  render(<WidgetFrame {...props} />);
  return { props, card: screen.getByRole("group", { name: "Notes" }) };
}

describe("WidgetFrame", () => {
  it("shows the live card with no controls until selected", () => {
    const { props, card } = frame();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Hide" })).toBeNull();
    // The content can't take focus or clicks.
    expect(screen.getByText("a link").closest("[inert]")).toBeTruthy();
    fireEvent.click(card);
    expect(props.onSelect).toHaveBeenCalledWith("notes-1");
    fireEvent.keyDown(card, { key: "Enter" });
    expect(props.onSelect).toHaveBeenCalledTimes(2);
    // Arrows do nothing until it's selected.
    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it("gives a selected card its toolbar, and moves and resizes it from the keyboard", () => {
    const { props, card } = frame({ selected: true });
    const toolbar = screen.getByRole("toolbar", { name: "Notes controls" });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Configure" }));
    expect(props.onConfigure).toHaveBeenCalledWith("notes-1");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Hide" }));
    expect(props.onToggleHidden).toHaveBeenCalledWith("notes-1");
    expect(props.onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(props.onMove).toHaveBeenCalledWith(1, 2);
    fireEvent.keyDown(card, { key: "ArrowUp" });
    expect(props.onMove).toHaveBeenCalledWith(1, 0);
    fireEvent.keyDown(card, { key: "ArrowRight", shiftKey: true });
    expect(props.onSpan).toHaveBeenCalledWith("notes-1", 9);
    expect(props.onAnnounce).toHaveBeenCalledWith("Notes width 9 of 24 columns");
    fireEvent.keyDown(card, { key: "ArrowUp", shiftKey: true });
    expect(props.onHeight).toHaveBeenCalled();
  });

  it("doesn't move past either end", () => {
    const { props, card } = frame({ selected: true, index: 2 });
    fireEvent.keyDown(card, { key: "ArrowDown" });
    expect(props.onMove).not.toHaveBeenCalled();
  });

  // #796: Shift+Down made the card shorter, the slider's way; the bottom
  // edge moving down is taller, as Shift+Right moves the right edge out.
  it("makes a card taller with Shift+Down and shorter with Shift+Up", () => {
    const { props, card } = frame({ selected: true, widget: { id: "notes-1", type: "notes", span: 8, hidden: false, height: 300 } });
    fireEvent.keyDown(card, { key: "ArrowDown", shiftKey: true });
    expect(props.onHeight).toHaveBeenLastCalledWith("notes-1", 320);
    fireEvent.keyDown(card, { key: "ArrowUp", shiftKey: true });
    expect(props.onHeight).toHaveBeenLastCalledWith("notes-1", 280);
    expect(props.onAnnounce).toHaveBeenLastCalledWith("Notes height 280 pixels");
  });

  // #796: what the keys do was said only to a screen reader.
  it("shows what the keys do while the card has the keyboard", () => {
    const { card } = frame();
    const hint = card.querySelector<HTMLElement>("[data-key-hint]")!;
    expect(hint.getAttribute("aria-hidden")).toBe("true");
    expect(hint.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(hint.className).toContain("group-focus-visible/frame:flex");
    expect(hint.textContent).toBe("Enter selectsEsc leaves the editor");
    cleanupFrame();
    const selected = frame({ selected: true }).card.querySelector("[data-key-hint]")!;
    expect(selected.textContent).toBe("Arrows moveShift+Arrows resizeEsc deselects");
  });

  it("sizes the preview exactly like the live cell (#353)", () => {
    frame({ previewClass: "widget-sized", previewStyle: { height: 220 } });
    const preview = screen.getByText("a link").closest("[inert]") as HTMLElement;
    expect(preview.classList.contains("widget-sized")).toBe(true);
    expect(preview.style.height).toBe("220px");
  });
});

// #796: Down moved a card one place in reading order, which in a grid of
// several columns is sideways. Up and Down go to the card drawn above or
// below.
describe("cardAcross", () => {
  // Cards at [left, top, width, height], in a grid's order.
  function grid(boxes: [number, number, number, number][]) {
    const parent = document.createElement("div");
    const cards = boxes.map(([left, top, width, height], i) => {
      const card = document.createElement("div");
      card.dataset.widgetId = String(i);
      card.getBoundingClientRect = () =>
        ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
      parent.append(card);
      return card;
    });
    return cards;
  }

  it("goes to the card drawn below or above, not the next in the order", () => {
    // a b c over d e f.
    const cards = grid([
      [0, 0, 300, 200],
      [330, 0, 300, 200],
      [660, 0, 300, 200],
      [0, 230, 300, 200],
      [330, 230, 300, 200],
      [660, 230, 300, 200],
    ]);
    expect(cardAcross(cards[1], 1, 1)).toBe(4);
    expect(cardAcross(cards[5], 5, -1)).toBe(2);
    // Nothing below the last row.
    expect(cardAcross(cards[4], 4, 1)).toBeUndefined();
  });

  it("takes the nearest card below in its column, under a tall neighbour", () => {
    // A tall card on the left, two stacked on the right.
    const cards = grid([
      [0, 0, 300, 500],
      [330, 0, 300, 200],
      [330, 230, 300, 200],
      [0, 530, 630, 200],
    ]);
    expect(cardAcross(cards[1], 1, 1)).toBe(2);
    expect(cardAcross(cards[2], 2, 1)).toBe(3);
    expect(cardAcross(cards[3], 3, -1)).toBe(0);
  });

  it("goes one place along without a layout to read", () => {
    const cards = grid([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
    expect(cardAcross(cards[0], 0, 1)).toBe(1);
  });
});
