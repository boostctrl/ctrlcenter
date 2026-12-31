// A code from someone already signed in: with an authenticator on, it alone
// confirms it's them (#915), where the password and then the code were asked
// for, and turning the authenticator off takes one too. A code works once, as
// at sign-in, and a recovery code is spent. So many wrong ones, and the session
// ends: whoever is really them signs in again, with the password too, and one
// somebody else got hold of gets no further tries at six digits.
import { NextResponse, type NextRequest } from "next/server";
import type { Viewer } from "./api-auth";
import { isSealed } from "./config-crypto";
import { verifySecondFactor, wrongCodeMessage } from "./credentials";
import { chargeSessionCode, refundSessionCode } from "./login-throttle";
import { CONFIRM_GUESSING, notifySecurityEvent } from "./security-alerts";
import { eventMeta, recordSecurityEvent } from "./security-events";
import { revokeSession } from "./sessions";

export type CodeCheck = { ok: true } | { ok: false; missing: boolean; response: NextResponse };

// What there is left before that, once it's close: with each wrong code, and
// with a wait for the client's own throttle, after which it would be forgotten.
export const lastCodes = (left: number): string | undefined =>
  left > 3 || left < 1 ? undefined : `${left === 1 ? "One more wrong code signs" : `${left} more wrong codes sign`} you out.`;

// `account` has its second factor on. The caller charges the client's own
// throttle first, and gives it back for a right code and for none (`missing`:
// the form's first step, not a guess).
export async function checkOwnCode(request: NextRequest, { account, session }: Pick<Viewer, "account" | "session">, code: unknown): Promise<CodeCheck> {
  const refuse = (error: string, status: number, { missing = false, ...body }: { missing?: boolean; signedOut?: true } = {}): CodeCheck => ({
    ok: false,
    missing,
    response: NextResponse.json({ error, totpRequired: true, ...body }, { status }),
  });
  if (typeof code !== "string" || code.trim() === "") return refuse("Enter your authentication code", 401, { missing: true });
  const signedOut = () => refuse("Too many wrong codes, so you've been signed out. Sign in again to carry on.", 401, { signedOut: true });
  const tries = chargeSessionCode(session.id);
  // Sent beside the one that ended it.
  if (!tries.allowed) return signedOut();
  if ((await verifySecondFactor(account, code)).ok) {
    refundSessionCode(session.id);
    return { ok: true };
  }
  // With the secret unreadable no app's code can match, so one is no guess.
  const unreadable = isSealed(account.totp.secret) && /^\s*\d{6}\s*$/.test(code);
  if (unreadable) refundSessionCode(session.id);
  const meta = eventMeta(request, account.id);
  await recordSecurityEvent("reauth.fail", meta);
  if (tries.remaining === 0 && !unreadable) {
    await revokeSession(session.id);
    notifySecurityEvent(await recordSecurityEvent("signin.locked", meta, CONFIRM_GUESSING));
    return signedOut();
  }
  // One seen a moment ago is refused too, and nothing on the screen said so.
  const wrong = wrongCodeMessage(account, "That code didn't match, or was used already. Enter the one your app shows next.");
  const last = unreadable ? null : lastCodes(tries.remaining);
  return refuse(last ? `${wrong} ${last}` : wrong, 401);
}
