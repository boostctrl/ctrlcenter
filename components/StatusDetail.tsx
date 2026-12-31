"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import IconTile from "./IconTile";
import { ChipGroup } from "./ChipGroup";
import { Bone, Loading } from "./kit/states";
import { ConfirmProvider, useConfirm } from "./admin/Confirm";
import { RenameButton, RenameField } from "./InlineRename";
import { focusWhereLost } from "./focusWhereLost";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { useNow } from "./useNow";
import { useStatusRange } from "./useStatusRange";
import {
  StatusTimeline,
  StateDot,
  host,
  checkTarget,
  relativeTime,
  downDuration,
  instantLabel,
  rangeLabel,
  SplitBar,
  changedBars,
} from "./StatusTimeline";
import {
  downOnSignIn,
  isOutage,  formatBarLabel,
  countsFrom,
  CHECK_TYPES,
  STATUS_RANGES,
  barSpan,
  type CheckType,
  type StatusRangeKey,
  type AppStatus,
  type StatusResponse,
  type AppDetail,
  type StatusDetailResponse,
  type UptimeWindows,
  type LatencyWindows,
  type OutageEntry,
  type BarPoint,
  inPlainWords,
  forHousehold,
  outageForHousehold,
  DNS_PROBE_NAME,
  WAITING_WORDS,
  uptimeWords,
} from "@/lib/status";
import type { StatusAppMeta } from "./StatusPage";
import { stateOf, type PageStatusStyle, type State } from "@/lib/status-style";
import StateWord from "./StateWord";
import { PushTimes } from "./admin/apps/PushTimes";
import { usePushReadings } from "./admin/apps/usePushReadings";
import { answerWithin } from "./StatusProvider";

const POLL_MS = 30_000;

// The card's edge and its words, in the color of its state: none of its own
// while it's up, or waiting for its first check.
const STATE_RING: Record<Exclude<State, "up">, string> = {
  maintenance: "ring-1 ring-status-info/30",
  down: "ring-1 ring-status-down/30",
  warning: "ring-1 ring-status-warning/30",
};
const STATE_INK: Record<Exclude<State, "up">, string> = {
  maintenance: "text-status-info",
  down: "text-status-down",
  warning: "text-status-warning",
};

// Per-service detail body (#150): everything the recorded history supports for
// one app, at a resolution the row strips can't afford. The /status page's
// cards stay lean on purpose — analytics land here instead of as more lines on
// the rows (#137/#141 showed how fast the right column gets busy).

// A completed duration ("1h 12m") from a length in ms — downDuration measured
// from a synthetic start.
const fmtDuration = (ms: number) => downDuration(0, ms);

// Simple response-time chart: one column per bucket, height scaled to the
// window's max. Static bars (no motion), tooltips per column, and one spoken
// summary for the whole chart — same posture as the uptime strip (#116), whose
// arrow-key traversal covers the shared buckets (each uptime bucket's readout
// already includes its latency).
function LatencyChart({
  points,
  timeZone,
  zoneTag,
  range,
}: {
  points: BarPoint[];
  timeZone: string;
  zoneTag: string;
  range: StatusRangeKey;
}) {
  const { timeFormat } = useLocalePrefs();
  // Those from before a change in a bar too (#1196), which are drawn in it.
  const all = points.flatMap((p) => [p.ms, p.before?.ms ?? null]).filter((ms) => ms !== null);
  if (all.length === 0) {
    return <p className="text-sm text-ink-60">No response-time samples yet.</p>;
  }
  const max = Math.max(...all);
  const bucketMs = barSpan(points, range);
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)?.label ?? "";
  const column = (ms: number | null, key?: string, title?: string) => (
    <span
      key={key}
      title={title}
      className={`min-w-0 flex-1 rounded-t-sm ${
        ms == null ? "self-stretch bg-fg/[0.04]" : "bg-gradient-to-t from-[var(--accent-from)] to-[var(--accent-to)] opacity-70"
      }`}
      style={ms == null ? undefined : { height: `${Math.max(4, (ms / max) * 100)}%` }}
    />
  );
  return (
    <div
      role="img"
      aria-label={`${rangeLabel} response-time chart: peaks at ${max} ms`}
      className="flex h-24 items-end gap-px sm:gap-[3px]"
    >
      {points.map((p, i) => {
        const label = formatBarLabel(p.at, timeZone, bucketMs, zoneTag, undefined, timeFormat);
        const words = (ms: number | null) => (ms == null ? "no samples" : `avg ${ms}ms`);
        return p.before ? (
          <span key={`${p.at}-${i}`} title={`${label}: ${words(p.ms)} · check changed, ${words(p.before.ms)} before`} className="relative flex min-w-0 flex-1 items-end self-stretch">
            <SplitBar line="inset-y-0" before={column(p.before.ms)} after={column(p.ms)} />
          </span>
        ) : (
          column(p.ms, `${p.at}-${i}`, `${label}: ${words(p.ms)}`)
        );
      })}
    </div>
  );
}

