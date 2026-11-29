import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import { ADMIN_NAV } from "@/lib/admin-nav";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
let pathname = "/admin/apps";
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => pathname,
}));

const { default: AdminShell } = await import("./AdminShell");

// The admin's frame (#584): one sidebar for every page, the same list behind
// a menu button on a narrow screen, and the signed-in account's own links.
const config = configSchema.parse({ settings: { title: "Homelab" } });
const frame = () => (
  <AdminShell
    initial={{
      apps: [],
      bookmarks: [],
      settings: config.settings,
      widgets: config.widgets,
      boards: config.boards,
      groups: [],
      integrations: [],
      themes: [],
      twoFactorEnabled: false,
    }}
    account={{ id: "sam", name: "Sam Okafor" }}
  >
    <h1>Page</h1>
  </AdminShell>
);
// jsdom applies no stylesheet, so the sidebar and the narrow bar both render;
// the sidebar is the <aside>, the bar the <header>.
const sidebar = () => within(screen.getByRole("complementary"));
const bar = () => within(screen.getByRole("banner"));

beforeEach(() => {
  pathname = "/admin/apps";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
});
afterEach(() => vi.unstubAllGlobals());

describe("AdminShell", () => {
  it("lists every page once in the sidebar, under its group", () => {
    render(frame());
    const nav = sidebar().getByRole("navigation", { name: "Admin" });
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(
      ADMIN_NAV.flatMap((g) => g.pages.map((p) => p.href))
    );
    for (const group of ADMIN_NAV) within(nav).getByText(group.title);
    sidebar().getByText("Homelab");
  });

  it("marks the page being shown, and the page an address beneath it belongs to", () => {
    pathname = "/admin/integrations/sonarr-4k";
    render(frame());
    const current = sidebar()
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Integrations"]);
  });

  it("offers the way back to the dashboard and the account's own links", async () => {
    const user = userEvent.setup();
    render(frame());
    expect(sidebar().getByRole("link", { name: "View dashboard" }).getAttribute("href")).toBe("/");
    const account = sidebar().getByRole("button", { name: /Sam Okafor/ });
    expect(account.getAttribute("aria-expanded")).toBe("false");
    await user.click(account);
    expect(sidebar().getByRole("link", { name: "Your account" }).getAttribute("href")).toBe("/account");
    expect(sidebar().getByRole("link", { name: "Help" }).getAttribute("href")).toBe("/help");
    sidebar().getByRole("button", { name: "Sign out" });
    await user.keyboard("{Escape}");
    expect(sidebar().queryByRole("link", { name: "Your account" })).toBeNull();
    expect(document.activeElement).toBe(account);
  });

  it("opens the same list from the menu button on a narrow screen, and closes it on Escape or a choice", async () => {
    const user = userEvent.setup();
    render(frame());
    const button = bar().getByRole("button", { name: "Menu" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(bar().queryByRole("navigation")).toBeNull();

    await user.click(button);
    const menu = bar().getByRole("navigation", { name: "Admin" });
    expect(bar().getByRole("button", { name: "Close menu" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(menu).getAllByRole("link").map((a) => a.textContent)).toEqual([
      ...ADMIN_NAV.flatMap((g) => g.pages.map((p) => p.label)),
      "View dashboard",
      "Your account",
      "Help",
    ]);
    within(menu).getByRole("button", { name: "Sign out" });

    // Escape from inside the menu puts the focus back on its button.
    within(menu).getByRole("link", { name: "Backup" }).focus();
    await user.keyboard("{Escape}");
    expect(bar().queryByRole("navigation")).toBeNull();
    expect(document.activeElement).toBe(bar().getByRole("button", { name: "Menu" }));

    await user.click(bar().getByRole("button", { name: "Menu" }));
    const reopened = bar().getByRole("navigation", { name: "Admin" });
    // jsdom can't follow a link; the menu's own handler still runs.
    reopened.addEventListener("click", (e) => e.preventDefault());
    await user.click(within(reopened).getByRole("link", { name: "Themes" }));
    expect(bar().queryByRole("navigation")).toBeNull();
  });
});
