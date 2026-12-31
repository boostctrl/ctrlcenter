import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { isServiceConfigured } from "@/lib/services/registry";
import { resolveIntegration } from "@/lib/services/resolve";
import { dockerFigures } from "@/lib/services/docker";
import { readContainerFigures, wantedOf } from "@/lib/services/container-figures";

// What each running container of a Docker host takes (#1445), for the list on
// its page: /api/monitor/<integration>/figures. For whoever sees that page, an
// admin, and asked for by itself so the list never waits for it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const integration = config.integrations.find((i) => i.id === id && i.type === "docker");
  if (!integration || !isServiceConfigured(integration)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const host = dockerFigures(resolveIntegration(integration), id);
    return NextResponse.json({ figures: await readContainerFigures(host, wantedOf(request.nextUrl.searchParams)) });
  } catch {
    // The page's own reading of the list says what's wrong, and logs it.
    return NextResponse.json({ error: "Couldn’t read the containers" }, { status: 502 });
  }
}
