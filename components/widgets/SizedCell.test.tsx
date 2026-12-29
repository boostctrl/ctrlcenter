import { readFileSync, readdirSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import CardScroll from "./CardScroll";
import SizedCell from "./SizedCell";

// A sized cell's scrolling box becomes a named Tab stop only while it
// overflows and holds nothing focusable (#355).
let resize: (() => void)[] = [];

beforeEach(() => {
  resize = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        resize.push(cb);
      }
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sized(el: Element, scrollHeight: number, clientHeight: number) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: clientHeight });
}

describe("SizedCell", () => {
  it("makes an overflowing card a region named after its heading, and only then", () => {
    const { container } = render(
      <SizedCell className="widget-sized" style={{ height: 200 }}>
        <section>
          <div>
            <h2>House rules</h2>
          </div>
          <div className="glass-card">Renew the certificates.</div>
        </section>
      </SizedCell>
    );
    const card = container.querySelector(".glass-card")!;
    expect(card.getAttribute("tabindex")).toBeNull();
    sized(card, 480, 200);
    act(() => resize[0]());
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("role")).toBe("region");
    expect(card.getAttribute("aria-label")).toBe("House rules");
    sized(card, 200, 200);
    act(() => resize[0]());
    expect(card.hasAttribute("tabindex")).toBe(false);
    expect(card.hasAttribute("role")).toBe(false);
    expect(card.hasAttribute("aria-label")).toBe(false);
  });

  it("adds no stop to a tile box that already holds focusable tiles", () => {
    const { container } = render(
      <SizedCell className="widget-sized" style={{ height: 220 }}>
        <section>
          <div className="widget-tiles">
            <a href="https://plex.example.com">Plex</a>
          </div>
        </section>
      </SizedCell>
    );
    const box = container.querySelector(".widget-tiles")!;
    sized(box, 480, 220);
    act(() => resize[0]());
    expect(box.hasAttribute("tabindex")).toBe(false);
  });

  // #494: a card at a fixed height keeps its size while its content grows,
  // so watching only the card never made it a Tab stop, and a link it
  // gained later left a stale one.
  const notes = () => (
    <SizedCell className="widget-sized" style={{ height: 200 }}>
      <section>
        <h2>House rules</h2>
        <div className="glass-card">
          <p>Renew the certificates.</p>
        </div>
      </section>
    </SizedCell>
  );

  it("takes the stop when its content grows past the card, and drops it for a link", async () => {
    const { container } = render(notes());
    const card = container.querySelector(".glass-card")!;
    expect(card.hasAttribute("tabindex")).toBe(false);

    sized(card, 480, 200);
    await act(async () => {
      card.append(Object.assign(document.createElement("p"), { textContent: "Rotate the keys." }));
    });
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("aria-label")).toBe("House rules");

    await act(async () => {
      card.append(Object.assign(document.createElement("a"), { href: "https://example.com" }));
    });
    expect(card.hasAttribute("tabindex")).toBe(false);
  });

  it("re-measures on every render, not only when the box changes", () => {
    const { container, rerender } = render(notes());
    const card = container.querySelector(".glass-card")!;
    sized(card, 480, 200);
    rerender(notes());
    expect(card.getAttribute("tabindex")).toBe("0");
  });

  // What scrolls in a card is a box inside it, so its rows can fade where
  // they're cut off and the card itself doesn't (#1256).
  describe("a card whose content scrolls inside it", () => {
    let ends: { root: Element; seen: (seen: { target: Element; isIntersecting: boolean }[]) => void; observed: Element[]; stopped: boolean }[] = [];
    beforeEach(() => {
      ends = [];
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          watch: (typeof ends)[number];
          constructor(seen: (typeof ends)[number]["seen"], { root }: { root: Element }) {
            this.watch = { root, seen, observed: [], stopped: false };
            ends.push(this.watch);
          }
          observe(el: Element) {
            this.watch.observed.push(el);
          }
          disconnect() {
            this.watch.stopped = true;
          }
        }
      );
    });

    const rules = (display: string) => (
      <SizedCell className="widget-sized" style={{ height: 200 }}>
        <style>{`.card-scroll { display: ${display} }`}</style>
        <section>
          <h2>House rules</h2>
          <div className="glass-card">
            <CardScroll>Renew the certificates.</CardScroll>
          </div>
        </section>
      </SizedCell>
    );

    it("gives that box the stop, and marks the card", () => {
      const { container } = render(rules("flex"));
      const card = container.querySelector(".glass-card")!;
      const box = container.querySelector(".card-scroll")!;
      sized(box, 480, 200);
      act(() => resize[0]());
      expect(box.getAttribute("tabindex")).toBe("0");
      expect(box.getAttribute("role")).toBe("region");
      expect(box.getAttribute("aria-label")).toBe("House rules");
      expect(card.hasAttribute("tabindex")).toBe(false);
      expect(card.hasAttribute("data-overflow")).toBe(true);
    });

    it("marks the ends there's more past, from what's in sight and not from scrolling", () => {
      const { container, unmount } = render(rules("flex"));
      const box = container.querySelector(".card-scroll")!;
      const listens = vi.spyOn(box, "addEventListener");
      expect(ends).toHaveLength(1);
      expect(ends[0].root).toBe(box);
      const [top, foot] = ends[0].observed;
      const more = () => [box.hasAttribute("data-more-top"), box.hasAttribute("data-more-foot")];

      ends[0].seen([
        { target: top, isIntersecting: true },
        { target: foot, isIntersecting: false },
      ]);
      expect(more()).toEqual([false, true]);
      ends[0].seen([{ target: top, isIntersecting: false }]);
      expect(more()).toEqual([true, true]);
      ends[0].seen([{ target: foot, isIntersecting: true }]);
      expect(more()).toEqual([true, false]);
      expect(listens).not.toHaveBeenCalled();
      unmount();
      expect(ends[0].stopped).toBe(true);
    });

    it("leaves the scrolling to a card with neither fill nor border, where the box is none", () => {
      const { container } = render(rules("contents"));
      const card = container.querySelector(".glass-card")!;
      sized(card, 480, 200);
      act(() => resize[0]());
      expect(card.getAttribute("tabindex")).toBe("0");
      expect(container.querySelector(".card-scroll")!.hasAttribute("tabindex")).toBe(false);
      expect(ends).toHaveLength(0);
    });

    // A clock, a header card and an API one are centered in their place, and
    // don't scroll.
    it.each(
      ["components/CalendarWidget.tsx", ...readdirSync("components/widgets").filter((f) => /Widget\.tsx$/.test(f) && !/^(Clock|HeaderCard|Api)/.test(f)).map((f) => `components/widgets/${f}`)]
    )("is every card of rows: %s", (file) => {
      const code = readFileSync(file, "utf8");
      if (code.includes('className="glass-card')) expect(code).toContain("<CardScroll");
    });
  });
});
