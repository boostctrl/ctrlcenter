import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest, viewerOf } from "@/lib/api-auth";
import { listApps, createApp, reorderApps } from "@/lib/config";
import { appInputSchema, reorderSchema } from "@/lib/schema";

// To an API token, an app's push address is left out: the admin's pages show
// it, and a token has no use for it.
export async function GET(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const apps = await listApps();
  return NextResponse.json(viewer.token ? apps.map((a) => ({ ...a, pushToken: "" })) : apps);
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const parsed = appInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const app = await createApp(parsed.data);
  return NextResponse.json(app, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const apps = await reorderApps(parsed.data.ids);
  return NextResponse.json(apps);
}
