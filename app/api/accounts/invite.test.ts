import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession, otherAdminSession, staleSession, latestAuditEntry, params } from "@/lib/testing/routes";

// One-time links for choosing a password (#579): an invite in place of a
// first password, and a reset link; made by an admin, used once by whoever
// was sent it.
let createAccount: typeof import("./route").POST;
let listAccounts: typeof import("./route").GET;
let patchAccount: typeof import("./[id]/route").PATCH;
let removeAccount: typeof import("./[id]/route").DELETE;
let makeLink: typeof import("./[id]/invite/route").POST;
let dropLink: typeof import("./[id]/invite/route").DELETE;
let resetPassword: typeof import("./[id]/password/route").POST;
let accept: typeof import("../invites/[token]/route").POST;
let login: typeof import("../login/route").POST;
let sessionsGet: typeof import("../sessions/route").GET;
let changeOwn: typeof import("../password/route").POST;
let config: typeof import("@/lib/config");
let invites: typeof import("@/lib/invites");
let admin: string;
let ip = 0;
const json = (res: Response) => res.json() as Promise<Record<string, unknown>>;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ POST: createAccount, GET: listAccounts } = await import("./route"));
  ({ PATCH: patchAccount, DELETE: removeAccount } = await import("./[id]/route"));
  ({ POST: makeLink, DELETE: dropLink } = await import("./[id]/invite/route"));
  ({ POST: resetPassword } = await import("./[id]/password/route"));
  ({ POST: accept } = await import("../invites/[token]/route"));
  ({ POST: login } = await import("../login/route"));
  ({ GET: sessionsGet } = await import("../sessions/route"));
  ({ POST: changeOwn } = await import("../password/route"));
  config = await import("@/lib/config");
  invites = await import("@/lib/invites");
  admin = await adminSession();
});

const nextIp = () => ({ "x-forwarded-for": `10.8.0.${(ip += 1)}` });
const create = (body: unknown, session: string = admin) =>
  createAccount(request("/api/accounts", { method: "POST", body, ...(session ? { session } : {}) }));
const signIn = (username: string, password: string) =>
  login(request("/api/login", { method: "POST", body: { username, password }, headers: nextIp() }));
const use = (token: string, password: unknown, headers: Record<string, string> = {}) =>
  accept(request(`/api/invites/${token}`, { method: "POST", body: { password }, headers: { ...nextIp(), ...headers } }), params({ token }));
const link = (id: string, session: string = admin) =>
  makeLink(request(`/api/accounts/${id}/invite`, { method: "POST", ...(session ? { session } : {}) }), params({ id }));
const listed = async (id: string) =>
  ((await json(await listAccounts(request("/api/accounts", { session: admin })))).accounts as Record<string, unknown>[]).find((a) => a.id === id);
const stored = async (id: string) => (await config.readConfigInternal()).auth.users.find((u) => u.id === id)!;
const sessionCookie = (res: Response) => res.headers.get("set-cookie") ?? "";

