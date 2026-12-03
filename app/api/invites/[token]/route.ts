import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/api-auth";
import { noteSignIn, readConfigInternal, setAccountPassword } from "@/lib/config";
import { findAccount, isAdminAccount, mustSetUpTwoFactor } from "@/lib/accounts";
import { hashPassword, issueSession, setSessionCookie, verifyEnvPassword } from "@/lib/auth";
import { clientKey, pruneRateLimit, rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { WINDOW_MS } from "@/lib/login-throttle";
import { inviteAcceptSchema } from "@/lib/schema";
import { consumeInvite, findInvite } from "@/lib/invites";
import { revokeSessions } from "@/lib/sessions";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

type Params = { params: Promise<{ token: string }> };

// What the page says for a link that can't be used, whatever the reason: it
// never tells a guess from a link that ran out.
const GONE = "This link has expired or was already used. Ask an admin for a new one.";
const MAX_ATTEMPTS = 10;

// Choose an account's password from a one-time link (#579). No session: the
// link is the proof. It works once, and only while it is live and its
// account can sign in.
//
// The account is signed in straight away only when the link is all it has
// to show. One with an authenticator or a passkey signs in the usual way
// afterwards, so a link never stands in for its authenticator code. (With a
// passkey alone the password it sets signs in by itself, as any password
// of that account does: a passkey isn't a second factor for it, #620.)
export async function POST(request: NextRequest, { params }: Params) {
  // A cross-site page must not be able to spend a link or sign the browser in.
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  pruneRateLimit();
  // Before any password hashing, so one source can't run it unbounded.
  const throttleKey = clientKey(request, "invite");
  const limited = rateLimit(throttleKey, MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
    );
  }
  const { token } = await params;
  const pending = await findInvite(token);
  if (!pending) return NextResponse.json({ error: GONE }, { status: 410 });

  const parsed = inviteAcceptSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { password } = parsed.data;
  // Not the container's ADMIN_PASSWORD (#369). Refused before the link is
  // spent, so choosing again doesn't need a new one.
  if (verifyEnvPassword(password)) {
    return NextResponse.json({ error: "Choose a password you haven't used here before" }, { status: 400 });
  }
  const config = await readConfigInternal();
  const account = findAccount(config.auth, pending.account);
  // A link is good only while the admin who made it still is one (#616):
  // one handed out before that admin was removed, demoted or disabled (or
  // from a session since taken back) is void.
  const maker = findAccount(config.auth, pending.createdBy);
  if (!account || !account.enabled || !maker?.enabled || !isAdminAccount(maker)) {
    await consumeInvite(token);
    return NextResponse.json({ error: GONE }, { status: 410 });
  }
  const { hash, salt } = await hashPassword(password);
  // Spent here: of two requests with the same link, one gets past this.
  const used = await consumeInvite(token);
  if (!used) return NextResponse.json({ error: GONE }, { status: 410 });
  await setAccountPassword(account.id, hash, salt);
  // Whoever was signed in as this account isn't any more.
  await revokeSessions(undefined, account.id);
  refundRateLimit(throttleKey);
  notifySecurityEvent(await recordSecurityEvent("invite.used", eventMeta(request, account.id), used.purpose));

  if (account.totp.enabled || account.passkeys.length > 0) {
    return NextResponse.json({ ok: true, signedIn: false });
  }
  const { token: session } = await issueSession(request, { id: account.id, passwordHash: hash });
  await noteSignIn(account.id);
  notifySecurityEvent(await recordSecurityEvent("signin.ok", eventMeta(request, account.id)));
  const response = NextResponse.json({ ok: true, signedIn: true, mustSetUpTwoFactor: mustSetUpTwoFactor(account), welcome: account.welcome });
  setSessionCookie(response, request, session);
  return response;
}
