import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { NotFoundError, readConfigInternal, removePasskey } from "@/lib/config";
import { findAccount } from "@/lib/accounts";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

type Params = { params: Promise<{ id: string; passkeyId: string }> };

// Remove another account's passkey (#577): for someone who lost the phone or
// the security key it was on, and can't sign in to remove it themselves.
// Admin only, step-up, and recorded as passkey.removed with the admin as the
// actor. One's own passkeys are removed on the account page
// (DELETE /api/passkeys/[id]).
export async function DELETE(request: NextRequest, { params }: Params) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id, passkeyId } = await params;
  if (id === viewer.account.id) {
    return NextResponse.json({ error: "Remove your own passkeys under My account → Sign-in" }, { status: 400 });
  }
  const account = findAccount(config.auth, id);
  if (!account) return NextResponse.json({ error: "No such account" }, { status: 404 });
  const passkey = account.passkeys.find((p) => p.id === passkeyId);
  if (!passkey) return NextResponse.json({ error: "No such passkey" }, { status: 404 });
  const recent = await requireRecentAuth(request, "Removing someone's passkey", config.auth);
  if (!recent.ok) return recent.response;
  try {
    await removePasskey(id, passkeyId);
  } catch (e) {
    if (e instanceof NotFoundError) return NextResponse.json({ error: "No such account" }, { status: 404 });
    throw e;
  }
  notifySecurityEvent(
    await recordSecurityEvent("passkey.removed", eventMeta(request, viewer.account.id), `${passkey.name || "a passkey"} of ${id}`)
  );
  return new NextResponse(null, { status: 204 });
}
