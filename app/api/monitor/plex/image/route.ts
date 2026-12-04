import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { isServiceConfigured } from "@/lib/services/registry";
import { resolveIntegration } from "@/lib/services/resolve";
import { ARTWORK_PATH, plexImage } from "@/lib/services/plex";
import { ServiceError } from "@/lib/services/http";
import { log, errorReason } from "@/lib/log";

// An item's artwork from Plex, for its Monitor page (#664), as Jellyfin's
// poster is (#545): Plex's own address for it needs the token, which never
// reaches the browser, and a LAN Plex on plain http can't be shown on an
// https page, so the server fetches it. The admin's alone, as the page is,
// for an item's artwork path alone (never another path or an address), and
// only a raster image is passed on.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const integration = config.integrations.find((i) => i.id === params.get("integration") && i.type === "plex");
  if (!integration || !isServiceConfigured(integration)) {
    return NextResponse.json({ error: "Integration not configured" }, { status: 409 });
  }
  const artwork = params.get("path") ?? "";
  if (!ARTWORK_PATH.test(artwork)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const { url, apiKey } = resolveIntegration(integration);
    const image = await plexImage({ url, apiKey }, artwork);
    return new NextResponse(image.body, {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (!(e instanceof ServiceError)) log.warn("plex image error", { reason: errorReason(e) });
    return NextResponse.json({ error: e instanceof ServiceError ? e.message : "Couldn't fetch it" }, { status: 502 });
  }
}
