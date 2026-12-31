import { describe, it, expect } from "vitest";
import type { MonitorEntry } from "./monitor";
import { combinedStreams, streamSources } from "./streams";

// The Streams page (#721): every stream across Plex, Tautulli and Jellyfin.
const status = { configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: 1 };
const session = (user: string, playback: "direct" | "transcode" = "direct") => ({
  user,
  title: `${user}'s film`,
  paused: false,
  progress: 40,
  player: "TV",
  remote: false,
  playback,
});
const plex = (id: string, server: string, sessions: ReturnType<typeof session>[], streamCount = sessions.length): MonitorEntry => ({
  id,
  type: "plex",
  label: `Plex ${id}`,
  ...status,
  data: {
    version: "",
    server,
    streamCount,
    transcodeCount: sessions.filter((s) => s.playback === "transcode").length,
    sessions,
  },
});
const tautulli = (id: string, server: string, state: "playing" | "paused" | "buffering"): MonitorEntry => ({
  id,
  type: "tautulli",
  label: `Tautulli ${id}`,
  ...status,
  data: {
    server,
    streamCount: 1,
    transcodeCount: 1,
    totalBandwidthKbps: null,
    sessions: [
      {
        user: "Kai",
        title: "Arrival",
        state,
        progress: 10,
        quality: "8 Mbps 1080p",
        player: "Phone",
        remote: true,
        playback: "transcode",
        method: "transcode",
        reasons: ["video", "bandwidth"],
      },
    ],
  },
});
const jellyfin = (id: string, sessions: ReturnType<typeof session>[], server = ""): MonitorEntry => ({
  id,
  type: "jellyfin",
  label: `Jellyfin ${id}`,
  ...status,
  data: { version: "", server, streamCount: sessions.length, transcodeCount: 0, sessions },
});

