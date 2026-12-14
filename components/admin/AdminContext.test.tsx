import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema, integrationSchema, type AppItem, type Integration } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
// The logo decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({ default: () => null }));
// The frame reads the address for its sidebar; Security's Sessions card
// holds a router (to sign out).
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/apps",
}));

const { default: AdminShell } = await import("./AdminShell");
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

function admin({ twoFactorEnabled = false, integrations = [] as Integration[], me = undefined as { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean } | undefined } = {}) {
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
      }}
      account={{ id: "admin", name: "Admin" }}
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
      if (url === "/api/2fa/disable") return Response.json({ ok: true, actionsDisabled: 1 });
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
    await user.clear(title);
    await user.type(title, "Homelab");
    view.go(<AppsPage />);
    // The frame shows the title as edited, and the save still goes out.
    expect(screen.getAllByText("Homelab").length).toBeGreaterThan(0);
    await waitFor(() => expect(puts["/api/settings"]?.at(-1)).toMatchObject({ title: "Homelab" }), { timeout: 2000 });
    view.go(<GeneralPage />);
    expect(screen.getByLabelText<HTMLInputElement>("Page title").value).toBe("Homelab");
  });

  it("saves a theme edited just before the Themes page was left", async () => {
    const user = userEvent.setup();
    const view = admin().open(<ThemesPage />);
    await user.click(screen.getByRole("button", { name: "Edit Mariana" }));
    await user.type(within(screen.getByRole("region", { name: "Edit Mariana" })).getByLabelText("Name"), " Deep");
    view.go(<AppsPage />);
    await waitFor(() => expect(puts["/api/themes"]).toHaveLength(1), { timeout: 2000 });
    expect((puts["/api/themes"][0] as { name?: string }[]).some((e) => e.name === "Mariana Deep")).toBe(true);
  });
});

// Whether two-factor authentication is on (#384) is read from the server
// when the frame loads. It is changed on the account page (#578), outside
// the frame, so the frame holds no control for it: Integrations reads it,
// and Security points to the account page.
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
    // #1089: the gate reads the founding admin's second factor, so the
    // hint names that account rather than the one reading it.
    expect(link.parentElement!.textContent).toMatch(
      /^Needs two-factor authentication on the founding account, admin: signed in as it, turn it on under My account → Sign-in first\./
    );
  });

  it("keeps Security to what is about the site, with a pointer to your own sign-in", () => {
    const view = admin().open(<SecurityPage />);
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
    admin({ twoFactorEnabled: true, me: { twoFactor: true, passkeys: 2, twoFactorRequired: false } }).open(<SecurityPage />);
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
      "Wallpaper",
      "Day and night",
      "Site bar",
    ]);
    within(main.getByRole("region", { name: "Theme" })).getByRole("combobox", { name: "Default theme" });
    within(main.getByRole("region", { name: "Fonts" })).getByRole("combobox", { name: "Heading font" });
    within(main.getByRole("region", { name: "Wallpaper" })).getByText("Uploaded wallpapers");
    within(main.getByRole("region", { name: "Site bar" })).getByRole("group", { name: "Search field" });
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
