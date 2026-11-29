import type { ReactNode } from "react";
import type { ListPatch } from "@/lib/list-patch";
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

// What the admin's pages share (#584). The frame stays mounted while the
// page under it changes, as a layout does, so a test moves between pages by
// rendering the frame again around another page.
const config = configSchema.parse({});
const saved: AppItem = configSchema.parse({ apps: [{ id: "a1", name: "Jellyfin", url: "http://jf.lan" }] }).apps[0];
const qb = (patch: Partial<Integration> = {}) =>
  integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", username: "u", password: "p", ...patch });

function admin({ twoFactorEnabled = false, integrations = [] as Integration[] } = {}) {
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
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      {page}
    </AdminShell>
  );
  return {
    open(page: ReactNode) {
      const view = render(frame(page));
      return { go: (next: ReactNode) => view.rerender(frame(next)) };
    },
  };
}

// The bodies PUT to an address, oldest first.
let puts: Record<string, unknown[]>;
const integrationSaves = () => (puts["/api/integrations"] ?? []) as ListPatch<Integration>[];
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
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("what the admin pages share (#317, #584)", () => {
  it("still lists an app added on Apps after a look at another page", async () => {
    const user = userEvent.setup();
    const view = admin().open(<AppsPage />);
    await user.click(screen.getByRole("button", { name: "Add app" }));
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

// One live copy of whether two-factor authentication is on (#384): a page
// unmounts when another opens, so the Security card used to come back with
// the page-load value, and Integrations kept the actions opt-in (#367)
// locked until a reload.
describe("two-factor authentication across pages (#384)", () => {
  it("unlocks the actions opt-in once it's on, and Security still shows it on after a look elsewhere", async () => {
    const user = userEvent.setup();
    const view = admin({ integrations: [qb()] }).open(<SecurityPage />);
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await user.type(await screen.findByLabelText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Activate" }));
    await user.click(await screen.findByRole("button", { name: "I've saved my recovery codes" }));

    view.go(<IntegrationsPage snapshot={[]} />);
    await configure(user, "qBittorrent", /^Dashboard/);
    expect(actionsSwitch().disabled).toBe(false);
    expect(screen.queryByText(/Needs two-factor authentication/)).toBeNull();

    view.go(<SecurityPage />);
    expect(screen.queryByRole("button", { name: "Enable" })).toBeNull();
    screen.getByRole("button", { name: "Disable" });
    screen.getByText(/^On — a code from your authenticator app/);
  });

  it("opens the two-factor and password dialogs over the page, not inside their cards (#409)", async () => {
    // A glass card is the containing block for anything fixed inside it, so
    // a dialog left in its card covered only the card and the next card
    // covered its buttons. They go to <body>.
    const user = userEvent.setup();
    admin().open(<SecurityPage />);
    await user.click(screen.getByRole("button", { name: "Enable" }));
    const twoFactor = await screen.findByRole("dialog", { name: "Two-factor authentication" });
    expect(twoFactor.parentElement).toBe(document.body);
    expect(twoFactor.closest("section")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Reset password" }));
    const password = await screen.findByRole("dialog", { name: "Reset admin password" });
    expect(password.parentElement).toBe(document.body);
    expect(password.closest("section")).toBeNull();
  });

  it("clears the actions opt-in from the draft when it's turned off, so a later save doesn't send it back", async () => {
    const user = userEvent.setup();
    const view = admin({ twoFactorEnabled: true, integrations: [qb({ allowActions: true })] }).open(<SecurityPage />);
    await user.click(screen.getByRole("button", { name: "Disable" }));
    const dialog = screen.getByRole("dialog", { name: "Two-factor authentication" });
    await user.type(within(dialog).getByLabelText("Authentication code"), "123456");
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    await screen.findByRole("button", { name: "Enable" });

    // The cleared draft goes out with actions off — no step-up, since turning
    // them off never needs one (app/api/integrations).
    await waitFor(() => expect(integrationSaves()).toHaveLength(1), { timeout: 2000 });
    // The list goes out as what changed (#396): the one integration, actions off.
    expect(integrationSaves()[0].upsert![0].allowActions).toBe(false);

    view.go(<IntegrationsPage snapshot={[]} />);
    const editor = await configure(user, "qBittorrent", /^Dashboard/);
    expect(actionsSwitch().disabled).toBe(true);
    expect(actionsSwitch().checked).toBe(false);
    screen.getByText(/Needs two-factor authentication/);
    // An unrelated edit afterwards still sends actions off.
    await user.click(within(editor).getByRole("tab", { name: /^Connection/ }));
    await user.type(within(editor).getByLabelText("Name"), "Seedbox");
    await waitFor(() => expect(integrationSaves()).toHaveLength(2), { timeout: 2000 });
    expect(integrationSaves()[1].upsert![0]).toMatchObject({ name: "Seedbox", allowActions: false });
  });
});
