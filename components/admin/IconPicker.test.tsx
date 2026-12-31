import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import IconPicker, { uploadedIconLabel, uploadedIconLabels } from "./IconPicker";
import type { IconList } from "@/lib/icons";

vi.mock("@/components/PrefsProvider", () => ({ useLookPrefs: () => ({ surfaceIsLight: false }) }));
// The icon set's list, from jsDelivr: as a test asks.
const first = (names: string[]): IconList[] => [{ id: "dashboard-icons", names }];
const LIST = async () => first(["plex", "radarr", "sonarr"]);
const iconList = vi.hoisted(() => ({ load: null as null | (() => Promise<IconList[]>) }));
vi.mock("@/lib/icons", async (real) => ({ ...(await real<typeof import("@/lib/icons")>()), fetchIconLists: () => (iconList.load ?? LIST)() }));

// jsdom has no decode(): each image loads.
beforeEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => Promise.resolve(), configurable: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/icons"
        ? Response.json([
            { name: "wide-a5565051.png", url: "/api/icons/wide-a5565051.png" },
            { name: "logo-0f1e2d3c.svg", url: "/api/icons/logo-0f1e2d3c.svg" },
          ])
        : Response.json({})
    )
  );
});
afterEach(() => {
  iconList.load = null;
  cleanup();
  delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
  vi.unstubAllGlobals();
});

// #913: "Your icons" named each by the server's file name, cut to
// "wide-a556505…", so two couldn't be told apart.
describe("an uploaded icon's name", () => {
  it("is the name it was uploaded with", () => {
    expect(uploadedIconLabel("wide-a5565051.png")).toBe("wide.png");
    expect(uploadedIconLabel("my-logo-0f1e2d3c.svg")).toBe("my-logo.svg");
  });
  it("keeps a name the server didn't make", () => {
    expect(uploadedIconLabel("flame-icon.png")).toBe("flame-icon.png");
  });

  // The same file uploaded twice made two tiles, and two Delete buttons,
  // named alike.
  it("numbers a name uploaded more than once", () => {
    expect(uploadedIconLabels(["logo-0f1e2d3c.svg", "wide-11111111.png", "wide-22222222.png"])).toEqual({
      "logo-0f1e2d3c.svg": "logo.svg",
      "wide-11111111.png": "wide.png",
      "wide-22222222.png": "wide.png (2)",
    });
  });

  it("names each tile, and its Delete, so", async () => {
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    const tile = await screen.findByTitle("wide-a5565051.png");
    expect(tile.textContent).toBe("wide.png");
    // Shown without a hover, and a 44px target on a phone (#1074).
    const del = screen.getByRole("button", { name: "Delete logo.svg" });
    expect(del.className).not.toMatch(/opacity-0/);
    expect(del.className).toContain("h-11");
    // Each tile's image is drawn on a square, whatever its shape (#913).
    expect(tile.querySelector("img")?.getAttribute("class")).toContain("size-7");
  });

  // #962: the set has no CtrlCenter, so its own card kept a letter.
  it("offers CtrlCenter's own logo, found by its name", async () => {
    const picked: string[] = [];
    render(<IconPicker onPick={(v) => picked.push(v)} onClose={() => {}} />);
    await screen.findByTitle("plex");
    const search = screen.getByRole("textbox");
    const user = (await import("@testing-library/user-event")).default.setup();
    await user.type(search, "ctrl");
    await user.click(screen.getByTitle("CtrlCenter"));
    expect(picked).toEqual(["/icon.svg"]);
  });
});

