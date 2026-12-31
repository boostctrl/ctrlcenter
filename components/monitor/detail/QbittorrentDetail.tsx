"use client";

import { Fragment, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { integrationPath } from "@/lib/admin-nav";
import type {
  QbittorrentDetail as QbittorrentDetailData,
  QbittorrentTorrent,
  TorrentState,
} from "@/lib/services/qbittorrent";
import { Button } from "@/components/admin/ui";
import { formatBytes } from "@/components/widgets/SystemStatsWidget";
import { formatEta, formatSpeed } from "@/lib/format";
import { TORRENT_SORTS, torrentSortCookie, torrentSortFrom, torrentSortIn, type TorrentSort } from "@/lib/torrent-sort";
import { BUSY, useMonitorAction } from "../actions";
import {
  Dialog,
  Donut,
  EmptyRow,
  GlyphBubble,
  List,
  MoreButton,
  Notices,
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
import { useIsPhone } from "@/components/useIsLarge";
import { useRovingFocus } from "@/components/useRovingFocus";
import { useHeldRows, useInUse } from "./held-rows";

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

const SORT_LABELS: Record<TorrentSort, string> = { status: "Status", activity: "Activity", name: "Name", progress: "Progress" };

// The order last picked, kept in this browser (#1475). `sent`: the one the
// server read there.
function useSort(sent: TorrentSort) {
  const [sortBy, setSortBy] = useState(() => (typeof document === "undefined" ? sent : torrentSortFrom(torrentSortIn(document.cookie) ?? sent)));
  const pick = (sort: TorrentSort) => {
    setSortBy(sort);
    document.cookie = torrentSortCookie(sort, window.location.protocol === "https:");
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

function sortTorrents(list: QbittorrentTorrent[], key: TorrentSort): QbittorrentTorrent[] {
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
const sizeOf = (categories: QbittorrentDetailData["categories"]) => categories.reduce((sum, c) => sum + c.size, 0);
function categoryParts(categories: QbittorrentDetailData["categories"]) {
  const rest = sizeOf(categories.slice(4));
  return [
    ...categories.slice(0, 4).map((c, i) => ({ label: c.name || "No category", value: c.size, color: (i + 1) as ChartColor, display: formatBytes(c.size) })),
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
  sort = "status",
  vpnPort,
  actionsAllowed,
  onActed,
}: {
  data: QbittorrentDetailData;
  // Said where it's put right, with the way to the Gluetun it's behind.
  vpnPort?: { id: string; says: string; fix: string };
  sort?: TorrentSort;
  actionsAllowed: boolean;
  onActed?: () => void;
}) {
  const { busy, error: actionError, failed, done, run } = useMonitorAction(onActed);
  const [pendingDelete, setPendingDelete] = useState<QbittorrentTorrent | null>(null);
  const [sortBy, setSortBy] = useSort(sort);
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
  // In the order it had while it's in use, and as long as one says what was
  // done to it: paused, that one went to the end of a list by status, off a
  // phone's screen, and another's Delete was where its Pause had been.
  const use = useInUse<HTMLDivElement>();
  const acted = busy.size > 0 || done !== null;
  const keyed = (t: QbittorrentTorrent) => ({ id: t.hash, name: t.hash, torrent: t });
  const rows = useHeldRows(
    listed.map((t) => ({ item: keyed(t), before: [] })),
    data.torrents.map(keyed),
    { inUse: use.inUse || acted, pressing: true, picked: JSON.stringify([sortBy, all]), sorted: true }
  ).filter((r) => !r.gone);
  // A failure is said in the row it was for, or here when that row isn't
  // on show. What an action did is said in both, as one deleted is gone.
  const failedListed = rows.some((r) => r.item.id === failed);
  // With one failing or stalled as the page opens, the torrents come before
  // the charts, which it was a screen under (#1475). Not as one starts to: the
  // page would move under the reader.
  const [wrong] = useState(() => c.errored + c.stalled > 0);
  // On a phone they always do: they were several screens down (#1398). In
  // the page's own order and not by the stylesheet alone, as the keyboard and
  // a screen reader go by that: Tab went to the charts' buttons, far down, and
  // back up to the list (#1475). The stylesheet has it so until the page is up.
  const torrentsFirst = useIsPhone() || wrong;
  const charts = (
    <Fragment key="charts">
      <div className="max-md:order-last">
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
        <div className="grid gap-6 max-md:order-last lg:grid-cols-2">
          <Section title="By state" description="What the torrents are doing now.">
            <Donut
              label="Torrents by state"
              center={String(c.total)}
              caption={c.total === 1 ? "torrent" : "torrents"}
              parts={STATE_ORDER.map((st) => ({
                label: STATE[st].label,
                value: data.states[st] ?? 0,
                color: STATE_COLOR[st],
              })).filter((p) => p.value > 0)}
            />
          </Section>
          <Section title="By category" description="How large each category's torrents are, once downloaded.">
            <Donut
              label="Size by category"
              center={formatBytes(sizeOf(data.categories))}
              caption="in all"
              parts={categoryParts(data.categories)}
            />
          </Section>
        </div>
      )}
    </Fragment>
  );
  const torrents = (
    <Section
      key="torrents"
      title="Torrents"
      count={c.total}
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
            {TORRENT_SORTS.map((key) => (
              <button
                key={key}
                type="button"
                data-rove-item
                aria-pressed={sortBy === key}
                onClick={() => setSortBy(key)}
                className={`${TAP} marks-chosen rounded-full px-2.5 py-1 transition-colors ${
                  sortBy === key ? "bg-fg/10 text-ink-90" : "text-ink-55 hover:text-ink-85"
                }`}
              >
                {SORT_LABELS[key]}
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
      <div {...use.props}>
        {sorted.length > 0 ? (
          <List>
            {rows.map(({ item: { torrent: t } }) => (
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
      </div>
      {sorted.length > SHOWN && <MoreButton expanded={all} total={sorted.length} of={c.total} onToggle={() => setAll((v) => !v)} />}
    </Section>
  );
  return (
    <div className="flex flex-col gap-6">
      {vpnPort && (
        <Section title="Forwarded port" flush>
          <Notices
            items={[
              {
                tone: "warn",
                message: vpnPort.says,
                detail: (
                  <>
                    {vpnPort.fix}{" "}
                    <Link href={integrationPath(vpnPort.id)} className="underline underline-offset-2 hover:text-fg">
                      See the VPN
                    </Link>
                  </>
                ),
              },
            ]}
          />
        </Section>
      )}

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

      {torrentsFirst ? [torrents, charts] : [charts, torrents]}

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
