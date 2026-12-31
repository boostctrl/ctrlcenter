"use client";

import { Fragment, useState } from "react";
import { bitrateSaid, convertedSaid, inSoftware, qualitySaid, type StreamDetails } from "@/lib/stream-details";
import { METHOD_LABELS, REASON_LABELS, streamMethodOf, type StreamMethod, type StreamReason } from "@/lib/stream-method";
import { EmptyRow, GlyphBubble, List, MoreButton, Pill, Row, TONE_TEXT, UsageBar } from "../kit";

// One stream on Plex's, Jellyfin's or Tautulli's page and on Streams
// (#721): what is playing, for whom and where; whether it plays Direct,
// is Direct Streamed into another container, or Transcoded, and why.
export type StreamRowData = {
  user: string;
  title: string;
  paused: boolean;
  progress: number;
  player: string;
  remote: boolean;
  // Neither this nor the method, when the server doesn't say (#1495).
  playback?: "direct" | "transcode";
  method?: StreamMethod;
  reasons?: StreamReason[];
  // Before the user (Streams names where each comes from), and after it
  // (Tautulli's quality).
  source?: string;
  quality?: string;
  // A word for its state other than Playing or Paused (Tautulli's
  // Buffering).
  state?: string;
  details?: StreamDetails;
  href?: string;
};

// What a media admin checks of it (#802), as much as its server says: "4K HEVC
// → 1080p H.264 · in hardware · 8.4 Mbps". One converted by the processor is
// marked, as the likeliest to stutter. `unknown`: other streams say what they
// take, so this one says that it doesn't.
export function StreamFacts({ details, unknown = false }: { details: StreamDetails | undefined; unknown?: boolean }) {
  const { from, to } = qualitySaid(details ?? {});
  const by = details ? convertedSaid(details) : null;
  const quality =
    from && from === to ? (
      `Stays ${from}`
    ) : from && to ? (
      <>
        {from} <span aria-hidden>→</span>
        <span className="sr-only">to</span> {to}
      </>
    ) : to ? (
      `To ${to}`
    ) : (
      from
    );
  const how = by && (quality ? by : details?.hardwareOn ? "Set to use hardware" : `Converted ${by}`);
  const parts = [
    quality,
    how && details && inSoftware(details) ? <span className={TONE_TEXT.warn}>{how}, may stutter</span> : how,
    details?.kbps ? bitrateSaid(details.kbps).replace(" ", "\u00a0") : unknown && (quality || how ? "bandwidth unknown" : "Bandwidth unknown"),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="text-xs text-ink-60">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && " · "}
          {part}
        </Fragment>
      ))}
    </p>
  );
}

// What "in software" and "in hardware" mean, over a list with either in it.
export const converterSaid = (details: readonly (StreamDetails | undefined)[]): string | undefined =>
  details.some((d) => d && (d.decoded || d.encoded || d.hardwareOn))
    ? "In software, the server’s processor converts the video, and may not keep up; in hardware, its graphics chip does."
    : undefined;

const whySaid = (method: StreamMethod | null | undefined, reasons: StreamReason[] = []): string =>
  method === "direct-play" || reasons.length === 0 ? "" : `Why: ${reasons.map((r) => REASON_LABELS[r]).join(", ")}`;

// One that says what's playing and not for whom (Emby's, #1177).
export function TitleRow({ t, source, unknown }: { t: { title: string; paused?: true; method?: StreamMethod; reasons?: StreamReason[]; details?: StreamDetails }; source?: string; unknown?: boolean }) {
  const why = whySaid(t.method, t.reasons);
  return (
    <Row
      leading={<GlyphBubble name={t.paused ? "pause" : "play"} tone={t.paused ? "muted" : "up"} />}
      primary={t.title}
      wrap
      secondary={[source, t.paused ? "Paused" : "Playing"].filter(Boolean).join(" · ")}
      trailing={t.method && <Pill tone={t.method === "transcode" ? "info" : "muted"}>{METHOD_LABELS[t.method]}</Pill>}
      below={
        (t.details || unknown || why) && (
          <>
            <StreamFacts details={t.details} unknown={unknown} />
            {why && <p className="mt-0.5 text-xs text-ink-60">{why}</p>}
          </>
        )
      }
    />
  );
}

// How many of a server's are listed before "Show all".
export const STREAMS_SHOWN = 8;

// A server's streams on its own page: the first few, and the rest on asking.
// `count` is every one of them, which may be more than it says each of (#659).
export function StreamList({ streams, count, unknown }: { streams: StreamRowData[]; count: number; unknown: boolean }) {
  const [all, setAll] = useState(false);
  if (streams.length === 0) return <EmptyRow>Nobody is watching right now.</EmptyRow>;
  const more = count - streams.length;
  const long = streams.length > STREAMS_SHOWN;
  return (
    <>
      <List>
        {(all ? streams : streams.slice(0, STREAMS_SHOWN)).map((s, i) => (
          <StreamRow key={`${s.user}-${s.title}-${i}`} s={s} unknown={unknown} />
        ))}
      </List>
      {long && <MoreButton expanded={all} total={streams.length} of={count} onToggle={() => setAll((v) => !v)} />}
      {more > 0 && (all || !long) && <p className="px-5 py-3 text-sm text-ink-55">{more} more not listed.</p>}
    </>
  );
}

export default function StreamRow({ s, unknown = false }: { s: StreamRowData; unknown?: boolean }) {
  const method = streamMethodOf(s);
  // The setting the player asked for ("8 Mbps 1080p"), where what it gets isn't
  // known.
  const quality = s.details?.to || s.details?.video ? undefined : s.quality;
  const why = whySaid(method, s.reasons);
  return (
    <Row
      leading={<GlyphBubble name={s.paused ? "pause" : "play"} tone={s.paused ? "muted" : "up"} />}
      href={s.href}
      primary={s.title}
      // An episode's name comes last, and a phone cut it off.
      wrap
      secondary={[s.source, s.user, s.state ?? (s.paused ? "Paused" : "Playing"), quality, s.player, s.remote ? "Remote" : ""]
        .filter(Boolean)
        .join(" · ")}
      trailing={
        <>
          {method && <Pill tone={method === "transcode" ? "info" : "muted"}>{METHOD_LABELS[method]}</Pill>}
          <span>{Math.round(s.progress)}%</span>
        </>
      }
      below={
        <>
          {/* Lines of their own, so a phone's narrow row doesn't cut them off. */}
          {(s.details || unknown || why) && (
            <div className="mb-2 flex flex-col gap-0.5">
              <StreamFacts details={s.details} unknown={unknown} />
              {why && <p className="text-xs text-ink-60">{why}</p>}
            </div>
          )}
          <UsageBar ratio={s.progress / 100} tone={s.paused ? "muted" : undefined} className="h-1" />
        </>
      }
    />
  );
}
