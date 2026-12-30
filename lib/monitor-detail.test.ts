import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getServiceDetail, liteIntegrationTarget } from "./monitor-detail";
import { getMonitorSnapshot } from "./monitor";
import { swrCache } from "./swr-cache";
import { integrationSchema, type Integration } from "./schema";
import type { GluetunSnapshot } from "./services/gluetun";
import { guardVerdict } from "./vpn-guard";

// A Gluetun's page (#205): its own reading, with the qBittorrent it guards
// taken from that integration's snapshot.
const VPN = "203.0.113.42";
const list = (gluetun: Partial<Integration> = {}): Integration[] => [
  integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.local:8989", apiKey: "k" }),
  integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://qb.local:8080", username: "u", password: "p" }),
  integrationSchema.parse({ id: "qb-2", type: "qbittorrent", url: "http://qb2.local:8080", username: "u", password: "p" }),
  integrationSchema.parse({ id: "vpn", type: "gluetun", url: "http://gluetun.local:8000", apiKey: "k", ...gluetun }),
];

beforeEach(() => {
  swrCache("monitor", 0).deleteWhere(() => true);
  const g = globalThis as {
    __ctrlcenterQbitSessions?: Map<string, unknown>;
    __ctrlcenterQbitSync?: Map<string, unknown>;
    __ctrlcenterLastDetails?: Map<string, unknown>;
  };
  g.__ctrlcenterLastDetails?.clear();
  g.__ctrlcenterQbitSessions?.clear();
  g.__ctrlcenterQbitSync?.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.host === "gluetun.local:8000") {
        if (url.pathname === "/v1/vpn/status") return new Response(JSON.stringify({ status: "running" }));
        if (url.pathname === "/v1/publicip/ip") return new Response(JSON.stringify({ public_ip: VPN, city: "Amsterdam", country: "Netherlands" }));
        return new Response("{}", { status: 404 });
      }
      if (url.pathname === "/api/v2/auth/login") return new Response("Ok.", { headers: { "set-cookie": "SID=abc; path=/" } });
      if (url.pathname === "/api/v2/sync/maindata")
        return new Response(
          JSON.stringify({
            rid: 1,
            full_update: true,
            torrents: { h1: { name: "t", state: "downloading" } },
            // The second qBittorrent isn't behind the VPN.
            server_state: { dl_info_speed: 9000, up_info_speed: 0, last_external_address_v4: url.host.startsWith("qb2") ? "198.51.100.7" : VPN },
          })
        );
      return new Response("not found", { status: 404 });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("a Gluetun's detail (#205)", () => {
  it("carries the qBittorrent behind it, named as the whole list names it", async () => {
    const result = await getServiceDetail("vpn", list(), false);
    expect(result).toMatchObject({
      id: "vpn",
      service: "gluetun",
      label: "Gluetun",
      error: null,
      data: {
        tunnel: "running",
        publicIp: VPN,
        location: "Amsterdam, Netherlands",
        guarding: { id: "qb", label: "qBittorrent", transferring: true, active: 1, address: { v4: VPN, v6: null } },
      },
    });
  });

  it("follows the choice of which one runs behind it, or none", async () => {
    const second = await getServiceDetail("vpn", list({ guards: "qb-2" }), false);
    expect(second?.service === "gluetun" && second.data?.guarding).toMatchObject({ id: "qb-2", label: "qBittorrent 2", address: { v4: "198.51.100.7" } });
    const none = await getServiceDetail("vpn", list({ guards: false }), false);
    expect(none?.service === "gluetun" && none.data && "guarding" in none.data).toBe(false);
    expect(none?.service === "gluetun" && none.data && "guardingUnread" in none.data).toBe(false);
  });

  // Its page said no qBittorrent was set to run behind it.
  it("names one that's set and can't be read, but not one that's off", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input).includes("//qb.local") ? Promise.reject(new TypeError("fetch failed")) : answer(input))));
    const down = await getServiceDetail("vpn", list(), false);
    expect(down).toMatchObject({ error: null, data: { tunnel: "running", guardingUnread: "qBittorrent" } });
    expect(down?.service === "gluetun" && down.data?.guarding).toBeUndefined();
    const off = list({ guards: "qb" }).map((i) => (i.id === "qb" ? { ...i, enabled: false } : i));
    const unset = await getServiceDetail("vpn", off, false);
    expect(unset?.service === "gluetun" && unset.data && "guardingUnread" in unset.data).toBe(false);
  });

  it("offers no link to open: its address is an API, not a page", async () => {
    expect((await getServiceDetail("vpn", list(), false))?.openUrl).toBeNull();
    expect((await getServiceDetail("qb", list(), false))?.openUrl).toBe("http://qb.local:8080");
  });
});

