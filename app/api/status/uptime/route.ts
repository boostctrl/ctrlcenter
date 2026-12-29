import { NextResponse, type NextRequest } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { monitoredApps } from "@/lib/schema";
import { readConfigInternal } from "@/lib/config";
import { loadHistory, getUptime } from "@/lib/status-history";
import { CARD_RANGE_KEYS, checkQuestion, type CardRangeKey } from "@/lib/status";

// The uptime a board's status card shows (#1227): `range` over a day (d1, as
// without one), a week (d7) or a month (d30), for each app the caller sees on
// the Status page.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get("range") as CardRangeKey | null;
  const range = asked && CARD_RANGE_KEYS.includes(asked) ? asked : "d1";
  const { config } = await readPublicConfig(request);
  const apps = config.settings.statusChecks ? monitoredApps(config.apps) : [];
  if (apps.length > 0) await loadHistory();
  // What each is checked for, which only the whole config has.
  const whole = new Map((await readConfigInternal()).apps.map((a) => [a.id, a]));
  const asks = (id: string) => {
    const app = whole.get(id);
    return app && checkQuestion(app);
  };
  return NextResponse.json(
    getUptime(apps.map((a) => a.id), range, asks),
    // By who's asking, so no shared cache may keep it (same as /api/status).
    { headers: { "cache-control": "private, no-store" } }
  );
}
