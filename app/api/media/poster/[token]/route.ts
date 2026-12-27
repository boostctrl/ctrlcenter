import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { FETCHED_POLICY } from "@/lib/csp";
import { canSeeMedia, fetchPoster, posterRef } from "@/lib/media";
import { ServiceError } from "@/lib/services/http";
import { log, errorReason } from "@/lib/log";
import { accessOf } from "@/lib/permissions";

export const dynamic = "force-dynamic";

// A poster on the Media page (#840), fetched by the server from the
// integration that listed it, so the media server's key stays here and its
// address never reaches the browser (the content-security policy keeps
// images to this site anyway). The token is all the browser sends: it
// stands for one image an integration feeding the page listed, and for
// nothing else. Whoever may not open the page gets the same 404 as a token
// that stands for nothing, so the route says nothing of whether the page
// is on, or of what feeds it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  const media = config.settings.media;
  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canSeeMedia(media, accessOf(config, viewer))) return notFound();
  const { token } = await params;
  const found = await posterRef(media, config.integrations, token);
  if (!found) return notFound();
  try {
    const image = await fetchPoster(token, found.feed, found.ref);
    return new NextResponse(image.body, {
      headers: {
        "Content-Type": image.type,
        // The browser's own copy only: what a member sees is theirs.
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": FETCHED_POLICY,
      },
    });
  } catch (e) {
    if (!(e instanceof ServiceError)) log.warn("media poster error", { reason: errorReason(e) });
    // What went wrong is the admin's to read on the integration's page.
    return NextResponse.json({ error: "Couldn't fetch it" }, { status: 502 });
  }
}