// #1138: a page reloaded during an outage said only "Can't reach …", while
// its card still had its last reading.
describe("a detail read during an outage", () => {
  const vpn = async (over: Partial<Integration> = {}) => (await getServiceDetail("vpn", list(over), false))!;
  const goDown = () => vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));

  it("is the last one that came back, with when that was", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      const before = await vpn();
      expect(before.readAt).toBeUndefined();
      goDown();
      vi.setSystemTime(1_600_000);
      const during = await vpn();
      expect(during.error).toBeTruthy();
      expect(during.data).toEqual(before.data);
      expect(during.readAt).toBe(1_000_000);
    } finally {
      vi.useRealTimers();
    }
  });

  // The card's tunnel beside the page's own older look at qBittorrent said
  // torrents were getting out past a VPN that had only changed its address.
  it("has the qBittorrent behind it as it is now, whichever reading of the tunnel is shown", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      const at = (address: string, tunnelDown = false) =>
        vi.stubGlobal(
          "fetch",
          vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input));
            if (url.host === "gluetun.local:8000") {
              if (tunnelDown) throw new TypeError("fetch failed");
              return new Response(JSON.stringify(url.pathname === "/v1/publicip/ip" ? { public_ip: address } : { status: "running" }));
            }
            if (url.pathname === "/api/v2/auth/login") return new Response("Ok.", { headers: { "set-cookie": "SID=abc; path=/" } });
            return new Response(
              JSON.stringify({ rid: 1, full_update: true, torrents: { h1: { name: "t", state: "downloading" } }, server_state: { dl_info_speed: 9000, up_info_speed: 0, last_external_address_v4: address } })
            );
          })
        );
      const verdict = async () => guardVerdict((await vpn()).data as GluetunSnapshot);
      at("203.0.113.1");
      expect(await verdict()).toMatchObject({ level: "ok", compared: true });
      vi.setSystemTime(4_600_000);
      at("203.0.113.2");
      await getMonitorSnapshot(list(), false);
      at("203.0.113.2", true);
      vi.setSystemTime(4_900_000);
      expect(await vpn()).toMatchObject({ readAt: 4_600_000, data: { publicIp: "203.0.113.2" } });
      expect(await verdict()).toMatchObject({ level: "ok", exposed: false, compared: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("has none from another address, nor from before it was turned off, nor before its first", async () => {
    await vpn();
    goDown();
    expect((await vpn({ url: "http://other.local:8000" })).data).toBeNull();
    expect((await vpn()).data).not.toBeNull();
    expect(await getServiceDetail("vpn", list({ enabled: false }), false)).toBeNull();
    expect((await vpn()).data).toBeNull();
    expect((await getServiceDetail("sonarr", list(), false))!.data).toBeNull();
  });
});

