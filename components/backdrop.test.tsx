import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BACKDROP, onBackdrop } from "./backdrop";

// The phone installer (#1402): two-factor's Activate was off the foot of the
// screen, and nothing scrolled to it.
describe("a dialog's backdrop", () => {
  it("scrolls, from the top of a dialog taller than the window", () => {
    expect(BACKDROP).toMatch(/\boverflow-y-auto\b/);
    expect(BACKDROP).toMatch(/\bitems-start\b/);
    expect(BACKDROP).not.toMatch(/\bitems-center\b/);
  });

  it("isn't pressed where its scroll bar is", () => {
    const close = vi.fn();
    render(<div data-testid="behind" onMouseDown={(e) => onBackdrop(e) && close()} />);
    const behind = screen.getByTestId("behind");
    Object.defineProperties(behind, { clientWidth: { value: 385 }, offsetWidth: { value: 400 } });
    fireEvent.mouseDown(behind, { clientX: 392 });
    expect(close).not.toHaveBeenCalled();
    fireEvent.mouseDown(behind, { clientX: 20 });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
