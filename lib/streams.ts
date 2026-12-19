// Every stream playing now, across Plex, Tautulli and Jellyfin (#721): the
// Streams page lists them, and the Integrations deck's Streams tile counts
// them and opens it. A server Plex and a Tautulli both watch counts once,
// by Plex (#664). Emby's, a lighter integration's, are counted too, but not
// listed: its card reads how many, not what (#1116).
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { LiteSnapshot } from "./services/lite";
import { answeredWrong, serviceTrouble } from "./service-errors";
import type { StreamMethod, StreamReason } from "./stream-method";

export const STREAM_SERVICES = ["plex", "tautulli", "jellyfin"] as const;
type StreamService = (typeof STREAM_SERVICES)[number];

// The lighter integrations whose streams are counted, by their fields'
// labels.
export const COUNTED_STREAM_SERVICES = ["emby"] as const;
export const liteStreams = (d: LiteSnapshot) => ({
  streams: d.fields.find((f) => f.label === "Streams")?.number ?? null,
  transcoding: d.fields.find((f) => f.label === "Transcoding")?.number ?? 0,
  paused: d.fields.find((f) => f.label === "Paused")?.number ?? 0,
});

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

// Out of reach, its key refused, answering wrong (an error status, a reply
// that isn't its own), or another reason, said on its page.
export type UnreadTrouble = "unreachable" | "refused" | "wrong" | "other";
const unreadTrouble = (error: string): UnreadTrouble => {
  const trouble = serviceTrouble(error);
  return trouble === "other" && answeredWrong(error) ? "wrong" : trouble;
};

export type StreamsView = {
  streams: CombinedStream[];
  // Every stream, though each service lists only its first few.
  total: number;
  transcoding: number;
  // The sources that couldn't be read, by label, and why: a refused key
  // won't come right by itself, as one out of reach may (#1159).
  unread: { label: string; trouble: UnreadTrouble }[];
  // Those counted but not listed (Emby's), each with how many it plays,
  // transcodes and has paused.
  counted: { id: string; label: string; streams: number; transcoding: number; paused: number }[];
  // Whether any stream source is connected at all.
  any: boolean;
};

export function combinedStreams(snapshot: MonitorSnapshot): StreamsView {
  const sources = streamSources(snapshot);
  const streams: CombinedStream[] = [];
  let total = 0;
  let transcoding = 0;
  const unread: StreamsView["unread"] = [];
  const counted: StreamsView["counted"] = [];
  const lighter = snapshot.filter((e) => (COUNTED_STREAM_SERVICES as readonly string[]).includes(e.type));
  for (const e of lighter) {
    const n = e.data ? liteStreams(e.data as LiteSnapshot) : null;
    if (n === null || n.streams === null) {
      if (e.error) unread.push({ label: e.label, trouble: unreadTrouble(e.error) });
      continue;
    }
    total += n.streams;
    transcoding += n.transcoding;
    counted.push({ id: e.id, label: e.label, streams: n.streams, transcoding: n.transcoding, paused: n.paused });
  }
  for (const e of sources) {
    if (!e.data) {
      if (e.error) unread.push({ label: e.label, trouble: unreadTrouble(e.error) });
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
  return { streams, total, transcoding, unread, counted, any: sources.length + lighter.length > 0 };
}
