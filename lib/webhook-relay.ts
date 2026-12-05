// Delivery of a merged webhook digest (#346, #351): the callback the hook
// route opens a group with, and the one a group read back from the spool at
// startup gets (instrumentation-node.ts). The config is read afresh when
// the group goes out — a channel added or edited while the burst was
// pending is honoured, one removed meanwhile isn't sent to, and a
// report-option toggle (#347) flipped meanwhile applies — which is why this
// lives apart from lib/webhook-digest.ts, which knows nothing of channels
// or config.
import { readConfigInternal } from "./config";
import { MEMBER_CHANNEL_PREFIX, anyChannelReady, sendNotification, sendToChannel } from "./alerts";
import { memberEmailChannel } from "./member-email";
import { reportOptions, type WebhookNotification } from "./webhooks";
import { log } from "./log";

export async function relayDigest(merged: WebhookNotification): Promise<void> {
  const { settings } = await readConfigInternal();
  // The service whose event opened the group; a digest spanning services
  // (#359) names the first.
  const service = merged.report?.service ?? "webhooks";
  if (!anyChannelReady(settings.alerts)) {
    log.info("webhook digest dropped: no alert channel configured", { service });
    return;
  }
  await sendNotification(settings.alerts, merged, {
    at: Date.now(),
    timeZone: settings.timezone,
    siteTitle: settings.title,
    options: reportOptions(settings.webhooks),
  });
}

// Delivery of what a channel held through its quiet hours (#541): the
// summary, to that channel alone, when its window ends — and for a group
// read back from the spool at startup. The config is read afresh here too,
// so a channel removed or switched off during the night gets nothing, and
// a single relayed event that waited takes the report options of the
// morning. The summary of several takes none: its rows are all it says, so
// the Facts table switch doesn't empty it.
export async function relayHeld(summary: WebhookNotification, channelId: string): Promise<void> {
  const { settings } = await readConfigInternal();
  // A member's email (#635) is in no list: found by its account, while
  // their email is still on, in their own zone.
  const member = channelId.startsWith(MEMBER_CHANNEL_PREFIX)
    ? await memberEmailChannel(settings, channelId.slice(MEMBER_CHANNEL_PREFIX.length))
    : null;
  await sendToChannel(
    settings.alerts,
    channelId,
    summary,
    {
      at: Date.now(),
      timeZone: member?.timeZone || settings.timezone,
      siteTitle: settings.title,
      ...(summary.report ? { options: reportOptions(settings.webhooks) } : {}),
    },
    member ? [member] : []
  );
}
