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
// service, then what the report carries.
function mount(webhooks: object, alerts: object = {}) {
  const config = configSchema.parse({ settings: { webhooks, alerts } });
  return render(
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
      account={{ id: "admin", name: "Admin" }}
    >
      <WebhooksPage />
    </AdminShell>
  );
}

let saves: { webhooks?: Record<string, { enabled: boolean; token: string }> }[];
const service = (id: string) => document.querySelector<HTMLElement>(`[data-service="${id}"]`)!;

beforeEach(() => {
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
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

  it("has a row per service, each with its switch, and its address once it is on", () => {
    mount({ enabled: true, sonarr: { enabled: true, token: "tok-sonarr" } });
    const services = screen.getByRole("region", { name: "Services" });
    within(services).getByText("1 of 3 on");
    expect((within(services).getByRole("switch", { name: "Sonarr" }) as HTMLInputElement).checked).toBe(true);
    expect(service("sonarr").textContent).toContain("Listening at the address below");
    expect(within(service("sonarr")).getByRole("textbox", { name: /^Application URL/ })).toBeTruthy();
    // One that is off shows no address to paste.
    expect(service("radarr").textContent).toContain("Off: its address answers nothing");
    expect(within(service("radarr")).queryByRole("textbox")).toBeNull();
  });

  it("turns a service on with a token of its own, saved with the page", async () => {
    const user = userEvent.setup();
    mount({ enabled: true });
    await user.click(screen.getByRole("switch", { name: "Radarr" }));
    within(screen.getByRole("region", { name: "Services" })).getByText("1 of 3 on");
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 300 });
    expect(saves[0].webhooks!.radarr.enabled).toBe(true);
    expect(saves[0].webhooks!.radarr.token.length).toBeGreaterThan(10);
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
    within(card()).getByText("No buttons yet.");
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
    within(card()).getByText("No buttons yet.");
  });
});
