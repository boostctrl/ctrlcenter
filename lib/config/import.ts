// An import's picks merged into the config (#544), in one write: apps and
// bookmarks join the end of their lists, in the groups they name (made when
// new), and integrations and alert channels join theirs. Nothing there is
// replaced. The items come validated as the admin's own forms' would be.
import { randomUUID } from "node:crypto";
import {
  MAX_INTEGRATIONS,
  alertChannelSchema,
  integrationSchema,
  type AlertChannel,
  type AppItem,
  type BookmarkItem,
  type Integration,
} from "../schema";
import { newPushToken } from "../push";
import { mutate } from "./store";
import { resolveGroupName } from "./groups";
import type { AppInput, BookmarkInput } from "./items";

export type ImportMerge = {
  apps: AppInput[];
  bookmarks: BookmarkInput[];
  integrations: Omit<Integration, "id">[];
  channels: Omit<AlertChannel, "id">[];
};

export type ImportCounts = { apps: number; bookmarks: number; integrations: number; channels: number };

// A new integration's id: its type's while that's free, else the type and a
// short suffix, as the Integrations page names one.
function integrationId(type: string, taken: Set<string>): string {
  if (!taken.has(type)) return type;
  let id: string;
  do id = `${type}-${randomUUID().slice(0, 6)}`;
  while (taken.has(id));
  return id;
}

export async function mergeImport(picks: ImportMerge): Promise<ImportCounts> {
  return mutate((config) => {
    for (const { groupName, ...rest } of picks.apps) {
      const item = { ...rest, group: resolveGroupName(config, groupName), id: randomUUID(), pushToken: "" } as AppItem;
      config.apps.push(item.checkType === "push" ? { ...item, pushToken: newPushToken() } : item);
    }
    for (const { groupName, ...rest } of picks.bookmarks) {
      config.bookmarks.push({ ...rest, group: resolveGroupName(config, groupName), id: randomUUID() } as BookmarkItem);
    }
    const taken = new Set(config.integrations.map((i) => i.id));
    const room = Math.max(0, MAX_INTEGRATIONS - config.integrations.length);
    const integrations = picks.integrations.slice(0, room);
    for (const i of integrations) {
      const id = integrationId(i.type, taken);
      taken.add(id);
      config.integrations.push(integrationSchema.parse({ ...i, id }));
    }
    for (const c of picks.channels) {
      config.settings.alerts.channels.push(alertChannelSchema.parse({ ...c, id: randomUUID() }));
    }
    return {
      apps: picks.apps.length,
      bookmarks: picks.bookmarks.length,
      integrations: integrations.length,
      channels: picks.channels.length,
    };
  });
}
