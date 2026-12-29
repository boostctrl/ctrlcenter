// Kept apart from the config edits that use it, so the store's own read can
// apply it too without importing them.
import { RESPONSE_FIGURE, type Config } from "../schema";

// What names an integration by its id, kept to those still there: the
// Media page's feeds (#840), the cards' order (#1138), and an app's own
// (#1231).
//
// The Media page's feeds (#840) that are still there. An id names the
// integration the admin chose; once that one is gone, a new one can be
// given the same id (a second Plex is `plex` again once the first is
// removed), and it mustn't start feeding a page others see unchosen. So a
// removed integration leaves the list at once, before anything can take
// its id. It runs on every write and on every read (lib/config/store.ts),
// so an id that names nothing is never stored or used: an admin tab opened
// before the removal can't send it back.
export function keepIntegrationRefs(config: Pick<Config, "settings" | "integrations"> & { apps?: Config["apps"] }): void {
  const there = new Set(config.integrations.map((i) => i.id));
  const media = config.settings.media;
  if (media.integrations.some((id) => !there.has(id)) || media.leaveOut.some((l) => !there.has(l.integration))) {
    config.settings.media = { ...media, integrations: media.integrations.filter((id) => there.has(id)), leaveOut: media.leaveOut.filter((l) => there.has(l.integration)) };
  }
  // The cards' order on Admin → Integrations (#671) the same way (#1138): a
  // disconnected one's id stayed in config.yaml, and a new one given it
  // would take the old one's place rather than join at the end.
  const order = config.settings.integrationOrder;
  if (order.some((id) => !there.has(id))) {
    config.settings.integrationOrder = order.filter((id) => there.has(id));
  }
  // An app's (#1231), with the figures that were its own: a new integration
  // given the id would show its counts on a card nobody chose them for. The
  // time the app's check took is the app's, and stays.
  if (config.apps?.some((a) => a.integration !== undefined && !there.has(a.integration))) {
    config.apps = config.apps.map((a) => (a.integration === undefined || there.has(a.integration) ? a : withoutIntegration(a)));
  }
}

export function withoutIntegration<T extends { integration?: string; figures?: string[]; figuresFor?: string }>(app: T): T {
  const left = { ...app };
  delete left.integration;
  if (left.figures?.includes(RESPONSE_FIGURE)) return { ...left, figures: [RESPONSE_FIGURE] };
  delete left.figures;
  delete left.figuresFor;
  return left;
}
