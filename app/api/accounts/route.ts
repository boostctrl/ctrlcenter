import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { addAccount, AccountExistsError, readConfigInternal } from "@/lib/config";
import { accountsOf } from "@/lib/accounts";
import { groupUsage } from "@/lib/account-groups";
import { hashPassword } from "@/lib/auth";
import { setsOf } from "@/lib/permissions";
import { requireRecentAuth } from "@/lib/reauth";
import { accountCreateSchema, userSchema } from "@/lib/schema";
import { listSessions, sessionAccount } from "@/lib/sessions";
import { createInvite, pendingInvites } from "@/lib/invites";
import { passwordConfigured } from "@/lib/accounts";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

// The accounts and the groups they belong to (#423), for the admin's
// pickers and the Users tab: names, roles, groups, whether each is enabled,
// has a second factor, must change its password, when it last signed in and
// how many sessions it holds. Never a credential or a secret. `groups` is
// the whole managed list (#505), empty groups included, and `groupUsage`
// what each holds.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sessions = await listSessions();
  const invites = await pendingInvites();
  const accounts = accountsOf(config.auth).map((u) => ({
    id: u.id,
    name: u.name,
    role: u.role,
    enabled: u.enabled,
    groups: u.groups,
    totp: u.totp.enabled,
    mustChangePassword: u.mustChangePassword,
    requireTwoFactor: u.requireTwoFactor,
    // How many passkeys it has (#537), and which (#577): the name each was
    // given, where it works and when it was last used; never the keys.
    passkeys: u.passkeys.length,
    passkeyList: u.passkeys.map(({ id, name, rpId, createdAt, lastUsedAt }) => ({ id, name, rpId, createdAt, lastUsedAt })),
    // Whether it can sign in with a password at all: one made with an
    // invite has none until the link is used (#579).
    hasPassword: passwordConfigured(u),
    // Its one-time link, while one is waiting to be used; never the link.
    invite: invites.has(u.id) ? { purpose: invites.get(u.id)!.purpose, expiresAt: invites.get(u.id)!.expiresAt } : null,
    // The provider account it is connected to (#555), by the name it had.
    provider: u.provider ? { name: u.provider.name } : null,
    createdAt: u.createdAt,
    lastSignInAt: u.lastSignInAt,
    sessions: sessions.filter((s) => sessionAccount(s) === u.id).length,
  }));
  const usage = groupUsage(config);
  // `current`: the asking admin's own account, which the Users tab treats
  // with care (no disabling or removing oneself).
  return NextResponse.json({
    accounts,
    groups: usage.map((g) => g.id),
    groupUsage: usage,
    // What each permission set gives (#1183), as they stand.
    permissions: setsOf(config),
    current: viewer.account.id,
  });
}

// A new account (#423), with the first password the admin hands over and,
// by default, a new one to be chosen at its first sign-in; or with none and
// a one-time invite link (#579), which comes back once, here, for the admin
// to pass on. Step-up: it creates a way in.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const recent = await requireRecentAuth(request, "Adding an account", config.auth);
  if (!recent.ok) return recent.response;
  const parsed = accountCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { password, invite, ...rest } = parsed.data;
  const { hash, salt } = password !== undefined ? await hashPassword(password) : { hash: "", salt: "" };
  const account = userSchema.parse({
    ...rest,
    // The person chooses the password themselves from an invite.
    ...(invite ? { mustChangePassword: false } : {}),
    // Its first sign-in leads to the welcome (#644).
    welcome: true,
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: new Date().toISOString(),
  });
  try {
    await addAccount(account);
  } catch (e) {
    if (e instanceof AccountExistsError) return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }
  notifySecurityEvent(await recordSecurityEvent("account.created", eventMeta(request, viewer.account.id), account.id));
  const link = invite ? await createInvite(account.id, "invite", viewer.account.id) : null;
  if (link) await recordSecurityEvent("invite.created", eventMeta(request, viewer.account.id), `invite for ${account.id}`);
  const { passwordHash: _h, passwordSalt: _s, totp: _t, passkeys: _p, ...shown } = account;
  void _h; void _s; void _t; void _p;
  return NextResponse.json(
    {
      ...shown,
      totp: false,
      passkeys: 0,
      passkeyList: [],
      hasPassword: !invite,
      sessions: 0,
      // The link's token, once: the page builds the address from where it
      // is open, which the server can't know behind a proxy.
      invite: link ? { token: link.token, purpose: link.record.purpose, expiresAt: link.record.expiresAt } : null,
    },
    { status: 201 }
  );
}
