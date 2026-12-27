// A wrong password from someone already signed in (#366, #392): the step-up
// confirmation and the password change check the same password as sign-in, so
// a guess there counts as one there does, on the account's own budget (#423)
// and on the shared one, and the account's running out is announced once, as
// what it is: whoever is guessing is already signed in as it.
// Sign-in's own is in its route, where the account may not exist.
import { NextResponse, type NextRequest } from "next/server";
import { chargeWrongPassword, chargeWrongPasswordFor } from "./login-throttle";
import { SESSION_GUESSING, notifySecurityEvent } from "./security-alerts";
import { eventMeta, recordSecurityEvent } from "./security-events";

// Charges it; the 429 to answer with once a budget is spent, else null.
export async function refuseWrongPassword(request: NextRequest, account: string): Promise<NextResponse | null> {
  const own = chargeWrongPasswordFor(account);
  if (own.allowed && own.remaining === 0) {
    notifySecurityEvent(await recordSecurityEvent("signin.locked", eventMeta(request, account), SESSION_GUESSING));
  }
  const spent = own.allowed ? chargeWrongPassword() : own;
  if (spent.allowed) return null;
  return NextResponse.json(
    { error: "Too many attempts. Try again later." },
    { status: 429, headers: { "Retry-After": String(spent.retryAfterSeconds) } }
  );
}
