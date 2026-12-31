import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshFor, getMonitorSnapshot, invalidateService, lastSnapshot, listedContainers, withAllowances } from "./monitor";
import { recordSnapshot, resetHistory } from "./monitor-history";
import type { LiteSnapshot } from "./services/registry";
import { log } from "./log";
import { swrCache } from "./swr-cache";
import { integrationSchema, type Integration } from "./schema";
import { SERVICE_IDS, type ServiceId } from "./services/ids";
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { ArrSnapshot } from "./services/arr";
import { tileContent } from "@/components/monitor/glances";
import { integrationTrouble } from "@/components/monitor/trouble";

const TTL = 30_000;

// One integration of every type, id = type, all off — the shape a migrated
// 2.x config has — with `over` merged per type.
type Over = Partial<Record<ServiceId, Partial<Integration>>>;
const integrations = (over: Over = {}): Integration[] =>
  SERVICE_IDS.map((type) =>
    integrationSchema.parse({ id: type, type, enabled: false, ...over[type] })
  );

// The Sonarr entry's upcoming list.
const upcoming = (snap: MonitorSnapshot) =>
  (at(snap, "sonarr").data as ArrSnapshot | null)?.upcoming;

// Look an integration up in a snapshot by id.
const at = (snap: MonitorSnapshot, id: string) => {
  const entry = snap.find((e) => e.id === id);
  if (!entry) throw new Error(`no ${id}`);
  return entry;
};

// Sonarr is the simplest service to drive end-to-end (no login dance).
const sonarrOn = (url = "http://sonarr.local:8989") =>
  integrations({ sonarr: { enabled: true, url, apiKey: "k", allowInsecureTls: false, allowActions: false } });

// `upcomingCount` varies the calendar size across cache windows, so the cache
// tests can tell a fresh snapshot from a served one.
function stubSonarr(upcomingCount: () => number, httpStatus: () => number = () => 200) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const status = httpStatus();
    if (status !== 200) return new Response("boom", { status });
    const url = String(input);
    if (url.includes("/api/v3/calendar")) {
      const episodes = Array.from({ length: upcomingCount() }, (_, i) => ({
        airDateUtc: new Date(Date.now() + i * 3_600_000).toISOString(),
        seasonNumber: 1,
        episodeNumber: i + 1,
        series: { title: "Show" },
      }));
      return new Response(JSON.stringify(episodes));
    }
    if (url.includes("/api/v3/history")) {
      return new Response(JSON.stringify({ records: [] }));
    }
    if (url.includes("/api/v3/health")) return new Response(JSON.stringify([]));
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

