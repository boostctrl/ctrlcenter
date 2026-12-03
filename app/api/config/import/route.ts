import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { mergeImport, readConfigInternal } from "@/lib/config";
import { mergeOf, picksSchema } from "@/lib/import/server";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

// Bring in what the admin picked from an import's preview (#544), merged
// into the config: nothing there is replaced. Integrations and alert
// channels carry credentials and say where things go, so adding them asks
// the admin to have confirmed it's them lately, as their own pages do.
export async function POST(request: NextRequest) {
  const { auth } = await readConfigInternal();
  const viewer = await viewerOf(request, auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = picksSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const picked = mergeOf(parsed.data);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  const { merge } = picked;
  const sensitive = merge.integrations.length > 0 || merge.channels.length > 0;
  if (sensitive) {
    const recent = await requireRecentAuth(request, auth);
    if (!recent.ok) return recent.response;
  }
  const counts = await mergeImport(merge);
  if (sensitive) await recordSecurityEvent("integration.changed", eventMeta(request, viewer.account.id), "imported");
  return NextResponse.json(counts);
}
