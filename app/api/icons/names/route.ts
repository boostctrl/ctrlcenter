import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { iconNames } from "@/lib/icon-cache";

// Every name the icon set has, for the admin's icon picker. Admin only, as
// choosing an icon is. The server has the list from the CDN, once a day at
// most (lib/icon-cache.ts); with none to give, the picker says so.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const names = await iconNames();
  if (!names) return NextResponse.json({ error: "Couldn't get the icon list" }, { status: 502 });
  return NextResponse.json({ names: [...names.svg, ...names.png].sort() });
}
