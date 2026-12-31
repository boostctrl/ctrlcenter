import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getServiceDetail } from "./monitor-detail";
import { getMonitorSnapshot } from "./monitor";
import { recordSnapshot, resetHistory } from "./monitor-history";
import { swrCache } from "./swr-cache";
import { integrationSchema, type Integration } from "./schema";
import type { GluetunSnapshot } from "./services/gluetun";
import type { LiteSnapshot } from "./services/lite";
import { guardVerdict } from "./vpn-guard";
import { detailLevel } from "@/components/monitor/trouble";
import { FAKE_KEY, PROXMOX_TOKEN, proxmoxAnswer, startFakeServices } from "../scripts/fake-services.mjs";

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

  // #802: read for this page alone, and the page is there without it.
  it("has the port that qBittorrent listens on, where it says", async () => {
    const listensOn = async () => {
      const d = await getServiceDetail("vpn", list(), false);
      return d?.service === "gluetun" ? d.data?.guarding?.listensOn : undefined;
    };
    expect(await listensOn()).toBeNull();
    const answer = globalThis.fetch;
    const settings = vi.fn(() => new Response(JSON.stringify({ listen_port: 6881, proxy_password: "secret" })));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input) === "http://qb.local:8080/api/v2/app/preferences" ? settings() : answer(input))));
    expect(await listensOn()).toBe(6881);
    expect(settings).toHaveBeenCalledTimes(1);
    // Its card asks only for an admin.
    await getMonitorSnapshot(list(), false);
    expect(settings).toHaveBeenCalledTimes(1);
  });

  // Slow downloads are looked into there.
  it("says on qBittorrent's page too that it isn't on the VPN's port, where a Gluetun stands before it", async () => {
    const answer = globalThis.fetch;
    let port = 6881;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const { host, pathname } = new URL(String(input));
        if (host.startsWith("qb") && pathname.endsWith("/app/preferences")) return Response.json({ listen_port: port });
        return pathname === "/v1/portforward" ? Response.json({ port: 51413 }) : answer(input);
      })
    );
    const page = (id: string, over?: Partial<Integration>) => {
      swrCache("qbittorrent-port", 0).deleteWhere(() => true);
      return getServiceDetail(id, list(over), false);
    };
    const said = await page("qb");
    expect(said?.vpnPort).toMatchObject({ id: "vpn", says: expect.stringMatching(/^The VPN forwards 51413, and qBittorrent listens on 6881, so/) });
    expect(detailLevel(said!, 0)).toBe("warn");
    // Not on another's, nor with none behind it, nor once they're the same.
    expect(await page("qb-2")).not.toHaveProperty("vpnPort");
    expect(await page("qb", { guards: false })).not.toHaveProperty("vpnPort");
    port = 51413;
    expect(await page("qb")).not.toHaveProperty("vpnPort");
    expect(detailLevel((await page("vpn"))!, 0)).toBeNull();
    port = 6881;
    expect(detailLevel((await page("vpn"))!, 0)).toBe("warn");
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

// #1482: its page said "Live" over a card that said "No backup in the last day".
describe("a Proxmox VE's page", () => {
  const wait = async (alerts: Partial<Integration>) => {
    const pve = integrationSchema.parse({ id: "pve", type: "proxmox", url: "https://pve.local:8006", username: PROXMOX_TOKEN, apiKey: FAKE_KEY, ...alerts });
    const result = await getServiceDetail("pve", [pve], false);
    expect(result?.data).toBeTruthy();
    return result?.service === "proxmox" ? result.data?.noBackupAfter : null;
  };

  it("has how long the alert for a day with no backup waits, as its card does, also while it doesn't answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const { status, body } = proxmoxAnswer(url.pathname.replace(/^\/api2\/json/, ""), url.searchParams, (init.headers as Record<string, string>).Authorization);
        return Response.json(body, { status });
      })
    );
    expect(await wait({})).toBeUndefined();
    expect(await wait({ alertOn: ["noBackup"], alertAfter: { noBackup: 60 } })).toBe(60);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    expect(await wait({ alertOn: ["noBackup"], alertAfter: { noBackup: 90 } })).toBe(90);
    expect(await wait({})).toBeUndefined();
  });
});

