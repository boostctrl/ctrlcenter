import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { sitesAway } from "@/lib/article-sites";
import { getFeedHealth, storyAddresses } from "@/lib/feed";

// Admin-only: the last recorded fetch outcome per feed URL ("OK · 12 entries"
// / "HTTP 500"), keyed by URL. Read-only diagnostics for a feed card's
// editor — it reports what the home page's own fetches saw, so it fills in
// as those happen; the Test feed button stays the fresh probe. With each, the
// sites of its stories that turn this server away when it asks for an article
// (#1437).
export async function GET(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const health = Object.entries(getFeedHealth()).map(([url, last]) => {
    const away = sitesAway(storyAddresses(url));
    return [url, away.length > 0 ? { ...last, away } : last];
  });
  return NextResponse.json({ health: Object.fromEntries(health) });
}
