import { describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { packGrid } from "./packGrid";
import { fillSpan, naturalHeight, useDragResize } from "./useDragResize";
import { UndoGestureContext } from "./useUndoHistory";

// Drag-to-resize (#312): how a drag ends, and that it always does (#400).
function Resizer() {
  const { frameRef, previewRef, drag, widthHandle } = useDragResize({
    span: 8,
    height: undefined,
    onSpan: () => {},
    onHeight: () => {},
  });
  return (
    <div>
      <div ref={frameRef}>
        <div ref={previewRef} />
        <span data-testid="handle" {...widthHandle} />
        {drag && <span data-testid="dragging" />}
      </div>
    </div>
  );
}

function setup() {
  const gesture = { begin: vi.fn(), end: vi.fn(), group: vi.fn() };
  const view = render(
    <UndoGestureContext.Provider value={gesture}>
      <Resizer />
    </UndoGestureContext.Provider>
  );
  const handle = screen.getByTestId("handle");
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  expect(gesture.begin).toHaveBeenCalledOnce();
  expect(screen.queryByTestId("dragging")).not.toBeNull();
  return { ...view, gesture, handle };
}

// A very short card has less padding (.widget-low), and was measured with it.
it("measures a card's own height without what its set height is drawn with", () => {
  const el = document.createElement("div");
  el.className = "widget-sized widget-short widget-low widget-least";
  el.style.height = "96px";
  el.style.setProperty("--widget-height", "96px");
  const were = { css: el.style.cssText, classes: [...el.classList].sort() };
  let measured = "";
  el.getBoundingClientRect = () => {
    measured = `${el.className}|${el.style.cssText}`;
    return { height: 150 } as DOMRect;
  };
  expect(naturalHeight(el)).toBe(150);
  expect(measured).toBe("widget-sized|");
  expect({ css: el.style.cssText, classes: [...el.classList].sort() }).toEqual(were);
});

describe("useDragResize", () => {
  it("ends the drag, and its undo gesture, on release", () => {
    const { gesture, handle } = setup();
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(gesture.end).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("dragging")).toBeNull();
  });

  it("ends the drag when the handle loses the pointer capture (#400)", () => {
    const { gesture, handle } = setup();
    fireEvent(handle, new Event("lostpointercapture"));
    expect(gesture.end).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("dragging")).toBeNull();
    // The release that may still follow doesn't end it twice.
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(gesture.end).toHaveBeenCalledOnce();
  });

  // #1211: Escape ended nothing, and the new size was kept.
  it("puts the size back on Escape, and ends the drag", () => {
    const onHeight = vi.fn();
    function Tall() {
      const { frameRef, previewRef, heightHandle } = useDragResize({ span: 8, height: 200, onSpan: () => {}, onHeight });
      return (
        <div>
          <div ref={frameRef}>
            <div ref={previewRef} />
            <span data-testid="edge" {...heightHandle} />
          </div>
        </div>
      );
    }
    render(<Tall />);
    const edge = screen.getByTestId("edge");
    fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(edge, { pointerId: 1, clientX: 0, clientY: 100 });
    expect(onHeight).toHaveBeenLastCalledWith(300);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onHeight).toHaveBeenLastCalledWith(200);
    onHeight.mockClear();
    fireEvent.pointerMove(edge, { pointerId: 1, clientX: 0, clientY: 160 });
    expect(onHeight).not.toHaveBeenCalled();
  });

  // Growing or widening a card moves the ones after it: the level it settled
  // at was drawn, and kept on letting go, with nothing there any more.
  it("lets go of a level height once the card it was level with has moved", () => {
    const box = (top: number, height: number, left: number) => () => ({ top, bottom: top + height, height, left, right: left + 100, width: 100 }) as DOMRect;
    // Where the card beside it goes when this one is taller, or wider.
    const move = { taller: false, wider: false };
    const gone = () => (screen.getByTestId("b").getBoundingClientRect = box(385, 253, 200));
    const onHeight = vi.fn((h?: number) => void (h === 353 && move.taller && gone()));
    const onSpan = vi.fn(() => void (move.wider && gone()));
    function Beside() {
      const { frameRef, previewRef, heightHandle, cornerHandle, drag } = useDragResize({ span: 8, height: 200, onSpan, onHeight });
      return (
        <div data-testid="grid">
          <div ref={frameRef} data-widget-id="a">
            <div ref={previewRef} />
            <span data-testid="edge" {...heightHandle} />
            <span data-testid="corner" {...cornerHandle("bottom-right")} />
            {drag?.levelAt !== undefined && <span data-testid="level" />}
          </div>
          <div data-widget-id="b" data-testid="b" />
        </div>
      );
    }
    const drag = (handle: "edge" | "corner", ...to: [number, number][]) => {
      cleanup();
      onHeight.mockClear();
      render(<Beside />);
      screen.getByTestId("grid").getBoundingClientRect = box(0, 800, 0);
      screen.getByTestId("edge").parentElement!.getBoundingClientRect = box(0, 200, 0);
      screen.getByTestId("b").getBoundingClientRect = box(100, 253, 200);
      const el = screen.getByTestId(handle);
      fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
      return to.map(([clientX, clientY]) => {
        fireEvent.pointerMove(el, { pointerId: 1, clientX, clientY });
        return [onHeight.mock.lastCall?.[0], screen.queryByTestId("level") !== null];
      });
    };
    expect(drag("edge", [0, 152])).toEqual([[353, true]]);
    move.taller = true;
    expect(drag("edge", [0, 152])).toEqual([[360, false]]);
    Object.assign(move, { taller: false, wider: true });
    expect(drag("corner", [0, 152], [60, 152])).toEqual([[353, true], [360, false]]);
    // With how wide it was as the drag began (#1481).
    expect(onSpan).toHaveBeenLastCalledWith(expect.any(Number), 8);
  });

  it("ends the drag when the handle unmounts mid-drag (#400)", () => {
    const { gesture, unmount } = setup();
    unmount();
    expect(gesture.end).toHaveBeenCalledOnce();
  });
});

