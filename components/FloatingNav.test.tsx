import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import FloatingNav from "./FloatingNav";
import type { NavPages } from "@/lib/nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const base: NavPages = {
  boards: [{ id: "home", name: "Home", href: "/", icon: "" }],
  weather: false,
  status: false,
  calendar: false,
  member: false,
  visitor: false,
  admin: false,
};

async function menu(pages: Partial<NavPages>): Promise<string[]> {
  render(<FloatingNav {...base} {...pages} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Open navigation menu" }));
  return screen.getAllByRole("link").map((l) => l.textContent ?? "");
}

// Every signed-in account's own page is in the corner menu (#572), as You
// (#638): an admin's too, where its passkeys and tokens are, which no other
// link reached. A visitor's own settings are Settings, beside Help.
describe("FloatingNav: You", () => {
  it("is offered to an admin", async () => {
    const links = await menu({ admin: true });
    expect(links).toContain("You");
    expect(links).not.toContain("Settings");
    expect(links).toContain("Admin portal");
  });

  it("is offered to a member", async () => {
    expect(await menu({ member: true })).toContain("You");
  });

  it("isn't offered to a visitor, who gets Settings and Sign in", async () => {
    const links = await menu({ visitor: true });
    expect(links).not.toContain("You");
    expect(links).toContain("Settings");
    expect(links).toContain("Sign in");
  });
});

// The menu in labelled groups (rc.3): the boards, the pages, help and
// settings, and what is the viewer's own; the page you're on marked, not
// left out.
describe("FloatingNav: grouped", () => {
  it("labels each group and marks the page you're on", async () => {
    render(
      <FloatingNav
        {...base}
        boards={[
          { id: "home", name: "Home", href: "/", icon: "" },
          { id: "media", name: "Media", href: "/b/media", icon: "" },
        ]}
        weather
        status
        admin
      />
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Open navigation menu" }));
    const groups = screen.getAllByRole("group").map((g) => g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent);
    expect(groups).toEqual(["Boards", "Pages", "Help", "Admin"]);
    const current = screen.getByText("Home").closest("[aria-current]");
    expect(current?.getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Media",
      "Weather",
      "Status",
      "Help",
      "You",
      "Admin portal",
      "Integrations",
    ]);
  });

  it("lists the dashboard with the pages when there is one board, and leaves out an empty group", async () => {
    render(<FloatingNav {...base} visitor />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Open navigation menu" }));
    const labels = screen.getAllByRole("group").map((g) => document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent);
    expect(labels).toEqual(["Pages", "Help and settings", "You"]);
    expect(screen.getByText("Dashboard").closest("[aria-current]")).not.toBeNull();
  });
});