// #962's review: any letters of "dashboard" or "control" found it, and so
// did any query holding "dashboard", such as a pasted address.
describe("CtrlCenter's own logo in the icon picker", () => {
  it("is found by the start of one of its words, three letters or more", async () => {
    const user = userEvent.setup();
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    await screen.findByTitle("plex");
    const search = screen.getByRole("textbox");
    const shown = async (q: string) => {
      await user.clear(search);
      await user.type(search, q);
      return screen.queryByTitle("CtrlCenter") !== null;
    };
    expect(await shown("ctr")).toBe(true);
    expect(await shown("Dash")).toBe(true);
    expect(await shown("Ctrl Center")).toBe(true);
    expect(await shown("cont")).toBe(true);
    expect(await shown("a")).toBe(false);
    expect(await shown("ar")).toBe(false);
    expect(await shown("board")).toBe(false);
    expect(await shown("dashboards")).toBe(false);
  });

  // /icon.svg is served with the app, but the tile waited for jsDelivr's
  // list, which an install offline never gets.
  it("is offered while the icon set's list loads, and when it can't be had", async () => {
    iconList.load = () => new Promise(() => {});
    const { unmount } = render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    screen.getByText("Loading the icons…");
    expect(within(screen.getByRole("group", { name: "Icon library" })).getByTitle("CtrlCenter")).toBeTruthy();
    unmount();

    iconList.load = async () => {
      throw new Error("offline");
    };
    const picked: string[] = [];
    const user = userEvent.setup();
    render(<IconPicker onPick={(v) => picked.push(v)} onClose={() => {}} />);
    await screen.findByText(/^Couldn.t load the icon list/);
    await user.type(screen.getByRole("textbox"), "ctrl");
    await user.click(screen.getByTitle("CtrlCenter"));
    expect(picked).toEqual(["/icon.svg"]);
  });

  // #1401: found alone, it had "Showing 0 of 0" under it.
  it("is counted with the library's while it's shown", async () => {
    iconList.load = async () => first(["ctrl-alt", "plex", "radarr"]);
    const user = userEvent.setup();
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    await screen.findByTitle("plex");
    const count = () => screen.queryByText(/^Showing/)?.textContent;
    expect(count()).toBe("Showing 4 of 4.");
    const box = screen.getByRole("textbox");
    await user.type(box, "ctrlcenter");
    expect(count()).toBe("Showing 1 of 1.");
    await user.clear(box);
    await user.type(box, "ctrl");
    expect(count()).toBe("Showing 2 of 2.");
    await user.clear(box);
    await user.type(box, "ple");
    expect(count()).toBe("Showing 1 of 1.");
    // Only one of your own: nothing of the library's to count.
    await user.clear(box);
    await user.type(box, "wide");
    screen.getByTitle("wide-a5565051.png");
    expect(count()).toBeUndefined();
  });

  it("isn't offered for an image address, though it holds one of its words", async () => {
    const user = userEvent.setup();
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    await screen.findByTitle("plex");
    await user.type(screen.getByRole("textbox"), "https://cdn.example.com/dashboard-icons/svg/plex.svg");
    screen.getByRole("button", { name: "Use this image address" });
    expect(screen.queryByTitle("CtrlCenter")).toBeNull();
  });
});

// #795: each of up to 120 icons was a Tab stop of its own.
describe("the icon picker's results", () => {
  it("are one Tab stop a grid, with the arrows inside it", async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(<IconPicker onPick={onPick} onClose={() => {}} />);
    // Once the list is in: CtrlCenter's own is there before.
    await screen.findByTitle("plex");
    const library = screen.getByRole("group", { name: "Dashboard Icons" });
    // CtrlCenter's own logo first (#962), then the library's.
    const icons = within(library).getAllByRole("button");
    expect(icons.map((b) => b.title)).toEqual(["CtrlCenter", "plex", "radarr", "sonarr"]);
    expect(icons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    const mine = screen.getByRole("group", { name: "Your icons" });
    // An uploaded icon's Delete is in its grid too.
    expect(within(mine).getAllByRole("button").filter((b) => b.tabIndex === 0)).toHaveLength(1);
    // From the search, Tab reaches each grid once.
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /^Search icons/ }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTitle("wide-a5565051.png"));
    await user.tab();
    expect(document.activeElement).toBe(icons[0]);
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(icons[3]);
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith("sonarr");
  });
});

