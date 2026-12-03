import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { isServiceConfigured } from "@/lib/services/registry";
import { resolveIntegration } from "@/lib/services/resolve";
import { jellyfinImage } from "@/lib/services/jellyfin";
import { ServiceError } from "@/lib/services/http";
import { log, errorReason } from "@/lib/log";

// An item's poster from Jellyfin, for its Monitor page (#545). Jellyfin's
// own address for it needs the API key, which never reaches the browser,
// and a LAN Jellyfin on plain http can't be shown on an https page: so the
// server fetches it. The admin's alone, as the page is, for an item id
// alone (never a path), and only a raster image is passed on.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const integration = config.integrations.find((i) => i.id === params.get("integration") && i.type === "jellyfin");
  if (!integration || !isServiceConfigured(integration)) {
    return NextResponse.json({ error: "Integration not configured" }, { status: 409 });
  }
  const item = params.get("item") ?? "";
  if (!/^[0-9a-f]{32}$/.test(item)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const { url, apiKey } = resolveIntegration(integration);
    const image = await jellyfinImage({ url, apiKey }, item);
    return new NextResponse(image.body, {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (!(e instanceof ServiceError)) log.warn("jellyfin image error", { reason: errorReason(e) });
    return NextResponse.json({ error: e instanceof ServiceError ? e.message : "Couldn't fetch it" }, { status: 502 });
  }
}
