"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  QbittorrentDetail as QbittorrentDetailData,
  QbittorrentTorrent,
  TorrentState,
} from "@/lib/services/qbittorrent";
import { Button } from "@/components/admin/ui";
import { formatBytes } from "@/components/widgets/SystemStatsWidget";
import { formatEta, formatSpeed } from "@/lib/format";
import { BUSY, useMonitorAction } from "../actions";
import {
  Dialog,
  Donut,
  EmptyRow,
  GlyphBubble,
  List,
  MoreButton,
  Pill,
  Row,
  Section,
  Stat,
  StatGrid,
  TurnOnActions,
  UsageBar,
  type ChartColor,
  type GlyphName,
  type Tone,
} from "../kit";
import { HistoryCharts } from "../kit/timeline";
import { useRovingFocus } from "@/components/useRovingFocus";

// qBittorrent's page (#513), on the page kit (#508): transfer speeds and
// totals, then every torrent with its progress, sortable, with pause,
// resume and delete when actions are on (#201).

const STATE: Record<TorrentState, { label: string; tone: Tone; glyph: GlyphName }> = {
  downloading: { label: "Downloading", tone: "info", glyph: "download" },
  seeding: { label: "Seeding", tone: "up", glyph: "upload" },
  paused: { label: "Paused", tone: "muted", glyph: "pause" },
  queued: { label: "Queued", tone: "muted", glyph: "clock" },
  checking: { label: "Checking", tone: "warn", glyph: "pulse" },
  stalled: { label: "Stalled", tone: "warn", glyph: "alert" },
  error: { label: "Error", tone: "down", glyph: "error" },
};

// Torrent ordering the list can be sorted by (#231). "Activity" keeps the
// backend's active-first order; "Status" groups by state in this rank so all the
// downloading torrents sit together, then stalled, seeding, paused, and so on.
type SortKey = "activity" | "status" | "name" | "progress";

// "Status" is what the page opens with, so an errored or stalled one is at
// the top, not 10th of 13 (#1398).
const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "status", label: "Status" },
  { key: "activity", label: "Activity" },
  { key: "name", label: "Name" },
  { key: "progress", label: "Progress" },
];

