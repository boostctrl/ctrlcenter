// An import's picks merged into the config (#544), in one write: apps and
// bookmarks join the end of their lists, in the groups they name (made when
// new), and integrations and alert channels join theirs. Nothing there is
// replaced. The items come validated as the admin's own forms' would be.
import { randomUUID } from "node:crypto";
import {
  MAX_GROUPS,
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

// An import that won't fit, and what to do about it (#657). Nothing is
// written.
export class ImportRoomError extends Error {}

export async function mergeImport(picks: ImportMerge): Promise<ImportCounts> {
  return mutate((config) => {
    // Refused whole rather than cut short: the preview said what fits,
    // and the admin's picks are what they meant to add.
    const room = MAX_INTEGRATIONS - config.integrations.length;
    if (picks.integrations.length > room) {
      throw new ImportRoomError(
        room > 0
          ? `Only ${room} more integration${room === 1 ? "" : "s"} fit: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick ${picks.integrations.length - room}.`
          : `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them: unpick the integrations.`
      );
    }
    const key = (g: string) => g.trim().toLowerCase();
    const there = new Set(config.groups.map((g) => key(g.name)));
    const added = new Set([...picks.apps, ...picks.bookmarks].map((i) => key(i.groupName)).filter((g) => g && !there.has(g)));
    if (config.groups.length + added.size > MAX_GROUPS) {
      throw new ImportRoomError(`That would make more than the ${MAX_GROUPS} groups CtrlCenter keeps: read the files again to fit them.`);
    }
    for (const { groupName, ...rest } of picks.apps) {
      const item = { ...rest, group: resolveGroupName(config, groupName), id: randomUUID(), pushToken: "" } as AppItem;
      config.apps.push(item.checkType === "push" ? { ...item, pushToken: newPushToken() } : item);
    }
    for (const { groupName, ...rest } of picks.bookmarks) {
      config.bookmarks.push({ ...rest, group: resolveGroupName(config, groupName), id: randomUUID() } as BookmarkItem);
    }
    const taken = new Set(config.integrations.map((i) => i.id));
    for (const i of picks.integrations) {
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
      integrations: picks.integrations.length,
      channels: picks.channels.length,
    };
  });
}
