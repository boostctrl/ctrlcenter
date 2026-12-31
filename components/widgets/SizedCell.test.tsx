import { readFileSync, readdirSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import CardScroll from "./CardScroll";
import SizedCell from "./SizedCell";
import { OnWall } from "../useAppLink";

// Where an element is laid out: its top and its height.
function at(el: Element, top: number, height: number) {
  el.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
}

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

    // An embed card swaps its frame for a word on why there's none (#1439).
    it("finds that box when it comes in place of something else, with no render of its own", async () => {
      const { container } = render(
        <SizedCell className="widget-sized" style={{ height: 200 }}>
          <style>{".card-scroll { display: flex }"}</style>
          <section>
            <h2>Solar panels</h2>
            <div className="glass-card">
              <p>Another page</p>
            </div>
          </section>
        </SizedCell>
      );
      const card = container.querySelector(".glass-card")!;
      const box = Object.assign(document.createElement("div"), { className: "card-scroll", innerHTML: "<div>It doesn't answer.</div>" });
      sized(box, 480, 200);
      await act(async () => card.replaceChildren(box));
      expect(box.getAttribute("tabindex")).toBe("0");
      expect(card.hasAttribute("tabindex")).toBe(false);
    });

    it("leaves the scrolling to a card with neither fill nor border, where the box is none", () => {
      const { container } = render(rules("contents"));
      const card = container.querySelector(".glass-card")!;
      sized(card, 480, 200);
      act(() => resize[0]());
      expect(card.getAttribute("tabindex")).toBe("0");
      expect(container.querySelector(".card-scroll")!.hasAttribute("tabindex")).toBe(false);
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

  // #1256: on a phone a card of tiles is that tall at most (globals.css), and
  // a group of apps folded there no taller than its heading.
  it("gives its height for a phone to take less of", () => {
    const { container } = render(
      <SizedCell className="widget-sized" style={{ height: 260 }}>
        <section />
      </SizedCell>
    );
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue("--set-height")).toBe("260px");
  });

  // Whatever the rows do at that edge (#1256): one between two rows cut
  // nothing for the fade to show.
  describe("the edges there's more past", () => {
    const tiles = (
      <SizedCell className="widget-sized" style={{ height: 220 }}>
        <section>
          <h2>Media</h2>
          <div className="widget-tiles" style={{ paddingTop: 20, paddingBottom: 32 }}>
            <div data-rows>
              {["Plex", "Jellyfin", "Immich", "Seerr"].map((name) => (
                <a key={name} href="#">
                  {name}
                </a>
              ))}
            </div>
          </div>
        </section>
      </SizedCell>
    );
    // Four rows of 90px in a card of 180, 40px down its cell: its box takes the
    // shadows' room too.
    const scrolled = (container: HTMLElement, by: number) => {
      const box = container.querySelector(".widget-tiles")!;
      at(container.firstElementChild!, 0, 220);
      at(box, 20, 232);
      at(box.firstElementChild!, 40 - by, 360);
      [...box.querySelectorAll("a")].forEach((row, i) => at(row, 40 - by + i * 90, 80));
      act(() => void box.dispatchEvent(new Event("scroll")));
      act(() => resize[0]());
    };
    const marks = (container: HTMLElement) => ["top", "foot"].filter((end) => container.querySelector(".widget-sized")!.hasAttribute(`data-more-${end}`)).join();

    it("marks the foot at rest, both ends on the way, and the top at the end", () => {
      const { container } = render(tiles);
      scrolled(container, 0);
      expect(marks(container)).toBe("foot");
      scrolled(container, 90);
      expect(marks(container)).toBe("top,foot");
      scrolled(container, 180);
      expect(marks(container)).toBe("top");
      expect((container.firstElementChild as HTMLElement).style.getPropertyValue("--card-top")).toBe("40px");
      // For the eye alone: a screen reader has the rows.
      for (const mark of container.querySelectorAll(".more-mark")) expect(mark.getAttribute("aria-hidden")).toBe("true");
      expect(container.querySelector(".more-mark button, button.more-mark")).toBeNull();
    });

    it("has none on a group that's folded away", () => {
      const { container } = render(tiles);
      scrolled(container, 0);
      const box = container.querySelector(".widget-tiles")!;
      for (const el of [box, box.firstElementChild!, ...box.querySelectorAll("a")]) at(el, 0, 0);
      act(() => resize[0]());
      expect(marks(container)).toBe("");
    });

    it("counts the rows past the foot on a wall screen, where nobody scrolls", () => {
      const { container } = render(<OnWall>{tiles}</OnWall>);
      const foot = () => container.querySelector('.more-mark[data-end="foot"]')!.textContent;
      scrolled(container, 0);
      expect(foot()).toBe("2 more");
      // One with its middle in sight can be read.
      scrolled(container, 50);
      expect(foot()).toBe("1 more");
      scrolled(container, 180);
      expect(foot()).toBe("");
    });

    it("counts none elsewhere", () => {
      const { container } = render(tiles);
      scrolled(container, 0);
      expect(container.querySelector('.more-mark[data-end="foot"]')!.textContent).toBe("");
    });
  });
});
