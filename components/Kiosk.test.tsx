import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";

// A board as a kiosk (#548): held three seconds in a corner, it leaves; the
// pointer hides while it rests.
// One router for the page's life, as the app's is.
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: () => {}, replace: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => router,
}));
const chosenZone = vi.hoisted(() => ({ zone: "" }));
vi.mock("./PrefsProvider", async (original) => ({ ...(await original<typeof import("./PrefsProvider")>()), useChosenZone: () => chosenZone.zone }));
const { default: Kiosk, DIM_FADE_MS, LIT_MS, LATE_MS } = await import("./Kiosk");
const { LEFT_WALL_KEY, WALL_KEY, EARLY_LEAVE_SCRIPT } = await import("@/lib/kiosk");

// The one way out a screen reader is given (#819).
const NAME = "Leave the wall screen: hold for three seconds";

// Every corner, the three a screen reader isn't given too.
const corners = () => [...document.querySelectorAll<HTMLElement>("[data-kiosk-exit]")];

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
  localStorage.removeItem(WALL_KEY);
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
    // Let go too soon, it says how long it takes; a tap there says nothing.
    const said = () => document.querySelector("[data-kiosk-how]")!.textContent;
    expect(said()).toBe("To leave, hold any corner for three seconds");
    act(() => void vi.advanceTimersByTime(8000));
    expect(assigned).toEqual([]);
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(said()).toBe("");
    // Moved out of the corner, it's let go.
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300, pointerId: 1 });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual([]);
    fireEvent.pointerDown(window, { clientX: window.innerWidth - 10, clientY: window.innerHeight - 10, pointerId: 2 });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/b/media"]);
  });

  // The wall tablet persona (#1402): nothing on it says how to leave.
  it("says how to leave once it's been touched a few times to no end", () => {
    render(
      <Kiosk exit="/b/media">
        <p>The board</p>
        <a href="/weather">Weather</a>
        <button type="button">Hold</button>
        <i data-ambient-dots="stage" />
      </Kiosk>
    );
    const said = () => screen.getByRole("status").textContent;
    const touch = (on: Element, pointerType = "touch", to = 400) => {
      fireEvent.pointerDown(on, { clientX: 400, clientY: 300, pointerId: 1, pointerType });
      fireEvent.pointerUp(on, { clientX: to, clientY: 300, pointerId: 1, pointerType });
    };
    const board = screen.getByText("The board");
    // Not a mouse, a link, a swipe, which turns a page, or three in as many minutes.
    for (let i = 0; i < 4; i++) touch(board, "touch", 250);
    for (let i = 0; i < 4; i++) touch(board, "mouse");
    for (let i = 0; i < 4; i++) touch(screen.getByText("Weather"));
    // Nor Hold, or the dots, which do something: it came over them (#1534).
    for (let i = 0; i < 4; i++) touch(screen.getByRole("button", { name: "Hold" }));
    const dots = document.querySelector("[data-ambient-dots]")!;
    dots.getBoundingClientRect = () => new DOMRect(390, 310, 24, 8);
    for (let i = 0; i < 4; i++) touch(board);
    dots.remove();
    for (let i = 0; i < 4; i++) {
      touch(board);
      act(() => void vi.advanceTimersByTime(10_000));
    }
    expect(said()).toBe("");
    act(() => void vi.advanceTimersByTime(20_000));
    for (let i = 0; i < 3; i++) touch(board);
    expect(said()).toBe("To leave, hold any corner for three seconds");
    act(() => void vi.advanceTimersByTime(8000));
    expect(said()).toBe("");
  });

  it("lets a tap through to what's in a corner, and drifts without a transform (#656)", () => {
    render(
      <Kiosk exit="/">
        <p>board</p>
      </Kiosk>
    );
    for (const corner of corners()) {
      expect(corner.className).toContain("pointer-events-none");
    }
    // A transform would make the wrapper the box a fixed overlay is placed in.
    const wrapper = screen.getByText("board").parentElement!;
    expect(wrapper.style.transform).toBe("");
    expect(wrapper.style.position).toBe("relative");
  });

  it("remembers the wall when a link on it is followed, and not one that opens elsewhere (#1199)", () => {
    const show = (wall?: string) =>
      render(
        <Kiosk exit="/" wall={wall}>
          <a href="/weather" onClick={(e) => e.preventDefault()}><span>72°</span></a>
          <a href="https://plex.lan" target="_blank" rel="noreferrer" onClick={(e) => e.preventDefault()}>Plex</a>
        </Kiosk>
      );
    const { unmount } = show("kitchen");
    fireEvent.click(screen.getByText("Plex"));
    expect(localStorage.getItem(WALL_KEY)).toBeNull();
    fireEvent.click(screen.getByText("72°"));
    expect(localStorage.getItem(WALL_KEY)).toBe("kitchen");
    unmount();
    // Opened by someone signed in, to try it: nothing to remember.
    localStorage.removeItem(WALL_KEY);
    show();
    fireEvent.click(screen.getByText("72°"));
    expect(localStorage.getItem(WALL_KEY)).toBeNull();
  });

  // #1477: followed before React had the page, it wasn't.
  it("remembers it for a link followed before the page's code has loaded, too, and only while it's on show", () => {
    const click = (html: string, init: MouseEventInit = {}) => {
      document.body.innerHTML = html;
      document.querySelector("a span")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
      const kept = localStorage.getItem(WALL_KEY);
      localStorage.removeItem(WALL_KEY);
      return kept;
    };
    const listen = vi.spyOn(document, "addEventListener");
    new Function(EARLY_LEAVE_SCRIPT)();
    const wall = `<div data-wall="kitchen"></div>`;
    expect(click(`${wall}<a href="#status"><span>Up</span></a>`)).toBe("kitchen");
    expect(click(`${wall}<a href="#status" target="_blank"><span>Up</span></a>`)).toBeNull();
    expect(click(`${wall}<a href="https://plex.test/"><span>Plex</span></a>`)).toBeNull();
    expect(click(`${wall}<a href="#status"><span>Up</span></a>`, { ctrlKey: true })).toBeNull();
    // Another wall on show by then, or one that isn't to be remembered.
    expect(click(`<div data-wall="hall"></div><a href="#status"><span>Up</span></a>`)).toBe("hall");
    expect(click(`<button data-kiosk-exit></button><a href="#status"><span>Up</span></a>`)).toBeNull();
    const [type, listener] = listen.mock.calls[0];
    document.removeEventListener(type, listener, true);
    listen.mockRestore();
    document.body.innerHTML = "";
  });

  it("knows the corners", async () => {
    const { cornerAt } = await import("./Kiosk");
    expect(cornerAt(5, 5, 1000, 800)).toBe("top-0 left-0");
    expect(cornerAt(995, 795, 1000, 800)).toBe("bottom-0 right-0");
    expect(cornerAt(500, 5, 1000, 800)).toBeNull();
  });

  // #819: a screen reader read four buttons of the same name, each "to
  // leave the kiosk".
  it("has a corner in each of the four, and one of them for the keyboard and a screen reader, which leaves too", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    expect(corners()).toHaveLength(4);
    const named = screen.getAllByRole("button", { name: NAME });
    expect(named).toHaveLength(1);
    expect(corners().filter((c) => c.getAttribute("aria-hidden") === "true")).toHaveLength(3);
    fireEvent.keyDown(named[0], { key: "Enter" });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/"]);
  });

  // #892: in the middle of its corner, the keyboard's ring was drawn over
  // the first digit of the ambient view's clock.
  it("draws a corner's ring in the corner itself for the keyboard, and in its middle under a finger", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    const [topLeft, , , bottomRight] = corners();
    expect(topLeft.className.split(" ")).toEqual(expect.arrayContaining(["items-start", "justify-start"]));
    expect(bottomRight.className.split(" ")).toEqual(expect.arrayContaining(["items-end", "justify-end"]));
    expect(topLeft.querySelector("svg")?.getAttribute("class")).toContain("size-9");
    // Drawn to be seen where the keyboard rests on it (#905: it was a faint
    // grey circle), and a faint track while nothing is on it.
    // #947: whole and thick, on a disc of the page's colour.
    const [disc, track] = topLeft.querySelectorAll("circle");
    expect(disc.getAttribute("class")).toContain("group-focus-visible:fill-[var(--background)]");
    expect(track.getAttribute("stroke-opacity")).toBe("0.25");
    expect(track.getAttribute("class")).toContain("group-focus-visible:[stroke-opacity:1]");
    expect(topLeft.className.split(" ")).toContain("group");
    expect(disc.getAttribute("class")?.split(" ")).toContain("fill-transparent");
    fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(topLeft.className.split(" ")).toEqual(expect.arrayContaining(["items-center", "justify-center"]));
    expect(topLeft.querySelector("svg")?.getAttribute("class")).not.toContain("size-9");
    // #922: held by a mouse, which doesn't cover it, it's as plain to see.
    expect(disc.getAttribute("class")?.split(" ")).toContain("fill-[var(--background)]");
    expect(track.getAttribute("class")?.split(" ")).toEqual(expect.arrayContaining(["[stroke-opacity:1]", "[stroke-width:5.5]"]));
    fireEvent.pointerUp(window, { pointerId: 1 });
    expect(disc.getAttribute("class")?.split(" ")).toContain("fill-transparent");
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

  // #819: once out, nothing brought the wall screen back.
  it("remembers the board it showed once left, for the boards to offer the way back", () => {
    try {
      const { unmount } = render(
        <Kiosk exit="/b/kitchen" wall="kitchen">
          board
        </Kiosk>
      );
      // Opened, to try it, it isn't this browser's wall screen yet.
      expect(localStorage.getItem(WALL_KEY)).toBeNull();
      fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 1 });
      act(() => void vi.advanceTimersByTime(3000));
      expect(assigned).toEqual(["/b/kitchen"]);
      expect(localStorage.getItem(WALL_KEY)).toBe("kitchen");
      // Just left, in this tab: the board's notice takes the keyboard.
      expect(sessionStorage.getItem(LEFT_WALL_KEY)).toBe("1");
      unmount();
      // The second try-out of #819: the admin's own computer, a kiosk
      // opened to try it, is given no wall to remember.
      localStorage.removeItem(WALL_KEY);
      render(<Kiosk exit="/b/kitchen">board</Kiosk>);
      fireEvent.pointerDown(window, { clientX: 10, clientY: 10, pointerId: 2 });
      act(() => void vi.advanceTimersByTime(3000));
      expect(assigned).toEqual(["/b/kitchen", "/b/kitchen"]);
      expect(localStorage.getItem(WALL_KEY)).toBeNull();
    } finally {
      localStorage.removeItem(WALL_KEY);
      sessionStorage.removeItem(LEFT_WALL_KEY);
    }
  });

  // #819: dimmed at night, the secondary text went grey on grey, and
  // nothing said why the screen was dim.
  it("marks the night for the stylesheet, and says why the screen is dim", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 23, 0));
    const { unmount } = render(<Kiosk exit="/">board</Kiosk>);
    expect("night" in document.documentElement.dataset).toBe(true);
    // For the eye, as the dimming is: a screen reader isn't told, and it
    // stands outside the page's landmarks (axe's region rule).
    expect(screen.getByText("Dimmed for the night").getAttribute("aria-hidden")).toBe("true");
    unmount();
    expect("night" in document.documentElement.dataset).toBe(false);
    vi.setSystemTime(new Date(2026, 11, 17, 12, 0));
    render(<Kiosk exit="/">board</Kiosk>);
    expect("night" in document.documentElement.dataset).toBe(false);
    expect(screen.queryByText("Dimmed for the night")).toBeNull();
  });

  // #1152: a tablet set to another zone dimmed at the wrong hours for the
  // clock it showed.
  it("goes dim by the zone its clock was set to, and by the tablet's own without one", () => {
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    chosenZone.zone = "Asia/Tokyo";
    try {
      const { rerender } = render(<Kiosk exit="/">board</Kiosk>);
      expect(screen.queryByText("Dimmed for the night")).toBeNull();
      // Read once the page is up: 23:00 there.
      vi.setSystemTime(new Date("2026-12-17T14:00:00Z"));
      act(() => void vi.advanceTimersByTime(60_000));
      act(() => void vi.advanceTimersByTime(DIM_FADE_MS));
      expect(screen.getByText("Dimmed for the night")).toBeTruthy();
      // Set back to a zone where it's day, it isn't dim at all.
      chosenZone.zone = "UTC";
      rerender(<Kiosk exit="/">board</Kiosk>);
      expect(screen.queryByText("Dimmed for the night")).toBeNull();
      expect("night" in document.documentElement.dataset).toBe(false);
    } finally {
      chosenZone.zone = "";
    }
  });

  // At the top left, its ring was drawn over the clock's first digit.
  it("gives the keyboard the bottom left corner", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    expect(screen.getByRole("button", { name: NAME }).className).toContain("bottom-0 left-0");
  });

  // #1479: it came after everything on the board, some forty presses of Tab.
  it("gives the keyboard the way out before the board", () => {
    render(
      <Kiosk exit="/">
        <a href="https://plex.example.com">Plex</a>
      </Kiosk>
    );
    const tabbed = [...document.querySelectorAll<HTMLElement>("a, button")].filter((el) => el.tabIndex >= 0);
    expect(tabbed).toEqual([screen.getByRole("button", { name: NAME }), screen.getByRole("link", { name: "Plex" })]);
  });

  // The review of #819: at 07:00 the lift and the line went at once, while
  // the dimming took ten minutes to fade, so the paler text was under
  // 4.5:1 meanwhile. They stay until it has faded out.
  it("keeps the night's lift until the dimming has faded out in the morning", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 6, 59, 30));
    render(<Kiosk exit="/">board</Kiosk>);
    const dim = document.querySelector<HTMLElement>("[data-kiosk-dim]")!;
    const lifted = () => "night" in document.documentElement.dataset;
    expect(dim.style.opacity).toBe("0.35");
    expect(lifted()).toBe(true);
    // 07:00: the dimming starts to go, and the lift and the line stay.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(dim.style.opacity).toBe("0");
    expect(lifted()).toBe(true);
    expect(screen.getByText("Dimmed for the night")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(DIM_FADE_MS - 60_000));
    expect(lifted()).toBe(true);
    // Faded out: they go too.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(lifted()).toBe(false);
    expect(screen.queryByText("Dimmed for the night")).toBeNull();
  });

  // #1400: the line stood for minutes over a screen that wasn't dim yet.
  it("says it's dimmed once it is, and is dim at once when opened at night", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 21, 59, 30));
    const { unmount } = render(<Kiosk exit="/">board</Kiosk>);
    act(() => void vi.advanceTimersByTime(60_000));
    const dim = () => document.querySelector<HTMLElement>("[data-kiosk-dim]")!;
    expect(dim().style.opacity).toBe("0.35");
    expect(dim().style.transition).toContain(`${DIM_FADE_MS}ms`);
    expect(screen.queryByText("Dimmed for the night")).toBeNull();
    act(() => void vi.advanceTimersByTime(DIM_FADE_MS));
    expect(screen.getByText("Dimmed for the night")).toBeTruthy();
    unmount();
    render(<Kiosk exit="/">board</Kiosk>);
    expect(dim().style.transition).toBe("none");
    expect(screen.getByText("Dimmed for the night")).toBeTruthy();
  });

  // Whoever came to read it at night read it dim.
  it("lights up for a minute when it's touched at night", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 23, 0));
    render(<Kiosk exit="/">board</Kiosk>);
    const dim = document.querySelector<HTMLElement>("[data-kiosk-dim]")!;
    const touch = (pointerType: string) => fireEvent.pointerDown(document.body, { clientX: 400, clientY: 300, pointerId: 4, pointerType });
    touch("mouse");
    expect(dim.style.opacity).toBe("0.35");
    touch("touch");
    expect(dim.style.opacity).toBe("0");
    expect(screen.queryByText("Dimmed for the night")).toBeNull();
    // Touched again before the minute is up, it stays for another.
    act(() => void vi.advanceTimersByTime(LIT_MS - 1000));
    touch("touch");
    act(() => void vi.advanceTimersByTime(LIT_MS - 1000));
    expect(dim.style.opacity).toBe("0");
    act(() => void vi.advanceTimersByTime(1000));
    expect(dim.style.opacity).toBe("0.35");
    expect(dim.style.transition).toContain("2000ms");
    expect(screen.getByText("Dimmed for the night")).toBeTruthy();
    // And the morning's fade is its own again.
    act(() => void vi.advanceTimersByTime(3000));
    expect(dim.style.transition).toBe("none");
  });

  // It stopped the panels, or left the wall for the Weather page.
  it("takes a touch in the dark for the light alone", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 23, 0));
    const pressed = vi.fn();
    render(
      <Kiosk exit="/">
        <button type="button" onClick={pressed}>
          Hold
        </button>
      </Kiosk>
    );
    let taken = false;
    const press = (pointerType: string, detail = 1) => {
      const at = screen.getByRole("button", { name: "Hold" });
      const down = createEvent.pointerDown(at, { clientX: 400, clientY: 300, pointerId: 4, pointerType });
      fireEvent(at, down);
      // Taken, for a swipe to leave alone too.
      taken = down.defaultPrevented;
      fireEvent.pointerUp(at, { clientX: 400, clientY: 300, pointerId: 4, pointerType });
      return fireEvent.click(at, { detail });
    };
    expect(press("touch")).toBe(false);
    expect(taken).toBe(true);
    expect(pressed).not.toHaveBeenCalled();
    // Lit, it's pressed as ever.
    expect(press("touch")).toBe(true);
    expect(taken).toBe(false);
    expect(pressed).toHaveBeenCalledTimes(1);
    // Dim again, one that came of no touch isn't the light's.
    act(() => void vi.advanceTimersByTime(LIT_MS + 3000));
    expect(press("mouse")).toBe(true);
    expect(fireEvent.click(screen.getByRole("button", { name: "Hold" }), { detail: 0 })).toBe(true);
    expect(pressed).toHaveBeenCalledTimes(3);
    expect(press("touch")).toBe(false);
  });

  it("lifts the text as the dimming starts at night, and keeps it if night comes back while it fades", () => {
    vi.setSystemTime(new Date(2026, 11, 17, 21, 59, 30));
    render(<Kiosk exit="/">board</Kiosk>);
    const lifted = () => "night" in document.documentElement.dataset;
    expect(lifted()).toBe(false);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(lifted()).toBe(true);
    // A tablet whose clock is set back an hour, from 07:00 to 06:00 while
    // the dimming fades: it's night again, and the lift doesn't go.
    vi.setSystemTime(new Date(2026, 11, 18, 7, 0, 30));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(lifted()).toBe(true);
    vi.setSystemTime(new Date(2026, 11, 18, 6, 0, 30));
    act(() => void vi.advanceTimersByTime(60_000));
    act(() => void vi.advanceTimersByTime(DIM_FADE_MS));
    expect(lifted()).toBe(true);
  });
});

