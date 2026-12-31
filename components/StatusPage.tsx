"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SiteLink } from "./SiteHref";
import IconTile from "./IconTile";
import StatusAnnouncements from "./StatusAnnouncements";
import { ChipGroup } from "./ChipGroup";
import { EmptyState } from "./kit/states";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { useNow } from "./useNow";
import { useStatusRange } from "./useStatusRange";
import {
  StatusTimeline,
  StateDot,
  host,
  relativeTime,
  downDuration,
  downSinceLine,
  instantLabel,
  TONE_DOT,
} from "./StatusTimeline";
import {
  downSince,
  emptySummary,
  isOutage,
  NO_APPS,
  summarize,
  statusSummary,
  wordsText,
  countsFrom,
  STATUS_RANGES,
  type StatusRangeKey,
  type AppStatus,
  type StatusResponse,
  type StatusTrouble,
  troubleWords,
  type AppHistory,
  type StatusHistory,
  type UptimeWindows,
  type LatencyWindows,
  forHousehold,
  inPlainWords,
  latestCheck,
  CANT_CHECK_WORDS,
  WAITING_WORDS,
  uptimeWords,
  upToDateWords,
} from "@/lib/status";
import { PROBLEMS_HREF } from "@/lib/admin-nav";
import type { StatusAnnouncement } from "@/lib/schema";
import { pastWord, STATE_WORDS, stateOf, type PageStatusStyle, type State } from "@/lib/status-style";
import StateWord from "./StateWord";
import { answerWithin } from "./StatusProvider";
import { activeIncidents } from "@/lib/status-announcements";

export type StatusAppMeta = {
  id: string;
  name: string;
  icon: string;
  subtitle: string;
  // The address checked, for an admin; null for anyone else (#1190).
  url: string | null;
  // Its group's name, which a phone's list is grouped by (#645).
  group?: string;
  // What its card on a board tells the same person is wrong inside it, while
  // the app itself answers.
  inside?: string;
};

const POLL_MS = 30_000;
const REFRESH_FAILED = "The latest checks didn’t load. Try again in a moment.";
// How long what Refresh found stays up.
const SAID_MS = 12_000;