describe("combinedStreams", () => {
  it("lists every server's streams, each saying where it plays from", () => {
    const view = combinedStreams([plex("p", "abc", [session("Ana", "transcode")]), jellyfin("j", [session("Bo")]), tautulli("t", "xyz", "buffering")]);
    expect(view.streams.map((s) => [s.source.label, s.user])).toEqual([
      ["Plex p", "Ana"],
      ["Jellyfin j", "Bo"],
      ["Tautulli t", "Kai"],
    ]);
    expect(view).toMatchObject({ total: 3, transcoding: 2, unread: [], any: true });
    // Tautulli's state, in the words the row shows.
    expect(view.streams[2]).toMatchObject({ paused: false, state: "Buffering", reasons: ["video", "bandwidth"] });
  });

  // #802: of the streams that say, counting a server once.
  it("adds up what the streams take, of those that say", () => {
    const taking = (e: MonitorEntry, kbps: number, streams = 1) => ({ ...e, data: { ...e.data, bandwidth: { kbps, streams } } }) as MonitorEntry;
    const snapshot = [taking(plex("p", "abc", [session("Ana"), session("Cy")]), 8000), taking(tautulli("t", "abc", "playing"), 9999), jellyfin("j", [session("Bo")]), taking(jellyfin("j2", [session("Di")]), 1436)];
    expect(combinedStreams(snapshot)).toMatchObject({ total: 4, bandwidth: { kbps: 9436, streams: 2 } });
    expect(combinedStreams([jellyfin("j", [session("Bo")])])).not.toHaveProperty("bandwidth");
  });

  it("counts a server Plex and a Tautulli both watch once, by Plex", () => {
    const snapshot = [plex("p", "abc", [session("Ana")]), tautulli("t", "abc", "paused")];
    expect(streamSources(snapshot).map((e) => e.id)).toEqual(["p"]);
    expect(combinedStreams(snapshot)).toMatchObject({ total: 1, transcoding: 0 });
  });

  // #1495: Jellyfin may leave it out too, and the stream was among the direct.
  it("counts apart a Jellyfin stream that doesn't say how it plays", () => {
    const quiet = jellyfin("j", [session("Ana"), session("Bo")]);
    if (quiet.type !== "jellyfin" || !quiet.data) throw new Error("no Jellyfin");
    delete quiet.data.sessions[0].playback;
    delete quiet.data.sessions[0].method;
    quiet.data.unsaid = 1;
    const view = combinedStreams([quiet]);
    expect(view).toMatchObject({ total: 2, transcoding: 0, unsaid: 1 });
    expect(view.streams[0].playback).toBeUndefined();
  });

  it("lists a server once that two integrations read, and counts it once (#1357)", () => {
    const two = [jellyfin("j", [session("Ana")], "abc"), jellyfin("k", [session("Ana")], "abc")];
    expect(combinedStreams(two)).toMatchObject({ total: 1, streams: [{ source: { id: "j" } }], same: [{ label: "Jellyfin k", as: "Jellyfin j" }] });
    const emby = (id: string) =>
      ({ id, type: "emby", label: id, ...status, data: { server: "abc", fields: [{ label: "Streams", value: "2", number: 2 }], share: null, trouble: [] } }) as unknown as MonitorEntry;
    expect(combinedStreams([emby("e"), emby("f")])).toMatchObject({ total: 2, counted: [{ id: "e", playing: [] }], same: [{ label: "f", as: "e" }] });
  });

  it("counts every stream, though each server lists only its first few", () => {
    const view = combinedStreams([plex("p", "abc", [session("Ana")], 9)]);
    expect(view.streams).toHaveLength(1);
    expect(view.total).toBe(9);
    expect(view.more).toEqual([{ id: "p", label: "Plex p", streams: 8 }]);
  });

  it("names a server it couldn't read, and leaves out the other integrations", () => {
    const down: MonitorEntry = { ...(plex("p", "abc", []) as Extract<MonitorEntry, { type: "plex" }>), data: null, error: "Couldn't connect" };
    const qbit = { id: "q", type: "qbittorrent", label: "q", ...status, data: null } as MonitorEntry;
    expect(combinedStreams([down, qbit])).toEqual({ streams: [], total: 0, transcoding: 0, paused: 0, unsaid: 0, unread: [{ label: "Plex p", trouble: "unreachable" }], readAt: null, counted: [], more: [], same: [], any: true });
    expect(combinedStreams([qbit]).any).toBe(false);
    // And why (#1159): a refused key won't come right by itself.
    const why = (error: string) => combinedStreams([{ ...down, error } as MonitorEntry]).unread[0]?.trouble;
    expect(why("Invalid API key")).toBe("refused");
    expect(why("HTTP 502")).toBe("wrong");
    expect(why("Timed out")).toBe("unreachable");
    expect(why("Not a Plex server")).toBe("other");
  });

  // One that refused its key went on with what it played before, for hours.
  it("counts nothing of a server that has stopped answering, and says when it last did", () => {
    const at = (e: MonitorEntry, readAt: number, error: string | null = null) => ({ ...e, readAt, error }) as MonitorEntry;
    const one = plex("p", "abc", [session("Ana", "transcode")]);
    const gone = at(jellyfin("j", [session("Bo")], "den"), 5_000, "Invalid API key");
    const view = combinedStreams([at(one, 60_000), gone, at(jellyfin("second", [session("Bo")], "attic"), 58_000)]);
    expect(view).toMatchObject({ total: 2, transcoding: 1, unread: [{ label: "Jellyfin j", trouble: "refused", at: 5_000 }], readAt: 58_000 });
    expect(view.streams.map((s) => s.source.id)).toEqual(["p", "second"]);
    expect(combinedStreams([gone])).toMatchObject({ total: 0, streams: [], readAt: null, any: true });
    // Another integration that reads the same server and answers counts it, and
    // neither is said to when neither does.
    const twin = jellyfin("twin", [session("Bo")], "den");
    expect(combinedStreams([gone, at(twin, 60_000)])).toMatchObject({ total: 1, unread: [], same: [{ label: "Jellyfin j", as: "Jellyfin twin" }] });
    expect(combinedStreams([gone, at(twin, 4_000, "Invalid API key")])).toMatchObject({ total: 0, same: [] });
  });

  // #1116: Emby, a lighter integration, says how many and not what.
  it("counts Emby's streams without listing them, and names one it couldn't read", () => {
    const emby = (id: string, streams: number | null, transcoding = 0): MonitorEntry =>
      ({
        id,
        type: "emby",
        label: `Emby ${id}`,
        ...status,
        data:
          streams === null
            ? null
            : {
                fields: [
                  { label: "Streams", value: String(streams), number: streams },
                  { label: "Transcoding", value: String(transcoding), number: transcoding },
                  { label: "Movies", value: "40", number: 40 },
                  { label: "Paused", value: "1", number: 1 },
                ],
                share: null,
                trouble: [],
              },
        error: streams === null ? "Couldn't connect" : null,
      }) as unknown as MonitorEntry;
    const view = combinedStreams([plex("p", "abc", [session("Ana")]), emby("a", 3, 1), emby("b", null)]);
    expect(view).toMatchObject({ total: 4, transcoding: 1, unread: [{ label: "Emby b", trouble: "unreachable" }], counted: [{ id: "a", label: "Emby a", streams: 3, transcoding: 1, paused: 1 }], any: true });
    expect(view.streams).toHaveLength(1);
    expect(combinedStreams([emby("a", 0)])).toMatchObject({ total: 0, any: true, counted: [{ id: "a", streams: 0 }] });
  });
});

// #802's try-out.
describe("a server that plays more than it lists", () => {
  const busy = plex("p", "m1", [{ ...session("Ana"), paused: true }, session("Ben")], 9);
  it("counts all that are paused, by the server's own count where it has one", () => {
    expect(combinedStreams([busy, tautulli("t", "m2", "paused")]).paused).toBe(2);
    expect(combinedStreams([{ ...busy, data: { ...busy.data, pausedCount: 5 } } as MonitorEntry]).paused).toBe(5);
  });
});