// #883: the ambient view's sources have a deadline, and the page is drawn
// without what hadn't answered by it.
describe("a kiosk drawn without something slow", () => {
  const MINUTE = 60_000;
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("is drawn again soon, less soon each time it's still missing, and then as ever", async () => {
    const { rerender } = render(
      <Kiosk exit="/" ambient waiting={1}>
        board
      </Kiosk>
    );
    await wait(LATE_MS - 1);
    expect(router.refresh).not.toHaveBeenCalled();
    await wait(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Drawn again, and still without it: twice as long.
    rerender(
      <Kiosk exit="/" ambient waiting={2}>
        board
      </Kiosk>
    );
    await wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    // With everything: only the ordinary minute, from when it opened.
    rerender(
      <Kiosk exit="/" ambient>
        board
      </Kiosk>
    );
    await wait(8 * LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    await wait(MINUTE - 11 * LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(3);
    // Late again another day, it starts from soon.
    rerender(
      <Kiosk exit="/" ambient waiting={3}>
        board
      </Kiosk>
    );
    await wait(LATE_MS);
    expect(router.refresh).toHaveBeenCalledTimes(4);
  });

  // It was ten minutes, with a card taken off its board on the wall till then.
  it("is drawn again each minute when it had everything, and a board by itself (Dashboard)", async () => {
    const { rerender } = render(
      <Kiosk exit="/" ambient>
        board
      </Kiosk>
    );
    await wait(MINUTE - 1);
    expect(router.refresh).not.toHaveBeenCalled();
    await wait(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    rerender(<Kiosk exit="/">board</Kiosk>);
    await wait(3 * MINUTE);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
