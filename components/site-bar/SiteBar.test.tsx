import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { configSchema } from "@/lib/schema";
import type { WallBoard } from "../WallScreen";
import type { SiteBarCurrent } from "./SiteBar";
import type { MenuPlace } from "./SiteBarClient";

vi.mock("./SiteBarClient", () => ({ default: ({ boards }: { boards: MenuPlace[] }) => <nav>{boards.map((b) => [b.name, b.note].filter(Boolean).join(": ")).join(", ")}</nav> }));
vi.mock("../WallScreen", () => ({ default: ({ boards }: { boards: WallBoard[] }) => <p>Wall screens: {boards.map((b) => b.name).join(", ")}</p> }));
vi.mock("@/lib/account-prefs", () => ({ dashboardOf: async () => null }));
const { default: SiteBar } = await import("./SiteBar");

const config = configSchema.parse({
  widgets: [{ id: "rules", type: "notes", content: "Be kind." }],
  boards: [
    { id: "home", name: "Home", visibility: "public" },
    { id: "attic", name: "Attic", visibility: "private", layout: { sections: [{ widget: "rules" }] } },
    { id: "new", name: "New", visibility: "private" },
  ],
});
const show = async (current: SiteBarCurrent, { viewer = null, onBoard = false }: { viewer?: unknown; onBoard?: boolean } = {}) => {
  const site = { config, viewer, isAdmin: false, access: { can: new Set(), who: viewer ? "member" : "visitor" } } as unknown as Parameters<typeof SiteBar>[0]["site"];
  return render(await SiteBar({ site, current, here: "/", onBoard }));
};

// #1256: a wall tablet went back to its board from the pages its cards open,
// and stayed for good on one those lead to.
describe("the way back to a wall screen, under the site bar", () => {
  it.each(["status", "weather", "help", "account", null] as const)("is on every page of a signed-out tablet (%s), naming only what a visitor opens", async (current) => {
    await show(current);
    expect(screen.getByText("Wall screens: Home")).toBeTruthy();
  });

  it("isn't there for someone signed in, nor said twice on a board", async () => {
    const signedIn = await show("help", { viewer: { account: { id: "sam", name: "Sam", groups: [] }, isAdmin: false } });
    expect(screen.queryByText(/Wall screens/)).toBeNull();
    signedIn.unmount();
    await show("board:home", { onBoard: true });
    expect(screen.queryByText(/Wall screens/)).toBeNull();
  });
});

// It stood 8px in from the page on a phone's Settings, and wider than it on a
// large screen (#1256).
describe("the bar with the way back", () => {
  const COLUMN = /\b(max-w-\w+)\b.*?\b(px-\d+)\b.*?\b(sm:px-\d+)\b/;
  const columnOf = (classes = "") => COLUMN.exec(classes)?.slice(1);
  const pages = ["app/account/page.tsx", "app/help/page.tsx", "app/help/[topic]/page.tsx", "app/not-found.tsx", "app/status/page.tsx"];
  it.each(pages)("lines up with the page under it (%s)", (page) => {
    const source = readFileSync(page, "utf8");
    const main = /<main id="main-content"[^>]*className="([^"]*)"/.exec(source)?.[1] ?? /<main id="main-content"[^>]*className="([^"]*)"/.exec(readFileSync("components/site-pages/StatusRoutePage.tsx", "utf8"))![1];
    const given = /<SiteBar[^>]*column="([^"]*)"/.exec(source)?.[1] ?? /column = "([^"]*)"/.exec(readFileSync("components/site-bar/SiteBar.tsx", "utf8"))![1];
    expect(columnOf(given)).toEqual(columnOf(main));
  });
});

// #1343: the menu had nothing to tell one from the others by.
describe("the boards in the menu", () => {
  const boards = (isAdmin: boolean) => {
    const site = { config, viewer: { account: { id: "sam", name: "Sam", groups: [] }, isAdmin }, isAdmin, access: { can: new Set(), who: isAdmin ? "admin" : "member" }, signedInAccess: { can: new Set(), who: "member" }, visitorAccess: { can: new Set(), who: "visitor" } } as unknown as Parameters<typeof SiteBar>[0]["site"];
    return SiteBar({ site, current: null, here: "/" }).then((bar) => render(bar).getByRole("navigation").textContent);
  };

  it("are marked for an admin, where one's empty or only admins see it, and for nobody else", async () => {
    expect(await boards(true)).toBe("Home: Empty, Attic: Only admins, New: Empty");
    cleanup();
    expect(await boards(false)).toBe("Home");
  });
});