// A promise whose resolution the test controls, to hold one refresh open while
// another completes.
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  // The cache lives on globalThis and survives across tests in a run.
  swrCache("monitor", 0).deleteWhere(() => true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The requests one Sonarr snapshot makes: its calendar, history, health, the
// week's whole history (#702), its queue, what's missing and its disks (#1475).
const SONARR_READS = 7;

describe("getMonitorSnapshot", () => {
  // Its page said "HTTP 500", and the server's log nothing (#1497).
  it("puts in the log that a service answers with an error, by its host", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    stubSonarr(() => 1, () => 500);
    expect(at(await getMonitorSnapshot(sonarrOn("http://log-500.local:8989/sonarr"), true), "sonarr").error).toBe("HTTP 500");
    expect(warn.mock.calls).toEqual([["service fetch error", { host: "log-500.local:8989", integration: "sonarr", reason: "HTTP 500" }]]);
  });

  it("never fetches for services that are disabled or missing a URL", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const snap = await getMonitorSnapshot(
      integrations({ radarr: { enabled: true, url: "   ", apiKey: "k", allowInsecureTls: false, allowActions: false } }),
      true
    );
    expect(at(snap, "qbittorrent")).toMatchObject({
      configured: false,
      enabled: false,
      urlSet: false,
      actionsAllowed: false,
      data: null,
      error: null,
      at: null,
    });
    expect(at(snap, "radarr").configured).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("distinguishes disabled, not-set-up, and configured via enabled/urlSet (#208)", async () => {
    const fetchMock = stubSonarr(() => 1);
    const snap = await getMonitorSnapshot(
      integrations({
        // Disabled: has a URL, toggle off — reads "off, not broken".
        qbittorrent: {
          enabled: false,
          url: "http://qb.local",
          username: "",
          password: "",
          allowInsecureTls: false,
          allowActions: false,
        },
        // Never set up: enabled but no URL — reads as onboarding.
        radarr: { enabled: true, url: "", apiKey: "", allowInsecureTls: false, allowActions: false },
        // Fully configured — polls and reports data.
        sonarr: { enabled: true, url: "http://sonarr.local:8989", apiKey: "k", allowInsecureTls: false, allowActions: false },
      }),
      true
    );

    expect(at(snap, "qbittorrent").configured).toBe(false);
    expect(at(snap, "qbittorrent").enabled).toBe(false);
    expect(at(snap, "qbittorrent").urlSet).toBe(true);

    expect(at(snap, "radarr").configured).toBe(false);
    expect(at(snap, "radarr").enabled).toBe(true);
    expect(at(snap, "radarr").urlSet).toBe(false);

    expect(at(snap, "sonarr").configured).toBe(true);
    expect(at(snap, "sonarr").enabled).toBe(true);
    expect(at(snap, "sonarr").urlSet).toBe(true);
    // Only the configured service was polled.
    expect(
      fetchMock.mock.calls.every(([input]) =>
        String(input).startsWith("http://sonarr.local")
      )
    ).toBe(true);
  });

  it("re-fetches after invalidateService drops the cached snapshot", async () => {
    const fetchMock = stubSonarr(() => 3);
    await getMonitorSnapshot(sonarrOn(), true);
    const afterFirst = fetchMock.mock.calls.length;
    // Within the TTL a second read is served from cache — no new fetch.
    await getMonitorSnapshot(sonarrOn(), true);
    expect(fetchMock.mock.calls.length).toBe(afterFirst);
    // Invalidating forces the next read to fetch fresh (as a write action does).
    invalidateService("sonarr");
    await getMonitorSnapshot(sonarrOn(), true);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(afterFirst);
  });

  it("marks actionsAllowed only when the integration is configured and opted in", async () => {
    stubSonarr(() => 1);
    // Configured but actions off (the default posture) — read-only.
    const readOnly = await getMonitorSnapshot(sonarrOn(), true);
    expect(at(readOnly, "sonarr").configured).toBe(true);
    expect(at(readOnly, "sonarr").actionsAllowed).toBe(false);

    // Same target with the opt-in turned on — actions live.
    const opted = await getMonitorSnapshot(
      integrations({
        sonarr: { enabled: true, url: "http://sonarr.local:8989", apiKey: "k", allowInsecureTls: false, allowActions: true },
      }),
      true
    );
    expect(at(opted, "sonarr").actionsAllowed).toBe(true);

    // Opted in but the site has no second factor (#367) — read-only again.
    const noTotp = await getMonitorSnapshot(
      integrations({
        sonarr: { enabled: true, url: "http://sonarr.local:8989", apiKey: "k", allowInsecureTls: false, allowActions: true },
      }),
      false
    );
    expect(at(noTotp, "sonarr").actionsAllowed).toBe(false);
  });

  it("blocks only on a cold cache, then serves the cache within the TTL", async () => {
    const fetchMock = stubSonarr(() => 5);
    const first = await getMonitorSnapshot(sonarrOn(), true);
    const second = await getMonitorSnapshot(sonarrOn(), true);

    expect(at(first, "sonarr").configured).toBe(true);
    expect(upcoming(first)).toHaveLength(5);
    expect(upcoming(second)).toHaveLength(5);
    // One calendar, history, health and week's history (#702) fetch each —
    // the second was cached.
    expect(fetchMock).toHaveBeenCalledTimes(SONARR_READS);
  });

  // #1138: read a moment after the minute, one due each minute was still
  // fresh at the next minute's look, and so was read every other one.
  it("has a service read each minute, or every five, due by the sampler's next look", () => {
    // One that times out is no exception: 6 s, and more of one asked twice.
    for (const readTook of [200, 12_000]) {
      for (const minutes of [1, 5]) expect(freshFor(minutes * 60_000)).toBeLessThan(minutes * 60_000 - readTook);
    }
    // One read more often than that has its own rate.
    expect(freshFor(30_000)).toBe(30_000);
    expect(freshFor(3_000)).toBe(3_000);
  });

  it("serves an expired entry immediately and refreshes behind the response", async () => {
    let total = 1;
    stubSonarr(() => total);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await getMonitorSnapshot(sonarrOn(), true);

    total = 2;
    now.mockReturnValue(base + TTL + 1);
    // The stale snapshot comes back without waiting on the refresh.
    const stale = await getMonitorSnapshot(sonarrOn(), true);
    expect(upcoming(stale)).toHaveLength(1);

    await settle();
    const fresh = await getMonitorSnapshot(sonarrOn(), true);
    expect(upcoming(fresh)).toHaveLength(2);
  });

  it("keeps the last good data and reports the error when a refresh fails", async () => {
    let status = 200;
    stubSonarr(() => 4, () => status);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await getMonitorSnapshot(sonarrOn(), true);

    status = 500;
    now.mockReturnValue(base + TTL + 1);
    await getMonitorSnapshot(sonarrOn(), true);
    await settle();

    const after = await getMonitorSnapshot(sonarrOn(), true);
    expect(upcoming(after)).toHaveLength(4); // stale-on-failure
    expect(at(after, "sonarr").error).toBe("HTTP 500");
    // When it was read, not when the refresh failed (#1136), and so after
    // another failure too.
    expect(at(after, "sonarr").readAt).toBe(base);
    now.mockReturnValue(base + 2 * TTL + 2);
    await getMonitorSnapshot(sonarrOn(), true);
    await settle();
    expect(at(await getMonitorSnapshot(sonarrOn(), true), "sonarr").readAt).toBe(base);
  });

  it("treats a config edit as a cold cache instead of serving the old target", async () => {
    const fetchMock = stubSonarr(() => 3);
    await getMonitorSnapshot(sonarrOn("http://sonarr-a.local"), true);
    expect(fetchMock).toHaveBeenCalledTimes(SONARR_READS);

    // Same service, new URL, well within the TTL: must refetch, not reuse.
    await getMonitorSnapshot(sonarrOn("http://sonarr-b.local"), true);
    expect(fetchMock).toHaveBeenCalledTimes(2 * SONARR_READS);
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).startsWith("http://sonarr-b.local/")
      )
    ).toBe(true);
  });

  it("drops a superseded refresh's late write instead of forcing a blocking refetch (#211)", async () => {
    // Two quick edits (A then B) for the same service race: A's refresh is held
    // open until after B's completes and caches. The stale A write must be
    // dropped so the cache keeps B — otherwise the next B read sees a key
    // mismatch and blocks on a redundant refetch.
    const gate = deferred();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("http://a.local")) await gate.promise; // hold A open
      if (url.includes("/api/v3/calendar")) {
        const episodes = Array.from({ length: 3 }, (_, i) => ({
          airDateUtc: new Date(Date.now() + i * 3_600_000).toISOString(),
          seasonNumber: 1,
          episodeNumber: i + 1,
          series: { title: "Show" },
        }));
        return new Response(JSON.stringify(episodes));
      }
      if (url.includes("/api/v3/history")) {
        return new Response(JSON.stringify({ records: [] }));
      }
      if (url.includes("/api/v3/health")) return new Response(JSON.stringify([]));
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const pA = getMonitorSnapshot(sonarrOn("http://a.local"), true);
    const pB = getMonitorSnapshot(sonarrOn("http://b.local"), true);
    await pB; // B (ungated) resolves first and caches
    gate.resolve(); // release A, whose write should now be dropped
    await pA;

    const callsAfterRace = fetchMock.mock.calls.length; // A(3) + B(3)
    const readB = await getMonitorSnapshot(sonarrOn("http://b.local"), true);
    expect(upcoming(readB)).toHaveLength(3); // still B's data
    // Served from cache: no redundant blocking refetch was triggered.
    expect(fetchMock.mock.calls.length).toBe(callsAfterRace);
  });
});

