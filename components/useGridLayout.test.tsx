import { useLayoutEffect, useRef } from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PackFirst, useGridLayout } from "./useGridLayout";

// What each card finds of its own place as it's drawn: its toolbar, and the
// page that scrolls along with it, measure it then.
const seen: string[] = [];
function Card({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    seen.push(`${id}@${ref.current!.style.gridColumnStart}`);
  });
  return <div ref={ref} id={id} />;
}
function Board({ order, signature = "" }: { order: string; signature?: string }) {
  const grid = useRef<HTMLDivElement>(null);
  useGridLayout(grid, 32, signature);
  return (
    <div ref={grid}>
      <PackFirst grid={grid} gap={32} drawn={`${signature}|${order}`} linear={false} />
      {[...order].map((id) => (
        <Card key={id} id={id} />
      ))}
    </div>
  );
}

let passes = 0;
beforeEach(() => {
  seen.length = passes = 0;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("getComputedStyle", () => ({ order: "0", gridColumnEnd: "span 12", display: "block" }));
  Element.prototype.getBoundingClientRect = function (this: Element) {
    // The grid's own is read once a pass.
    if (this.children.length > 0) passes++;
    return { height: 100 } as DOMRect;
  };
});
afterEach(() => vi.unstubAllGlobals());

describe("useGridLayout", () => {
  it("has a card's new place before anything on it measures it", () => {
    const { rerender } = render(<Board order="abc" />);
    seen.length = 0;
    // A drag's preview: only the order changes.
    rerender(<Board order="bac" />);
    expect(seen).toEqual(["b@1", "a@13", "c@1"]);
  });

  it("lays out once for a change, not once for each part of it", () => {
    const { rerender } = render(<Board order="ab" />);
    passes = 0;
    rerender(<Board order="ab" signature="taller" />);
    expect(passes).toBe(1);
  });

  // It was a frame late: painted over the card under it until then (#1490).
  it("makes room for a card that grew as it's told of it, and once", () => {
    const heights: Record<string, number> = { a: 100, b: 100, c: 100 };
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.children.length > 0) passes++;
      return { width: 400, height: heights[this.id] ?? 0 } as DOMRect;
    };
    const watching = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private told: () => void) {}
      observe() { watching.add(this.told); }
      disconnect() { watching.delete(this.told); }
    });
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const tell = () => [...watching].forEach((f) => f());
    render(<Board order="abc" />);
    tell();
    frames.splice(0).forEach((f) => f());
    const under = () => document.getElementById("c")!.style.gridRowStart;
    const before = Number(under());
    passes = 0;
    heights.a = heights.b = 140;
    tell();
    // 40px further down, in rows of 4, with no frame gone by.
    expect(Number(under()) - before).toBe(10);
    // Nothing's observed until the next frame, and being told again of what
    // hasn't changed since is no reason for another pass.
    expect(watching.size).toBe(0);
    frames.splice(0).forEach((f) => f());
    expect(watching.size).toBe(1);
    tell();
    expect([passes, frames.length]).toEqual([1, 0]);
  });
});
