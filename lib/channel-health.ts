// The alert channels switched on, while alerts are, with what each still needs
// and its latest deliveries (#753), from the log the Alerts page reads: for the
// Overview and an admin's Needs a look card. What's wrong with one is
// channelItem's to say (./admin-overview.ts). Server only.
import type { Settings } from "./schema";
import { channelNamer, missingFields } from "./alert-channels";
import type { OverviewFacts } from "./admin-overview";
import { deliveryLogs } from "./delivery-log";

export async function channelFacts({ enabled, channels }: Settings["alerts"]): Promise<NonNullable<OverviewFacts["channels"]>> {
  const on = enabled ? channels.filter((c) => c.enabled) : [];
  if (on.length === 0) return [];
  const logs = await deliveryLogs(on.map((c) => c.id)).catch(() => null);
  const nameOf = channelNamer(channels);
  return on.map((c) => ({ id: c.id, name: nameOf(c), missing: missingFields(c), recent: logs?.[c.id]?.recent ?? [] }));
}
