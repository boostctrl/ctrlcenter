import { hostOf } from "./log";
import { globalSingleton } from "./singleton";

// The sites a story's page can't be had from (#1437). Many turn this server
// away for every page they have, or give each only to subscribers or to a
// browser that runs their scripts, and then each story of theirs would be a
// press that leads to nothing. So one that fails the same way for story after
// story is left alone for a while: nothing more is asked of it, its stories
// open there as they do without this, and the feed card's settings say so
// (GET /api/feed/health).
//
// It takes three different stories in a row, with none had in between, as a
// single one may be for subscribers; and two where the site refuses this server
// outright and has given it nothing for a day. One that says it's asked too
// often is left alone at once, for as long as it says.

const AWAY_MS = 6 * 3_600_000;
const LATELY_MS = 24 * 3_600_000;
const REST_MS = 30 * 60_000;
const MAX_SITES = 500;

export type SiteWhy = "refused" | "paywalled" | "scripts" | "slowDown";
type Site = { gaveAt: number; why: SiteWhy | null; failed: string[]; awayUntil: number };
const sites = globalSingleton("__ctrlcenterArticleSites", () => new Map<string, Site>());
const NEW: Site = { gaveAt: 0, why: null, failed: [], awayUntil: 0 };

function put(address: string, change: Partial<Site>): void {
  const host = hostOf(address);
  const site = { ...(sites.get(host) ?? NEW), ...change };
  // Last again, so that what's dropped is what was asked longest ago.
  sites.delete(host);
  if (sites.size >= MAX_SITES) sites.delete(sites.keys().next().value!);
  sites.set(host, site);
}

// An article was read. What the site said of being asked too often stands.
export function siteGave(address: string): void {
  put(address, { gaveAt: Date.now(), failed: [], ...(siteAway(address) === "slowDown" ? {} : { why: null, awayUntil: 0 }) });
}

export function siteFailed(address: string, why: Exclude<SiteWhy, "slowDown">): void {
  const now = Date.now();
  const site = sites.get(hostOf(address)) ?? NEW;
  if (siteAway(address)) return;
  const failed = [...(site.why === why ? site.failed.filter((a) => a !== address) : []), address];
  const enough = why === "refused" && now - site.gaveAt >= LATELY_MS ? 2 : 3;
  put(address, { why, failed, awayUntil: failed.length >= enough ? now + AWAY_MS : 0 });
}

export function siteAskedTooOften(address: string, forMs = 0): void {
  put(address, { why: "slowDown", failed: [], awayUntil: Date.now() + Math.min(Math.max(forMs, REST_MS), AWAY_MS) });
}

// Why nothing is asked of a page's site just now, or null.
export function siteAway(address: string): SiteWhy | null {
  const site = sites.get(hostOf(address));
  return site && site.awayUntil > Date.now() ? site.why : null;
}

// Those sites among these addresses, by name.
export const sitesAway = (addresses: readonly string[]): string[] => [...new Set(addresses.filter((a) => a !== "" && siteAway(a) !== null).map(hostOf))];

// For the tests: forget them all.
export const forgetSites = (): void => sites.clear();
