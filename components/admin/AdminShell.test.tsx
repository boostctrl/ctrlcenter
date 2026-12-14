import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import { ADMIN_NAV, ADMIN_PAGES } from "@/lib/admin-nav";
import { buildOverview, type Overview, type OverviewFacts } from "@/lib/admin-overview";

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
const { useLeaveGuard } = await import("./AdminContext");
const { useSiteNavigate } = await import("../site-bar/navigate");

// The admin's frame (#584): one sidebar for every page, the same list behind
// a menu button on a narrow screen, and the signed-in account's own links.
const config = configSchema.parse({ settings: { title: "Homelab" } });
const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({
  now: Date.now(),
  checksOn: true,
  apps: [],
  integrations: [],
  accounts: [],
  checklist: [],
  announcements: [],
  timeZone: "UTC",
  ...over,
});
const troubled = buildOverview(
  facts({
    apps: [{ app: { id: "nas", name: "NAS", url: "http://nas.lan" }, status: { up: false, status: null, ms: 0 } }],
    integrations: [{ id: "qb", label: "qBittorrent", error: "Timed out" }],
    checklist: [{ id: "https", level: "warn", title: "HTTPS", detail: "Plain HTTP." }],
  })
);
const frame = (overview?: Overview) => (
  <AdminShell
    initial={{
      overview,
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
    // The Overview first, above the groups (#591).
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(ADMIN_PAGES.map((p) => p.href));
    expect(ADMIN_PAGES[0].href).toBe("/admin");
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
    expect(sidebar().getByRole("link", { name: "My account" }).getAttribute("href")).toBe("/account");
    expect(sidebar().getByRole("link", { name: "Help" }).getAttribute("href")).toBe("/help");
    sidebar().getByRole("button", { name: "Sign out" });
    await user.keyboard("{Escape}");
    expect(sidebar().queryByRole("link", { name: "My account" })).toBeNull();
    expect(document.activeElement).toBe(account);
  });

  it("opens the same list from the menu button on a narrow screen, and closes it on Escape or a choice", async () => {
    const user = userEvent.setup();
    render(frame());
    const button = bar().getByRole("button", { name: "Admin pages" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(bar().queryByRole("navigation")).toBeNull();

    await user.click(button);
    const menu = bar().getByRole("navigation", { name: "Admin" });
    expect(bar().getByRole("button", { name: "Close admin pages" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(menu).getAllByRole("link").map((a) => a.textContent)).toEqual([
      ...ADMIN_PAGES.map((p) => p.label),
      "View dashboard",
      "My account",
      "Help",
    ]);
    within(menu).getByRole("button", { name: "Sign out" });

    // Escape from inside the menu puts the focus back on its button.
    within(menu).getByRole("link", { name: "Backup" }).focus();
    await user.keyboard("{Escape}");
    expect(bar().queryByRole("navigation")).toBeNull();
    expect(document.activeElement).toBe(bar().getByRole("button", { name: "Admin pages" }));

    await user.click(bar().getByRole("button", { name: "Admin pages" }));
    const reopened = bar().getByRole("navigation", { name: "Admin" });
    // jsdom can't follow a link; the menu's own handler still runs.
    reopened.addEventListener("click", (e) => e.preventDefault());
    await user.click(within(reopened).getByRole("link", { name: "Themes" }));
    expect(bar().queryByRole("navigation")).toBeNull();
  });

  // #794: a page followed from the list left the keyboard on its link, so
  // the next Tab went on down the list.
  it("takes the keyboard to the page's heading once a page followed from the list is up", async () => {
    const user = userEvent.setup();
    const view = render(frame());
    const nav = sidebar().getByRole("navigation", { name: "Admin" });
    // jsdom can't follow a link; the list's own handler still runs.
    nav.addEventListener("click", (e) => e.preventDefault());
    const themes = within(nav).getByRole("link", { name: "Themes" });
    await user.click(themes);
    expect(document.activeElement).toBe(themes);
    pathname = "/admin/themes";
    view.rerender(frame());
    const heading = screen.getByRole("heading", { level: 1, name: "Page" });
    expect(document.activeElement).toBe(heading);
    expect(heading.tabIndex).toBe(-1);
    // The page already open: there too.
    await user.click(within(nav).getByRole("link", { name: "Themes" }));
    await waitFor(() => expect(document.activeElement).toBe(heading));
    // A move by any other way leaves the keyboard be.
    sidebar().getByRole("link", { name: "Backup" }).focus();
    pathname = "/admin/backup";
    view.rerender(frame());
    expect(document.activeElement).toBe(sidebar().getByRole("link", { name: "Backup" }));
    // So does a page opened in a new tab, though this one reaches it later.
    await user.keyboard("{Control>}");
    await user.click(within(nav).getByRole("link", { name: "Apps" }));
    await user.keyboard("{/Control}");
    const apps = within(nav).getByRole("link", { name: "Apps" });
    pathname = "/admin/apps";
    view.rerender(frame());
    expect(document.activeElement).toBe(apps);
  });

  // On a narrow screen the menu gives the keyboard back to its button as it
  // closes, which took it from the page already open.
  it("takes the keyboard to the heading of the page already open from the narrow screen's menu", async () => {
    const user = userEvent.setup();
    render(frame());
    await user.click(bar().getByRole("button", { name: "Admin pages" }));
    const menu = bar().getByRole("navigation", { name: "Admin" });
    menu.addEventListener("click", (e) => e.preventDefault());
    await user.click(within(menu).getByRole("link", { name: "Apps" }));
    expect(bar().queryByRole("navigation")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Page" })));
  });

  // #940: the list on a phone took no focus, and stayed open under the
  // bottom bar's Menu sheet.
  it("takes the focus into the narrow screen's list, and closes it at a press outside", async () => {
    const user = userEvent.setup();
    render(
      <>
        {frame()}
        <button type="button">Menu</button>
      </>
    );
    await user.click(bar().getByRole("button", { name: "Admin pages" }));
    const menu = bar().getByRole("navigation", { name: "Admin" });
    expect(menu.contains(document.activeElement)).toBe(true);
    // A press inside it leaves it open; one outside, the bottom bar's Menu
    // among them, closes it.
    fireEvent.pointerDown(within(menu).getAllByRole("link")[0]);
    expect(bar().queryByRole("navigation")).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Menu" }));
    expect(bar().queryByRole("navigation")).toBeNull();
  });

  it("marks the Overview only at /admin itself", () => {
    pathname = "/admin";
    render(frame());
    const current = sidebar()
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Overview"]);
  });

  describe("the counts beside the pages (#591)", () => {
    it("shows what the Overview lists, on the pages it is about", () => {
      render(frame(troubled));
      const badge = (name: RegExp) => sidebar().getByRole("link", { name }).querySelector("[data-nav-badge]")?.textContent;
      expect(badge(/^Overview/)).toBe("3 to look at");
      expect(badge(/^Monitors/)).toBe("1 down");
      expect(badge(/^Integrations/)).toBe("1 error");
      expect(badge(/^Security/)).toBe("1 to look at");
      expect(sidebar().getByRole("link", { name: "Apps" }).querySelector("[data-nav-badge]")).toBeNull();
    });

    it("shows none when all is clear, and reads them itself when the layout gave it none", async () => {
      const fetched = vi.fn(async (url: RequestInfo | URL) => (String(url) === "/api/overview" ? Response.json(troubled) : Response.json({ ok: true })));
      vi.stubGlobal("fetch", fetched);
      const view = render(frame(buildOverview(facts())));
      expect(document.querySelector("[data-nav-badge]")).toBeNull();
      // Seeded by the layout: nothing is fetched on arrival.
      expect(fetched.mock.calls.filter(([u]) => String(u) === "/api/overview")).toHaveLength(0);
      view.unmount();

      render(frame());
      await waitFor(() => expect(sidebar().getByRole("link", { name: /^Monitors/ }).textContent).toContain("1 down"));
    });

    it("keeps the last reading when an answer isn't one", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Unauthorized" }, { status: 401 })));
      render(frame(troubled));
      // A move between pages re-reads; the sign-in answer changes nothing.
      pathname = "/admin/themes";
      await act(async () => {});
      expect(sidebar().getByRole("link", { name: /^Monitors/ }).textContent).toContain("1 down");
    });
  });

  describe("jump to a setting (#591)", () => {
    const field = () => sidebar().getByRole("combobox", { name: "Jump to a page or setting" });

    it("swaps the pages for what it finds, and goes there on Enter", async () => {
      const user = userEvent.setup();
      render(frame());
      const clicked: string[] = [];
      sidebar()
        .getByRole("navigation", { name: "Admin" })
        .addEventListener("click", (e) => {
          const a = (e.target as HTMLElement).closest("a");
          if (a) clicked.push(a.getAttribute("href") ?? "");
          e.preventDefault();
        });
      expect(field().getAttribute("aria-expanded")).toBe("false");

      await user.type(field(), "time");
      expect(field().getAttribute("aria-expanded")).toBe("true");
      const list = sidebar().getByRole("listbox", { name: "Pages and settings" });
      const options = within(list).getAllByRole("option");
      expect(options[0].textContent).toBe("Default time zoneGeneral");
      expect(options[0].getAttribute("aria-selected")).toBe("true");
      expect(field().getAttribute("aria-activedescendant")).toBe(options[0].id);
      // The pages give way while there is something typed.
      expect(sidebar().queryByRole("link", { name: "Backup" })).toBeNull();

      // The arrow keys choose another; Enter follows it and puts the pages back.
      await user.keyboard("{ArrowDown}");
      expect(within(list).getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
      await user.keyboard("{ArrowUp}{Enter}");
      expect(clicked).toEqual(["/admin/general"]);
      expect((field() as HTMLInputElement).value).toBe("");
      sidebar().getByRole("link", { name: "Backup" });
    });

    it("says so when nothing matches, and Escape clears what was typed", async () => {
      const user = userEvent.setup();
      render(frame());
      await user.type(field(), "zzzz");
      expect(sidebar().getByRole("status").textContent).toBe("No page or setting by that name.");
      expect(sidebar().queryAllByRole("option")).toHaveLength(0);
      await user.keyboard("{Escape}");
      expect((field() as HTMLInputElement).value).toBe("");
      sidebar().getByRole("link", { name: "Backup" });
    });

    // #875: "sonarr" listed Inbound webhooks with no reason, and a long
    // list left out what didn't fit without a word.
    it("says why a page was found, and how many more matched than it lists", async () => {
      const user = userEvent.setup();
      render(frame());
      await user.type(field(), "sonarr");
      const webhooks = within(sidebar().getByRole("listbox")).getByRole("option", { name: /^Inbound webhooks/ });
      expect(webhooks.textContent).toContain("Events pushed in by Sonarr");
      await user.clear(field());
      await user.type(field(), "a");
      expect(sidebar().getAllByRole("option")).toHaveLength(8);
      expect(sidebar().getByRole("status").textContent).toMatch(/^\d+ more\. Type more to narrow it down\.$/);
    });

    it("takes the keyboard on /, but not from a field being typed in", async () => {
      const user = userEvent.setup();
      render(
        <>
          {frame()}
          <input aria-label="Elsewhere" />
        </>
      );
      // jsdom lays nothing out, so the sidebar's field reads as hidden and
      // the menu's takes the key, as on a narrow screen.
      await user.keyboard("/");
      const menu = bar().getByRole("navigation", { name: "Admin" });
      await waitFor(() => expect(document.activeElement).toBe(within(menu).getByRole("combobox")));
      expect((document.activeElement as HTMLInputElement).value).toBe("");

      // The first Escape belongs to the field's text, the next closes the menu.
      await user.keyboard("pa{Escape}");
      expect(bar().queryByRole("navigation")).not.toBeNull();
      await user.keyboard("{Escape}");
      expect(bar().queryByRole("navigation")).toBeNull();

      const other = screen.getByRole("textbox", { name: "Elsewhere" });
      await user.click(other);
      await user.keyboard("a/b");
      expect((other as HTMLInputElement).value).toBe("a/b");
      expect(bar().queryByRole("navigation")).toBeNull();
    });
  });
});

describe("AdminShell under the site bar (#669)", () => {
  // Stands in for the site bar: what its search asks of the frame when it
  // goes somewhere in this tab.
  let asked: boolean[];
  function Probe() {
    const navigate = useSiteNavigate();
    return (
      <div data-probe>
        <button type="button" onClick={() => asked.push(navigate ? navigate("/admin/general", "settings-card-site") : true)}>
          Go
        </button>
      </div>
    );
  }
  // A page with an in-place editor that holds the way out.
  function Holding() {
    useLeaveGuard(() => false);
    return <h1>Page</h1>;
  }
  const inSite = (siteSearch: boolean, page = <h1>Page</h1>) => (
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
      siteBar={<Probe />}
      siteSearch={siteSearch}
    >
      {page}
    </AdminShell>
  );
  beforeEach(() => {
    asked = [];
  });

  it("leaves the sidebar the pages alone: the site bar has the search, the dashboard and the account", async () => {
    const user = userEvent.setup();
    render(inSite(true));
    const nav = sidebar().getByRole("navigation", { name: "Admin" });
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(ADMIN_PAGES.map((p) => p.href));
    expect(sidebar().queryByRole("combobox")).toBeNull();
    expect(sidebar().queryByRole("link", { name: "View dashboard" })).toBeNull();
    expect(sidebar().queryByRole("button", { name: /Sam Okafor/ })).toBeNull();
    // "/" is the site bar's search's now.
    await user.keyboard("/");
    expect(document.activeElement).toBe(document.body);
    // The narrow screen's menu has the pages alone too.
    await user.click(screen.getByRole("button", { name: "Admin pages" }));
    // No second banner under the site bar.
    expect(screen.queryByRole("banner")).toBeNull();
    const menu = within(document.querySelector<HTMLElement>("[data-admin-bar]")!).getByRole("navigation", { name: "Admin" });
    expect(within(menu).queryByRole("combobox")).toBeNull();
    expect(within(menu).queryByRole("link", { name: "View dashboard" })).toBeNull();
  });

  // #960: the Overview's "Open checklist" opened Security at its top, an old
  // copy's row some 1,100px down a phone's page.
  it("lands on the checklist row the address names, once the page has read it in", async () => {
    pathname = "/admin/security";
    window.history.replaceState(null, "", "/admin/security#checklist-row-copy-config-yaml-bak");
    const shown = vi.fn();
    Element.prototype.scrollIntoView = shown;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    function Later() {
      const [on, setOn] = useState(false);
      useEffect(() => {
        const t = setTimeout(() => setOn(true), 50);
        return () => clearTimeout(t);
      }, []);
      return on ? <ul><li id="checklist-row-copy-config-yaml-bak">config.yaml.bak</li></ul> : null;
    }
    try {
      render(
        <AdminShell
          initial={{ apps: [], bookmarks: [], settings: config.settings, widgets: config.widgets, boards: config.boards, groups: [], integrations: [], themes: [], twoFactorEnabled: false }}
          account={{ id: "sam", name: "Sam Okafor" }}
        >
          <Later />
        </AdminShell>
      );
      await waitFor(() => expect(document.activeElement?.id).toBe("checklist-row-copy-config-yaml-bak"));
      expect(shown).toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, "", "/");
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  // Counted in frames, the wait ran out in 1.5 s on a 120 Hz screen, before
  // the checklist had come.
  it("waits for the row by the clock, not by frames drawn", async () => {
    pathname = "/admin/security";
    window.history.replaceState(null, "", "/admin/security#checklist-row-copies");
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    // A fast screen's frames: some 200 of them before the row comes.
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 2));
    function Later() {
      const [on, setOn] = useState(false);
      useEffect(() => {
        const t = setTimeout(() => setOn(true), 600);
        return () => clearTimeout(t);
      }, []);
      return on ? <ul><li id="checklist-row-copies">Old copies</li></ul> : null;
    }
    try {
      render(
        <AdminShell
          initial={{ apps: [], bookmarks: [], settings: config.settings, widgets: config.widgets, boards: config.boards, groups: [], integrations: [], themes: [], twoFactorEnabled: false }}
          account={{ id: "sam", name: "Sam Okafor" }}
        >
          <Later />
        </AdminShell>
      );
      await waitFor(() => expect(document.activeElement?.id).toBe("checklist-row-copies"), { timeout: 3000 });
    } finally {
      window.history.replaceState(null, "", "/");
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  // decodeURIComponent threw on it, and the admin was an error page.
  it("leaves an address whose # part can't be decoded alone", () => {
    pathname = "/admin/apps";
    window.history.replaceState(null, "", "/admin/apps#50%");
    try {
      render(
        <AdminShell
          initial={{ apps: [], bookmarks: [], settings: config.settings, widgets: config.widgets, boards: config.boards, groups: [], integrations: [], themes: [], twoFactorEnabled: false }}
          account={{ id: "sam", name: "Sam Okafor" }}
        >
          <p>Apps</p>
        </AdminShell>
      );
      screen.getByText("Apps", { selector: "p" });
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("keeps Jump to a setting when the site bar shows no search field", () => {
    render(inSite(false));
    sidebar().getByRole("combobox", { name: "Jump to a page or setting" });
  });

  it("lets the site search go, unless an open editor holds the way out", async () => {
    const user = userEvent.setup();
    const { unmount } = render(inSite(true));
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(asked).toEqual([true]);
    unmount();
    render(inSite(true, <Holding />));
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(asked).toEqual([true, false]);
  });
});
