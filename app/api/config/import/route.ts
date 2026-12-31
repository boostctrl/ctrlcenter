import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { ImportRoomError, mergeImport, readConfigInternal } from "@/lib/config";
import { forgetImportedIcons, mergeOf, picksSchema, storeImportedIcons } from "@/lib/import/server";
import { noteChannelChanges } from "@/lib/channel-changes";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { MAX_BUNDLED_ICONS } from "@/lib/uploads";

// Bring in what the admin picked from an import's preview (#544), merged
// into the config: nothing there is replaced. Integrations and alert
// channels carry credentials and say where things go, so adding them asks
// the admin to have confirmed it's them lately, as their own pages do.
export async function POST(request: NextRequest) {
  const { auth, settings: before } = await readConfigInternal();
  const viewer = await viewerOf(request, auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = picksSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  const picked = mergeOf(parsed.data);
  if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: 400 });
  const { merge } = picked;
  const sensitive = merge.integrations.length > 0 || merge.channels.length > 0;
  if (sensitive) {
    const recent = await requireRecentAuth(request, "Adding integrations or alert channels", auth);
    if (!recent.ok) return recent.response;
  }
  // Icons that came with the files (#756), stored before the merge so the
  // items point at them, and removed again when it doesn't go through.
  const icons = await storeImportedIcons(merge, parsed.data.icons);
  let counts;
  try {
    counts = await mergeImport(merge);
  } catch (e) {
    await forgetImportedIcons(icons.names);
    if (e instanceof ImportRoomError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  if (merge.integrations.length > 0) await recordSecurityEvent("integration.changed", eventMeta(request, viewer.account.id), "imported");
  if (merge.channels.length > 0) await noteChannelChanges(request, viewer.account.id, (await readConfigInternal()).settings, before);
  if (icons.left > 0) {
    counts.iconNote = `${icons.left === 1 ? "One icon" : `${icons.left} icons`} didn't come in: the icon library keeps ${MAX_BUNDLED_ICONS.toLocaleString("en-US")}, so a backup can restore it. Delete some from Your icons, in any icon picker, then pick icons for those items.`;
  }
  return NextResponse.json(counts);
}