function OutageRow({
  outage,
  now,
  timeZone,
  zoneTag,
  isAdmin,
  appId,
  onSaveNote,
}: {
  outage: OutageEntry;
  now: number;
  timeZone: string;
  // The zone's name, once after the outage's times, where the visitor's
  // zone isn't the site's (#747).
  zoneTag: string;
  isAdmin: boolean;
  // Whose it is, for an incident posted about it.
  appId: string;
  onSaveNote: (startMs: number, note: string) => Promise<boolean>;
}) {
  const ongoing = outage.endMs === null;
  const { timeFormat } = useLocalePrefs();
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const confirm = useConfirm();
  // Notes anchor to recorded outages (#175) by their exact start instant;
  // approximate entries and the ongoing one have no stable identity yet, so
  // they get no affordance (a live incident is what announcements are for).
  const editable = isAdmin && outage.recorded === true;
  const noteLabel = `incident note for the outage of ${instantLabel(outage.startMs, timeZone, zoneTag, timeFormat)}`;

  // Saved from the keyboard, a first note's pencil takes Add note's place, and
  // a deleted one's gives it back: focus goes with them (#1197). Once the row
  // is drawn with it, as before then the one that's going would take it.
  const keyedSave = useRef(false);
  useEffect(() => {
    if (!keyedSave.current) return;
    keyedSave.current = false;
    focusWhereLost(() => row.current?.querySelector<HTMLElement>("[data-rename]"));
  }, [outage.note]);

  const beginEdit = () => {
    keyedSave.current = false;
    setFailed(false);
    setEditing(true);
  };

  // `note` comes trimmed from RenameField.
  const commit = async (note: string, keyed: boolean) => {
    setEditing(false);
    if (note === (outage.note ?? "")) return;
    if (note === "") {
      const ok = await confirm({
        title: "Delete this note?",
        message: "The outage entry itself stays in the log.",
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return;
    }
    keyedSave.current = keyed;
    const saved = await onSaveNote(outage.startMs, note);
    setFailed(!saved);
    // Not saved, the row stays as it was.
    if (!saved && keyed) {
      keyedSave.current = false;
      focusWhereLost(() => row.current?.querySelector<HTMLElement>("[data-rename]"));
    }
  };

  return (
    <li ref={row} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm text-ink-80">
          {outage.endMs === null ? (
            <>
              {instantLabel(outage.startMs, timeZone, zoneTag, timeFormat)}
              {" – "}
              <span className="text-status-down">ongoing</span>
            </>
          ) : (
            rangeLabel(outage.startMs, outage.endMs, timeZone, zoneTag, timeFormat)
          )}
          {/* Hour-granular entries derived from old buckets say so instead of
              implying to-the-minute knowledge the data doesn't have. */}
          {!outage.exact && (
            <span className="text-xs text-ink-40"> · approximate</span>
          )}
          {/* Why its check failed (#666), from a fixed list of reasons; what
              the household has of it is in plain words (#803). */}
          {outage.reason && (
            <span className="text-ink-55"> · {outage.reason}</span>
          )}
        </span>
        <span
          className={`text-sm even-figures ${
            ongoing ? "text-status-down" : "text-ink-55"
          }`}
        >
          down {ongoing ? downDuration(outage.startMs, now) : fmtDuration(outage.downMs)}
        </span>
      </div>
      {/* Told as it goes on: a note is for one that has ended, and there was
          nothing here to say so by (#1397). */}
      {ongoing && isAdmin && (
        <Link
          href={`/admin/announcements?add=incident&app=${encodeURIComponent(appId)}&since=${outage.startMs}`}
          className="inline-flex items-center text-xs text-ink-60 underline decoration-fg/20 underline-offset-2 hover:text-ink-90 pointer-coarse:min-h-11"
        >
          Post an incident
        </Link>
      )}
      {editing ? (
        <RenameField
          initialValue={outage.note ?? ""}
          onCommit={commit}
          onCancel={() => setEditing(false)}
          label={`Edit ${noteLabel}`}
          maxLength={500}
          placeholder="What happened? e.g. planned maintenance"
          className="accent-focus w-full max-w-md rounded-lg border border-fg/10 bg-fg/5 px-3 py-1.5 text-sm text-fg placeholder-fg/30 outline-none"
        />
      ) : (
        (outage.note || editable) && (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {outage.note ? (
              <>
                <p className="text-sm text-ink-55">{outage.note}</p>
                {editable && (
                  <RenameButton
                    label={`Edit ${noteLabel}`}
                    onClick={beginEdit}
                    className="shrink-0 self-center rounded-md text-ink-35 hover:text-ink-80 pointer-coarse:-my-2.5 pointer-coarse:h-11 pointer-coarse:w-11"
                  />
                )}
              </>
            ) : (
              <button
                type="button"
                data-rename
                onClick={beginEdit}
                className="text-xs text-ink-40 underline decoration-fg/20 underline-offset-2 hover:text-ink-75"
              >
                Add note
              </button>
            )}
            {failed && (
              <p className="text-xs text-status-down">Couldn&apos;t save the note.</p>
            )}
          </div>
        )
      )}
    </li>
  );
}

// In the place of an app's history: that there's none, that it can't be read,
// or the room it will take: a chart's height as `room`, else two lines'. The
// page's first says so aloud (`live`), and the rest only look it.
function HistoryWords({ detail, failing, none, room, live = false }: { detail: AppDetail | null; failing: boolean; none: string; room?: string; live?: boolean }) {
  if (!detail && !failing)
    return (
      <Loading what="its history" live={live} rows={2}>
        {room && <Bone className={room} />}
      </Loading>
    );
  return <p className="text-sm text-ink-60">{detail ? none : "Can’t read its history right now."}</p>;
}

// The same on a phone, a line a range: as five tiles they had its first
// screen, over the outages the page was opened for (#1477). Where the figures
// count from less than the whole range, it's said under them: on a new
// install "since Dec 30" had each range take a second line.
function PhoneUptime({ detail, from }: { detail: AppDetail | null; from: (detail: AppDetail, range: StatusRangeKey) => string | null }) {
  // The ranges that count from the same time, which are next to each other.
  const shorter: { said: string; labels: string[] }[] = [];
  for (const r of detail ? STATUS_RANGES : []) {
    const said = from(detail!, r.key);
    if (said && said === shorter.at(-1)?.said) shorter.at(-1)!.labels.push(r.label);
    else if (said) shorter.push({ said, labels: [r.label] });
  }
  return (
    <div className="glass-card px-5 py-2.5 sm:hidden">
      <ul aria-label="Uptime" className="grid grid-cols-[auto_1fr_auto] gap-x-4">
        {STATUS_RANGES.map((r) => {
          const lat = detail ? detail.latency[r.key as keyof LatencyWindows] : null;
          return (
            <li key={r.key} className="col-span-full grid grid-cols-subgrid items-baseline py-1">
              <span className="text-sm text-ink-70">{r.label}</span>
              <span className="text-xs text-ink-60 tabular-nums">
                {lat && (
                  <>
                    <span className="whitespace-nowrap">avg {lat.avg}&nbsp;ms</span> · <span className="whitespace-nowrap">max {lat.max}&nbsp;ms</span>
                  </>
                )}
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">{uptimeWords(detail ? detail.uptime[r.key as keyof UptimeWindows] : null)}</span>
            </li>
          );
        })}
      </ul>
      {shorter.length > 0 && (
        <p className="py-1 text-xs text-ink-60 tabular-nums">
          {shorter.map(({ said, labels }) => `${labels.length > 1 ? `${labels[0]} to ${labels.at(-1)}` : labels[0]}: ${said}`).join(" · ")}
        </p>
      )}
    </div>
  );
}

export default function StatusDetail({
  app,
  check,
  defaultRange,
  isAdmin,
  style = "dot",
}: {
  app: StatusAppMeta;
  // Read-only check context: how this app's reachability is measured.
  // `url`: the address it asks (#1406), an admin's alone.
  // `dnsName`: what a DNS check asks for (#780), "" for DNS_PROBE_NAME.
  check: { type: CheckType; url: string; expectStatus: string; port: number | null; dnsName?: string };
  defaultRange: StatusRangeKey;
  // Unlocks the incident-note editor on the outage log (#176). Presentation-
  // only trust decided server-side; the note API re-checks every write.
  isAdmin: boolean;
  // How its status shows, as on the page that lists it (#833).
  style?: PageStatusStyle;
}) {
  const [detail, setDetail] = useState<AppDetail | null>(null);
  const [live, setLive] = useState<AppStatus | undefined>(undefined);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  // The last time it was asked, /api/status didn't answer.
  const [failing, setFailing] = useState(false);
  const [range, setRange] = useStatusRange(defaultRange);
  // Times in the visitor's zone, named where it isn't the site's (#747).
  const { timezone, zoneTag, timeFormat } = useLocalePrefs();

  const load = useCallback(async (signal: AbortSignal) => {
    // One that's never answered is no answer either (StatusProvider).
    const { own, done } = answerWithin(signal);
    try {
      const [data, d] = await Promise.all([
        fetch("/api/status", { cache: "no-store", signal: own }).then((r): Promise<StatusResponse> | null => (r.ok ? r.json() : null)),
        fetch(`/api/status/history/${app.id}?tz=${encodeURIComponent(timezone)}`, { cache: "no-store", signal: own })
          .then((r): Promise<StatusDetailResponse> | null => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (signal.aborted) return;
      if (data) {
        // As they're sent both already, but under View as, which asks as the
        // admin (#1183).
        const mine = data.results.find((r) => r.id === app.id);
        setLive(mine && !isAdmin ? forHousehold(mine) : mine);
        // Its own check's time (#1403), not another app's; a push check is read
        // as it stands now.
        setCheckedAt(mine ? (mine.checkedAt ?? Date.now()) : data.checkedAt);
      }
      setFailing(!data);
      if (d) setDetail(isAdmin ? d.app : { ...d.app, outages: d.app.outages.map(outageForHousehold) });
    } catch {
      // Leave the previous data in place on a network hiccup.
      if (!signal.aborted) setFailing(true);
    } finally {
      done();
    }
  }, [app.id, timezone, isAdmin]);
  // The same 30s poll cadence as /status; reloads at once on a time-zone change.
  const refresh = usePolling(load, POLL_MS);
  // A push check's last ping and when the next is due, as Monitors has them
  // (#1359).
  const ping = usePushReadings(isAdmin && check.type === "push")[app.id];
  // Ticks the relative times between polls; never behind the last check.
  const now = Math.max(useNow(10_000), checkedAt ?? 0);

  // Write one outage's incident note (#176) and refresh the log so the row
  // shows what the server accepted. `false` surfaces as the row's inline
  // "couldn't save" notice — an expired session or an entry that aged out.
  const saveNote = useCallback(
    async (startMs: number, note: string) => {
      try {
        const res = await fetch(`/api/status/history/${app.id}/note`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ start: startMs, note }),
        });
        if (!res.ok) return false;
        await refresh();
        return true;
      } catch {
        return false;
      }
    },
    [app.id, refresh]
  );

  const uptime = detail ? detail.uptime[range as keyof UptimeWindows] : null;
  const series = detail?.series[range] ?? [];
  const changed = changedBars(series);
  const changedAt = series[changed.at(-1) ?? -1]?.changed;
  const outageStart =
    live && isOutage(live) && detail?.downSince != null ? detail.downSince : null;
  const dur = outageStart != null ? downDuration(outageStart, now) : null;
  const since = outageStart != null ? instantLabel(outageStart, timezone, zoneTag, timeFormat) : null;
  // The live state in words. A push app nothing has pinged yet has no
  // reading (#766): once the statuses have come, it's waiting for its first
  // check, as every page says (#873, #917). The household reads the rest in
  // plain words, an admin the code and the reason that are the clue to
  // fixing it (#803). When it went down is said in words (#771): a tooltip a
  // phone can't open held it.
  const liveDetail = (() => {
    if (!live) return checkedAt !== null ? WAITING_WORDS : failing ? "Can’t check it right now" : "Checking…";
    if (live.maintenance) return "Under maintenance";
    if (live.pending) return WAITING_WORDS;
    if (live.up) {
      if (live.warning) return live.warning;
      if (check.type === "push") return "Pinging on schedule";
      if (!isAdmin) return inPlainWords(live);
      return `${live.status ? `HTTP ${live.status}` : "Reachable"} · ${live.ms}ms`;
    }
    if (!isAdmin) {
      const plain = inPlainWords(live);
      return dur && since ? `${plain} since ${since}, for ${dur}` : plain;
    }
    // The list's words (#803): down, and why. A keyword or JSON check's
    // miss says so over the code it expected (#1071).
    const why = live.reason ? ` · ${live.reason}` : live.status ? ` · HTTP ${live.status}` : "";
    return dur && since ? `Down since ${since}, for ${dur}${why}` : `Down${why}`;
  })();
  const state = stateOf(live);
  // Newest first, so the first that began before the change heads the rest.
  const firstBefore = detail?.changed != null ? detail.outages.findIndex((o) => o.startMs < detail.changed!) : -1;
  const rangeLabel = STATUS_RANGES.find((r) => r.key === range)!.label;
  const checkTypeLabel =
    CHECK_TYPES.find((c) => c.key === check.type)?.label ?? check.type;

  return (
    <div className="space-y-4">
      {/* Live header: the same identity + state the row shows, full width. */}
      <div
        className={`glass-card flex items-center gap-4 px-5 py-4 ${
          state && state !== "up" ? STATE_RING[state] : ""
        } ${style === "bar" && state ? `state-bar state-is-${state}` : ""}`}
      >
        {style === "dot" && <StateDot status={live} />}
        <IconTile icon={app.icon} name={app.name} className="[--glyph:24px] [--tile-radius:0.75rem] [--tile:calc(var(--spacing)*10)]" />
        <div className="min-w-0 flex-1">
          {/* The address is the admin's: to the household "127.0.0.1:9"
              means nothing (#982), so it gets the subtitle alone. */}
          {isAdmin && app.url ? (
            <p className="truncate text-sm text-ink-55">{app.subtitle ? `${app.subtitle} · ${host(app.url)}` : host(app.url)}</p>
          ) : (
            app.subtitle && <p className="truncate text-sm text-ink-55">{app.subtitle}</p>
          )}
          <p
            className={`text-sm ${
              state && state !== "up" ? STATE_INK[state] : "text-ink-70"
            }`}
          >
            {liveDetail}
          </p>
          {live?.up && app.inside && <p className="mt-0.5 text-sm text-status-warning">{app.inside}</p>}
          {ping && <PushTimes reading={ping} now={now} className="mt-0.5 flex-wrap gap-x-4" />}
          {isAdmin && downOnSignIn({ checkType: check.type }, live) && (
            <p className="mt-0.5 text-sm text-ink-60">
              It answers, and asks for a sign-in.{" "}
              <Link href={`/admin/apps?edit=${encodeURIComponent(app.id)}&section=monitoring`} className="underline underline-offset-2 hover:text-ink-90">
                Count that as up
              </Link>
            </p>
          )}
          {/* Under the state on a phone, which it squeezed into a narrow
              column beside it (#771). */}
          {checkedAt !== null && (
            <p className="mt-0.5 text-xs text-ink-40 sm:hidden">Checked {relativeTime(checkedAt, now)}</p>
          )}
        </div>
        {style === "pill" && state && <StateWord state={state} />}
        {checkedAt !== null && (
          <p className="shrink-0 text-xs text-ink-40 max-sm:hidden">
            Checked {relativeTime(checkedAt, now)}
          </p>
        )}
      </div>

      {/* Uptime per range — every window at once, each with its own honesty
          note when the data doesn't reach back that far (#112). */}
      <PhoneUptime detail={detail} from={(d, r) => countsFrom(d, r, now, timezone, zoneTag, timeFormat)} />
      <div className="grid gap-3 max-sm:hidden sm:grid-cols-5">
        {STATUS_RANGES.map((r) => {
          const pct = detail ? detail.uptime[r.key as keyof UptimeWindows] : null;
          const lat = detail ? detail.latency[r.key as keyof LatencyWindows] : null;
          const from = detail ? countsFrom(detail, r.key, now, timezone, zoneTag, timeFormat) : null;
          return (
            <div key={r.key} className="glass-card px-4 py-3">
              <p className="text-xs text-ink-45">{r.label}</p>
              <p className="text-lg font-semibold tabular-nums">{uptimeWords(pct)}</p>
              {/* Figures with their units, in the theme's font for
                  numbers as the list's "avg 175 ms" is (#824). */}
              <p className="text-xs text-ink-45 tabular-nums">
                {lat ? `avg ${lat.avg}\u00a0ms · max ${lat.max}\u00a0ms` : " "}
              </p>
              {from && <p className="text-xs text-ink-45">{from}</p>}
            </div>
          );
        })}
      </div>

      {/* The large uptime graph. Its range's figures are the tile above
          (#983: the heading said them again, so a phone read each twice). */}
      <div className="glass-card space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-70">Uptime over {rangeLabel}</p>
          <ChipGroup
            label="Uptime range"
            size="xs"
            options={STATUS_RANGES.map((r) => ({ value: r.key, label: r.label }))}
            value={range}
            onChange={setRange}
          />
        </div>
        {series.length > 0 ? (
          <StatusTimeline
            points={series}
            timeZone={timezone}
            zoneTag={zoneTag}
            range={range}
            uptimePct={uptime}
            since={detail?.since ?? null}
            detail
          />
        ) : (
          <HistoryWords detail={detail} failing={failing} none="No recorded history yet." room="h-10 sm:h-12" live />
        )}
        {/* What the line is (#1196). */}
        {changedAt !== undefined && (
          <p className="text-xs text-ink-55">
            {changed.length > 1 ? "Each line is where its check changed, the last" : "The line is where its check last changed,"} {instantLabel(changedAt, timezone, zoneTag, timeFormat)}. The figures count from there.
          </p>
        )}
      </div>

      {/* Response time over the same window; its average and peak are the
          range's tile above (#983). A push check times nothing:
          only what it was before may have. */}
      {(check.type !== "push" || series.some((p) => p.ms !== null || p.before?.ms != null)) && (
        <div className="glass-card space-y-3 px-5 py-4">
          <p className="text-sm text-ink-70">Response time over {rangeLabel}</p>
          {detail ? (
            <LatencyChart points={series} timeZone={timezone} zoneTag={zoneTag} range={range} />
          ) : (
            <HistoryWords detail={detail} failing={failing} none="" room="h-24" />
          )}
        </div>
      )}

      {/* Outage log, newest first. The ConfirmProvider hosts the note
          editor's delete confirmation; it renders nothing until asked. */}
      <ConfirmProvider>
        <div className="glass-card px-5 py-4">
          <p className="mb-2 text-sm text-ink-70">Outages</p>
          {detail && detail.outages.length > 0 ? (
            <ul className="divide-y divide-fg/10">
              {detail.outages.map((o, i) => (
                <Fragment key={`${o.startMs}`}>
                  {/* Where those an earlier check found begin (#1342): the
                      one it has now may never have failed. */}
                  {i === firstBefore && (
                    <li className="py-2.5 text-xs text-ink-55 first:pt-0">
                      Its check changed {instantLabel(detail.changed!, timezone, zoneTag, timeFormat)}. {detail.outages.length - i === 1 ? "The outage" : "The outages"} below {detail.outages.length - i === 1 ? "is" : "are"} from before.
                    </li>
                  )}
                  <OutageRow outage={o} now={now} timeZone={timezone} zoneTag={zoneTag} isAdmin={isAdmin} appId={app.id} onSaveNote={saveNote} />
                </Fragment>
              ))}
            </ul>
          ) : (
            <HistoryWords detail={detail} failing={failing} none="No outages in the recorded history." />
          )}
        </div>
      </ConfirmProvider>

      {/* How this app is checked — read-only context for the graphs above,
          and an admin's: the household doesn't need the codes (#803). */}
      {isAdmin && (
        <div className="glass-card px-5 py-4">
          <p className="mb-2 text-sm text-ink-70">Check configuration</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-ink-45">Method</dt>
            <dd className="text-ink-80">{checkTypeLabel}</dd>
            <dt className="text-ink-45">Target</dt>
            {/* The endpoint actually checked, with the port the check picks
                (#898, #902); a push check contacts nothing. */}
            {check.type === "push" ? (
              <dd className="text-ink-80">None: it waits to be pinged</dd>
            ) : (
              <dd className="truncate text-ink-80" title={checkTarget(check.url, check.type, check.port)}>
                {checkTarget(check.url, check.type, check.port)}
              </dd>
            )}
            {(check.type === "tcp" || check.type === "dns" || check.type === "tls") && check.port != null && (
              <>
                <dt className="text-ink-45">Port</dt>
                <dd className="tabular-nums text-ink-80">{check.port}</dd>
              </>
            )}
            {check.type === "dns" && (
              <>
                <dt className="text-ink-45">Looks up</dt>
                <dd className="truncate text-ink-80">
                  {check.dnsName?.trim() || `${DNS_PROBE_NAME}, to see that the server answers`}
                </dd>
              </>
            )}
            {(check.type === "http" || check.type === "keyword" || check.type === "json") && (
              <>
                <dt className="text-ink-45">Expected status</dt>
                <dd className="even-figures text-ink-80">
                  {check.expectStatus.trim() === ""
                    ? "Any response counts as up"
                    : check.expectStatus}
                </dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
