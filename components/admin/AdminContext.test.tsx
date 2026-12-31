import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ResolvedSets } from "@/lib/permissions";
import type { SecurityPageData } from "@/lib/security-page";
import { configSchema, integrationSchema, type AppItem, type Integration } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false, defaultFontFor: () => "jakarta", defaultHeadingFontFor: () => null, defaultTypographyFor: () => null, ownFontFor: () => "jakarta", ownHeadingFontFor: () => null, ownTypographyFor: () => null, ownDensityFor: () => "comfortable", ownIconsFor: () => null }),
}));
// The logo decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({ default: () => null }));
// The frame reads the address for its sidebar; Security's Sessions card
// holds a router (to sign out).
const router = vi.hoisted(() => ({ push: () => {}, refresh: vi.fn(), replace: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => router,
  usePathname: () => "/admin/apps",
}));

const { default: AdminShell } = await import("./AdminShell");
const { useAdmin, useFollow, useLeaveGuard } = await import("./AdminContext");
const { useStoredSiteBar } = await import("../site-bar/stored");
const { default: AppsPage } = await import("./pages/AppsPage");
const { default: BookmarksPage } = await import("./pages/BookmarksPage");
const { default: GeneralPage } = await import("./pages/GeneralPage");
const { default: ThemesPage } = await import("./pages/ThemesPage");
const { default: SecurityPage } = await import("./pages/SecurityPage");
const { default: IntegrationsPage } = await import("./pages/IntegrationsPage");
const { default: LookPage } = await import("./pages/LookPage");
const { default: SignInPage } = await import("./pages/SignInPage");
const { default: BackupPage } = await import("./pages/BackupPage");

// What the admin's pages share (#584). The frame stays mounted while the
// page under it changes, as a layout does, so a test moves between pages by
// rendering the frame again around another page.
const config = configSchema.parse({});
const saved: AppItem = configSchema.parse({ apps: [{ id: "a1", name: "Jellyfin", url: "http://jf.lan" }] }).apps[0];
const qb = (patch: Partial<Integration> = {}) =>
  integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", username: "u", password: "p", ...patch });

function admin({ twoFactorEnabled = false, siteBar = undefined as ReactNode, integrations = [] as Integration[], me = undefined as { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean } | undefined, permissions = undefined as ResolvedSets | undefined } = {}) {
  const frame = (page: ReactNode) => (
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations,
        themes: [],
        twoFactorEnabled,
        me,
        permissions,
      }}
      account={{ id: "admin", name: "Admin" }}
      siteBar={siteBar}
    >
      {page}
    </AdminShell>
  );
  return {
    open(page: ReactNode) {
      const view = render(frame(page));
      return { go: (next: ReactNode) => view.rerender(frame(next)), unmount: () => view.unmount() };
    },
  };
}

// The bodies PUT to an address, oldest first.
let puts: Record<string, unknown[]>;
const actionsSwitch = () =>
  screen.getByRole<HTMLInputElement>("switch", { name: "Allow actions from the dashboard" });
// The integration's editor on the Integrations page, at one of its sections.
async function configure(user: ReturnType<typeof userEvent.setup>, name: string, section: RegExp) {
  await user.click(screen.getByRole("button", { name: `Configure ${name}` }));
  const editor = screen.getByRole("region", { name: `Configure ${name}` });
  await user.click(within(editor).getByRole("tab", { name: section }));
  return editor;
}