describe("an account made with an invite link (#579)", () => {
  it("needs a first password or an invite, not both and not neither", async () => {
    expect((await create({ id: "none" })).status).toBe(400);
    expect((await create({ id: "both", invite: true, password: "both-secret-12345" })).status).toBe(400);
    expect(await json(await create({ id: "none" }))).toEqual({ error: "Give a first password, or ask for an invite link" });
  });

  it("is made without a password, and hands the link over once", async () => {
    const res = await create({ id: "kim", name: "Kim", invite: true });
    expect(res.status).toBe(201);
    const body = await json(res);
    const invite = body.invite as { token: string; purpose: string; expiresAt: number };
    expect(invite.token).toMatch(/^cci_[0-9a-f]{8}_[0-9a-f]{40}$/);
    expect(invite.purpose).toBe("invite");
    expect(invite.expiresAt - Date.now()).toBeGreaterThan(71 * 3600_000);
    // The person chooses the password, so there is none to replace.
    expect(body).toMatchObject({ id: "kim", hasPassword: false, mustChangePassword: false });
    expect((await stored("kim")).passwordHash).toBe("");
    // The list says a link is waiting, never the link itself.
    expect(await listed("kim")).toMatchObject({ hasPassword: false, invite: { purpose: "invite", expiresAt: invite.expiresAt } });
    expect(JSON.stringify(await listed("kim"))).not.toContain(invite.token);
    // Until it is used, nothing signs the account in.
    expect((await signIn("kim", "")).status).toBe(401);
    expect((await signIn("kim", "correct horse battery")).status).toBe(401);
  });

  it("an account made with a first password has no link", async () => {
    const res = await create({ id: "lee", password: "lee-secret-12345" });
    expect(await json(res)).toMatchObject({ hasPassword: true, invite: null });
  });

  it("is welcomed at its first sign-in, and the password set for it chosen there (#644)", async () => {
    expect((await stored("lee")).welcome).toBe(true);
    expect(await json(await signIn("lee", "lee-secret-12345"))).toMatchObject({ ok: true, mustChangePassword: true, welcome: true });
  });
});