// The order last picked, kept in this browser (#1475).
const SORT_KEY = "ctrlcenter:torrent-sort";
function useSort() {
  const [sortBy, setSortBy] = useState<SortKey>("status");
  useEffect(() => {
    try {
      const kept = SORT_OPTIONS.find((o) => o.key === window.localStorage.getItem(SORT_KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mount
      if (kept) setSortBy(kept.key);
    } catch {
      // Storage refused: nothing was kept.
    }
  }, []);
  const pick = (key: SortKey) => {
    setSortBy(key);
    try {
      window.localStorage.setItem(SORT_KEY, key);
    } catch {
      // As above.
    }
  };
  return [sortBy, pick] as const;
}

// What needs a look first (#798): errored and stalled ones are problems
// since #722, then what's moving.
const STATUS_RANK: Record<TorrentState, number> = {
  error: 0,
  stalled: 1,
  downloading: 2,
  queued: 3,
  checking: 4,
  seeding: 5,
  paused: 6,
};

function sortTorrents(list: QbittorrentTorrent[], key: SortKey): QbittorrentTorrent[] {
  if (key === "activity") return list;
  const sorted = [...list];
  if (key === "status") sorted.sort((a, b) => STATUS_RANK[a.state] - STATUS_RANK[b.state] || b.progress - a.progress);
  else if (key === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
  else sorted.sort((a, b) => b.progress - a.progress);
  return sorted;
}

// A row's buttons, a finger's height on a phone.
const TAP = "min-h-11 md:min-h-0";

// How many torrents show before "Show all".
const SHOWN = 25;

// The line under a torrent's name: its size, and what it's doing.
// The donuts: each state in a fixed order and color, and the four largest
// categories by size with the rest as Other.
const STATE_ORDER: TorrentState[] = ["downloading", "seeding", "stalled", "queued", "checking", "paused", "error"];
const STATE_COLOR: Record<TorrentState, ChartColor> = {
  downloading: 1,
  seeding: 3,
  stalled: 4,
  queued: 5,
  checking: 2,
  paused: "muted",
  error: "down",
};
function categoryParts(torrents: QbittorrentTorrent[]) {
  const sizes = new Map<string, number>();
  for (const t of torrents) sizes.set(t.category || "No category", (sizes.get(t.category || "No category") ?? 0) + t.size);
  const sorted = [...sizes.entries()].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 4);
  const rest = sorted.slice(4).reduce((sum, [, v]) => sum + v, 0);
  return [
    ...top.map(([label, value], i) => ({ label, value, color: (i + 1) as ChartColor, display: formatBytes(value) })),
    ...(rest > 0 ? [{ label: "Other", value: rest, color: "muted" as ChartColor, display: formatBytes(rest) }] : []),
  ];
}

// A torrent's name with a place to wrap after each dot, dash and
// underscore, so on a phone a long one breaks between its parts
// ("Dune.Part.Two.2024." / "2160p…"), not inside one ("2024.216" / "0p…",
// #870). Each part is still cut anywhere when it alone is too wide.
export function breakableName(name: string): ReactNode {
  const parts = name.split(/(?<=[._-])/);
  return parts.length < 2 ? name : parts.map((p, i) => (
    <Fragment key={i}>
      {p}
      {i < parts.length - 1 && <wbr />}
    </Fragment>
  ));
}

function torrentLine(t: QbittorrentTorrent): string {
  const parts = [formatBytes(t.size)];
  if (t.category) parts.unshift(t.category);
  if (t.downSpeed > 0) parts.push(`↓ ${formatSpeed(t.downSpeed)}`);
  if (t.upSpeed > 0) parts.push(`↑ ${formatSpeed(t.upSpeed)}`);
  if ((t.state === "downloading" || t.state === "stalled") && t.eta !== null) parts.push(`${formatEta(t.eta)} left`);
  if (t.state === "seeding") parts.push(`ratio ${t.ratio.toFixed(2)}`);
  if (t.state === "downloading" || t.state === "stalled") parts.push(`${t.seeds} seeds · ${t.peers} peers`);
  if (t.tracker) parts.push(t.tracker);
  return parts.join(" · ");
}

function TorrentRow({
  torrent,
  did,
  error,
  actions,
}: {
  torrent: QbittorrentTorrent;
  // What was just done to it, "Paused" (#1138).
  did?: string;
  // What its last action didn't do, said in its row (#869).
  error?: string | null;
  actions?: {
    busy: ReadonlySet<string>;
    onPauseResume: (t: QbittorrentTorrent) => void;
    onRecheck: (t: QbittorrentTorrent) => void;
    onDelete: (t: QbittorrentTorrent) => void;
  };
}) {
  const state = torrent.missingFiles ? { ...STATE.error, label: "Files missing" } : STATE[torrent.state];
  const busy = actions?.busy.has(torrent.hash) ?? false;
  return (
    <Row
      leading={<GlyphBubble name={state.glyph} tone={state.tone} />}
      primary={breakableName(torrent.name)}
      title={torrent.name}
      secondary={
        <>
          {did && <span className="font-medium text-status-up">{did} · </span>}
          {torrentLine(torrent)}
        </>
      }
      trailing={
        <>
          <Pill tone={state.tone}>{state.label}</Pill>
          <span>{Math.floor(torrent.progress * 100)}%</span>
        </>
      }
      below={
        <>
          {/* The buttons go under the bar where there isn't room for both, as
              on a phone, rather than squeezing it to a stub (#870). */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <UsageBar
              ratio={torrent.progress}
              tone={torrent.state === "error" ? "down" : torrent.state === "stalled" ? "warn" : torrent.state === "paused" ? "muted" : undefined}
              className="h-1 min-w-[10rem] flex-1"
            />
            {actions && (
              <span className="flex shrink-0 gap-2">
                {torrent.state === "error" && (
                  <Button
                    aria-label={`Recheck ${torrent.name}`}
                    variant="ghost"
                    size="sm"
                    className={`${TAP} ${BUSY}`}
                    aria-disabled={busy || undefined}
                    onClick={() => actions.onRecheck(torrent)}
                  >
                    Recheck
                  </Button>
                )}
                <Button
                  aria-label={`${torrent.state === "paused" ? "Resume" : "Pause"} ${torrent.name}`}
                  variant="ghost"
                  size="sm"
                  className={`${TAP} ${BUSY}`}
                  aria-disabled={busy || undefined}
                  onClick={() => actions.onPauseResume(torrent)}
                >
                  {torrent.state === "paused" ? "Resume" : "Pause"}
                </Button>
                <Button
                  aria-label={`Delete ${torrent.name}`}
                  variant="danger"
                  size="sm"
                  className={`${TAP} ${BUSY}`}
                  aria-disabled={busy || undefined}
                  onClick={() => actions.onDelete(torrent)}
                >
                  Delete
                </Button>
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-xs text-status-down [overflow-wrap:anywhere]">
              {error}
            </p>
          )}
        </>
      }
    />
  );
}

// The keep-vs-remove-data delete confirmation (#201): two distinct destructive
// outcomes spelled out rather than hidden behind a checkbox. Focus starts on
// Cancel, so a reflexive Enter backs out (#269).
function DeleteTorrentModal({
  torrent,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  torrent: QbittorrentTorrent;
  busy: boolean;
  // Said here too: the dialog stays, over the row that says it (#869).
  error: string | null;
  onConfirm: (deleteFiles: boolean) => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      title="Delete torrent"
      alert
      onClose={() => {
        if (!busy) onCancel();
      }}
      initialFocus={cancelRef}
      description={
        <>
          Remove <span className="text-ink-80">{torrent.name}</span> from qBittorrent. Choose whether to also delete the
          files it downloaded — deleting the data can’t be undone.
        </>
      }
    >
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Button variant="primary" className={BUSY} aria-disabled={busy || undefined} onClick={() => onConfirm(false)}>
          Remove torrent, keep files
        </Button>
        <Button variant="danger" className={BUSY} aria-disabled={busy || undefined} onClick={() => onConfirm(true)}>
          Delete torrent and data
        </Button>
      </div>
      <div className="flex justify-end">
        <Button ref={cancelRef} variant="ghost" size="sm" className={BUSY} aria-disabled={busy || undefined} onClick={() => !busy && onCancel()}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}

export default function QbittorrentDetail({
  data,
  actionsAllowed,
  onActed,
}: {
  data: QbittorrentDetailData;
  actionsAllowed: boolean;
  onActed?: () => void;
}) {
  const { busy, error: actionError, failed, done, run } = useMonitorAction(onActed);
  const [pendingDelete, setPendingDelete] = useState<QbittorrentTorrent | null>(null);
  const [sortBy, setSortBy] = useSort();
  // One Tab stop for the sort, on the one in use, and the arrows within it
  // (#1087), as ChipGroup's.
  const sortRove = useRovingFocus();
  const [all, setAll] = useState(false);

  // Actions render only when the integration's opt-in is on (#201).
  const actions = actionsAllowed
    ? {
        busy,
        onPauseResume: (t: QbittorrentTorrent) => {
          const action = t.state === "paused" ? "resume" : "pause";
          return run(t.hash, { service: "qbittorrent" as const, action, hash: t.hash }, `${action} ${t.name}`);
        },
        onRecheck: (t: QbittorrentTorrent) =>
          run(t.hash, { service: "qbittorrent" as const, action: "recheck", hash: t.hash }, `recheck ${t.name}`),
        onDelete: (t: QbittorrentTorrent) => !busy.has(t.hash) && setPendingDelete(t),
      }
    : undefined;

  const confirmDelete = async (deleteFiles: boolean) => {
    if (!pendingDelete) return;
    const ok = await run(
      pendingDelete.hash,
      { service: "qbittorrent", action: "delete", hash: pendingDelete.hash, deleteFiles },
      deleteFiles ? `delete ${pendingDelete.name} and its files` : `remove ${pendingDelete.name}`
    );
    if (ok) setPendingDelete(null);
  };

  const s = data.session;
  const c = data.counts;
  const sorted = sortTorrents(data.torrents, sortBy);
  // One just acted on stays on show, the keyboard on it: paused, it moves
  // down a list sorted by status, past the end of a long one.
  const listed = all ? sorted : sorted.filter((t, i) => i < SHOWN || t.hash === done?.key || busy.has(t.hash));
  // A failure is said in the row it was for, or here when that row isn't
  // on show. What an action did is said in both, as one deleted is gone.
  const failedListed = listed.some((t) => t.hash === failed);
  // With one failing or stalled as the page opens, the torrents come before
  // the charts, which it was a screen under (#1475). Not as one starts to: the
  // page would move under the reader.
  const [torrentsFirst] = useState(() => c.errored + c.stalled > 0);
  const charts = torrentsFirst ? "order-last" : "max-md:order-last";
  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Download"
          value={formatSpeed(data.downSpeed)}
          hint={`${formatBytes(s.sessionDown)} this session · ${formatBytes(s.allTimeDown)} in all`}
        />
        <Stat
          label="Upload"
          value={formatSpeed(data.upSpeed)}
          hint={`${formatBytes(s.sessionUp)} this session · ${formatBytes(s.allTimeUp)} in all`}
        />
        <Stat
          label="Ratio"
          value={s.ratio !== null ? s.ratio.toFixed(2) : "—"}
          hint={s.freeSpace !== null ? `${formatBytes(s.freeSpace)} free on disk` : undefined}
        />
        <Stat
          label="Torrents"
          value={c.total}
          // Amber, as the deck and the Overview call errored torrents worth
          // a look (#722), and what made it so said first, where a phone
          // still shows it (#870).
          tone={c.errored > 0 ? "warn" : undefined}
          hint={[
            c.errored ? `${c.errored} errored` : null,
            c.stalled ? `${c.stalled} stalled` : null,
            `${c.downloading} downloading`,
            `${c.seeding} seeding`,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      </StatGrid>

      {/* On a phone the charts always come after the torrents, which were
          several screens down under them (#1398). */}
      <div className={charts}>
        <HistoryCharts
          charts={[
            {
              title: "Speed",
              metrics: [
                { key: "down", label: "Download", color: 1 },
                { key: "up", label: "Upload", color: 3 },
              ],
              format: formatSpeed,
              steps: "binary",
            },
          ]}
        />
      </div>

      {c.total > 0 && (
        <div className={`grid gap-6 lg:grid-cols-2 ${charts}`}>
          <Section title="By state" description="What the torrents are doing now.">
            <Donut
              label="Torrents by state"
              center={String(c.total)}
              caption={c.total === 1 ? "torrent" : "torrents"}
              parts={STATE_ORDER.map((st) => ({
                label: STATE[st].label,
                value: data.torrents.filter((t) => t.state === st).length,
                color: STATE_COLOR[st],
              })).filter((p) => p.value > 0)}
            />
          </Section>
          <Section title="By category" description="How much each category holds on disk.">
            <Donut
              label="Size by category"
              center={formatBytes(data.torrents.reduce((sum, t) => sum + t.size, 0))}
              caption="in all"
              parts={categoryParts(data.torrents)}
            />
          </Section>
        </div>
      )}

      <Section
        title="Torrents"
        count={data.torrents.length}
        description={
          actionError && !failedListed ? (
            <span role="alert" className="text-status-down">
              {actionError}
            </span>
          ) : done ? (
            <span className="font-medium text-status-up">{done.said}</span>
          ) : !actionsAllowed && data.torrents.length > 0 ? (
            // It said nothing of its actions while they were off (#988).
            <TurnOnActions>to pause, resume, recheck or delete torrents here.</TurnOnActions>
          ) : data.torrents.length > 0 ? (
            // Always a line here, so the list doesn't jump as it changes.
            "Pause, resume or delete a torrent, or recheck one with an error."
          ) : undefined
        }
        actions={
          data.torrents.length > 1 && (
            <div role="group" aria-label="Sort torrents" {...sortRove.props} className="flex flex-wrap items-center gap-1 text-xs">
              {sortRove.hint}
              <span aria-hidden="true" className="text-ink-55">
                Sort by
              </span>
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-rove-item
                  aria-pressed={sortBy === opt.key}
                  onClick={() => setSortBy(opt.key)}
                  className={`${TAP} marks-chosen rounded-full px-2.5 py-1 transition-colors ${
                    sortBy === opt.key ? "bg-fg/10 text-ink-90" : "text-ink-55 hover:text-ink-85"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )
        }
        flush
      >
        <p role="status" className="sr-only">
          {done?.said}
        </p>
        {sorted.length > 0 ? (
          <List>
            {listed.map((t) => (
              // By its hash alone: with its place too, one that moved was
              // drawn anew, and lost the keyboard's place on its button.
              <TorrentRow
                key={t.hash}
                torrent={t}
                actions={actions}
                did={t.hash === done?.key ? done.did : undefined}
                error={t.hash === failed ? actionError : null}
              />
            ))}
          </List>
        ) : (
          <EmptyRow>No torrents.</EmptyRow>
        )}
        {sorted.length > SHOWN && <MoreButton expanded={all} total={sorted.length} onToggle={() => setAll((v) => !v)} />}
      </Section>

      {pendingDelete && (
        <DeleteTorrentModal
          torrent={pendingDelete}
          busy={busy.has(pendingDelete.hash)}
          error={failed === pendingDelete.hash ? actionError : null}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