beforeEach(() => {
  puts = {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") (puts[url] ??= []).push(JSON.parse(String(init.body)));
      if (url === "/api/apps" && init?.method === "POST") return Response.json(saved);
      if (url === "/api/security") return Response.json({ rows: [] });
      if (url === "/api/security/events") return Response.json({ events: [] });
      if (url === "/api/sessions") return Response.json({ sessions: [], idleHours: 12 });
      if (url === "/api/passkeys") return Response.json({ host: "localhost", origin: "http://localhost", passkeys: [] });
      if (url === "/api/2fa/setup") return Response.json({ secret: "JBSWY3DPEHPK3PXP", qr: "data:image/png;base64," });
      if (url === "/api/2fa/activate") return Response.json({ ok: true, recoveryCodes: ["aaaa-bbbb"] });
      if (url === "/api/2fa/disable") return Response.json({ ok: true });
      if (url === "/api/icons") return Response.json([]);
      // Sign-in methods' cards, before their settings are read.
      if (url.startsWith("/api/sign-in")) return new Response(null, { status: 503 });
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("what the admin pages share (#317, #584)", () => {
  it("still lists an app added on Apps after a look at another page", async () => {
    const user = userEvent.setup();
    const view = admin().open(<AppsPage />);
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = screen.getByRole("region", { name: "New app" });
    await user.type(within(editor).getByLabelText("Name"), "Jellyfin");
    await user.type(within(editor).getByLabelText(/^URL/), "http://jf.lan");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    await screen.findByText("Application added");
    view.go(<BookmarksPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Bookmarks" })).toBeDefined();
    view.go(<AppsPage />);
    expect(within(screen.getByRole("main")).getAllByText("Jellyfin").length).toBeGreaterThan(0);
  });

  it("saves a settings edit though its page was left at once, and shows it on the way back", async () => {
    const user = userEvent.setup();
    const view = admin().open(<GeneralPage />);
    const title = screen.getByLabelText("Page title");
    // Saved as it's typed: kept once saved, so a load of the page to show
    // another device's change loses nothing (whenFree.ts).
    const kept = () => title.closest("[data-text-kept]")?.getAttribute("data-text-kept");
    expect(kept()).toBe("true");
    await user.clear(title);
    await user.type(title, "Homelab");
    expect(kept()).toBe("false");
    view.go(<AppsPage />);
    // The frame shows the title as edited, and the save still goes out.
    expect(screen.getAllByText("Homelab").length).toBeGreaterThan(0);
    await waitFor(() => expect(puts["/api/settings"]?.at(-1)).toMatchObject({ title: "Homelab" }), { timeout: 2000 });
    view.go(<GeneralPage />);
    expect(screen.getByLabelText<HTMLInputElement>("Page title").value).toBe("Homelab");
  });

  // The review of #937: Next puts back the copy the layout first read.
  it("reads what's stored again on the way Back into Admin, and holds the page until it has", () => {
    router.refresh.mockClear();
    const read = (title: string) => ({
      apps: [],
      bookmarks: [],
      settings: { ...config.settings, title },
      widgets: config.widgets,
      boards: config.boards,
      groups: [],
      integrations: [],
      themes: [],
      twoFactorEnabled: false,
    });
    const frame = (initial: ReturnType<typeof read>) => (
      <AdminShell initial={initial} account={{ id: "admin", name: "Admin" }}>
        <GeneralPage />
      </AdminShell>
    );
    const title = () => screen.getByLabelText<HTMLInputElement>("Page title").value;
    const held = () => document.getElementById("main-content")!.hasAttribute("inert");
    const first = read("Home");
    const view = render(frame(first));
    expect([title(), held(), router.refresh.mock.calls.length]).toEqual(["Home", false, 0]);
    view.unmount();
    const back = render(frame(first));
    expect([title(), held(), router.refresh.mock.calls.length]).toEqual(["Home", true, 1]);
    back.rerender(frame(read("Homelab")));
    expect([title(), held(), router.refresh.mock.calls.length]).toEqual(["Homelab", false, 1]);
    // Read again while it's open, the page keeps what's being edited there.
    back.rerender(frame(read("Elsewhere")));
    expect(title()).toBe("Homelab");
  });

  it("saves a theme edited just before the Themes page was left", async () => {
    const user = userEvent.setup();
    const view = admin().open(<ThemesPage />);
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.type(within(screen.getByRole("region", { name: "Edit Mariana" })).getByLabelText("Name"), " Deep");
    view.go(<AppsPage />);
    await waitFor(() => expect(puts["/api/themes"]).toHaveLength(1), { timeout: 2000 });
    expect((puts["/api/themes"][0] as { upsert: { name?: string }[] }).upsert.some((e) => e.name === "Mariana Deep")).toBe(true);
  });
});

// Whether two-factor authentication is on (#384) is read from the server
// when the frame loads. It is changed on the account page (#578), outside
// the frame, so the frame holds no control for it: Integrations reads it,
// and Security points to the account page.
// The review of #1183: the boards list went on saying who got a card before.
describe("the permission sets the admin pages go by", () => {
  it("follow the Media page's own setting, and what Accounts & groups last read", async () => {
    const user = userEvent.setup();
    const base = { everyone: ["counts" as const], members: ["counts" as const] };
    const Sets = () => {
      const { permissions, readPermissions, draft } = useAdmin();
      const who = (to: "everyone" | "members") => () => draft.setSettings((s) => ({ ...s, media: { ...s.media, who: to } }));
      return (
        <>
          <output>{JSON.stringify(permissions)}</output>
          <button onClick={who("everyone")}>everyone</button>
          <button onClick={who("members")}>members</button>
          <button onClick={() => readPermissions({ ...base, groups: {} })}>ops removed</button>
        </>
      );
    };
    admin({ permissions: { ...base, groups: { ops: ["counts", "playing"] } } }).open(<Sets />);
    const sets = () => JSON.parse(document.querySelector("output")!.textContent!);
    await user.click(screen.getByRole("button", { name: "everyone" }));
    expect(sets()).toEqual({ everyone: ["counts", "mediaPage"], members: ["counts", "mediaPage"], groups: { ops: ["counts", "playing"] } });
    // Back to Members, who have it then, as the server gives it them.
    await user.click(screen.getByRole("button", { name: "members" }));
    expect(sets()).toMatchObject({ everyone: ["counts"], members: ["counts", "mediaPage"] });
    await user.click(screen.getByRole("button", { name: "ops removed" }));
    expect(sets()).toEqual({ ...base, groups: {} });
  });
});

describe("two-factor authentication and the admin (#384, #578)", () => {
  it("unlocks the actions opt-in on Integrations when it is on", async () => {
    const user = userEvent.setup();
    admin({ twoFactorEnabled: true, integrations: [qb()] }).open(<IntegrationsPage snapshot={[]} />);
    await configure(user, "qBittorrent", /^Page and tile/);
    expect(actionsSwitch().disabled).toBe(false);
    expect(screen.queryByText(/Needs two-factor authentication/)).toBeNull();
  });

  it("keeps it locked while it is off, and says where to turn it on", async () => {
    const user = userEvent.setup();
    admin({ integrations: [qb()] }).open(<IntegrationsPage snapshot={[]} />);
    await configure(user, "qBittorrent", /^Page and tile/);
    expect(actionsSwitch().disabled).toBe(true);
    expect(actionsSwitch().checked).toBe(false);
    // #704: it named "your account page"; the page is My account.
    // #698: and the page is a link.
    const link = screen.getByRole("link", { name: "My account → Sign-in" });
    expect(link.getAttribute("href")).toBe("/account?section=sign-in");
    // #1089: each admin's own second factor, not the founding admin's.
    expect(link.parentElement!.textContent).toMatch(
      /^Needs two-factor authentication on your own account: turn it on under My account → Sign-in, or sign in with a passkey\./
    );
  });

  // #1089: actions another admin turned on show as on, and one without a
  // second factor of their own can turn them off, but not back on.
  it("shows actions others turned on, and lets an admin without two-factor turn them off only", async () => {
    const user = userEvent.setup();
    admin({ integrations: [qb({ allowActions: true })] }).open(<IntegrationsPage snapshot={[]} />);
    await configure(user, "qBittorrent", /^Page and tile/);
    expect(actionsSwitch().checked).toBe(true);
    expect(actionsSwitch().disabled).toBe(false);
    await user.click(actionsSwitch());
    expect(actionsSwitch().checked).toBe(false);
    expect(actionsSwitch().disabled).toBe(true);
  });

  // Admin → Security as the server draws it.
  const secure = (more: Partial<SecurityPageData> = {}): SecurityPageData => ({
    checklist: [],
    sessions: { idleHours: 12, sessions: [] },
    credentials: { source: "file", encrypted: 0, plaintext: 0, unreadable: 0 },
    events: [],
    at: Date.now(),
    ...more,
  });

  // #1527: on a phone the last cards moved 84px as each one's own came in.
  it("draws Security with its sessions, its credentials and its activity already there", async () => {
    const at = Date.now() - 20_000;
    const signedIn = { id: "s1", createdAt: at - 3 * 60_000, lastSeenAt: at, ip: "192.0.2.7", userAgent: "", current: true };
    const event = { at: at - 3 * 60_000, kind: "signin.ok" as const, ip: "192.0.2.7", userAgent: "", account: "admin" };
    const data = secure({ at, sessions: { idleHours: 12, sessions: [signedIn] }, credentials: { source: "file", encrypted: 7, plaintext: 0, unreadable: 0 }, events: [event] });
    const asked = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      url === "/api/sessions" ? Response.json(data.sessions) : url === "/api/security/events" ? Response.json({ events: [event] }) : url === "/api/security/credentials" ? Response.json(data.credentials) : asked(url, init)
    );
    admin().open(<SecurityPage data={data} />);
    const main = screen.getByRole("main");
    const drawn = main.textContent;
    expect(drawn).toContain("signed in 3m ago · last seen just now");
    expect(drawn).toContain("7 credentials encrypted.");
    expect(drawn).toContain("admin · 192.0.2.7");
    expect(main.querySelector("[data-loading]")).toBeNull();
    // And as it was, once each has been read again.
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining(["/api/sessions", "/api/security/events", "/api/security/credentials"])));
    await act(async () => {});
    expect(main.textContent).toBe(drawn);
  });

  it("keeps Security to what is about the site, with a pointer to your own sign-in", () => {
    const view = admin().open(<SecurityPage data={secure()} />);
    const main = within(screen.getByRole("main"));
    expect(main.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Checklist",
      "Your sign-in",
      "Sessions",
      "Stored credentials",
      "Recent activity",
    ]);
    // No password, authenticator or passkey controls of its own any more.
    expect(main.queryByRole("button", { name: /Enable|Disable|Reset password|Change password|Add a passkey/ })).toBeNull();
    const card = main.getByRole("heading", { name: "Your sign-in" }).closest("section") as HTMLElement;
    expect(within(card).getByText("Two-factor off")).toBeDefined();
    expect(within(card).getByRole("link", { name: "Open your sign-in" }).getAttribute("href")).toBe("/account?section=sign-in");
    view.unmount();
    admin({ twoFactorEnabled: true, me: { twoFactor: true, passkeys: 2, twoFactorRequired: false } }).open(<SecurityPage data={secure()} />);
    screen.getByText("Two-factor on: authenticator app, and 2 passkeys");
  });
});

