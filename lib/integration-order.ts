// The order of the cards on Admin → Integrations (#671). Until the admin
// moves one, the cards go by their type's group (network, then storage and
// containers, then media, then downloads), each group in the order its
// services were added.
// Once they have, the order is theirs (settings.integrationOrder), and a
// service connected since joins at the end.
import { MONITOR_GROUPS, SERVICE_META, type ServiceId } from "./services/ids";

type Ordered = { id: string; type: ServiceId };

export function orderIntegrations<T extends Ordered>(list: readonly T[], order: readonly string[]): T[] {
  if (order.length === 0) return MONITOR_GROUPS.flatMap((g) => list.filter((i) => SERVICE_META[i.type].group === g));
  const rank = new Map(order.map((id, i) => [id, i]));
  const named = list.filter((i) => rank.has(i.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...named, ...list.filter((i) => !rank.has(i.id))];
}

// The order to store once the card at `from` (in `shown`, the cards as the
// page shows them) is moved to `to`: every card, so the order is the
// admin's from then on.
export function moveIntegration(shown: readonly Ordered[], from: number, to: number): string[] {
  const ids = shown.map((i) => i.id);
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  return ids;
}
