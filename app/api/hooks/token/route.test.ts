import { describe, it, expect, beforeAll, vi } from "vitest";
import {
  useScratchConfig,
  request,
  adminSession,
  memberSession,
  otherAdminSession,
  latestAuditEntry,
} from "@/lib/testing/routes";
import * as YAML from "js-yaml";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// Reading an inbound-webhook token (#382): admin-only, and in the audit log
// under the admin who read it (#457).
let route: typeof import("./route");

beforeAll(async () => {
  await useScratchConfig(
    YAML.dump({
      integrations: [
        { id: "sonarr-4k", type: "sonarr", url: "http://s", webhook: { enabled: true, token: "tok-4k" } },
        { id: "plex", type: "plex", url: "http://p" },
      ],
    })
  );
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
});

const reveal = (session?: string) => route.GET(request("/api/hooks/token?service=sonarr", { session }));

describe("GET /api/hooks/token", () => {
  it("refuses a visitor and a member", async () => {
    expect((await reveal()).status).toBe(401);
    expect((await reveal(await memberSession("sam"))).status).toBe(401);
  });

  it("credits the reveal to the admin who asked (#457)", async () => {
    expect((await reveal(await adminSession())).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "secret.revealed", account: FOUNDING_ACCOUNT_ID });
    expect((await reveal(await otherAdminSession("ada"))).status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "secret.revealed", account: "ada" });
  });

  it("reads an integration's own token (#801), and only a webhook type's", async () => {
    const session = await adminSession();
    const res = await route.GET(request("/api/hooks/token?integration=sonarr-4k", { session }));
    expect(await res.json()).toEqual({ token: "tok-4k" });
    expect(await latestAuditEntry()).toMatchObject({ kind: "secret.revealed", detail: expect.stringContaining("webhook token") });
    expect((await route.GET(request("/api/hooks/token?integration=plex", { session }))).status).toBe(400);
    expect((await route.GET(request("/api/hooks/token?integration=nope", { session }))).status).toBe(400);
  });
});