describe("a settings page's cards (#670)", () => {
  const body = (card: HTMLElement) => card.querySelector(".settings-card-body") as HTMLElement;

  it("gives Site look a card for each part, each named by its title", () => {
    admin().open(<LookPage />);
    const main = within(screen.getByRole("main"));
    expect(main.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Theme",
      "Fonts",
      "Uploaded fonts",
      "Icons",
      "App status",
      "Wallpaper",
      "Day and night",
      "Site bar",
    ]);
    within(main.getByRole("region", { name: "Theme" })).getByRole("combobox", { name: "Default theme" });
    within(main.getByRole("region", { name: "Fonts" })).getByRole("button", { name: "Heading font Same as the body font" });
    within(main.getByRole("region", { name: "Icons" })).getByRole("group", { name: "Icon color" });
    within(main.getByRole("region", { name: "Wallpaper" })).getByText("Uploaded wallpapers");
    within(main.getByRole("region", { name: "Site bar" })).getByRole("group", { name: "Search field" });
  });

  // #1269: the bar over these pages kept the old ones until a reload, as
  // nothing draws the layout it's in again.
  it("gives the site bar its settings once they're stored", async () => {
    const user = userEvent.setup();
    const Bar = () => <output data-testid="bar">{JSON.stringify(useStoredSiteBar())}</output>;
    admin({ siteBar: <Bar /> }).open(<LookPage />);
    const bar = () => JSON.parse(screen.getByTestId("bar").textContent!);
    expect(bar()).toEqual({ searchField: true, searchAlign: "center", backdrop: "fade" });
    // The bar has the search, so the sidebar's own field is away.
    expect(screen.queryByRole("combobox", { name: "Jump to a page or setting" })).toBeNull();
    const card = within(screen.getByRole("region", { name: "Site bar" }));
    const choose = (group: string, name: string) => user.click(within(card.getByRole("group", { name: group })).getByRole("button", { name }));
    await choose("Backdrop", "Toolbar");
    // Not before it's stored: the bar is what everyone else has.
    expect(bar()).toMatchObject({ backdrop: "fade" });
    await waitFor(() => expect(bar()).toEqual({ searchField: true, searchAlign: "center", backdrop: "toolbar" }), { timeout: 3000 });
    await choose("Search field", "Off");
    await waitFor(() => expect(bar()).toMatchObject({ searchField: false }), { timeout: 3000 });
    screen.getByRole("combobox", { name: "Jump to a page or setting" });
  });

  it("keeps a switched-off feature's card to its header, and opens it with the switch there", async () => {
    const user = userEvent.setup();
    admin().open(<LookPage />);
    const card = screen.getByRole("region", { name: "Day and night" });
    // Nothing under the header: the layout hides the empty body.
    expect(body(card).childElementCount).toBe(0);
    await user.click(within(card).getByRole("switch", { name: "Switch the site theme by time of day" }));
    within(card).getByRole("group", { name: "When the theme switches" });
    within(card).getByRole("combobox", { name: "Night theme" });
    expect(body(card).childElementCount).toBeGreaterThan(0);
  });

  it.each([
    ["Sign-in methods", () => <SignInPage />, ["Sign in with a provider", "Sign in through the reverse proxy"]],
    ["Backup", () => <BackupPage />, ["Export", "Import"]],
  ])("stacks %s one card to a row, where two sat side by side", (_, page, titles) => {
    admin().open(page());
    // Each card is a child of the page's one column, not a cell of a grid.
    for (const title of titles) {
      const card = screen.getByRole("region", { name: title });
      expect(card.parentElement?.className).toContain("flex-col");
      expect(card.parentElement?.className).not.toContain("grid");
    }
  });
});

// A message's button leads somewhere from code (#1521), with an editor open.
describe("useFollow", () => {
  it("asks the open editor first, as a link does", async () => {
    const user = userEvent.setup();
    const push = vi.spyOn(router, "push");
    let lets = false;
    const asked: string[] = [];
    function Page() {
      const follow = useFollow();
      useLeaveGuard((href) => {
        asked.push(href);
        return lets;
      });
      return <button onClick={() => follow("/admin/boards")}>Go</button>;
    }
    admin().open(<Page />);
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(asked).toEqual(["/admin/boards"]);
    expect(push).not.toHaveBeenCalled();
    lets = true;
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(push).toHaveBeenCalledWith("/admin/boards");
    push.mockRestore();
  });
});
