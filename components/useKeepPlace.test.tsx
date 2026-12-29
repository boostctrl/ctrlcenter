import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useKeepPlace } from "./useKeepPlace";

let turn: () => void = () => {};
let coarse = true;
const tops: Record<string, number> = {};
const heights: Record<string, number> = {};
const widths: Record<string, number> = {};
const scrolled = vi.fn();

function Board() {
  const ref = useRef<HTMLDivElement>(null);
  useKeepPlace(ref);
  return (
    <div ref={ref}>
      {["a", "b", "c"].map((id) => (
        <div key={id} data-widget-id={id} ref={(el) => { if (el) el.getBoundingClientRect = () => ({ top: tops[id], bottom: tops[id] + heights[id], height: heights[id], width: widths[id] }) as DOMRect; }} />
      ))}
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  coarse = true;
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return q.includes("coarse") ? coarse : true;
    },
    addEventListener: (_: string, f: () => void) => { if (q.includes("orientation")) turn = f; },
    removeEventListener: () => {},
  }));
  vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("scrollBy", scrolled);
  Object.assign(tops, { a: -400, b: 40, c: 380 });
  Object.assign(heights, { a: 300, b: 300, c: 300 });
  Object.assign(widths, { a: 300, b: 300, c: 300 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  scrolled.mockReset();
});

const scrollTo = (y: number) => {
  vi.stubGlobal("scrollY", y);
  act(() => {
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(200);
  });
};

// #1355: a card being read was off the top once the board had other columns.
it("puts the card being read back where it was as a tablet is turned", () => {
  render(<Board />);
  scrollTo(600);
  tops.b = -700;
  act(() => {
    turn();
    vi.advanceTimersByTime(50);
  });
  expect(scrolled).toHaveBeenCalledWith({ top: -740, behavior: "instant" });
});

// A list longer than the screen has no top to go by.
it("keeps how far into a tall card it was", () => {
  Object.assign(tops, { a: -500, b: 1100, c: 1500 });
  heights.a = 1600;
  render(<Board />);
  // Half of it above the line, at 300.
  scrollTo(600);
  Object.assign(tops, { a: -100 });
  heights.a = 1000;
  act(() => {
    turn();
    vi.advanceTimersByTime(50);
  });
  expect(scrolled).toHaveBeenCalledWith({ top: 100, behavior: "instant" });
});

// Its try-out: a wide card was being read, and the small one beside it was kept.
it("goes by the bigger of two side by side", () => {
  Object.assign(tops, { b: 40, c: 60 });
  Object.assign(heights, { b: 700, c: 400 });
  Object.assign(widths, { b: 600 });
  render(<Board />);
  scrollTo(600);
  Object.assign(tops, { b: 1900, c: -100 });
  act(() => {
    turn();
    vi.advanceTimersByTime(50);
  });
  expect(scrolled).toHaveBeenCalledWith({ top: 1860, behavior: "instant" });
});

it("leaves the top of the page, and a window that isn't touched, alone", () => {
  render(<Board />);
  scrollTo(0);
  act(() => {
    turn();
    vi.advanceTimersByTime(600);
  });
  scrollTo(600);
  coarse = false;
  act(() => {
    turn();
    vi.advanceTimersByTime(600);
  });
  expect(scrolled).toHaveBeenCalledTimes(0);
});
