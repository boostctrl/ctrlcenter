import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { loadHistory, recordResults, setOutageNote } from "@/lib/status-history";

// The incidents feed (#295): outages with notes and announcements, with the
// status page's visibility.
let GET: typeof import("./route").GET;
let session: string;
let configPath: string;
const MIN = 60_000;
const t0 = Date.now() - 60 * MIN;
const config = (statusChecks: boolean) => ({
  settings: {
    title: "Home",
    statusChecks,
    statusAnnouncements: [{ id: "a", kind: "info", title: "Hello & welcome", body: "Hi" }],
  },
  apps: [
    { id: "pub", name: "Public App", url: "https://pub.example.com", private: false },
    { id: "priv", name: "Private App", url: "https://priv.example.com", private: true },
  ],
});

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(configPath, YAML.dump(config(true)), "utf8");
  ({ GET } = await import("./route"));
  session = await adminSession();
  await loadHistory();
  for (const id of ["pub", "priv"]) {
    recordResults([{ id, up: false, status: 503, ms: 5000 }], t0);
    recordResults([{ id, up: true, status: 200, ms: 10 }], t0 + 7 * MIN);
  }
  setOutageNote("pub", t0, "Router reboot");
});

describe("GET /status/feed.xml", () => {
  it("lists public outages with their notes, plus announcements, for a guest", async () => {
    const res = await GET(request("/status/feed.xml"));
    expect(res.headers.get("content-type")).toContain("application/atom+xml");
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    const xml = await res.text();
    expect(xml).toContain("<title>Home status</title>");
    expect(xml).toContain("<title>Public App was down for 7m</title>");
    expect(xml).toContain("Note: Router reboot");
    expect(xml).toContain("<title>Notice: Hello &amp; welcome</title>");
    expect(xml).not.toContain("Private App");
  });

  // #1399: it gave the address the server listens on, which a feed reader
  // elsewhere can't open.
  it("links to the address the site is reached at, through a proxy or not", async () => {
    const links = async (headers: Record<string, string>) => {
      const res = await GET(request("/status/feed.xml", { headers }));
      const xml = await res.text();
      expect(xml).not.toContain("localhost");
      return [...new Set([...xml.matchAll(/href="([^"]+?)\/status/g)].map((m) => m[1]))].concat(res.headers.get("cache-control")!);
    };
    // Built from what was asked, so no shared cache may keep it for others.
    const own = "private, max-age=300";
    expect(await links({ host: "192.168.1.5:3000" })).toEqual(["http://192.168.1.5:3000", own]);
    expect(await links({ host: "ctrlcenter:3000", "x-forwarded-host": "home.example.com", "x-forwarded-proto": "https" })).toEqual(["https://home.example.com", own]);
    // The address in the settings may be a home network's: it isn't told.
    const given = config(true);
    await fs.writeFile(configPath, YAML.dump({ ...given, settings: { ...given.settings, siteUrl: "http://192.168.1.9:3000/" } }), "utf8");
    try {
      expect(await links({ host: "ctrlcenter:3000", "x-forwarded-host": "home.example.com", "x-forwarded-proto": "https" })).toEqual(["https://home.example.com", own]);
    } finally {
      await fs.writeFile(configPath, YAML.dump(config(true)), "utf8");
    }
  });

  it("includes private apps for the admin, never cached", async () => {
    const res = await GET(request("/status/feed.xml", { session }));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).toContain("Private App was down");
  });

  it("is never cached for a member either, whose feed can list what's shared with them", async () => {
    const res = await GET(request("/status/feed.xml", { session: await memberSession("sam") }));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("carries only announcements while status checks are off", async () => {
    await fs.writeFile(configPath, YAML.dump(config(false)), "utf8");
    try {
      const xml = await (await GET(request("/status/feed.xml"))).text();
      expect(xml).not.toContain("was down");
      expect(xml).toContain("Hello &amp; welcome");
    } finally {
      await fs.writeFile(configPath, YAML.dump(config(true)), "utf8");
    }
  });
});
