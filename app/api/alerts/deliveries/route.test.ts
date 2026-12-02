import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession } from "@/lib/testing/routes";

// Each channel's recent deliveries (#567): admin-only, and only for the
// channels configured now. The log is seeded in alert-state.json beside the
// scratch config, as the delivery path would have left it.
let GET: typeof import("./route").GET;
let session: string;

const entry = (what: string, outcome: string, detail: string) => ({ at: 1_790_000_000_000, what, outcome, detail });

beforeAll(async () => {
  const configPath = await useScratchConfig();
  await fs.writeFile(
    configPath,
    YAML.dump({ settings: { alerts: { channels: [{ id: "c1", type: "webhook", url: "https://hook.test" }] } } }),
    "utf8"
  );
  await fs.writeFile(
    path.join(path.dirname(configPath), "alert-state.json"),
    JSON.stringify({
      version: 1,
      books: {
        sent: {
          c1: { recent: [entry("🔴 Plex is down", "retrying", "HTTP 503; trying again for up to an hour")], skipped: [entry("🟢 NAS recovered", "skipped", "narrowed to others")] },
          // A channel since removed: its log isn't served.
          gone: { recent: [entry("🔴 Plex is down", "sent", "HTTP 204")], skipped: [] },
        },
      },
    }),
    "utf8"
  );
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  ({ GET } = await import("./route"));
  session = await adminSession();
});

const get = (init: { session?: string } = { session }) => GET(request("/api/alerts/deliveries", init));

describe("GET /api/alerts/deliveries", () => {
  it("needs an admin's session", async () => {
    expect((await get({})).status).toBe(401);
  });

  it("answers with each configured channel's recent deliveries and skips", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      channels: {
        c1: {
          recent: [entry("🔴 Plex is down", "retrying", "HTTP 503; trying again for up to an hour")],
          skipped: [entry("🟢 NAS recovered", "skipped", "narrowed to others")],
        },
      },
    });
  });
});
