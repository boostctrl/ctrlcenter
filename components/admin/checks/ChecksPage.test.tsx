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
  usePathname: () => "/admin/checks",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: ChecksPage } = await import("../pages/ChecksPage");
const { default: ChecksTable } = await import("./ChecksTable");

// The Checks page (#589): the switch and the site's defaults, then every
// app's check in one table.
function mount(statusChecks = true) {
  const config = configSchema.parse({
    apps: [
      { id: "plex", name: "Plex", url: "https://plex.lan", expectStatus: "200-399" },
      { id: "nas", name: "NAS", url: "https://nas.lan", checkType: "tcp", port: 22, interval: 1 },
      { id: "wiki", name: "Wiki", url: "https://wiki.lan", monitor: false },
      { id: "db", name: "Database", url: "https://db.lan", checkType: "keyword", keyword: "ready" },
    ],
    settings: { statusChecks, statusInterval: 5 },
  });
  return render(
    <AdminShell
      initial={{
        apps: config.apps,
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
      <ChecksPage />
    </AdminShell>
  );
}

let saves: Record<string, unknown>[];
const row = (id: string) => document.querySelector<HTMLElement>(`[data-check="${id}"]`)!;

beforeEach(() => {
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
      if (url === "/api/status") {
        return Response.json({
          results: [
            { id: "plex", up: true, status: 200, ms: 41 },
            { id: "nas", up: false, status: null, ms: 0 },
            { id: "db", up: true, status: 200, ms: 12, warning: "Certificate expires in 5 days" },
          ],
        });
      }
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

describe("Checks: every app's check (#589)", () => {
  it("lists each app with how it is checked, what counts as up, how often and how it is doing", async () => {
    mount();
    const table = within(screen.getByRole("region", { name: "Every app's check" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["App", "Method", "Up when", "Checked", "Now"]);
    await waitFor(() => expect(row("plex").textContent).toContain("Up"));
    const cells = (id: string) => [...row(id).querySelectorAll("td")].map((c) => c.textContent);
    // The code the check got, beside its time (#569).
    expect(cells("plex")).toEqual(["HTTP", "A 2xx or 3xx response", "Every 5 min (site)", "UpHTTP 200 · 41 ms"]);
    // Its own interval, and a real outage.
    expect(cells("nas")).toEqual(["TCP port", "Port 22 accepts a connection", "Every 1 min", "Down"]);
    expect(cells("db").at(-1)).toContain("Needs a look");
    // One that isn't checked says so across the row.
    expect(cells("wiki")).toEqual(["Not checked: no status on the boards, no row on the status page, no alerts.", "Off"]);
    // The count over the table follows.
    screen.getByText("4 apps · 3 checked · 1 down");
  });

  // #1479: what's down was wherever its app is in the site's order.
  it("has what's down first, then what needs a look, and the rest in the site's order", async () => {
    mount();
    const order = () => [...document.querySelectorAll("tbody tr th a")].map((a) => a.textContent);
    expect(order()).toEqual(["Plex", "NAS", "Wiki", "Database"]);
    await waitFor(() => expect(order()).toEqual(["NAS", "Database", "Plex", "Wiki"]));
  });

  // #1479: "22 checked" counted them.
  it("doesn't count an app still waiting for its first check as checked", async () => {
    const checked = global.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        url === "/api/status" ? Response.json({ results: [{ id: "plex", up: true, status: 200, ms: 41 }, { id: "nas", up: false, status: null, ms: 0 }] }) : checked(url, init)
      )
    );
    mount();
    await screen.findByText("4 apps · 2 checked · 1 waiting for its first check · 1 down");
  });

  // #1074: before /api/status answers, every app read as never checked.
  it("says each app is being checked until the statuses come", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/status" ? new Promise<Response>(() => {}) : Promise.resolve(Response.json({ ok: true })))));
    mount();
    await waitFor(() => expect(row("plex").textContent).toContain("Checking"));
    expect(screen.queryByText("Waiting for its first check")).toBeNull();
  });

  it("leads from each row to that app's editor, on Monitoring", () => {
    mount();
    expect(screen.getByRole("link", { name: "NAS" }).getAttribute("href")).toBe("/admin/apps?edit=nas&section=monitoring");
    expect(screen.getByRole("link", { name: "Wiki" }).getAttribute("href")).toBe("/admin/apps?edit=wiki&section=monitoring");
  });

  // #1359: a push check with no tile was looked for here, with no way to add it.
  it("leads to a new check", () => {
    mount();
    expect(screen.getByRole("link", { name: "Add a check" }).getAttribute("href")).toBe("/admin/apps?add=check");
  });

  it("still lists the checks while they are off, without their state", () => {
    mount(false);
    expect([...row("plex").querySelectorAll("td")].map((c) => c.textContent)).toEqual([
      "HTTP",
      "A 2xx or 3xx response",
      "Every 5 min (site)",
      "Checks are off",
    ]);
    screen.getByText("4 apps · 3 checked");
  });

  it("follows the site's interval as it is changed above, and Save now stores it at once", async () => {
    const user = userEvent.setup();
    mount();
    const saveNow = within(screen.getByRole("main")).getByRole("button", { name: "Save now" });
    expect((saveNow as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(screen.getByRole("group", { name: "Uptime check interval" })).getByRole("button", { name: "15 min" }));
    expect(row("plex").textContent).toContain("Every 15 min (site)");
    // An app with its own interval keeps it.
    expect(row("nas").textContent).toContain("Every 1 min");
    await user.click(saveNow);
    await waitFor(() => expect(saves).toEqual([{ statusInterval: 15 }]), { timeout: 300 });
  });
});

// #896: a phone or a tablet gets the table's narrow form.
describe("Checks: the narrow rows", () => {
  it("keeps the rule whole and says why an app is down", () => {
    const apps = configSchema.parse({
      apps: [
        { id: "pihole", name: "Pi-hole", url: "http://127.0.0.1", checkType: "dns", dnsName: "nas.home.lan" },
        { id: "job", name: "Quick job", url: "https://backup.lan", checkType: "push" },
      ],
    }).apps;
    const down = { up: false, status: null, ms: 3, reason: "The server refused the lookup" };
    render(<ChecksTable apps={apps} statuses={new Map([["pihole", down]])} loaded checksOn siteInterval={5} />);
    // Under the name, the rule isn't cut short.
    const rule = within(row("pihole")).getByText("DNS · 127.0.0.1 resolves nas.home.lan · every 5 min (site)");
    expect(rule.className).not.toContain("truncate");
    // The reason, at every width.
    const reason = within(row("pihole")).getByText("The server refused the lookup");
    expect(reason.className).not.toMatch(/(^| )hidden/);
    // A long word wraps in its column rather than running past the card.
    expect(row("job").querySelector("td:last-child")!.className).not.toContain("whitespace-nowrap");
  });
});

// #667: beside the "Any response" rule that lets a proxy's error pass.
describe("Checks: a proxy's error passing as up", () => {
  it("says so beside the rule, only for any response", () => {
    const apps = configSchema.parse({
      apps: [
        { id: "sonarr", name: "Sonarr", url: "https://sonarr.lan" },
        { id: "radarr", name: "Radarr", url: "https://radarr.lan", expectStatus: "200-399, 502" },
      ],
    }).apps;
    const gateway = { up: true, status: 502, ms: 9, warning: "Its proxy answered HTTP 502: the app behind it isn't responding" };
    render(<ChecksTable apps={apps} statuses={new Map([["sonarr", gateway], ["radarr", gateway]])} loaded checksOn siteInterval={5} />);
    expect(within(row("sonarr")).getAllByText("Passing on its proxy's 502")).not.toHaveLength(0);
    expect(within(row("radarr")).queryByText("Passing on its proxy's 502")).toBeNull();
  });

  it("points at the site interval only while the intervals are on the page (#967)", () => {
    const apps = configSchema.parse({ apps: [{ id: "plex", name: "Plex", url: "https://plex.lan" }] }).apps;
    const press = /Press an app to change how it is checked\./;
    const site = /An interval marked \(site\) follows the one above\./;

    // With checks off the site's interval control above is hidden, so the (site) sentence would point at nothing.
    const off = render(<ChecksTable apps={apps} statuses={new Map()} loaded checksOn={false} siteInterval={5} />);
    expect(off.getByText(press)).toBeTruthy();
    expect(off.queryByText(site)).toBeNull();
    off.unmount();

    const on = render(<ChecksTable apps={apps} statuses={new Map()} loaded checksOn siteInterval={5} />);
    expect(on.getByText(site)).toBeTruthy();
  });

  it("points only at what's in the table, and marks the site's interval on a phone too (#1098)", () => {
    const site = /An interval marked \(site\)/;
    const table = (apps: object[]) => <ChecksTable apps={configSchema.parse({ apps }).apps} statuses={new Map()} loaded checksOn siteInterval={5} />;
    const plex = { id: "plex", name: "Plex", url: "https://plex.lan" };
    const view = render(table([plex]));
    // The narrow line under the name, and the wide column.
    expect(row("plex").textContent!.match(/\(site\)/g)).toHaveLength(2);
    view.rerender(table([{ ...plex, interval: 10 }]));
    expect(row("plex").textContent).not.toContain("(site)");
    expect(view.queryByText(site)).toBeNull();
    view.rerender(table([{ ...plex, monitor: false }]));
    expect(view.queryByText(site)).toBeNull();
    view.rerender(table([]));
    expect(view.queryByText(/Press an app/)).toBeNull();
  });
});
