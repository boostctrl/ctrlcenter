// Integrations (#300): the admin edits the whole list at once.
import { SECRET_PLACEHOLDER, integrationSchema, type Integration, type KeyMarks, type MarkedIntegration } from "../schema";
import { INTEGRATION_FIELDS, whoChanged } from "../item-merge";
import { ItemChangedError } from "./items";
import { markKnown } from "./key-marks";
import { keepIntegrationRefs } from "./media-feeds";
import { integrationsForAdmin } from "./redact";
import { NotFoundError, mutate } from "./store";
import { tilesOfAny } from "../board-widgets";
import { withoutWidgets } from "../layout";

export { keepIntegrationRefs };

// What of `sent` goes into the one stored (#1529): the fields it changed from
// `was`, as the admin's page had it. One changed elsewhere since stays, and one
// changed in both to different values is refused. A credential counts as changed
// here once one was typed, and there by its mark, if it's one of this run's.
export function integrationTakenIn(sent: Integration, was: Record<string, unknown>, stored: readonly Integration[]): Integration {
  const now = stored.find((i) => i.id === sent.id);
  if (!now) throw new NotFoundError("Integration not found");
  const [seen] = integrationsForAdmin([now]);
  const parsed = integrationSchema.safeParse({ type: now.type, ...was, id: now.id });
  const sentMarks = (typeof was.marks === "object" && was.marks !== null ? was.marks : {}) as Record<string, unknown>;
  const mark = (k: keyof KeyMarks) => (markKnown(sentMarks[k]) ? sentMarks[k] : seen.marks?.[k]);
  const had: MarkedIntegration = {
    ...(parsed.success ? parsed.data : seen),
    marks: { password: mark("password"), apiKey: mark("apiKey"), webhook: mark("webhook") },
  };
  // A type's webhook from before moves to its first integration by itself, and
  // the page shows it there already (lib/config-migrate-webhooks.ts).
  if (!had.webhook && sent.webhook?.token === SECRET_PLACEHOLDER) had.webhook = seen.webhook;
  const { here, both } = whoChanged(INTEGRATION_FIELDS, had, { ...sent, marks: had.marks }, seen);
  if (both.length > 0) throw new ItemChangedError(both, seen);
  const keys = INTEGRATION_FIELDS.filter((f) => here.includes(f.id)).flatMap((f) => f.keys as (keyof Integration)[]);
  return { ...now, ...(Object.fromEntries(keys.map((k) => [k, sent[k]])) as Partial<Integration>) };
}

export async function replaceIntegrations(integrations: Integration[]): Promise<void> {
  await changeIntegrations(() => integrations);
}

// What's stored made into another list, under the lock it's written under, and
// both. `change` throws to write nothing.
export async function changeIntegrations(change: (stored: Integration[]) => Integration[]): Promise<{ stored: Integration[]; integrations: Integration[] }> {
  return mutate((config) => {
    const stored = config.integrations;
    const integrations = change(stored);
    // A disconnected one's tiles go with it, off every board (#1138): they
    // stayed as cards with no name, that drew nothing.
    const there = new Set(integrations.map((i) => i.id));
    const gone = new Set(config.integrations.filter((i) => !there.has(i.id)).map((i) => i.id));
    const tiles = tilesOfAny(config.widgets, gone);
    if (tiles.size > 0) {
      config.widgets = config.widgets.filter((w) => !tiles.has(w.id));
      config.boards = config.boards.map((b) => ({ ...b, layout: withoutWidgets(b.layout, tiles) }));
    }
    config.integrations = integrations;
    keepIntegrationRefs(config);
    return { stored, integrations };
  });
}
