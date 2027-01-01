import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { adminSession, latestAuditEntry, memberSession, params, request, staleSession, useScratchConfig } from "@/lib/testing/routes";

const told = vi.hoisted(() => vi.fn());
vi.mock("@/lib/security-alerts", async (real) => ({ ...(await real<typeof import("@/lib/security-alerts")>()), notifySecurityEvent: told }));

// Going back to a dated copy of the config (#1413) over the API: who may, what
// it asks for, and what each answer gives away.
let list: typeof import("./route").GET;
let preview: typeof import("./[name]/route").GET;
let restore: typeof import("./[name]/route").POST;
let config: typeof import("@/lib/config");
let dir: string;
let admin: string;

const chat = { id: "chat", type: "webhook", name: "Chat", url: "https://chat.example/secret-a" };
const file = (title: string, channels: unknown[] = [chat]) => ({
  schemaVersion: 3,
  settings: { title, alerts: { channels } },
  integrations: [{ id: "sonarr", type: "sonarr", name: "Shows", url: "http://sonarr.lan", apiKey: `key-of-${title}` }],
});
const name = (day: number, before = "save") => `2026-12-${day}T09-00-00-000Z.before-${before}.yaml`;
const put = (n: string, text: string) => fs.writeFile(path.join(dir, "config-copies", n), text);

beforeAll(async () => {
  const configPath = await useScratchConfig(YAML.dump(file("Now")));
  dir = path.dirname(configPath);
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  await fs.mkdir(path.join(dir, "config-copies"));
  list = (await import("./route")).GET;
  ({ GET: preview, POST: restore } = await import("./[name]/route"));
  config = await import("@/lib/config");
  await config.readConfigInternal();
  admin = await adminSession();
  await put(name(28, "import"), YAML.dump(file("Then")));
  await put(name(29), YAML.dump(file("Later", [])));
  await put(name(30), "settings: [\n");
});
afterAll(() => vi.unstubAllEnvs());

const at = (n: string) => `/api/config/copies/${n}`;
const look = async (n: string, init = {}) => preview(request(at(n), { session: admin, ...init }), params({ name: n }));
const back = async (n: string, body: unknown, init = {}) => restore(request(at(n), { method: "POST", session: admin, body, ...init }), params({ name: n }));
const seen = async (n: string) => (await (await look(n)).json()).seen as string;
const title = async () => (await config.readConfigInternal()).settings.title;

describe("/api/config/copies", () => {
  it("lists them for an admin, with one that can't be read said to be", async () => {
    const res = await list(request("/api/config/copies", { session: admin }));
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      copies: [
        { name: name(30), at: Date.parse("2026-12-30T09:00:00Z"), before: "save", state: "unreadable" },
        { name: name(29), at: Date.parse("2026-12-29T09:00:00Z"), before: "save", state: "ok" },
        { name: name(28, "import"), at: Date.parse("2026-12-28T09:00:00Z"), before: "import", state: "ok" },
      ],
    });
  });

  it("is nobody else's: a member's, a visitor's, or a token's of any scope", async () => {
    const n = name(28, "import");
    const ok = { seen: await seen(n) };
    const { createToken } = await import("@/lib/api-tokens");
    const token = (await createToken("admin", "script", "actions", null)).token;
    // A cookie that rides along with a token changes nothing.
    for (const init of [{ session: await memberSession("sam") }, { session: undefined }, { headers: { authorization: `Bearer ${token}` } }]) {
      expect((await list(request("/api/config/copies", { session: admin, ...init }))).status).toBe(401);
      expect((await look(n, init)).status).toBe(401);
      expect((await back(n, ok, init)).status).toBe(401);
    }
    expect(await title()).toBe("Now");
  });

  it("restores only from this site's own pages, for an admin who has just confirmed it's them", async () => {
    const n = name(28, "import");
    const ok = { seen: await seen(n) };
    expect((await back(n, ok, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(401);
    const stale = await adminSession();
    await staleSession(stale);
    const res = await back(n, ok, { session: stale });
    expect([res.status, (await res.json()).reauthRequired]).toEqual([403, true]);
    expect(await title()).toBe("Now");
    // Looking first asks for nothing more than being an admin.
    expect((await look(n, { session: stale })).status).toBe(200);
  });

  it("says what would change by name, and nothing's value", async () => {
    const body = await (await look(name(28, "import"))).text();
    expect(JSON.parse(body).changes).toMatchObject({ back: [], gone: [], changed: [{ what: "Integrations", names: ["Shows"] }, { what: "Settings", names: ["Page title"] }], credentials: ["Shows"] });
    expect(body).not.toMatch(/key-of|enc:v1|sonarr\.lan|secret-a|Then/);
  });

  it("does nothing without having been looked at, or once what it changes isn't what was said", async () => {
    const n = name(28, "import");
    expect((await back(n, {})).status).toBe(400);
    expect((await back(n, { seen: "something-else" })).status).toBe(409);
    expect(await title()).toBe("Now");
  });

  it("goes back, records which, and tells the alert channels it changes", async () => {
    let n = name(28, "import");
    const res = await back(n, { seen: await seen(n) });
    expect([res.status, await res.json()]).toEqual([200, { ok: true, kept: expect.stringMatching(/\.before-restore\.yaml$/) }]);
    expect(await title()).toBe("Then");
    expect(await latestAuditEntry()).toMatchObject({ kind: "copy.restored", detail: "from Dec 28, 2026, 9:00 AM UTC, kept before an import", account: "admin" });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "copy.restored" }), expect.objectContaining({ channels: [expect.objectContaining({ id: "chat" })] }));
    n = name(29);
    expect((await back(n, { seen: await seen(n) })).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "channel.changed", detail: "Chat (removed)" });
  });

  it("answers plainly for one that's gone, that can't be read, or that a newer version wrote", async () => {
    await put(name(27), "schemaVersion: 99\n");
    const said = async (n: string) => {
      const [a, b] = [await look(n), await back(n, { seen: "x" })];
      const words = (await a.json()).error;
      expect((await b.json()).error).toBe(words);
      return [a.status, b.status, words];
    };
    expect(await said(name(26))).toEqual([404, 404, expect.stringContaining("only the last ten")]);
    expect(await said("../config.yaml")).toEqual([404, 404, expect.any(String)]);
    expect(await said(name(30))).toEqual([422, 422, expect.stringContaining("can't read that version")]);
    expect(await said(name(27))).toEqual([422, 422, expect.stringContaining("newer CtrlCenter")]);
  });

  it("says when the disk is full, and changes nothing", async () => {
    const n = name(28, "import");
    const ok = { seen: await seen(n) };
    const fsp = (await import("fs/promises")).default;
    const full = vi.spyOn(fsp, "open").mockRejectedValue(Object.assign(new Error("full"), { code: "ENOSPC" }));
    const { log } = await import("@/lib/log");
    vi.spyOn(log, "error").mockImplementation(() => {});
    vi.spyOn(log, "warn").mockImplementation(() => {});
    const before = await title();
    const res = await back(n, ok);
    full.mockRestore();
    expect([res.status, (await res.json()).error]).toEqual([507, expect.stringContaining("no room")]);
    expect(await title()).toBe(before);
  });
});
