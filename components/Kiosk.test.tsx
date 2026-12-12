import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

// A board as a kiosk (#548): held three seconds in a corner, it leaves; the
// pointer hides while it rests.
// One router for the page's life, as the app's is.
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: () => {}, replace: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => router,
}));
const { default: Kiosk, LATE_MS } = await import("./Kiosk");

let assigned: string[];
beforeEach(() => {
  vi.useFakeTimers();
  router.refresh.mockClear();
  assigned = [];
  vi.stubGlobal("location", { ...window.location, assign: (to: string) => assigned.push(to), reload: () => {} });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ started: 1 })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the kiosk (#548)", () => {
  it("leaves from a corner held three seconds, and not before", () => {
    render(
      <Kiosk exit="/b/media">
        <p>The board</p>
      </Kiosk>
    );
    // Held anywhere in the top-left corner of the page.
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(2000));
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(2000));
    expect(assigned).toEqual([]);
    // Moved out of the corner, it's let go.
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual([]);
    fireEvent.pointerDown(window, { clientX: window.innerWidth - 10, clientY: window.innerHeight - 10, pointerId: 2 });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/b/media"]);
  });

  it("lets a tap through to what's in a corner, and drifts without a transform (#656)", () => {
    const { container } = render(
      <Kiosk exit="/">
        <p>board</p>
      </Kiosk>
    );
    for (const corner of screen.getAllByRole("button", { name: "Hold for three seconds to leave the kiosk" })) {
      expect(corner.className).toContain("pointer-events-none");
    }
    // A transform would make the wrapper the box a fixed overlay is placed in.
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.transform).toBe("");
    expect(wrapper.style.position).toBe("relative");
  });

  it("knows the corners", async () => {
    const { cornerAt } = await import("./Kiosk");
    expect(cornerAt(5, 5, 1000, 800)).toBe("top-0 left-0");
    expect(cornerAt(995, 795, 1000, 800)).toBe("bottom-0 right-0");
    expect(cornerAt(500, 5, 1000, 800)).toBeNull();
  });

  it("has a corner in each of the four, and leaves by the keyboard too", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    const corners = screen.getAllByRole("button", { name: "Hold for three seconds to leave the kiosk" });
    expect(corners).toHaveLength(4);
    fireEvent.keyDown(corners[3], { key: "Enter" });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/"]);
  });

  // #892: in the middle of its corner, the keyboard's ring was drawn over
  // the first digit of the ambient view's clock.
  it("draws a corner's ring in the corner itself for the keyboard, and in its middle under a finger", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    const [topLeft, , , bottomRight] = screen.getAllByRole("button", { name: "Hold for three seconds to leave the kiosk" });
    expect(topLeft.className.split(" ")).toEqual(expect.arrayContaining(["items-start", "justify-start"]));
    expect(bottomRight.className.split(" ")).toEqual(expect.arrayContaining(["items-end", "justify-end"]));
    expect(topLeft.querySelector("svg")?.getAttribute("class")).toContain("size-9");
    // Drawn to be seen where the keyboard rests on it (#905: it was a faint
    // grey circle), and a faint track under a finger.
    // #947: whole and thick, on a disc of the page's colour.
    const [disc, track] = topLeft.querySelectorAll("circle");
    expect(disc.getAttribute("class")).toContain("group-focus-visible:fill-[var(--background)]");
    expect(track.getAttribute("stroke-opacity")).toBe("0.25");
    expect(track.getAttribute("class")).toContain("group-focus-visible:[stroke-opacity:1]");
    expect(topLeft.className.split(" ")).toContain("group");
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(topLeft.className.split(" ")).toEqual(expect.arrayContaining(["items-center", "justify-center"]));
    expect(topLeft.querySelector("svg")?.getAttribute("class")).not.toContain("size-9");
    fireEvent.pointerUp(window, { pointerId: 1 });
  });

  it("marks the page a kiosk, idle once the pointer rests", () => {
    const { unmount } = render(<Kiosk exit="/">board</Kiosk>);
    const html = document.documentElement;
    expect("kiosk" in html.dataset).toBe(true);
    act(() => void vi.advanceTimersByTime(3000));
    expect("idle" in html.dataset).toBe(true);
    fireEvent.pointerMove(window);
    expect("idle" in html.dataset).toBe(false);
    unmount();
    expect("kiosk" in html.dataset).toBe(false);
  });
});

// #883: the ambient view's sources have a deadline, and the page is drawn
// without what hadn't answered by it.
describe("a kiosk drawn without something slow", () => {
  const TEN_MINUTES = 10 * 60_000;
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it("is drawn again soon, less soon each time it's still missing, and then as ever", () => {
    const { rerender } = render(
      <Kiosk exit="/" waiting={1}>
        board
      </Kiosk>
    );
    wait(LATE_MS - 1);
    expect(router.refresh).not.toHaveBeenCalled();
    wait(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Drawn again, and still without it: twice as long.
    rerender(
      <Kiosk exit="/" waiting={2}>
        board
      </Kiosk>
    );
    wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    // With everything: only the ordinary ten minutes, from when it opened.
    rerender(<Kiosk exit="/">board</Kiosk>);
    wait(8 * LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    wait(TEN_MINUTES - 11 * LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(3);
    // Late again another day, it starts from soon.
    rerender(
      <Kiosk exit="/" waiting={3}>
        board
      </Kiosk>
    );
    wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(4);
  });

  it("asks no sooner than ever of a page that had everything", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    wait(TEN_MINUTES - 1);
    expect(router.refresh).not.toHaveBeenCalled();
    wait(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
