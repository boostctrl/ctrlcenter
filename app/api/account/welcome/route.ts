import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { updateAccount } from "@/lib/config";

// A new account's welcome is over (#644): finished or skipped, it isn't
// offered again. The account's own to say, never an API token's.
export async function POST(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer || viewer.token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (viewer.account.welcome) await updateAccount(viewer.account.id, { welcome: false });
  return NextResponse.json({ ok: true });
}
