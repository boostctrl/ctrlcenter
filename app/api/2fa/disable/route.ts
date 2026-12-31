import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { requireRecentAuth } from "@/lib/reauth";
import { disableTotp } from "@/lib/config";
import { checkOwnCode } from "@/lib/confirm-code";
import { clientKey, pruneRateLimit, rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS } from "@/lib/login-throttle";
import { totpDisableSchema } from "@/lib/schema";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

// Admin-only. Turning 2FA off requires a current authenticator code (or a
// recovery code), like changing the password requires the current one — so a
// hijacked session that lacks the device can't quietly disable the second
// factor (#198). Throttled and counted as the confirmation is.
export async function POST(request: NextRequest) {
  const viewer = await viewerOf(request);
  // Any signed-in account, for its own (#423).
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Step-up (#366): the code below is the confirmation, so it isn't asked for
  // twice (#915); the second time it was refused, as each works once. A token
  // has none to give, and is refused here.
  if (viewer.token) {
    const recent = await requireRecentAuth(request, "Turning two-factor off");
    if (!recent.ok) return recent.response;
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
  // Charged for a code alone, not for what's refused without one looked at.
  pruneRateLimit();
  const throttleKey = clientKey(request, "reauth");
  const limited = rateLimit(throttleKey, PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
    );
  }
  const checked = await checkOwnCode(request, viewer, parsed.data.code);
  if (!checked.ok) {
    if (checked.missing) refundRateLimit(throttleKey, { keepStrikes: true });
    return checked.response;
  }
  refundRateLimit(throttleKey);
  await disableTotp(account.id);
  // Write actions need the acting admin's own second factor (#367, #1089):
  // this account can't run them now, but the integrations keep actions on
  // for the admins who can. The founding admin's going off turned them off
  // for everyone before.
  notifySecurityEvent(await recordSecurityEvent("totp.disabled", eventMeta(request, account.id)));
  return NextResponse.json({ ok: true });
}
