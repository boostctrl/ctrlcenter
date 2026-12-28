import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession, staleSession, latestAuditEntry, params } from "@/lib/testing/routes";

// An admin removing another account's passkey (#577), and an account
// changing its own display name (#581).
let removeKey: typeof import("./[id]/passkeys/[passkeyId]/route").DELETE;
let listAccounts: typeof import("./route").GET;
let rename: typeof import("../account/route").PATCH;
let whoami: typeof import("../account/route").GET;
let config: typeof import("@/lib/config");
let admin: string;
let sam: string;
const json = (res: Response) => res.json() as Promise<Record<string, unknown>>;

const key = (id: string, name: string) => ({ id, publicKey: "pk-secret-material", counter: 3, transports: ["internal"], rpId: "dash.test", name, createdAt: 1_700_000_000_000, lastUsedAt: 1_700_000_100_000 });

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ DELETE: removeKey } = await import("./[id]/passkeys/[passkeyId]/route"));
  ({ GET: listAccounts } = await import("./route"));
  ({ PATCH: rename, GET: whoami } = await import("../account/route"));
  config = await import("@/lib/config");
  admin = await adminSession();
  sam = await memberSession("sam");
  await config.addPasskey("sam", key("cred-phone", "Phone"));
  await config.addPasskey("sam", key("cred-key", "Security key"));
  await config.addPasskey("admin", key("cred-admin", "Laptop"));
});

const remove = (id: string, passkeyId: string, session: string = admin) =>
  removeKey(request(`/api/accounts/${id}/passkeys/${passkeyId}`, { method: "DELETE", ...(session ? { session } : {}) }), params({ id, passkeyId }));
const keysOf = async (id: string) => (await config.readConfigInternal()).auth.users.find((u) => u.id === id)!.passkeys.map((p) => p.id);

describe("DELETE /api/accounts/[id]/passkeys/[passkeyId] (#577)", () => {
  it("lists an account's passkeys for the admin, never the keys", async () => {
    const body = await json(await listAccounts(request("/api/accounts", { session: admin })));
    const account = (body.accounts as Record<string, unknown>[]).find((a) => a.id === "sam")!;
    expect(account.passkeys).toBe(2);
    expect(account.passkeyList).toEqual([
      { id: "cred-phone", name: "Phone", rpId: "dash.test", createdAt: 1_700_000_000_000, lastUsedAt: 1_700_000_100_000 },
      { id: "cred-key", name: "Security key", rpId: "dash.test", createdAt: 1_700_000_000_000, lastUsedAt: 1_700_000_100_000 },
    ]);
    expect(JSON.stringify(body)).not.toMatch(/pk-secret-material|publicKey|counter/);
  });

  it("is for an admin only, with a recent confirmation", async () => {
    expect((await remove("sam", "cred-phone", sam)).status).toBe(401);
    expect((await remove("sam", "cred-phone", "")).status).toBe(401);
    const stale = await adminSession();
    await staleSession(stale);
    const refused = await remove("sam", "cred-phone", stale);
    expect(refused.status).toBe(403);
    expect(await json(refused)).toMatchObject({ reauthRequired: true });
    expect(await keysOf("sam")).toEqual(["cred-phone", "cred-key"]);
  });

  it("removes the one passkey, and records it with the admin as the actor", async () => {
    expect((await remove("sam", "cred-phone")).status).toBe(204);
    expect(await keysOf("sam")).toEqual(["cred-key"]);
    expect(await latestAuditEntry()).toMatchObject({ kind: "passkey.removed", account: "admin", detail: "Phone of sam" });
    // Gone: asking again finds nothing.
    expect((await remove("sam", "cred-phone")).status).toBe(404);
  });

  it("says no to an account or a passkey that isn't there, and to one's own", async () => {
    expect((await remove("nobody", "cred-key")).status).toBe(404);
    expect((await remove("sam", "cred-admin")).status).toBe(404);
    const own = await remove("admin", "cred-admin");
    expect(own.status).toBe(400);
    expect(await json(own)).toEqual({ error: "Remove your own passkeys under My account → Sign-in" });
    expect(await keysOf("admin")).toEqual(["cred-admin"]);
  });
});

// #1403: what a refused page asks, to tell a session that ended from an
// account that's no longer an admin's.
describe("GET /api/account", () => {
  it("says who's signed in and as what, to them alone", async () => {
    const ask = async (session?: string) => whoami(request("/api/account", session ? { session } : {}));
    expect((await ask()).status).toBe(401);
    const res = await ask(sam);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await json(res)).toEqual({ id: "sam", role: "member" });
    expect(await json(await ask(admin))).toEqual({ id: "admin", role: "admin" });
  });
});

describe("PATCH /api/account (#581)", () => {
  const patch = (body: unknown, session: string = sam) => rename(request("/api/account", { method: "PATCH", body, ...(session ? { session } : {}) }));
  const account = async (id: string) => (await config.readConfigInternal()).auth.users.find((u) => u.id === id)!;

  it("needs a session", async () => {
    expect((await patch({ name: "Sam" }, "")).status).toBe(401);
  });

  it("changes the caller's own display name, and records it", async () => {
    const res = await patch({ name: "  Sam Patel  " });
    expect(await json(res)).toEqual({ ok: true, name: "Sam Patel" });
    expect((await account("sam")).name).toBe("Sam Patel");
    expect(await latestAuditEntry()).toMatchObject({ kind: "account.changed", account: "sam", detail: "sam" });
    // An admin's own, the same way.
    expect((await patch({ name: "Jordan" }, admin)).status).toBe(200);
    expect((await account("admin")).name).toBe("Jordan");
    expect((await account("sam")).name).toBe("Sam Patel");
  });

  it("changes nothing else about the account, whatever is sent", async () => {
    const before = await account("sam");
    const res = await patch({ name: "Sam", role: "admin", groups: ["ops"], enabled: false, requireTwoFactor: true, id: "root" });
    expect(res.status).toBe(200);
    const after = await account("sam");
    expect(after).toEqual({ ...before, name: "Sam" });
  });

  it("refuses a name that is too long, or none", async () => {
    expect((await patch({ name: "x".repeat(81) })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect((await patch(null)).status).toBe(400);
    // Cleared is fine: the sign-in name shows instead.
    expect((await patch({ name: "" })).status).toBe(200);
  });
});
