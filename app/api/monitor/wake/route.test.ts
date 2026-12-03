import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// Waking an app's machine (#546): an admin's, with two-factor on, for an app
// with a MAC address; it says the packet was sent, no more.
const sent: [string, string][] = [];
vi.mock("@/lib/wol", () => ({
  sendWake: vi.fn(async (mac: string, address: string) => {
    sent.push([mac, address]);
  }),
}));
let POST: typeof import("./route").POST;
let admin: string;
let sam: string;
const wake = (app: string, session?: string) => POST(request("/api/monitor/wake", { method: "POST", body: { app }, session }));

beforeAll(async () => {
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({
      apps: [
        { id: "nas", name: "NAS", url: "https://nas.lan", mac: "aa:bb:cc:dd:ee:ff", wakeAddress: "192.168.1.255" },
        { id: "plex", name: "Plex", url: "https://plex.lan" },
      ],
    }),
    "utf8"
  );
  ({ POST } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});

describe("POST /api/monitor/wake", () => {
  it("is an admin's, with two-factor on", async () => {
    expect((await wake("nas")).status).toBe(401);
    expect((await wake("nas", sam)).status).toBe(401);
    expect((await wake("nas", admin)).status).toBe(403);
  });

  it("sends the packet to the app's MAC address and broadcast, and says only that", async () => {
    const { activateTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    const res = await wake("nas", admin);
    expect(await res.json()).toEqual({ ok: true, said: "Sent the wake packet to NAS." });
    expect(sent).toEqual([["aa:bb:cc:dd:ee:ff", "192.168.1.255"]]);
    expect((await wake("plex", admin)).status).toBe(404);
  });
});