// #1418: a printer or a router has no logo, so a search looks in more sets.
describe("the other icon sets", () => {
  const LISTS: IconList[] = [
    { id: "dashboard-icons", names: ["plex", "printer-app", "zwave-printer"] },
    { id: "selfhst", names: ["plex", "blueprinter"] },
    { id: "mdi", names: ["3d-printer", "printer", ...Array.from({ length: 60 }, (_, i) => `printer-${i}`)] },
  ];

  it("are looked in by a search, each under its name with whose it is", async () => {
    iconList.load = async () => LISTS;
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(<IconPicker onPick={onPick} onClose={() => {}} />);
    await screen.findByTitle("plex");
    // Only the first to browse, with a word on the rest.
    expect(screen.queryByRole("group", { name: "Material Design Icons" })).toBeNull();
    screen.getByText("A search also finds icons in selfh.st/icons and Material Design Icons.");
    await user.type(screen.getByRole("textbox"), "printer");
    const titles = (set: string) => within(screen.getByRole("group", { name: set })).getAllByRole("button").map((b) => b.title);
    expect(titles("Dashboard Icons")).toEqual(["printer-app", "zwave-printer"]);
    expect(titles("selfh.st/icons")).toEqual(["sh-blueprinter"]);
    expect(titles("Material Design Icons").slice(0, 3)).toEqual(["mdi-printer", "mdi-printer-0", "mdi-printer-1"]);
    screen.getByText("Showing 48 of 62. Type more of a name to narrow it down.");
    expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe("https://creativecommons.org/licenses/by/4.0/");
    await user.click(screen.getByTitle("mdi-printer"));
    expect(onPick).toHaveBeenCalledWith("mdi-printer");
  });

  // A dozen printers were all "printer-3d-noz…", and a phone has no pointer to
  // read the rest by.
  it("have their whole name under them", async () => {
    iconList.load = async () => [...first(["plex"]), { id: "mdi", names: ["printer-3d-nozzle", "printer-3d-nozzle-alert-outline"] }];
    const user = userEvent.setup();
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    await screen.findByTitle("plex");
    await user.type(screen.getByRole("textbox"), "3d printer");
    const label = within(screen.getByTitle("mdi-printer-3d-nozzle-alert-outline")).getByText("printer-3d-nozzle-alert-outline");
    expect(label.className).not.toMatch(/truncate|line-clamp|overflow-hidden/);
  });
});

// An uploaded icon's Delete sits a little lower in its tile than the icon:
// Up from an icon took it for the nearer row and landed on the Delete above.
describe("your icons' grid", () => {
  it("goes up and down from icon to icon, and Delete to Delete", async () => {
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url) === "/api/icons"
        ? Response.json(["a", "b", "c", "d"].map((n) => ({ name: `${n}-0f1e2d3c.png`, url: `/api/icons/${n}-0f1e2d3c.png` })))
        : Response.json({})
    );
    const user = userEvent.setup();
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    const mine = await screen.findByRole("group", { name: "Your icons" });
    await within(mine).findByTitle("d-0f1e2d3c.png");
    const box = (el: HTMLElement, left: number, top: number, width: number, height: number) => {
      el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} });
    };
    // Two across: a b over c d, each tile 100 by 80, its Delete 4px down
    // in its corner.
    const icons = ["a", "b", "c", "d"].map((n) => within(mine).getByTitle(`${n}-0f1e2d3c.png`));
    const deletes = ["a", "b", "c", "d"].map((n) => within(mine).getByRole("button", { name: `Delete ${n}.png` }));
    icons.forEach((icon, i) => {
      const left = (i % 2) * 110;
      const top = Math.floor(i / 2) * 90;
      box(icon, left, top, 100, 80);
      box(deletes[i], left + 76, top + 4, 20, 20);
    });
    icons[3].focus();
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(icons[1]);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(icons[3]);
    deletes[3].focus();
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(deletes[1]);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(deletes[3]);
  });
});
