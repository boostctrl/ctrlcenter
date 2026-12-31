import { describe, it, expect, beforeAll, vi } from "vitest";
import { memberSession, request, useScratchConfig } from "@/lib/testing/routes";

// New recovery codes in place of the account's own (#915).
let route: typeof import("./route");

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
});

const SECRET = "KRSXG5CTMVRXEZLU";
const OLD = [{ hash: "h1", salt: "s1" }];
const renew = (session: string) => route.POST(request("/api/2fa/recovery-codes", { method: "POST", session }));
const totpOf = async (id: string) => {
  const { readConfigInternal } = await import("@/lib/config");
  const { findAccount } = await import("@/lib/accounts");
  return findAccount((await readConfigInternal()).auth, id)!.totp;
};
const confirmedAgo = async (session: string, ms: number) => {
  const { verifySessionId } = await import("@/lib/auth");
  const { readConfigInternal } = await import("@/lib/config");
  const { markReauth } = await import("@/lib/sessions");
  expect(await markReauth((await verifySessionId(session, (await readConfigInternal()).auth))!, Date.now() - ms)).toBe(true);
};

describe("POST /api/2fa/recovery-codes", () => {
  it("gives ten that work in place of the old ones, keeps the authenticator, and logs it", async () => {
    const { activateTotp } = await import("@/lib/config");
    const { verifyRecoveryCode } = await import("@/lib/recovery-codes");
    const { listSecurityEvents } = await import("@/lib/security-events");
    const sam = await memberSession("sam");
    await activateTotp("sam", SECRET, OLD);
    const res = await renew(sam);
    expect(res.status).toBe(200);
    const { recoveryCodes } = await res.json();
    expect(recoveryCodes).toHaveLength(10);
    const totp = await totpOf("sam");
    expect(totp).toMatchObject({ enabled: true, secret: SECRET });
    expect(totp.recoveryCodes).toHaveLength(10);
    expect(totp.recoveryCodes).not.toContainEqual(OLD[0]);
    expect((await verifyRecoveryCode(recoveryCodes[3], totp.recoveryCodes)).ok).toBe(true);
    expect((await listSecurityEvents(5)).some((e) => e.kind === "totp.codes" && e.account === "sam")).toBe(true);
  });

  // A session alone, stolen soon after a sign-in, would otherwise make itself
  // a way past the second factor.
  it("asks for a confirmation made for it, not the grace other changes have", async () => {
    const { activateTotp } = await import("@/lib/config");
    const { requireRecentAuth } = await import("@/lib/reauth");
    const kim = await memberSession("kim");
    await activateTotp("kim", SECRET, OLD);
    await confirmedAgo(kim, 2 * 60 * 1000);
    expect((await requireRecentAuth(request("/api/password", { method: "POST", session: kim }), "Changing your password")).ok).toBe(true);
    const res = await renew(kim);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ reauthRequired: true });
    expect((await totpOf("kim")).recoveryCodes).toEqual(OLD);
    await confirmedAgo(kim, 1000);
    expect((await renew(kim)).status).toBe(200);
  });

  it("has none to replace while two-factor is off, and nothing for nobody", async () => {
    const lee = await memberSession("lee");
    expect((await renew(lee)).status).toBe(409);
    expect((await route.POST(request("/api/2fa/recovery-codes", { method: "POST" }))).status).toBe(401);
  });
});
