import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { mediaLibraries } from "@/lib/media";
import { ServiceError } from "@/lib/services/http";
import { troubleLine } from "@/lib/service-errors";
import { log, errorReason } from "@/lib/log";

export const dynamic = "force-dynamic";

// Admin-only: the libraries of a Plex or a Jellyfin that's connected, by the
// integration's id, to choose which feed the Media page (#1151). Read from
// the address and with the key it was saved with, and nothing but each one's
// id and name comes back.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = request.nextUrl.searchParams.get("integration");
  const integration = config.integrations.find((i) => i.id === id);
  if (!integration || integration.url.trim() === "") return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const libraries = await mediaLibraries(integration);
    if (!libraries) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ libraries }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (!(e instanceof ServiceError)) log.warn("media libraries error", { reason: errorReason(e) });
    return NextResponse.json({ error: troubleLine(errorReason(e)) }, { status: 502 });
  }
}