// #1484: an Unraid's page showed the disks as they were when it was last
// open, and its card as they were a minute ago.
describe("an outage while the card has the newer reading", () => {
  const tower = integrationSchema.parse({ id: "tower", type: "unraid", url: "http://tower.local", apiKey: "k" });
  const answers = (kilobytes: { free: number; total: number }) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_: unknown, init?: RequestInit) => {
        const { query } = JSON.parse(String(init?.body)) as { query: string };
        const free = String(kilobytes.free);
        const data = /\bvms\b/.test(query)
          ? { vms: { domains: [{ id: "v1", name: "Haos", state: "RUNNING" }] } }
          : /\barray\b/.test(query)
            ? { array: { state: "STARTED", capacity: { kilobytes: { free, used: String(kilobytes.total - kilobytes.free), total: String(kilobytes.total) } }, boot: null, parities: [], disks: [], caches: [] } }
            : {};
        return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
      })
    );
  const goDown = () => vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
  const page = async () => {
    const r = await getServiceDetail("tower", [tower], false);
    return r?.service === "unraid" ? r : null;
  };

  it("shows the card's, with what only the page reads as it last was", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      answers({ free: 18e9, total: 34e9 });
      const before = (await page())!;
      expect(before.data?.vms).toHaveLength(1);
      vi.setSystemTime(1_300_000);
      answers({ free: 3e9, total: 18e9 });
      await getMonitorSnapshot([tower], false);
      goDown();
      vi.setSystemTime(1_600_000);
      const during = (await page())!;
      expect(during.error).toBeTruthy();
      expect(during.readAt).toBe(1_300_000);
      expect(before.data!.array.free).toBe(18e12);
      expect(during.data!.array.free).toBe(3e12);
      expect(during.data!.vms).toEqual(before.data!.vms);
      // Which the page says, as they're older than the rest.
      expect([before.data!.vmsEarlier, during.data!.vmsEarlier]).toEqual([undefined, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the card's when the page was never open, without the VMs", async () => {
    answers({ free: 3e9, total: 18e9 });
    await getMonitorSnapshot([tower], false);
    goDown();
    const during = (await page())!;
    expect(during.error).toBeTruthy();
    expect(during.data).toMatchObject({ array: { free: 3e12 }, vms: null, system: null, vmsEarlier: true });
  });

  it("shows the page's own when that's the newer", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      answers({ free: 18e9, total: 34e9 });
      await getMonitorSnapshot([tower], false);
      vi.setSystemTime(1_300_000);
      answers({ free: 3e9, total: 18e9 });
      const before = (await page())!;
      goDown();
      expect(await page()).toMatchObject({ readAt: 1_300_000, data: { array: before.data!.array } });
    } finally {
      vi.useRealTimers();
    }
  });
});

// A lighter integration has no page (#755): no detail read, and its address
// leads to the service, or to its settings when that isn't one to open.
describe("a full integration's Open (#1409)", () => {
  it("leads to the matching app, over the address the server reads", async () => {
    const at = async (apps?: { name: string; url: string }[]) => (await getServiceDetail("sonarr", list(), false, apps))!.openUrl;
    expect(await at()).toBe("http://sonarr.local:8989");
    expect(await at([{ name: "Sonarr", url: "https://sonarr.example.com" }])).toBe("https://sonarr.example.com");
  });
});

