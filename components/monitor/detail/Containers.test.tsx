import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ContainerFigures, HostFigures } from "@/lib/services/container-figures";
import Containers, { CONTAINERS_SHOWN, type ListedContainer } from "./Containers";

// A page's list of containers (#1138), as Docker, Portainer and Unraid
// show it.

const box = (name: string, over: Partial<ListedContainer> = {}): ListedContainer => ({
  id: `id-${name}`,
  name,
  state: "running",
  status: "Up 3 days",
  health: "ok",
  ...over,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => box(`app-${String(i + 1).padStart(3, "0")}`));
const idle = { busy: new Set<string>(), error: null, failed: null, done: null };
const names = () => screen.getAllByRole("listitem").flatMap((li) => li.querySelector("p")?.textContent ?? []);

describe("Containers", () => {
  it("shows a short list whole, with nothing to filter", () => {
    render(<Containers containers={many(CONTAINERS_SHOWN)} total={CONTAINERS_SHOWN} acting={idle} />);
    expect(names()).toHaveLength(CONTAINERS_SHOWN);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  // #1476: a tablet upright cut a name beside its buttons, and a finger gets no
  // tooltip.
  it("shows a name whole where there's only a finger to press it", () => {
    render(<Containers containers={[box("immich-machine-learning")]} total={1} acting={idle} />);
    const name = screen.getByText("immich-machine-learning").className.split(" ");
    expect(name).toContain("@md:pointer-coarse:[overflow-wrap:anywhere]");
    expect(name).toContain("@md:not-pointer-coarse:truncate");
    expect(name).not.toContain("@md:truncate");
  });

  it("cuts a long one short, but never what may need fixing", async () => {
    const user = userEvent.setup();
    const list = [
      ...many(140),
      box("db", { state: "exited", status: "Exited (137) 1 hour ago", health: "stopped" }),
      box("job", { state: "exited", status: "Exited (0) 1 hour ago", health: "other" }),
      box("loop", { state: "restarting", status: "Restarting (1) 5 seconds ago", health: "other" }),
      box("web", { status: "Up 1 hour (unhealthy)", health: "unhealthy" }),
    ];
    render(<Containers containers={list} total={list.length} acting={idle} />);
    expect(names()).toHaveLength(CONTAINERS_SHOWN);
    // The one failing its health check is first, then the others in trouble.
    expect(names().slice(0, 4)).toEqual(["web", "db", "loop", "app-001"]);
    await user.click(screen.getByRole("button", { name: "Show all 144" }));
    expect(names()).toHaveLength(144);
    await user.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(names()).toHaveLength(CONTAINERS_SHOWN);
  });

  // #1528.
  it("lists one that keeps restarting with those in trouble, and says so", () => {
    const list = [
      ...many(3),
      box("db", { state: "exited", status: "Exited (137) 1 hour ago", health: "stopped" }),
      box("api", { state: "running", status: "Up 14 seconds", health: "restarting" }),
      box("queue", { state: "restarting", status: "Restarting (1) 12 seconds ago", health: "restarting", project: "shop" }),
    ];
    render(<Containers containers={list} total={list.length} acting={idle} />);
    expect(names()).toEqual(["api", "queue", "db", "app-001", "app-002", "app-003"]);
    expect(screen.getByText("api").nextElementSibling?.textContent).toBe("Keeps restarting · Up 14 seconds");
    expect(screen.getByText("queue").nextElementSibling?.textContent).toBe("Keeps restarting · shop · Exit code 1, 12 seconds ago");
  });

  it("shows every one in trouble, however many", () => {
    const list = [...many(5), ...Array.from({ length: 30 }, (_, i) => box(`bad-${i}`, { state: "exited", status: "Exited (1) 1 hour ago", health: "stopped" }))];
    render(<Containers containers={list} total={35} acting={idle} />);
    expect(names()).toHaveLength(30);
  });

  it("finds one by its name, its image or its project", async () => {
    const user = userEvent.setup();
    const list = [...many(40), box("zigbee", { image: "koenkk/zigbee2mqtt:latest", project: "home" })];
    render(<Containers containers={list} total={list.length} acting={idle} />);
    const search = screen.getByRole("searchbox", { name: "Filter containers" });
    for (const q of ["ZIG", "koenkk", "home"]) {
      await user.clear(search);
      await user.type(search, q);
      expect(names()).toEqual(["zigbee"]);
    }
    expect(screen.getByText("1 of 41 containers")).toBeTruthy();
    await user.clear(search);
    await user.type(search, "nextcloud");
    expect(screen.getByText("No container matches “nextcloud”.")).toBeTruthy();
  });

  it("keeps the row that says why its action failed, past the end of a short list", () => {
    const list = many(60);
    render(<Containers containers={list} total={60} acting={{ ...idle, failed: "id-app-055", error: "Docker didn't stop app-055." }} />);
    const row = screen.getByText("app-055").closest("li")!;
    expect(within(row).getByRole("alert").textContent).toBe("Docker didn't stop app-055.");
  });

  it("says in its row, and to a screen reader, what an action did", () => {
    const done = { key: "id-plex", did: "Restarted", said: "Restarted plex" };
    render(<Containers containers={[box("plex"), box("sonarr")]} total={2} acting={{ ...idle, done }} />);
    expect(screen.getByRole("status").textContent).toBe("Restarted plex");
    expect(screen.getByText("plex").closest("li")!.textContent).toContain("Restarted · Up 3 days");
    expect(screen.getByText("sonarr").closest("li")!.textContent).not.toContain("Restarted");
  });

  it("has two actions or more in a menu too, for where a phone hasn't the room, and one alone as a button", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const list = [box("plex"), box("backup", { state: "exited", status: "Exited (0) 1 hour ago", health: "other" })];
    render(<Containers containers={list} total={2} acting={idle} onAction={onAction} />);
    await user.click(screen.getByRole("button", { name: "More for plex" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Restart", "Stop"]);
    await user.click(screen.getByRole("menuitem", { name: "Stop" }));
    expect(onAction).toHaveBeenCalledWith("stop", list[0]);
    expect(screen.queryByRole("button", { name: "More for backup" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Start backup" }));
    expect(onAction).toHaveBeenLastCalledWith("start", list[1]);
  });

  // One that keeps restarting had only Start.
  it("offers to restart or stop one that's paused or keeps restarting", () => {
    const list = [box("loop", { state: "restarting", health: "other" }), box("held", { state: "paused", health: "other" })];
    render(<Containers containers={list} total={2} acting={idle} onAction={() => {}} />);
    for (const name of ["loop", "held"]) {
      expect(screen.getByRole("button", { name: `Restart ${name}` })).toBeTruthy();
      expect(screen.getByRole("button", { name: `Stop ${name}` })).toBeTruthy();
      expect(screen.queryByRole("button", { name: `Start ${name}` })).toBeNull();
    }
  });

  it("keeps the keyboard in the row whose button an action took away", async () => {
    const user = userEvent.setup();
    const off = box("backup", { state: "exited", status: "Exited (0) 1 hour ago", health: "other" });
    const props = { total: 2, acting: idle, onAction: () => {} };
    const { rerender } = render(<Containers containers={[box("plex"), off]} {...props} />);
    await user.click(screen.getByRole("button", { name: "Start backup" }));
    rerender(<Containers containers={[box("plex"), box("backup")]} {...props} />);
    await waitFor(() => expect(screen.getByText("backup").closest("li")!.contains(document.activeElement)).toBe(true));
    // Left for the page itself, it stays left.
    await user.click(screen.getByRole("button", { name: "Stop backup" }));
    (document.activeElement as HTMLElement).blur();
    await new Promise((r) => requestAnimationFrame(r));
    rerender(<Containers containers={[box("plex"), off]} {...props} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps one that's well again where it was acted on, far down the list", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const db = box("db", { state: "exited", status: "Exited (137) 1 hour ago", health: "stopped" });
    const bad = Array.from({ length: 25 }, (_, i) => box(`bad-${i}`, { state: "exited", status: "Exited (1) 1 hour ago", health: "stopped" }));
    const list = [...many(40), ...bad, db];
    const { rerender } = render(<Containers containers={list} total={66} acting={idle} onAction={onAction} />);
    expect(names().at(-1)).toBe("db");
    await user.click(screen.getByRole("button", { name: "Start db" }));
    // Said alone until its status is read again, which was from before.
    const done = { key: "id-db", did: "Started", said: "Started db" };
    rerender(<Containers containers={list} total={66} acting={{ ...idle, done }} onAction={onAction} />);
    const row = () => screen.getByText("db").closest("li")!;
    expect(row().textContent).toContain("Started");
    expect(row().textContent).not.toContain("Exited");
    const well = [...many(40), ...bad, box("db", { status: "Up 1 second" })];
    rerender(<Containers containers={well} total={66} acting={{ ...idle, done }} onAction={onAction} />);
    expect(row().textContent).toContain("Started · Up 1 second");
    // And once that's no longer said.
    rerender(<Containers containers={well} total={66} acting={idle} onAction={onAction} />);
    expect(row().textContent).toContain("Up 1 second");
    expect(names()).toHaveLength(26);
    expect(names().at(-1)).toBe("db");
  });

  it("says each of two under way at once", async () => {
    const user = userEvent.setup();
    const list = [box("plex"), box("sonarr")];
    const { rerender } = render(<Containers containers={list} total={2} acting={idle} onAction={() => {}} />);
    for (const name of ["plex", "sonarr"]) {
      await user.click(screen.getByRole("button", { name: `More for ${name}` }));
      await user.click(screen.getByRole("menuitem", { name: "Restart" }));
    }
    rerender(<Containers containers={list} total={2} acting={{ ...idle, busy: new Set(["id-plex", "id-sonarr"]) }} onAction={() => {}} />);
    expect(screen.getAllByText("Restarting…")).toHaveLength(2);
  });
});

// #1445: what each running one takes, read by itself once the list is there.
describe("Containers' figures", () => {
  const MIB = 1024 ** 2;
  const list = [box("web"), box("db"), box("cache"), box("job", { state: "exited", status: "Exited (0) 1 hour ago", health: "other" })];
  // An answer to each asking, and what was asked.
  const answers = (figures: Record<string, ContainerFigures> | null, over: Partial<HostFigures> = {}) => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return figures ? Response.json({ figures: Object.fromEntries(Object.entries(figures).map(([name, f]) => [`id-${name}`, f])), ...over }) : Response.json({ error: "no" }, { status: 502 });
      })
    );
    return asked;
  };
  const three = { web: { cpu: 0.42, memory: 96 * MIB }, db: { cpu: 212.4, memory: 40 * MIB }, cache: { cpu: 18.6, memory: 612 * MIB } };
  const page = (over: { containers?: ListedContainer[]; reading?: unknown; endpoint?: number } = {}) => {
    const { containers = list, reading = 1, endpoint } = over;
    return <Containers containers={containers} total={containers.length} acting={idle} figuresFrom={{ integration: "box", endpoint, reading }} />;
  };
  const takes = (name: string) => screen.getByText(name).closest("li")!.textContent!.replace(/\s+/g, " ");

  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("are in each running one's row, once they come, and the list before them", async () => {
    const asked = answers(three, { cpus: 16, memory: 63 * 1024 * MIB });
    render(page());
    expect(names()).toEqual(["web", "db", "cache", "job"]);
    await waitFor(() => expect(takes("web")).toContain("0.4% CPU96 MiB of memory"));
    expect(takes("db")).toContain("212% CPU40 MiB of memory");
    expect(takes("job")).toBe("jobExited (0) 1 hour ago");
    // What it's a percentage of, before the list.
    const about = screen.getByText("100% is all of one CPU. This host has 16 CPUs and 63 GiB of memory.");
    expect(about.compareDocumentPosition(screen.getByText("web"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(asked).toEqual([`/api/monitor/box/figures?shown=${["id-web", "id-db", "id-cache"].join("%2C")}`]);
  });

  it("are what the list goes by when it's asked to, the most first, now and the next time", async () => {
    const user = userEvent.setup();
    answers(three);
    const { unmount } = render(page());
    await waitFor(() => expect(takes("web")).toContain("CPU96"));
    const sorts = within(screen.getByRole("group", { name: "Sort containers" }));
    await user.click(sorts.getByRole("button", { name: "CPU" }));
    expect(names()).toEqual(["db", "cache", "web", "job"]);
    await user.click(sorts.getByRole("button", { name: "Memory" }));
    expect(names()).toEqual(["cache", "web", "db", "job"]);
    unmount();
    render(page());
    await waitFor(() => expect(names()).toEqual(["cache", "web", "db", "job"]));
    await user.click(screen.getByRole("button", { name: "Status" }));
    expect(names()).toEqual(["web", "db", "cache", "job"]);
  });

  // Someone who had read of them hunted for them (#1445's try-out).
  it("leave the list as it was where they're refused, and a line says why", async () => {
    window.localStorage.setItem("ctrlcenter:container-sort", "cpu");
    for (const [endpoint, why] of [[undefined, "The socket proxy doesn’t pass on what each container takes, so there’s no CPU or memory here."], [2, "Portainer refuses what each container takes, so there’s no CPU or memory here."]] as const) {
      answers({}, { none: "refused" });
      const { unmount } = render(page({ endpoint }));
      expect((await screen.findByText(why)).getAttribute("role")).toBe("status");
      expect(screen.queryByRole("group", { name: "Sort containers" })).toBeNull();
      expect(names()).toEqual(["web", "db", "cache", "job"]);
      expect(takes("web")).toBe("webUp 3 days");
      expect(screen.queryByRole("alert")).toBeNull();
      unmount();
    }
  });

  // CPU lit up and nothing changed; seconds later the row was gone.
  it("are said to be on their way, and the choice stays where they're late", async () => {
    const user = userEvent.setup();
    let answer: (r: Response) => void;
    const asked = vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => (answer = resolve)));
    vi.stubGlobal("fetch", asked);
    const { rerender } = render(page());
    const cpu = screen.getByRole("button", { name: "CPU" });
    await user.click(cpu);
    expect(screen.getByText("Reading what each container takes…").getAttribute("role")).toBe("status");
    await waitFor(() => expect(asked.mock.lastCall![0]).toContain("all=1"));
    await act(async () => answer(Response.json({ figures: {}, cpus: null, memory: null, none: "unanswered" })));
    expect(await screen.findByText("Docker didn’t say what each container takes. It’s asked again at each refresh.")).toBeTruthy();
    expect(document.activeElement).toBe(cpu);
    expect(cpu.getAttribute("aria-pressed")).toBe("true");
    answers(three);
    rerender(page({ reading: 2 }));
    await waitFor(() => expect(names()).toEqual(["db", "cache", "web", "job"]));
  });

  it("show the busiest in the order the page opens in, however long the list", async () => {
    const containers = [...many(60), box("loud"), box("louder"), box("quiet"), box("job", { state: "exited", status: "Exited (137) 1 hour ago", health: "stopped" })];
    answers({ ...Object.fromEntries(many(60).map((c, i) => [c.name, { cpu: i / 100, memory: MIB }])), "app-002": { cpu: 60, memory: MIB }, loud: { cpu: 143, memory: MIB }, louder: { cpu: 800, memory: MIB }, quiet: { cpu: 55, memory: MIB } });
    render(page({ containers }));
    await waitFor(() => expect(names().slice(-2)).toEqual(["loud", "louder"]));
    // The three that take the most, as far as they take half a CPU.
    const strong = [...document.querySelectorAll("li .font-semibold")].map((el) => [el.closest("li")!.querySelector("p")!.textContent, el.textContent]);
    expect(strong).toEqual([["app-002", "60%"], ["loud", "143%"], ["louder", "800%"]]);
    expect(names()[0]).toBe("job");
    expect(screen.getByText("And 41 more.")).toBeTruthy();
  });

  it("say how many there are between the busiest and those that are stopped", async () => {
    window.localStorage.setItem("ctrlcenter:container-sort", "cpu");
    answers(Object.fromEntries(many(56).map((c, i) => [c.name, { cpu: i + 0.04, memory: MIB }])));
    render(page({ containers: [...many(56), box("db", { state: "exited", status: "Exited (137) 1 hour ago", health: "stopped" })] }));
    await waitFor(() => expect(names()[0]).toBe("app-056"));
    const rows = screen.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent ?? li.textContent);
    expect(rows.slice(-3)).toEqual(["app-037", "And 36 more.", "db"]);
    // All of them, and none is left out.
    await userEvent.setup().click(screen.getByRole("button", { name: "Show all 57" }));
    expect(screen.queryByText(/^And/)).toBeNull();
    // One way of writing them.
    expect(["app-001", "app-002", "app-011"].map((n) => /[\d.]+%/.exec(takes(n).slice(n.length))![0].replace("days", ""))).toEqual(["0.0%", "1.0%", "10%"]);
  });

  it("offer no order by what a host doesn't count, as a Raspberry Pi may not its memory", async () => {
    window.localStorage.setItem("ctrlcenter:container-sort", "memory");
    answers({ web: { cpu: 1, memory: null }, db: { cpu: 2, memory: null } });
    render(page());
    await waitFor(() => expect(takes("web")).toContain("1.0% CPU"));
    const sorts = within(screen.getByRole("group", { name: "Sort containers" })).getAllByRole("button");
    expect(sorts.map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["Status", "true"], ["CPU", "false"]]);
    expect(names()).toEqual(["web", "db", "cache", "job"]);
  });

  it("are read again with the page, and the last ones stay when that fails", async () => {
    const asked = answers({ ...three, cache: { cpu: null, memory: 612 * MIB } });
    const { rerender } = render(page());
    await waitFor(() => expect(takes("cache")).toBe("cacheUp 3 days612 MiB of memory"));
    // The same reading of the page, drawn again, asks nothing.
    rerender(page());
    expect(asked).toHaveLength(1);
    const failed = answers(null);
    rerender(page({ reading: 2 }));
    await waitFor(() => expect(failed).toHaveLength(1));
    expect(takes("web")).toContain("0.4% CPU");
    answers({ web: { cpu: 3, memory: null } });
    rerender(page({ reading: 3 }));
    await waitFor(() => expect(takes("web")).toBe("webUp 3 days3.0% CPU"));
  });

  it("are asked for by those on the screen, and of every one to list them by it, in an environment of Portainer's too", async () => {
    const user = userEvent.setup();
    const containers = Array.from({ length: 60 }, (_, i) => box(String(i).padStart(3, "0"), { id: `${String(i).padStart(12, "0")}${"f".repeat(52)}` }));
    const asked = answers({});
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      asked.push(url);
      return Response.json({ figures: Object.fromEntries(containers.slice(0, url.includes("all=1") ? 60 : 20).map((c, i) => [c.id, { cpu: i, memory: MIB }])) });
    }));
    render(page({ containers, endpoint: 2 }));
    await waitFor(() => expect(takes("019")).toContain("19% CPU"));
    const first = new URL(asked[0], "http://home.lan");
    expect(first.pathname).toBe("/api/monitor/portainer/figures");
    expect([first.searchParams.get("integration"), first.searchParams.get("endpoint")]).toEqual(["box", "2"]);
    expect(first.searchParams.get("shown")!.split(",")).toEqual(containers.slice(0, 20).map((c) => c.id.slice(0, 12)));
    await user.click(screen.getByRole("button", { name: "CPU" }));
    await waitFor(() => expect(names()[0]).toBe("059"));
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("all=1");
  });

  it("aren't asked for where there's nowhere to, as on an Unraid's page", () => {
    const asked = answers(three);
    render(<Containers containers={list} total={4} acting={idle} />);
    expect(screen.queryByRole("group", { name: "Sort containers" })).toBeNull();
    expect(asked).toEqual([]);
  });
});
