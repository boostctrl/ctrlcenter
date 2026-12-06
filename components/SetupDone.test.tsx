import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SetupDone from "./SetupDone";

// Where setup ends (#687): the dashboard, with a word on where the admin is,
// until Got it (#761).
describe("SetupDone", () => {
  beforeEach(() => window.localStorage.clear());

  it("says where the rest is, takes focus, and drops ?setup=done from the address", () => {
    window.history.replaceState(null, "", "/?setup=done&x=1#top");
    render(<SetupDone fromSetup />);
    const note = screen.getByRole("region", { name: "Setup finished" });
    expect(note.textContent).toMatch(/Your dashboard is ready/);
    expect(document.activeElement).toBe(note);
    expect(screen.getByRole("link", { name: "Open the admin" }).getAttribute("href")).toBe("/admin");
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/?x=1#top");
  });

  // #761: it sent you to the layout editor to name apps and fix icons,
  // and to a "menu" a phone doesn't have.
  it("sends you to Apps for names and icons, and to the Boards sheet on a phone", () => {
    render(<SetupDone fromSetup />);
    expect(screen.getByRole("link", { name: "Apps" }).getAttribute("href")).toBe("/admin/apps");
    const note = screen.getByRole("region", { name: "Setup finished" });
    expect(note.textContent).toMatch(/Edit this dashboard, in the menuunder Boards\./);
  });

  it("stays until Got it, and goes for good then", async () => {
    const user = userEvent.setup();
    const first = render(<SetupDone fromSetup />);
    first.unmount();
    // The home page again, without ?setup=done.
    const again = render(<SetupDone />);
    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "Setup finished" })).toBeNull();
    again.unmount();
    render(<SetupDone />);
    expect(screen.queryByRole("region", { name: "Setup finished" })).toBeNull();
  });

  it("isn't there on the home page when setup wasn't just finished", () => {
    render(<SetupDone />);
    expect(screen.queryByRole("region", { name: "Setup finished" })).toBeNull();
  });
});