describe("a lite integration", () => {
  const pihole = integrationSchema.parse({ id: "dns", type: "pihole", url: "http://pi.hole/", apiKey: "k" });
  it("has no detail, and leads to the service", async () => {
    expect(await getServiceDetail("dns", [pihole], false)).toBeNull();
    expect(liteIntegrationTarget("dns", [pihole])).toBe("http://pi.hole");
    expect(liteIntegrationTarget("dns", [{ ...pihole, url: "pi.hole" }])).toBe("/admin/integrations?edit=dns");
    expect(liteIntegrationTarget("sonarr", [integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://s" })])).toBeUndefined();
    // The app people open, for the same service, over the address the
    // server reads: by host, else by name, and only when it's the one.
    const byHost = [{ name: "DNS", url: "http://pi.hole/admin/" }, { name: "Router", url: "http://192.168.1.1" }];
    expect(liteIntegrationTarget("dns", [pihole], byHost)).toBe("http://pi.hole/admin/");
    const byName = [{ name: "Pi-hole", url: "https://dns.home.lan/admin" }];
    expect(liteIntegrationTarget("dns", [{ ...pihole, url: "http://pihole:80" }], byName)).toBe("https://dns.home.lan/admin");
    // Another service on the same host, at another port, isn't it.
    const neighbour = [{ name: "Old NAS", url: "http://pi.hole:9" }];
    expect(liteIntegrationTarget("dns", [pihole], neighbour)).toBe("http://pi.hole");
    const two = [...byName, { name: "pihole", url: "https://dns2.home.lan" }];
    expect(liteIntegrationTarget("dns", [{ ...pihole, url: "http://pihole:80" }], two)).toBe("http://pihole");
  });
  // #1136: a second one's Open went to the app that was the first's.
  it("leaves an app that's another integration's to it, whatever it's named", () => {
    const second = integrationSchema.parse({ id: "dns2", type: "pihole", name: "Pi-hole 2", url: "http://10.0.0.6:8080", apiKey: "k" });
    const unnamed = { ...second, name: "Pi-hole" };
    const app = [{ name: "Pi-hole", url: "http://pi.hole/admin/" }];
    expect(liteIntegrationTarget("dns", [pihole, second], app)).toBe("http://pi.hole/admin/");
    expect(liteIntegrationTarget("dns2", [pihole, second], app)).toBe("http://10.0.0.6:8080");
    expect(liteIntegrationTarget("dns2", [pihole, unnamed], app)).toBe("http://10.0.0.6:8080");
    // Its kind's name says nothing where there are two of the kind.
    const proxied = [{ name: "Pi-hole", url: "https://dns.home.lan/admin" }];
    expect(liteIntegrationTarget("dns2", [pihole, second], proxied)).toBe("http://10.0.0.6:8080");
    expect(liteIntegrationTarget("dns2", [pihole, second], [{ name: "Pi-hole 2", url: "https://dns2.home.lan" }])).toBe("https://dns2.home.lan");
  });

  it("tells services that share a host by their paths", () => {
    const at = (id: string, type: string, url: string) => integrationSchema.parse({ id, type, url });
    const subs = [at("bazarr", "bazarr", "http://bazarr:6767"), at("sonarr", "sonarr", "https://home.lan/sonarr"), at("lidarr", "lidarr", "https://home.lan/lidarr/")];
    const apps = ["Bazarr", "Sonarr", "Lidarr"].map((name) => ({ name, url: `https://home.lan/${name.toLowerCase()}` }));
    // Another's host, but not its place.
    expect(liteIntegrationTarget("bazarr", subs, apps)).toBe("https://home.lan/bazarr");
    expect(liteIntegrationTarget("lidarr", subs, apps)).toBe("https://home.lan/lidarr");
  });
  // #818's try-out: Traefik's dashboard is a 404 without its slash.
  it("keeps the slash a page's address ends in", () => {
    const traefik = integrationSchema.parse({ id: "edge", type: "traefik", url: "http://traefik:8080/" });
    expect(liteIntegrationTarget("edge", [traefik])).toBe("http://traefik:8080");
    expect(liteIntegrationTarget("edge", [traefik], [{ name: "Traefik", url: "http://traefik:8080/dashboard/" }])).toBe("http://traefik:8080/dashboard/");
  });
  // #818's try-out: Caddy's Open showed a blank page, its metrics site's.
  it("leads one with no page of its own to its settings, or to its app", () => {
    const caddy = integrationSchema.parse({ id: "proxy", type: "caddy", url: "http://caddy:9180" });
    expect(liteIntegrationTarget("proxy", [caddy])).toBe("/admin/integrations?edit=proxy");
    expect(liteIntegrationTarget("proxy", [caddy], [{ name: "Caddy", url: "https://caddy.home.lan" }])).toBe("https://caddy.home.lan");
  });
});
