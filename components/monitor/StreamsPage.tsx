"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import type { MonitorSnapshot } from "@/lib/monitor";
import { INTEGRATIONS_PATH, integrationPath } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";
import { SERVICE_META } from "@/lib/services/ids";
import { combinedStreams, COUNTED_STREAM_SERVICES, STREAM_SERVICES, type StreamsView, type UnreadTrouble } from "@/lib/streams";
import { bandwidthSaid, bitrateSaid } from "@/lib/stream-details";
import { usePolling } from "@/components/usePolling";
import { useNow } from "@/components/useNow";
import { EmptyRow, Glyph, List, MoreButton, Section, Stat, StatGrid, StatusPill, useMounted } from "./kit";
import { sinceLabel } from "./state";
import StreamRow, { converterSaid, STREAMS_SHOWN, TitleRow } from "./detail/StreamRow";

// The Streams page (#721): every stream playing now across Plex, Tautulli
// and Jellyfin in one list, each saying where it plays from and whether it
// plays Direct, is Direct Streamed or is Transcoded, and why; Emby's by what's
// playing alone, and said to be (#1116, #1482). Seeded with the server's read, then kept
// fresh from /api/monitor at the quickest of the services' live rates.
const LIVE_MS = Math.min(...[...STREAM_SERVICES, ...COUNTED_STREAM_SERVICES].map((t) => SERVICE_META[t].liveMs));

// How often "updated 8s ago" is said again between the reads.
const CLOCK_MS = 5_000;

const and = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// Why a server's streams aren't counted, by what kept them out: only one
// out of reach may come back by itself; a refused key won't (#1159).
const WHY: Record<UnreadTrouble, (names: string, one: boolean) => string> = {
  unreachable: (names) => `Couldn’t reach ${names} just now`,
  refused: (names) => `${names} refused the sign-in`,
  wrong: (names, one) => `${names} didn’t answer as ${one ? "it" : "they"} should`,
  other: (names) => `Couldn’t read ${names}`,
};
export function unreadSaid(unread: StreamsView["unread"], now: number | null): string {
  return (Object.keys(WHY) as UnreadTrouble[])
    .flatMap((trouble) => {
      const names = unread.filter((u) => u.trouble === trouble).map((u) => (u.at !== undefined && now !== null ? `${u.label} (last read ${sinceLabel(now - u.at)})` : u.label));
      if (names.length === 0) return [];
      const one = names.length === 1;
      return [`${WHY[trouble](and(names), one)}, so ${one ? "its" : "their"} streams aren’t counted here.`];
    })
    .join(" ");
}

