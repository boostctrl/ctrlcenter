import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { verifyFlow } from "@/lib/auth";
import { notePasskeyUse, readConfigInternal } from "@/lib/config";
import { CONFIRM_COOKIE, verifyAuthentication } from "@/lib/passkeys";
import { clientKey, pruneRateLimit, rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS } from "@/lib/login-throttle";
import { markReauth } from "@/lib/sessions";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { errorReason, log } from "@/lib/log";

// Confirming it's you with a passkey (#676): the browser's answer, checked
// against the challenge this session was given, from one of this account's
// own passkeys for this host. A passkey asks for a PIN or a fingerprint, so
// it stands in for the password and the code together, as it does at sign-in.
// Throttled per client on the confirmation's own budget; a passkey that
// doesn't check out isn't a guess at the password, so the shared budgets
// (#392) aren't charged.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer || viewer.token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { account } = viewer;
  pruneRateLimit();
  const throttleKey = clientKey(request, "reauth");
  const limited = rateLimit(throttleKey, PER_CLIENT_MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
    );
  }
  const flow = await verifyFlow<{ challenge: string; account: string; session: string }>(
    request.cookies.get(CONFIRM_COOKIE)?.value,
    "passkey-confirm"
  );
  // A ceremony started by another session, or for another account, isn't
  // this one's.
  if (!flow || flow.account !== account.id || flow.session !== viewer.session.id) {
    return NextResponse.json({ error: "That took too long. Try again." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  let found;
  try {
    found = await verifyAuthentication(request, body?.response, flow.challenge, account.enabled ? [account] : []);
  } catch (e) {
    log.warn("a passkey confirmation didn't check out", { reason: errorReason(e) });
    found = null;
  }
  if (!found) {
    await recordSecurityEvent("reauth.fail", eventMeta(request, account.id));
    return NextResponse.json({ error: "That passkey isn't one of your account's." }, { status: 401 });
  }
  refundRateLimit(throttleKey);
  await notePasskeyUse(account.id, found.passkey.id, found.counter);
  await markReauth(viewer.session.id);
  await recordSecurityEvent("reauth.ok", eventMeta(request, account.id));
  const res = NextResponse.json({ ok: true });
  res.cookies.delete({ name: CONFIRM_COOKIE, path: "/api/reauth/passkey" });
  return res;
}
