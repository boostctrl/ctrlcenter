import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/services/guard";
import { CONTAINER_ID_PATTERN } from "@/lib/services/portainer";
import { dockerContainerLogs } from "@/lib/services/docker";
import { ServiceError } from "@/lib/services/http";
import { log, errorReason } from "@/lib/log";

// Read-only, capped tail of one container's logs on a Docker host (#650),
// through its socket proxy: /api/monitor/<integration>/logs?container=<id>.
// Behind the same gates as the write actions (requireAction), as
// Portainer's is: a log can hold what a container printed of its secrets.
// Only ever the log tail: no exec, attach or console.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await requireAction(request, id, "docker");
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  // The id goes into the Docker API path, so only a real one passes (#379).
  const container = request.nextUrl.searchParams.get("container") ?? "";
  if (!CONTAINER_ID_PATTERN.test(container)) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    return NextResponse.json({ logs: await dockerContainerLogs(guard.cfg, container) });
  } catch (e) {
    if (!(e instanceof ServiceError)) log.warn("docker logs error", { reason: errorReason(e) });
    const reason = e instanceof ServiceError ? e.message : "Couldn’t load logs";
    return NextResponse.json({ error: reason }, { status: 502 });
  }
}
