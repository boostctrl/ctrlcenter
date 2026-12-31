import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { findAccount, passwordConfigured } from "@/lib/accounts";
import { requireRecentAuth } from "@/lib/reauth";
import { createInvite, revokeInvites } from "@/lib/invites";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

type Params = { params: Promise<{ id: string }> };

// A one-time link for an account (#579): whoever opens it chooses that
// account's password, once, within 72 hours. An invite for an account that
// has no password yet, a reset for one that has; a new link replaces the
// account's earlier one. The link comes back once, here, for the admin to
// pass on. Admin only, and step-up: it is a way in. Not for one's own
// account, whose password is changed on the account page. The password the
// account has keeps working until the link is used.
export async function POST(request: NextRequest, { params }: Params) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (id === viewer.account.id) {
    return NextResponse.json({ error: "Change your own password under My account → Sign-in" }, { status: 400 });
  }
  const account = findAccount(config.auth, id);
  if (!account) return NextResponse.json({ error: "No such account" }, { status: 404 });
  if (!account.enabled) {
    return NextResponse.json({ error: "Enable the account first: a disabled one can't sign in" }, { status: 400 });
  }
  const recent = await requireRecentAuth(request, "Making a link to sign in with", config.auth);
  if (!recent.ok) return recent.response;
  const purpose = passwordConfigured(account) ? "reset" : "invite";
  const link = await createInvite(id, purpose, viewer.account.id);
  notifySecurityEvent(await recordSecurityEvent("invite.created", eventMeta(request, viewer.account.id), `${purpose} for ${id}`));
  return NextResponse.json({ token: link.token, purpose, expiresAt: link.record.expiresAt }, { status: 201 });
}

// Take an account's waiting link back, so it stops working.
export async function DELETE(request: NextRequest, { params }: Params) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!findAccount(config.auth, id)) return NextResponse.json({ error: "No such account" }, { status: 404 });
  await revokeInvites(id);
  return new NextResponse(null, { status: 204 });
}
