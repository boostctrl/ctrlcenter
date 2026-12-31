import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PortainerContainer, PortainerDetail as PortainerDetailData } from "@/lib/services/portainer";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { MonitorIntegrationContext } from "../actions";
import PortainerDetail from "./PortainerDetail";

// #463: a slow reply landed whenever it arrived, so one environment's late
// container list filled another's row (and its buttons then acted on the
// wrong environment), and a slow log tail filled another container's modal.

const env = (id: number, name: string) => ({
  id, name, running: 1, stopped: 0, unhealthy: 0, total: 1, hasSnapshot: true,
});

const data: PortainerDetailData = {
  endpoints: [env(1, "slow-env"), env(2, "fast-env")],
  totals: { running: 2, stopped: 0, unhealthy: 0, total: 2 },
  resources: [],
  stacks: [],
};

// The page with actions on, as the drill-down needs. It opens the first
// environment by itself (#234), so slow-env's list is already on its way.
const mount = (read = data) =>
  render(
    <ConfirmProvider>
      <PortainerDetail data={read} actionsAllowed />
    </ConfirmProvider>
  );
const opened = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) }).getAttribute("aria-expanded");

const box = (name: string): PortainerContainer => ({
  id: name, name, state: "running", status: "Up 2 hours", health: "ok",
});

// Each request waits until the test answers it, by a key from its URL.
function deferredFetch() {
  const pending = new Map<string, (body: unknown) => void>();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const q = new URL(url, "http://x").searchParams;
      const key = q.get("container") ?? `endpoint ${q.get("endpoint")}`;
      return new Promise<Response>((resolve) =>
        pending.set(key, (body) => resolve(Response.json(body)))
      );
    })
  );
  return async (key: string, body: unknown) => {
    await act(async () => pending.get(key)!(body));
  };
}

describe("PortainerDetail (#514)", () => {
  afterEach(() => vi.unstubAllGlobals());

  // #1528.
  it("says which environment has any that keep restarting", () => {
    deferredFetch();
    mount({ ...data, endpoints: [env(1, "slow-env"), { ...env(2, "fast-env"), total: 3, restarting: 1 }], totals: { running: 2, stopped: 0, unhealthy: 0, total: 4, restarting: 1 } });
    expect(within(screen.getByRole("button", { name: /^fast-env/ })).getByText("1 keeps restarting")).toBeTruthy();
    expect(screen.getByText("of 4 containers,", { exact: false }).textContent).toBe("of 4 containers, 1 keeps restarting, 1 paused or restarting");
  });

  it("doesn't show a late list under the environment opened since", async () => {
    const user = userEvent.setup();
    const answer = deferredFetch();
    mount();
    await vi.waitFor(() => expect(opened("slow-env")).toBe("true"));
    await user.click(screen.getByRole("button", { name: /^fast-env/ }));
    await answer("endpoint 2", { containers: [box("fast-app")] });
    await answer("endpoint 1", { containers: [box("slow-app")] });
    expect(screen.getByText("fast-app")).toBeTruthy();
    expect(screen.queryByText("slow-app")).toBeNull();
  });

  it("doesn't show a late log tail in another container's modal", async () => {
    const user = userEvent.setup();
    const answer = deferredFetch();
    mount();
    await vi.waitFor(() => expect(opened("slow-env")).toBe("true"));
    await user.click(screen.getByRole("button", { name: /^fast-env/ }));
    await answer("endpoint 2", { containers: [box("app-a"), box("app-b")] });
    const logsOf = (name: string) =>
      within(screen.getByText(name).closest("li")!).getByRole("button", { name: `Logs for ${name}` });
    await user.click(logsOf("app-a"));
    await user.keyboard("{Escape}");
    await user.click(logsOf("app-b"));
    await answer("app-b", { logs: "b says hello" });
    await answer("app-a", { logs: "a says hello" });
    const modal = screen.getByRole("dialog", { name: "Logs — app-b" });
    expect(within(modal).getByText(/b says hello/)).toBeTruthy();
    expect(within(modal).queryByText(/a says hello/)).toBeNull();
  });
});

// #988: read-only, it said to turn actions on "in Settings", where they
// aren't.
describe("PortainerDetail with actions off", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the switch that turns them on, by its name", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    render(
      <MonitorIntegrationContext.Provider value="portainer">
        <ConfirmProvider>
          <PortainerDetail data={data} actionsAllowed={false} />
        </ConfirmProvider>
      </MonitorIntegrationContext.Provider>
    );
    expect(screen.getByRole("link", { name: "Allow actions from the dashboard" }).getAttribute("href")).toBe(
      "/admin/integrations?edit=portainer&section=dashboard"
    );
    expect(screen.queryByText(/in Settings/)).toBeNull();
  });
});

