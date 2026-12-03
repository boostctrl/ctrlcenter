import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { restoreApp, restoreApps } from "@/lib/config";
import { appRestoreSchema, appsRestoreSchema } from "@/lib/schema";

// Undo for a delete (#307): restores the row with its original id and
// position. Takes one row ({ item, index }) or, after a bulk delete (#594),
// several ({ items: [{ item, index }, …] }).
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const many = appsRestoreSchema.safeParse(body);
  if (many.success) return NextResponse.json(await restoreApps(many.data.items));
  const parsed = appRestoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  return NextResponse.json(await restoreApp(parsed.data.item, parsed.data.index));
}
