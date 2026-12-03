import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { filesSchema, previewImport } from "@/lib/import/server";

// What an import would bring in (#544): another dashboard's or monitor's
// files read, recognised and shown, with nothing saved. The admin's alone.
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = filesSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  }
  return NextResponse.json(await previewImport(parsed.data.files), { headers: { "Cache-Control": "no-store" } });
}
