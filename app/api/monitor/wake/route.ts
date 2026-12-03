import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { sendWake } from "@/lib/wol";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { log, errorReason } from "@/lib/log";

const bodySchema = z.object({ app: z.string().min(1).max(200) });

// Wake an app's machine (#546), from the command palette: a magic packet to
// its MAC address. The admin's, like every dashboard action, with the
// site's two-factor on (#367). Nothing answers a magic packet, so this says
// only that it was sent, never that the machine woke.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!config.auth.totp.enabled) {
    return NextResponse.json({ error: "Actions need two-factor authentication to be on" }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const app = config.apps.find((a) => a.id === parsed.data.app);
  if (!app?.mac) return NextResponse.json({ error: "No such app to wake" }, { status: 404 });
  try {
    await sendWake(app.mac, app.wakeAddress);
  } catch (e) {
    log.warn("wake-on-lan failed", { app: app.name, reason: errorReason(e) });
    return NextResponse.json({ error: `Couldn't send it (${errorReason(e)})` }, { status: 502 });
  }
  log.info("wake-on-lan sent", { app: app.name });
  await recordSecurityEvent("action", eventMeta(request, viewer.account.id), `wake ${app.name}`);
  return NextResponse.json({ ok: true, said: `Sent the wake packet to ${app.name}.` });
}
