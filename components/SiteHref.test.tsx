import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SiteLink, ViewAsAccount } from "./SiteHref";

describe("the site's links under View as (#948)", () => {
  it("are the site's own addresses, or View as's while it's on", () => {
    render(
      <>
        <SiteLink href="/calendar">Calendar</SiteLink>
        <ViewAsAccount account="jordan">
          <SiteLink href="/status/plex">Plex</SiteLink>
          <SiteLink href="/">Home</SiteLink>
        </ViewAsAccount>
      </>
    );
    expect(screen.getByRole("link", { name: "Calendar" }).getAttribute("href")).toBe("/calendar");
    expect(screen.getByRole("link", { name: "Plex" }).getAttribute("href")).toBe("/admin/view-as/jordan/status/plex");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/admin/view-as/jordan");
  });
});