describe("integration instances (#300)", () => {
  it("polls two of a type separately, each labelled", async () => {
    const fetchMock = stubSonarr(() => 2);
    const snap = await getMonitorSnapshot([
      integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://hd.local:8989", apiKey: "a" }),
      integrationSchema.parse({ id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: "http://uhd.local:8989", apiKey: "b" }),
      integrationSchema.parse({ id: "sonarr-3", type: "sonarr", url: "http://x.local:8989", apiKey: "c", enabled: false }),
    ], true);
    expect(snap.map((e) => [e.id, e.label, e.configured])).toEqual([
      ["sonarr", "Sonarr", true],
      ["sonarr-4k", "Sonarr 4K", true],
      ["sonarr-3", "Sonarr 2", false],
    ]);
    const hosts = new Set(fetchMock.mock.calls.map(([u]) => new URL(String(u)).host));
    expect(hosts).toEqual(new Set(["hd.local:8989", "uhd.local:8989"]));
  });

  it("sends a key from an ${ENV} reference, and the legacy variable only to the migrated id", async () => {
    vi.stubEnv("SONARR_4K_KEY", "from-ref");
    vi.stubEnv("CTRLCENTER_SONARR_KEY", "legacy");
    const fetchMock = stubSonarr(() => 1);
    await getMonitorSnapshot([
      integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://hd.local:8989", apiKey: "stored" }),
      integrationSchema.parse({ id: "uhd", type: "sonarr", url: "http://uhd.local:8989", apiKey: "${SONARR_4K_KEY}" }),
      integrationSchema.parse({ id: "other", type: "sonarr", url: "http://other.local:8989", apiKey: "own" }),
    ], true);
    const keyFor = (host: string) =>
      fetchMock.mock.calls
        .filter(([u]) => new URL(String(u)).host === host)
        .map((call) => new Headers(((call as unknown[])[1] as RequestInit | undefined)?.headers).get("X-Api-Key"))[0];
    expect(keyFor("hd.local:8989")).toBe("legacy");
    expect(keyFor("uhd.local:8989")).toBe("from-ref");
    expect(keyFor("other.local:8989")).toBe("own");
    vi.unstubAllEnvs();
  });
});

