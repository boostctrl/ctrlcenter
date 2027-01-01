import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { readBackup } from "@/lib/config/backup-file";
import { bringsWords, importBrings } from "@/lib/config/import-brings";
import { relyingParty } from "@/lib/passkeys";

// What importing a backup would change of who gets in and what they may do,
// for the question before it. It's sent the file's config alone, without the
// pictures, fonts and notes beside it, and nothing is changed.
export async function POST(request: NextRequest) {
  const now = await readConfigInternal();
  const viewer = await viewerOf(request, now.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const file = readBackup(await request.json().catch(() => null));
  if ("error" in file) return NextResponse.json({ error: file.error }, { status: 400 });
  return NextResponse.json({ brings: bringsWords(importBrings(file.config, now, relyingParty(request).rpId)) });
}
