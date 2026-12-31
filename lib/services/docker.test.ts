import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startFakeServices } from "../../scripts/fake-services.mjs";
import {
  DOCKER_CONTAINER_CAP,
  PROXY_REFUSED,
  dockerContainerLogs,
  dockerPortsHost,
  getDockerDetail,
  getDockerSnapshot,
  listDockerServices,
  mapDockerContainers,
  probeDocker,
  restartDockerContainer,
  startDockerContainer,
  stopDockerContainer,
} from "./docker";

// A Docker host read through a socket proxy (#650).

const ID = "a".repeat(64);
const row = (name: string, state: string, status: string, extra: Record<string, unknown> = {}) => ({
  Id: ID,
  Names: [`/${name}`],
  Image: `example/${name}:latest`,
  State: state,
  Status: status,
  ...extra,
});

describe("mapDockerContainers", () => {
  it("counts running, stopped and unhealthy, and reads each container's health", () => {
    const { totals, containers } = mapDockerContainers([
      row("web", "running", "Up 2 hours (healthy)", { Labels: { "com.docker.compose.project": "site", "com.docker.compose.service": "web" } }),
      row("worker", "running", "Up 5 minutes (unhealthy)"),
      row("job", "exited", "Exited (0) 2 hours ago"),
      row("db", "exited", "Exited (137) 4 minutes ago"),
      row("fresh", "created", "Created"),
      row("paused", "paused", "Up 1 hour (Paused)"),
    ]);
    expect(totals).toEqual({ running: 2, stopped: 3, unhealthy: 1, total: 6 });
    const by = Object.fromEntries(containers.map((c) => [c.name, c]));
    expect(by.web).toMatchObject({ id: ID, project: "site", image: "example/web:latest", health: "ok" });
    expect(by.worker.health).toBe("unhealthy");
    expect(by.job).toMatchObject({ health: "other", exitCode: 0 });
    expect(by.db).toMatchObject({ health: "stopped", exitCode: 137 });
    expect(by.paused.health).toBe("other");
    // By name.
    expect(containers.map((c) => c.name)).toEqual(["db", "fresh", "job", "paused", "web", "worker"]);
  });

  // #1528.
  it("counts those that keep restarting, whatever their state is just then", async () => {
    const waiting = row("db", "restarting", "Restarting (1) 12 seconds ago");
    expect(mapDockerContainers([waiting]).totals).toEqual({ running: 0, stopped: 0, unhealthy: 0, total: 1 });
    const { totals, containers } = mapDockerContainers([waiting, row("web", "running", "Up 2 hours", { Id: "b".repeat(64) })], new Set([ID]));
    expect(totals).toEqual({ running: 1, stopped: 0, unhealthy: 0, total: 2, restarting: 1 });
    expect(containers[0]).toMatchObject({ name: "db", health: "restarting", exitCode: 1 });
    // From the list itself, with nothing asked of the container.
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json([waiting]));
    vi.stubGlobal("fetch", fetchMock);
    expect((await getDockerSnapshot({ url: "http://loops:2375" })).totals.restarting).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("keeps none of the labels but the compose project", () => {
    const [c] = mapDockerContainers([row("x", "running", "Up", { Labels: { SECRET_TOKEN: "hunter2", "com.docker.compose.project": "p" } })]).containers;
    expect(JSON.stringify(c)).not.toContain("hunter2");
  });

  it("lists as many as the cap and counts them all", () => {
    const many = Array.from({ length: DOCKER_CONTAINER_CAP + 20 }, (_, i) => row(`c${String(i).padStart(4, "0")}`, "running", "Up"));
    const { totals, containers } = mapDockerContainers(many);
    expect(totals.total).toBe(DOCKER_CONTAINER_CAP + 20);
    expect(containers).toHaveLength(DOCKER_CONTAINER_CAP);
  });

  it("reads nothing from what isn't a list", () => {
    expect(mapDockerContainers({ message: "page not found" })).toEqual({ totals: { running: 0, stopped: 0, unhealthy: 0, total: 0 }, containers: [] });
  });
});

describe("dockerPortsHost", () => {
  it("takes the address the admin names, as a name or a URL", () => {
    expect(dockerPortsHost("192.168.1.10", "http://socket-proxy:2375")).toBe("192.168.1.10");
    expect(dockerPortsHost(" http://nas.lan:9000 ", "http://socket-proxy:2375")).toBe("nas.lan");
  });

  it("else the proxy's own, when a browser can use it", () => {
    expect(dockerPortsHost(undefined, "http://192.168.1.10:2375")).toBe("192.168.1.10");
    expect(dockerPortsHost("", "http://docker.home.lan:2375")).toBe("docker.home.lan");
  });

  it("has none for a container's name or this machine", () => {
    expect(dockerPortsHost(undefined, "http://socket-proxy:2375")).toBe("");
    expect(dockerPortsHost(undefined, "http://localhost:2375")).toBe("");
    expect(dockerPortsHost(undefined, "http://127.0.0.1:2375")).toBe("");
  });
});

describe("the sample socket proxy", () => {
  let server: { base: string; close: () => Promise<void> };
  beforeAll(async () => {
    server = await startFakeServices();
  });
  afterAll(() => server.close());
  const cfg = () => ({ url: `${server.base}/docker` });

  it("reads the host's containers and the engine's version", async () => {
    const detail = await getDockerDetail(cfg());
    expect(detail.version).toBe("28.1.1");
    expect(detail.totals.unhealthy).toBe(1);
    expect(detail.containers.find((c) => c.name === "zigbee2mqtt")?.health).toBe("unhealthy");
  });

  it("names what answered on Test connection", async () => {
    expect(await probeDocker(cfg())).toEqual({ ok: true, detail: expect.stringMatching(/^Docker 28\.1\.1: \d+ containers$/) });
  });

  it("starts and restarts a container, and names the setting a refused stop needs", async () => {
    const kuma = (await getDockerSnapshot(cfg())).containers.find((c) => c.name === "uptime-kuma")!;
    expect(kuma.state).toBe("exited");
    await startDockerContainer(cfg(), kuma.id);
    expect((await getDockerSnapshot(cfg())).containers.find((c) => c.name === "uptime-kuma")?.state).toBe("running");
    await restartDockerContainer(cfg(), kuma.id);
    await expect(stopDockerContainer(cfg(), kuma.id)).rejects.toThrow(PROXY_REFUSED.stop);
    await expect(startDockerContainer(cfg(), "b".repeat(64))).rejects.toThrow("No such container");
  });

  it("tails a container's logs", async () => {
    const { containers } = await getDockerSnapshot(cfg());
    expect(await dockerContainerLogs(cfg(), containers[0].id)).toContain("Listening on");
  });

  it("lists the labels and ports for discovery", async () => {
    const listed = await listDockerServices(cfg());
    expect(listed.find((c) => c.name === "homeassistant")).toMatchObject({
      labels: expect.objectContaining({ "homepage.name": "Home Assistant" }),
      ports: [{ public: 8123, private: 8123, type: "tcp" }],
    });
  });
});

describe("a proxy that refuses", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: string) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(status === 304 ? null : body, { status, headers: { "content-type": status === 403 ? "text/html" : "application/json" } })));
  const cfg = { url: "http://socket-proxy:2375" };

  it("says to set CONTAINERS=1 when it won't list them", async () => {
    answer(403, "<html><body><h1>403 Forbidden</h1></body></html>");
    expect(await probeDocker(cfg)).toEqual({ ok: false, error: PROXY_REFUSED.list });
    await expect(dockerContainerLogs(cfg, ID)).rejects.toThrow(PROXY_REFUSED.list);
  });

  it("names the setting for each action", async () => {
    answer(403, "Forbidden");
    await expect(startDockerContainer(cfg, ID)).rejects.toThrow("ALLOW_START=1");
    await expect(stopDockerContainer(cfg, ID)).rejects.toThrow("ALLOW_STOP=1");
    await expect(restartDockerContainer(cfg, ID)).rejects.toThrow("ALLOW_RESTARTS=1");
  });

  it("takes a container that's already started as done", async () => {
    answer(304, "");
    await expect(startDockerContainer(cfg, ID)).resolves.toBeUndefined();
  });

  it("passes on what Docker said when it fails", async () => {
    answer(500, JSON.stringify({ message: "driver failed programming external connectivity: port is already allocated" }));
    await expect(startDockerContainer(cfg, ID)).rejects.toThrow("Docker said: driver failed programming external connectivity: port is already allocated");
  });

  it("says when the address isn't Docker's", async () => {
    answer(200, JSON.stringify({ status: "ok" }));
    expect(await probeDocker(cfg)).toEqual({ ok: false, error: "Not a Docker API: check the address" });
  });
});
