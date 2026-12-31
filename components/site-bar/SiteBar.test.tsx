import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { configSchema } from "@/lib/schema";
import SitePage, { PAGE_COLUMN } from "../kit/SitePage";
import type { WallBoard } from "../WallScreen";
import type { SiteBarCurrent } from "./SiteBar";
import type { MenuPlace } from "./SiteBarClient";
import type { SearchIndex } from "@/lib/site-search";

const sent = vi.fn();
vi.mock("./SiteBarClient", () => ({ default: ({ boards, index }: { boards: MenuPlace[]; index: SearchIndex }) => (sent(index), <nav>{boards.map((b) => [b.name, b.note].filter(Boolean).join(": ")).join(", ")}</nav>) }));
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
  it("lines up with the page under it", async () => {
    await show("account");
    const bar = screen.getByText(/Wall screens/).parentElement!;
    const { container } = render(<SitePage>{null}</SitePage>);
    for (const c of PAGE_COLUMN.split(" ")) {
      expect(bar.className.split(" ")).toContain(c);
      expect(container.querySelector("main")!.className.split(" ")).toContain(c);
    }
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

describe("the announcements the search is given", () => {
  const notices = [
    { id: "on", title: "The wifi is slow", body: "x".repeat(900) },
    { id: "soon", title: "Power off on Saturday", startsAt: "2126-01-02T09:00:00Z" },
    { id: "over", title: "Done with", startsAt: "2020-01-02T09:00:00Z", endsAt: "2020-01-02T10:00:00Z" },
    { id: "blank", body: "No title to list it by." },
  ];
  const given = async (settings: object) => {
    sent.mockClear();
    const site = { config: configSchema.parse({ settings: { statusAnnouncements: notices, ...settings } }), viewer: null, isAdmin: false, access: { can: new Set(["status"]), who: "visitor" } } as unknown as Parameters<typeof SiteBar>[0]["site"];
    render(await SiteBar({ site, current: "help", here: "/help" }));
    return (sent.mock.lastCall![0] as SearchIndex).notices!;
  };

  it("are those on now or to come, the start of a long one", async () => {
    const got = await given({ statusChecks: true });
    expect(got.map((n) => n.id)).toEqual(["on", "soon"]);
    expect(got[0].body).toHaveLength(300);
  });

  it("are none where there's no Status page to open", async () => {
    expect(await given({ statusChecks: false })).toEqual([]);
  });
});
