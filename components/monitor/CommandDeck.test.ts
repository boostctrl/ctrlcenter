import { describe, it, expect } from "vitest";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import { shadowedTautullis, vitalsOf } from "./CommandDeck";

// The Integrations page's Streams total (#545, #664): Plex's streams, read
// directly or through Tautulli, and Jellyfin's, a server counted once.
const status = { configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: 1 };
const media = (streamCount: number, transcodeCount: number) => ({ version: "", streamCount, transcodeCount, sessions: [] });
const plex = (id: string, server: string, streams: number): MonitorEntry => ({ id, type: "plex", label: id, ...status, data: { ...media(streams, 1), server } });
const tautulli = (id: string, server: string | undefined, streams: number): MonitorEntry => ({
  id,
  type: "tautulli",
  label: id,
  ...status,
  data: { streamCount: streams, transcodeCount: 0, totalBandwidthKbps: null, sessions: [], ...(server ? { server } : {}) },
});
const jellyfin = (id: string, streams: number): MonitorEntry => ({ id, type: "jellyfin", label: id, ...status, data: media(streams, 0) });
const streams = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Streams");

describe("the Streams total", () => {
  it("counts a server Plex and a Tautulli both watch once, by Plex", () => {
    const snapshot = [plex("plex", "abc", 3), tautulli("tautulli", "abc", 3), jellyfin("jellyfin", 2)];
    expect(shadowedTautullis(snapshot)).toEqual(new Set(["tautulli"]));
    expect(streams(snapshot)).toMatchObject({ value: "5", sub: "1 transcoding", href: expect.stringContaining("plex") });
  });

  it("counts a Tautulli watching another server, or one that didn't say which", () => {
    expect(streams([plex("plex", "abc", 3), tautulli("t2", "xyz", 2)])?.value).toBe("5");
    expect(streams([plex("plex", "abc", 3), tautulli("t3", undefined, 2)])?.value).toBe("5");
    expect(streams([tautulli("t4", "abc", 2)])?.value).toBe("2");
  });

  it("isn't there with nothing to count", () => {
    expect(streams([])).toBeUndefined();
  });
});
