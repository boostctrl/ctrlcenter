"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { MonitorSnapshot } from "@/lib/monitor";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";
import { SERVICE_META } from "@/lib/services/ids";
import { combinedStreams, STREAM_SERVICES, type StreamsView } from "@/lib/streams";
import { usePolling } from "@/components/usePolling";
import { EmptyRow, Glyph, List, Section, Stat, StatGrid } from "./kit";
import StreamRow from "./detail/StreamRow";

// The Streams page (#721): every stream playing now across Plex, Tautulli
// and Jellyfin in one list, each saying where it plays from and whether it
// plays Direct, is Direct Streamed or is Transcoded, and why. Seeded with
// the server's read, then kept fresh from /api/monitor at the quickest of
// the three services' live rates.
const LIVE_MS = Math.min(...STREAM_SERVICES.map((t) => SERVICE_META[t].liveMs));

const and = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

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

  const { streams, total, transcoding, unread, any } = view;
  const paused = streams.filter((s) => s.paused).length;
  const servers = new Set(streams.map((s) => s.source.id)).size;
  return (
    <>
      <div className="flex flex-col gap-5">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-50">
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
          <div className="min-w-0">
            <h1 className="truncate text-3xl font-bold tracking-tight">Streams</h1>
            <p className="text-sm text-ink-50">Everything playing now on Plex, Tautulli and Jellyfin</p>
          </div>
        </div>
      </div>

      {!any ? (
        <section className="glass-card flex flex-col items-center gap-4 px-6 py-16 text-center [--surface-lift:0px]">
          <h2 className="text-lg font-semibold text-ink-90">Nothing to read streams from</h2>
          <p className="max-w-md text-sm text-ink-55">
            Connect Plex, Tautulli or Jellyfin on the Integrations page, and what they play shows here.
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
              className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-ink-85"
            >
              <span className="mt-0.5 shrink-0 text-status-warning">
                <Glyph name="alert" />
              </span>
              <span>
                Couldn’t read {and(unread)} just now, so {unread.length === 1 ? "its" : "their"} streams aren’t counted
                here.
              </span>
            </p>
          )}
          <StatGrid>
            <Stat
              label="Streaming now"
              value={total}
              hint={total === 0 ? "Nobody is watching" : paused ? `${paused} paused` : "All playing"}
            />
            <Stat
              label="Transcoding"
              value={transcoding}
              tone={transcoding > 0 ? "info" : undefined}
              hint={transcoding === 0 ? "Nothing is being converted" : "The server is converting these"}
            />
            <Stat
              label="Direct"
              value={total - transcoding}
              hint="Direct Play or Direct Stream"
            />
            <Stat
              label="Servers"
              value={servers}
              hint={total === 0 ? "None playing" : servers === 1 ? "Playing from one" : `Playing from ${servers}`}
            />
          </StatGrid>

          <Section
            title="Now playing"
            count={total}
            description="Direct Play sends the file as it is. Direct Stream copies its video and audio into a container the player takes. Transcode converts it, for the reasons each stream gives."
            flush
          >
            {streams.length > 0 ? (
              <>
                <List>
                  {streams.map((s, i) => (
                    <StreamRow key={`${s.source.id}-${s.user}-${s.title}-${i}`} s={{ ...s, source: s.source.label }} />
                  ))}
                </List>
                {/* Each service lists its first few; the count is every stream. */}
                {total > streams.length && (
                  <p className="px-5 py-3 text-sm text-ink-55">{total - streams.length} more not listed.</p>
                )}
              </>
            ) : (
              <EmptyRow>Nobody is watching right now.</EmptyRow>
            )}
          </Section>
        </div>
      )}
    </>
  );
}
