import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/services/guard";
import { getSeerrChoices } from "@/lib/services/seerr";
import { ServiceError } from "@/lib/services/http";
import { log, errorReason } from "@/lib/log";

// What a waiting Seerr request can be approved to (#985): the servers of its
// kind, and one's quality profiles. Read when an admin opens the choice, not
// with the page, as Seerr asks the Radarr or Sonarr itself for them. Behind
// the same gates as approving (requireAction): nobody else is told of them.
const whole = (v: string | null) => (v !== null && /^\d{1,9}$/.test(v) ? Number(v) : null);

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const guard = await requireAction(request, query.get("integration") ?? "", "seerr");
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const id = whole(query.get("request"));
  const server = whole(query.get("server"));
  if (id === null || (query.has("server") && server === null)) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getSeerrChoices(guard.cfg, id, server ?? undefined));
  } catch (e) {
    if (!(e instanceof ServiceError)) {
      log.warn("seerr choices error", { reason: errorReason(e) });
    }
    const reason = e instanceof ServiceError ? e.message : "Couldn’t read its servers";
    return NextResponse.json({ error: reason }, { status: 502 });
  }
}