// #205: a Gluetun entry carries the qBittorrent it guards, read from that
// integration's own snapshot.
describe("the VPN guard's client", () => {
  const VPN = "203.0.113.42";
  function stubBoth(opts: { qbFails?: boolean; address?: string; down?: number; port?: number; listens?: number } = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.host === "gluetun.local:8000") {
          if (url.pathname === "/v1/vpn/status") return new Response(JSON.stringify({ status: "running" }));
          if (url.pathname === "/v1/publicip/ip") return new Response(JSON.stringify({ public_ip: VPN }));
          if (url.pathname === "/v1/portforward" && opts.port) return new Response(JSON.stringify({ port: opts.port }));
          return new Response("{}", { status: 404 });
        }
        if (opts.qbFails) return new Response("boom", { status: 500 });
        if (url.pathname === "/api/v2/auth/login") return new Response("Ok.", { headers: { "set-cookie": "SID=abc; path=/" } });
        if (url.pathname === "/api/v2/app/preferences" && opts.listens) return new Response(JSON.stringify({ listen_port: opts.listens }));
        if (url.pathname === "/api/v2/sync/maindata")
          return new Response(
            JSON.stringify({
              rid: 1,
              full_update: true,
              torrents: { h1: { name: "t", state: "downloading" }, h2: { name: "u", state: "uploading" } },
              server_state: { dl_info_speed: opts.down ?? 5000, up_info_speed: 0, last_external_address_v4: opts.address ?? VPN },
            })
          );
        return new Response("not found", { status: 404 });
      })
    );
  }
  const pair = (gluetun: Partial<Integration> = {}, qbUrl = "http://qb.local:8080") =>
    integrations({
      gluetun: { enabled: true, url: "http://gluetun.local:8000", apiKey: "k", ...gluetun },
      qbittorrent: { enabled: true, url: qbUrl, username: "u", password: "p", name: "Downloads" },
    });
  const guarding = (snap: MonitorSnapshot) => {
    const e = at(snap, "gluetun");
    return e.type === "gluetun" ? e.data?.guarding : undefined;
  };
  beforeEach(() => {
    const g = globalThis as { __ctrlcenterQbitSessions?: Map<string, unknown>; __ctrlcenterQbitSync?: Map<string, unknown> };
    g.__ctrlcenterQbitSessions?.clear();
    g.__ctrlcenterQbitSync?.clear();
  });

  it("is the first qBittorrent, with whether it is moving data and where it sees itself", async () => {
    stubBoth();
    expect(guarding(await getMonitorSnapshot(pair(), false))).toEqual({
      id: "qbittorrent",
      label: "Downloads",
      transferring: true,
      active: 2,
      address: { v4: VPN, v6: null },
    });
  });

  // #802: a mismatch is worth a look to an admin. Anyone else's card would turn
  // amber over it, with nothing they can do.
  it("has the port it listens on in an admin's reading alone, asked for once in a while", async () => {
    stubBoth({ port: 51413, listens: 6881 });
    const settings = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith("/app/preferences")).length;
    const trouble = (snap: MonitorSnapshot) => integrationTrouble(at(snap, "gluetun"), 0);
    const others = await getMonitorSnapshot(pair(), false);
    expect([guarding(others), trouble(others), settings()]).toEqual([expect.not.objectContaining({ listensOn: expect.anything() }), [], 0]);
    const admins = await getMonitorSnapshot(pair(), false, { ports: true });
    expect(guarding(admins)).toMatchObject({ listensOn: 6881 });
    expect(trouble(admins)).toEqual([{ kind: "health", tone: "warn", message: "The VPN forwards 51413, and Downloads listens on 6881, so others can't connect to it, and downloads can be slower." }]);
    expect(tileContent(at(admins, "gluetun"), 0, "admin").lines).toContain("Downloads isn't on port 51413");
    await getMonitorSnapshot(pair(), false, { ports: true });
    expect(settings()).toBe(1);
    // And the next reading without them has none.
    expect(trouble(await getMonitorSnapshot(pair(), false))).toEqual([]);
  });

  it("is left out when the Gluetun guards nothing, or names one that isn't there", async () => {
    stubBoth();
    expect(guarding(await getMonitorSnapshot(pair({ guards: false }), false))).toBeUndefined();
    swrCache("monitor", 0).deleteWhere(() => true);
    expect(guarding(await getMonitorSnapshot(pair({ guards: "another" }), false))).toBeUndefined();
  });

  it("is left out while the qBittorrent can't be read, which says nothing of this moment", async () => {
    stubBoth({ qbFails: true });
    const snap = await getMonitorSnapshot(pair(), false);
    expect(at(snap, "qbittorrent").error).not.toBeNull();
    expect(at(snap, "gluetun").error).toBeNull();
    expect(guarding(snap)).toBeUndefined();
  });

  it("doesn't write the client into the cached snapshot other readers share", async () => {
    stubBoth();
    await getMonitorSnapshot(pair(), false);
    // The same cached Gluetun snapshot, now with nothing behind it.
    expect(guarding(await getMonitorSnapshot(pair({ guards: false }), false))).toBeUndefined();
  });
});

