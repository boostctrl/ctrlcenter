import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getServiceDetail, liteIntegrationTarget } from "./monitor-detail";
import { swrCache } from "./swr-cache";
import { integrationSchema, type Integration } from "./schema";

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
  const g = globalThis as { __ctrlcenterQbitSessions?: Map<string, unknown>; __ctrlcenterQbitSync?: Map<string, unknown> };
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
  });

  it("offers no link to open: its address is an API, not a page", async () => {
    expect((await getServiceDetail("vpn", list(), false))?.openUrl).toBeNull();
    expect((await getServiceDetail("qb", list(), false))?.openUrl).toBe("http://qb.local:8080");
  });
});

// A lighter integration has no page (#755): no detail read, and its address
// leads to the service, or to its settings when that isn't one to open.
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
    expect(liteIntegrationTarget("dns", [pihole], byHost)).toBe("http://pi.hole/admin");
    const byName = [{ name: "Pi-hole", url: "https://dns.home.lan/admin" }];
    expect(liteIntegrationTarget("dns", [{ ...pihole, url: "http://pihole:80" }], byName)).toBe("https://dns.home.lan/admin");
    // Another service on the same host, at another port, isn't it.
    const neighbour = [{ name: "Old NAS", url: "http://pi.hole:9" }];
    expect(liteIntegrationTarget("dns", [pihole], neighbour)).toBe("http://pi.hole");
    const two = [...byName, { name: "pihole", url: "https://dns2.home.lan" }];
    expect(liteIntegrationTarget("dns", [{ ...pihole, url: "http://pihole:80" }], two)).toBe("http://pihole");
  });
});
