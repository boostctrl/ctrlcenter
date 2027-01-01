import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, otherAdminSession } from "@/lib/testing/routes";
import { checkApp, checkSignature } from "@/lib/status-check";
import { clearLatestChecks, publishChecks } from "@/lib/status-latest";
import { swrCache } from "@/lib/swr-cache";
import type { AppItem } from "@/lib/schema";

// The public status endpoint (#289): it must never reveal a private app to a
// signed-out caller, and it serves the background poller's latest checks
// rather than probing again (#278). checkApp is stubbed, so nothing touches the network.
vi.mock("@/lib/status-check", async (orig) => ({
  ...(await orig<typeof import("@/lib/status-check")>()),
  checkApp: vi.fn(async () => ({ up: true, status: 200, ms: 12 })),
}));

let GET: typeof import("./route").GET;
let session: string;
// The apps as the route sees them (schema defaults filled in), for signatures.
let configured: AppItem[];

const app = (id: string, isPrivate: boolean) => ({
  id,
  name: id,
  url: `https://${id}.example.com`,
  private: isPrivate,
  // The private app is shared with the member sam (#423).
  ...(isPrivate ? { audience: { users: ["sam"] } } : {}),
});

beforeAll(async () => {
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({
      settings: { statusChecks: true },
      apps: [app("public-app", false), app("private-app", true)],
    }),
    "utf8"
  );
  ({ GET } = await import("./route"));
  configured = (await (await import("@/lib/config")).readConfigInternal()).apps;
  session = await adminSession();
});

beforeEach(() => {
  vi.mocked(checkApp).mockClear();
  // No current checks and no cached probe unless a test sets one up.
  clearLatestChecks();
  swrCache("status-probe", 0).deleteWhere(() => true);
});

// Checks as the poller would publish them, for the apps configured above.
function pollerRound(at: number, ms = 99) {
  publishChecks(
    configured.map((a) => ({
      result: { id: a.id, up: false, status: 503, ms },
      at,
      signature: checkSignature(a),
    })),
    configured.map((a) => a.id)
  );
}

const ids = async (res: Response) =>
  ((await res.json()) as { results: { id: string }[] }).results.map((r) => r.id);

