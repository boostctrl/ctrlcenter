import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProxyRoute } from "./discovery";
import type { Found } from "./discovery-server";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup, default: { lookup } }));
const { throughProxies } = await import("./discovery-server");

const route = (id: number, domain: string, host: string): ProxyRoute => ({
  integration: "npm", from: "NPM", id, domains: [domain], https: true, restricted: false, forwardScheme: "http", forwardHost: host, forwardPort: 8080,
});
const wiki: Found = {
  f: { key: "wiki", source: "docker", from: "Portainer", name: "Wiki", subtitle: "", url: "http://nas.lan:8080", icon: "", group: "", via: "port", integration: null, check: { type: "http" } },
  targets: ["nas.lan:8080"],
};

describe("looking up where a proxy's routes lead", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    lookup.mockReset();
  });

  it("tells a name and an address of one machine apart from another's", async () => {
    lookup.mockImplementation(async (h: string) => [{ address: h === "nas.lan" ? "10.0.0.5" : "10.0.0.9" }]);
    const r = await throughProxies([wiki], [route(1, "other.example.com", "10.0.0.9"), route(2, "wiki.example.com", "10.0.0.5")], null);
    expect(r.matched[0].url).toBe("https://wiki.example.com");
  });

  it("asks for a few names at a time, and stops when they don't answer", async () => {
    lookup.mockReturnValue(new Promise(() => undefined));
    const dead = Array.from({ length: 30 }, (_, i) => route(i, `a${i}.example.com`, `a${i}.home.lan`));
    let done = false;
    const reading = throughProxies([wiki], dead, null).then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(1400);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect((await reading).matched[0].url).toBe("http://nas.lan:8080");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lookup).toHaveBeenCalledTimes(4);
  });

  it("gets to every name when most of them answer", async () => {
    lookup.mockImplementation((h: string) => (h === "a0.home.lan" ? new Promise(() => undefined) : Promise.resolve([{ address: h === "nas.lan" ? "10.0.0.5" : "10.0.0.9" }])));
    const routes = [...Array.from({ length: 30 }, (_, i) => route(i, `a${i}.example.com`, `a${i}.home.lan`)), route(99, "wiki.example.com", "10.0.0.5")];
    const reading = throughProxies([wiki], routes, null);
    await vi.advanceTimersByTimeAsync(1600);
    expect((await reading).matched[0].url).toBe("https://wiki.example.com");
  });
});
