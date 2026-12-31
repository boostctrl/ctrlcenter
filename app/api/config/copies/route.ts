import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { listConfigCopies } from "@/lib/config";

// The dated copies of config.yaml (#1413), for Admin → Backup: when each was
// kept and before what, and whether it can be gone back to. An admin's alone,
// and nothing a token reads (lib/token-routes.ts).
export async function GET(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ copies: await listConfigCopies() }, { headers: { "Cache-Control": "no-store" } });
}