describe("a full integration's Open (#1409)", () => {
  it("leads to the matching app, over the address the server reads", async () => {
    const at = async (apps?: { name: string; url: string }[]) => (await getServiceDetail("sonarr", list(), false, apps))!.openUrl;
    expect(await at()).toBe("http://sonarr.local:8989");
    expect(await at([{ name: "Sonarr", url: "https://sonarr.example.com" }])).toBe("https://sonarr.example.com");
  });
});

// #1442: a lighter integration's page is its card's own reading.
// #1443: the six that had no alerts before 3.10 say on their pages that they
// can be had, and what one that's on would say now.
describe("an integration's alerts, on its page", () => {
  it("has which are on, and what they say of it, also as last read while it doesn't answer", async () => {
    vi.unstubAllGlobals();
    const services = await startFakeServices();
    try {
      const page = (over: Partial<Integration> = {}) => getServiceDetail("requests", [integrationSchema.parse({ id: "requests", type: "seerr", url: `${services.base}/seerr`, apiKey: FAKE_KEY, ...over })], false);
      expect(await page()).toMatchObject({ alertsOn: [], standing: [] });
      const on = { alertOn: ["waiting"], alertOver: { waiting: 0 } };
      const standing = [{ text: expect.stringMatching(/^\d+ requests? (is|are) waiting for approval$/), warn: true }];
      expect(await page(on)).toMatchObject({ error: null, alertsOn: ["waiting"], standing });
      vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
      expect(await page(on)).toMatchObject({ error: "HTTP 500", alertsOn: ["waiting"], standing });
      // Nothing of the kind on another's.
      expect(await getServiceDetail("sonarr", list(), false)).not.toHaveProperty("alertsOn");
    } finally {
      await services.close();
    }
  });
});

// #985: only who may approve is told of Seerr's servers, as last read too.
describe("a Seerr's servers, on its page", () => {
  it("are there for who may approve, and no trace of them for anyone else", async () => {
    vi.unstubAllGlobals();
    const services = await startFakeServices();
    try {
      const page = async (allowActions: boolean, mayAct: boolean) =>
        JSON.stringify((await getServiceDetail("ours", [integrationSchema.parse({ id: "ours", type: "seerr", url: `${services.base}/seerr`, apiKey: FAKE_KEY, allowActions })], mayAct))!.data);
      const names = /Radarr|Sonarr|Ultra-HD|choose/;
      expect(await page(true, true)).toMatch(names);
      expect(await page(true, false)).not.toMatch(names);
      expect(await page(false, true)).not.toMatch(names);
      expect(await page(true, true)).toMatch(names);
      vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
      expect(await page(true, true)).toMatch(names);
      expect(await page(true, false)).not.toMatch(names);
    } finally {
      await services.close();
    }
  });

  // It said to turn on the actions that were on.
  it("says that an admin's own second factor is what's missing, only where it is", async () => {
    const page = (allowActions: boolean, mayAct: boolean) => getServiceDetail("ours", [integrationSchema.parse({ id: "ours", type: "seerr", url: "http://seerr.invalid", apiKey: FAKE_KEY, allowActions })], mayAct);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect(await page(true, false)).toMatchObject({ actionsAllowed: false, needsTwoFactor: true });
    expect(await page(true, true)).not.toHaveProperty("needsTwoFactor");
    expect(await page(false, false)).not.toHaveProperty("needsTwoFactor");
  });
});

