"use client";

import { METHOD_LABELS, REASON_LABELS, type StreamMethod, type StreamReason } from "@/lib/stream-method";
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
  // A snapshot read before #721 has the playback alone.
  playback: "direct" | "transcode";
  method?: StreamMethod;
  reasons?: StreamReason[];
  // Before the user (Streams names where each comes from), and after it
  // (Tautulli's quality).
  source?: string;
  quality?: string;
  // A word for its state other than Playing or Paused (Tautulli's
  // Buffering).
  state?: string;
  href?: string;
};

export function streamMethodOf(s: Pick<StreamRowData, "playback" | "method">): StreamMethod {
  return s.method ?? (s.playback === "transcode" ? "transcode" : "direct-play");
}

export default function StreamRow({ s }: { s: StreamRowData }) {
  const method = streamMethodOf(s);
  const reasons = method === "direct-play" ? [] : (s.reasons ?? []);
  const why = reasons.length > 0 ? `Why: ${reasons.map((r) => REASON_LABELS[r]).join(", ")}` : "";
  return (
    <Row
      leading={<GlyphBubble name={s.paused ? "pause" : "play"} tone={s.paused ? "muted" : "up"} />}
      href={s.href}
      primary={s.title}
      title={s.title}
      secondary={[s.source, s.user, s.state ?? (s.paused ? "Paused" : "Playing"), s.quality, s.player, s.remote ? "Remote" : ""]
        .filter(Boolean)
        .join(" · ")}
      trailing={
        <>
          <Pill tone={method === "transcode" ? "info" : "muted"}>{METHOD_LABELS[method]}</Pill>
          <span>{Math.round(s.progress)}%</span>
        </>
      }
      below={
        <>
          {/* A line of its own, so a phone's narrow row doesn't cut it off. */}
          {why && <p className="mb-2 text-xs text-ink-60">{why}</p>}
          <UsageBar ratio={s.progress / 100} tone={s.paused ? "muted" : undefined} className="h-1" />
        </>
      }
    />
  );
}
