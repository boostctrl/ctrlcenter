import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/webhooks",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: WebhooksPage } = await import("../pages/WebhooksPage");

// The Inbound webhooks page (#589): the switch and grouping, a row per
// Sonarr, Radarr and Seerr integration (#801), then what the report carries.
function mount(webhooks: object, alerts: object = {}, integrations: object[] = []) {
  const config = configSchema.parse({ settings: { webhooks, alerts }, integrations });
  return render(
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations: config.integrations,
        themes: [],
        twoFactorEnabled: false,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      <WebhooksPage />
    </AdminShell>
  );
}

let saves: { webhooks?: Record<string, { enabled: boolean; token: string }> }[];
let integrationSaves: { upsert?: { id: string; webhook?: { enabled: boolean; token: string; url: string } }[] }[];
const row = (id: string) => document.querySelector<HTMLElement>(`[data-integration="${id}"]`)!;
const SONARRS = [
  { id: "sonarr", type: "sonarr", url: "http://sonarr.lan:8989", webhook: { enabled: true, token: "tok-sonarr" } },
  { id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: "http://sonarr4k.lan:8989" },
  { id: "radarr", type: "radarr", url: "http://radarr.lan:7878" },
  { id: "plex", type: "plex", url: "http://plex.lan:32400" },
];

beforeEach(() => {
  saves = [];
  integrationSaves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
      if (url === "/api/integrations" && init?.method === "PUT") integrationSaves.push(JSON.parse(String(init.body)));
      return Response.json({ ok: true });
    })
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Inbound webhooks (#589)", () => {
  it("is just its switch while it is off", () => {
    mount({ enabled: false });
    expect(screen.getByRole("switch", { name: "Inbound webhooks enabled" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Services" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Report" })).toBeNull();
  });

  it("has a row per Sonarr, Radarr and Seerr integration, each with its switch, and its address once it is on (#801)", () => {
    mount({ enabled: true }, {}, SONARRS);
    const services = screen.getByRole("region", { name: "Services" });
    within(services).getByText("1 of 3 on");
    expect((within(services).getByRole("switch", { name: "Sonarr" }) as HTMLInputElement).checked).toBe(true);
    expect((within(services).getByRole("switch", { name: "Sonarr 4K" }) as HTMLInputElement).checked).toBe(false);
    expect(within(services).queryByRole("switch", { name: /Plex/ })).toBeNull();
    expect(row("sonarr").textContent).toContain("Listening at the address below");
    const appUrl = within(row("sonarr")).getByRole("textbox", { name: /^Address to open/ }) as HTMLInputElement;
    // Blank, the link is the address it's connected at, which the hint
    // names: in the field, pale, it read as its value (#928).
    expect(appUrl.placeholder).toBe("https://");
    expect(row("sonarr").textContent).toContain("Left blank, it leads where the integration opens, http://sonarr.lan:8989.");
    // Grouped by type, the two Sonarrs together; the type not connected is named.
    expect([...services.querySelectorAll("[data-integration]")].map((el) => el.getAttribute("data-integration"))).toEqual(["sonarr", "sonarr-4k", "radarr"]);
    within(services).getByText(/Seerr isn't connected/);
    // One that is off shows no address to paste.
    expect(row("sonarr-4k").textContent).toContain("Off: its address answers nothing");
    expect(within(row("sonarr-4k")).queryByRole("textbox")).toBeNull();
  });

  it("turns one on with a token of its own, saved with its integration (#801)", async () => {
    const user = userEvent.setup();
    mount({ enabled: true }, {}, SONARRS);
    await user.click(screen.getByRole("switch", { name: "Sonarr 4K" }));
    within(screen.getByRole("region", { name: "Services" })).getByText("2 of 3 on");
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(integrationSaves).toHaveLength(1), { timeout: 300 });
    const saved = integrationSaves[0].upsert!;
    expect(saved.map((i) => i.id)).toEqual(["sonarr-4k"]);
    expect(saved[0].webhook!.enabled).toBe(true);
    expect(saved[0].webhook!.token.length).toBeGreaterThan(10);
    // Its own: the first Sonarr's is untouched.
    expect(saved[0].webhook!.token).not.toBe("tok-sonarr");
  });

  // #1529: turning it on sent the whole integration as this page had it.
  it("keeps what was changed elsewhere in the integration, and shows a newer webhook", async () => {
    const user = userEvent.setup();
    mount({ enabled: true }, {}, SONARRS);
    const answers = [
      (body: { upsert: object[] }) => Response.json({ ok: true, now: [{ ...body.upsert[0], name: "Anime", webhook: { enabled: true, token: "••••••••", url: "" } }] }),
      () => Response.json({ error: "Changed elsewhere", changed: ["webhook"], now: { ...SONARRS[1], name: "Anime", webhook: { enabled: true, token: "••••••••", url: "https://anime.test" } } }, { status: 409 }),
    ];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      integrationSaves.push(body);
      return answers.shift()!(body);
    });
    const save = () => user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await user.click(screen.getByRole("switch", { name: "Sonarr 4K" }));
    await save();
    const toggle = await screen.findByRole("switch", { name: "Anime" });
    expect(integrationSaves[0]).toMatchObject({ upsert: [{ id: "sonarr-4k" }], was: [{ id: "sonarr-4k", name: "Sonarr 4K" }] });
    // The address just made is still there to copy.
    expect(within(row("sonarr-4k")).queryByRole("button", { name: /reveal|show/i })).toBeNull();
    expect(row("sonarr-4k").innerHTML).toMatch(/token=[0-9a-f]{32}/);
    await user.click(toggle);
    await save();
    await screen.findByText("Anime's inbound webhook was changed elsewhere meanwhile. This shows the newer one, and yours isn't saved.");
    // What was stored goes as its placeholder.
    expect(integrationSaves[1]).toMatchObject({ was: [{ name: "Anime", webhook: { enabled: true, token: "••••••••" } }] });
    expect(screen.getByRole<HTMLInputElement>("switch", { name: "Anime" }).checked).toBe(true);
    expect(within(row("sonarr-4k")).getByRole<HTMLInputElement>("textbox", { name: /^Address to open/ }).value).toBe("https://anime.test");
  });

  it("says where to connect one when there's none", () => {
    mount({ enabled: true });
    const services = screen.getByRole("region", { name: "Services" });
    expect(within(services).getByRole("link", { name: "Integrations" }).getAttribute("href")).toBe("/admin/integrations");
    expect(within(services).queryByRole("switch")).toBeNull();
  });

  it("keeps a type's earlier address while it has no integration to move to, saved with the settings", async () => {
    const user = userEvent.setup();
    mount({ enabled: true, radarr: { enabled: true, token: "tok-radarr" } });
    const services = screen.getByRole("region", { name: "Services" });
    within(services).getByText(/It moves to the first Radarr you connect/);
    await user.click(within(services).getByRole("switch", { name: "Radarr" }));
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 300 });
    expect(saves[0].webhooks!.radarr.enabled).toBe(false);
  });

  it("shows a type's earlier address as its first integration's, which the server moved it to", async () => {
    const user = userEvent.setup();
    mount({ enabled: true, sonarr: { enabled: true, token: "••••••••" } }, {}, [{ id: "sonarr-hd", type: "sonarr", url: "http://s" }, { id: "sonarr-2", type: "sonarr", url: "http://s2" }]);
    const services = screen.getByRole("region", { name: "Services" });
    // Its hidden token can't be copied as a broken address.
    expect((within(row("sonarr-hd")).getByRole("button", { name: "Copy" }) as HTMLButtonElement).disabled).toBe(true);
    // One row, the integration's, listening; no separate earlier one.
    expect(row("sonarr-hd").textContent).toContain("Listening at the address below");
    expect(within(services).getAllByRole("switch")).toHaveLength(2);
    // Saved, it keeps the stored token: the placeholder, never a new one.
    await user.type(within(row("sonarr-hd")).getByRole("textbox", { name: /^Address to open/ }), "https://hd.example.com");
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(integrationSaves).toHaveLength(1), { timeout: 300 });
    expect(integrationSaves[0].upsert![0]).toMatchObject({ id: "sonarr-hd", webhook: { enabled: true, token: "••••••••", url: "https://hd.example.com" } });
  });

  it("removes an earlier address that can't move once it's turned off, after asking", async () => {
    const user = userEvent.setup();
    mount({ enabled: true, sonarr: { enabled: true, token: "••••••••" } }, {}, SONARRS);
    const services = screen.getByRole("region", { name: "Services" });
    await user.click(within(services).getByRole("switch", { name: "Sonarr, earlier address" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 300 });
    expect(saves[0].webhooks!.sonarr).toMatchObject({ enabled: false, token: "" });
    expect(within(services).queryByRole("switch", { name: "Sonarr, earlier address" })).toBeNull();
  });

  it("says where to go when no alert channel hears inbound webhooks", () => {
    mount({ enabled: true });
    const note = screen.getByText(/Events have nowhere to go yet/);
    expect(within(note).getByRole("link", { name: "Alerts" }).getAttribute("href")).toBe("/admin/alerts");
  });

  it("says nothing of the kind once a channel does", () => {
    mount({ enabled: true }, { enabled: true, channels: [{ id: "c", type: "webhook", url: "https://hook.test" }] });
    expect(screen.queryByText(/Events have nowhere to go yet/)).toBeNull();
  });
});