describe("a lighter integration's page", () => {
  const gatus = (over: Partial<Integration> = {}) => integrationSchema.parse({ id: "checks", type: "gatus", url: "http://gatus.local:8080", ...over });
  const page = (over?: Partial<Integration>) => getServiceDetail("checks", [gatus(over)], true, [{ name: "Gatus", url: "https://status.example.com" }]);
  const answers = (ok: boolean) =>
    vi.stubGlobal("fetch", vi.fn(async () => (ok ? new Response(JSON.stringify([{ key: "home_router", name: "Router", group: "Home", results: [{ success: false }] }])) : new Response("", { status: 500 }))));

  it("has the reading, when it was taken, where it opens, and whether its problems send an alert", async () => {
    answers(true);
    const detail = await page();
    expect(detail).toMatchObject({ service: "gatus", label: "Gatus", error: null, openUrl: "https://status.example.com", alerts: false, data: { trouble: [{ text: "1 endpoint is failing", found: ["Home/Router"] }] } });
    expect(detail!.readAt).toBeGreaterThan(0);
    // The reading its card has, with nothing more asked of the service.
    await getMonitorSnapshot([gatus()], false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await page({ alertOn: ["health"] })).toMatchObject({ alerts: true });
  });

  // Every line flat, its charts were the figures again.
  it("says whether its last day has anything to draw", async () => {
    vi.useFakeTimers();
    try {
      answers(true);
      const says = async (...before: [minutesAgo: number, up: number][]) => {
        resetHistory();
        vi.setSystemTime(Date.now() + 10 * 60_000);
        for (const [minutes, up] of before)
          recordSnapshot("checks", "gatus", { fields: [["Up", up], ["Endpoints", 1]].map(([label, number]) => ({ label, value: String(number), number })) }, Date.now() - minutes * 60_000);
        return (await page())!.overTime;
      };
      // One reading, its own: that more are being collected is said there.
      expect(await says()).toBe(true);
      expect(await says([5, 0])).toBe(false);
      expect(await says([5, 1])).toBe(true);
      expect(await says([600, 0], [300, 0])).toBe(false);
      expect(await says([600, 1], [300, 0])).toBe(true);
    } finally {
      resetHistory();
      vi.useRealTimers();
    }
  });

  // #1442: which providers rest is asked for by the page, and only then.
  it("says which ones a problem is about, asked for by the page alone, and as last said while it doesn't answer", async () => {
    vi.useFakeTimers();
    try {
      const asked: string[] = [];
      let [resting, up, which] = [1, true, true];
      vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
        const { pathname } = new URL(String(input));
        asked.push(pathname);
        if (!up || (!which && pathname === "/api/providers")) return new Response("", { status: 500 });
        return Response.json(
          pathname === "/api/badges" ? { episodes: 1, movies: 1, providers: resting, status: 0 } : pathname === "/api/providers" ? { data: [{ name: "yifysubtitles", status: "TooManyRequests", retry: "in 1 hour" }] } : { data: { bazarr_version: "1.6.3" } }
        );
      }));
      const bazarr = integrationSchema.parse({ id: "subs", type: "bazarr", url: "http://bazarr.local:6767", apiKey: "k" });
      const names = async () => ((await getServiceDetail("subs", [bazarr], true))!.data as LiteSnapshot).page!.found[1]?.names;
      const later = () => vi.setSystemTime(Date.now() + 10 * 60_000);
      await getMonitorSnapshot([bazarr], false);
      expect(asked).not.toContain("/api/providers");
      expect(await names()).toEqual(["yifysubtitles: TooManyRequests, back in 1 hour"]);
      which = false;
      expect(await names()).toBeUndefined();
      which = true;
      await names();
      up = false;
      later();
      expect(await names()).toEqual(["yifysubtitles: TooManyRequests, back in 1 hour"]);
      up = true;
      resting = 0;
      later();
      asked.length = 0;
      expect(await names()).toBeUndefined();
      expect(asked).not.toContain("/api/providers");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last one while the service doesn't answer, and says why", async () => {
    vi.useFakeTimers();
    try {
      answers(true);
      const first = await page();
      answers(false);
      vi.setSystemTime(Date.now() + 10 * 60_000);
      expect(await page()).toMatchObject({ data: first!.data, readAt: first!.readAt, error: "HTTP 500" });
    } finally {
      vi.useRealTimers();
    }
  });
});
