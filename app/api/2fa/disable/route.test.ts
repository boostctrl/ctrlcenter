import { describe, it, expect, beforeAll, vi } from "vitest";
import { adminSession, memberSession, request, useScratchConfig } from "@/lib/testing/routes";
import { totpCode } from "@/lib/totp";
import { FOUNDING_ACCOUNT_ID, integrationSchema } from "@/lib/schema";

// Turning a second factor off (#198), for the caller's own account (#423).
// The integrations keep actions on whoever turns theirs off: each admin's
// own second factor gates what they run (#455, #1089).
let route: typeof import("./route");

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
});

const disable = async (session: string, secret: string) =>
  route.POST(
    request("/api/2fa/disable", { method: "POST", session, body: { code: await totpCode(secret) } })
  );

async function actionsOn(): Promise<boolean[]> {
  const { readConfigInternal } = await import("@/lib/config");
  return (await readConfigInternal()).integrations.map((i) => i.allowActions);
}

describe("POST /api/2fa/disable", () => {
  it("leaves write actions on when a member turns their own second factor off (#455)", async () => {
    const { activateTotp, replaceIntegrations, readConfigInternal } = await import("@/lib/config");
    const { findAccount } = await import("@/lib/accounts");
    const member = await memberSession("sam");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    await activateTotp("sam", "KRSXG5CTMVRXEZLU", []);
    await replaceIntegrations([
      integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", allowActions: true }),
    ]);

    const res = await disable(member, "KRSXG5CTMVRXEZLU");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const auth = (await readConfigInternal()).auth;
    expect(findAccount(auth, "sam")?.totp.enabled).toBe(false);
    expect(auth.totp.enabled).toBe(true);
    expect(await actionsOn()).toEqual([true]);
  });

  it("leaves write actions on when the founding admin's second factor goes off (#1089)", async () => {
    const { activateTotp, replaceIntegrations, readConfigInternal } = await import("@/lib/config");
    const admin = await adminSession();
    await activateTotp(FOUNDING_ACCOUNT_ID, "GEZDGNBVGY3TQOJQ", []);
    await replaceIntegrations([
      integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", allowActions: true }),
    ]);
    const res = await disable(admin, "GEZDGNBVGY3TQOJQ");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect((await readConfigInternal()).auth.totp.enabled).toBe(false);
    expect(await actionsOn()).toEqual([true]);
  });

  // #915: a confirmation was asked for first, by the same code, which was then
  // refused here as used.
  it("takes the code as the confirmation, however long ago the last one was", async () => {
    const { activateTotp, readConfigInternal } = await import("@/lib/config");
    const { verifySessionId } = await import("@/lib/auth");
    const { markReauth } = await import("@/lib/sessions");
    const { listSecurityEvents } = await import("@/lib/security-events");
    const admin = await adminSession();
    await activateTotp(FOUNDING_ACCOUNT_ID, "NBSWY3DPO5XXE3DE", []);
    await markReauth((await verifySessionId(admin, (await readConfigInternal()).auth))!, 0);
    const wrong = await route.POST(request("/api/2fa/disable", { method: "POST", session: admin, body: { code: "000000" } }));
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).not.toHaveProperty("reauthRequired");
    expect((await listSecurityEvents()).map((e) => e.kind)).toContain("reauth.fail");
    expect((await disable(admin, "NBSWY3DPO5XXE3DE")).status).toBe(200);
    expect((await readConfigInternal()).auth.totp.enabled).toBe(false);
  });

  it("stops after five wrong codes from one client", async () => {
    const { activateTotp } = await import("@/lib/config");
    const admin = await adminSession();
    await activateTotp(FOUNDING_ACCOUNT_ID, "ORSXG5BAORUGKIDD", []);
    const send = (code: string) =>
      route.POST(request("/api/2fa/disable", { method: "POST", session: admin, body: { code }, headers: { "x-forwarded-for": "10.7.7.7" } }));
    for (let i = 0; i < 5; i++) expect((await send("000000")).status).toBe(401);
    const stopped = await send(await totpCode("ORSXG5BAORUGKIDD"));
    expect(stopped.status).toBe(429);
    expect(((await stopped.json()) as { error: string }).error).toMatch(/^Too many attempts\. Try again in \d+ minutes?\.$/);
  });

  it("charges nothing for what's refused with no code looked at", async () => {
    const { activateTotp, updateAccount } = await import("@/lib/config");
    const member = await memberSession("required");
    await activateTotp("required", "ORSXG5BAORUGKIDD", []);
    const send = (code: string) =>
      route.POST(request("/api/2fa/disable", { method: "POST", session: member, body: { code }, headers: { "x-forwarded-for": "10.7.7.8" } }));
    for (let i = 0; i < 6; i++) expect((await send(" ")).status).toBeLessThan(429);
    await updateAccount("required", { requireTwoFactor: true });
    for (let i = 0; i < 6; i++) expect((await send("000000")).status).toBe(403);
    await updateAccount("required", { requireTwoFactor: false });
    expect((await send(await totpCode("ORSXG5BAORUGKIDD"))).status).toBe(200);
  });

  it("takes a recovery code", async () => {
    const { activateTotp, readConfigInternal } = await import("@/lib/config");
    const { hashRecoveryCodes } = await import("@/lib/recovery-codes");
    const { findAccount } = await import("@/lib/accounts");
    const member = await memberSession("lost-phone");
    await activateTotp("lost-phone", "ORSXG5BAORUGKIDD", await hashRecoveryCodes(["ABCDE-FGHJK"]));
    const res = await route.POST(request("/api/2fa/disable", { method: "POST", session: member, body: { code: "ABCDE-FGHJK" }, headers: { "x-forwarded-for": "10.7.7.9" } }));
    expect(res.status).toBe(200);
    expect(findAccount((await readConfigInternal()).auth, "lost-phone")?.totp.enabled).toBe(false);
  });
});
