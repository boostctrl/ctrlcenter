import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EmptyState, Loading } from "./states";

describe("a page or a list with nothing in it", () => {
  it("says what's missing, what would be here, and offers to put it right", () => {
    render(
      <EmptyState title="Nothing yet" action={<a href="/account">Pick apps to follow</a>} data-empty-board>
        You don&apos;t follow any apps yet.
      </EmptyState>
    );
    expect(screen.getByRole("heading", { level: 2, name: "Nothing yet" })).toBeTruthy();
    expect(screen.getByText("You don't follow any apps yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pick apps to follow" })).toBeTruthy();
    expect(document.querySelector("[data-empty-board]")!.className).toContain("glass-card");
  });

  it("is the page's heading where it's all the page has, and none inside a card", () => {
    const { rerender } = render(<EmptyState as="h1" title="Nothing to show yet" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing to show yet");
    rerender(<EmptyState inset title="No apps yet" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("No apps yet").parentElement!.className).not.toContain("glass-card");
  });

  // An empty box under the title is a gap nobody can explain.
  it("leaves out what it isn't given", () => {
    const { container } = render(<EmptyState title="Nothing yet" action={false} />);
    expect(container.firstElementChild!.childElementCount).toBe(1);
  });
});

describe("something on its way", () => {
  it("holds its place with shapes, and says what's loading to a screen reader alone", () => {
    render(<Loading what="the accounts" rows={4} shape="rows" />);
    const place = screen.getByRole("status");
    expect(place.textContent).toBe("Loading the accounts…");
    const shapes = place.querySelector("[aria-hidden]")!;
    expect(shapes.childElementCount).toBe(4);
  });

  it("isn't spoken by itself on a board, where every slow card would be at once", () => {
    render(<Loading live={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });
});