describe("GET /api/status", () => {
  it("shows a signed-out visitor only public apps", async () => {
    const res = await GET(request("/api/status"));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await ids(res)).toEqual(["public-app"]);
  });

  it("shows a member the public apps and the private ones shared with them (#423)", async () => {
    const sam = await memberSession("sam");
    const kim = await memberSession("kim");
    const seen = async (session: string) => (await ids(await GET(request("/api/status", { session })))).sort();
    expect(await seen(sam)).toEqual(["private-app", "public-app"]);
    expect(await seen(kim)).toEqual(["public-app"]);
  });

  it("shows the admin every app, from the same shared cache", async () => {
    expect(await ids(await GET(request("/api/status", { session })))).toEqual([
      "public-app",
      "private-app",
    ]);
  });

  it("serves the poller's current round without probing again", async () => {
    const at = Date.now() - 60_000;
    pollerRound(at);
    const body = await (await GET(request("/api/status", { session }))).json();
    expect(body.checkedAt).toBe(at);
    expect(body.results).toEqual([
      { id: "public-app", up: false, status: 503, ms: 99, checkedAt: at },
      { id: "private-app", up: false, status: 503, ms: 99, checkedAt: at },
    ]);
    expect(checkApp).not.toHaveBeenCalled();
  });

  // #1395: what Refresh says when there's nothing newer.
  it("says when the first of the apps the caller sees is checked next", async () => {
    const at = Date.now() - 60_000;
    pollerRound(at);
    // Every 5 minutes, as nothing here says otherwise.
    expect((await (await GET(request("/api/status"))).json()).nextCheckAt).toBe(at + 5 * 60_000);
  });

  // #1183: a code and a reason say what an app is and where it runs, and were
  // sent to anyone who could see the app, whose pages then left them out.
  it("gives anyone but an admin words, not the code and the reason", async () => {
    const at = Date.now() - 60_000;
    const round = [
      { id: "public-app", up: false, status: null, ms: 5000, reason: "Name not found" },
      { id: "private-app", up: true, status: 401, ms: 9 },
    ];
    publishChecks(round.map((result, i) => ({ result, at, signature: checkSignature(configured[i]) })), configured.map((a) => a.id));
    const seen = async (session?: string) => (await (await GET(request("/api/status", session ? { session } : {}))).json()).results;
    expect(await seen(session)).toEqual(round.map((r) => ({ ...r, checkedAt: at })));
    const down = { id: "public-app", up: false, status: null, ms: 5000, answer: "Unreachable", checkedAt: at };
    expect(await seen()).toEqual([down]);
    expect(await seen(await memberSession("sam"))).toEqual([down, { id: "private-app", up: true, status: null, ms: 9, answer: "Working, at its own sign-in page", checkedAt: at }]);
  });

  // #819: the wall and the Status page said what was down, not since when.
  it("says since when an app that's down has been, as the poller marked it", async () => {
    const { recordResults } = await import("@/lib/status-history/store");
    const went = Date.now() - 30 * 60_000;
    recordResults([{ id: "public-app", up: false, status: 503, ms: 99 }], went);
    const at = Date.now() - 60_000;
    pollerRound(at);
    const body = await (await GET(request("/api/status"))).json();
    expect(body.results).toEqual([{ id: "public-app", up: false, status: null, ms: 99, answer: "Not working", downSince: went, checkedAt: at }]);
    recordResults([{ id: "public-app", up: true, status: 200, ms: 9 }], at);
  });

  // #916: an admin's status line. Nobody else is told, nor is a service asked.
  it("says what's wrong with the integrations to an admin alone, from what was read last", async () => {
    const { replaceIntegrations, updateAccount } = await import("@/lib/config");
    const { integrationSchema } = await import("@/lib/schema");
    const { getMonitorSnapshot } = await import("@/lib/monitor");
    const asked = vi.fn(async () => Promise.reject(new TypeError("fetch failed")));
    vi.stubGlobal("fetch", asked);
    try {
      const all = [integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://127.0.0.1:9", apiKey: "k" })];
      await replaceIntegrations(all);
      const told = async (session?: string) => (await (await GET(request("/api/status", session ? { session } : {}))).json()).integrations;
      expect(await told(session)).toBeUndefined();
      expect((await getMonitorSnapshot(all, false, { known: true }))[0]).toMatchObject({ data: null, error: null, at: null });
      await getMonitorSnapshot(all, false);
      expect(await told(session)).toEqual({ count: 1, name: "Sonarr", how: "silent" });
      expect(await told(await memberSession("sam"))).toBeUndefined();
      expect(await told()).toBeUndefined();
      // Nor a token, with an admin's session beside it or without, nor an admin
      // held until their second factor is set up.
      const { POST: MAKE } = await import("../tokens/route");
      const { token } = await (await MAKE(request("/api/tokens", { method: "POST", session, body: { name: "script", scope: "read" } }))).json();
      expect(token).toEqual(expect.any(String));
      for (const beside of [{ session }, {}]) {
        const body = await (await GET(request("/api/status", { ...beside, headers: { authorization: `Bearer ${token}` } }))).json();
        expect(body.results).toBeDefined();
        expect(body.integrations).toBeUndefined();
      }
      const held = await otherAdminSession("held");
      expect(await told(held)).toBeDefined();
      await updateAccount("held", { requireTwoFactor: true });
      expect(await told(held)).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      vi.stubEnv("ADMIN_PASSWORD", "pw");
      await replaceIntegrations([]);
    }
  });

  // A script's token ran out, and it went on with a visitor's answer.
  it("tells a token that's no good so, on each address it may read, and answers anyone without one", async () => {
    const { GET: history } = await import("./history/route");
    const { GET: detail } = await import("./history/[id]/route");
    const id = (await (await GET(request("/api/status"))).json()).results[0].id;
    const ask = [(h?: Record<string, string>) => GET(request("/api/status", { headers: h })), (h?: Record<string, string>) => history(request("/api/status/history", { headers: h })), (h?: Record<string, string>) => detail(request(`/api/status/history/${id}`, { headers: h }), { params: Promise.resolve({ id }) })];
    for (const get of ask) {
      const refused = await get({ authorization: `Bearer cct_0a1b2c3d_${"0".repeat(40)}` });
      expect(refused.status).toBe(401);
      expect(refused.headers.get("cache-control")).toContain("no-store");
      expect((await refused.json()).error).toMatch(/expired or been revoked/);
      expect((await get()).status).toBe(200);
      // The one a sign-in proxy in front puts on every request.
      expect((await get({ authorization: "Bearer eyJhbGciOi.x.y" })).status).toBe(200);
    }
  });

  it("tells a token that's asked too often to wait, and not that it's no good", async () => {
    const ask = () => GET(request("/api/status", { headers: { authorization: `Bearer cct_0a1b2c3d_${"0".repeat(40)}` } }));
    let res = await ask();
    for (let i = 0; i < 31 && res.status === 401; i++) res = await ask();
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await res.json()).error).toMatch(/^Too many requests with an API token\. Try again in /);
    expect((await GET(request("/api/status"))).status).toBe(200);
  });

  it("probes on demand when the poller's round is out of date", async () => {
    // Older than two default (5 min) intervals plus slack: the poller stalled.
    pollerRound(Date.now() - 12 * 60_000);
    const body = await (await GET(request("/api/status", { session }))).json();
    expect(body.results.map((r: { up: boolean }) => r.up)).toEqual([true, true]);
    expect(checkApp).toHaveBeenCalledTimes(2);
    // The probe is cached, so the next caller doesn't fan out again.
    await GET(request("/api/status"));
    expect(checkApp).toHaveBeenCalledTimes(2);
  });

  it("probes only the app the round doesn't describe as configured now", async () => {
    const at = Date.now() - 60_000;
    publishChecks(
      [
        {
          result: { id: "public-app", up: false, status: 503, ms: 99 },
          at,
          signature: checkSignature(configured[0]),
        },
        {
          result: { id: "private-app", up: false, status: 503, ms: 99 },
          at,
          // Checked before its URL was edited.
          signature: checkSignature({ ...configured[1], url: "https://old.example.com" }),
        },
      ],
      configured.map((a) => a.id)
    );
    const body = await (await GET(request("/api/status", { session }))).json();
    expect(checkApp).toHaveBeenCalledTimes(1);
    expect(body.results.map((r: { up: boolean }) => r.up)).toEqual([false, true]);
    // Each with its own time (#1403).
    const [polled, probed] = body.results.map((r: { checkedAt: number }) => r.checkedAt);
    expect(polled).toBe(at);
    expect(probed).toBeGreaterThan(at);
    expect(body.checkedAt).toBe(at);
  });

  it("judges freshness by each app's own interval (#292)", async () => {
    // 12 minutes old: stale for the global 5-minute interval, current for an
    // app checked every 30 minutes.
    const at = Date.now() - 12 * 60_000;
    const slow = { ...configured[0], interval: 30 };
    publishChecks(
      [
        { result: { id: slow.id, up: false, status: 503, ms: 99 }, at, signature: checkSignature(slow) },
        {
          result: { id: configured[1].id, up: false, status: 503, ms: 99 },
          at,
          signature: checkSignature(configured[1]),
        },
      ],
      configured.map((a) => a.id)
    );
    const configPath = process.env.CONFIG_PATH!;
    const raw = YAML.load(await fs.readFile(configPath, "utf8")) as { apps: Record<string, unknown>[] };
    raw.apps[0].interval = 30;
    await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    try {
      const body = await (await GET(request("/api/status", { session }))).json();
      // Only the 5-minute app is re-probed.
      expect(checkApp).toHaveBeenCalledTimes(1);
      expect(body.results.map((r: { up: boolean }) => r.up)).toEqual([false, true]);
    } finally {
      delete raw.apps[0].interval;
      await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    }
  });

  it("marks a down app inside a maintenance window (#293)", async () => {
    const configPath = process.env.CONFIG_PATH!;
    const original = await fs.readFile(configPath, "utf8");
    const raw = YAML.load(original) as { settings: Record<string, unknown> };
    raw.settings.statusAnnouncements = [
      { id: "m", kind: "maintenance", title: "NAS work", apps: [configured[0].id] },
    ];
    await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    try {
      pollerRound(Date.now() - 60_000);
      const body = await (await GET(request("/api/status", { session }))).json();
      expect(body.results.map((r: { maintenance?: boolean }) => r.maintenance ?? false)).toEqual([
        true,
        false,
      ]);
    } finally {
      await fs.writeFile(configPath, original, "utf8");
    }
  });

  // Which apps a window holds is told to an account that can see them (its
  // notifications, its API token), and to a visitor only once one is down.
  it("tells an account, and not a visitor, that an app that still answers is in one (#1486)", async () => {
    const configPath = process.env.CONFIG_PATH!;
    const original = await fs.readFile(configPath, "utf8");
    const raw = YAML.load(original) as { settings: Record<string, unknown> };
    raw.settings.statusAnnouncements = [{ id: "m", kind: "maintenance", title: "Works", apps: configured.map((a) => a.id) }];
    await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    try {
      const planned = async (r: Response) => (await r.json()).results.map((x: { planned?: boolean }) => x.planned ?? "not said");
      expect(await planned(await GET(request("/api/status", { session })))).toEqual([true, true]);
      expect(await planned(await GET(request("/api/status")))).toEqual(["not said"]);
    } finally {
      await fs.writeFile(configPath, original, "utf8");
    }
  });

  // #1527: with no result of its own to say it with, monitored or checked at all
  // or not.
  it("tells an account, and not a visitor, that an app nothing checks is in one", async () => {
    const configPath = process.env.CONFIG_PATH!;
    const original = await fs.readFile(configPath, "utf8");
    const raw = YAML.load(original) as { settings: Record<string, unknown>; apps: Record<string, unknown>[] };
    raw.apps[1].monitor = false;
    const said = async (as?: string) => {
      const body = await (await GET(request("/api/status", { session: as }))).json();
      return { results: body.results.map((r: { id: string }) => r.id), planned: body.planned };
    };
    const [first, second] = configured.map((a) => a.id);
    const window = (more: object) => (raw.settings.statusAnnouncements = [{ id: "m", kind: "maintenance", title: "Works", apps: [first, second], ...more }]);
    const save = () => fs.writeFile(configPath, YAML.dump(raw), "utf8");
    try {
      window({});
      await save();
      expect(await said(session)).toEqual({ results: [first], planned: [second] });
      expect((await said()).planned).toBeUndefined();
      raw.settings.statusChecks = false;
      await save();
      expect(await said(session)).toEqual({ results: [], planned: [first, second] });
      expect(await said()).toEqual({ results: [], planned: undefined });
      // Over by now, or an incident's: nothing.
      window({ endsAt: "2020-01-01T00:00:00Z" });
      await save();
      expect((await said(session)).planned).toBeUndefined();
      window({ kind: "incident" });
      await save();
      expect((await said(session)).planned).toBeUndefined();
    } finally {
      await fs.writeFile(configPath, original, "utf8");
    }
  });

  it("leaves out apps with monitoring off (#296)", async () => {
    const configPath = process.env.CONFIG_PATH!;
    const raw = YAML.load(await fs.readFile(configPath, "utf8")) as { apps: Record<string, unknown>[] };
    raw.apps[1].monitor = false;
    await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    try {
      expect(await ids(await GET(request("/api/status", { session })))).toEqual(["public-app"]);
    } finally {
      delete raw.apps[1].monitor;
      await fs.writeFile(configPath, YAML.dump(raw), "utf8");
    }
  });
});
