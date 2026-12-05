// Every stream playing now, across Plex, Tautulli and Jellyfin (#721): the
// Streams page lists them, and the Integrations deck's Streams tile counts
// them and opens it. A server Plex and a Tautulli both watch counts once,
// by Plex (#664).
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { StreamMethod, StreamReason } from "./stream-method";

export const STREAM_SERVICES = ["plex", "tautulli", "jellyfin"] as const;
type StreamService = (typeof STREAM_SERVICES)[number];

export type CombinedStream = {
  // The integration it comes from.
  source: { id: string; label: string; type: StreamService };
  user: string;
  title: string;
  paused: boolean;
  // Tautulli's Buffering, beside Playing and Paused.
  state?: string;
  progress: number;
  player: string;
  remote: boolean;
  quality?: string;
  playback: "direct" | "transcode";
  method?: StreamMethod;
  reasons?: StreamReason[];
  href?: string;
};

// The Tautullis whose streams a Plex integration counts already (#664):
// each watching a server, by its machine identifier, that a Plex
// integration is connected to.
export function shadowedTautullis(snapshot: MonitorSnapshot): Set<string> {
  const servers = new Set(
    snapshot.flatMap((e) => (e.type === "plex" && e.data !== null && e.data.server ? [e.data.server] : []))
  );
  return new Set(
    snapshot.flatMap((e) => (e.type === "tautulli" && e.data !== null && e.data.server && servers.has(e.data.server) ? [e.id] : []))
  );
}

// The integrations streams are counted from, in the snapshot's order: each
// Plex and Jellyfin, and each Tautulli no Plex stands in for.
export function streamSources(snapshot: MonitorSnapshot): Extract<MonitorEntry, { type: StreamService }>[] {
  const shadowed = shadowedTautullis(snapshot);
  return snapshot.filter(
    (e): e is Extract<MonitorEntry, { type: StreamService }> =>
      (STREAM_SERVICES as readonly string[]).includes(e.type) && !(e.type === "tautulli" && shadowed.has(e.id))
  );
}

const STATE: Record<string, string> = { buffering: "Buffering" };

export type StreamsView = {
  streams: CombinedStream[];
  // Every stream, though each service lists only its first few.
  total: number;
  transcoding: number;
  // The sources that couldn't be read, by label.
  unread: string[];
  // Whether any stream source is connected at all.
  any: boolean;
};

export function combinedStreams(snapshot: MonitorSnapshot): StreamsView {
  const sources = streamSources(snapshot);
  const streams: CombinedStream[] = [];
  let total = 0;
  let transcoding = 0;
  const unread: string[] = [];
  for (const e of sources) {
    if (!e.data) {
      if (e.error) unread.push(e.label);
      continue;
    }
    const source = { id: e.id, label: e.label, type: e.type };
    total += e.data.streamCount;
    transcoding += e.data.transcodeCount;
    if (e.type === "tautulli") {
      for (const s of e.data.sessions)
        streams.push({ ...s, source, paused: s.state === "paused", state: STATE[s.state] });
    } else {
      for (const s of e.data.sessions) streams.push({ ...s, source });
    }
  }
  return { streams, total, transcoding, unread, any: sources.length > 0 };
}
