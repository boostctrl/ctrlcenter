import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, memberSession } from "@/lib/testing/routes";

// A new account's welcome (#644): over once it's finished or skipped.
let route: typeof import("./route");
let sam: string;
const welcomeOf = async (id: string) => {
  const { readConfigInternal } = await import("@/lib/config");
  const { findAccount } = await import("@/lib/accounts");
  return findAccount((await readConfigInternal()).auth, id)?.welcome;
};

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  sam = await memberSession("sam");
  const { updateAccount } = await import("@/lib/config");
  await updateAccount("sam", { welcome: true });
});

describe("/api/account/welcome", () => {
  it("is for the signed-in only", async () => {
    expect((await route.POST(request("/api/account/welcome", { method: "POST" }))).status).toBe(401);
  });

  it("ends the account's welcome, and again is no change", async () => {
    expect(await welcomeOf("sam")).toBe(true);
    expect((await route.POST(request("/api/account/welcome", { method: "POST", session: sam }))).status).toBe(200);
    expect(await welcomeOf("sam")).toBe(false);
    expect((await route.POST(request("/api/account/welcome", { method: "POST", session: sam }))).status).toBe(200);
    expect(await welcomeOf("sam")).toBe(false);
  });
});
