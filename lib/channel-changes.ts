import type { NextRequest } from "next/server";
import { channelNamer } from "./alert-channels";
import { alertChannelChanges } from "./reauth-targets";
import type { Settings } from "./schema";
import { notifySecurityEvent } from "./security-alerts";
import { eventMeta, recordSecurityEvent } from "./security-events";

// A change to the alert channels, in Recent activity and on the channels that
// take Security notifications as they were before it, so where they went
// before hears of it (#768). Named, with what changed: "Phone (quiet hours)".
type Before = Pick<Settings, "alerts" | "timezone">;
export async function noteChannelChanges(request: NextRequest, account: string | undefined, now: Before, before: Before): Promise<void> {
  const changes = alertChannelChanges(now.alerts.channels, before.alerts.channels, { zone: now.timezone !== before.timezone });
  if (changes.length === 0) return;
  const [is, was] = [channelNamer(now.alerts.channels), channelNamer(before.alerts.channels)];
  const detail = changes.map(({ channel, what }) => `${what === "removed" ? was(channel) : is(channel)} (${what})`).join(", ");
  notifySecurityEvent(await recordSecurityEvent("channel.changed", eventMeta(request, account), detail), before.alerts);
}
