import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { guessIcon } from "@/lib/discovery";
import { iconSetIndex } from "@/lib/discovery-server";

// Admin-only: the icon set's icon for each app name asked about
// (?name=Jellyfin&name=Plex), matched as discovery and the importers match
// theirs. Setup's pasted apps start with them (#685). A name the set has no
// icon for is left out, and so is every name while the set can't be read.
export async function GET(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const names = [...new Set(request.nextUrl.searchParams.getAll("name").map((n) => n.trim()))]
    .filter((n) => n && n.length <= 100)
    .slice(0, 50);
  const index = await iconSetIndex();
  const icons: Record<string, string> = {};
  for (const name of names) {
    const hit = guessIcon([name], index);
    if (hit) icons[name] = hit;
  }
  return NextResponse.json({ icons });
}