export default function StatusPage({
  apps,
  defaultRange,
  announcements,
  groups = [],
  isAdmin = false,
  none = <EmptyState title={NO_APPS} />,
  style = "dot",
}: {
  apps: StatusAppMeta[];
  defaultRange: StatusRangeKey;
  announcements: StatusAnnouncement[];
  // The site's groups by name, in order, for a phone's list (#645).
  groups?: string[];
  // An admin reads each check's code and reason; everyone else plain words
  // (#803).
  isAdmin?: boolean;
  // What's here in place of the apps when there are none to show.
  none?: ReactNode;
  // How each app's status shows (#833).
  style?: PageStatusStyle;
}) {
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());
  const [history, setHistory] = useState<Map<string, AppHistory>>(new Map());
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  // The last time it was asked, /api/status didn't answer.
  const [failing, setFailing] = useState(false);
  // What's wrong with the integrations, for an admin (#916).
  const [trouble, setTrouble] = useState<StatusTrouble | null>(null);
  const [range, setRange] = useStatusRange(defaultRange);
  // An app's page opens over the same one.
  const over = range === defaultRange ? "" : `?range=${range}`;
  // Render timeline times in the visitor's effective time zone, like the rest of
  // the app (the header clock, greeting), rather than UTC, and name it where
  // it isn't the site's (#747).
  const { timezone, zoneTag, timeFormat } = useLocalePrefs();

  // What Refresh found, said each time it's pressed (#1395): it starts no
  // check, so most of the time nothing on the page changes. Whichever read
  // finishes first after the press answers it, as the page's own can take
  // its place.
  const [said, setSaid] = useState("");
  const asked = useRef(false);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(""), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const load = useCallback(async (signal: AbortSignal) => {
    const answer = (words: string) => {
      if (asked.current) setSaid(words);
      asked.current = false;
    };
    setLoading(true);
    // One that's never answered is no answer either (StatusProvider).
    const { own, done } = answerWithin(signal);
    try {
      const [data, h] = await Promise.all([
        fetch("/api/status", { cache: "no-store", signal: own }).then((r): Promise<StatusResponse> | null => (r.ok ? r.json() : null)),
        // Pass the effective time zone so the daily timeline is bucketed by the
        // visitor's calendar day, not UTC. Without it there's still the state.
        fetch(`/api/status/history?tz=${encodeURIComponent(timezone)}`, { cache: "no-store", signal: own })
          .then((r): Promise<StatusHistory> | null => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (signal.aborted) return;
      if (data) {
        // As they're sent it already, but under View as, which asks as the
        // admin (#1183).
        setStatuses(new Map(data.results.map((d) => [d.id, isAdmin ? d : forHousehold(d)])));
        setCheckedAt(latestCheck(data));
        setTrouble((isAdmin && data.integrations) || null);
        // What came of the checks and when the next is due. Not checkedAt: a
        // push check is read as it stands each time, so with one it's always
        // now.
        const found = JSON.stringify([data.nextCheckAt ?? null, data.results]);
        const same = last.current === found;
        last.current = found;
        answer(same ? upToDateWords(data.nextCheckAt, Date.now()) : "Updated with the latest checks.");
      } else answer(REFRESH_FAILED);
      setFailing(!data);
      if (h) setHistory(new Map(h.apps.map((a) => [a.id, a])));
    } catch {
      // Leave the previous results in place on a network hiccup.
      if (!signal.aborted) {
        setFailing(true);
        answer(REFRESH_FAILED);
      }
    } finally {
      done();
      // A superseded run leaves the flag to the run that replaced it.
      if (!signal.aborted) setLoading(false);
    }
  }, [timezone, isAdmin]);

  // Polls every 30s while the tab is visible; reloads at once on a time-zone
  // change.
  const refresh = usePolling(load, POLL_MS);
  // Ticks the "checked Xs ago" read between polls; never behind the last check.
  const now = Math.max(useNow(10_000), checkedAt ?? 0);

  const { total } = summarize(
    apps.flatMap((a) => {
      const s = statuses.get(a.id);
      return s ? [s] : [];
    })
  );
  const downApps = apps.filter((a) => {
    const s = statuses.get(a.id);
    return s && isOutage(s);
  });
  // Since when, in the summary itself (#819: "Old NAS is down" said since
  // when only on its own page, a tap further), as the poller marked it.
  const since = downSinceLine(
    downSince(downApps.map((a) => ({ name: a.name, downSince: statuses.get(a.id)?.downSince }))),
    now,
    timezone,
    zoneTag,
    timeFormat
  );
  // An incident in force is the headline while nothing shown is down (#767).
  const incidents = activeIncidents(announcements, now);
  const polled = checkedAt !== null && total > 0;
  const theirs = trouble && troubleWords(trouble);
  // What the summary says, as the wall's ring and a board's status line do
  // (statusSummary): the first way of saying it that fits.
  const summary = statusSummary(
    apps.flatMap((a) => {
      const s = statuses.get(a.id);
      return s ? [{ name: a.name, what: a.subtitle, status: s }] : [];
    }),
    incidents,
    Infinity,
    // With something wrong elsewhere it speaks of the apps alone: "All 17
    // apps are up", never "All systems operational".
    theirs !== null
  );
  const empty = apps.length === 0 ? emptySummary(incidents) : null;
  // It said "Checking services…" for good when no answer came (#1332).
  const unanswered = failing && checkedAt === null && incidents.length === 0;
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)!.label;

  return (
    <div className="space-y-4">
      {/* Summary banner. Refresh goes under the message when the two don't
          fit side by side at the message's narrowest, as on a 320px phone
          with large text in a wide font, where it ran past the card's edge
          (#824): the message takes the room there is (flex-1) and is never
          narrower than its longest word (min-w-min), so the row wraps then
          and only then. With no apps there's nothing to sum up but an
          incident, and nothing that was checked (#1427). */}
      {(!empty || incidents.length > 0) && (
        <div className="glass-card flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
          <div className="flex min-w-min flex-1 items-center gap-3">
            <span
              // Round however the message wraps on a narrow phone (#645).
              className={`h-3 w-3 shrink-0 rounded-full ${TONE_DOT[empty ? empty.tone : !polled ? "checking" : theirs && summary.tone === "up" ? "warning" : summary.tone]}`}
              aria-hidden
            />
            <div>
              <p className="font-semibold text-ink-90">{empty ? empty.text : unanswered ? CANT_CHECK_WORDS : wordsText(summary.forms[0])}</p>
              {!empty && checkedAt !== null && (
                <p className="text-xs text-ink-60">
                  {since && (
                    <>
                      {since.charAt(0).toUpperCase() + since.slice(1)}
                      {" · "}
                    </>
                  )}
                  {/* When the apps were last checked, which Refresh reads again
                      and doesn't do (#1343). On one line, its "ago" with it. */}
                  <span className="whitespace-nowrap">Checked {relativeTime(checkedAt, now)}</span>
                </p>
              )}
              {/* Under what the apps' own checks say, and since when: that's theirs. */}
              {theirs && !empty && (
                <p className="text-sm text-ink-70">
                  <Link href={PROBLEMS_HREF} className="accent-focus inline-flex min-h-11 items-center rounded-sm underline decoration-fg/25 underline-offset-4 outline-none hover:text-ink-90 hover:decoration-current md:not-pointer-coarse:min-h-0">
                    {theirs}
                  </Link>
                </p>
              )}
              {/* Always here, so a screen reader hears it fill. */}
              <p role="status" className="text-xs text-ink-60">
                {said}
              </p>
            </div>
          </div>
          {!empty && (
            <button
              type="button"
              onClick={() => {
                asked.current = true;
                // Said again even when it's the same.
                setSaid("");
                void refresh();
              }}
              disabled={loading}
              className="min-h-11 shrink-0 rounded-[var(--control-radius)] border border-fg/10 bg-fg/5 px-3 py-1.5 text-xs text-ink-70 transition-colors hover:bg-fg/10 disabled:opacity-50 md:not-pointer-coarse:min-h-0"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          )}
        </div>
      )}

      {/* Maintenance/upcoming-change notices sit between the summary and the
          rows (the Statuspage pattern, per #118): a planned red patch on a
          timeline below has its story directly above it. */}
      <StatusAnnouncements announcements={announcements} />

      {/* Per-app rows */}
      {apps.length === 0 ? (
        none
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="on-page text-xs text-ink-40">Uptime over {rangeLabel}</span>
            {/* The words beside it give way first: they wrap, and the
                chips stay a row (#824: "90d" was cut at 320px). */}
            <ChipGroup
              label="Uptime range"
              size="xs"
              shrink
              onPage
              options={STATUS_RANGES.map((r) => ({
                value: r.key,
                label: r.label,
              }))}
              value={range}
              onChange={setRange}
            />
          </div>

          {/* A phone's list (#645): a row an app, by group. */}
          <PhoneList
            apps={apps}
            order={groups}
            statuses={statuses}
            loaded={checkedAt !== null}
            history={history}
            range={range}
            over={over}
            from={(h) => countsFrom(h, range, now, timezone, zoneTag, timeFormat)}
            isAdmin={isAdmin}
            style={style}
          />

          {/* From sm up the cards, by the same groups as a phone's list
              (#782), each under its name. */}
          <div className="space-y-6 max-sm:hidden">
            {groupApps(apps, groups).map((g) => (
              <section key={g.name} aria-label={g.name || undefined} className="space-y-3">
                {g.name && <h2 className="on-page text-xs font-bold tracking-[0.16em] text-ink-70 section-label">{g.name}</h2>}
                {g.apps.map((app) => {
                  const s = statuses.get(app.id);
                  const live = stateOf(s);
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
                  // Where its check changed in the window, they count from there,
                  // and it says that instead (#1196).
                  const from = h ? countsFrom(h, range, now, timezone, zoneTag, timeFormat) : null;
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
                          lg up they share a line, the latency in a column of
                          its own so every row's % lines up (#917: "avg 89 ms"
                          moved it by its width), and it ends where "since …"
                          under it does (#1302). The width is in em, 78px at
                          the text's standard size, so it grows with a theme's
                          large text, and it's a least width, so a wide font
                          for numbers widens it: "avg 208 ms" ran past a fixed
                          one (#824). Below lg, the latency takes a line of
                          its own under the %, both right-aligned. Latency
                          renders only when the range has a sample, so a range
                          with no latency data shows nothing (not a dash). */}
                      <p className="flex flex-col items-end tabular-nums lg:flex-row lg:items-baseline lg:justify-end lg:gap-x-1">
                        <span className="font-semibold">{uptimeWords(uptime)}</span>
                        {latency ? (
                          <span className="text-xs whitespace-nowrap text-ink-45 lg:min-w-[6.5em]">avg {latency.avg} ms</span>
                        ) : (
                          <span className="hidden text-xs lg:block lg:min-w-[6.5em]" aria-hidden />
                        )}
                      </p>
                      {/* How far back the data actually reaches, shown only when the
                          selected range asks for a longer window than exists (see
                          countsFrom above). One short muted line like "since Jul
                          4" ("since 5:04 PM" for the 1h range). Kept as visible text
                          rather than folded into a tooltip: the at-a-glance honesty
                          of a young app's "100.0%" is the whole point of #112, and
                          tooltips are exactly the mouse-only channel #116 retired. */}
                      {from && <p className="text-xs text-ink-45">{from}</p>}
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
                  const word = style === "pill" ? live : null;
                  const state = (
                    <>
                      {!s ? (
                        checkedAt !== null && <p className="text-xs text-ink-55">{WAITING_WORDS}</p>
                      ) : s.maintenance ? (
                        <p className="text-xs text-status-info">
                          <Answer beside={word} text="Under maintenance" />
                        </p>
                      ) : isOutage(s) ? (
                        <p
                          // Absolute outage start on hover, in the visitor's zone,
                          // so "Down for 23m" reveals exactly when it began. Before
                          // the poller records the outage there's no honest
                          // duration yet, so it's just "Down".
                          title={
                            outageStart != null
                              ? `down since ${instantLabel(outageStart, timezone, zoneTag, timeFormat)}`
                              : undefined
                          }
                          className="text-xs text-status-down"
                        >
                          <Answer
                            beside={word}
                            text={
                              isAdmin
                                ? `${dur ? `Down for ${dur}` : "Down"}${s.reason ? ` · ${s.reason}` : s.status ? ` · HTTP ${s.status}` : ""}`
                                : inPlainWords(s)
                            }
                          />
                        </p>
                      ) : (
                        <p className="text-xs text-ink-55">
                          <Answer beside={word} text={isAdmin ? lastAnswer(s) : inPlainWords(s)} />
                        </p>
                      )}
                      {s?.up && s.warning && (
                        <p className="text-xs text-status-warning">{s.warning}</p>
                      )}
                      {s?.up && app.inside && <p className="text-xs text-status-warning">{app.inside}</p>}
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
                      } ${style === "bar" && live ? `state-bar state-is-${live}` : ""}`}
                    >
                      <div className="flex items-center gap-4">
                        {style === "dot" && <StateDot status={s} />}
                        <IconTile icon={app.icon} name={app.name} className="[--glyph:24px] [--tile-radius:0.75rem] [--tile:calc(var(--spacing)*10)]" />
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
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <SiteLink
                              href={`/status/${app.id}${over}`}
                              aria-label={`${app.name} — uptime details`}
                              className="group/name accent-focus min-w-0 rounded-sm outline-none after:absolute after:inset-0"
                            >
                              {/* Whole, however long: two apps can differ only
                                  at its end (#1343). */}
                              <p className="font-semibold [overflow-wrap:anywhere] text-ink-90 underline-offset-4 group-hover/name:underline group-focus-visible/name:underline">
                                {app.name}
                              </p>
                            </SiteLink>
                            {/* Beside the link, whose name is the app's alone. */}
                            {style === "pill" && live && <StateWord state={live} />}
                          </div>
                          {(app.subtitle || app.url) && (
                            <p className="truncate text-sm text-ink-55">{[app.subtitle, app.url && host(app.url)].filter(Boolean).join(" · ")}</p>
                          )}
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
                            column has room for "100.0% avg 116 ms" on one line,
                            so rows don't wrap by how many digits their latency
                            has. Its width there is a least one that grows with
                            the text's size: at a fixed 10rem, large text
                            pushed the % out of its left edge, into the bars
                            (#824). */}
                        <div className="hidden w-32 shrink-0 text-right sm:block lg:w-auto lg:min-w-[calc(10rem*var(--text-size))]">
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

// A check's answer under an app's name: all of it, or beside a pill (#833),
// whose word a screen reader hears from here, what it says past that word.
function Answer({ beside, text }: { beside: State | null; text: string }) {
  if (!beside) return text;
  const rest = pastWord(text);
  return (
    <>
      <span className="sr-only">{rest ? `${STATE_WORDS[beside]}: ` : STATE_WORDS[beside]}</span>
      {rest}
    </>
  );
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
  over,
  from,
  isAdmin,
  style,
}: {
  apps: StatusAppMeta[];
  order: string[];
  statuses: Map<string, AppStatus>;
  // The statuses have come: an app still without one is waiting for its
  // first check (#917), not being checked.
  loaded: boolean;
  history: Map<string, AppHistory>;
  range: StatusRangeKey;
  // What that adds to a link to an app's page.
  over: string;
  // Where an app's figure counts from, when that's not the whole range
  // (#1222), as the cards say it.
  from: (h: AppHistory) => string | null;
  isAdmin: boolean;
  style: PageStatusStyle;
}) {
  const groups = groupApps(apps, order);
  return (
    <div className="flex flex-col gap-5 sm:hidden">
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name || undefined}>
          {g.name && <h2 className="on-page mb-2 text-xs font-bold tracking-[0.16em] text-ink-70 section-label">{g.name}</h2>}
          <ul className="glass-card divide-y divide-fg/10 overflow-hidden p-0">
            {g.apps.map((app) => {
              const s = statuses.get(app.id);
              const live = stateOf(s);
              const h = history.get(app.id);
              const uptime = h?.uptime[range as keyof UptimeWindows] ?? null;
              const since = h ? from(h) : null;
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
                    href={`/status/${app.id}${over}`}
                    className={`accent-focus relative flex min-h-13 items-center gap-3 px-4 py-2 outline-none hover:bg-fg/[0.04] ${style === "bar" && live ? `[--state-bar-at:0.3125rem] state-bar state-is-${live}` : ""}`}
                  >
                    {style === "dot" && <StateDot status={s} />}
                    {/* The answer under the name, so the name has the
                        row's width even on a 320px phone. */}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="block min-w-0 font-medium [overflow-wrap:anywhere] text-ink-90">{app.name}</span>
                        {style === "pill" && live && <StateWord state={live} />}
                      </span>
                      <span className={`block text-xs even-figures ${tone}`} title={s?.warning}>
                        {/* Up with something to fix says what (#833), as the
                            wide page does: amber alone said nothing of why. */}
                        {s?.up && s.warning ? (
                          <>
                            <span className="sr-only">{style === "pill" ? "Needs a look: " : "Up, "}</span>
                            {s.warning}
                          </>
                        ) : !s && loaded ? (
                          WAITING_WORDS
                        ) : (
                          <Answer beside={style === "pill" ? live : null} text={isAdmin ? lastAnswer(s) : inPlainWords(s)} />
                        )}
                      </span>
                      {s?.up && app.inside && <span className="block text-xs even-figures text-status-warning">{app.inside}</span>}
                    </span>
                    {/* As wide as a theme's text size makes its figure (#824),
                        or as "since Dec 24" under it; "check changed Dec 24"
                        takes a second line. */}
                    <span className="min-w-[calc(3.5rem*var(--text-size))] max-w-[6.5rem] shrink-0 text-right text-sm font-semibold tabular-nums text-ink-90">
                      {uptimeWords(uptime)}
                      {since && <span className="block text-xs font-normal text-ink-55">{since}</span>}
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
