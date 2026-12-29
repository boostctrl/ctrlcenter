// Typed client for the AdGuard Home API (#192). Server-side only — calls
// happen inside admin-gated routes via the monitor cache, and the credentials
// never reach the browser. AdGuard Home authenticates every /control request
// with HTTP Basic auth (the same account as its web UI); an install with no
// account set up answers without auth, so an empty username sends none.
//
// The card answers "is my DNS filtering working, and how hard": protection
// on/off, query volume and blocked share over the stats window, and the most
// blocked domains.

import {
  notTheService,
  serviceBase,
  serviceRequest,
  parseJson,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";

export type AdguardConfig = {
  url: string;
  username: string;
  password: string;
};

export type AdguardSnapshot = {
  protectionEnabled: boolean;
  // Totals over the stats window AdGuard is configured with (24h by default).
  totalQueries: number;
  blocked: number;
  // blocked / total, 0..1; 0 when there were no queries.
  blockedRatio: number;
  // Average lookup processing time in ms; null when the stats omit it.
  avgProcessingMs: number | null;
  // "last 24 hours" / "last 7 days" — the stats window, when derivable.
  windowLabel: string | null;
  // Per-unit query volume across the stats window (one value per hour/day),
  // oldest first — the series behind the face's sparkline. Empty when absent.
  series: number[];
  // Per-unit *blocked* count over the same window, aligned with `series` — the
  // second line on the detail page's trend chart. Empty when absent.
  blockedSeries: number[];
  topBlocked: { domain: string; count: number }[];
  // The most-queried domains and the busiest clients (#526).
  topQueried: { domain: string; count: number }[];
  topClients: { name: string; count: number }[];
  // Queries stopped by Safe Browsing and by parental control, apart from
  // the filter lists' `blocked`.
  safeBrowsing: number;
  parental: number;
  // The filter lists in use and their rules; null when not reported.
  filters: { lists: number; rules: number } | null;
};

export const ADGUARD_TOP_BLOCKED_CAP = 5;

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawStatus = { version?: string; protection_enabled?: boolean };
type RawStats = {
  time_units?: string;
  num_dns_queries?: number;
  num_blocked_filtering?: number;
  avg_processing_time?: number;
  // Per-unit series across the stats window (one value per hour/day).
  dns_queries?: unknown[];
  blocked_filtering?: unknown[];
  // AdGuard's shape: one { "domain.tld": count } object per entry.
  top_blocked_domains?: Record<string, unknown>[];
  top_queried_domains?: Record<string, unknown>[];
  top_clients?: Record<string, unknown>[];
  num_replaced_safebrowsing?: number;
  num_replaced_parental?: number;
};
type RawFiltering = { filters?: { enabled?: boolean; rules_count?: number }[] };

const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;

// Exported for the unit tests: fold the two raw payloads into the snapshot.
export function mapAdguardSnapshot(
  statusRaw: unknown,
  statsRaw: unknown,
  filteringRaw?: unknown
): AdguardSnapshot {
  const status = (statusRaw ?? {}) as RawStatus;
  const stats = (statsRaw ?? {}) as RawStats;

  const totalQueries = count(stats.num_dns_queries);
  const blocked = count(stats.num_blocked_filtering);

  // avg_processing_time is reported in seconds (fractions of one).
  const avgMs =
    typeof stats.avg_processing_time === "number" &&
    Number.isFinite(stats.avg_processing_time) &&
    stats.avg_processing_time > 0
      ? stats.avg_processing_time * 1000
      : null;

  const numbers = (v: unknown): number[] =>
    Array.isArray(v)
      ? v.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
      : [];
  const series = numbers(stats.dns_queries);
  const blockedSeries = numbers(stats.blocked_filtering);
  const units = series.length;
  const windowLabel =
    stats.time_units === "hours" && units > 0
      ? "last 24 hours"
      : stats.time_units === "days" && units > 0
        ? `last ${units} day${units === 1 ? "" : "s"}`
        : null;

  // AdGuard's ranked lists: one { name: count } object per entry.
  const ranked = (list: unknown): [string, number][] => {
    const out: [string, number][] = [];
    for (const entry of Array.isArray(list) ? list : []) {
      if (typeof entry !== "object" || entry === null) continue;
      const [name, hits] = Object.entries(entry)[0] ?? [];
      if (typeof name !== "string" || name === "") continue;
      out.push([name.slice(0, 120), count(hits)]);
      if (out.length >= ADGUARD_TOP_BLOCKED_CAP) break;
    }
    return out;
  };
  const topBlocked = ranked(stats.top_blocked_domains).map(([domain, n]) => ({ domain, count: n }));
  const enabled = Array.isArray((filteringRaw as RawFiltering | null)?.filters)
    ? (filteringRaw as RawFiltering).filters!.filter((f) => f?.enabled !== false)
    : null;

  return {
    protectionEnabled: status.protection_enabled === true,
    totalQueries,
    blocked,
    blockedRatio: totalQueries > 0 ? blocked / totalQueries : 0,
    avgProcessingMs: avgMs,
    windowLabel,
    series,
    blockedSeries,
    topBlocked,
    topQueried: ranked(stats.top_queried_domains).map(([domain, n]) => ({ domain, count: n })),
    topClients: ranked(stats.top_clients).map(([name, n]) => ({ name, count: n })),
    safeBrowsing: count(stats.num_replaced_safebrowsing),
    parental: count(stats.num_replaced_parental),
    filters: enabled ? { lists: enabled.length, rules: enabled.reduce((sum, f) => sum + count(f.rules_count), 0) } : null,
  };
}

function adguardHeaders(cfg: AdguardConfig): Record<string, string> {
  const user = cfg.username.trim();
  // No account configured — an open AdGuard Home install answers without auth.
  if (user === "") return {};
  const pass = cfg.password;
  return {
    Authorization:
      "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
  };
}

const LOGIN_FAILED = "Login failed — check the username and password";

async function adguardJson<T>(cfg: AdguardConfig, path: string): Promise<T> {
  const base = serviceBase(cfg.url);
  const { res, text } = await serviceRequest(`${base}${path}`, {
    headers: adguardHeaders(cfg),
  });
  // AdGuard answers 403 to bad or missing credentials; say it plainly.
  throwForStatus(res, { 401: LOGIN_FAILED, 403: LOGIN_FAILED });
  return parseJson<T>(text);
}

// The status, whose shape tells AdGuard Home from some other service that
// speaks JSON: taken for its own, that read as protection off (#1489).
async function readStatus(cfg: AdguardConfig): Promise<RawStatus> {
  const status = await adguardJson<RawStatus | null>(cfg, "/control/status");
  if (typeof status?.version !== "string" && typeof status?.protection_enabled !== "boolean") throw notTheService("AdGuard Home instance");
  return status;
}

export async function getAdguardSnapshot(
  cfg: AdguardConfig
): Promise<AdguardSnapshot> {
  const [status, stats, filtering] = await Promise.all([
    readStatus(cfg),
    adguardJson<RawStats>(cfg, "/control/stats"),
    // Best effort: the lists are a detail, not the service's health.
    adguardJson<RawFiltering>(cfg, "/control/filtering/status").catch(() => null),
  ]);
  return mapAdguardSnapshot(status, stats, filtering);
}

// Fresh reachability check for the admin's "Test connection" button. The
// status endpoint needs the credentials and names the version.
export async function probeAdguard(cfg: AdguardConfig): Promise<ProbeResult> {
  return runProbe("adguard", async () => {
    const status = await readStatus(cfg);
    const version =
      typeof status.version === "string" && status.version !== ""
        ? ` ${status.version}`
        : "";
    return `AdGuard Home${version}`;
  });
}
