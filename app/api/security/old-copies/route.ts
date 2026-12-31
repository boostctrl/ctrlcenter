import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { deleteOldConfigCopy } from "@/lib/old-config-copies";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { notifySecurityEvent } from "@/lib/security-alerts";

// Delete an old copy of the config that still holds credentials in plaintext
// (#888), from its row on the Security checklist: only when the admin
// presses it, after confirming it's them, and only a copy the checklist
// names (never another file, never a path). Gated by the /api/security
// proxy prefix and checked again here.
const bodySchema = z.object({ file: z.string().min(1).max(100) });

export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const recent = await requireRecentAuth(request, "Deleting an old copy of your setup", config.auth);
  if (!recent.ok) return recent.response;

  const { file } = parsed.data;
  let deleted: boolean;
  try {
    deleted = await deleteOldConfigCopy(file);
  } catch {
    return NextResponse.json({ error: `Couldn't delete ${file}: the config folder didn't allow it.` }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "That copy isn't there, or holds no credential in plaintext." }, { status: 404 });
  }
  notifySecurityEvent(await recordSecurityEvent("copy.deleted", eventMeta(request, viewer.account.id), file));
  return NextResponse.json({ ok: true });
}
