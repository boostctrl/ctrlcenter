import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { checkSignature } from "@/lib/status-check";
import { clearLatestChecks, publishChecks } from "@/lib/status-latest";
import { FOUNDING_ACCOUNT_ID, type AppItem } from "@/lib/schema";

// The read-only MCP endpoint (#547): off until turned on, a personal API
// token's alone, reading what that token's account sees.
let POST: typeof import("./route").POST;
let GET: typeof import("./route").GET;
let configPath: string;
let adminToken: string;
let samToken: string;
let session: string;
let apps: AppItem[];

const BASE = {
  settings: {
    statusChecks: true,
    mcp: { enabled: true },
    announcement: { enabled: true, message: "Router swap Saturday" },
    statusAnnouncements: [{ id: "m1", title: "Disk swap", body: "On the NAS", kind: "maintenance", startsAt: "", endsAt: "", apps: ["nas"] }],
  },
  apps: [
    { id: "plex", name: "Plex", url: "https://plex.example.com" },
    { id: "nas", name: "NAS", url: "https://nas.example.com", private: true },
    { id: "backup", name: "Backup", url: "https://backup.example.com", onBoards: false },
  ],
};

let n = 0;
const rpc = (method: string, params?: unknown, opts: { token?: string; session?: string; id?: number | null; headers?: Record<string, string> } = {}) =>
  POST(
    request("/api/mcp", {
      method: "POST",
      body: { jsonrpc: "2.0", ...(opts.id === null ? {} : { id: opts.id ?? ++n }), method, ...(params ? { params } : {}) },
      session: opts.session,
      headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    })
  );
const result = async (res: Response) => ((await res.json()) as { result: Record<string, unknown> }).result;
const call = async (name: string, args: Record<string, unknown>, token: string) =>
  (await result(await rpc("tools/call", { name, arguments: args }, { token }))) as { structuredContent: Record<string, unknown>; isError: boolean };

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(configPath, YAML.dump(BASE), "utf8");
  ({ POST, GET } = await import("./route"));
  session = await adminSession();
  await memberSession("sam");
  const { createToken } = await import("@/lib/api-tokens");
  adminToken = (await createToken(FOUNDING_ACCOUNT_ID, "assistant", "read", null)).token;
  samToken = (await createToken("sam", "assistant", "read", null)).token;
  apps = (await (await import("@/lib/config")).readConfigInternal()).apps;
});

beforeEach(() => {
  clearLatestChecks();
  const at = Date.now();
  publishChecks(
    apps.map((a) => ({ result: { id: a.id, up: a.id === "plex", status: a.id === "plex" ? 200 : 503, ms: 20 }, at, signature: checkSignature(a) })),
    apps.map((a) => a.id)
  );
});

