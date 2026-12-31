import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { checkApp, checkSignature } from "@/lib/status-check";
import { clearLatestChecks, publishChecks } from "@/lib/status-latest";
import { swrCache } from "@/lib/swr-cache";
import type { Overview } from "@/lib/admin-overview";
import type { AppItem } from "@/lib/schema";

// What needs the admin (#591), read from what the app already holds: the
// poller's latest checks as /api/status answers them, the integrations'
// snapshot, the accounts and the security checklist. checkApp is stubbed, so
// nothing touches the network; no integration is configured.
vi.mock("@/lib/status-check", async (orig) => ({
  ...(await orig<typeof import("@/lib/status-check")>()),
  checkApp: vi.fn(async () => ({ up: true, status: 200, ms: 12 })),
}));

let GET: typeof import("./route").GET;
let session: string;
let configured: AppItem[];

const HOUR = 3_600_000;

beforeAll(async () => {
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({
      settings: {
        statusChecks: true,
        statusAnnouncements: [
          {
            id: "window",
            kind: "maintenance",
            title: "NAS firmware",
            startsAt: new Date(Date.now() - HOUR).toISOString(),
            endsAt: new Date(Date.now() + HOUR).toISOString(),
            apps: ["nas"],
          },
        ],
      },
      apps: [
        { id: "plex", name: "Plex", url: "https://plex.example.com" },
        { id: "nas", name: "NAS", url: "https://nas.example.com" },
        { id: "git", name: "Git", url: "https://git.example.com" },
        { id: "quiet", name: "Quiet", url: "https://quiet.example.com", monitor: false },
      ],
      auth: {
        users: [
          { id: "admin", role: "admin" },
          { id: "sam", name: "Sam", role: "member", requireTwoFactor: true },
        ],
      },
    }),
    "utf8"
  );
  ({ GET } = await import("./route"));
  configured = (await (await import("@/lib/config")).readConfigInternal()).apps;
  session = await adminSession();
});

beforeEach(() => {
  vi.mocked(checkApp).mockClear();
  clearLatestChecks();
  swrCache("status-probe", 0).deleteWhere(() => true);
});

// A round as the poller would publish it: every monitored app down but Plex.
function pollerRound() {
  const monitored = configured.filter((a) => a.monitor);
  publishChecks(
    monitored.map((a) => ({
      result: a.id === "plex" ? { id: a.id, up: true, status: 200, ms: 20 } : { id: a.id, up: false, status: 503, ms: 9 },
      at: Date.now() - 30_000,
      signature: checkSignature(a),
    })),
    monitored.map((a) => a.id)
  );
}
const read = async () => (await (await GET(request("/api/overview", { session }))).json()) as Overview;

describe("GET /api/overview", () => {
  it("is for admins only", async () => {
    expect((await GET(request("/api/overview"))).status).toBe(401);
    expect((await GET(request("/api/overview", { session: await memberSession("sam") }))).status).toBe(401);
    const res = await GET(request("/api/overview", { session }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("lists an app that is down, and not one that is down inside its maintenance window", async () => {
    pollerRound();
    const o = await read();
    const apps = o.attention.filter((a) => a.area === "apps").map((a) => a.id);
    expect(apps).toEqual(["app:git"]);
    expect(o.badges.checks).toEqual({ text: "1 down", level: "bad" });
    expect(o.stats.find((s) => s.id === "apps")).toMatchObject({ value: "1 of 3 up", detail: "Git is down" });
    // Served from the poller's round: the Overview probes nothing itself.
    expect(checkApp).not.toHaveBeenCalled();
    // The window that is running is what is coming up.
    expect(o.upcoming.map((u) => u.what)).toEqual(["NAS firmware"]);
  });

  it("lists an account that has to set up a second factor, and the checklist's rows", async () => {
    pollerRound();
    const o = await read();
    expect(o.attention.find((a) => a.id === "account:sam")).toMatchObject({
      level: "warn",
      title: "Sam hasn't set up two-factor",
      href: "/admin/people?edit=sam&section=sign-in",
    });
    expect(o.badges.people).toEqual({ text: "1", level: "warn" });
    // The admin here has no second factor: the checklist says so, and the
    // Overview sends them to their own account page for it.
    expect(o.attention.find((a) => a.id === "security:totp")).toMatchObject({ where: "My account → Sign-in", href: "/account?section=sign-in" });
    expect(o.badges.overview.text).toBe(String(o.attention.length));
    // Worst first.
    const order = o.attention.map((a) => (a.level === "bad" ? 0 : a.level === "warn" ? 1 : 2));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("counts an app the poller hasn't reached from a probe, as /api/status would", async () => {
    const o = await read();
    expect(checkApp).toHaveBeenCalledTimes(3);
    expect(o.attention.filter((a) => a.area === "apps")).toEqual([]);
    expect(o.stats.find((s) => s.id === "apps")).toMatchObject({ value: "3 of 3 up", level: "ok" });
  });

  it("says a newer version ran on the folder before this one (#1458)", async () => {
    const note = path.join(path.dirname(process.env.CONFIG_PATH!), "last-version.json");
    const items = async () => (await read()).attention.filter((a) => a.id === "config:newer");
    expect(await items()).toEqual([]);
    await fs.writeFile(note, JSON.stringify({ version: "99.0.0", started: new Date().toISOString() }));
    expect(await items()).toEqual([expect.objectContaining({ level: "warn", detail: expect.stringContaining("It was 99.0.0, and this is ") })]);
    await fs.rm(note);
  });
});
