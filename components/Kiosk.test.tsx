import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

// A board as a kiosk (#548): held three seconds in a corner, it leaves; the
// pointer hides while it rests.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
const { default: Kiosk } = await import("./Kiosk");

let assigned: string[];
beforeEach(() => {
  vi.useFakeTimers();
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
    const [corner] = screen.getAllByRole("button", { name: "Hold for three seconds to leave the kiosk" });
    fireEvent.pointerDown(corner);
    act(() => void vi.advanceTimersByTime(2000));
    fireEvent.pointerUp(corner);
    act(() => void vi.advanceTimersByTime(2000));
    expect(assigned).toEqual([]);
    fireEvent.pointerDown(corner);
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/b/media"]);
  });

  it("has a corner in each of the four, and leaves by the keyboard too", () => {
    render(<Kiosk exit="/">board</Kiosk>);
    const corners = screen.getAllByRole("button", { name: "Hold for three seconds to leave the kiosk" });
    expect(corners).toHaveLength(4);
    fireEvent.keyDown(corners[3], { key: "Enter" });
    act(() => void vi.advanceTimersByTime(3000));
    expect(assigned).toEqual(["/"]);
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