describe("POST /api/mcp", () => {
  it("answers a personal API token only, not a browser's session", async () => {
    const bare = await rpc("ping");
    expect(bare.status).toBe(401);
    expect(bare.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect((await rpc("ping", undefined, { session })).status).toBe(401);
    expect(await (await rpc("ping", undefined, { token: samToken })).json()).toMatchObject({ result: {} });
  });

  it("says what it is, in the protocol version asked for when it speaks it", async () => {
    const r = await result(await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }, { token: samToken }));
    expect(r).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "ctrlcenter" } });
    const newest = await result(await rpc("initialize", { protocolVersion: "1999-01-01" }, { token: samToken }));
    expect(newest.protocolVersion).toBe("2025-11-25");
    // A notification is taken, unanswered.
    const note = await rpc("notifications/initialized", undefined, { token: samToken, id: null });
    expect(note.status).toBe(202);
  });

  it("lists the integrations and webhook events for an admin's token alone", async () => {
    const names = async (token: string) =>
      ((await result(await rpc("tools/list", undefined, { token }))).tools as { name: string; annotations: { readOnlyHint: boolean } }[]).map((t) => [
        t.name,
        t.annotations.readOnlyHint,
      ]);
    expect(await names(samToken)).toEqual([
      ["app_status", true],
      ["incidents", true],
    ]);
    expect((await names(adminToken)).map(([name]) => name)).toEqual(["app_status", "incidents", "integrations", "webhook_events"]);
    const refused = (await (await rpc("tools/call", { name: "integrations", arguments: {} }, { token: samToken })).json()) as { error: { code: number } };
    expect(refused.error.code).toBe(-32602);
  });

  it("reads each app's status as the token's account sees it", async () => {
    const sam = await call("app_status", { name: "plex" }, samToken);
    expect(sam.isError).toBe(false);
    // In words for a member's token, as the pages have it (#1183).
    expect(sam.structuredContent.apps).toEqual([expect.objectContaining({ name: "Plex", state: "up", answer: "Working" })]);
    expect((sam.structuredContent.apps as object[])[0]).not.toHaveProperty("httpStatus");
    expect((await call("app_status", { name: "plex" }, adminToken)).structuredContent.apps).toEqual([expect.objectContaining({ httpStatus: 200 })]);
    const admin = await call("app_status", { name: "nas" }, adminToken);
    expect(admin.structuredContent.apps).toEqual([expect.objectContaining({ name: "NAS", state: "maintenance" })]);
  });

  it("gives an app's address as the pages do: a check alone's is an admin's", async () => {
    const urls = async (token: string) =>
      ((await call("app_status", {}, token)).structuredContent.apps as { name: string; url: string | null }[]).map((a) => [a.name, a.url]);
    expect(await urls(samToken)).toEqual([
      ["Plex", "https://plex.example.com"],
      ["Backup", null],
    ]);
    expect(await urls(adminToken)).toContainEqual(["Backup", "https://backup.example.com"]);
  });

  it("reads the incidents, the maintenance windows and the banner", async () => {
    const r = await call("incidents", { days: 3 }, adminToken);
    expect(r.structuredContent).toMatchObject({
      days: 3,
      banner: "Router swap Saturday",
      announcements: [{ title: "Disk swap", kind: "maintenance", state: "active", apps: ["NAS"] }],
    });
    // The member doesn't see the NAS, so the window names none of its apps.
    const sam = await call("incidents", {}, samToken);
    expect((sam.structuredContent.announcements as { apps: string[] }[])[0].apps).toEqual([]);
  });

  it("reads the webhook events lately posted", async () => {
    const { recordWebhookEvent } = await import("@/lib/webhook-events");
    await recordWebhookEvent("sonarr", { title: "Sonarr: Downloaded Severance S02E01", body: "1080p WEB-DL" });
    const r = await call("webhook_events", { limit: 5 }, adminToken);
    expect(r.structuredContent.events).toEqual([
      expect.objectContaining({ service: "sonarr", title: "Sonarr: Downloaded Severance S02E01", body: "1080p WEB-DL" }),
    ]);
  });

  it("refuses what isn't a JSON-RPC request, a foreign page, and an unknown method", async () => {
    const parse = await POST(request("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${samToken}`, "content-type": "application/json" } }));
    expect(parse.status).toBe(400);
    expect((await rpc("ping", undefined, { token: samToken, headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect(((await (await rpc("sampling/createMessage", {}, { token: samToken })).json()) as { error: { code: number } }).error.code).toBe(-32601);
    expect((await GET()).status).toBe(405);
  });

  // #659: a sandboxed page's Origin, and a body past the cap in bytes.
  it("refuses a null Origin, and a body past its size, counted in bytes", async () => {
    expect((await rpc("ping", undefined, { token: samToken, headers: { origin: "null" } })).status).toBe(403);
    const raw = (body: string, headers: Record<string, string> = {}) =>
      POST(
        new NextRequest("http://localhost/api/mcp", {
          method: "POST",
          headers: { host: new URL(request("/").url).host, authorization: `Bearer ${samToken}`, "content-type": "application/json", ...headers },
          body,
        })
      );
    // Under 256 KB in characters, over it in bytes.
    const accented = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "é".repeat(140 * 1024) } });
    expect(accented.length).toBeLessThan(256 * 1024);
    expect((await raw(accented)).status).toBe(413);
    // Refused on its declared length, before it's read.
    expect((await raw("{}", { "content-length": String(1024 * 1024) })).status).toBe(413);
    expect((await raw(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }))).status).toBe(200);
  });

  it("isn't there while it's off", async () => {
    await fs.writeFile(configPath, YAML.dump({ ...BASE, settings: { ...BASE.settings, mcp: { enabled: false } } }), "utf8");
    try {
      expect((await rpc("ping", undefined, { token: adminToken })).status).toBe(404);
    } finally {
      await fs.writeFile(configPath, YAML.dump(BASE), "utf8");
    }
  });
});