// #869's review: closing the environment took the failure's row away, and
// the message with it.
describe("PortainerDetail's refused action", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is said in the container's row, and under the heading once its environment is closed", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/monitor/action"
          ? Response.json({ error: "HTTP 409" }, { status: 502 })
          : url.includes("/containers")
            ? Response.json({ containers: [{ ...box("plex"), state: "exited", status: "Exited (0)" }] })
            : Response.json({})
      )
    );
    mount();
    await user.click(await screen.findByRole("button", { name: "Start plex" }));
    const said = "Portainer didn't start plex: it answered 409";
    expect((await within(screen.getByText("plex").closest("li")!).findByRole("alert")).textContent).toBe(said);
    await user.click(screen.getByRole("button", { name: /^slow-env/ }));
    expect(screen.queryByText("plex")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(said);
  });
});

// Opened in an outage on what it last had (#1138), its first environment's
// list couldn't be read, and said so long after Portainer was back.
describe("PortainerDetail back from an outage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the open environment's list again with the page's numbers", async () => {
    let up = false;
    vi.stubGlobal("fetch", vi.fn(async () => (up ? Response.json({ containers: [box("plex")] }) : Response.json({ error: "Couldn't connect" }, { status: 502 }))));
    const page = (d: PortainerDetailData) => (
      <ConfirmProvider>
        <PortainerDetail data={d} actionsAllowed />
      </ConfirmProvider>
    );
    const { rerender } = render(page(data));
    expect(await screen.findByText(/Couldn't connect/)).toBeTruthy();
    up = true;
    rerender(page({ ...data }));
    expect(await screen.findByText("plex")).toBeTruthy();
    expect(screen.queryByText(/Couldn't connect/)).toBeNull();
  });

  // Beside figures that were read again, a container stopped elsewhere was
  // still "Up 2 hours", with its Stop button.
  it("reads the open list again at each refresh, and keeps the last one when it can't", async () => {
    const lists = [
      Response.json({ containers: [box("plex")] }),
      Response.json({ containers: [{ ...box("plex"), state: "exited", status: "Exited (0)", health: "other" }] }),
      Response.json({ error: "Couldn't connect" }, { status: 502 }),
    ];
    const asked = vi.fn(async (url: string) => (url.includes("/containers?") ? lists.shift()! : Response.json({ figures: {} })));
    vi.stubGlobal("fetch", asked);
    const page = (d: PortainerDetailData) => (
      <ConfirmProvider>
        <PortainerDetail data={d} actionsAllowed />
      </ConfirmProvider>
    );
    const { rerender } = render(page(data));
    expect(await screen.findByRole("button", { name: "Stop plex" })).toBeTruthy();
    rerender(page({ ...data }));
    expect(await screen.findByRole("button", { name: "Start plex" })).toBeTruthy();
    rerender(page({ ...data }));
    await waitFor(() => expect(lists).toHaveLength(0));
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Start plex" })).toBeTruthy();
    expect(screen.queryByText(/Couldn't connect/)).toBeNull();
  });

  it("counts its containers by the list it read, not by Portainer's last count", async () => {
    const containers = Array.from({ length: 22 }, (_, i) => box(`app-${i + 1}`));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ containers })));
    render(
      <ConfirmProvider>
        <PortainerDetail data={{ ...data, endpoints: [{ ...env(1, "slow-env"), total: 25 }] }} actionsAllowed />
      </ConfirmProvider>
    );
    expect(await screen.findByRole("button", { name: "Show all 22" })).toBeTruthy();
  });
});

// #1138: the list was read again after each action, and went back to
// "Loading…" and its first containers while it was.
describe("PortainerDetail after an action", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the list, and what was looked for in it, while it's read again", async () => {
    const user = userEvent.setup();
    const containers = [
      ...Array.from({ length: 30 }, (_, i) => box(`app-${i + 1}`)),
      { ...box("web"), status: "Up 1 hour (unhealthy)", health: "unhealthy" as const },
      { ...box("plex"), state: "exited", status: "Exited (0)", health: "other" as const },
    ];
    let again: (r: Response) => void = () => {};
    let lists = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.includes("/containers?") && lists++ > 0
          ? new Promise<Response>((r) => (again = r))
          : Promise.resolve(Response.json(url.includes("/containers?") ? { containers } : { ok: true }))
      )
    );
    mount();
    // One failing its health check is first, and red.
    const first = (await screen.findByText("web")).closest("li")!;
    expect(first.parentElement!.firstElementChild).toBe(first);
    expect(first.querySelector(".bg-status-down")).not.toBeNull();
    const search = screen.getByRole("searchbox", { name: "Filter containers" });
    await user.type(search, "plex");
    await user.click(screen.getByRole("button", { name: "Start plex" }));
    expect(await screen.findByText("Started")).toBeTruthy();
    expect(search.isConnected).toBe(true);
    await act(async () => again(Response.json({ containers: containers.map((c) => (c.name === "plex" ? { ...box("plex") } : c)) })));
    expect(screen.getByRole("button", { name: "Stop plex" })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe("plex");
  });
});
