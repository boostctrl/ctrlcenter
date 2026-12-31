import { UndoGestureContext } from "@/components/useUndoHistory";
import { useState } from "react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmProvider } from "./admin/Confirm";
import { EditToolbar, SELECTION_SLOT_ID, WidgetFrame, cardAcross } from "./LayoutEditor";
import { levelHeights } from "./useDragResize";
import { BOARD_SHIFTED } from "./inSight";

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
    canRevert: true,
    onRevert: vi.fn(),
    onReset: vi.fn(),
    resetsToEmpty: false,
    onDone: vi.fn(),
    ...overrides,
  };
  const ui = (p: Parameters<typeof EditToolbar>[0]) => (
    <ConfirmProvider>
      <EditToolbar {...p} />
    </ConfirmProvider>
  );
  const { rerender } = render(ui(props));
  return { props, rerender: (p: Parameters<typeof EditToolbar>[0]) => rerender(ui(p)), toolbar: screen.getByRole("toolbar", { name: "Layout editor" }) };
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

  it("opens the page steppers from Size and spacing on an upright tablet, and closes them again (#746)", async () => {
    const user = userEvent.setup();
    setup();
    // One set of steppers serves every width; only the button is extra.
    expect(screen.getAllByRole("button", { name: "Larger UI" })).toHaveLength(1);
    const button = screen.getByRole("button", { name: "Size and spacing" });
    const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
    expect(panel?.contains(screen.getByRole("button", { name: "Larger UI" }))).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.className).toMatch(/md:max-lg:hidden/);
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.className).toMatch(/md:max-lg:absolute/);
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

  // #1250: what the bar has no room for on one line.
  it("folds the steppers, Revert and Reset under one More, which what's pressed there puts away", async () => {
    const user = userEvent.setup();
    const { props, toolbar } = setup();
    const more = within(toolbar).getByRole("button", { name: "More for the board" });
    const fold = document.getElementById(more.getAttribute("aria-controls") ?? "")!;
    const inside = (name: string) => within(fold).getByRole("button", { name });
    expect(fold.className).toMatch(/bar-folds:hidden/);
    // Undo, Redo and Done never go in it.
    for (const name of ["Undo", "Redo", "Done"]) expect(within(fold).queryByRole("button", { name })).toBeNull();
    await user.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    // The editor's own Escape leaves it to this.
    expect(document.querySelector("[data-editor-sizes]")).toBe(fold);
    await user.click(inside("Larger UI"));
    expect(more.getAttribute("aria-expanded")).toBe("true");
    await user.click(inside("Revert"));
    expect(props.onRevert).toHaveBeenCalledOnce();
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(more);
    // The question's Cancel leaves the keyboard there too.
    await user.click(more);
    await user.click(inside("Reset"));
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(more);
    await user.click(more);
    await user.keyboard("{Escape}");
    expect(more.getAttribute("aria-expanded")).toBe("false");
  });

  // #1250: it did nothing, and didn't say so.
  it("holds Revert while there's nothing to go back on", async () => {
    const { props, rerender } = setup({ canRevert: false });
    const revert = screen.getByRole("button", { name: "Revert" });
    expect([revert.getAttribute("aria-disabled"), revert.title]).toEqual(["true", "Nothing has changed since you started editing"]);
    await userEvent.setup().click(revert);
    expect(props.onRevert).not.toHaveBeenCalled();
    rerender({ ...props, canRevert: true });
    expect(revert.hasAttribute("aria-disabled")).toBe(false);
  });

  // #1250: "Saving…" and "Saved" moved the buttons after them as they came
  // and went, and a failed save's words took a line more.
  it("keeps a place for the save's word, and has why one failed over the bar", () => {
    const { props, rerender } = setup();
    const place = () => screen.getByRole("button", { name: "Undo" }).previousElementSibling!.previousElementSibling as HTMLElement;
    const kept = place().className.trim();
    expect(kept).toContain("content-['Saving…']");
    for (const status of ["saving", "saved"] as const) {
      rerender({ ...props, status });
      expect(place().className).toContain(kept);
      expect(place().title).toBe(place().textContent);
    }
    const failing = () => document.querySelector("[data-failing]") !== null;
    expect(failing()).toBe(false);
    rerender({ ...props, status: "error", error: "the disk is full", retry: vi.fn() });
    expect(failing()).toBe(true);
    screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Couldn't save: the disk is full");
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

  // #1313: beside the buttons, it pushed Done off a phone's edge.
  it("says why a save failed on a line of its own over the buttons, on a small screen", () => {
    setup({ status: "error", error: "the disk is full" });
    const line = screen.getByRole("status").parentElement!;
    expect(line.textContent).toBe("Couldn't save — the disk is full");
    expect(line.className).toContain("max-lg:order-first max-lg:basis-full");
    expect(line.parentElement!.contains(screen.getByRole("button", { name: "Done" }))).toBe(true);
  });

  // #1392: only another change, or Done, tried it again, and it said it twice.
  it("offers to save again what couldn't be, and says it once", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const { props, rerender } = setup({ status: "error", error: "Failed to save layout", retry });
    expect(screen.getByRole("status").textContent).toBe("Couldn't save");
    const again = screen.getByRole("button", { name: "Try again" });
    await user.click(again);
    expect(retry).toHaveBeenCalledOnce();
    // There while it's tried, and once it's in, the keyboard goes to Done.
    rerender({ ...props, status: "saving", error: null });
    expect(document.activeElement).toBe(again);
    rerender({ ...props, status: "saved", error: null, retry: null });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Done" }));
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
    const { props } = setup({ resetsToEmpty: true, sectionsToo: true });
    await user.click(screen.getByRole("button", { name: "Reset" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Clear this board?")).toBeTruthy();
    // Its sections go with its cards, where it has any (#829).
    expect(within(dialog).getByText(/Its sections are taken apart\./)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Clear board" }));
    expect(props.onReset).toHaveBeenCalledOnce();
  });
});

// A card in the editor (#313): selected by click or Enter, controls only when
// selected, arrow keys move it and Shift+arrows resize it.
function frameProps(overrides: Partial<Parameters<typeof WidgetFrame>[0]> = {}) {
  // jsdom has no matchMedia; report a large screen.
  window.matchMedia ??= ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return {
    widget: { id: "notes-1", type: "notes" as const, span: 8, hidden: false },
    label: "Notes",
    index: 1,
    count: 3,
    cellClass: "",
    node: <a href="https://example.com">a link</a>,
    titled: true,
    previewClass: "",
    selected: false,
    onSelect: vi.fn(),
    onAdding: vi.fn(),
    onDuplicate: vi.fn(),
    onAnnounce: vi.fn(),
    onMove: vi.fn(),
    onMoveTo: () => {},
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
}
function frame(overrides: Partial<Parameters<typeof WidgetFrame>[0]> = {}) {
  const props = frameProps(overrides);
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

  // Its contents stopped dead past its end there, and faded on the page (#831).
  it("marks a card at a set height that's cut off, for its fade", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const tall = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(480);
    const node = (
      <section>
        <div className="glass-card">Long</div>
      </section>
    );
    frame({ node, previewClass: "widget-sized" });
    expect(screen.getByText("Long").hasAttribute("data-overflow")).toBe(true);
    cleanup();
    frame({ node });
    expect(screen.getByText("Long").hasAttribute("data-overflow")).toBe(false);
    tall.mockRestore();
    vi.unstubAllGlobals();
  });

  // On a phone the greeting's said "120px", and nothing moved (#1211).
  it("offers a height only where the screen keeps it", () => {
    frameProps();
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({ media: query, matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    const bar = document.createElement("div");
    bar.id = SELECTION_SLOT_ID;
    document.body.append(bar);
    const offered = () => [screen.queryByRole("button", { name: "Taller Notes" }), screen.queryByRole("slider", { name: "Notes height" })].map(Boolean);
    frame({ selected: true });
    expect(offered()).toEqual([true, true]);
    // Up and down alone, there: Shift with the others does nothing (#1355).
    const sized = screen.getByRole("group", { name: "Notes" });
    expect(sized.getAttribute("aria-describedby")).toBe("layout-selected-height-help");
    expect(sized.querySelector("[data-key-hint]")!.textContent).toBe("Arrows moveShift+↑ ↓ heightEsc deselects");
    cleanup();
    const { props, card } = frame({ selected: true, sizedOnPhones: false });
    expect(offered()).toEqual([false, false]);
    expect(card.getAttribute("aria-describedby")).toBe("layout-selected-sizeless-help");
    fireEvent.keyDown(card, { key: "ArrowDown", shiftKey: true });
    expect(props.onHeight).not.toHaveBeenCalled();
    cleanup();
    // A phone's view has the name on a line of its own at any width (#1313): on
    // a narrow one at large text, the bar had "Hide" and not what it hides.
    frame({ selected: true, onPhone: true });
    expect(within(screen.getByRole("toolbar", { name: "Notes controls" })).getByText("Notes").className).not.toContain("hidden");
    cleanup();
    bar.remove();
    window.matchMedia = wide;
    frame({ selected: true, sizedOnPhones: false });
    expect(offered()).toEqual([true, true]);
  });

  // The next size's button came under a mouse that hadn't moved (#1211).
  it("holds its toolbar where it was pressed until the mouse leaves it", () => {
    const props = frameProps({ selected: true });
    const { rerender } = render(<WidgetFrame {...props} />);
    const bar = screen.getByRole("toolbar", { name: "Notes controls" });
    bar.getBoundingClientRect = () => ({ left: 300, top: 90, width: 500, height: 40, right: 800, bottom: 130 }) as DOMRect;
    fireEvent.pointerDown(within(bar).getByRole("button", { name: "Half" }), { pointerType: "mouse" });
    rerender(<WidgetFrame {...props} widget={{ ...props.widget, span: 12 }} />);
    expect([bar.style.position, bar.style.left, bar.style.top]).toEqual(["fixed", "300px", "90px"]);
    // But not under the settings its Configure opens (#1250).
    const panel = document.createElement("div");
    panel.dataset.widgetPanel = "";
    panel.getBoundingClientRect = () => ({ left: 700, right: 1024 }) as DOMRect;
    document.body.append(panel);
    window.dispatchEvent(new Event(BOARD_SHIFTED));
    expect([bar.style.left, bar.style.top]).toEqual(["192px", "90px"]);
    panel.remove();
    fireEvent(bar, Object.assign(new Event("pointerleave"), { pointerType: "mouse" }));
    expect(bar.style.position).toBe("");
  });

  // #1259: a wider card's foot could end up behind the editor's bar.
  it("comes into sight as it's made another size, once it's let go", () => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const props = frameProps({ selected: true });
    const { rerender } = render(<WidgetFrame {...props} />);
    const to = (more: object, lead = true) => {
      into.mockClear();
      rerender(<WidgetFrame {...props} lead={lead} widget={{ ...props.widget, ...more }} />);
      return into.mock.calls.length;
    };
    expect([to({}), to({ span: 12 }), to({ span: 12 }), to({ span: 12, height: 300 })]).toEqual([0, 1, 0, 1]);
    // The others resized with it stay where they are.
    expect(to({ span: 9 }, false)).toBe(0);
    into.mockRestore();
  });

  // #1250: on a phone it went past the foot of the screen.
  it("comes into sight where its buttons move it, which keep the focus", () => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const props = frameProps({ selected: true });
    const onMove = vi.fn(() => rerender(<WidgetFrame {...props} onMove={onMove} index={1} />));
    const { rerender } = render(<WidgetFrame {...props} onMove={onMove} index={0} count={3} />);
    const later = screen.getByRole("button", { name: /^Move Notes (later|down)$/ });
    later.focus();
    fireEvent.click(later);
    expect(onMove).toHaveBeenCalledExactlyOnceWith(0, 1);
    expect(into).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(later);
    // Another card's move past it leaves the page where it is.
    rerender(<WidgetFrame {...props} onMove={onMove} index={0} count={3} />);
    expect(into).toHaveBeenCalledOnce();
    into.mockRestore();
  });

  // #1250: an app only for members looked like any other.
  it("says on its tag what a visitor doesn't get, and to a screen reader", () => {
    const { card } = frame({ kept: { tag: "2 not for visitors", all: "not for visitors: Plex, NAS" } });
    expect(card.textContent).toContain("Notes· 2 not for visitors");
    expect(card.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent)).toContain("· 2 not for visitors");
    // Which they are, under a pointer (#1481).
    expect(card.querySelector("[title^='Not for']")!.getAttribute("title")).toBe("Not for visitors: Plex, NAS");
  });

  describe("puts its toolbar", () => {
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    const own = Element.prototype.getBoundingClientRect;
    afterEach(() => {
      Element.prototype.getBoundingClientRect = own;
    });
    const at = (rects: Record<string, DOMRect>, wrap: (frame: React.ReactElement) => React.ReactElement) => {
      Element.prototype.getBoundingClientRect = function () {
        const key = Object.keys(rects).find((k) => this.matches(k));
        return key ? rects[key] : rect(0, 0, 0, 0);
      };
      const { rerender } = render(wrap(<WidgetFrame {...frameProps()} />));
      rerender(wrap(<WidgetFrame {...frameProps({ selected: true })} />));
      return screen.getByRole("toolbar", { name: "Notes controls" });
    };

    // #1259: its last buttons were under the settings beside it.
    it("clear of a card's settings, open beside the board", () => {
      const left = (panel: boolean) => {
        const bar = at({ "[role=toolbar]": rect(500, 236, 500, 40), "[data-widget-panel]": rect(608, 0, 416, 768), "[data-widget-id]": rect(300, 300, 280, 100) }, (f) => (
          <>
            {f}
            {panel && <div data-widget-panel />}
          </>
        ));
        const at0 = parseFloat(bar.style.left) + 300;
        cleanup();
        return at0;
      };
      // jsdom's window is 1024px: by the card's right edge, with 8px to spare.
      expect(left(false)).toBe(300);
      expect(left(true)).toBeLessThanOrEqual(608 - 8 - 500);
    });

    // #1295: it opened over the card above, which was selected too.
    it("clear of the other cards selected", () => {
      const others = (other: DOMRect) => at({ "[role=toolbar]": rect(20, 236, 300, 40), "[data-other]": other, "[data-widget-id]": rect(20, 300, 400, 100) }, (f) => (
        <>
          <div data-other data-selected />
          {f}
        </>
      ));
      // Over it, and none under: below its own card.
      expect(others(rect(20, 180, 400, 100)).style.top).toBe("112px");
      cleanup();
      // Nowhere near it: over its card as ever.
      expect(others(rect(600, 180, 400, 100)).style.top).toBe("");
    });

    // #1250: after Undo they were behind it, with a card taller than what the
    // bar leaves of the screen.
    it("over the card's top where it would be under the editor's bar", () => {
      const placed = (card: DOMRect, foot: number) => {
        const own = rect(20, card.bottom + 12, 500, 60);
        const bar = at({ "[role=toolbar]": own, "[data-editor-bar]": rect(0, foot, 700, 52), "[data-widget-id]": card }, (f) => (
          <>
            {f}
            <div data-editor-bar />
          </>
        ));
        const was = [bar.style.top, bar.dataset.below];
        cleanup();
        return was;
      };
      // 8px from the screen's top, whichever way the card is past it.
      expect(placed(rect(20, 40, 600, 620), 700)[0]).toBe("-32px");
      expect(placed(rect(20, -200, 600, 860), 700)[0]).toBe("208px");
      // Below the card, with room there.
      expect(placed(rect(20, 40, 600, 300), 700)).toEqual(["", "true"]);
    });

    // #1250: measured where it had been held, it reached past the screen, which
    // widened the page and lost a tablet the tap on Undo.
    it("is measured off the page, which it can't widen", () => {
      const held: string[] = [];
      const bar = at({ "[data-widget-id]": rect(550, 300, 400, 100) }, (f) => f);
      bar.getBoundingClientRect = () => {
        if (bar.style.position !== "fixed") held.push(bar.style.left);
        return rect(400, 236, 500, 40);
      };
      fireEvent.pointerDown(within(bar).getByRole("button", { name: "Half" }));
      fireEvent(window, new Event("resize"));
      expect([bar.style.position, bar.style.left]).toEqual(["fixed", "400px"]);
      held.length = 0;
      fireEvent.pointerDown(document.body);
      expect(bar.style.position).toBe("");
      // Asked where it is only once it's at its place there.
      expect(held.length).toBeGreaterThan(0);
      expect(new Set(held)).toEqual(new Set([bar.style.left]));
      expect(550 + parseFloat(bar.style.left) + 500).toBeLessThanOrEqual(1024);
    });

    // #1313: over the picture of a phone it covered the cards under it.
    it("beside the picture of a phone where there's room", () => {
      const beside = (left: number) => at({ "[role=toolbar]": rect(0, 0, 250, 80), "[data-phone-outline]": rect(left, 100, 390, 900), "[data-widget-id]": rect(left + 24, 300, 342, 100) }, (f) => <div data-phone-outline>{f}</div>);
      const bar = beside(400);
      expect([bar.style.left, bar.style.top, bar.style.maxWidth]).toEqual(["-286px", "0px", "380px"]);
      cleanup();
      expect(beside(120).style.maxWidth).toBe("");
    });
  });

  // #1259: worked out from the cards' order, it wasn't there with room beside
  // the card, and stopped short of the board's edge.
  it("offers Fill row while there's room beside the card, as the board has it", () => {
    const props = frameProps({ selected: true });
    const { rerender } = render(<WidgetFrame {...props} />);
    const card = screen.getByRole("group", { name: "Notes" });
    const put = (column: string, span: number) => {
      card.style.cssText = `grid-column-start: ${column}; grid-column-end: span ${span}; grid-row-start: 1; grid-row-end: span 40`;
      rerender(<WidgetFrame {...props} widget={{ ...props.widget, span }} />);
      return screen.queryByRole("button", { name: "Fill row" });
    };
    expect(put("17", 8)).toBeNull();
    fireEvent.click(put("9", 8)!);
    expect(props.onSpan).toHaveBeenCalledWith("notes-1", 16);
    expect(props.onAnnounce).toHaveBeenCalledWith("Notes width 16 of 24 columns", "width:notes-1");
    expect(put("9", 16)).toBeNull();
  });

  // #1206: the admin's own favorites, which others don't have.
  it("marks a card that shows the admin's own, and says so over its controls", () => {
    const { card } = frame({ yours: <span>These are your pins.</span> });
    expect(card.textContent).toContain("Notes· your own");
    expect(card.getAttribute("aria-describedby")).toBe("layout-yours-help layout-card-help");
    expect(screen.queryByText("These are your pins.")).toBeNull();
    cleanup();
    frame({ yours: <span>These are your pins.</span>, selected: true });
    expect(screen.getByRole("toolbar", { name: "Notes controls" }).textContent).toContain("These are your pins.");
    cleanup();
    expect(frame().card.textContent).not.toContain("your own");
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
    fireEvent.keyDown(card, { key: "ArrowDown", shiftKey: true });
    expect(props.onHeight).toHaveBeenCalled();
  });

  // #1386: a calendar an eighth of the board wide was a column of dots.
  it("makes a card no narrower than its kind reads at, and leaves one that is as it was", () => {
    const at = (span: number, type: "notes" | "clock" = "notes") => {
      const onSpan = vi.fn<(key: string, to: number) => void>();
      const { card } = frame({ selected: true, onSpan, widget: { id: "notes-1", type, span, hidden: false } });
      const narrow = screen.getByRole("button", { name: "Narrow Notes" }) as HTMLButtonElement;
      const slider = screen.getByRole("slider", { name: "Notes width" });
      fireEvent.keyDown(card, { key: "ArrowLeft", shiftKey: true });
      const stepped = onSpan.mock.calls.map(([, to]) => to);
      onSpan.mockClear();
      fireEvent.keyDown(slider, { key: "Home" });
      const out = { off: narrow.disabled, least: slider.getAttribute("aria-valuemin"), stepped, home: onSpan.mock.calls.map(([, to]) => to) };
      cleanup();
      return out;
    };
    expect(at(7)).toEqual({ off: false, least: "6", stepped: [6], home: [6] });
    expect(at(6)).toEqual({ off: true, least: "6", stepped: [], home: [6] });
    expect(at(3)).toEqual({ off: true, least: "3", stepped: [], home: [3] });
    expect(at(6, "clock")).toEqual({ off: false, least: "4", stepped: [5], home: [4] });
  });

  it("doesn't offer a greeting a quarter of the board, where its words run out of it", () => {
    frame({ selected: true, widget: { id: "greeting", type: "greeting", span: 16, hidden: false } });
    const widths = within(screen.getByRole("group", { name: /^Width of/ })).getAllByRole<HTMLButtonElement>("button");
    expect(widths.filter((b) => b.disabled).map((b) => b.getAttribute("aria-label"))).toEqual(["A quarter"]);
  });

  it("turns Narrow off for several once none of them can go narrower, and Widen once none can go wider", () => {
    const at = (narrower: boolean, wider: boolean) => {
      const onStep = vi.fn();
      const { card } = frame({ selected: true, together: 2, mixed: { span: true, height: false, narrower, wider }, onStep });
      const off = ["Narrow 2 cards", "Widen 2 cards"].map((name) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled);
      for (const key of ["ArrowLeft", "ArrowRight"]) fireEvent.keyDown(card, { key, shiftKey: true });
      cleanup();
      return { off, stepped: onStep.mock.calls.map(([, dir]) => dir) };
    };
    expect(at(true, true)).toEqual({ off: [false, false], stepped: [-1, 1] });
    expect(at(false, true)).toEqual({ off: [true, false], stepped: [1] });
    expect(at(true, false)).toEqual({ off: [false, true], stepped: [-1] });
  });

  // #1173's try-out: on a tablet, Shift and the right arrow did nothing, and
  // didn't say why.
  it("says where a width is set when it isn't here", () => {
    const was = window.matchMedia;
    window.matchMedia = ((media: string) => ({ media, matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      const { props, card } = frame({ selected: true });
      fireEvent.keyDown(card, { key: "ArrowRight", shiftKey: true });
      expect(props.onSpan).not.toHaveBeenCalled();
      expect(props.onAnnounce).toHaveBeenCalledWith("Set widths on a larger screen");
    } finally {
      window.matchMedia = was;
    }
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

  // The keyboard-only persona (#1402): wider twice and then narrower was one
  // step to Undo, which went back past what it was after.
  it("names each way of a resize apart, for Undo", () => {
    const group = vi.fn();
    const props = frameProps({ selected: true, widget: { id: "notes-1", type: "notes", span: 8, hidden: false, height: 300 } });
    render(
      <UndoGestureContext value={{ begin: () => {}, end: () => {}, group }}>
        <WidgetFrame {...props} />
      </UndoGestureContext>
    );
    const card = screen.getByRole("group", { name: "Notes" });
    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) fireEvent.keyDown(card, { key, shiftKey: true });
    const kinds = group.mock.calls.map(([k]) => k);
    expect(kinds[0]).toBe(kinds[1]);
    expect(new Set(kinds).size).toBe(4);
  });

  // #1211: a half to a third was four presses of Narrow, each saved.
  it("sets the widths people use in one press each", () => {
    const { props } = frame({ selected: true });
    const widths = within(screen.getByRole("group", { name: "Width of Notes" }));
    expect(widths.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["A quarter", "A third", "Half", "Two thirds", "Full"]);
    expect(widths.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("A third");
    fireEvent.click(widths.getByRole("button", { name: "A third" }));
    expect(props.onSpan).not.toHaveBeenCalled();
    fireEvent.click(widths.getByRole("button", { name: "Half" }));
    expect(props.onSpan).toHaveBeenCalledWith("notes-1", 12);
  });

  // #1211: from Auto, Shorter made a card under 80px taller.
  it("says so rather than step past the shortest or the tallest", () => {
    const { props, card } = frame({ selected: true, widget: { id: "notes-1", type: "notes", span: 8, hidden: false, height: 80 } });
    const preview = card.querySelector<HTMLElement>("[inert]")!;
    preview.getBoundingClientRect = () => ({ height: 120 }) as DOMRect;
    fireEvent.keyDown(card, { key: "ArrowUp", shiftKey: true });
    expect(props.onHeight).not.toHaveBeenCalled();
    expect(props.onAnnounce).toHaveBeenLastCalledWith("Notes is as short as it goes");
    // One shorter than that by itself goes back to its own height.
    preview.getBoundingClientRect = () => ({ height: 48 }) as DOMRect;
    fireEvent.keyDown(card, { key: "ArrowUp", shiftKey: true });
    expect(props.onHeight).toHaveBeenLastCalledWith("notes-1", undefined);
    expect(props.onAnnounce).toHaveBeenLastCalledWith("Notes height automatic");
  });

  // Said once it stops, by what it's of (useAnnouncer): held down, it said
  // eighteen sizes in a second and a half.
  it("says the size a button makes it, once it stops", () => {
    const { props } = frame({ selected: true, widget: { id: "notes-1", type: "notes", span: 8, hidden: false, height: 300 } });
    fireEvent.click(screen.getByRole("button", { name: "Half" }));
    expect(props.onAnnounce).toHaveBeenLastCalledWith("Notes width 12 of 24 columns", "width:notes-1");
    fireEvent.click(screen.getByRole("button", { name: "Taller Notes" }));
    expect(props.onAnnounce).toHaveBeenLastCalledWith("Notes height 320 pixels", "height:notes-1");
  });

  // #1477: 320, whatever its height, until it had one of its own.
  it("gives the height it stands at to its slider while that's automatic", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 212.4));
    frame({ selected: true });
    const slider = screen.getByRole("slider", { name: "Notes height" });
    expect([slider.getAttribute("aria-valuenow"), slider.getAttribute("aria-valuetext")]).toEqual(["212", "Automatic"]);
    rect.mockRestore();
  });

  // Auto goes away once pressed, and the least height switches Shorter off:
  // the keyboard fell to the page with them, and Shift+Down did nothing.
  it("keeps the keyboard in the height's buttons when the pressed one goes", () => {
    const at = (height?: number) => <Sized height={height} />;
    function Sized({ height }: { height?: number }) {
      const [h, setH] = useState(height);
      return (
        <WidgetFrame
          {...frameProps({ selected: true, onHeight: (_, next) => setH(next), widget: { id: "notes-1", type: "notes", span: 8, hidden: false, height: h } })}
        />
      );
    }
    const { unmount } = render(at(300));
    const auto = screen.getByRole("button", { name: "Automatic height for Notes" });
    auto.focus();
    fireEvent.click(auto);
    expect(screen.queryByRole("button", { name: "Automatic height for Notes" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Taller Notes" }));
    unmount();
    render(at(100));
    const shorter = screen.getByRole("button", { name: "Shorter Notes" });
    shorter.focus();
    fireEvent.click(shorter);
    expect((shorter as HTMLButtonElement).disabled).toBe(true);
    const taller = screen.getByRole("button", { name: "Taller Notes" });
    expect(document.activeElement).toBe(taller);
    // The key that did it, still held, doesn't press the other one.
    expect(fireEvent.keyDown(taller, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(taller, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(taller, { key: "Enter", repeat: true })).toBe(true);
  });

  // #796: what the keys do was said only to a screen reader.
  it("shows what the keys do while the card has the keyboard", () => {
    const { card } = frame();
    const hint = card.querySelector<HTMLElement>("[data-key-hint]")!;
    expect(hint.getAttribute("aria-hidden")).toBe("true");
    expect(hint.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(hint.className).toContain("group-focus-visible/frame:flex");
    // Not after a press, which the board says of itself (#1313).
    expect(hint.className).not.toMatch(/(^|\s)group-focus-visible\/frame:flex/);
    expect(hint.className).toContain("not-in-data-pressed:");
    expect(hint.textContent).toBe("Enter selectsShift+Enter selects severalEsc leaves the editor");
    cleanup();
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

describe("levelHeights", () => {
  // Cards at [top, height, column] in a grid, 100px a column, the second
  // unless it says; the first is the one being sized.
  const grid = (...cards: [number, number, number?][]) => {
    const el = document.createElement("div");
    for (const [i, [top, height, column = i === 0 ? 0 : 1]] of cards.entries()) {
      const card = document.createElement("div");
      card.dataset.widgetId = "x";
      const left = column * 100;
      card.getBoundingClientRect = () => ({ top, bottom: top + height, height, left, right: left + 100, width: 100 }) as DOMRect;
      el.append(card);
    }
    return levelHeights(el.firstElementChild as HTMLElement);
  };

  it("are those of the cards that start level with it, once each", () => {
    expect(grid([100, 48], [102, 144.6], [100, 145, 2])).toEqual([145]);
    // Too short or too tall to be one.
    expect(grid([100, 48], [100, 60], [100, 900])).toEqual([]);
  });

  // On an ordinary board most cards beside each other start apart: Local
  // news ended at 848, and Upcoming, next to it, offered 837 or 857.
  it("ends it where a card beside it ends, wherever that starts", () => {
    expect(grid([337, 400], [257, 591], [860, 100])).toEqual([511, 623]);
    // One that ends above it is no height of its.
    expect(grid([500, 100], [100, 300])).toEqual([]);
  });

  it("aren't those of a card above or below it", () => {
    expect(grid([100, 48], [160, 200, 0])).toEqual([]);
  });
});
