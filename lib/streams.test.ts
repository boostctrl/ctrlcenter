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
const jellyfin = (id: string, sessions: ReturnType<typeof session>[]): MonitorEntry => ({
  id,
  type: "jellyfin",
  label: `Jellyfin ${id}`,
  ...status,
  data: { version: "", streamCount: sessions.length, transcodeCount: 0, sessions },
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

  it("counts a server Plex and a Tautulli both watch once, by Plex", () => {
    const snapshot = [plex("p", "abc", [session("Ana")]), tautulli("t", "abc", "paused")];
    expect(streamSources(snapshot).map((e) => e.id)).toEqual(["p"]);
    expect(combinedStreams(snapshot)).toMatchObject({ total: 1, transcoding: 0 });
  });

  it("counts every stream, though each server lists only its first few", () => {
    const view = combinedStreams([plex("p", "abc", [session("Ana")], 9)]);
    expect(view.streams).toHaveLength(1);
    expect(view.total).toBe(9);
  });

  it("names a server it couldn't read, and leaves out the other integrations", () => {
    const down: MonitorEntry = { ...(plex("p", "abc", []) as Extract<MonitorEntry, { type: "plex" }>), data: null, error: "ECONNREFUSED" };
    const qbit = { id: "q", type: "qbittorrent", label: "q", ...status, data: null } as MonitorEntry;
    expect(combinedStreams([down, qbit])).toEqual({ streams: [], total: 0, transcoding: 0, unread: ["Plex p"], any: true });
    expect(combinedStreams([qbit]).any).toBe(false);
  });
});
