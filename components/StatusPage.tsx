"use client";

import { useCallback, useState } from "react";
import { SiteLink } from "./SiteHref";
import Icon from "./Icon";
import StatusAnnouncements from "./StatusAnnouncements";
import { ChipGroup } from "./ChipGroup";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { useNow } from "./useNow";
import {
  StatusTimeline,
  StateDot,
  host,
  relativeTime,
  downDuration,
  instantLabel,
} from "./StatusTimeline";
import {
  isOutage,  summarize,
  statusMessage,
  formatSince,
  STATUS_RANGES,
  STATUS_RANGE_MS,
  type StatusRangeKey,
  type AppStatus,
  type StatusResponse,
  type AppHistory,
  type StatusHistory,
  type UptimeWindows,
  type LatencyWindows,
  inPlainWords,
  WAITING_WORDS,
} from "@/lib/status";
import type { StatusAnnouncement } from "@/lib/schema";
import { activeIncidents } from "@/lib/status-announcements";

export type StatusAppMeta = {
  id: string;
  name: string;
  icon: string;
  subtitle: string;
  url: string;
  // Its group's name, which a phone's list is grouped by (#645).
  group?: string;
};

const POLL_MS = 30_000;

export default function StatusPage({
  apps,
  defaultRange,
  announcements,
  groups = [],
  isAdmin = false,
}: {
  apps: StatusAppMeta[];
  defaultRange: StatusRangeKey;
  announcements: StatusAnnouncement[];
  // The site's groups by name, in order, for a phone's list (#645).
  groups?: string[];
  // An admin reads each check's code and reason; everyone else plain words
  // (#803).
  isAdmin?: boolean;
}) {
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());
  const [history, setHistory] = useState<Map<string, AppHistory>>(new Map());
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<StatusRangeKey>(defaultRange);
  // Render timeline times in the visitor's effective time zone, like the rest of
  // the app (the header clock, greeting), rather than UTC, and name it where
  // it isn't the site's (#747).
  const { timezone, zoneTag } = useLocalePrefs();

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    try {
      const [statusRes, historyRes] = await Promise.all([
        fetch("/api/status", { cache: "no-store", signal }),
        // Pass the effective time zone so the daily timeline is bucketed by the
        // visitor's calendar day, not UTC.
        fetch(`/api/status/history?tz=${encodeURIComponent(timezone)}`, {
          cache: "no-store",
          signal,
        }),
      ]);
      if (statusRes.ok) {
        const data: StatusResponse = await statusRes.json();
        setStatuses(new Map(data.results.map((d) => [d.id, d])));
        setCheckedAt(data.checkedAt);
      }
      if (historyRes.ok) {
        const h: StatusHistory = await historyRes.json();
        setHistory(new Map(h.apps.map((a) => [a.id, a])));
      }
    } catch {
      // Leave the previous results in place on a network hiccup.
    } finally {
      // A superseded run leaves the flag to the run that replaced it.
      if (!signal.aborted) setLoading(false);
    }
  }, [timezone]);

  // Polls every 30s while the tab is visible; reloads at once on a time-zone
  // change.
  const refresh = usePolling(load, POLL_MS);
  // Ticks the "checked Xs ago" read between polls; never behind the last check.
  const now = Math.max(useNow(10_000), checkedAt ?? 0);

  const { total, allUp } = summarize(
    apps.flatMap((a) => {
      const s = statuses.get(a.id);
      return s ? [s] : [];
    })
  );
  const downNames = apps
    .filter((a) => {
      const s = statuses.get(a.id);
      return s && isOutage(s);
    })
    .map((a) => a.name);
  const maintenanceNames = apps.filter((a) => statuses.get(a.id)?.maintenance).map((a) => a.name);
  // An incident in force is the headline while nothing shown is down (#767).
  const incidents = activeIncidents(announcements, now);
  const polled = checkedAt !== null && total > 0;
  const fmtPct = (u: number | null) => (u == null ? "—" : `${u.toFixed(1)}%`);
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)!.label;
  // The selected range's window length, used to judge whether an app's history
  // reaches back far enough to actually back its uptime % (see coverageSince
  // per app below). Same source as the toggle, so the two never disagree.
  const windowMs = STATUS_RANGE_MS[range];

  return (
    <div className="space-y-4">
      {/* Summary banner */}
      <div className="glass-card flex items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <span
            // Round however the message wraps on a narrow phone (#645).
            className={`h-3 w-3 shrink-0 rounded-full ${
              !polled
                ? "bg-fg/25"
                : !allUp
                  ? "bg-status-down"
                  : incidents.length
                    ? "bg-status-warning-mark"
                    : maintenanceNames.length
                    ? "bg-status-info"
                    : "bg-status-up"
            }`}
            aria-hidden
          />
          <div>
            <p className="font-semibold text-ink-90">
              {statusMessage(downNames, total, maintenanceNames, incidents)}
            </p>
            {checkedAt !== null && (
              <p className="text-xs text-ink-40">
                Updated {relativeTime(checkedAt, now)}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="min-h-11 shrink-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-1.5 text-xs text-ink-70 transition-colors hover:bg-fg/10 disabled:opacity-50 md:min-h-0"
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {/* Maintenance/upcoming-change notices sit between the summary and the
          rows (the Statuspage pattern, per #118): a planned red patch on a
          timeline below has its story directly above it. */}
      <StatusAnnouncements announcements={announcements} />

      {/* Per-app rows */}
      {apps.length === 0 ? (
        <p className="text-ink-40">No applications to monitor yet.</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-ink-40">Uptime over {rangeLabel}</span>
            <ChipGroup
              label="Uptime range"
              size="xs"
              options={STATUS_RANGES.map((r) => ({
                value: r.key,
                label: r.label,
              }))}
              value={range}
              onChange={setRange}
            />
          </div>

          {/* A phone's list (#645): a row an app, by group. */}
          <PhoneList apps={apps} order={groups} statuses={statuses} loaded={checkedAt !== null} history={history} range={range} isAdmin={isAdmin} />

          {/* From sm up the cards, by the same groups as a phone's list
              (#782), each under its name. */}
          <div className="space-y-6 max-sm:hidden">
            {groupApps(apps, groups).map((g) => (
              <section key={g.name} aria-label={g.name || undefined} className="space-y-3">
                {g.name && <h2 className="px-1 text-xs font-bold tracking-[0.16em] text-ink-70 uppercase">{g.name}</h2>}
                {g.apps.map((app) => {
                  const s = statuses.get(app.id);
                  const h = history.get(app.id);
                  const uptime = h ? h.uptime[range as keyof UptimeWindows] : null;
                  // The selected range's average latency, keyed exactly like uptime
                  // (the range keys are a subset of the window keys). Null when the
                  // range recorded no up-check latency — we render nothing then.
                  const latency = h ? h.latency[range as keyof LatencyWindows] : null;
                  const series = h?.series[range] ?? [];
                  // How far back this app's data reaches, but only when it's
                  // materially short of the selected window — the data misses more
                  // than 5% of the window's head, so the uptime % covers less range
                  // than the toggle claims (an app watched five minutes reads
                  // "100.0%" over 90d). Null when there's no data at all (since is
                  // null; the % already renders "—") or when coverage is ≥95% of the
                  // window, so a nearly-full window isn't cluttered with the note.
                  const coverageSince =
                    h && h.since != null && h.since - (now - windowMs) > windowMs * 0.05
                      ? h.since
                      : null;
                  // The current outage's start as the poller recorded it, but only
                  // when the live check also says down. The live dot/detail come
                  // from the on-demand /api/status check while downSince comes from
                  // the background poller, so for a poll or two they can disagree
                  // (the live check flips first). When the poller hasn't recorded
                  // this outage yet (downSince null) we keep the plain wording rather
                  // than fabricate a duration. `now` ticks, so the duration updates.
                  const outageStart =
                    s && isOutage(s) && h?.downSince != null ? h.downSince : null;
                  const dur = outageStart != null ? downDuration(outageStart, now) : null;
                  // The row's figures, used in two places: the fixed-width right
                  // column from sm up, and the second row below sm. Deliberately
                  // lean (#174): the HTTP status, live latency, and
                  // "Unreachable"/"Checking…" wording that used to render here now
                  // live only on the service's detail page (#150) — the list is
                  // for the glance, the detail page for the diagnosis. The StateDot
                  // already tells up from down at a glance; the one extra thing an
                  // outage shows here is how long it's been going.
                  const figures = (
                    <>
                      {/* Uptime % and its range-average latency (#137): the %
                          anchors it in semibold, the latency trails muted. From
                          lg up they share a line, the latency in a fixed width
                          so every row's % lines up (#917: "· avg 89 ms" moved
                          it by its width); below, the latency takes a line of
                          its own under the %, both right-aligned. Latency
                          renders only when the range has a sample, so a range
                          with no latency data shows nothing (not a dash). */}
                      <p className="flex flex-col items-end tabular-nums lg:flex-row lg:items-baseline lg:justify-end lg:gap-x-1">
                        <span className="font-semibold">{fmtPct(uptime)}</span>
                        {latency ? (
                          <span className="text-xs whitespace-nowrap text-ink-45 lg:w-[5.75rem] lg:text-left">
                            <span className="max-lg:hidden">· </span>avg {latency.avg} ms
                          </span>
                        ) : (
                          <span className="hidden lg:block lg:w-[5.75rem]" aria-hidden />
                        )}
                      </p>
                      {/* How far back the data actually reaches, shown only when the
                          selected range asks for a longer window than exists (see
                          coverageSince above). One short muted line like "since Jul
                          4" ("since 5:04 PM" for the 1h range). Kept as visible text
                          rather than folded into a tooltip: the at-a-glance honesty
                          of a young app's "100.0%" is the whole point of #112, and
                          tooltips are exactly the mouse-only channel #116 retired. */}
                      {coverageSince != null && (
                        <p className="text-xs text-ink-45">
                          since {formatSince(coverageSince, timezone, range, zoneTag)}
                        </p>
                      )}
                    </>
                  );
                  // The row's state in words, under its address, where it has
                  // the row's room (#917: in the figures' narrow column a
                  // reason broke mid-phrase). For an admin, the check's own
                  // answer as a phone's row gives it ("Up · HTTP 403"), and
                  // for an outage how long and why: the code or the reason
                  // it got no answer (#666), the clue to fixing it. The
                  // household reads the one plain word its phone does
                  // (#803). Loaded with no reading, a push app waiting for
                  // its first ping says so as everywhere else (#873).
                  const state = (
                    <>
                      {!s ? (
                        checkedAt !== null && <p className="text-xs text-ink-55">{WAITING_WORDS}</p>
                      ) : s.maintenance ? (
                        <p className="text-xs text-status-info">Under maintenance</p>
                      ) : isOutage(s) ? (
                        <p
                          // Absolute outage start on hover, in the visitor's zone,
                          // so "Down for 23m" reveals exactly when it began. Before
                          // the poller records the outage there's no honest
                          // duration yet, so it's just "Down".
                          title={
                            outageStart != null
                              ? `down since ${instantLabel(outageStart, timezone, zoneTag)}`
                              : undefined
                          }
                          className="text-xs text-status-down"
                        >
                          {isAdmin
                            ? `${dur ? `Down for ${dur}` : "Down"}${s.reason ? ` · ${s.reason}` : s.status ? ` · HTTP ${s.status}` : ""}`
                            : inPlainWords(s)}
                        </p>
                      ) : (
                        <p className="text-xs text-ink-55">{isAdmin ? lastAnswer(s) : inPlainWords(s)}</p>
                      )}
                      {s?.up && s.warning && (
                        <p className="text-xs text-status-warning">{s.warning}</p>
                      )}
                    </>
                  );
                  // One strip element for both layouts (like `figures` above), so
                  // the desktop and mobile mounts can't drift apart prop by prop.
                  // Not a Tab stop of its own (#917): the row's link is, and
                  // the app's page has the strip to read bar by bar.
                  const timeline = series.length > 0 && (
                    <StatusTimeline
                      points={series}
                      timeZone={timezone}
                      zoneTag={zoneTag}
                      range={range}
                      uptimePct={uptime}
                      since={h?.since ?? null}
                      focusable={false}
                    />
                  );
                  return (
                    <div
                      key={app.id}
                      className={`glass-card relative px-5 py-4 transition-colors hover:bg-fg/[0.03] ${
                        s?.maintenance
                          ? "ring-1 ring-status-info/30"
                          : s && !s.up
                            ? "ring-1 ring-status-down/30"
                            : s?.warning
                              ? "ring-1 ring-status-warning/30"
                              : ""
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <StateDot status={s} />
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-fg/5 ring-1 ring-fg/10">
                          <Icon icon={app.icon} name={app.name} size={24} />
                        </div>
                        <div className="min-w-0 flex-1">
                          {/* The whole card opens the per-service detail view
                              (#150/#181): the name link stays the single tab stop
                              and stretches its hit area over the card (the card is
                              `relative`, the link's ::after overlays it), while
                              the heartbeat strip re-raises itself below so its
                              per-pill tap and hover readouts (#116) keep receiving
                              their own events instead of the link's; the arrow
                              keys' readout is the app's page's (#917). The name
                              underlines from the link's own hover — which the
                              overlay extends to the whole card — not the card's,
                              so it stays quiet while a visitor works the strip. */}
                          <SiteLink
                            href={`/status/${app.id}`}
                            aria-label={`${app.name} — uptime details`}
                            className="group/name accent-focus rounded-sm outline-none after:absolute after:inset-0"
                          >
                            <p className="truncate font-semibold text-ink-90 underline-offset-4 group-hover/name:underline group-focus-visible/name:underline">
                              {app.name}
                            </p>
                          </SiteLink>
                          <p className="truncate text-sm text-ink-55">
                            {app.subtitle
                              ? `${app.subtitle} · ${host(app.url)}`
                              : host(app.url)}
                          </p>
                          {state}
                        </div>
                        {/* Heartbeat sits inline with the rest of the row on wider
                            screens (left of the uptime figure); it drops to its own
                            line below sm where there's no room for it. `relative`
                            lifts the strip above the stretched link's overlay (same
                            painting layer, later in the DOM), keeping the pills'
                            own pointer/keyboard interaction. */}
                        {timeline && (
                          <div className="relative hidden shrink-0 sm:block sm:w-44 lg:w-72">
                            {timeline}
                          </div>
                        )}
                        {/* Fixed width so the heartbeat's right edge — and thus the
                            whole strip — lands in the same place on every row,
                            regardless of how wide the uptime figure or detail text
                            is. Only from sm up: below that the strip wraps anyway,
                            so the reserved 128px only squeezed the name to a stub
                            ("Home A…") — there the figures move to the second row
                            and the name gets the full width (#110). From lg up the
                            column has room for "100.0% · avg 116 ms" on one line,
                            so rows don't wrap by how many digits their latency
                            has. */}
                        <div className="hidden w-32 shrink-0 text-right sm:block lg:w-40">
                          {figures}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// The last answer, as a phone's row says it to an admin (#645, #569): "Up ·
// HTTP 401", "Down · HTTP 503", "Down · Connection refused", "Up" for a
// check with no HTTP code, "Under maintenance", "Waiting for its first
// check" for a push app's first ping, or "Checking" before the first.
// Everyone else reads it in plain words (inPlainWords, #803).
export function lastAnswer(s: AppStatus | undefined): string {
  if (!s) return "Checking";
  if (s.pending) return WAITING_WORDS;
  if (s.maintenance) return "Under maintenance";
  const state = s.up ? "Up" : "Down";
  // A down check says why when it knows, in the desktop's words (#803): it
  // got no answer (#666), or got the code it expected but not what it looks
  // for (#1071), where it read "Down · HTTP 200".
  if (!s.up && s.reason) return `${state} · ${s.reason}`;
  return s.status ? `${state} · HTTP ${s.status}` : state;
}

// The apps by group (#645, #782): the groups in the site's order, then any
// it doesn't list (the apps in none); the apps in the site's order within
// each.
function groupApps(apps: StatusAppMeta[], order: string[]): { name: string; apps: StatusAppMeta[] }[] {
  const groups: { name: string; apps: StatusAppMeta[] }[] = [];
  for (const app of apps) {
    const name = app.group ?? "";
    const g = groups.find((x) => x.name === name);
    if (g) g.apps.push(app);
    else groups.push({ name, apps: [app] });
  }
  const rank = (name: string) => {
    const i = order.indexOf(name);
    return i < 0 ? order.length : i;
  };
  return groups.sort((a, b) => rank(a.name) - rank(b.name));
}

// The status list on a phone (#645): a row an app, with its name, its last
// answer and its uptime for the chosen range, grouped by the apps' groups
// as the dashboard is; a tap opens the app's own status page, where the
// timeline and the rest are. From sm up the cards with their strips show
// instead.
function PhoneList({
  apps,
  order,
  statuses,
  loaded,
  history,
  range,
  isAdmin,
}: {
  apps: StatusAppMeta[];
  order: string[];
  statuses: Map<string, AppStatus>;
  // The statuses have come: an app still without one is waiting for its
  // first check (#917), not being checked.
  loaded: boolean;
  history: Map<string, AppHistory>;
  range: StatusRangeKey;
  isAdmin: boolean;
}) {
  const groups = groupApps(apps, order);
  return (
    <div className="flex flex-col gap-5 sm:hidden">
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name}>
          <h2 className="mb-2 px-1 text-xs font-bold tracking-[0.16em] text-ink-70 uppercase">{g.name}</h2>
          <ul className="glass-card divide-y divide-fg/10 overflow-hidden p-0">
            {g.apps.map((app) => {
              const s = statuses.get(app.id);
              const uptime = history.get(app.id)?.uptime[range as keyof UptimeWindows] ?? null;
              const tone = !s || s.pending
                ? "text-ink-50"
                : s.maintenance
                  ? "text-status-info"
                  : !s.up
                    ? "text-status-down"
                    : s.warning
                      ? "text-status-warning"
                      : "text-ink-60";
              return (
                <li key={app.id}>
                  <SiteLink
                    href={`/status/${app.id}`}
                    className="accent-focus flex min-h-13 items-center gap-3 px-4 py-2 outline-none hover:bg-fg/[0.04]"
                  >
                    <StateDot status={s} />
                    {/* The answer under the name, so the name has the
                        row's width even on a 320px phone. */}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink-90">{app.name}</span>
                      <span className={`block text-xs tabular-nums ${tone}`} title={s?.warning}>
                        {!s && loaded ? WAITING_WORDS : isAdmin ? lastAnswer(s) : inPlainWords(s)}
                      </span>
                    </span>
                    <span className="w-14 shrink-0 text-right text-sm font-semibold tabular-nums text-ink-90">
                      {uptime == null ? "—" : `${uptime.toFixed(1)}%`}
                    </span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="-mr-1 shrink-0 text-ink-40">
                      <path d="M9 18l6-6-6-6" />
                    </svg>
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
