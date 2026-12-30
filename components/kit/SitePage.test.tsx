import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ViewAsAccount } from "@/components/SiteHref";
import SitePage, { BackLink, Crumbs, PageHeader, PrevNext } from "./SitePage";

describe("a page's frame", () => {
  it("has the bar over one main, which Skip to content can reach", () => {
    render(
      <SitePage bar={<nav>The bar</nav>}>
        <p>Words</p>
      </SitePage>
    );
    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(main.tabIndex).toBe(-1);
    expect(within(main).getByText("Words")).toBeTruthy();
    expect(within(main).queryByText("The bar")).toBeNull();
  });

  // They were laid out seven ways (#1426).
  it("is what every page of the household's is laid out by", () => {
    const pages = ["app/account/page.tsx", "app/help/page.tsx", "app/help/[topic]/page.tsx", "app/notifications/page.tsx", "app/error.tsx", "app/not-found.tsx"];
    pages.push(...readdirSync("components/site-pages").filter((f) => f.endsWith("Page.tsx")).map((f) => `components/site-pages/${f}`));
    expect(pages.length).toBeGreaterThan(10);
    for (const page of pages) {
      const source = readFileSync(page, "utf8");
      expect(source, page).toContain("<SitePage");
      expect(source, page).not.toMatch(/<main\b|<h1\b/);
    }
  });
});

describe("a page's heading", () => {
  it("is the page's one h1, with its line, its buttons and what's under it", () => {
    render(
      <PageHeader title="Reading" intro="Every feed's stories together." icon={<i data-testid="icon" />} actions={<button>Mark all as read</button>}>
        <p>More</p>
      </PageHeader>
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Reading");
    for (const said of ["Every feed's stories together.", "Mark all as read", "More"]) expect(screen.getByText(said)).toBeTruthy();
    expect(screen.getByTestId("icon")).toBeTruthy();
  });

  it("says where the page is, a step with no address as words alone", () => {
    render(<PageHeader title="Themes" above={<Crumbs trail={[{ label: "Help", href: "/help" }, { label: "Look" }]} />} />);
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((a) => a.textContent)).toEqual(["Help"]);
    expect(crumbs.getByText("Look")).toBeTruthy();
  });

  it("keeps a way back under View as", () => {
    render(
      <ViewAsAccount account="sam">
        <BackLink href="/reading">Reading</BackLink>
      </ViewAsAccount>
    );
    expect(screen.getByRole("link", { name: "Reading" }).getAttribute("href")).toBe("/admin/view-as/sam/reading");
  });

  it("leads to the one before and the one after, whichever there is, and isn't there with neither", () => {
    const { container, rerender } = render(<PrevNext label="Topics" previous={{ href: "/help/a", title: "Favorites" }} next={{ href: "/help/b", title: "Widgets" }} />);
    const links = () => screen.getAllByRole("link").map((a) => `${a.textContent} ${a.getAttribute("href")}`);
    expect(links()).toEqual(["PreviousFavorites /help/a", "NextWidgets /help/b"]);
    rerender(<PrevNext label="Topics" previous={null} next={{ href: "/help/b", title: "Widgets" }} />);
    expect(links()).toEqual(["NextWidgets /help/b"]);
    rerender(<PrevNext label="Topics" previous={null} next={null} />);
    expect(container.innerHTML).toBe("");
  });
});
