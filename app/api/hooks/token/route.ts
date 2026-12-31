import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { requireRecentAuth } from "@/lib/reauth";
import { WEBHOOK_SERVICES, webhookServiceOf, type WebhookService } from "@/lib/schema";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { integrationLabels } from "@/lib/services/ids";

// An inbound-webhook token, for the admin to paste into Sonarr, Radarr or
// Seerr (#382): an integration's own (`?integration=<id>`, #801), or the one
// a type had before that (`?service=sonarr`), while it hasn't moved to an
// integration. The settings the forms hold carry a placeholder instead;
// reading the token itself takes a recent confirmation, and lands in the
// audit log, like an export with secrets.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = request.nextUrl.searchParams.get("integration");
  const service = request.nextUrl.searchParams.get("service") ?? "";
  let token: string;
  let what: string;
  if (id !== null) {
    const integration = config.integrations.find((i) => i.id === id && webhookServiceOf(i) !== null);
    if (!integration) {
      return NextResponse.json({ error: "Unknown integration" }, { status: 400 });
    }
    token = integration.webhook?.token ?? "";
    what = integrationLabels(config.integrations)[integration.id];
  } else if ((WEBHOOK_SERVICES as readonly string[]).includes(service)) {
    token = config.settings.webhooks[service as WebhookService].token;
    what = service;
  } else {
    return NextResponse.json({ error: "Unknown service" }, { status: 400 });
  }
  const recent = await requireRecentAuth(request, "Seeing a webhook's address", config.auth);
  if (!recent.ok) return recent.response;
  await recordSecurityEvent("secret.revealed", eventMeta(request, viewer.account.id), `${what} webhook token`);
  return NextResponse.json({ token });
}
