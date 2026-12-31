import { NextRequest, NextResponse } from "next/server";
import { restoreSettingsPatch, settingsForAdmin } from "@/lib/config";
import { isAdminRequest, viewerOf } from "@/lib/api-auth";
import { getSettings, readConfigInternal, updateSettings } from "@/lib/config";
import { settingsInputSchema } from "@/lib/schema";
import { requireRecentAuth } from "@/lib/reauth";
import { noteChannelChanges } from "@/lib/channel-changes";
import {
  alertChannelsDivertSecurity,
  alertChannelsChangeTarget,
  alertChannelsDropSecurity,
  alertChannelsHoldSecurity,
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
  // when it would silence the Security notifications, or send them elsewhere
  // or at other hours, as a new time zone does; and (#621) when it
  // sends a saved channel's stored token somewhere new, or its messages to
  // someone new; and (#711) when it changes an outbound button's request,
  // whose address can name an env-held secret, or stops one asking first.
  // Compared as the form has them where a secret counts, so one typed again
  // asks as any does.
  const channels = patch.alerts?.channels;
  const seen = settingsForAdmin(stored);
  const buttons = parsed.data.webhooks?.buttons;
  const zone = patch.timezone !== undefined && patch.timezone !== stored.timezone;
  const asks =
    zone && alertChannelsHoldSecurity(stored.alerts.channels).length > 0
      ? "Changing the time zone, which says when security alerts are held back,"
      : channels &&
          (alertChannelsChangeTarget(channels, stored.alerts.channels) ||
            alertChannelsDropSecurity(channels, stored.alerts.channels) ||
            alertChannelsDivertSecurity(channels, stored.alerts.channels) ||
            alertChannelsRedirect(parsed.data.alerts?.channels ?? [], seen.alerts.channels))
        ? "Changing where alerts go, or whether security ones do,"
        : buttons && webhookButtonsChangeTarget(buttons, seen.webhooks.buttons)
          ? "Changing what a button sends, or whether it asks first,"
          : null;
  if (asks) {
    const recent = await requireRecentAuth(request, asks, auth);
    if (!recent.ok) return recent.response;
  }
  const settings = await updateSettings(patch);
  if (channels || zone) await noteChannelChanges(request, (await viewerOf(request, auth))?.account.id, settings, stored);
  return NextResponse.json(settingsForAdmin(settings));
}
