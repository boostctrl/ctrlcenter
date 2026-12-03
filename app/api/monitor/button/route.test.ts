import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// Running an outbound button (#546): an admin's, with the site's two-factor
// on, and only one that exists.
let POST: typeof import("./route").POST;
let configPath: string;
let admin: string;
let sam: string;
const run = (id: string, session?: string) => POST(request("/api/monitor/button", { method: "POST", body: { id }, session }));

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({
      settings: {
        webhooks: {
          buttons: [
            { id: "goodnight", name: "Goodnight", method: "POST", url: "https://ha.lan/api/webhook/abc", body: '{"scene":"night"}' },
            { id: "broken", name: "Broken", method: "GET", url: "https://broken.lan/" },
          ],
        },
      },
    }),
    "utf8"
  );
  ({ POST } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/monitor/button", () => {
  it("is an admin's, and needs the site's two-factor on (#367)", async () => {
    expect((await run("goodnight")).status).toBe(401);
    expect((await run("goodnight", sam)).status).toBe(401);
    const off = await run("goodnight", admin);
    expect(off.status).toBe(403);
    expect((await off.json()).error).toMatch(/two-factor/);
  });

  it("sends the button, and says how it went", async () => {
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input).startsWith("https://broken.lan") ? new Response(null, { status: 500 }) : new Response(null, { status: 204 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const ok = await run("goodnight", admin);
    expect(await ok.json()).toEqual({ ok: true, status: 204 });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://ha.lan/api/webhook/abc");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: '{"scene":"night"}' });
    const broken = await run("broken", admin);
    expect(broken.status).toBe(502);
    expect(await broken.json()).toEqual({ error: "HTTP 500" });
    expect((await run("missing", admin)).status).toBe(404);
  });
});