// #723: the devices a UniFi may have offline, set on the integration, joined
// to its cached snapshot on every read, so a change shows at once.
// #1441: its card's line, from what the Monitor has recorded.
describe("a lighter integration's last day", () => {
  it("comes with its reading, and grows while the reading is served from the cache", async () => {
    resetHistory();
    vi.stubEnv("CONFIG_PATH", path.join(os.tmpdir(), "nothing-here", "config.yaml"));
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => Response.json(String(url).includes("quicklook") ? { cpu: 30, mem: 40 } : String(url).includes("/fs") ? [{ percent: 50 }] : { min5: 0.4 })));
    const on = integrations({ glances: { enabled: true, url: "http://nas.local:61208" } }).filter((i) => i.type === "glances");
    const cpu = (n: number) => ({ fields: [{ label: "CPU", value: `${n}%`, number: n }] });
    const day = async () => (at(await getMonitorSnapshot(on, false), "glances").data as LiteSnapshot).day;
    expect(await day()).toBeUndefined();
    resetHistory();
    for (const [ago, n] of [[180, 10], [120, 50]]) recordSnapshot("glances", "glances", cpu(n), Date.now() - ago * 60_000);
    recordSnapshot("glances", "glances", cpu(20), Date.now());
    expect((await day())?.values).toEqual(expect.arrayContaining([10, 50, 20]));
    resetHistory();
    vi.unstubAllEnvs();
  });
});

