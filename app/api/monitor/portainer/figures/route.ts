import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/services/guard";
import { portainerFigures } from "@/lib/services/portainer";
import { readContainerFigures, wantedOf } from "@/lib/services/container-figures";

// What each running container of one Portainer environment takes (#1445), for
// its open list. Behind the same gates as that list (../containers), and asked
// for by itself so the list never waits for it.
export async function GET(request: NextRequest) {
  // Which Portainer (#300): ?integration=<id>.
  const params = request.nextUrl.searchParams;
  const integration = params.get("integration") ?? "";
  const guard = await requireAction(request, integration, "portainer");
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const endpoint = Number(params.get("endpoint"));
  if (!Number.isInteger(endpoint) || endpoint <= 0) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    return NextResponse.json({ figures: await readContainerFigures(portainerFigures(guard.cfg, integration, endpoint), wantedOf(params)) });
  } catch {
    // Its list's own reading says what's wrong.
    return NextResponse.json({ error: "Couldn’t read the containers" }, { status: 502 });
  }
}
