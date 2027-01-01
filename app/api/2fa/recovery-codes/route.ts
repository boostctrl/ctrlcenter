import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { FRESH_AUTH_MS, requireRecentAuth } from "@/lib/reauth";
import { replaceRecoveryCodes, TotpStateError } from "@/lib/config";
import { generateRecoveryCodes } from "@/lib/totp";
import { hashRecoveryCodes } from "@/lib/recovery-codes";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

const NO_CODES = "Two-factor authentication is off, so there are no recovery codes to replace.";

// New recovery codes in place of the account's own (#915), for one who never
// saved them or has used most: before, only turning the factor off and on
// again gave new ones, and with it a new key for the authenticator. The old
// ones stop working. Returned once, stored only as hashes, as /activate's.
//
// The codes get past the second factor, so making them takes having it just
// now: a confirmation of the last minute, by a code, a passkey or a provider
// that asked for a second factor, not the ten minutes' grace a sign-in gives
// other changes. A session alone, stolen, can't
// make itself a way back in.
export async function POST(request: NextRequest) {
  const viewer = await viewerOf(request);
  // Any signed-in account, for its own (#423).
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { account } = viewer;
  if (!account.totp.enabled) {
    return NextResponse.json({ error: NO_CODES }, { status: 409 });
  }
  const recent = await requireRecentAuth(request, "Making new recovery codes", undefined, Date.now(), FRESH_AUTH_MS);
  if (!recent.ok) return recent.response;
  const recoveryCodes = generateRecoveryCodes(10);
  try {
    await replaceRecoveryCodes(account.id, await hashRecoveryCodes(recoveryCodes));
  } catch (e) {
    // The same check as above, made inside the write queue.
    if (e instanceof TotpStateError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  notifySecurityEvent(await recordSecurityEvent("totp.codes", eventMeta(request, account.id)));
  return NextResponse.json({ ok: true, recoveryCodes });
}
