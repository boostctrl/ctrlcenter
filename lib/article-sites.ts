import { hostOf } from "./log";
import { globalSingleton } from "./singleton";

// The sites that turn this server away when it asks for a story's page
// (#1437). Many do, for every page they have, and then each story of theirs
// would be a press that leads to nothing. So one that has is left alone for a
// while: nothing more is asked of it, its stories open there as they do
// without this, and the feed card's settings say so (GET /api/feed/health).
//
// One refusal is enough, unless the site gave an article in the last day: a
// single page of such a one may be for subscribers, so that takes two.

const AWAY_MS = 6 * 3_600_000;
const LATELY_MS = 24 * 3_600_000;
const MAX_SITES = 500;

type Site = { gaveAt: number; refusals: number; awayUntil: number };
const sites = globalSingleton("__ctrlcenterArticleSites", () => new Map<string, Site>());

function put(host: string, site: Site): void {
  // Last again, so that what's dropped is what was asked longest ago.
  sites.delete(host);
  if (sites.size >= MAX_SITES) sites.delete(sites.keys().next().value!);
  sites.set(host, site);
}

export function siteGave(address: string): void {
  put(hostOf(address), { gaveAt: Date.now(), refusals: 0, awayUntil: 0 });
}

export function siteRefused(address: string): void {
  const host = hostOf(address);
  const now = Date.now();
  const { gaveAt, refusals } = sites.get(host) ?? { gaveAt: 0, refusals: 0 };
  const enough = now - gaveAt < LATELY_MS ? 2 : 1;
  put(host, { gaveAt, refusals: refusals + 1, awayUntil: refusals + 1 >= enough ? now + AWAY_MS : 0 });
}

export const turnsAway = (address: string): boolean => (sites.get(hostOf(address))?.awayUntil ?? 0) > Date.now();

// The sites among these addresses that do, by name.
export const sitesAway = (addresses: readonly string[]): string[] => [...new Set(addresses.filter((a) => a !== "" && turnsAway(a)).map(hostOf))];

// For the tests: forget them all.
export const forgetSites = (): void => sites.clear();
