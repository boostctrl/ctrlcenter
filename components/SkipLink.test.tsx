import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SkipLink from "./SkipLink";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/admin/apps?edit=grafana");
});

// The keyboard-only persona (#1402): with #main-content left in the address,
// closing an editor went back to it, and the browser took the keyboard to the
// top of the page instead of the row it was opened from.
describe("Skip to content", () => {
  it("takes the keyboard to the page, and leaves the address as it was", () => {
    render(
      <>
        <SkipLink />
        <main id="main-content" tabIndex={-1}>
          Apps
        </main>
      </>
    );
    expect(fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(window.location.hash).toBe("");
  });

  it("is a plain link on a page with nowhere to go, and in a new tab", () => {
    render(<SkipLink />);
    const link = screen.getByRole("link", { name: "Skip to content" });
    expect(link.getAttribute("href")).toBe("#main-content");
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
  });
});