describe("Outbound buttons (#546)", () => {
  const card = () => screen.getByRole("heading", { name: "Outbound buttons" }).closest("section")!;

  it("adds a button, with its name, method, address and body, saved with the page", async () => {
    const user = userEvent.setup();
    mount({ enabled: false });
    within(card()).getByText("No buttons yet");
    await user.click(within(card()).getByRole("button", { name: "Add a button" }));
    await user.type(within(card()).getByRole("textbox", { name: "Name" }), "Goodnight");
    await user.click(within(card()).getByRole("button", { name: "PUT" }));
    await user.type(within(card()).getByLabelText(/^Address/), "https://ha.lan/api/webhook/abc");
    await user.type(within(card()).getByRole("textbox", { name: /^Body/ }), "on");
    await user.click(within(card()).getByRole("switch", { name: "Ask first" }));
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => {
      const buttons = (saves.at(-1)?.webhooks as unknown as { buttons?: object[] } | undefined)?.buttons;
      expect(buttons).toEqual([expect.objectContaining({ name: "Goodnight", method: "PUT", url: "https://ha.lan/api/webhook/abc", body: "on", confirm: true })]);
    });
  });

  it("shows a stored address as stored, keeps it when emptied, and removes a button", async () => {
    const user = userEvent.setup();
    mount({ buttons: [{ id: "night", name: "Night", method: "POST", url: "••••••••", body: "" }] });
    const address = within(card()).getByLabelText(/^Address/) as HTMLInputElement;
    expect(address.value).toBe("");
    expect(address.placeholder).toBe("Stored. Type to replace it");
    expect(address.type).toBe("password");
    await user.click(within(card()).getByRole("button", { name: "Remove Night" }));
    within(card()).getByText("No buttons yet");
  });
});
