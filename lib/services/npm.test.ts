import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startFakeServices, FAKE_USER, FAKE_PASSWORD } from "../../scripts/fake-services.mjs";
import { forgetNpmTokens, getNpmDetail, getNpmSnapshot, listNpmProxyHosts, mapNpmHosts, npmSummary, npmTime, probeNpm } from "./npm";

// Nginx Proxy Manager (#653): its proxy hosts and certificates, read as an
// NPM user signed in by email and password.
let server: { base: string; close: () => Promise<void> };
let cfg: { url: string; username: string; password: string };
beforeAll(async () => {
  server = await startFakeServices();
  cfg = { url: `${server.base}/npm`, username: FAKE_USER, password: FAKE_PASSWORD };
});
afterAll(() => server.close());

const DAY = 86_400_000;

describe("reading NPM's answers", () => {
  it("reads an expiry in either of the forms NPM writes", () => {
    expect(npmTime("2026-12-24 04:17:54")).toBe(Date.UTC(2026, 11, 24, 4, 17, 54));
    expect(npmTime("2026-12-24T04:17:54.000Z")).toBe(Date.UTC(2026, 11, 24, 4, 17, 54));
    expect(npmTime("")).toBeNull();
  });

  it("takes NPM's switches as true/false or 1/0", () => {
    const [a, b] = mapNpmHosts([
      { id: 1, domain_names: ["A.lan"], forward_host: "x", forward_port: 80, enabled: 0, certificate_id: 3, access_list_id: 1, meta: { nginx_online: 0 } },
      { id: 2, domain_names: ["b.lan"], forward_host: "y", forward_port: "8080", enabled: true, certificate_id: 0 },
      { id: 3, domain_names: [] },
    ]);
    expect(a).toMatchObject({ domains: ["a.lan"], enabled: false, https: true, restricted: true, online: false });
    expect(b).toMatchObject({ forwardPort: 8080, enabled: true, https: false, restricted: false, online: null });
  });

  it("counts the certificates near their end and past it", () => {
    const now = Date.UTC(2026, 11, 1);
    const s = npmSummary([], [
      { id: 1, name: "a", domains: [], expiresAt: now + 30 * DAY, provider: "letsencrypt" },
      { id: 2, name: "b", domains: [], expiresAt: now + 3 * DAY, provider: "letsencrypt" },
      { id: 3, name: "c", domains: [], expiresAt: now - DAY, provider: "other" },
    ], now);
    expect(s).toMatchObject({ certificates: 3, expiring: 1, expired: 1, soonest: { name: "b" } });
    expect(s.certificateEnds).toEqual([
      { id: 1, name: "a", expiresAt: now + 30 * DAY },
      { id: 2, name: "b", expiresAt: now + 3 * DAY },
      { id: 3, name: "c", expiresAt: now - DAY },
    ]);
    // Certificates it couldn't read aren't none (#1443).
    expect(npmSummary([], null, now)).toMatchObject({ certificates: 0, soonest: null });
    expect("certificateEnds" in npmSummary([], null, now)).toBe(false);
  });
});

describe("against the sample NPM", () => {
  it("reads the tile's summary", async () => {
    expect(await getNpmSnapshot(cfg)).toMatchObject({ hosts: 10, enabled: 9, offline: 1, certificates: 3, expiring: 1, expired: 1, soonest: { name: "photos.home.lan, immich.home.lan" } });
  });

  it("reads the page: hosts turned on first, certificates by their end", async () => {
    const d = await getNpmDetail(cfg);
    expect(d.version).toBe("2.12.3");
    expect(d.proxyHosts.at(-1)?.domains).toEqual(["old-wiki.home.lan"]);
    expect(d.certificateList.map((c) => c.name)).toEqual(["legacy.example.com", "photos.home.lan, immich.home.lan", "*.home.lan"]);
  });

  it("gives discovery the hosts turned on", async () => {
    const hosts = await listNpmProxyHosts(cfg);
    expect(hosts.map((h) => h.id)).toEqual([1, 2, 9, 3, 10, 4, 5, 6, 8]);
  });

  it("signs in once, and says a wrong password plainly", async () => {
    const real = globalThis.fetch;
    const calls: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push(String(url));
      return real(url, init);
    });
    try {
      forgetNpmTokens();
      await getNpmSnapshot(cfg);
      await getNpmSnapshot(cfg);
      expect(calls.filter((u) => u.endsWith("/api/tokens"))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
    await expect(getNpmSnapshot({ ...cfg, username: "someone@else.lan" })).rejects.toThrow("Wrong email or password");
    await expect(getNpmSnapshot({ ...cfg, password: "" })).rejects.toThrow("Add the email and password of an NPM user");
  });

  it("keeps its token when it isn't allowed to see the certificates", async () => {
    const real = globalThis.fetch;
    const calls: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push(String(url));
      return String(url).endsWith("/api/nginx/certificates") ? Promise.resolve(Response.json({ error: {} }, { status: 403 })) : real(url, init);
    });
    try {
      forgetNpmTokens();
      const first = await getNpmSnapshot(cfg);
      await getNpmSnapshot(cfg);
      expect(first).toMatchObject({ hosts: 10, certificates: 0 });
      expect(calls.filter((u) => u.endsWith("/api/tokens"))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a user with two-factor on, saying why", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      String(url).endsWith("/api/tokens") ? Promise.resolve(Response.json({ requires_2fa: true, challenge_token: "c" })) : real(url, init)
    );
    try {
      await expect(getNpmSnapshot({ ...cfg, username: "two-factor@home.lan" })).rejects.toThrow(/two-factor/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says what answered the connection check", async () => {
    expect(await probeNpm(cfg)).toEqual({ ok: true, detail: "Nginx Proxy Manager 2.12.3, 10 proxy hosts" });
  });
});