describe("using a link", () => {
  it("refuses a password that can't be used without spending the link", async () => {
    const { token } = (await json(await link("kim"))) as { token: string };
    expect(await json(await use(token, "short"))).toEqual({ error: "A password must be at least 12 characters" });
    // Not the container's ADMIN_PASSWORD either (#369).
    expect((await use(token, "correct horse battery")).status).toBe(400);
    expect(await invites.findInvite(token)).toMatchObject({ account: "kim" });
  });

  it("refuses a cross-site request", async () => {
    const { token } = (await json(await link("kim"))) as { token: string };
    const res = await use(token, "kim-own-secret-1", { "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(await invites.findInvite(token)).not.toBeNull();
  });

  it("sets the password, signs the account in, and works once", async () => {
    const { token } = (await json(await link("kim"))) as { token: string };
    const res = await use(token, "kim-own-secret-1");
    expect(res.status).toBe(200);
    // On to its welcome, a new account's first steps (#644).
    expect(await json(res)).toEqual({ ok: true, signedIn: true, mustSetUpTwoFactor: false, welcome: true });
    expect(sessionCookie(res)).toContain("homepage_admin_session=");
    expect(await latestAuditEntry()).toMatchObject({ kind: "signin.ok", account: "kim" });
    const kim = await stored("kim");
    expect(kim.passwordHash).not.toBe("");
    expect(kim.mustChangePassword).toBe(false);
    expect(await listed("kim")).toMatchObject({ hasPassword: true, invite: null, sessions: 1 });
    expect((await signIn("kim", "kim-own-secret-1")).status).toBe(200);
    // Once: the same link again is gone, and changes nothing.
    const again = await use(token, "someone-elses-pw-1");
    expect(again.status).toBe(410);
    expect(await json(again)).toEqual({ error: "This link has expired or was already used. Ask an admin for a new one." });
    expect((await signIn("kim", "someone-elses-pw-1")).status).toBe(401);
  });

  it("says the same for a link that ran out, and for one that never was", async () => {
    const old = await invites.createInvite("kim", "reset", "admin", Date.now() - invites.INVITE_TTL_MS - 1);
    expect((await use(old.token, "kim-other-secret1")).status).toBe(410);
    expect((await use(`cci_00000000_${"0".repeat(40)}`, "kim-other-secret1")).status).toBe(410);
    expect((await use("nonsense", "kim-other-secret1")).status).toBe(410);
    expect((await signIn("kim", "kim-other-secret1")).status).toBe(401);
  });

  it("holds an account that must set up two-factor to its own page", async () => {
    expect((await create({ id: "ned", invite: true, requireTwoFactor: true })).status).toBe(201);
    const { token } = (await json(await link("ned"))) as { token: string };
    expect(await json(await use(token, "ned-own-secret-1"))).toEqual({ ok: true, signedIn: true, mustSetUpTwoFactor: true, welcome: true });
  });

  it("never signs in an account that has a second factor: it signs in the usual way", async () => {
    await memberSession("pat");
    await config.addPasskey("pat", { id: "cred-pat", publicKey: "pk", counter: 0, transports: [], rpId: "dash.test", name: "Phone", createdAt: 1, lastUsedAt: null });
    const { token } = (await json(await link("pat"))) as { token: string };
    const res = await use(token, "pat-own-secret-1");
    expect(await json(res)).toEqual({ ok: true, signedIn: false });
    expect(sessionCookie(res)).toBe("");
    expect((await signIn("pat", "pat-own-secret-1")).status).toBe(200);
  });
});

describe("a reset link", () => {
  it("is an admin's to make, with a recent confirmation, and never for oneself", async () => {
    const sam = await memberSession("sam");
    expect((await link("sam", sam)).status).toBe(401);
    expect((await link("sam", "")).status).toBe(401);
    const stale = await adminSession();
    await staleSession(stale);
    expect(await json(await link("sam", stale))).toMatchObject({ reauthRequired: true });
    expect((await link("nobody")).status).toBe(404);
    const own = await link("admin");
    expect(own.status).toBe(400);
    expect(await json(own)).toEqual({ error: "Change your own password under My account → Sign-in" });
    const res = await link("sam");
    expect(res.status).toBe(201);
    expect(await json(res)).toMatchObject({ purpose: "reset" });
    expect(await latestAuditEntry()).toMatchObject({ kind: "invite.created", account: "admin", detail: "reset for sam" });
  });

  it("leaves the old password and sessions alone until it is used, then ends both", async () => {
    await resetPassword(request("/api/accounts/sam/password", { method: "POST", body: { password: "sam-first-pass-12" }, session: admin }), params({ id: "sam" }));
    expect((await signIn("sam", "sam-first-pass-12")).status).toBe(200);
    const { token } = (await json(await link("sam"))) as { token: string };
    expect((await signIn("sam", "sam-first-pass-12")).status).toBe(200);
    const sessionsOf = async () =>
      ((await json(await sessionsGet(request("/api/sessions", { session: admin })))).sessions as { account?: string }[]).filter((s) => s.account === "sam").length;
    expect(await sessionsOf()).toBe(2);
    const res = await use(token, "sam-new-secret-12");
    expect(res.status).toBe(200);
    expect(await latestAuditEntry()).toMatchObject({ kind: "signin.ok", account: "sam" });
    // Only the session the link just made is left.
    expect(await sessionsOf()).toBe(1);
    expect((await signIn("sam", "sam-first-pass-12")).status).toBe(401);
    expect((await signIn("sam", "sam-new-secret-12")).status).toBe(200);
  });

  it("replaces the account's earlier link, and can be taken back", async () => {
    const first = (await json(await link("sam"))) as { token: string };
    const second = (await json(await link("sam"))) as { token: string };
    expect((await use(first.token, "sam-third-secret1")).status).toBe(410);
    expect(await listed("sam")).toMatchObject({ invite: { purpose: "reset" } });
    expect((await dropLink(request("/api/accounts/sam/invite", { method: "DELETE", session: await memberSession("zed") }), params({ id: "sam" }))).status).toBe(401);
    expect((await dropLink(request("/api/accounts/sam/invite", { method: "DELETE", session: admin }), params({ id: "sam" }))).status).toBe(204);
    expect((await use(second.token, "sam-third-secret1")).status).toBe(410);
    expect(await listed("sam")).toMatchObject({ invite: null });
  });

  it("stops working when the password is set another way, the account is disabled, or it is removed", async () => {
    const a = (await json(await link("sam"))) as { token: string };
    await resetPassword(request("/api/accounts/sam/password", { method: "POST", body: { password: "sam-handed-pass-1" }, session: admin }), params({ id: "sam" }));
    expect((await use(a.token, "sam-fourth-secret")).status).toBe(410);

    const b = (await json(await link("sam"))) as { token: string };
    await patchAccount(request("/api/accounts/sam", { method: "PATCH", body: { enabled: false }, session: admin }), params({ id: "sam" }));
    expect((await use(b.token, "sam-fourth-secret")).status).toBe(410);
    // And none can be made for it while it is disabled.
    expect((await link("sam")).status).toBe(400);
    await patchAccount(request("/api/accounts/sam", { method: "PATCH", body: { enabled: true }, session: admin }), params({ id: "sam" }));

    const c = (await json(await link("sam"))) as { token: string };
    expect((await removeAccount(request("/api/accounts/sam", { method: "DELETE", session: admin }), params({ id: "sam" }))).status).toBe(204);
    expect(await invites.findInvite(c.token)).toBeNull();
    expect((await use(c.token, "sam-fourth-secret")).status).toBe(410);
  });
});

// A link outlives neither its maker's standing nor its account's own
// password change (#616, #617).
describe("a link and who stands behind it", () => {
  const made = async (target: string, by: string) => ((await json(await link(target, by))) as { token: string }).token;

  it("is void once the admin who made it is removed, demoted or disabled (#616)", async () => {
    expect((await create({ id: "tia", role: "member", password: "tia-first-secret1", mustChangePassword: false })).status).toBe(201);

    const removed = await made("tia", await otherAdminSession("mal"));
    expect((await removeAccount(request("/api/accounts/mal", { method: "DELETE", session: admin }), params({ id: "mal" }))).status).toBe(204);
    expect(await invites.findInvite(removed)).toBeNull();
    expect((await use(removed, "tia-taken-over-1")).status).toBe(410);

    const demoted = await made("tia", await otherAdminSession("max"));
    await patchAccount(request("/api/accounts/max", { method: "PATCH", body: { role: "member" }, session: admin }), params({ id: "max" }));
    expect(await invites.findInvite(demoted)).toBeNull();

    const disabled = await made("tia", await otherAdminSession("mia"));
    await patchAccount(request("/api/accounts/mia", { method: "PATCH", body: { enabled: false }, session: admin }), params({ id: "mia" }));
    expect(await invites.findInvite(disabled)).toBeNull();

    // However its maker stopped being one, the link checks at the door.
    const behind = await made("tia", await otherAdminSession("moe"));
    await config.updateAccount("moe", { role: "member" });
    expect((await use(behind, "tia-taken-over-1")).status).toBe(410);
    expect((await signIn("tia", "tia-first-secret1")).status).toBe(200);
  });

  it("goes when its account changes its own password, or is disabled (#617)", async () => {
    expect((await create({ id: "uma", role: "member", password: "uma-first-secret1", mustChangePassword: false })).status).toBe(201);
    const signedIn = await signIn("uma", "uma-first-secret1");
    const uma = /homepage_admin_session=([^;]+)/.exec(sessionCookie(signedIn))![1];

    const token = await made("uma", admin);
    const changed = await changeOwn(request("/api/password", { method: "POST", body: { current: "uma-first-secret1", next: "uma-second-secret" }, session: uma }));
    expect(changed.status).toBe(200);
    expect(await invites.findInvite(token)).toBeNull();
    expect((await use(token, "uma-taken-over-1")).status).toBe(410);

    const again = await made("uma", admin);
    await patchAccount(request("/api/accounts/uma", { method: "PATCH", body: { enabled: false }, session: admin }), params({ id: "uma" }));
    await patchAccount(request("/api/accounts/uma", { method: "PATCH", body: { enabled: true }, session: admin }), params({ id: "uma" }));
    expect((await use(again, "uma-taken-over-1")).status).toBe(410);
  });
});
