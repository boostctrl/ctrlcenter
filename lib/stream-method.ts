// How a stream plays (#721), the same words for Plex, Tautulli and
// Jellyfin: straight off the file (Direct Play), its streams copied into
// another container (Direct Stream), or converted by the server
// (Transcode); and why it isn't direct play.
export const STREAM_METHODS = ["direct-play", "direct-stream", "transcode"] as const;
export type StreamMethod = (typeof STREAM_METHODS)[number];

export const STREAM_REASONS = ["video", "audio", "subtitles", "container", "bandwidth"] as const;
export type StreamReason = (typeof STREAM_REASONS)[number];

export const METHOD_LABELS: Record<StreamMethod, string> = {
  "direct-play": "Direct Play",
  "direct-stream": "Direct Stream",
  transcode: "Transcode",
};

export const REASON_LABELS: Record<StreamReason, string> = {
  video: "video",
  audio: "audio",
  subtitles: "subtitles",
  container: "container",
  bandwidth: "bandwidth",
};

// "Transcode: video, subtitles" or "Direct Play".
export function streamHow(method: StreamMethod, reasons: readonly StreamReason[]): string {
  return reasons.length > 0 && method !== "direct-play"
    ? `${METHOD_LABELS[method]}: ${reasons.map((r) => REASON_LABELS[r]).join(", ")}`
    : METHOD_LABELS[method];
}

// The reasons, once each, in one order.
const ordered = (reasons: Iterable<StreamReason>): StreamReason[] => {
  const set = new Set(reasons);
  return STREAM_REASONS.filter((r) => set.has(r));
};

const word = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const converts = (decision: string) => decision === "transcode" || decision === "burn";

// Plex's TranscodeSession, absent while a stream plays the file as it is.
// A video transcode in the codec it already had is a lower quality, so the
// bandwidth.
export function plexStreamMethod(t: Record<string, unknown> | null | undefined): { method: StreamMethod; reasons: StreamReason[] } {
  if (!t || typeof t !== "object") return { method: "direct-play", reasons: [] };
  const video = word(t.videoDecision);
  const audio = word(t.audioDecision);
  const subtitles = word(t.subtitleDecision);
  const reasons: StreamReason[] = [];
  if (video === "transcode") {
    const same = word(t.sourceVideoCodec) !== "" && word(t.sourceVideoCodec) === word(t.videoCodec);
    reasons.push(same ? "bandwidth" : "video");
  }
  if (audio === "transcode") reasons.push("audio");
  if (converts(subtitles)) reasons.push("subtitles");
  if (reasons.length > 0) return { method: "transcode", reasons: ordered(reasons) };
  return { method: "direct-stream", reasons: ["container"] };
}

// One of Tautulli's sessions: its decisions, and the quality it plays at,
// which is "Original" unless the player asked for less.
export function tautulliStreamMethod(s: Record<string, unknown>): { method: StreamMethod; reasons: StreamReason[] } {
  const decision = word(s.transcode_decision);
  if (decision === "copy") return { method: "direct-stream", reasons: ["container"] };
  if (decision !== "transcode") return { method: "direct-play", reasons: [] };
  const reasons: StreamReason[] = [];
  if (word(s.video_decision) === "transcode") reasons.push("video");
  if (word(s.audio_decision) === "transcode") reasons.push("audio");
  if (converts(word(s.subtitle_decision))) reasons.push("subtitles");
  const quality = word(s.quality_profile);
  if (quality !== "" && quality !== "original") reasons.push("bandwidth");
  return { method: "transcode", reasons: ordered(reasons) };
}

// How a stream read by CtrlCenter plays: one read before #721 has whether it's
// transcoded alone, and one whose server didn't say has neither (#1495).
export const streamMethodOf = (s: { playback?: "direct" | "transcode"; method?: StreamMethod }): StreamMethod | null =>
  s.method ?? (s.playback === "transcode" ? "transcode" : s.playback === "direct" ? "direct-play" : null);

// Jellyfin's play method, and its TranscodeReasons: a list, or the comma-
// separated string older servers send ("ContainerNotSupported,
// AudioCodecNotSupported"). Null when it leaves the method out, as its own
// schema lets it.
export function jellyfinStreamMethod(
  playMethod: unknown,
  transcoding: Record<string, unknown> | null | undefined
): { method: StreamMethod; reasons: StreamReason[] } | null {
  const m = word(playMethod);
  if (m === "") return null;
  const method: StreamMethod = m === "transcode" ? "transcode" : m === "directstream" ? "direct-stream" : "direct-play";
  if (method === "direct-play") return { method, reasons: [] };
  const raw = transcoding?.TranscodeReasons;
  const names = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : []).map(word);
  const reasons: StreamReason[] = [];
  for (const n of names) {
    if (n.includes("bitrate")) reasons.push("bandwidth");
    else if (n.startsWith("container")) reasons.push("container");
    else if (n.startsWith("subtitle")) reasons.push("subtitles");
    else if (n.startsWith("audio") || n.startsWith("secondaryaudio") || n.startsWith("unknownaudio")) reasons.push("audio");
    else if (n.startsWith("video") || n.startsWith("unknownvideo") || n.startsWith("refframes") || n.startsWith("anamorphic") || n.startsWith("interlaced"))
      reasons.push("video");
  }
  // Without its reasons, a direct stream still changed only the container.
  if (reasons.length === 0 && method === "direct-stream") reasons.push("container");
  return { method, reasons: ordered(reasons) };
}

// Emby's play method and its reasons, in the same words: Jellyfin's names are
// from it. Neither when it leaves the method out.
export function embyStreamMethod(session: unknown): { method?: StreamMethod; reasons: StreamReason[] } {
  const s = session as { PlayState?: { PlayMethod?: unknown } | null; TranscodingInfo?: Record<string, unknown> | null } | null;
  return jellyfinStreamMethod(s?.PlayState?.PlayMethod, s?.TranscodingInfo) ?? { reasons: [] };
}
