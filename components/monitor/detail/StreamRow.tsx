"use client";

import { bitrateSaid, convertedSaid, qualitySaid, type StreamDetails } from "@/lib/stream-details";
import { METHOD_LABELS, REASON_LABELS, streamMethodOf, type StreamMethod, type StreamReason } from "@/lib/stream-method";
import { Fragment } from "react";
import { GlyphBubble, Pill, Row, UsageBar } from "../kit";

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
// → 1080p H.264 · in hardware · 8.4 Mbps".
export function StreamFacts({ details }: { details: StreamDetails | undefined }) {
  if (!details) return null;
  const { from, to } = qualitySaid(details);
  const by = convertedSaid(details);
  const quality =
    from && to ? (
      <>
        {from} <span aria-hidden>→</span>
        <span className="sr-only">to</span> {to}
      </>
    ) : to ? (
      `To ${to}`
    ) : (
      from
    );
  const parts = [quality, by && (quality ? by : `Converted ${by}`), details.kbps && bitrateSaid(details.kbps).replace(" ", "\u00a0")].filter(Boolean);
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

export default function StreamRow({ s }: { s: StreamRowData }) {
  const method = streamMethodOf(s);
  const reasons = method === "direct-play" ? [] : (s.reasons ?? []);
  // The setting the player asked for ("8 Mbps 1080p"), where what it gets isn't
  // known.
  const quality = s.details?.to || s.details?.video ? undefined : s.quality;
  const why = reasons.length > 0 ? `Why: ${reasons.map((r) => REASON_LABELS[r]).join(", ")}` : "";
  return (
    <Row
      leading={<GlyphBubble name={s.paused ? "pause" : "play"} tone={s.paused ? "muted" : "up"} />}
      href={s.href}
      primary={s.title}
      title={s.title}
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
          {(s.details || why) && (
            <div className="mb-2 flex flex-col gap-0.5">
              <StreamFacts details={s.details} />
              {why && <p className="text-xs text-ink-60">{why}</p>}
            </div>
          )}
          <UsageBar ratio={s.progress / 100} tone={s.paused ? "muted" : undefined} className="h-1" />
        </>
      }
    />
  );
}
