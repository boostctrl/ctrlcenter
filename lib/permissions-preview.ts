import type { Config } from "./schema";
import type { PermissionsUpdate } from "./schema/permissions";
import { changeSets } from "./permissions";
import { globalSingleton } from "./singleton";

// Changes to the permission sets that aren't saved yet (#1404), held while the
// admin making them looks at the site as they'd make it (readConfigAs, the
// only reader but the route that takes them). Under that admin's session, in
// this process's memory and nowhere else: a restart, a sign-out and
// PREVIEW_MS each end them, and nothing anyone else is sent goes by them.
export const PREVIEW_MS = 30 * 60 * 1000;

type Held = { change: PermissionsUpdate; until: number };
const held = globalSingleton<Map<string, Held>>("__ctrlcenterPermissionsPreview", () => new Map());

export function holdPreview(session: string, change: PermissionsUpdate, now = Date.now()): void {
  for (const [id, { until }] of held) if (until <= now) held.delete(id);
  held.set(session, { change, until: now + PREVIEW_MS });
}

export function previewOf(session: string, now = Date.now()): PermissionsUpdate | null {
  const mine = held.get(session);
  return mine && now < mine.until ? mine.change : null;
}

export const endPreview = (session: string): void => void held.delete(session);

// The config as saving them would make it: a copy, made by what a save uses.
export function withChange(config: Config, change: PermissionsUpdate): Config {
  const as = { ...config, settings: { ...config.settings } };
  changeSets(as, change);
  return as;
}
