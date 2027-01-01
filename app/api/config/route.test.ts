import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { NextRequest } from "next/server";
import { useScratchConfig, request, adminSession, memberSession, otherAdminSession, latestAuditEntry, staleSession } from "@/lib/testing/routes";
import {
  getAppDetail,
  loadHistory,
  recordResults,
  setOutageNote,
} from "@/lib/status-history";

const told = vi.hoisted(() => vi.fn());
vi.mock("@/lib/security-alerts", async (real) => ({ ...(await real<typeof import("@/lib/security-alerts")>()), notifySecurityEvent: told }));

// Config export/import (#289), through the real handlers.
let route: typeof import("./route");
let restore: typeof import("./restore/route");
let configPath: string;
let session: string;

beforeAll(async () => {
  configPath = await useScratchConfig();
  route = await import("./route");
  restore = await import("./restore/route");
  session = await adminSession();
});

beforeEach(async () => {
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(configPath, YAML.dump({ settings: { title: "Before" } }), "utf8");
});

// What's here now, a restored config above all.
const kept = async () => (await import("@/lib/config")).readConfigInternal();
const importConfig = (body: unknown, auth = true) =>
  restore.POST(
    request("/api/config/restore", { method: "POST", body, session: auth ? session : undefined })
  );

describe("/api/config", () => {
  it("refuses export and import without a session", async () => {
    expect((await route.GET(request("/api/config"))).status).toBe(401);
    expect((await importConfig({ settings: {} }, false)).status).toBe(401);
  });

  it("credits an export with secrets to the admin who took it (#457)", async () => {
    const ada = await otherAdminSession("ada");
    expect((await route.GET(request("/api/config?secrets=1", { session: ada }))).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "export.secrets", account: "ada" });
  });

  it("exports the config without the admin credential", async () => {
    const res = await route.GET(request("/api/config", { session }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.settings.title).toBe("Before");
    // The accounts travel as a roster only (#423): no hash, no second factor;
    // the groups list (#505) with them, and the permission sets (#1183), here
    // as they start out.
    expect(body.auth).toEqual({
      permissions: {},
      users: [expect.objectContaining({ id: "admin", role: "admin", passwordHash: "", mustChangePassword: true })],
      groups: [],
    });
    expect(body.auth.users[0].totp).toMatchObject({ enabled: false, secret: "", recoveryCodes: [] });
  });

  it("says what an import brings back before it, and keeps that in the security log", async () => {
    const preview = await import("./restore/preview/route");
    const ask = (body: unknown, who: string | undefined = session) => preview.POST(request("/api/config/restore/preview", { method: "POST", body, session: who }));
    const file = {
      settings: { title: "After" },
      auth: { users: [{ id: "rae", name: "Rae", role: "member", passwordHash: "scrypt$x", enabled: true }] },
      integrations: [{ id: "s", type: "sonarr", url: "http://s", apiKey: "k", allowActions: true }],
    };
    expect((await preview.POST(request("/api/config/restore/preview", { method: "POST", body: file }))).status).toBe(401);
    expect((await ask(null)).status).toBe(400);
    const wrong = await ask({ integrations: 4 });
    expect([wrong.status, (await wrong.json()).error]).toEqual([400, "\"integrations\" in that file isn't a list."]);
    const was = await fs.readFile(configPath, "utf8");
    const res = await ask(file);
    expect(await res.json()).toEqual({ brings: ["An account comes back: Rae. It can sign in with the password it had.", "Actions are turned on for Sonarr."] });
    // Asking changed nothing.
    expect(await fs.readFile(configPath, "utf8")).toBe(was);
    expect((await importConfig(file)).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "config.imported", account: "admin", detail: "added Rae; actions turned on for Sonarr" });
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ kind: "config.imported" }), (await import("@/lib/schema")).configSchema.parse(YAML.load(was)).settings.alerts);
  });

  it("leaves secrets out of the export unless asked (#366)", async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({
        settings: { title: "Before" },
        integrations: [
          { id: "qb", type: "qbittorrent", url: "http://qb", username: "admin", password: "hunter2" },
          { id: "sonarr", type: "sonarr", url: "http://s", apiKey: "${SONARR_KEY}" },
        ],
        apps: [{ id: "nas", name: "NAS", url: "http://nas", checkMethod: "push", pushToken: "tok-123" }],
        // A calendar's secret address is a credential too (#380).
        widgets: [{ id: "cal", type: "calendar", url: "https://cal.test/private-abc/basic.ics" }],
      }),
      "utf8"
    );
    const plain = await (await route.GET(request("/api/config", { session }))).json();
    expect(plain.integrations.map((i: { id: string; url: string; password: string; apiKey: string }) => [i.id, i.url, i.password, i.apiKey])).toEqual([
      ["qb", "http://qb", "", ""],
      // An environment reference names no secret, so it stays.
      ["sonarr", "http://s", "", "${SONARR_KEY}"],
    ]);
    expect(plain.apps[0].pushToken).toBe("");
    expect(plain.widgets.find((w: { id: string }) => w.id === "cal").url).toBe("");
    expect(JSON.stringify(plain)).not.toContain("hunter2");
    expect(JSON.stringify(plain)).not.toContain("private-abc");

    const full = await (await route.GET(request("/api/config?secrets=1", { session }))).json();
    expect(full.integrations[0].password).toBe("hunter2");
    expect(full.apps[0].pushToken).toBe("tok-123");
    expect(full.widgets.find((w: { id: string }) => w.id === "cal").url).toBe("https://cal.test/private-abc/basic.ics");

    // Restoring the secret-less file keeps what the instance holds.
    plain.settings.title = "Restored";
    expect((await importConfig(plain)).status).toBe(200);
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: { title: string };
      integrations: { id: string; password: string; apiKey: string }[];
      apps: { pushToken: string }[];
      widgets: { id: string; url?: string }[];
    };
    expect(onDisk.settings.title).toBe("Restored");
    // Encrypted at rest (#370), and read back as it was; a reference stays.
    expect(onDisk.integrations[0].password).toMatch(/^enc:v1:/);
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).integrations[0].password).toBe("hunter2");
    expect(onDisk.integrations[1].apiKey).toBe("${SONARR_KEY}");
    // A push token and a calendar's address too (#889).
    expect(onDisk.apps[0].pushToken).toMatch(/^enc:v1:/);
    expect(onDisk.widgets.find((w) => w.id === "cal")?.url).toMatch(/^enc:v1:/);
    const read = await readConfigInternal();
    expect(read.apps[0].pushToken).toBe("tok-123");
    expect(read.widgets.find((w) => w.id === "cal")).toMatchObject({ url: "https://cal.test/private-abc/basic.ics" });
  });

  it("imports a valid file, replacing the config", async () => {
    const res = await importConfig({ settings: { title: "After" }, apps: [], bookmarks: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: { title: string };
    };
    expect(onDisk.settings.title).toBe("After");
  });

  // The two kinds of file were alike until one was needed.
  it("says in the file whether its secrets are in it, and keeps that out of the config", async () => {
    const files = await Promise.all(["", "?secrets=1"].map(async (q) => (await route.GET(request(`/api/config${q}`, { session }))).json()));
    expect(files.map((f: { withSecrets?: boolean }) => f.withSecrets)).toEqual([false, true]);
    expect((await importConfig(files[1])).status).toBe(200);
    expect(await fs.readFile(configPath, "utf8")).not.toContain("withSecrets");
  });

  it("rejects garbage with a clear 400 and leaves the file alone", async () => {
    const res = await importConfig({ apps: "not a list" });
    expect(res.status).toBe(400);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  it("imports a 2.13 backup, upgrading it on the way", async () => {
    const fixture = path.join(process.cwd(), "lib", "__fixtures__", "config-2.13.yaml");
    const res = await importConfig(YAML.load(await fs.readFile(fixture, "utf8")));
    expect(res.status).toBe(200);
    const body = await kept();
    expect(body.schemaVersion).toBe(3);
    expect(body.groups.length).toBeGreaterThan(0);
    expect(body.widgets.length).toBeGreaterThan(0);
  });

  it("names a row it would otherwise lose instead of importing without it (#403)", async () => {
    const integration = { id: "Sonarr 4K", type: "sonarr", url: "http://sonarr:8989", apiKey: "k" };
    const res = await importConfig({ settings: {}, integrations: [integration] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/integration "Sonarr 4K"/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");

    const widget = await importConfig({ settings: {}, widgets: [{ id: "notes", type: "notes" }, { id: "n2", type: "sticky" }] });
    expect(widget.status).toBe(400);
    expect((await widget.json()).error).toMatch(/widget "n2"/);

    const twice = await importConfig({ settings: {}, groups: [{ id: "dev", name: "Dev" }, { id: "dev", name: "Dev 2" }] });
    expect(twice.status).toBe(400);
    expect((await twice.json()).error).toMatch(/group "dev".*Duplicate/);
  });

  it("refuses a list past a cap instead of storing one no save would take (#403)", async () => {
    const feeds = Array.from({ length: 9 }, (_, n) => ({ id: `feed-${n}`, type: "feed", urls: ["https://x.test/rss"] }));
    const res = await importConfig({ settings: {}, widgets: feeds });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/At most 8 RSS feed cards/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");

    const many = Array.from({ length: 101 }, (_, n) => ({ id: `note-${n}`, type: "notes" }));
    const big = await importConfig({ settings: {}, widgets: many });
    expect(big.status).toBe(400);
    expect((await big.json()).error).toMatch(/101 widgets; CtrlCenter holds at most 100/);

    // Within every cap, a full 3.0 file imports as it did.
    const ok = await importConfig({
      settings: {},
      boards: [
        {
          id: "home",
          name: "Home",
          visibility: "public",
          icon: "mdi:home",
          theme: "Aurora",
          layout: { sections: [{ widget: "feed-0", span: 12, hidden: false, space: { top: 2 } }, { widget: "api" }] },
        },
      ],
      widgets: [
        ...feeds.slice(0, 8),
        { id: "api", type: "api", url: "https://api.test/v1", fields: [{ label: "Up", path: "$.up" }], thresholds: { warn: 1 } },
        { id: "tile", type: "integration", integration: "sonarr", visibility: "public" },
      ],
      groups: [{ id: "dev", name: "Dev", color: "sky" }],
      integrations: [{ id: "sonarr", type: "sonarr", url: "http://sonarr:8989", apiKey: "k" }],
    });
    expect(ok.status).toBe(200);
    const body = await kept();
    expect(body.widgets.map((w) => w.id)).toContain("tile");
    expect(body.boards[0].layout.sections).toHaveLength(2);
  });

  it("names what's wrong with one it can't read, in plain words", async () => {
    const said = async (file: object) => (await (await importConfig(file)).json()).error;
    expect(await said({ settings: {}, apps: [{ id: "a", name: "Plex", url: "nope" }] })).toBe('The app "Plex" in that file isn\'t valid: Invalid URL.');
    expect(await said({ settings: {}, bookmarks: [{ url: "https://bank.lan" }] })).toMatch(/^The bookmark at position 1 in that file isn't valid: \w+ is missing\.$/);
    expect(await said({ settings: { title: 5 } })).toMatch(/^That file isn't one CtrlCenter can import: settings\.title: /);
    expect(await said({ schemaVersion: 3, settings: {}, widgets: [{ id: "zz", type: "carousel" }] })).toBe('The widget "zz" in that file isn\'t valid: its type isn\'t one this CtrlCenter knows.');
    expect(await said({ schemaVersion: 3, settings: {}, widgets: [{ id: "zz" }] })).toBe('The widget "zz" in that file isn\'t valid: type is missing.');
    expect(await said({ schemaVersion: 3, settings: {}, widgets: [null] })).toMatch(/^The widget at position 1 in that file isn't valid: /);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  it("explains a backup from a newer release (#288)", async () => {
    const res = await importConfig({ schemaVersion: 99, settings: {} });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("A newer CtrlCenter than this one made that file. Upgrade CtrlCenter here, then import it again.");
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  // The proxy doesn't run on this one (#1338), so nothing is in front of the
  // route's own checks.
  it("takes none of the file before it knows an admin sent it, confirmed lately", async () => {
    const send = (over: { session?: string; headers?: Record<string, string> }) => request("/api/config/restore", { method: "POST", body: { settings: { title: "After" } }, ...over });
    const old = await adminSession();
    await staleSession(old);
    const held = await otherAdminSession("held");
    const { PATCH } = await import("@/app/api/accounts/[id]/route");
    expect((await PATCH(request("/api/accounts/held", { method: "PATCH", session, body: { requireTwoFactor: true } }), { params: Promise.resolve({ id: "held" }) })).status).toBe(200);
    const { token } = await (await import("@/lib/api-tokens")).createToken("admin", "t", "actions", 30);
    for (const [who, req, status] of [
      ["a visitor", send({}), 401],
      ["a member", send({ session: await memberSession("sam") }), 401],
      ["another site", send({ session, headers: { "sec-fetch-site": "same-site" } }), 401],
      ["an API token that's no one's", send({ headers: { authorization: "Bearer cct_nothing" } }), 401],
      ["an admin's API token", send({ headers: { authorization: `Bearer ${token}` } }), 401],
      ["and beside their session", send({ session, headers: { authorization: `Bearer ${token}` } }), 401],
      ["an admin held for two-factor", send({ session: held }), 401],
    ] as const) {
      expect((await restore.POST(req)).status, who).toBe(status);
      expect(req.bodyUsed, who).toBe(false);
    }
    // An admin is asked to confirm it's them, which a browser may not show
    // before the file has gone: it's let finish, and none of it is kept.
    const ask = send({ session: old });
    expect((await restore.POST(ask)).status).toBe(403);
    expect(ask.bodyUsed).toBe(true);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  it("doesn't take another program's file for an empty backup", async () => {
    for (const body of [{ hello: "world" }, {}, []]) {
      const res = await importConfig(body as object);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/^That file isn't one of CtrlCenter's backups/);
    }
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  it("says so when the file didn't all arrive, and changes nothing", async () => {
    const whole = request("/api/config/restore", { method: "POST", body: { settings: { title: "After" } }, session });
    const cut = new NextRequest(whole.url, { method: "POST", headers: whole.headers, body: (await whole.text()).slice(0, -5) });
    const res = await restore.POST(cut);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/^That file didn't arrive whole, so nothing was changed\./);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });

  it("answers for itself when the configuration here can't be read, and fills no log with it", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    await fs.writeFile(configPath, "settings: [", "utf8");
    for (let i = 0; i < 3; i++) {
      const res = await restore.POST(request("/api/config/restore", { method: "POST", body: {} }));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "The configuration couldn't be read" });
    }
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });

  // A disk that fills up part way: none of the file's own stay, which no list
  // would show, and what was here does (#1338).
  it.each([
    ["the second wallpaper", (to: string) => to.endsWith("wallpaper-lake-0a1b2c3d.png")],
    ["the config after them", (to: string) => to === configPath],
    ["the to-do lists as they are", (to: string) => to.endsWith("todo.bak")],
  ])("changes nothing, and leaves nothing, when there's no room for %s", async (_what, full) => {
    const uploads = path.join(path.dirname(configPath), "uploads");
    const names = ["wallpaper-hill-0a1b2c3d.png", "nas-0a1b2c3d.png", "wallpaper-lake-0a1b2c3d.png"];
    await fs.mkdir(uploads, { recursive: true });
    await fs.writeFile(path.join(uploads, names[1]), "png");
    await fs.mkdir(path.join(path.dirname(configPath), "todo"), { recursive: true });
    await fs.writeFile(path.join(path.dirname(configPath), "todo", "shopping.json"), JSON.stringify({ version: 1, at: 1, items: [] }));
    const rename = fs.rename;
    const disk = vi.spyOn(fs, "rename").mockImplementation(async (from, to) => {
      if (full(String(to))) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      return rename(from, to);
    });
    const res = await importConfig({ settings: { title: "After" }, uploads: names.map((name) => ({ name, data: Buffer.from("png").toString("base64") })) });
    disk.mockRestore();
    expect(res.status).toBe(507);
    expect((await res.json()).error).toMatch(/^There's no room on the server's disk for that backup, so nothing was changed\./);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
    expect(await fs.readdir(uploads)).toEqual([names[1]]);
    expect((await fs.readdir(path.dirname(configPath))).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    await fs.rm(uploads, { recursive: true });
  });

  it("refuses a cross-site import even with a valid session (CSRF)", async () => {
    const res = await restore.POST(
      request("/api/config/restore", {
        method: "POST",
        body: { settings: {} },
        session,
        headers: { "sec-fetch-site": "cross-site" },
      })
    );
    expect(res.status).toBe(401);
  });

  // #1344: an export carries every icon, however many; the import took 300.
  it("restores a library of 301 icons and wallpapers", async () => {
    const uploads = path.join(path.dirname(configPath), "uploads");
    await fs.rm(uploads, { recursive: true, force: true });
    await fs.mkdir(uploads, { recursive: true });
    const names = Array.from({ length: 301 }, (_, i) => `${i % 50 ? "icon" : "wallpaper"}-${i}.png`).sort();
    for (const name of names) await fs.writeFile(path.join(uploads, name), name);
    const backup = await (await route.GET(request("/api/config", { session }))).json();
    expect(backup.uploads).toHaveLength(301);

    await fs.rm(uploads, { recursive: true });
    const res = await importConfig(backup);
    expect([res.status, (await res.json()).error]).toEqual([200, undefined]);
    expect((await fs.readdir(uploads)).sort()).toEqual(names);
    for (const name of names) expect(await fs.readFile(path.join(uploads, name), "utf8")).toBe(name);
    await fs.rm(uploads, { recursive: true });
  });

  it("says which images a backup, or a restore, goes without (#1386)", async () => {
    const uploads = path.join(path.dirname(configPath), "uploads");
    await fs.mkdir(uploads, { recursive: true });
    await fs.writeFile(path.join(uploads, "fine.png"), "png");
    const whole = await route.GET(request("/api/config", { session }));
    expect(whole.headers.get("X-Left-Out")).toBeNull();
    await fs.writeFile(path.join(uploads, "empty.png"), "");
    const res = await route.GET(request("/api/config", { session }));
    expect(decodeURIComponent(res.headers.get("X-Left-Out")!)).toBe("One image was left out, as empty or too large: empty.png.");
    const backup = await res.json();
    expect((await (await importConfig(backup)).json()).leftOut).toBeUndefined();
    const older = { ...backup, uploads: [...backup.uploads, { name: "old.png", data: "" }] };
    expect((await (await importConfig(older)).json()).leftOut).toBe("One image was left out, as empty or too large: old.png.");
    await fs.rm(uploads, { recursive: true });
  });

  it("says how many icons a file past the limit has, and takes none of it", async () => {
    const data = Buffer.from("png").toString("base64");
    const res = await importConfig({ settings: { title: "Too many" }, uploads: Array.from({ length: 2001 }, (_, i) => ({ name: `i${i}.png`, data })) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "That file has 2,001 icons and wallpapers in it, and CtrlCenter takes 2,000 at most, so nothing was changed. Delete some where it came from, then export it again."
    );
    await expect(fs.access(path.join(path.dirname(configPath), "uploads"))).rejects.toThrow();
  });

  describe("incident notes (#309)", () => {
    const MIN = 60_000;
    const outage = async (app: string, start: number) => {
      await loadHistory();
      recordResults([{ id: app, up: false, status: 503, ms: 5000 }], start);
      recordResults([{ id: app, up: true, status: 200, ms: 10 }], start + 5 * MIN);
    };
    const exported = async () =>
      (await (await route.GET(request("/api/config", { session }))).json()) as {
        outageNotes?: { app: string; start: number; end: number; note: string }[];
      };

    it("exports only the outages that carry a note, and restores them on import", async () => {
      const t0 = Date.now() - 60 * MIN;
      await outage("nas", t0);
      await outage("nas", t0 + 20 * MIN);
      setOutageNote("nas", t0, "Disk swap");
      const body = await exported();
      expect(body.outageNotes).toEqual([
        { app: "nas", start: t0, end: t0 + 5 * MIN, note: "Disk swap" },
      ]);
      setOutageNote("nas", t0, "");
      expect((await importConfig(body)).status).toBe(200);
      expect(getAppDetail("nas").outages.find((o) => o.startMs === t0)?.note).toBe("Disk swap");
    });

    it("recreates the outage a note describes on a host without it", async () => {
      const t0 = Date.now() - 2 * 60 * MIN;
      const res = await importConfig({
        settings: {},
        outageNotes: [{ app: "moved", start: t0, end: t0 + 10 * MIN, note: "ISP outage" }],
      });
      expect(res.status).toBe(200);
      expect(getAppDetail("moved").outages).toEqual([
        expect.objectContaining({ startMs: t0, endMs: t0 + 10 * MIN, note: "ISP outage" }),
      ]);
    });

    it("rejects invalid notes before replacing anything", async () => {
      const res = await importConfig({
        settings: { title: "After" },
        outageNotes: [{ app: "x", start: 10, end: 5, note: "backwards" }],
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/incident notes/);
      expect(await fs.readFile(configPath, "utf8")).toContain("Before");
    });
  });
});

describe("accounts in a backup (#423)", () => {
  it("exports them whole with secrets, as a roster without, and a restore adds the ones the instance lacks", async () => {
    const { addAccount, readConfigInternal } = await import("@/lib/config");
    const { userSchema } = await import("@/lib/schema");
    await addAccount(userSchema.parse({ id: "sam", name: "Sam", role: "member", groups: ["family"], passwordHash: "hash-sam", passwordSalt: "s", totp: { enabled: true, secret: "SAMSECRET" } }));
    const { GET } = await import("./route");
    const plain = await (await GET(request("/api/config", { session }))).json();
    const sam = plain.auth.users.find((u: { id: string }) => u.id === "sam");
    expect(sam).toMatchObject({ name: "Sam", role: "member", groups: ["family"], passwordHash: "", mustChangePassword: true });
    expect(sam.totp.enabled).toBe(false);
    const full = await (await GET(request("/api/config?secrets=1", { session }))).json();
    expect(full.auth.users.find((u: { id: string }) => u.id === "sam")).toMatchObject({ passwordHash: "hash-sam", totp: { enabled: true, secret: "SAMSECRET" } });
    // Restoring a file that renames sam, drops them and brings kim: sam stays as is, kim arrives, the admin is untouched.
    const file = { ...plain, auth: { passwordHash: "THEIRS", users: [{ id: "sam", name: "Not Sam", role: "admin" }, { id: "kim", role: "member", groups: ["ops"] }, { id: "admin", role: "member", passwordHash: "THEIRS" }] } };
    const res = await importConfig(file);
    expect(res.status).toBe(200);
    const { auth } = await readConfigInternal();
    expect(auth.users.map((u) => u.id)).toEqual(["admin", "sam", "kim"]);
    expect(auth.users.find((u) => u.id === "sam")).toMatchObject({ name: "Sam", role: "member", passwordHash: "hash-sam" });
    expect(auth.users.find((u) => u.id === "kim")).toMatchObject({ role: "member", groups: ["ops"], passwordHash: "" });
    expect(auth.users.find((u) => u.id === "admin")?.role).toBe("admin");
    expect(auth.passwordHash).not.toBe("THEIRS");
  });
});

describe("account preferences in a backup (#637)", () => {
  it("exports each account's own, and a restore puts them back for the accounts here", async () => {
    const { addAccount } = await import("@/lib/config");
    const { userSchema } = await import("@/lib/schema");
    await addAccount(userSchema.parse({ id: "sam", role: "member", passwordHash: "hash-sam", passwordSalt: "s" }));
    const prefs = await import("@/lib/account-prefs");
    await prefs.replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' });
    // Kept for an account the instance no longer has: left out.
    await prefs.replaceAccountPrefs("gone", { "ctrlcenter:theme": "light" });
    const body = await (await route.GET(request("/api/config", { session }))).json();
    expect(body.accountPrefs).toEqual({ sam: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } });

    await prefs.removeAccountPrefs("sam");
    const res = await importConfig({ ...body, accountPrefs: { ...body.accountPrefs, stranger: { "ctrlcenter:theme": "light" } } });
    expect(res.status).toBe(200);
    expect(await prefs.readAccountPrefs("sam")).toEqual({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' });
    expect(await prefs.readAccountPrefs("stranger")).toBeNull();
  });

  it("refuses a bundle that isn't one before replacing anything", async () => {
    const res = await importConfig({ settings: { title: "After" }, accountPrefs: { "../x": {} } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/account preferences/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });
});

describe("members' notification choices in a backup (#724)", () => {
  it("exports what each follows, its address only with secrets, and a restore puts them back", async () => {
    const { addAccount } = await import("@/lib/config");
    const { userSchema } = await import("@/lib/schema");
    await addAccount(userSchema.parse({ id: "sam", role: "member", passwordHash: "hash-sam", passwordSalt: "s" }));
    const store = await import("@/lib/member-notifications");
    const quiet = { enabled: true, start: "23:00", end: "06:30" };
    await store.updateMemberNotifications("sam", (n) => ({
      ...n,
      apps: ["plex"],
      announcements: false,
      quiet,
      email: { on: true, address: "sam@example.com", confirmed: true, code: "a".repeat(64), codeAt: 1, tries: 1 },
      feed: [{ id: "f", at: Date.now(), kind: "down", title: "Plex is down" }],
    }));

    const plain = await (await route.GET(request("/api/config", { session }))).json();
    // The admin, who chose nothing, isn't listed; nor is the feed or a code.
    expect(plain.memberNotifications).toEqual({ sam: { apps: ["plex"], announcements: false, quiet } });
    const full = await (await route.GET(request("/api/config?secrets=1", { session }))).json();
    expect(full.memberNotifications.sam.email).toEqual({ address: "sam@example.com", confirmed: true, on: true });

    // On a new install: sam's choices come back, with no feed of the old one's.
    await store.removeMemberNotifications("sam");
    const res = await importConfig({ ...full, memberNotifications: { ...full.memberNotifications, stranger: { apps: ["x"] } } });
    expect(res.status).toBe(200);
    const back = await store.readMemberNotifications("sam");
    expect(back).toMatchObject({ apps: ["plex"], announcements: false, quiet, feed: [] });
    expect(back.email).toEqual({ on: true, address: "sam@example.com", confirmed: true });
    expect(await store.readMemberNotifications("stranger")).toMatchObject({ apps: [] });

    // A backup without the address leaves sam's own as it is.
    await store.updateMemberNotifications("sam", (n) => ({ ...n, email: { on: false, address: "new@example.com", confirmed: true } }));
    expect((await importConfig(plain)).status).toBe(200);
    expect((await store.readMemberNotifications("sam")).email.address).toBe("new@example.com");
  });

  it("refuses a bundle that isn't one before replacing anything", async () => {
    const res = await importConfig({ settings: { title: "After" }, memberNotifications: { "../x": {} } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/notification choices/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });
});

describe("the ignored services in a backup (#663)", () => {
  it("exports the list, and a restore that has one replaces the list here", async () => {
    const ds = await import("@/lib/discovery-server");
    await ds.replaceIgnored(["truenas:nas:immich", "docker:p:1:plex"]);
    const body = await (await route.GET(request("/api/config", { session }))).json();
    expect(body.discoveryIgnored).toEqual(["truenas:nas:immich", "docker:p:1:plex"]);

    await ds.setIgnored("truenas:nas:sonarr", true);
    expect((await importConfig(body)).status).toBe(200);
    expect([...(await ds.readIgnored())]).toEqual(["truenas:nas:immich", "docker:p:1:plex"]);
    // Written beside the config, not only held.
    ds.resetDiscoveryState();
    expect([...(await ds.readIgnored())]).toEqual(["truenas:nas:immich", "docker:p:1:plex"]);
    // A file without one leaves the list as it is.
    expect((await importConfig({ settings: { title: "After" } })).status).toBe(200);
    expect([...(await ds.readIgnored())]).toEqual(["truenas:nas:immich", "docker:p:1:plex"]);
  });

  it("refuses a list that isn't one before replacing anything", async () => {
    const res = await importConfig({ settings: { title: "After" }, discoveryIgnored: ["ok", 3] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/ignored services/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });
});

describe("the to-do lists in a backup (#1438)", () => {
  it("exports what's on each, and a restore puts them back on its own cards", async () => {
    const { changeTodoList, readTodoList } = await import("@/lib/todo-lists");
    const write = (...ids: string[]) => fs.writeFile(configPath, YAML.dump({ settings: { title: "Before" }, widgets: ids.map((id) => ({ id, type: "todo" })) }), "utf8");
    await write("shopping", "chores", "later");
    await changeTodoList("shopping", { do: "add", id: "a", text: "Milk" });
    await changeTodoList("later", { do: "add", id: "a", text: "Paint the fence" });
    const body = await (await route.GET(request("/api/config", { session }))).json();
    expect(body.todoLists).toEqual({ shopping: [{ id: "a", text: "Milk", done: false }], later: [{ id: "a", text: "Paint the fence", done: false }] });

    await changeTodoList("shopping", { do: "remove", ids: ["a"] });
    const cards = body.widgets.filter((w: { id: string }) => w.id !== "later");
    expect((await importConfig({ ...body, widgets: cards })).status).toBe(200);
    expect((await readTodoList("shopping")).items.map((i) => i.text)).toEqual(["Milk"]);
    // One whose card the file doesn't have goes with it.
    expect((await readTodoList("later")).items).toEqual([]);
  });

  // The page said what was here is in config.yaml.bak, which has no lists.
  it("keeps the lists an import replaces beside them, as they were", async () => {
    const { changeTodoList } = await import("@/lib/todo-lists");
    const beside = path.dirname(configPath);
    const kept = () => fs.readdir(path.join(beside, "todo.bak"));
    await fs.rm(path.join(beside, "todo"), { recursive: true, force: true });
    await fs.rm(path.join(beside, "todo.bak"), { recursive: true, force: true });
    const cards = [{ id: "shopping", type: "todo" }];
    // None to keep: no folder, and nothing said of one.
    expect(await (await importConfig({ settings: { title: "One" }, widgets: cards })).json()).not.toHaveProperty("keptLists");
    await expect(kept()).rejects.toThrow();

    await changeTodoList("shopping", { do: "add", id: "a", text: "Milk" });
    await fs.writeFile(path.join(beside, "todo", "later.json"), "{half a li");
    // A folder somebody made there is no list, and stops nothing.
    await fs.mkdir(path.join(beside, "todo", "old.json"));
    const was = await fs.readFile(path.join(beside, "todo", "shopping.json"), "utf8");
    expect(await (await importConfig({ settings: { title: "Two" }, todoLists: { shopping: [{ id: "b", text: "Bread" }] }, widgets: cards })).json()).toMatchObject({ keptLists: true });
    expect(await kept()).toEqual(["later.json", "shopping.json"]);
    expect(await fs.readFile(path.join(beside, "todo.bak", "shopping.json"), "utf8")).toBe(was);
    expect(await fs.readFile(path.join(beside, "todo.bak", "later.json"), "utf8")).toBe("{half a li");
    expect((await fs.stat(path.join(beside, "todo.bak"))).mode & 0o777).toBe(0o700);

    // Without a card for one, the lists go; and an import after that, with
    // none here to keep, leaves what was kept.
    expect((await importConfig({ settings: { title: "Three" }, widgets: [] })).status).toBe(200);
    expect(await kept()).toEqual(["shopping.json"]);
    expect((await importConfig({ settings: { title: "Four" }, widgets: cards })).status).toBe(200);
    expect(await fs.readFile(path.join(beside, "todo.bak", "shopping.json"), "utf8")).toContain("Bread");
  });

  it("leaves a list as it is where the backup has none for its card", async () => {
    const { changeTodoList, readTodoList } = await import("@/lib/todo-lists");
    const cards = [{ id: "shopping", type: "todo" }];
    await importConfig({ settings: { title: "Before" }, widgets: cards });
    const list = await changeTodoList("shopping", { do: "add", id: "kept", text: "Milk" });
    expect((await importConfig({ settings: { title: "After" }, widgets: cards })).status).toBe(200);
    expect(await readTodoList("shopping")).toEqual(list);
  });

  it("refuses lists that aren't before replacing anything", async () => {
    const res = await importConfig({ settings: { title: "After" }, todoLists: { shopping: "Milk" } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/to-do lists/);
    expect(await fs.readFile(configPath, "utf8")).toContain("Before");
  });
});

describe("a restore of a backup without secrets", () => {
  it("says which feed cards came back without their addresses", async () => {
    const feed = (id: string, title: string) => ({ id, type: "feed", title, urls: ["https://blog.example/rss", "https://news.example/rss"] });
    const board = (cards: string[]) => ({ id: "home", name: "Home", layout: { sections: cards.map((widget) => ({ widget })) } });
    const write = (...feeds: ReturnType<typeof feed>[]) => fs.writeFile(configPath, YAML.dump({ settings: { title: "Before" }, widgets: feeds, boards: [board(feeds.map((f) => f.id))] }), "utf8");
    await write(feed("a", "Blogs"), feed("b", "News"));
    const backup = await (await route.GET(request("/api/config", { session }))).json();
    expect(JSON.stringify(backup)).not.toContain("blog.example");
    // Both cards here: nothing to say.
    const whole = await (await importConfig(backup)).json();
    expect(whole.leftOut).toBeUndefined();
    const feedsOf = async () => (await kept()).widgets.flatMap((w) => (w.type === "feed" ? [w] : []));
    expect((await feedsOf()).map((w) => w.urls.length)).toEqual([2, 2]);
    // One gone since.
    await write(feed("a", "Blogs"));
    const back = await (await importConfig(backup)).json();
    expect(back.leftOut).toBe("A feed card came back without addresses, as the backup leaves them out: News. Enter them again under Boards & widgets.");
    expect((await feedsOf()).find((w) => w.id === "a")?.urls[0]).toBe("https://blog.example/rss");
  });
});

describe("a restore of a service that's somewhere else in the file", () => {
  it("leaves its password out, and says so", async () => {
    const qb = { id: "qb", type: "qbittorrent", url: "http://qb.lan", username: "me", password: "hunter2" };
    await fs.writeFile(configPath, YAML.dump({ settings: { title: "Before" }, integrations: [qb, { ...qb, id: "two", name: "Seedbox", url: "http://two.lan" }] }), "utf8");
    const backup = await (await route.GET(request("/api/config", { session }))).json();
    backup.integrations[0].url = "http://elsewhere.lan";
    const back = await (await importConfig(backup)).json();
    const { integrations } = await (await import("@/lib/config")).readConfigInternal();
    expect(integrations.map((i) => [i.url, i.password])).toEqual([["http://elsewhere.lan", ""], ["http://two.lan", "hunter2"]]);
    expect(back.leftOut).toBe("The file has qBittorrent at another address than here, so its stored password wasn't put in. Enter it again where it's set up.");
  });
});

describe("a restore that changes the alert channels", () => {
  it("is logged with what changed, and nothing is when they stay", async () => {
    const chat = { id: "chat", type: "webhook", name: "Chat", url: "https://chat.example/a" };
    const alerts = (channels: unknown[]) => ({ settings: { alerts: { channels } } });
    await fs.writeFile(configPath, YAML.dump(alerts([chat])), "utf8");
    expect((await importConfig(alerts([chat]))).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "config.imported" });
    expect((await importConfig(alerts([{ ...chat, url: "https://elsewhere.example" }]))).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "channel.changed", detail: "Chat (address or credentials)" });
    expect((await importConfig(alerts([]))).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "channel.changed", detail: "Chat (removed)" });
  });
});
