import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// A session used from somewhere new is announced (#382); behind Cloudflare,
// each of its servers is not somewhere new (#675).
const notified = vi.fn();
vi.mock("./security-alerts", () => ({ notifySecurityEvent: (e: unknown) => notified(e) }));

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-session-watch-"));
  notified.mockClear();
  vi.resetModules();
  vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
  vi.stubEnv("CTRLCENTER_PEER_HEADER", "1");
  vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
});
afterEach(() => vi.unstubAllEnvs());

// The app behind one reverse proxy (10.0.0.2), with TRUSTED_PROXIES as
// given; `use(xff)` is a request whose X-Forwarded-For the proxy passed on.
async function behindProxy(proxies: string) {
  vi.stubEnv("TRUSTED_PROXIES", proxies);
  const { NextRequest } = await import("next/server");
  const { createSession, getSession } = await import("./sessions");
  const { watchSessionAddress } = await import("./session-watch");
  return {
    async signIn(ip: string) {
      return createSession({ ip, userAgent: "Safari on iOS" });
    },
    async use(id: string, xff: string) {
      const request = new NextRequest("https://dash.example/api/status", {
        headers: { "x-forwarded-for": xff, "x-ctrlcenter-peer": "10.0.0.2", "user-agent": "Safari on iOS" },
      });
      await watchSessionAddress(request, (await getSession(id))!);
    },
  };
}
const moves = () => notified.mock.calls.map(([e]) => (e as { kind: string; ip: string }).ip);
const EDGES = ["172.70.4.5", "162.158.90.12", "104.23.1.9", "172.71.8.8", "108.162.200.1", "141.101.70.2", "188.114.97.3", "104.16.5.5", "173.245.49.1", "2a06:98c0:3600::103"];

describe("watchSessionAddress behind Cloudflare (#675)", () => {
  it("counts Cloudflare's servers as one place until TRUSTED_PROXIES names it", async () => {
    const app = await behindProxy("");
    const id = await app.signIn("192.168.7.20");
    // Out of the house, through Cloudflare: one move, then nothing for
    // every other server of its that passes the session's requests on.
    for (const edge of EDGES) await app.use(id, `198.51.100.7, ${edge}`);
    expect(moves()).toEqual(["172.70.4.5"]);
  });

  it("sees the visitor once Cloudflare is named, and only a real move is news", async () => {
    const app = await behindProxy("cloudflare");
    const id = await app.signIn("192.168.7.20");
    for (const edge of EDGES) await app.use(id, `198.51.100.7, ${edge}`);
    expect(moves()).toEqual(["198.51.100.7"]);
    await app.use(id, "203.0.113.80, 172.70.4.5");
    expect(moves()).toEqual(["198.51.100.7", "203.0.113.80"]);
  });

  it("takes the first address of a session from before the setting as its own, quietly", async () => {
    const app = await behindProxy("cloudflare");
    // Signed in when the app still took Cloudflare's server for the visitor.
    const id = await app.signIn("172.70.4.5");
    await app.use(id, "198.51.100.7, 162.158.90.12");
    await app.use(id, "198.51.100.7, 104.23.1.9");
    expect(moves()).toEqual([]);
    // From there, somewhere else is news.
    await app.use(id, "203.0.113.80, 172.70.4.5");
    expect(moves()).toEqual(["203.0.113.80"]);
  });
});
