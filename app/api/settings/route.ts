import { NextRequest, NextResponse } from "next/server";
import { restoreSettingsPatch, settingsForAdmin } from "@/lib/config";
import { isAdminRequest, viewerOf } from "@/lib/api-auth";
import { getSettings, readConfigInternal, updateSettings } from "@/lib/config";
import { settingsInputSchema } from "@/lib/schema";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { channelNamer } from "@/lib/alert-channels";
import { notifySecurityEvent } from "@/lib/security-alerts";
import {
  alertChannelsDivertSecurity,
  alertChannelsChangeTarget,
  alertChannelsCredentialsChanged,
  alertChannelsDropSecurity,
  alertChannelsRedirect,
  webhookButtonsChangeTarget,
} from "@/lib/reauth-targets";

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const settings = await getSettings();
  // Credentials stay on the server (#382): placeholders in their place.
  return NextResponse.json(settingsForAdmin(settings));
}

export async function PUT(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const parsed = settingsInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  // A placeholder the form sent back stands for the stored credential (#382).
  const { auth, settings: stored } = await readConfigInternal();
  const patch = restoreSettingsPatch(parsed.data, stored);
  // Step-up (#378) when the save re-points an email channel's SMTP server,
  // which the password (CTRLCENTER_SMTP_PASS, when set) signs in to; (#382)
  // when it would silence the Security notifications, or send them elsewhere; and (#621) when it
  // sends a saved channel's stored token somewhere new, or its messages to
  // someone new; and (#711) when it changes an outbound button's request,
  // whose address can name an env-held secret, or stops one asking first.
  const channels = patch.alerts?.channels;
  const buttons = patch.webhooks?.buttons;
  if (
    (channels &&
      (alertChannelsChangeTarget(channels, stored.alerts.channels) ||
        alertChannelsDropSecurity(channels, stored.alerts.channels) ||
        alertChannelsDivertSecurity(channels, stored.alerts.channels) ||
        alertChannelsRedirect(channels, stored.alerts.channels))) ||
    (buttons && webhookButtonsChangeTarget(buttons, stored.webhooks.buttons))
  ) {
    const recent = await requireRecentAuth(request, auth);
    if (!recent.ok) return recent.response;
  }
  const settings = await updateSettings(patch);
  // The audit log (#768): an alert channel's address or credentials, like
  // an integration's, named.
  const changed = channels ? alertChannelsCredentialsChanged(channels, stored.alerts.channels) : [];
  if (changed.length > 0) {
    const viewer = await viewerOf(request, auth);
    const name = channelNamer(settings.alerts.channels);
    // Said on the channels as they were, so where it went before hears of it.
    notifySecurityEvent(await recordSecurityEvent("channel.changed", eventMeta(request, viewer?.account.id), changed.map(name).join(", ")), stored.alerts);
  }
  return NextResponse.json(settingsForAdmin(settings));
}
