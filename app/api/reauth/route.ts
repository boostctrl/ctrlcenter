import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { checkOwnCode, lastCodes } from "@/lib/confirm-code";
import { verifyCredentials } from "@/lib/credentials";
import { clientKey, pruneRateLimit, rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS, sessionCodesLeft } from "@/lib/login-throttle";
import { markReauth } from "@/lib/sessions";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { refuseWrongPassword } from "@/lib/wrong-password";
import { tooMany } from "@/lib/too-many";

// Step-up confirmation (#366): someone signed in re-proves the password, or
// with an authenticator on, its code (#915), so the sensitive routes behind
// requireRecentAuth let them through for the next while. Throttled per client
// like sign-in. A wrong password counts on the same shared budgets as there
// (#392), and wrong codes end the session, so it isn't a second place to guess
// either.

export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  // Any signed-in account, for its own (#423).
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // The viewer's own credentials (#423).
  const { account } = viewer;
  pruneRateLimit();
  const throttleKey = clientKey(request, "reauth");
  const limited = rateLimit(throttleKey, PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
  if (!limited.allowed) {
    return tooMany(limited.retryAfterSeconds, { note: account.totp.enabled ? lastCodes(sessionCodesLeft(viewer.session.id)) : undefined });
  }
  const body = await request.json().catch(() => null);
  if (account.totp.enabled) {
    // One step, not two (#915): the code alone. The session has the password
    // behind it, and what a stolen one lacks is the device.
    const checked = await checkOwnCode(request, viewer, body?.totp);
    if (!checked.ok) {
      if (checked.missing) refundRateLimit(throttleKey, { keepStrikes: true });
      return checked.response;
    }
  } else if (typeof body?.password !== "string") {
    // A code, for an authenticator turned off since on another device.
    refundRateLimit(throttleKey, { keepStrikes: true });
    return NextResponse.json({ error: "Enter your password", totpRequired: false }, { status: 401 });
  } else if (!(await verifyCredentials(account, body?.password, undefined)).ok) {
    await recordSecurityEvent("reauth.fail", eventMeta(request, account.id));
    // A wrong password here is a guess at the same password as sign-in, and
    // counts on the same budgets (#392, #423).
    const refused = await refuseWrongPassword(request, account.id);
    if (refused) return refused;
    return NextResponse.json({ error: "Invalid password", totpRequired: false }, { status: 401 });
  }
  refundRateLimit(throttleKey);
  await markReauth(viewer.session.id);
  await recordSecurityEvent("reauth.ok", eventMeta(request, account.id));
  return NextResponse.json({ ok: true });
}
