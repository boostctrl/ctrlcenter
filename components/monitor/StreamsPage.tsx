"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { MonitorSnapshot } from "@/lib/monitor";
import { INTEGRATIONS_PATH, integrationPath } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";
import { SERVICE_META } from "@/lib/services/ids";
import { combinedStreams, COUNTED_STREAM_SERVICES, STREAM_SERVICES, type StreamsView, type UnreadTrouble } from "@/lib/streams";
import { bitrateSaid } from "@/lib/stream-details";
import { METHOD_LABELS } from "@/lib/stream-method";
import { usePolling } from "@/components/usePolling";
import { EmptyRow, Glyph, GlyphBubble, List, Pill, Row, Section, Stat, StatGrid } from "./kit";
import StreamRow, { StreamFacts } from "./detail/StreamRow";

// The Streams page (#721): every stream playing now across Plex, Tautulli
// and Jellyfin in one list, each saying where it plays from and whether it
// plays Direct, is Direct Streamed or is Transcoded, and why; Emby's by what's
// playing alone, and said to be (#1116, #1482). Seeded with the server's read, then kept
// fresh from /api/monitor at the quickest of the services' live rates.
const LIVE_MS = Math.min(...[...STREAM_SERVICES, ...COUNTED_STREAM_SERVICES].map((t) => SERVICE_META[t].liveMs));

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
export function unreadSaid(unread: StreamsView["unread"]): string {
  return (Object.keys(WHY) as UnreadTrouble[])
    .flatMap((trouble) => {
      const names = unread.filter((u) => u.trouble === trouble).map((u) => u.label);
      if (names.length === 0) return [];
      const one = names.length === 1;
      return [`${WHY[trouble](and(names), one)}, so ${one ? "its" : "their"} streams aren’t counted here.`];
    })
    .join(" ");
}

// Those that did answer, and don't now.
export const oldSaid = (old: string[]): string =>
  `${and(old)} can’t be read just now, so ${old.length === 1 ? "its" : "their"} streams are as they were when ${old.length === 1 ? "it" : "they"} last answered.`;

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

  const { streams, total, transcoding, paused, unsaid, bandwidth, unread, old, counted, more, same, any } = view;
  const playing = counted.filter((c) => c.streams > 0);
  const servers = new Set([...streams.map((s) => s.source.id), ...playing.map((c) => c.id)]).size;
  // A server lists its first few, and then says how many more it plays.
  const lists = (id: string) => playing.some((c) => c.id === id && c.playing.length > 0) || streams.some((s) => s.source.id === id);
  const rest = (of: (id: string) => boolean) =>
    more
      .filter((m) => of(m.id))
      .map((m) => (
        <li key={`${m.id}-more`} className="px-5 py-3 text-sm text-ink-55">
          {m.streams} {lists(m.id) ? "more on" : "on"} {m.label}, not listed.
        </li>
      ));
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
        <div className="flex min-w-0 items-center gap-4">
          <span className="glass-card flex h-14 w-14 shrink-0 items-center justify-center text-ink-80 [--surface-lift:0px]">
            <Glyph name="play" className="h-7 w-7" />
          </span>
          <div className="on-page min-w-0">
            <h1 className="text-3xl font-bold tracking-tight">Streams</h1>
            <p className="text-sm text-ink-50">What&apos;s playing now on your media servers</p>
          </div>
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
          {(unread.length > 0 || old) && (
            <p
              role="status"
              className="page-control flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-ink-85 [--control-color:var(--status-warning)] [--control-ink:10%]"
            >
              <span className="mt-0.5 shrink-0 text-status-warning">
                <Glyph name="alert" />
              </span>
              <span>{[unreadSaid(unread), old && oldSaid(old)].filter(Boolean).join(" ")}</span>
            </p>
          )}
          <StatGrid across={bandwidth ? 5 : 4}>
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
              value={servers}
              hint={total === 0 ? "None playing" : servers === 1 ? "Playing from one" : `Playing from ${servers}`}
            />
            {/* Only what's said: a server may leave some out, or all (#802). */}
            {bandwidth && (
              <Stat
                label="Bandwidth"
                value={bitrateSaid(bandwidth.kbps).split(" ")[0]}
                unit={bitrateSaid(bandwidth.kbps).split(" ")[1]}
                hint={bandwidth.streams >= total ? "Across every stream" : `Of ${bandwidth.streams} ${bandwidth.streams === 1 ? "stream" : "streams"} · ${total - bandwidth.streams} unknown`}
              />
            )}
          </StatGrid>

          <Section
            title="Now playing"
            count={total}
            // Said of the streams listed, and only with some (#1116's try-out).
            description={
              streams.length > 0
                ? "Direct Play sends the file as it is. Direct Stream copies its video and audio into a container the player takes. Transcode converts it, for the reasons each stream gives."
                : undefined
            }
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
                <List>
                  {playing.flatMap((c) => [
                    ...c.playing.map((t, i) => (
                      <Row
                        key={`${c.id}-${i}`}
                        leading={<GlyphBubble name={t.paused ? "pause" : "play"} tone={t.paused ? "muted" : "up"} />}
                        primary={t.title}
                        title={t.title}
                        secondary={`${c.label} · ${t.paused ? "Paused" : "Playing"}`}
                        trailing={t.method && <Pill tone="info">{METHOD_LABELS[t.method]}</Pill>}
                        below={t.details && <StreamFacts details={t.details} />}
                      />
                    )),
                    ...(lists(c.id) ? rest((id) => id === c.id) : []),
                  ])}
                  {streams.flatMap((s, i) => [
                    <StreamRow key={`${s.source.id}-${s.user}-${s.title}-${i}`} s={{ ...s, source: s.source.label }} />,
                    ...(s.source.id === streams[i + 1]?.source.id ? [] : rest((id) => id === s.source.id)),
                  ])}
                  {rest((id) => !lists(id))}
                </List>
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