// Fill row (#1259): the board, laid out as it is, and the width that takes the
// space beside a card. Each card is its span and its height.
describe("fillSpan", () => {
  let gap = 32;
  const fills = (...cards: [span: number, height: number][]) => {
    const grid = document.createElement("div");
    const cells = cards.map(([, height]) => {
      const cell = document.createElement("div");
      cell.getBoundingClientRect = () => ({ height }) as DOMRect;
      grid.append(cell);
      return cell;
    });
    vi.stubGlobal("getComputedStyle", (el: HTMLElement) => ({ order: "0", gridColumnEnd: `span ${cards[cells.indexOf(el as HTMLDivElement)][0]}` }));
    packGrid(grid, gap, true);
    const widths = cells.map(fillSpan);
    vi.unstubAllGlobals();
    return widths;
  };

  it("takes the room to the board's edge, or to the next card", () => {
    expect(fills([8, 100])).toEqual([24]);
    expect(fills([12, 100], [12, 100])).toEqual([12, 12]);
    // Beside the second, as the wide one is under them.
    expect(fills([8, 100], [8, 100], [24, 100])).toEqual([8, 16, 24]);
    expect(fills([16, 100], [16, 100])).toEqual([24, 24]);
  });

  it("goes by where the cards are, not by their order", () => {
    // The third goes up beside the first, under the second: in order it began
    // a row of its own, and was offered a board's width it hadn't got.
    expect(fills([16, 600], [8, 100], [6, 100])).toEqual([16, 8, 8]);
    // The last is under the first, with the tall one of the row over it still
    // beside it, and nothing between the two.
    expect(fills([6, 100], [6, 100], [12, 600], [6, 100], [12, 700])).toEqual([6, 6, 12, 12, 12]);
  });

  // A greeting is 48px tall, all of which was "a little".
  it("stops at a card beside a short one", () => {
    gap = 0;
    expect(fills([12, 48], [12, 48])).toEqual([12, 12]);
    expect(fills([12, 20], [12, 300])).toEqual([12, 12]);
    gap = 32;
  });

  it("isn't stopped by a card that's over or under it by a little", () => {
    expect(fills([6, 100], [18, 130], [6, 100])).toEqual([6, 18, 24]);
  });

  it("leaves the card where it is", () => {
    const board: [number, number][] = [[16, 600], [8, 100], [6, 100], [8, 300], [12, 100], [5, 420]];
    board.forEach((_, i) => {
      const wide = board.map((c, at): [number, number] => (at === i ? [fills(...board)[i], c[1]] : c));
      // As wide as it gets, with nothing more to take.
      expect(fills(...wide)[i]).toBe(wide[i][0]);
    });
  });
});
