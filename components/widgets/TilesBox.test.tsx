import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render } from "@testing-library/react";
import TilesBox from "./TilesBox";

// The tile grid's scroll box (#353) marks itself only while its rows
// overflow it — the fade is a mask, and a masked box costs the frosted
// designs their blur, so a grid that fits must stay unmarked.
let resize: (() => void)[] = [];
let observed: Element[] = [];

beforeEach(() => {
  resize = [];
  observed = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        resize.push(cb);
      }
      observe(el: Element) {
        observed.push(el);
      }
      disconnect() {}
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Rows this tall, in a box with this much room.
function sized(box: HTMLElement, rows: number, room: number) {
  Object.defineProperty(box.firstElementChild, "offsetHeight", { configurable: true, value: rows });
  Object.defineProperty(box, "clientHeight", { configurable: true, value: room });
}

describe("TilesBox", () => {
  it("marks the box while its rows overflow, and only then", () => {
    const { container } = render(
      <TilesBox>
        <div>tiles</div>
      </TilesBox>
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box.classList.contains("widget-tiles")).toBe(true);
    // jsdom lays nothing out: 0 of 0 fits.
    expect(box.hasAttribute("data-overflow")).toBe(false);
    expect(resize).toHaveLength(1);

    sized(box, 480, 180);
    act(() => resize[0]());
    expect(box.hasAttribute("data-overflow")).toBe(true);

    sized(box, 180, 180);
    act(() => resize[0]());
    expect(box.hasAttribute("data-overflow")).toBe(false);
  });

  // #1256: a box that scrolls cut the shadows of tiles that all fit in it.
  // Its padding is their room, and no row's.
  it("says once it has measured that all its rows fit", () => {
    const { container } = render(
      <TilesBox>
        <div>tiles</div>
      </TilesBox>
    );
    const box = container.firstElementChild as HTMLElement;
    expect(renderToString(<TilesBox>tiles</TilesBox>)).not.toContain("data-fits");
    expect(box.hasAttribute("data-fits")).toBe(true);
    box.style.padding = "20px 16px 32px";
    sized(box, 190, 232);
    act(() => resize[0]());
    expect([box.hasAttribute("data-fits"), box.hasAttribute("data-overflow")]).toEqual([false, true]);
    sized(box, 180, 232);
    act(() => resize[0]());
    expect([box.hasAttribute("data-fits"), box.hasAttribute("data-overflow")]).toEqual([true, false]);
  });

  // #493: at an explicit height the box keeps its size while a search
  // narrows its rows, so watching only the box left the fade stale.
  it("re-measures when its rows change while the box keeps its size", async () => {
    const rows = (n: number) => (
      <TilesBox>
        <div className="grid">
          {Array.from({ length: n }, (_, i) => (
            <a key={i} href={`#${i}`}>
              tile {i}
            </a>
          ))}
        </div>
      </TilesBox>
    );
    const { container, rerender } = render(rows(2));
    const box = container.firstElementChild as HTMLElement;
    // The rows themselves are watched, so one resizing re-measures.
    expect(observed).toContain(box.firstElementChild);

    sized(box, 480, 180);
    rerender(rows(12));
    await act(async () => {});
    expect(box.hasAttribute("data-overflow")).toBe(true);

    sized(box, 120, 180);
    rerender(rows(3));
    await act(async () => {});
    expect(box.hasAttribute("data-overflow")).toBe(false);
  });
});
