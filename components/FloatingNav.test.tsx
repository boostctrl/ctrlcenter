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

// Every signed-in account's own page is in the corner menu (#572): an
// admin's too, where its passkeys and tokens are, which no other link
// reached.
describe("FloatingNav: Your account", () => {
  it("is offered to an admin", async () => {
    const links = await menu({ admin: true });
    expect(links).toContain("Your account");
    expect(links).toContain("Admin portal");
  });

  it("is offered to a member", async () => {
    expect(await menu({ member: true })).toContain("Your account");
  });

  it("isn't offered to a visitor, who gets Sign in", async () => {
    const links = await menu({ visitor: true });
    expect(links).not.toContain("Your account");
    expect(links).toContain("Sign in");
  });
});
