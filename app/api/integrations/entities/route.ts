import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { homeAssistantOf, pickable, readSensors } from "@/lib/widgets/sensors";
import { isServiceConfigured } from "@/lib/services/registry";

export const dynamic = "force-dynamic";

// Admin-only: the entities of a Home Assistant that's connected, by the
// integration's id, to pick a card's from (#1233): each one's id, its name
// and what it says now. Read through the Monitor's shared reading, and
// nothing of the address or the token comes back.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const integration = homeAssistantOf(request.nextUrl.searchParams.get("integration") ?? "", config.integrations);
  if (!integration || !isServiceConfigured(integration)) return NextResponse.json({ error: "Home Assistant is off, or isn’t connected" }, { status: 404 });
  const { timezone, timeFormat, weather } = config.settings;
  const found = pickable(await readSensors(integration, config.integrations), { now: Date.now(), timeZone: timezone || "UTC", timeFormat, units: weather.units });
  if ("error" in found) return NextResponse.json(found, { status: 502 });
  return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
}
