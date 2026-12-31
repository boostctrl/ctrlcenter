import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { mayRunActions } from "@/lib/accounts";
import { ACTIONS_NEED_TWO_FACTOR } from "@/lib/services/guard";
import { requireRecentAuth } from "@/lib/reauth";
import { runWebhookButton } from "@/lib/webhook-buttons";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { log, hostOf } from "@/lib/log";

const bodySchema = z.object({ id: z.string().min(1).max(64) });

// Run one of the admin's outbound buttons (#546), from the command palette.
// The admin's alone, like the Monitor's actions: the proxy gates the prefix,
// the route checks again, and it needs the admin's own second factor, as
// every dashboard action does (#367, #1089). One marked to ask first also takes a recent
// confirmation that it's the admin (#366).
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!mayRunActions(viewer.account, viewer.session)) {
    return NextResponse.json({ error: ACTIONS_NEED_TWO_FACTOR }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const button = config.settings.webhooks.buttons.find((b) => b.id === parsed.data.id);
  if (!button) return NextResponse.json({ error: "No such button" }, { status: 404 });
  if (button.confirm) {
    const recent = await requireRecentAuth(request, `Running ${button.name || "this button"}`);
    if (!recent.ok) return recent.response;
  }
  const result = await runWebhookButton(button);
  log.info("webhook button", { button: button.name, host: hostOf(button.url), outcome: result.ok ? "ok" : result.error });
  await recordSecurityEvent("action", eventMeta(request, viewer.account.id), `button ${button.name || button.id}`);
  return result.ok ? NextResponse.json({ ok: true, status: result.status }) : NextResponse.json({ error: result.error }, { status: 502 });
}