// #1442: what its own page has room for is no card's, tile's nor sensor's.
describe("a lighter integration's page's own part", () => {
  it("is in none of the snapshots but its page's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ key: "a", name: "Router", group: "Home", results: [{ success: false }] }])));
    const [gatus] = [integrationSchema.parse({ id: "checks", type: "gatus", url: "http://gatus.local:8080" })];
    const [entry] = await getMonitorSnapshot([gatus], false);
    expect(entry.data).toMatchObject({ trouble: [{ found: ["Home/Router"] }] });
    expect(entry.data).not.toHaveProperty("page");
    expect(lastSnapshot(gatus)!.data).toMatchObject({ page: { found: { 0: { names: ["Home/Router"] } } } });
  });
});

describe("UniFi's devices allowed offline", () => {
  const entry = (id: string): MonitorEntry => ({
    id,
    type: "unifi",
    label: id,
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    error: null,
    at: 1,
    data: {
      internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
      clients: { total: 0, wireless: 0, wired: 0, guests: 0 },
      devices: { online: 4, disconnected: 2, pending: 0 },
      issues: [],
    },
  });
  it("gives each UniFi entry its integration's number, none when it has none", () => {
    const integrations = [
      integrationSchema.parse({ id: "home", type: "unifi", url: "https://u.lan", offlineAllowed: 2 }),
      integrationSchema.parse({ id: "lab", type: "unifi", url: "https://l.lan" }),
    ];
    const [home, lab] = withAllowances([entry("home"), entry("lab")], integrations);
    expect(home.type === "unifi" && home.data?.devices.allowed).toBe(2);
    expect(lab.type === "unifi" && lab.data?.devices.allowed).toBe(0);
  });
});

// #1482: a Proxmox VE says a day passed with no backup while its alert is on.
describe("withAllowances for Proxmox VE", () => {
  it("gives how long the alert waits, only while it's on", () => {
    const pve = { type: "proxmox", url: "https://pve.lan" } as const;
    const on = [
      integrationSchema.parse({ ...pve, id: "on", alertOn: ["noBackup"] }),
      integrationSchema.parse({ ...pve, id: "set", alertOn: ["noBackup"], alertAfter: { noBackup: 60 } }),
      integrationSchema.parse({ ...pve, id: "off", alertOn: ["backup"] }),
    ];
    // What a read before the switch went off left behind goes.
    const entries = on.map((i) => ({ id: i.id, type: "proxmox", data: { backups: [], noBackupAfter: 5 } }) as unknown as MonitorEntry);
    expect(withAllowances(entries, on).map((e) => (e.data as { noBackupAfter?: number }).noBackupAfter)).toEqual([180, 60, undefined]);
  });
});

// #1232: the containers a board's list names, which Portainer's snapshot only
// counts.
describe("listedContainers", () => {
  beforeEach(() => swrCache("portainer-containers", 0).deleteWhere(() => true));
  const portainer = integrationSchema.parse({ id: "p", type: "portainer", url: "http://portainer.local", apiKey: "k" });
  it("lists each environment asked for, once while it's fresh, and null for one that can't be", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/endpoints/2/") ? new Response("no", { status: 500 }) : Response.json([{ Id: "a", Names: ["/backup"], State: "exited", Status: "Exited (1) 4 minutes ago" }])
    );
    vi.stubGlobal("fetch", fetchMock);
    const lists = await listedContainers(portainer, [1, 2]);
    expect(lists[1]).toMatchObject([{ name: "backup", state: "exited", health: "stopped" }]);
    expect(lists[2]).toBeNull();
    const asked = fetchMock.mock.calls.length;
    await listedContainers(portainer, [1]);
    expect(fetchMock.mock.calls.length).toBe(asked);
    // Dropped with the snapshot, after an action on one of them.
    invalidateService("p");
    await listedContainers(portainer, [1]);
    expect(fetchMock.mock.calls.length).toBe(asked + 1);
  });
});
