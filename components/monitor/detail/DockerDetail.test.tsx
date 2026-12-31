import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockerContainer, DockerDetail as DockerDetailData } from "@/lib/services/docker";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { MonitorIntegrationContext } from "../actions";
import DockerDetail from "./DockerDetail";

// A Docker host's page (#650): its containers, one failing its health
// check first, and with actions on, what the socket proxy refuses named by
// the setting that allows it, under the container acted on.

const box = (name: string, over: Partial<DockerContainer> = {}): DockerContainer => ({
  id: name.padEnd(64, "0").replace(/[^0-9a-f]/g, "a"),
  name,
  image: `example/${name}:latest`,
  project: "home",
  state: "running",
  status: "Up 2 days",
  health: "ok",
  ...over,
});

const data: DockerDetailData = {
  totals: { running: 2, stopped: 1, unhealthy: 1, total: 3 },
  containers: [
    box("homeassistant"),
    box("uptime-kuma", { project: "monitoring", state: "exited", status: "Exited (1) 3 hours ago", health: "stopped", exitCode: 1 }),
    box("zigbee2mqtt", { status: "Up 40 minutes (unhealthy)", health: "unhealthy" }),
  ],
  version: "28.1.1",
};

const mount = (actionsAllowed: boolean, read = data) =>
  render(
    <MonitorIntegrationContext.Provider value="box">
      <ConfirmProvider>
        <DockerDetail data={read} actionsAllowed={actionsAllowed} />
      </ConfirmProvider>
    </MonitorIntegrationContext.Provider>
  );

const rowOf = (name: string) => screen.getByText(name).closest("li")!;

describe("DockerDetail (#650)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists the containers, any in trouble first, read-only until actions are on", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(false);
    const names = [...document.querySelectorAll("li p:first-child")].map((p) => p.textContent);
    expect(names).toEqual(["zigbee2mqtt", "uptime-kuma", "homeassistant"]);
    expect(within(rowOf("uptime-kuma")).getByText("monitoring · Exited (1) 3 hours ago")).toBeTruthy();
    expect(screen.getByText("Docker 28.1.1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Start|Stop|Restart|Logs)/ })).toBeNull();
    // The switch, by its name, where it is (#988).
    expect(screen.getByRole("link", { name: "Allow actions from the dashboard" }).getAttribute("href")).toBe(
      "/admin/integrations?edit=box&section=dashboard"
    );
  });

  // #1528: the only sign was "1 paused or restarting", in small print.
  it("says how many keep restarting, apart from those paused", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const containers = [
      box("web"),
      box("db", { state: "restarting", status: "Restarting (1) 12 seconds ago", health: "restarting", exitCode: 1 }),
      box("api", { status: "Up 14 seconds", health: "restarting" }),
      box("held", { state: "paused", status: "Up 2 hours (Paused)", health: "other" }),
    ];
    mount(false, { ...data, containers, totals: { running: 2, stopped: 0, unhealthy: 0, total: 4, restarting: 2 } });
    expect(screen.getByText("2 keep restarting").parentElement?.textContent).toBe("of 4 containers, 2 keep restarting, 1 paused or restarting");
    expect([...document.querySelectorAll("li p:first-child")].map((p) => p.textContent)).toEqual(["db", "api", "held", "web"]);
  });

  it("says under the container which setting a refused action needs", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/monitor/action"
        ? Response.json({ error: "The socket proxy doesn't allow stopping containers: set ALLOW_STOP=1 on it" }, { status: 502 })
        : Response.json({})
    );
    vi.stubGlobal("fetch", fetchMock);
    mount(true);
    await user.click(within(rowOf("homeassistant")).getByRole("button", { name: "Stop homeassistant" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stop" }));
    const alert = await within(rowOf("homeassistant")).findByRole("alert");
    expect(alert.textContent).toMatch(/set ALLOW_STOP=1/);
    expect(within(rowOf("zigbee2mqtt")).queryByRole("alert")).toBeNull();
    const sent = fetchMock.mock.calls.find(([url]) => url === "/api/monitor/action") as unknown as [string, RequestInit];
    expect(JSON.parse(String(sent[1].body))).toEqual({ integration: "box", service: "docker", action: "stop", container: data.containers[0].id });
  });

  it("starts a stopped one without asking, and reads a container's logs", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("/logs") ? Response.json({ logs: "[info] Listening on :3001\n" }) : Response.json({ ok: true })
    );
    vi.stubGlobal("fetch", fetchMock);
    mount(true);
    await user.click(within(rowOf("uptime-kuma")).getByRole("button", { name: "Start uptime-kuma" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.click(within(rowOf("uptime-kuma")).getByRole("button", { name: "Logs for uptime-kuma" }));
    expect(await within(screen.getByRole("dialog")).findByText(/Listening on :3001/)).toBeTruthy();
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain(`/api/monitor/box/logs?container=${data.containers[1].id}`);
  });
});
