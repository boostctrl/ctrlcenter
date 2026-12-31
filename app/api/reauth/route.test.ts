import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { adminSession, memberSession, request, useScratchConfig } from "@/lib/testing/routes";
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
    const stopped = await reauth(session, { password: "correct horse" });
    expect(stopped.status).toBe(429);
    expect(((await stopped.json()) as { error: string }).error).toMatch(/^Too many attempts\. Try again in \d+ minutes?\.$/);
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

  // #915: the password was asked for first, and then the code.
  it("takes the code alone once the second factor is on, and never the password alone", async () => {
    const session = await adminSession();
    await stale(session);
    const { activateTotp, disableTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "JBSWY3DPEHPK3PXP", []);
    try {
      const refused = await EXPORT(request("/api/config?secrets=1", { session }));
      expect(await refused.json()).toMatchObject({ reauthRequired: true, totpRequired: true, what: "Exporting with secrets" });
      const noCode = await reauth(session, { password: "correct horse" });
      expect(noCode.status).toBe(401);
      expect(await noCode.json()).toMatchObject({ totpRequired: true });
      expect((await reauth(session, { password: "correct horse", totp: "000000" })).status).toBe(401);
      expect((await EXPORT(request("/api/config?secrets=1", { session }))).status).toBe(403);
      const { totpCode } = await import("@/lib/totp");
      const code = await totpCode("JBSWY3DPEHPK3PXP");
      expect((await reauth(session, { totp: code })).status).toBe(200);
      expect((await EXPORT(request("/api/config?secrets=1", { session }))).status).toBe(200);
      // Each works once, and what's said of a second time says so.
      const again = await reauth(session, { totp: code });
      expect(again.status).toBe(401);
      expect((await again.json()).error).toMatch(/used already/);
    } finally {
      await disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });

  it("takes a recovery code, once", async () => {
    const session = await adminSession();
    const { activateTotp, disableTotp } = await import("@/lib/config");
    const { hashRecoveryCodes } = await import("@/lib/recovery-codes");
    const codes = ["ABCDE-FGHJK", "LMNPQ-RSTUV"];
    await activateTotp(FOUNDING_ACCOUNT_ID, "MFRGGZDFMZTWQ2LK", await hashRecoveryCodes(codes));
    try {
      expect((await reauth(session, { totp: codes[0] })).status).toBe(200);
      expect((await reauth(session, { totp: codes[0] })).status).toBe(401);
      expect((await readConfigInternal()).auth.totp.recoveryCodes).toHaveLength(codes.length - 1);
    } finally {
      await disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });

  // An authenticator turned off on another device while the dialog was open.
  it("asks for the password, at no cost, when a code comes for an account without one", async () => {
    const session = await adminSession();
    for (let i = 0; i < 8; i++) {
      const res = await reauth(session, { totp: "123456" });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Enter your password", totpRequired: false });
    }
    expect((await reauth(session, { password: "correct horse" })).status).toBe(200);
  });

  it("gives the step with no code back, so a two-factor confirmation costs one attempt (#392)", async () => {
    const session = await adminSession();
    const { activateTotp, disableTotp } = await import("@/lib/config");
    await activateTotp(FOUNDING_ACCOUNT_ID, "GEZDGNBVGY3TQOJQ", []);
    try {
      // A page from before the upgrade sends the password first.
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

// A code from somebody signed in, on every route that takes one: their session
// alone answers for the wrong ones. They were counted on sign-in's budget,
// which is everybody's.
describe("wrong codes from a signed-in session", () => {
  // Each account its own: a code is used up for the key it's of.
  const SECRET = { robin: "MZXW6YTBOI4DSNZW", wren: "MFZWIZTBMRTGQ2TL", jay: "ONSGMZDBMRQXGZDG", admin: "PFXXK4TTMVRXEZLU" };
  let totpCode: typeof import("@/lib/totp").totpCode;
  let config: typeof import("@/lib/config");
  let LOGIN: typeof import("../login/route").POST;
  let DISABLE: typeof import("../2fa/disable/route").POST;
  beforeAll(async () => {
    ({ totpCode } = await import("@/lib/totp"));
    config = await import("@/lib/config");
    ({ POST: LOGIN } = await import("../login/route"));
    ({ POST: DISABLE } = await import("../2fa/disable/route"));
  });
  const from = (route: typeof REAUTH, path: string, session: string | undefined, body: unknown, address: string) =>
    route(request(path, { method: "POST", body, session, headers: { "x-forwarded-for": address } }));
  const kinds = async (kind: string) => (await (await import("@/lib/security-events")).listSecurityEvents()).filter((e) => e.kind === kind);

  it("end it at the tenth, from however many addresses and routes, and pause nobody's sign-in", async () => {
    const thief = await memberSession("robin");
    const owner = await memberSession("robin");
    await config.activateTotp("robin", SECRET.robin, []);
    await config.activateTotp(FOUNDING_ACCOUNT_ID, SECRET.admin, []);
    try {
      for (let i = 0; i < 9; i++) {
        const res = await (i % 2 ? from(DISABLE, "/api/2fa/disable", thief, { code: "000000" }, `10.40.0.${i}`) : from(REAUTH, "/api/reauth", thief, { totp: "000000" }, `10.40.0.${i}`));
        expect(res.status).toBe(401);
        const said = await res.json();
        expect(said).not.toHaveProperty("signedOut");
        // Three before the end, it's said.
        expect(said.error.match(/(\S+) more wrong codes? signs? you out/)?.[1]).toBe(i < 6 ? undefined : ["3", "2", "One"][i - 6]);
      }
      const last = await from(REAUTH, "/api/reauth", thief, { totp: "000000" }, "10.40.0.10");
      expect(last.status).toBe(401);
      expect(await last.json()).toMatchObject({ signedOut: true, error: expect.stringContaining("signed out") });
      // Over: the right code does nothing for it now.
      const after = await from(REAUTH, "/api/reauth", thief, { totp: await totpCode(SECRET.robin) }, "10.40.0.11");
      expect([after.status, await after.json()]).toEqual([401, { error: "Unauthorized" }]);
      expect((await kinds("signin.locked")).at(0)).toMatchObject({ account: "robin", detail: "authentication codes in a signed-in session" });
      // The account's other session, and everyone's sign-in, go on.
      expect((await from(REAUTH, "/api/reauth", owner, { totp: await totpCode(SECRET.robin) }, "10.40.0.12")).status).toBe(200);
      expect((await from(LOGIN, "/api/login", undefined, { password: "correct horse", totp: await totpCode(SECRET.admin) }, "10.40.0.13")).status).toBe(200);
    } finally {
      await config.disableTotp(FOUNDING_ACCOUNT_ID);
    }
  });

  // Back after a wait, they had forgotten it was the last.
  it("say how many are left beside a wait too", async () => {
    const session = await memberSession("wren");
    await config.activateTotp("wren", SECRET.wren, []);
    const wrong = (address: string) => from(REAUTH, "/api/reauth", session, { totp: "000000" }, address);
    const said = async (res: Response) => [res.status, ((await res.json()) as { error: string }).error] as const;
    for (let i = 0; i < 5; i++) await wrong("10.45.0.1");
    expect(await said(await wrong("10.45.0.1"))).toEqual([429, expect.stringMatching(/^Too many attempts\. Try again in \d+ minutes?\.$/)]);
    for (let i = 0; i < 4; i++) await wrong("10.45.0.2");
    for (const [route, path, body] of [[REAUTH, "/api/reauth", { totp: "000000" }], [DISABLE, "/api/2fa/disable", { code: "000000" }]] as const)
      expect(await said(await from(route, path, session, body, "10.45.0.1"))).toEqual([429, expect.stringMatching(/Try again in \d+ minutes?\. One more wrong code signs you out\.$/)]);
  });

  // A key that's missing (#886) is nobody's guessing.
  it("don't count while the secret can't be read", async () => {
    const session = await memberSession("robin");
    await config.activateTotp("robin", "enc:v1:AAAA:AAAA:AAAA", []);
    try {
      for (let i = 0; i < 12; i++) {
        const res = await from(REAUTH, "/api/reauth", session, { totp: "123456" }, `10.44.0.${i}`);
        expect([res.status, (await res.json()).error]).toEqual([401, expect.stringMatching(/can't read your two-factor secret.*turn your two-factor off\.$/)]);
      }
    } finally {
      await config.activateTotp("robin", SECRET.robin, []);
    }
  });

  it("get no more tries sent all at once", async () => {
    const session = await memberSession("wren");
    await config.activateTotp("wren", SECRET.wren, []);
    const all = await Promise.all(Array.from({ length: 60 }, (_, i) => from(REAUTH, "/api/reauth", session, { totp: "000000" }, `10.41.0.${i}`)));
    expect(all.every((r) => r.status === 401)).toBe(true);
    // Nine told it was wrong and the tenth signed out: the rest weren't looked at.
    const said = await Promise.all(all.map(async (r) => ((await r.json()) as { error: string }).error));
    expect(said.filter((e) => /didn't match/.test(e))).toHaveLength(9);
    expect(said.filter((e) => !/didn't match|signed out|Unauthorized/.test(e))).toEqual([]);
  });

  it("are given back for a right one, which works on one route and once", async () => {
    const session = await memberSession("jay");
    await config.activateTotp("jay", SECRET.jay, []);
    const code = await totpCode(SECRET.jay);
    const both = await Promise.all([from(REAUTH, "/api/reauth", session, { totp: code }, "10.42.0.1"), from(REAUTH, "/api/reauth", session, { totp: code }, "10.42.0.2")]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    expect((await from(DISABLE, "/api/2fa/disable", session, { code }, "10.42.0.3")).status).toBe(401);
    expect((await from(LOGIN, "/api/login", undefined, { username: "jay", password: "x", totp: code }, "10.42.0.4")).status).toBe(401);
  });

  it("aren't an API token's to try", async () => {
    const session = await adminSession();
    const { POST: MAKE } = await import("../tokens/route");
    const made = await (await MAKE(request("/api/tokens", { method: "POST", session, body: { name: "script", scope: "actions" } }))).json();
    expect(made.token).toEqual(expect.any(String));
    const bearer = { authorization: `Bearer ${made.token}` };
    for (const [route, path, body] of [[REAUTH, "/api/reauth", { password: "correct horse" }], [DISABLE, "/api/2fa/disable", { code: "000000" }]] as const)
      expect((await route(request(path, { method: "POST", body, headers: bearer }))).status, path).toBeGreaterThanOrEqual(401);
  });
});
