"use client";

import { useState } from "react";
import type { JellyfinDetail as JellyfinDetailData } from "@/lib/services/jellyfin";
import { useNow } from "@/components/useNow";
import { EmptyRow, GlyphBubble, List, MoreButton, Notices, Pill, Poster, Row, Section, Stat, StatGrid, UsageBar, ago, useMounted } from "../kit";
import type { GlyphName } from "../kit/glyphs";
import { HistoryCharts } from "../kit/timeline";

// Jellyfin's page (#545), on the page kit (#508): who's watching now, and
// whether the server is transcoding it; then its libraries, what was added
// lately with its artwork, its version, and the scheduled tasks that failed.

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// How many recent additions show before "Show all", about the height of
// the libraries beside them.
const RECENT_SHOWN = 6;

const LIBRARY: Record<string, { glyph: GlyphName; noun: string }> = {
  movies: { glyph: "film", noun: "movies" },
  tvshows: { glyph: "tv", noun: "shows" },
  music: { glyph: "pulse", noun: "albums" },
  books: { glyph: "box", noun: "books" },
  musicvideos: { glyph: "film", noun: "videos" },
  homevideos: { glyph: "camera", noun: "videos" },
  boxsets: { glyph: "box", noun: "collections" },
};

// An item's poster goes through CtrlCenter (its address needs the key).
const posterOf = (integration: string, item: string | null) =>
  item ? `/api/monitor/jellyfin/image?integration=${encodeURIComponent(integration)}&item=${item}` : undefined;

export default function JellyfinDetail({ id, data }: { id: string; data: JellyfinDetailData }) {
  const mounted = useMounted();
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  const [allRecent, setAllRecent] = useState(false);
  const paused = data.sessions.filter((s) => s.paused).length;
  const items = data.libraries.reduce((n, l) => n + (l.count ?? 0), 0);

  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Streaming now"
          value={data.streamCount}
          hint={data.streamCount === 0 ? "Nobody is watching" : paused ? `${paused} paused` : "All playing"}
        />
        <Stat
          label="Transcoding"
          value={data.transcodeCount}
          hint={data.transcodeCount === 0 ? "Everything plays direct" : "The server is converting these"}
        />
        <Stat
          label="In the libraries"
          value={items.toLocaleString()}
          hint={`${data.libraries.length} ${data.libraries.length === 1 ? "library" : "libraries"}`}
        />
        <Stat
          label="Version"
          value={data.version || "?"}
          tone={data.updateAvailable ? "warn" : undefined}
          hint={data.updateAvailable && data.latest ? `${data.latest} is out` : data.latest ? "Up to date" : data.serverName || "Jellyfin"}
        />
      </StatGrid>

      <HistoryCharts
        charts={[
          {
            title: "Streams",
            metrics: [
              { key: "streams", label: "Streams", color: 1 },
              { key: "transcodes", label: "Transcoding", color: 2 },
            ],
            format: count,
          },
        ]}
      />

      {data.failedTasks.length > 0 && (
        <Section title="Scheduled tasks that failed" count={data.failedTasks.length} flush>
          <Notices
            items={data.failedTasks.map((t) => ({
              tone: "down",
              label: t.at !== null && now !== null ? ago(t.at, now) : "Failed",
              message: `${t.name}: ${t.error}`,
            }))}
          />
        </Section>
      )}

      <Section title="Now playing" count={data.streamCount} flush>
        {data.sessions.length > 0 ? (
          <>
            <List>
              {data.sessions.map((s, i) => (
                <Row
                  key={`${s.user}-${s.title}-${i}`}
                  leading={<GlyphBubble name={s.paused ? "pause" : "play"} tone={s.paused ? "muted" : "up"} />}
                  primary={s.title}
                  title={s.title}
                  secondary={[s.user, s.paused ? "Paused" : "Playing", s.player, s.remote ? "Remote" : ""].filter(Boolean).join(" · ")}
                  trailing={
                    <>
                      <Pill tone={s.playback === "transcode" ? "info" : "muted"}>{s.playback === "transcode" ? "Transcode" : "Direct"}</Pill>
                      <span>{Math.round(s.progress)}%</span>
                    </>
                  }
                  below={<UsageBar ratio={s.progress / 100} tone={s.paused ? "muted" : undefined} className="h-1" />}
                />
              ))}
            </List>
            {/* The list holds the first few; the count is every stream (#659). */}
            {data.streamCount > data.sessions.length && (
              <p className="px-5 py-3 text-sm text-ink-55">{data.streamCount - data.sessions.length} more not listed.</p>
            )}
          </>
        ) : (
          <EmptyRow>Nobody is watching right now.</EmptyRow>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Recently added" count={data.recent.length} flush>
          {data.recent.length > 0 ? (
            <List>
              {(allRecent ? data.recent : data.recent.slice(0, RECENT_SHOWN)).map((r) => (
                <Row
                  key={r.id}
                  leading={<Poster src={posterOf(id, r.image)} title={r.title} />}
                  primary={r.title}
                  title={r.title}
                  secondary={[r.kind === "Episode" ? "Episode" : r.kind === "Movie" ? "Movie" : r.kind, r.at !== null && now !== null ? ago(r.at, now) : null]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </List>
          ) : (
            <EmptyRow>Nothing added lately.</EmptyRow>
          )}
          {data.recent.length > RECENT_SHOWN && (
            <MoreButton expanded={allRecent} total={data.recent.length} onToggle={() => setAllRecent((v) => !v)} />
          )}
        </Section>

        <Section title="Libraries" count={data.libraries.length} flush>
          {data.libraries.length > 0 ? (
            <List>
              {data.libraries.map((l) => {
                const kind = LIBRARY[l.kind];
                return (
                  <Row
                    key={l.name}
                    leading={<GlyphBubble name={kind?.glyph ?? "server"} />}
                    primary={l.name}
                    title={l.name}
                    trailing={l.count === null ? "—" : `${l.count.toLocaleString()} ${kind?.noun ?? "items"}`}
                  />
                );
              })}
            </List>
          ) : (
            <EmptyRow>Jellyfin didn&apos;t report its libraries.</EmptyRow>
          )}
        </Section>
      </div>
    </div>
  );
}
