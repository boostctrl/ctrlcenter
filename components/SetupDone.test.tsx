import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SetupDone from "./SetupDone";

// Where setup ends (#687): the dashboard, with a word on where the admin is,
// once.
describe("SetupDone", () => {
  it("says where the rest is, takes focus, and drops ?setup=done from the address", () => {
    window.history.replaceState(null, "", "/?setup=done&x=1#top");
    render(<SetupDone />);
    const note = screen.getByRole("region", { name: "Setup finished" });
    expect(note.textContent).toMatch(/Your dashboard is ready/);
    expect(document.activeElement).toBe(note);
    expect(screen.getByRole("link", { name: "Open the admin" }).getAttribute("href")).toBe("/admin");
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/?x=1#top");
  });

  it("goes when it's dismissed", async () => {
    const user = userEvent.setup();
    render(<SetupDone />);
    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "Setup finished" })).toBeNull();
  });
});
