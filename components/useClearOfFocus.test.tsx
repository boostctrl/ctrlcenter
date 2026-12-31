import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { useClearOfFocus, useMessagesClearOfFocus } from "./useClearOfFocus";

afterEach(() => vi.restoreAllMocks());

function Bar({ height, lifts, unseen, gaveWay = false }: { height: number; lifts?: boolean; unseen?: boolean; gaveWay?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useClearOfFocus(ref, true, lifts, gaveWay);
  return <div ref={ref} data-height={height} style={{ position: gaveWay ? "static" : "sticky", ...(unseen ? { visibility: "hidden" } : {}) }} />;
}

// My account has a saving line per section, and only the open one is drawn:
// the others, of no height, said last that there was nothing to stand on, and
// the theme editor's Undo was under the one in sight (#937).
describe("the lines that stick to the foot of the screen", () => {
  it("lifts the others by the one in sight, and lets go with it", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, 100, Number(this.dataset.height ?? 0));
    });
    const root = document.documentElement.style;
    const { rerender } = render(
      <>
        <Bar key="open" height={56} lifts />
        <Bar key="shut" height={0} lifts />
        <Bar key="strip" height={51} />
      </>
    );
    expect(root.getPropertyValue("--stuck-line")).toBe("56px");
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("64px");
    // One that only keeps the room for a phone's strip (#1347).
    rerender(
      <>
        <Bar key="room" height={56} lifts unseen />
        <Bar key="strip" height={51} />
      </>
    );
    expect(root.getPropertyValue("--stuck-line")).toBe("");
    // One that's given way to another, and is where the page has it (#1371).
    rerender(
      <>
        <Bar key="room" height={56} lifts gaveWay />
        <Bar key="strip" height={51} />
      </>
    );
    expect([root.getPropertyValue("--stuck-line"), root.getPropertyValue("scroll-padding-bottom")]).toEqual(["", "59px"]);
    rerender(
      <>
        <Bar key="room" height={56} lifts />
        <Bar key="strip" height={51} />
      </>
    );
    expect(root.getPropertyValue("--stuck-line")).toBe("56px");
    rerender(<Bar key="strip" height={51} />);
    expect(root.getPropertyValue("--stuck-line")).toBe("");
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("59px");
    rerender(<></>);
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("");
  });
});

function Message({ top }: { top: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useMessagesClearOfFocus(ref, 1);
  return <div ref={ref} data-top={top} data-height={50} />;
}

// #1527: "Removed 5 widgets" stood over the row the keyboard had gone to.
describe("a message over a phone's page", () => {
  // The page scrolls by `reach` at most, and the bottom bar takes 72px.
  function page(reach: number) {
    let scrolled = 0;
    const root = document.documentElement.style;
    const room = () => parseFloat(root.getPropertyValue("--message-room")) || 0;
    vi.stubGlobal("innerHeight", 800);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const { top = "0", height = "0" } = this.dataset;
      return new DOMRect(0, Number(top) - (this.tagName === "BUTTON" ? scrolled : 0), 100, Number(height));
    });
    const into = vi.fn(function (this: HTMLElement) {
      const under = this.getBoundingClientRect().bottom - (800 - (parseFloat(root.getPropertyValue("scroll-padding-bottom")) || 0));
      scrolled = Math.min(reach + room(), scrolled + Math.max(0, under));
    });
    HTMLElement.prototype.scrollIntoView = into;
    return { root, into, scrolled: () => scrolled };
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });
  const at = (top: number) => (
    <button type="button" data-top={top} data-height={40}>
      Row
    </button>
  );

  it("has what the keyboard is on scrolled clear of it", () => {
    const { root, scrolled } = page(500);
    render(at(690));
    screen.getByRole("button").focus();
    const { unmount } = render(<Message top={678} />);
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("130px");
    expect(scrolled()).toBe(60);
    expect(root.getPropertyValue("--message-room")).toBe("");
    unmount();
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("");
  });

  it("makes room at the end of the page when there's none left to scroll", () => {
    const { root, scrolled } = page(20);
    render(at(690));
    screen.getByRole("button").focus();
    const { unmount } = render(<Message top={678} />);
    expect(root.getPropertyValue("--message-room")).toBe("40px");
    expect(scrolled()).toBe(60);
    unmount();
    expect(root.getPropertyValue("--message-room")).toBe("");
  });

  it("leaves the page alone for a message at the top, and what's already clear", () => {
    const { root, into } = page(500);
    render(at(400));
    screen.getByRole("button").focus();
    const { unmount } = render(<Message top={678} />);
    unmount();
    render(<Message top={6} />);
    expect(root.getPropertyValue("scroll-padding-bottom")).toBe("");
    expect(into).not.toHaveBeenCalled();
  });
});