export default function StreamsPage({ initial }: { initial: StreamsView }) {
  const [view, setView] = useState(initial);
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/monitor", { signal });
      if (!res.ok) return;
      const snapshot = (await res.json()) as MonitorSnapshot;
      if (!signal.aborted) setView(combinedStreams(snapshot));
    } catch {
      // Network blip: the next poll tries again.
    }
  }, []);
  usePolling(load, LIVE_MS, { immediate: false });
  const clock = useNow(CLOCK_MS);
  const now = useMounted() ? clock : null;
  // The servers whose every stream is shown.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const { streams, total, transcoding, paused, unsaid, bandwidth, unread, counted, more, same, any, readAt } = view;
  const playing = counted.filter((c) => c.streams > 0);
  const from = new Set([...streams.map((s) => s.source.id), ...playing.map((c) => c.id)]).size;
  // Each server's together, Emby's first: the first few, the rest on asking,
  // and how many more it plays than it's kept (#1482).
  const unknown = bandwidth !== undefined;
  const servers = [
    ...playing.map((c) => ({ id: c.id, label: c.label, rows: c.playing.map((t, i): ReactNode => <TitleRow key={`${c.id}-${i}`} t={t} source={c.label} unknown={unknown && !t.details?.kbps} />) })),
    ...[...new Map(streams.map((s) => [s.source.id, s.source.label]))].map(([id, label]) => ({
      id,
      label,
      rows: streams
        .filter((s) => s.source.id === id)
        .map((s, i): ReactNode => <StreamRow key={`${id}-${s.user}-${s.title}-${i}`} s={{ ...s, source: label }} unknown={unknown && !s.details?.kbps} />),
    })),
  ];
  // One that counts streams it lists none of comes last.
  const listed = [...servers.filter((s) => s.rows.length > 0), ...more.filter((m) => !servers.some((s) => s.id === m.id && s.rows.length > 0)).map((m) => ({ id: m.id, label: m.label, rows: [] }))];
  const rowsOf = ({ id, label, rows }: (typeof listed)[number]): ReactNode[] => {
    const rest = more.find((m) => m.id === id)?.streams ?? 0;
    const long = rows.length > STREAMS_SHOWN;
    const open = opened.has(id);
    return [
      ...(open || !long ? rows : rows.slice(0, STREAMS_SHOWN)),
      long && (
        <li key={`${id}-all`}>
          <MoreButton expanded={open} total={rows.length} of={rows.length + rest} on={label} onToggle={() => toggle(id)} />
        </li>
      ),
      rest > 0 && (open || !long) && (
        <li key={`${id}-more`} className="px-5 py-3 text-sm text-ink-55">
          {rest} {rows.length > 0 ? "more on" : "on"} {label}, not listed.
        </li>
      ),
    ];
  };
  const legend = [
    streams.length > 0 && "Direct Play sends the file as it is. Direct Stream copies its video and audio into a container the player takes. Transcode converts it, for the reasons each stream gives.",
    converterSaid([...streams, ...playing.flatMap((c) => c.playing)].map((s) => s.details)),
  ].filter(Boolean);
  return (
    <>
      <div className="flex flex-col gap-5">
        <nav aria-label="Breadcrumb" className="on-page text-sm text-ink-50">
          <Link href={INTEGRATIONS_PATH} className="transition-colors hover:text-ink-80">
            Integrations
          </Link>
          <span aria-hidden className="mx-2 text-ink-30">/</span>
          <span aria-current="page" className="text-ink-70">
            Streams
          </span>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-4">
            <span className="glass-card flex h-14 w-14 shrink-0 items-center justify-center text-ink-80 [--surface-lift:0px]">
              <Glyph name="play" className="h-7 w-7" />
            </span>
            <div className="on-page min-w-0">
              <h1 className="text-3xl font-bold tracking-tight">Streams</h1>
              <p className="text-sm text-ink-50">What&apos;s playing now on your media servers</p>
            </div>
          </div>
          {/* As each server's own page has it. */}
          {(readAt !== null || unread.length > 0) && (
            <StatusPill state={readAt === null ? "unreachable" : "live"} level={unread.length > 0 ? "warn" : null} updatedAt={readAt} now={now === null ? null : Math.max(now, readAt ?? 0)} />
          )}
        </div>
      </div>

      {!any ? (
        <section className="glass-card flex flex-col items-center gap-4 px-6 py-16 text-center [--surface-lift:0px]">
          <h2 className="text-lg font-semibold text-ink-90">Nothing to read streams from</h2>
          <p className="max-w-md text-sm text-ink-55">
            Connect Plex, Tautulli, Jellyfin or Emby on the Integrations page, and what they play shows here.
          </p>
          <Link href={INTEGRATIONS_PATH} className={buttonClasses("ghost", "sm")}>
            Go to Integrations
          </Link>
        </section>
      ) : (
        <div className="flex flex-col gap-6">
          {unread.length > 0 && (
            <p
              role="status"
              className="page-control flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-ink-85 [--control-color:var(--status-warning)] [--control-ink:10%]"
            >
              <span className="mt-0.5 shrink-0 text-status-warning">
                <Glyph name="alert" />
              </span>
              <span>{unreadSaid(unread, now)}</span>
            </p>
          )}
          <StatGrid across={total > 0 ? 5 : 4}>
            <Stat
              label="Streaming now"
              value={total}
              // Not "nobody" of a server it couldn't read (#1116's try-out).
              hint={total === 0 ? (unread.length > 0 ? "None that could be read" : "Nobody is watching") : paused ? `${paused} paused` : "All playing"}
            />
            <Stat
              label="Transcoding"
              value={transcoding}
              tone={transcoding > 0 ? "info" : undefined}
              hint={transcoding === 0 ? "Nothing converted" : "Being converted"}
            />
            <Stat
              label="Direct"
              value={total - transcoding - unsaid}
              hint={unsaid > 0 ? `Not converted · ${unsaid} unknown` : "Not converted"}
            />
            <Stat
              label="Servers"
              value={from}
              hint={total === 0 ? "None playing" : from === 1 ? "Playing from one" : `Playing from ${from}`}
            />
            {/* Only what's said: a server may leave some out, or all (#802). */}
            {total > 0 && (
              <Stat
                label="Bandwidth"
                value={bandwidth ? bitrateSaid(bandwidth.kbps).split(" ")[0] : "Unknown"}
                unit={bandwidth && bitrateSaid(bandwidth.kbps).split(" ")[1]}
                hint={bandwidth ? bandwidthSaid(bandwidth, total) : from === 1 ? "Its server doesn't say" : "Their servers don't say"}
              />
            )}
          </StatGrid>

          <Section
            title="Now playing"
            count={total}
            // Said of the streams listed, and only with some (#1116's try-out).
            description={legend.length > 0 ? legend.join(" ") : undefined}
            flush
          >
            {total > 0 ? (
              <>
                {/* Emby's, first, as the figures above count them (#1116's
                    try-out: a grey line under the rows): each Emby,
                    opening it, with what it plays. */}
                {playing.length > 0 && (
                  <p className="border-b border-fg/10 px-5 py-3 text-sm text-ink-70">
                    {playing.map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && " · "}
                        <Link
                          href={integrationPath(c.id)}
                          className="font-medium text-ink-90 underline decoration-fg/30 underline-offset-2 hover:decoration-fg/60"
                        >
                          {c.label}
                        </Link>
                        {": "}
                        {[`${c.streams} ${c.streams === 1 ? "stream" : "streams"}`, c.transcoding > 0 ? `${c.transcoding} transcoding` : null, c.paused > 0 ? `${c.paused} paused` : null]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    ))}
                    . Listed by title, as who&apos;s watching isn&apos;t read from {playing.length === 1 ? "it" : "them"}.
                  </p>
                )}
                <List>{listed.flatMap(rowsOf)}</List>
              </>
            ) : (
              <EmptyRow>{unread.length > 0 ? "Nothing playing on the servers that could be read." : "Nobody is watching right now."}</EmptyRow>
            )}
          </Section>
          {same.length > 0 && (
            <p className="on-page text-sm text-ink-60">
              {same.map((s) => `${s.label} reads the same server as ${s.as}`).join(", and ")}: what it plays is counted once.
            </p>
          )}
        </div>
      )}
    </>
  );
}
