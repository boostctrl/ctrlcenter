import { afterEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { FAKE_KEY, acceptWebSocket, truenasRpc } from "../../scripts/fake-services.mjs";
import { diskMetric } from "../disk-metric";
import { log } from "../log";
import { SERVICE_MAX_BYTES } from "./http";
import {
  getTruenasSnapshot,
  getTruenasDetail,
  probeTruenas,
  mapTruenasPools,
  mapTruenasApps,
  mapTruenasAlerts,
  TRUENAS_ALERT_CAP,
  TRUENAS_APP_CAP,
  mapTruenasSystem,
  mapTruenasMemory,
  mapTruenasPoolDetail,
  mapTruenasDisks,
  REVOKED_OVER_HTTP,
  KEY_EXPIRED,
  mapTruenasListings,
  mapTruenasAddresses,
  listTruenasApps,
} from "./truenas";

// Over REST: the address has no WebSocket API (nothing listens there; the
// REST answers are stubbed), as on a TrueNAS older than 25.04 (#230).
const CFG = { url: "http://127.0.0.1:9/", apiKey: "1-abcdef" };
const HTTPS = "https://127.0.0.1:9";

const POOLS = [
  {
    name: "tank",
    status: "ONLINE",
    healthy: true,
    size: "8000000000000",
    allocated: "2000000000000",
    free: "6000000000000",
  },
  {
    name: "backup",
    status: "DEGRADED",
    healthy: false,
    size: 4000000000000,
    allocated: 3800000000000,
    free: 200000000000,
  },
];

const ALERTS = [
  { uuid: "a1b2", level: "CRITICAL", formatted: "Pool backup is DEGRADED", dismissed: false },
  { id: 7, level: "WARNING", formatted: "SMART: disk sda has 1 bad sector", dismissed: false },
  { level: "INFO", formatted: "Scrub finished", dismissed: false },
  { level: "CRITICAL", formatted: "Old dismissed alert", dismissed: true },
];

const APPS = [
  { name: "jellyfin", state: "RUNNING", upgrade_available: false, active_workloads: { containers: 1 } },
  { name: "sonarr", state: "STOPPED", upgrade_available: true, active_workloads: { containers: 0 } },
  {
    name: "immich",
    state: "CRASHED",
    upgrade_available: false,
    active_workloads: {
      container_details: [
        { service_name: "immich_server", image: "ghcr.io/immich/server:v1.100", state: "exited" },
        { service_name: "immich_redis", image: "redis:7", state: "running" },
        { id: "abc123", state: "running" },
      ],
    },
  },
];

function stubApi(opts: {
  pools?: unknown;
  apps?: unknown;
  alerts?: unknown;
  info?: unknown;
  fail?: (url: string) => number | null;
}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const failStatus = opts.fail?.(url) ?? null;
    if (failStatus) return new Response("nope", { status: failStatus });
    if (url.includes("/api/v2.0/pool")) {
      return new Response(JSON.stringify(opts.pools ?? POOLS));
    }
    if (url.includes("/api/v2.0/app")) {
      return new Response(JSON.stringify(opts.apps ?? APPS));
    }
    if (url.includes("/api/v2.0/alert/list")) {
      return new Response(JSON.stringify(opts.alerts ?? ALERTS));
    }
    if (url.includes("/api/v2.0/system/info")) {
      return new Response(JSON.stringify(opts.info ?? { version: "TrueNAS-SCALE-24.04" }));
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getTruenasSnapshot over REST (a TrueNAS without the WebSocket API)", () => {
  it("maps pools and active alerts", async () => {
    const fetchMock = stubApi({});
    const snap = await getTruenasSnapshot(CFG);
    expect(snap.pools).toEqual([
      { name: "tank", status: "ONLINE", healthy: true, usedRatio: 0.25, free: 6000000000000 },
      { name: "backup", status: "DEGRADED", healthy: false, usedRatio: 0.95, free: 200000000000 },
    ]);
    // Each by TrueNAS's own id: its uuid, else its id (#540).
    expect(snap.alerts).toEqual([
      { id: "a1b2", level: "critical", message: "Pool backup is DEGRADED" },
      { id: "7", level: "warning", message: "SMART: disk sda has 1 bad sector" },
    ]);
    expect(snap.unread).toBeUndefined();
    // The API key rides a Bearer header.
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBe("Bearer 1-abcdef");
  });

  it("shows pools even when the alert list fails", async () => {
    stubApi({ fail: (url) => (url.includes("/alert/list") ? 500 : null) });
    const snap = await getTruenasSnapshot(CFG);
    expect(snap.pools).toHaveLength(2);
    expect(snap.alerts).toEqual([]);
    // An empty list that wasn't read isn't every alert resolved (#540).
    expect(snap.unread).toEqual(["alerts"]);
  });

  it("maps apps with not-running ones first", async () => {
    stubApi({});
    const snap = await getTruenasSnapshot(CFG);
    expect(snap.apps).toEqual([
      { name: "sonarr", state: "STOPPED", running: false, upgradeAvailable: true, containers: 0, containerList: [] },
      {
        name: "immich",
        state: "CRASHED",
        running: false,
        upgradeAvailable: false,
        containers: 3,
        containerList: [
          { name: "immich_server", state: "exited", image: "ghcr.io/immich/server:v1.100" },
          { name: "immich_redis", state: "running", image: "redis:7" },
          { name: "abc123", state: "running", image: null },
        ],
      },
      { name: "jellyfin", state: "RUNNING", running: true, upgradeAvailable: false, containers: 1, containerList: [] },
    ]);
  });

  it("returns the full app roster even when the response exceeds the default cap", async () => {
    // Each TrueNAS app object is large; a big roster's body runs past the
    // default 4 MB cap. That must NOT fail the whole fetch — the regression was
    // that a host with many apps showed none (or was truncated).
    const filler = "x".repeat(150 * 1024);
    const bigApps = Array.from({ length: 30 }, (_, i) => ({
      name: `app${i}`,
      state: "RUNNING",
      config: filler,
      active_workloads: {
        container_details: [{ service_name: `svc${i}`, image: "img:1", state: "running" }],
      },
    }));
    const fetchMock = stubApi({ apps: bigApps });
    const snap = await getTruenasSnapshot(CFG);
    expect(snap.apps).toHaveLength(30);
    // The app query carries an explicit limit so an upstream default page size
    // can't silently truncate the roster.
    const appUrl = fetchMock.mock.calls
      .map((c) => String(c[0]))
      .find((u) => u.includes("/api/v2.0/app"));
    expect(appUrl).toContain("limit=");
  });

  it("shows pools even when the apps list fails (older SCALE without /app)", async () => {
    stubApi({ fail: (url) => (url.includes("/api/v2.0/app") ? 404 : null) });
    const snap = await getTruenasSnapshot(CFG);
    expect(snap.pools).toHaveLength(2);
    expect(snap.apps).toEqual([]);
    expect(snap.unread).toEqual(["apps"]);
  });

  // Where the WebSocket API didn't answer either, a refusal is likelier
  // something in front of TrueNAS turning CtrlCenter away — a proxy's access
  // list, a sign-in page — than a wrong key, and says so (#230).
  it("says a refusal may be a proxy's when no WebSocket API answered either", async () => {
    stubApi({ fail: (url) => (url.includes("/api/v2.0/pool") ? 401 : null) });
    await expect(getTruenasSnapshot({ ...CFG, url: `${HTTPS}/` })).rejects.toThrow(
      /^Refused with HTTP 401, and TrueNAS's WebSocket API didn't answer either\. If a proxy is in front of TrueNAS, its access list or sign-in is likely turning CtrlCenter away; otherwise check the API key\.$/
    );
    stubApi({ fail: () => 403 });
    expect(await probeTruenas({ ...CFG, url: HTTPS })).toEqual({
      ok: false,
      error:
        "Refused with HTTP 403, and TrueNAS's WebSocket API didn't answer either. If a proxy is in front of TrueNAS, its access list or sign-in is likely turning CtrlCenter away; otherwise check the API key.",
    });
  });

  it("says a key refused over plain http may have been revoked for it (#560)", async () => {
    const lan = { ...CFG, url: "http://nas.lan" };
    stubApi({ fail: (url) => (url.includes("/api/v2.0/pool") ? 401 : null) });
    await expect(getTruenasSnapshot(lan)).rejects.toThrow(REVOKED_OVER_HTTP);
    stubApi({ fail: () => 403 });
    expect(await probeTruenas(lan)).toEqual({ ok: false, error: REVOKED_OVER_HTTP });
  });
});

describe("mapTruenasPools", () => {
  it("leaves usedRatio null when sizes are missing and marks non-ONLINE unhealthy", () => {
    const pools = mapTruenasPools([{ name: "p", status: "ONLINE", healthy: true }]);
    expect(pools[0].usedRatio).toBeNull();
    expect(pools[0].free).toBeNull();
    // healthy=true but a FAULTED status must still read unhealthy.
    const faulted = mapTruenasPools([{ name: "p", status: "FAULTED", healthy: true }]);
    expect(faulted[0].healthy).toBe(false);
  });
});

describe("mapTruenasApps", () => {
  it("caps the list and treats malformed input as empty", () => {
    const many = Array.from({ length: 65 }, (_, i) => ({ name: `a${i}`, state: "RUNNING" }));
    expect(mapTruenasApps(many)).toHaveLength(TRUENAS_APP_CAP);
    expect(mapTruenasApps("nonsense")).toEqual([]);
    expect(mapTruenasApps([])).toEqual([]);
  });

  it("normalizes state, containers, and the upgrade flag", () => {
    const [app] = mapTruenasApps([
      { name: "  vaultwarden  ", state: "deploying", upgrade_available: true },
    ]);
    expect(app).toEqual({
      name: "vaultwarden",
      state: "DEPLOYING",
      running: false,
      upgradeAvailable: true,
      containers: null,
      containerList: [],
    });
  });

  it("lists containers from active_workloads, capping and falling back for names", () => {
    const [app] = mapTruenasApps([
      {
        name: "app",
        state: "RUNNING",
        active_workloads: {
          container_details: [
            { service_name: "web", image: "nginx", state: "RUNNING" },
            { id: "onlyid" },
            ...Array.from({ length: 30 }, () => ({ service_name: "x" })),
          ],
        },
      },
    ]);
    expect(app.containerList).toHaveLength(20);
    expect(app.containerList[0]).toEqual({ name: "web", state: "running", image: "nginx" });
    // Missing service_name falls back to the id; missing state reads "unknown".
    expect(app.containerList[1]).toEqual({ name: "onlyid", state: "unknown", image: null });
    // The count comes from the detailed list when TrueNAS omits the number.
    expect(app.containers).toBe(20);
  });
});

describe("mapTruenasAlerts", () => {
  it("drops dismissed/INFO and caps the list", () => {
    const many = Array.from({ length: TRUENAS_ALERT_CAP + 5 }, (_, i) => ({
      level: "WARNING",
      formatted: `w${i}`,
    }));
    expect(mapTruenasAlerts(many)).toHaveLength(TRUENAS_ALERT_CAP);
    // Without an id of its own, an alert goes by its message.
    expect(mapTruenasAlerts(many)[3].id).toBe("w3");
    expect(mapTruenasAlerts([{ level: "INFO", formatted: "x" }])).toEqual([]);
  });
});

describe("probeTruenas", () => {
  it("names the version that answered, and that it was the older REST API", async () => {
    stubApi({});
    expect(await probeTruenas(CFG)).toEqual({
      ok: true,
      detail: "TrueNAS TrueNAS-SCALE-24.04, over its older REST API: no WebSocket API answered at this address",
    });
  });

  // TrueNAS revokes a key that signs in to its WebSocket API without https,
  // where REST lets it be: a plain http address on another machine is read
  // over REST, and the key is never offered to the WebSocket API (#230).
  it("reads a plain http address over REST, and says to use https", async () => {
    const fetchMock = stubApi({});
    const ws = vi.spyOn(globalThis, "WebSocket");
    const lan = { ...CFG, url: "http://nas.lan" };
    expect((await getTruenasSnapshot(lan)).pools).toHaveLength(2);
    expect(await probeTruenas(lan)).toEqual({
      ok: true,
      detail: "TrueNAS TrueNAS-SCALE-24.04, over its older REST API: use the https address, as TrueNAS 27 has none",
    });
    expect(ws).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toBe("http://nas.lan/api/v2.0/pool");
  });

  it("folds an unreachable service into the result shape", async () => {
    stubApi({ fail: () => 502 });
    expect(await probeTruenas(CFG)).toEqual({ ok: false, error: "HTTP 502" });
  });
});

describe("the TrueNAS detail's extras (#528)", () => {
  const pools = [
    {
      name: "tank",
      size: 100,
      allocated: 60,
      scan: { function: "SCRUB", state: "FINISHED", end_time: { $date: 1_700_000_000_000 }, errors: 0 },
      topology: { data: [{ type: "MIRROR", children: [{ type: "DISK", disk: "sda" }, { type: "DISK", disk: "sdb" }] }], cache: [] },
    },
    { name: "fast", size: "50", allocated: "10", scan: { function: "RESILVER", state: "SCANNING", end_time: null, errors: 2 } },
    { name: "cold" },
  ];

  it("reads the system, and each pool's size and last scrub", () => {
    expect(mapTruenasSystem({ version: "TrueNAS-SCALE-25.04.1", hostname: "nas", uptime_seconds: 90, cores: 8, physmem: 64, loadavg: [1, 2, 3] })).toEqual({
      version: "TrueNAS-SCALE-25.04.1",
      hostname: "nas",
      model: "",
      uptimeSeconds: 90,
      cores: 8,
      memory: 64,
      load: [1, 2, 3],
    });
    expect(mapTruenasSystem(null)).toBeNull();
    expect(mapTruenasPoolDetail(pools)).toEqual([
      { name: "tank", size: 100, used: 60, scan: { kind: "scrub", state: "finished", at: 1_700_000_000_000, errors: 0 } },
      { name: "fast", size: 50, used: 10, scan: { kind: "resilver", state: "scanning", at: null, errors: 2 } },
      { name: "cold", size: null, used: null, scan: null },
    ]);
  });

  it("splits the memory in use as TrueNAS does, and says nothing of one it can't", () => {
    const report = (name: string, column: string, ...values: (number | null)[]) => ({ name, legend: ["time", column], data: values.map((v, i) => [i, v]) });
    // The last reading that's been taken: one still to come is 0.
    expect(mapTruenasMemory([report("memory", "available", 50, 40, 0), report("arcsize", "size", 30, 35)], 100)).toEqual({ services: 0.25, cache: 0.35 });
    // Without the cache, memory in use would be nearly all there is.
    expect(mapTruenasMemory([report("memory", "available", 40), report("arcsize", "size")], 100)).toBeNull();
    expect(mapTruenasMemory([report("memory", "free", 40), report("arcsize", "size", 35)], 100)).toBeNull();
    expect(mapTruenasMemory([report("memory", "available", 40), report("arcsize", "size", 35)], null)).toBeNull();
    for (const odd of [null, {}, [null], [{ name: "memory" }]]) expect(mapTruenasMemory(odd, 100)).toBeNull();
  });

  it("puts each disk in its pool with its temperature, hottest first", () => {
    const disks = mapTruenasDisks(
      [
        { name: "sda", model: "WD Red", size: 8, type: "HDD" },
        { name: "sdb", model: "WD Red", size: 8, type: "HDD" },
        { name: "nvme0n1", model: "990 PRO", size: 2, type: "SSD", pool: "fast" },
        { name: "sdz", type: "weird" },
        { model: "no name" },
      ],
      pools,
      { sda: 38, sdb: 51.6, nvme0n1: 0 }
    );
    expect(disks.map((d) => [d.name, d.pool, d.temperature, d.kind])).toEqual([
      ["sdb", "tank", 52, "HDD"],
      ["sda", "tank", 38, "HDD"],
      ["nvme0n1", "fast", null, "SSD"],
      ["sdz", null, null, ""],
    ]);
  });
});

// #230: TrueNAS's JSON-RPC API over a WebSocket at /api/current, against
// the sample TrueNAS (scripts/fake-services.mjs) or a server of the test's
// own. REST is stubbed to fail, so nothing reads it unnoticed.
describe("over the WebSocket API (#230)", () => {
  type Call = { method: string; params: unknown[] };
  let server: http.Server | null = null;
  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    server = null;
  });
  // A TrueNAS at http://127.0.0.1:<port>, its WebSocket API answered by
  // `rpc` (the sample by default); what was called is in `calls`.
  async function truenasAt(rpc?: (req: http.IncomingMessage, socket: Duplex, calls: Call[]) => void) {
    const calls: Call[] = [];
    server = http.createServer((_, res) => res.writeHead(404).end());
    server.on("upgrade", (req: http.IncomingMessage, socket: Duplex) => {
      if (req.url !== "/api/current") return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
      (rpc ?? truenasRpc)(req, socket, calls);
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
  }
  const noRest = () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("REST isn't here", { status: 410 }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("reads the snapshot in one session, asking for only the app fields it shows", async () => {
    const fetchMock = noRest();
    const { url, calls } = await truenasAt();
    const snap = await getTruenasSnapshot({ url, apiKey: FAKE_KEY });
    expect(snap.pools.map((p) => [p.name, p.healthy])).toEqual([
      ["tank", true],
      ["fast", true],
      ["backup", false],
    ]);
    expect(snap.apps[0]).toMatchObject({ name: "minio", running: false });
    expect(snap.apps.find((a) => a.name === "immich")).toMatchObject({ containers: 4, upgradeAvailable: true });
    expect(snap.alerts.map((a) => a.level)).toEqual(["critical", "warning"]);
    expect(snap.unread).toBeUndefined();
    // Signed in by the key alone (no user set), then the three calls, and the
    // figures its page charts (#1444).
    const [first, ...asked] = calls.map((c) => c.method);
    expect(first).toBe("auth.login_with_api_key");
    expect(asked.sort()).toEqual(["alert.list", "app.query", "disk.query", "disk.temperatures", "pool.query", "reporting.netdata_get_data", "system.info"]);
    // No config, no catalog metadata: only what the card and page read.
    expect(calls.find((c) => c.method === "app.query")?.params).toEqual([
      [],
      { select: ["name", "state", "upgrade_available", "active_workloads"], limit: 60 },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("signs in as the key's user when one is set", async () => {
    noRest();
    const { url, calls } = await truenasAt();
    await getTruenasSnapshot({ url, apiKey: FAKE_KEY, username: " truenas_admin " });
    expect(calls[0]).toEqual({
      method: "auth.login_ex",
      params: [{ mechanism: "API_KEY_PLAIN", username: "truenas_admin", api_key: FAKE_KEY }],
    });
  });

  it("reads the detail in the same single session", async () => {
    noRest();
    const { url, calls } = await truenasAt();
    const detail = await getTruenasDetail({ url, apiKey: FAKE_KEY });
    expect(detail.system).toMatchObject({ version: "TrueNAS-SCALE-25.04.1", hostname: "nas", cores: 16 });
    expect(detail.disks[0]).toMatchObject({ name: "sdg", pool: "backup", temperature: 52 });
    expect(detail.poolDetail.find((p) => p.name === "backup")?.scan).toMatchObject({ kind: "resilver", errors: 3 });
    expect(calls.filter((c) => c.method.startsWith("auth."))).toHaveLength(1);
    // Without waking a disk that's asleep, on a TrueNAS that would.
    expect(calls.find((c) => c.method === "disk.temperatures")?.params).toEqual([[], { powermode: "STANDBY" }]);
    expect(detail.system?.inUse?.cache).toBeCloseTo(0.55);
  });

  // #1444. A TrueNAS that says `version`, and answers what's in `by` its own way.
  const nasSaying = (info: object, by: Record<string, (params: unknown[]) => { result: unknown } | { error: { code: number; message: string } } | null> = {}) =>
    truenasAt((req, socket, calls) => {
      acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
        const msg = JSON.parse(text) as { id: number; method: string; params: unknown[] };
        calls.push({ method: msg.method, params: msg.params });
        const own = by[msg.method]?.(msg.params);
        const answers: Record<string, unknown> = { "auth.login_with_api_key": true, "pool.query": POOLS, "app.query": APPS, "alert.list": ALERTS, "disk.query": [{ name: "sda", identifier: "{serial}WD-1" }, { name: "sdb" }], "disk.temperatures": { sda: 41, sdb: 37 }, "system.info": info };
        if (own === null) return;
        ws.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...(own ?? { result: answers[msg.method] ?? [] }) }));
      });
    });
  const askedTemperatures = (calls: Call[]) => calls.filter((c) => c.method === "disk.temperatures").map((c) => c.params);

  it("records how busy it is and its disks' temperatures, by their serial numbers' digest", async () => {
    noRest();
    const { url } = await truenasAt();
    const { figures } = await getTruenasSnapshot({ url, apiKey: FAKE_KEY });
    expect(figures).toMatchObject({ load: 2.41, memory: { cache: 0.55 } });
    expect(figures?.memory?.services).toBeCloseTo(0.25);
    // Ten of its eleven say how warm they are.
    expect(Object.keys(figures!.temperatures)).toHaveLength(10);
    expect(Object.keys(figures!.temperatures).every((k) => /^disk-[0-9a-f]{8}$/.test(k))).toBe(true);
  });

  it("asks 25.10 and later for the temperatures as they take it, which keep each for five minutes", async () => {
    noRest();
    const { url, calls } = await nasSaying({ version: "25.10.1", loadavg: [1, 1, 1] });
    expect((await getTruenasSnapshot({ url, apiKey: FAKE_KEY })).figures).toEqual({ load: 1, memory: null, temperatures: { [diskMetric("{serial}WD-1")]: 41, [diskMetric("sdb")]: 37 } });
    expect(askedTemperatures(calls)).toEqual([[[]]]);
  });

  it("tries both where it doesn't say which it is, and never the one that wakes a disk after a failure", async () => {
    noRest();
    const refusing = (code: number) => ({ "disk.temperatures": (p: unknown[]) => (p.length > 1 ? { error: { code, message: "no" } } : { result: { sda: 41 } }) });
    const newer = await nasSaying({}, refusing(-32602));
    expect((await getTruenasSnapshot({ url: newer.url, apiKey: FAKE_KEY })).figures?.temperatures).toEqual({ [diskMetric("{serial}WD-1")]: 41 });
    expect(askedTemperatures(newer.calls)).toEqual([[[], { powermode: "STANDBY" }], [[]]]);
    server?.closeAllConnections();
    const failing = await nasSaying({ version: "25.04.2" }, refusing(-32001));
    expect((await getTruenasSnapshot({ url: failing.url, apiKey: FAKE_KEY })).figures).toBeUndefined();
    expect(askedTemperatures(failing.calls)).toEqual([[[], { powermode: "STANDBY" }]]);
  });

  // Each kind refuses a body with a name it doesn't have, and the list's is
  // `names` before 25.10 and `name` since.
  it("asks for them over REST in words each version takes", async () => {
    const asked = async (version: string) => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => Response.json(String(input).endsWith("/system/info") ? { version } : []));
      vi.stubGlobal("fetch", fetchMock);
      await getTruenasSnapshot({ url: "http://nas.lan", apiKey: "k" });
      const call = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/disk/temperatures"));
      return JSON.parse(String(call?.[1]?.body));
    };
    for (const version of ["TrueNAS-13.0-U6.1", "TrueNAS-SCALE-22.02.4"]) expect(await asked(version)).toEqual({ names: [], powermode: "STANDBY" });
    for (const version of ["TrueNAS-SCALE-22.12.4.2", "TrueNAS-SCALE-24.10.2"]) expect(await asked(version)).toEqual({ names: [], options: { powermode: "STANDBY" } });
    expect(await asked("25.10.0")).toEqual({});
  });

  it("doesn't hold its lists up for figures that don't come", async () => {
    noRest();
    const { url } = await nasSaying({ version: "25.04.2" }, { "disk.temperatures": () => null });
    const started = Date.now();
    const snap = await getTruenasSnapshot({ url, apiKey: FAKE_KEY });
    expect(snap.pools).toHaveLength(2);
    expect(snap.figures).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(4_500);
  });

  it("names the version in the probe, and whose key it is when no user is set", async () => {
    noRest();
    const { url, calls } = await truenasAt();
    expect(await probeTruenas({ url, apiKey: FAKE_KEY })).toEqual({
      ok: true,
      detail: "TrueNAS TrueNAS-SCALE-25.04.1. Set Key's user to truenas_admin",
    });
    expect(calls.map((c) => c.method)).toContain("auth.me");
    expect(await probeTruenas({ url, apiKey: FAKE_KEY, username: "truenas_admin" })).toEqual({
      ok: true,
      detail: "TrueNAS TrueNAS-SCALE-25.04.1",
    });
  });

  // A proxy in front of TrueNAS with an access list that leaves CtrlCenter
  // out: it refuses the WebSocket, then REST, before TrueNAS sees the key.
  it("says when something in front of TrueNAS refuses both APIs, and logs why the WebSocket failed", async () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("<html>403 Forbidden</html>", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    const { url } = await truenasAt((_req, socket) => socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"));
    expect(await probeTruenas({ url, apiKey: "k", username: "admin" })).toEqual({
      ok: false,
      error:
        "Refused with HTTP 403, and TrueNAS's WebSocket API didn't answer either. If a proxy is in front of TrueNAS, its access list or sign-in is likely turning CtrlCenter away; otherwise check the API key.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const told = info.mock.calls.find((c) => String(c[0]).startsWith("TrueNAS read over REST"));
    expect(told?.[0]).toBe("TrueNAS read over REST: no WebSocket API answered at its address");
    expect(told?.[1]).toMatchObject({ host: expect.stringMatching(/^127\.0\.0\.1:/), reason: expect.any(String) });
  });

  it("refuses a wrong key, naming the user it was tried as", async () => {
    const fetchMock = noRest();
    const { url } = await truenasAt();
    await expect(getTruenasSnapshot({ url, apiKey: "wrong" })).rejects.toThrow(/^Invalid API key$/);
    expect(await probeTruenas({ url, apiKey: "wrong", username: "truenas_admin" })).toEqual({
      ok: false,
      error: "Invalid API key, or it isn't truenas_admin's",
    });
    // A refused key is no reason to try REST.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // A TrueNAS whose WebSocket API answers `methods` and refuses any other
  // as not found, signed in by the key.
  const partial = (methods: Record<string, unknown>) => (req: http.IncomingMessage, socket: Duplex, calls: Call[]) =>
    acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
      const msg = JSON.parse(text) as { id: number; method: string; params: unknown[] };
      calls.push({ method: msg.method, params: msg.params });
      const answer = msg.method in methods ? { result: methods[msg.method] } : { error: { code: -32601, message: "Method not found" } };
      ws.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...answer }));
    });

  // The WebSocket API's session takes the budget REST does (#661): an app
  // list past the default cap, which REST would read, isn't refused.
  it("reads an app list past the default cap, as REST would", async () => {
    noRest();
    const big = APPS.map((a) => ({ ...a, notes: "x".repeat(2_000_000) }));
    const { url } = await truenasAt(
      partial({ "auth.login_with_api_key": true, "pool.query": POOLS, "app.query": big, "alert.list": ALERTS })
    );
    const snap = await getTruenasSnapshot({ url, apiKey: "k" });
    expect(JSON.stringify(big).length).toBeGreaterThan(SERVICE_MAX_BYTES);
    expect(snap.apps).toHaveLength(APPS.length);
    expect(snap.unread).toBeUndefined();
  });

  it("asks REST for a method this TrueNAS's WebSocket API doesn't have", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input).endsWith("/api/v2.0/disk/temperatures") ? new Response(JSON.stringify({ sda: 41 })) : new Response("no", { status: 404 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { url } = await truenasAt(
      partial({
        "auth.login_with_api_key": true,
        "pool.query": POOLS,
        "app.query": APPS,
        "alert.list": ALERTS,
        "system.info": { version: "25.04.0" },
        "disk.query": [{ name: "sda", model: "M", size: 1, type: "HDD" }],
      })
    );
    const detail = await getTruenasDetail({ url, apiKey: "k" });
    expect(detail.disks).toEqual([{ name: "sda", metric: diskMetric("sda"), model: "M", size: 1, kind: "HDD", pool: null, temperature: 41 }]);
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([`${url}/api/v2.0/disk/temperatures`]);
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer k" });
  });

  it("says to add the key's user once the key alone can't sign in", async () => {
    noRest();
    const { url } = await truenasAt(partial({ "pool.query": [] }));
    expect(await probeTruenas({ url, apiKey: "k" })).toEqual({
      ok: false,
      error: "This TrueNAS signs a key in with its user: add the user the key belongs to",
    });
  });

  it("says when TrueNAS calls the key expired or revoked, or denies its user the API", async () => {
    noRest();
    const { url } = await truenasAt(partial({ "auth.login_ex": { response_type: "EXPIRED" } }));
    expect(await probeTruenas({ url, apiKey: "k", username: "admin" })).toEqual({ ok: false, error: KEY_EXPIRED });
    expect(KEY_EXPIRED).toMatch(/proxy that talks plain http/);
    server?.closeAllConnections();
    await new Promise<void>((r) => server!.close(() => r()));
    const denied = await truenasAt(partial({ "auth.login_ex": { response_type: "DENIED" } }));
    expect(await probeTruenas({ url: denied.url, apiKey: "k", username: "admin" })).toEqual({
      ok: false,
      error: "TrueNAS denies the key's user access to its API",
    });
  });

  // Discovery's read (#665): the apps and the NAS's own addresses, in one
  // session, so a proxy forwarding to the NAS by its IP is matched to its
  // apps whatever name the integration's URL uses.
  it("reads the apps and the NAS's addresses for discovery, in one session", async () => {
    const fetchMock = noRest();
    const { url, calls } = await truenasAt();
    const { apps, addresses } = await listTruenasApps({ url, apiKey: FAKE_KEY });
    expect(apps.find((a) => a.name === "vaultwarden")).toMatchObject({ portals: [], ports: [30032] });
    expect(addresses).toEqual(["192.168.1.10", "10.20.0.5"]);
    expect(calls.map((c) => c.method).sort()).toEqual(["app.query", "auth.login_with_api_key", "interface.query"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still lists the apps when the NAS's network can't be read", async () => {
    noRest();
    const { url } = await truenasAt(partial({ "auth.login_with_api_key": true, "app.query": [{ name: "vaultwarden", active_workloads: { used_ports: [{ protocol: "tcp", host_ports: [{ host_port: 30032 }] }] } }] }));
    expect(await listTruenasApps({ url, apiKey: "k" })).toEqual({
      apps: [{ name: "vaultwarden", title: "", catalog: "", icon: "", portals: [], ports: [30032], images: [] }],
      addresses: [],
    });
  });
});

describe("mapTruenasListings (#542)", () => {
  it("keeps each app's portals, published TCP ports, images and catalog entry", () => {
    expect(
      mapTruenasListings([
        {
          name: "jellyfin",
          portals: { "Web UI": "http://0.0.0.0:30013/", odd: 5 },
          metadata: { title: "Jellyfin", name: "jellyfin", icon: "https://media.sys.truenas.net/apps/jellyfin/icons/icon.png" },
          active_workloads: {
            used_ports: [
              { protocol: "tcp", host_ports: [{ host_port: 30013 }, { host_port: 30013 }] },
              { protocol: "udp", host_ports: [{ host_port: 7359 }] },
            ],
            images: ["jellyfin/jellyfin:10.10"],
            container_details: [{ image: "jellyfin/jellyfin:10.10" }],
          },
        },
        { name: "" },
      ])
    ).toEqual([
      {
        name: "jellyfin",
        title: "Jellyfin",
        catalog: "jellyfin",
        icon: "https://media.sys.truenas.net/apps/jellyfin/icons/icon.png",
        portals: [["Web UI", "http://0.0.0.0:30013/"]],
        ports: [30013],
        images: ["jellyfin/jellyfin:10.10"],
      },
    ]);
  });
});

describe("mapTruenasAddresses (#665)", () => {
  it("keeps each interface's current and configured addresses, once, but none no other machine reaches", () => {
    expect(
      mapTruenasAddresses([
        {
          aliases: [{ type: "INET", address: "192.168.1.10", netmask: 24 }],
          state: {
            aliases: [
              { type: "LINK", address: "3c:ec:ef:12:34:56" },
              { type: "INET", address: "192.168.1.10" },
              { type: "INET", address: "192.168.1.11" },
              { type: "INET6", address: "FD00:1::10" },
              { type: "INET6", address: "fe80::1" },
              { type: "INET6", address: "::1" },
              { type: "INET", address: "127.0.0.1" },
              { type: "INET", address: "169.254.3.4" },
              { type: "INET", address: "not an address" },
            ],
          },
        },
        { aliases: [{ type: "INET", address: "10.20.0.5" }], state: null },
        null,
        { aliases: "x" },
      ])
    ).toEqual(["192.168.1.10", "192.168.1.11", "fd00:1::10", "10.20.0.5"]);
    expect(mapTruenasAddresses(null)).toEqual([]);
    const many = Array.from({ length: 50 }, (_, n) => ({ aliases: [{ type: "INET", address: `10.0.${n}.1` }] }));
    expect(mapTruenasAddresses(many)).toHaveLength(32);
  });
});
