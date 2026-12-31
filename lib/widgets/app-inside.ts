import type { PublicConfig } from "../api-auth";
import { getFigureApps } from "../config";
import { loadAppFigures, wrongInside } from "./app-figures";

// How long the Status page waits for a service nothing has read lately: it's
// what someone opens when things are down, so not as long as a board.
const INSIDE_WAIT_MS = 400;

// What each app's card tells this viewer is wrong inside its service (#1231),
// by app id, for the Status page: it had an app as working that the board said
// needed a look, with no word of why. `live`: there are some to keep reading.
export async function loadInside(ids: readonly string[], { access, config: { settings } }: Pick<PublicConfig, "access"> & { config: Pick<PublicConfig["config"], "settings"> }): Promise<{ inside: Record<string, string>; live: boolean }> {
  const { apps, integrations } = await getFigureApps();
  const shown = apps.filter((a) => a.integration !== undefined && ids.includes(a.id));
  if (shown.length === 0) return { inside: {}, live: false };
  const figures = await loadAppFigures(shown, integrations, {
    access,
    now: Date.now(),
    timeZone: settings.timezone || "UTC",
    checksOn: settings.statusChecks,
    wait: INSIDE_WAIT_MS,
  });
  const inside = Object.entries(figures).flatMap(([id, f]) => {
    const words = wrongInside(f);
    return words ? [[id, words] as const] : [];
  });
  return { inside: Object.fromEntries(inside), live: Object.keys(figures).length > 0 };
}
