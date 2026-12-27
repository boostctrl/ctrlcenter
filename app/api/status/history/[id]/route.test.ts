import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";
import { recordResults } from "@/lib/status-history";

let GET: typeof import("./route").GET;
let admin: string;
let member: string;

beforeAll(async () => {
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({ settings: { statusChecks: true }, apps: ["web", "nas"].map((id) => ({ id, name: id, url: `https://${id}.example.com`, private: false })) }),
    "utf8"
  );
  ({ GET } = await import("./route"));
  admin = await adminSession();
  member = await memberSession("sam");
  const at = Date.now() - 30 * 60_000;
  recordResults([{ id: "web", up: false, status: 503, ms: 40 }, { id: "nas", up: false, status: null, ms: 5000, reason: "Timed out after 5s" }], at);
  recordResults([{ id: "web", up: true, status: 200, ms: 40 }, { id: "nas", up: true, status: 200, ms: 40 }], at + 300_000);
});

const reasonOf = async (id: string, session?: string) => {
  const res = await GET(request(`/api/status/history/${id}`, session ? { session } : {}), { params: Promise.resolve({ id }) });
  return (await res.json()).app.outages[0].reason;
};

// #1343, #1191: an HTTP code is an admin's clue, and nobody else is sent it.
describe("an outage's HTTP code", () => {
  it("goes to admins alone", async () => {
    expect(await reasonOf("web", admin)).toBe("HTTP 503");
    expect(await reasonOf("web", member)).toBeUndefined();
    expect(await reasonOf("web")).toBeUndefined();
  });

  it("and any other reason, which the rest have in plain words (#1183)", async () => {
    expect(await reasonOf("nas", admin)).toBe("Timed out after 5s");
    expect(await reasonOf("nas", member)).toBe("Not responding");
    expect(await reasonOf("nas")).toBe("Not responding");
  });
});
