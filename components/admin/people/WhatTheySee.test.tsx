import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import WhatTheySeeSection, { hiddenLine, seesSummary } from "./WhatTheySee";
import type { WhatTheySee } from "@/lib/what-they-see";

const seen: WhatTheySee = {
  admin: false,
  boards: [{ id: "home", name: "Home" }],
  boardTotal: 3,
  hiddenBoards: [
    { name: "Garage", why: "admins only" },
    { name: "Media", why: "for family" },
  ],
  apps: {
    shown: 2,
    total: 4,
    groups: [
      { id: "media", name: "Media", shown: 2, total: 3, hidden: [{ name: "Jellyfin", why: "for family" }] },
      { id: "tools", name: "Tools", shown: 0, total: 1, hidden: [{ name: "Vaultwarden", why: "admins only" }] },
    ],
  },
  bookmarks: { shown: 1, total: 3, groups: [{ id: "docs", name: "Docs", shown: 1, total: 3, hidden: [{ name: "Wiki", why: "admins only" }, { name: "Runbook", why: "admins only" }] }] },
};

// #958: what the try-out of View as found in What they see.
describe("What they see", () => {
  it("counts the bookmarks in its tab's line too", () => {
    expect(seesSummary(seen)).toBe("1/3 boards · 2/4 apps · 1/3 bookmarks");
  });

  it("says who each hidden one is for, grouped", () => {
    expect(hiddenLine([{ name: "A", why: "admins only" }, { name: "B", why: "for ops" }, { name: "C", why: "admins only" }])).toBe("A, C (admins only); B (for ops)");
  });

  it("names the boards they can't open, and leaves a heading they have none of off their headings", () => {
    render(<WhatTheySeeSection account={null} seen={seen} enabled heldForTwoFactor={false} saved sees={["counts", "readingPage"]} />);
    expect(screen.getByText("Counts and states, Reading page")).toBeTruthy();
    expect(screen.getByText("Not Calendar page, Media page, What’s playing, Health")).toBeTruthy();
    expect(screen.getByText("Not Garage (admins only); Media (for family)")).toBeTruthy();
    expect(screen.getByText("Not Jellyfin (for family)")).toBeTruthy();
    expect(screen.getByText("Not Wiki, Runbook (admins only)")).toBeTruthy();
    expect(screen.queryByText("Tools")).toBeNull();
    expect(screen.getByText("No Tools heading for them: Vaultwarden (admins only)")).toBeTruthy();
    // Where that's changed.
    expect(screen.getByRole("link", { name: "Apps" }).getAttribute("href")).toBe("/admin/apps#your-apps");
    expect(screen.getByRole("link", { name: "Bookmarks" }).getAttribute("href")).toBe("/admin/bookmarks");
  });
});
