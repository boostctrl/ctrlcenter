import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { requireRecentAuth } from "@/lib/reauth";
import { disableTotp, clearAllowActions } from "@/lib/config";
import { rateLimit, pruneRateLimit, clientKey } from "@/lib/rate-limit";
import { wrongCodeMessage } from "@/lib/credentials";
import { verifyTotpOnce } from "@/lib/totp";
import { verifyRecoveryCode } from "@/lib/recovery-codes";
import { FOUNDING_ACCOUNT_ID, totpDisableSchema } from "@/lib/schema";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

// Admin-only. Turning 2FA off requires a current authenticator code (or a
// recovery code), like changing the password requires the current one — so a
// hijacked session that lacks the device can't quietly disable the second
// factor (#198).
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const viewer = await viewerOf(request);
  // Any signed-in account, for its own (#423).
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Step-up (#366): the code below proves the device; a recent confirmation
  // proves the password too.
  const recent = await requireRecentAuth(request);
  if (!recent.ok) return recent.response;
  pruneRateLimit();
  const limited = rateLimit(clientKey(request, "2fa"), MAX_ATTEMPTS, WINDOW_MS);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
    );
  }
  const parsed = totpDisableSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  // The viewer's own second factor (#423).
  const { account } = viewer;
  if (!account.totp.enabled) {
    return NextResponse.json({ ok: true }); // already off
  }
  // An admin requires it of this account (#449). An admin can still turn it
  // off from the Users tab for a lost device, and the account sets it up
  // again at its next sign-in.
  if (account.requireTwoFactor) {
    return NextResponse.json(
      { error: "An admin requires two-factor authentication for your account, so it can't be turned off." },
      { status: 403 }
    );
  }
  const { code } = parsed.data;
  const ok =
    (await verifyTotpOnce(account.totp.secret, code)) ||
    (await verifyRecoveryCode(code, account.totp.recoveryCodes)).ok;
  if (!ok) {
    return NextResponse.json(
      { error: wrongCodeMessage(account, "That code didn't match.") },
      { status: 401 }
    );
  }
  await disableTotp(account.id);
  // Write actions need the second factor (#367): off with it, and said so.
  // The action gate (lib/services/guard.ts) reads the founding admin's, so
  // only that one going off turns them off; a member's own doesn't (#455).
  const actionsDisabled = account.id === FOUNDING_ACCOUNT_ID ? await clearAllowActions() : 0;
  notifySecurityEvent(await recordSecurityEvent("totp.disabled", eventMeta(request, account.id)));
  return NextResponse.json({ ok: true, actionsDisabled });
}
