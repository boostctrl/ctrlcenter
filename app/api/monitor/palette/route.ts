import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { paletteActions } from "@/lib/palette";

// The actions the command palette offers (#546): what the integrations with
// actions on hold right now. Admin-only twice over, like the rest of
// /api/monitor: the proxy gates the prefix, and the route checks again.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  if (!(await isAdminRequest(request, config.auth))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ actions: await paletteActions(config) });
}
