// Every stream playing now, across Plex, Tautulli and Jellyfin (#721): the
// Streams page lists them, and the Integrations deck's Streams tile counts
// them and opens it. A server that several of them read counts once, by Plex
// before Tautulli (#664, #1357). Emby's, a lighter integration's, are listed
// by what's playing alone: it doesn't read who's watching (#1116, #1177).
import type { MonitorEntry, MonitorSnapshot } from "./monitor";
import type { LiteSnapshot } from "./services/lite";
import { answeredWrong, serviceTrouble } from "./service-errors";
import type { StreamMethod, StreamReason } from "./stream-method";
import type { Bandwidth, StreamDetails } from "./stream-details";

export const STREAM_SERVICES = ["plex", "tautulli", "jellyfin"] as const;
type StreamService = (typeof STREAM_SERVICES)[number];

// The lighter integrations whose streams are counted, by their fields'
// labels.
export const COUNTED_STREAM_SERVICES = ["emby"] as const;
export const liteStreams = (d: LiteSnapshot) => ({
  streams: d.fields.find((f) => f.label === "Streams")?.number ?? null,
  transcoding: d.fields.find((f) => f.label === "Transcoding")?.number ?? 0,
  paused: d.fields.find((f) => f.label === "Paused")?.number ?? 0,
  unsaid: d.unsaid ?? 0,
});

// How many of a server's streams are paused, those past the first few it lists
// among them (#802's try-out: "2 paused" of ten).
export const pausedOf = (d: { pausedCount?: number; sessions: { paused?: boolean; state?: string }[] }): number =>
  d.pausedCount ?? d.sessions.filter((s) => s.paused || s.state === "paused").length;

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
  playback?: "direct" | "transcode";
  method?: StreamMethod;
  reasons?: StreamReason[];
  // Its bandwidth and quality, and what converts it, where it says (#802).
  details?: StreamDetails;
  href?: string;
};

// The media server an integration reads, by the server's own id: Plex's
// machine identifier, which Tautulli gives too, or Jellyfin's or Emby's.
// Null when it hasn't said.
function serverOf(e: MonitorEntry): string | null {
  if (e.data === null) return null;
  if (e.type === "plex" || e.type === "tautulli") return e.data.server ? `plex:${e.data.server}` : null;
  if (e.type === "jellyfin") return e.data.server ? `jellyfin:${e.data.server}` : null;
  if (e.type === "emby") return e.data.server ? `emby:${e.data.server}` : null;
  return null;
}

// The integrations whose streams another counts already: a Tautulli watching
// a Plex that's connected too (#664), or a second integration for a server
// (#1357). One that answers counts them rather than one that doesn't, then a
// Plex rather than a Tautulli, then the first. Each, by its id, with the id of
// the one that counts it.
export function countedElsewhere(snapshot: MonitorSnapshot): Map<string, string> {
  const rank = (e: MonitorEntry) => (e.error === null ? 0 : 2) + (e.type === "tautulli" ? 1 : 0);
  const servers = new Map<string, string>();
  const elsewhere = new Map<string, string>();
  for (const e of [...snapshot].sort((a, b) => rank(a) - rank(b))) {
    const server = serverOf(e);
    if (server === null) continue;
    const counts = servers.get(server);
    if (counts !== undefined) elsewhere.set(e.id, counts);
    else servers.set(server, e.id);
  }
  return elsewhere;
}

