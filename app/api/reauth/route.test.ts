import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { adminSession, request, useScratchConfig } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";

// lib/config, and lib/reauth which reads it, capture CONFIG_PATH when they
// load, so they're imported after useScratchConfig, as the routes are
// (lib/testing/routes.ts). Imported at the top, they read and rewrote the
// developer's own config/config.yaml.
let REAUTH_WINDOW_MS: number;
let readConfigInternal: typeof import("@/lib/config").readConfigInternal;

// Step-up re-authentication (#366): the confirmation route, and a guarded
// route (the password change) seen through it — fresh sign-in passes, a
// stale session gets the 403 the UI acts on, a confirmation lets it through.
let REAUTH: typeof import("./route").POST;
let PASSWORD: typeof import("../password/route").POST;
let EXPORT: typeof import("../config/route").GET;
let ip = 0;

beforeAll(async () => {
  await useScratchConfig();
  ({ REAUTH_WINDOW_MS } = await import("@/lib/reauth"));
  ({ readConfigInternal } = await import("@/lib/config"));
  ({ POST: REAUTH } = await import("./route"));
  ({ POST: PASSWORD } = await import("../password/route"));
  ({ GET: EXPORT } = await import("../config/route"));
});

beforeEach(() => {
  ip += 1;
  vi.stubEnv("ADMIN_PASSWORD", "correct horse");
});

// Each test confirms from its own address: the throttle is module state.
const reauth = (session: string | undefined, body: unknown) =>
  REAUTH(
    request("/api/reauth", {
      method: "POST",
      body,
      session,
      headers: { "x-forwarded-for": `10.9.0.${ip}` },
    })
  );
const changePassword = (session: string) =>
  PASSWORD(
    request("/api/password", {
      method: "POST",
      body: { current: "correct horse", next: "correct horse battery" },
      session,
    })
  );

// Age a session's last confirmation past the window.
async function stale(session: string) {
  const { verifySessionId } = await import("@/lib/auth");
  const { markReauth } = await import("@/lib/sessions");
  const id = await verifySessionId(session, (await readConfigInternal()).auth);
  if (!id) throw new Error("no session");
  await markReauth(id, Date.now() - REAUTH_WINDOW_MS - 1);
}

describe("POST /api/reauth", () => {
  it("needs a session", async () => {
    expect((await reauth(undefined, { password: "correct horse" })).status).toBe(401);
  });

  it("rejects a wrong password and accepts the right one", async () => {
    const session = await adminSession();
    expect((await reauth(session, { password: "nope" })).status).toBe(401);
    const ok = await reauth(session, { password: "correct horse" });
    expect(ok.status).toBe(200);
  });

  it("throttles a client after five wrong attempts", async () => {
    const session = await adminSession();
    for (let i = 0; i < 5; i++) expect((await reauth(session, { password: "nope" })).status).toBe(401);
    expect((await reauth(session, { password: "correct horse" })).status).toBe(429);
  });
});

describe("requireRecentAuth (#366)", () => {
  it("lets a fresh sign-in through: signing in is a confirmation", async () => {
    const session = await adminSession();
    const res = await EXPORT(request("/api/config?secrets=1", { session }));
    expect(res.status).toBe(200);
  });

  it("answers a stale session with 403 and reauthRequired, then passes after a confirmation", async () => {
    const session = await adminSession();
    await stale(session);
    const refused = await EXPORT(request("/api/config?secrets=1", { session }));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reauthRequired: true });
    // The secret-less export never needs it.
    expect((await EXPORT(request("/api/config", { session }))).status).toBe(200);

    expect((await reauth(session, { password: "correct horse" })).status).toBe(200);
    expect((await EXPORT(request("/api/config?secrets=1", { session }))).status).toBe(200);
  });

  // #1194: the password it asks for is the one a confirmation would.
  it("takes the password change's current password as the confirmation", async () => {
    const session = await adminSession();
    await stale(session);
    const wrong = await PASSWORD(request("/api/password", { method: "POST", body: { current: "nope", next: "correct horse battery" }, session }));
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).not.toHaveProperty("reauthRequired");
    const res = await changePassword(session);
    expect(res.status).toBe(200);
    // And it lets what's asked next through, for the session it hands back.
    const token = /homepage_admin_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
    expect((await EXPORT(request("/api/config?secrets=1", { session: token }))).status).toBe(200);
    // Put the env password back for the tests after this one: a stored hash
    // now wins, so clear it.
    const { setPasswordHash } = await import("@/lib/config");
    await setPasswordHash("", "");
  });

  it("still wants a confirmation before a password change with a second factor on", async () => {
    const session = await adminSession();
    await stale(session);
    const { activateTotp, disableTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    try {
      const res = await changePassword(session);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ reauthRequired: true });
    } finally {
      await disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });

  it("asks for the code too once the second factor is on", async () => {
    const session = await adminSession();
    const { activateTotp, disableTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    try {
      const noCode = await reauth(session, { password: "correct horse" });
      expect(noCode.status).toBe(401);
      expect(await noCode.json()).toMatchObject({ totpRequired: true });
      const { totpCode } = await import("@/lib/totp");
      const ok = await reauth(session, { password: "correct horse", totp: await totpCode("JBSWY3DPEHPK3PXP") });
      expect(ok.status).toBe(200);
    } finally {
      await disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });

  it("gives the password-only step back, so a two-factor confirmation costs one attempt (#392)", async () => {
    const session = await adminSession();
    const { activateTotp, disableTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "GEZDGNBVGY3TQOJQ", []);
    try {
      for (let i = 0; i < 8; i++) {
        const step = await reauth(session, { password: "correct horse" });
        expect(step.status).toBe(401);
        expect(await step.json()).toMatchObject({ totpRequired: true });
      }
      const { totpCode } = await import("@/lib/totp");
      const ok = await reauth(session, { password: "correct horse", totp: await totpCode("GEZDGNBVGY3TQOJQ") });
      expect(ok.status).toBe(200);
    } finally {
      await disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });
});
