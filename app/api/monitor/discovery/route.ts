import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { discoverServices, readIgnored, setIgnored } from "@/lib/discovery-server";
import { errorReason, log } from "@/lib/log";

// The services found on the admin's servers (#542), for the inbox on the
// Apps page: what each TrueNAS, Portainer and Docker host lists, as services, and the
// ones ignored. Read-only towards the servers, and the admin's alone, as the
// Monitor is: what runs where is nobody else's business. Adding one goes
// through the apps' own route.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const fresh = request.nextUrl.searchParams.get("fresh") === "1";
  const [discovery, ignored] = await Promise.all([discoverServices(config, { fresh }), readIgnored()]);
  return NextResponse.json({ ...discovery, ignored: [...ignored] }, { headers: { "Cache-Control": "no-store" } });
}

const ignoreSchema = z.object({ key: z.string().min(1).max(300), ignored: z.boolean() });

// Ignore a service found, so it stops asking, or bring it back.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = ignoreSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    return NextResponse.json({ ignored: await setIgnored(parsed.data.key, parsed.data.ignored) });
  } catch (e) {
    // Not written, so not held either (#658): the list stays as it was.
    log.warn("couldn't save the ignored services", { reason: errorReason(e) });
    return NextResponse.json({ error: "Couldn't save it" }, { status: 500 });
  }
}