// The integrations streams are listed from, in the snapshot's order: each
// Plex, Jellyfin and Tautulli whose streams no other counts.
export function streamSources(snapshot: MonitorSnapshot): Extract<MonitorEntry, { type: StreamService }>[] {
  const elsewhere = countedElsewhere(snapshot);
  return snapshot.filter(
    (e): e is Extract<MonitorEntry, { type: StreamService }> => (STREAM_SERVICES as readonly string[]).includes(e.type) && !elsewhere.has(e.id)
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
  paused: number;
  // Those that don't say how they play (Emby's, Jellyfin's), so aren't
  // direct either.
  unsaid: number;
  // What they take together, and how many of them say it (#802); absent when
  // none does.
  bandwidth?: Bandwidth;
  // The sources that couldn't be read, by label, and why: a refused key
  // won't come right by itself, as one out of reach may (#1159).
  unread: { label: string; trouble: UnreadTrouble }[];
  // Those that stopped answering, by label: what's here of them is from when
  // they last did (#802's try-out). Absent when all answer.
  old?: string[];
  // Those listed by title alone (Emby's), each with how many it plays,
  // transcodes and has paused, and the first of what's playing.
  counted: { id: string; label: string; streams: number; transcoding: number; paused: number; playing: NonNullable<LiteSnapshot["playing"]> }[];
  // The servers that play more than they list, each with how many, to be said
  // after those it does: "22 more not listed" of Emby's was at the end of
  // Plex's (#1482).
  more: { id: string; label: string; streams: number }[];
  // Those whose streams another counts, by label, as both read one server
  // (#1482): nothing said why two cards with 2 streams each were 2 here.
  same: { label: string; as: string }[];
  // Whether any stream source is connected at all.
  any: boolean;
};

export function combinedStreams(snapshot: MonitorSnapshot): StreamsView {
  const sources = streamSources(snapshot);
  const elsewhere = countedElsewhere(snapshot);
  const lighter = snapshot.filter((e) => (COUNTED_STREAM_SERVICES as readonly string[]).includes(e.type) && !elsewhere.has(e.id));
  const streams: CombinedStream[] = [];
  let total = 0;
  let transcoding = 0;
  let paused = 0;
  let unsaid = 0;
  let bandwidth: Bandwidth | undefined;
  const takes = (b: Bandwidth | undefined) => {
    if (b) bandwidth = { kbps: (bandwidth?.kbps ?? 0) + b.kbps, streams: (bandwidth?.streams ?? 0) + b.streams };
  };
  const unread: StreamsView["unread"] = [];
  const counted: StreamsView["counted"] = [];
  const old = [...lighter, ...sources].filter((e) => e.data && e.error).map((e) => e.label);
  const more: StreamsView["more"] = [];
  const listed = ({ id, label }: MonitorEntry, n: number, of: number) => {
    if (of > n) more.push({ id, label, streams: of - n });
  };
  for (const e of lighter) {
    const n = e.data ? liteStreams(e.data as LiteSnapshot) : null;
    if (n === null || n.streams === null) {
      if (e.error) unread.push({ label: e.label, trouble: unreadTrouble(e.error) });
      continue;
    }
    total += n.streams;
    transcoding += n.transcoding;
    paused += n.paused;
    unsaid += n.unsaid;
    takes((e.data as LiteSnapshot).bandwidth);
    const playing = (e.data as LiteSnapshot).playing ?? [];
    counted.push({ id: e.id, label: e.label, streams: n.streams, transcoding: n.transcoding, paused: n.paused, playing });
    listed(e, playing.length, n.streams);
  }
  for (const e of sources) {
    if (!e.data) {
      if (e.error) unread.push({ label: e.label, trouble: unreadTrouble(e.error) });
      continue;
    }
    const source = { id: e.id, label: e.label, type: e.type };
    total += e.data.streamCount;
    transcoding += e.data.transcodeCount;
    paused += pausedOf(e.data);
    takes(e.data.bandwidth);
    listed(e, e.data.sessions.length, e.data.streamCount);
    if (e.type === "tautulli") {
      for (const s of e.data.sessions)
        streams.push({ ...s, source, paused: s.state === "paused", state: STATE[s.state] });
    } else {
      if (e.type === "jellyfin") unsaid += e.data.unsaid ?? 0;
      for (const s of e.data.sessions) streams.push({ ...s, source });
    }
  }
  const labels = new Map(snapshot.map((e) => [e.id, e.label]));
  const same = [...elsewhere].map(([id, as]) => ({ label: labels.get(id) ?? id, as: labels.get(as) ?? as }));
  return { streams, total, transcoding, paused, unsaid, ...(bandwidth ? { bandwidth } : {}), unread, ...(old.length > 0 ? { old } : {}), counted, more, same, any: sources.length + lighter.length > 0 };
}
