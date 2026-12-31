import { describe, it, expect } from "vitest";
import { embyStreamMethod, jellyfinStreamMethod, plexStreamMethod, streamHow, streamMethodOf, tautulliStreamMethod } from "./stream-method";

// #721: how each stream plays, and why it isn't direct play, in one set of
// words for Plex, Tautulli and Jellyfin.
describe("how a stream plays", () => {
  it("reads Plex's transcode session", () => {
    expect(plexStreamMethod(undefined)).toEqual({ method: "direct-play", reasons: [] });
    expect(plexStreamMethod({ videoDecision: "copy", audioDecision: "copy" })).toEqual({ method: "direct-stream", reasons: ["container"] });
    expect(plexStreamMethod({ videoDecision: "transcode", audioDecision: "copy", sourceVideoCodec: "hevc", videoCodec: "h264" })).toEqual({
      method: "transcode",
      reasons: ["video"],
    });
    // The same codec, transcoded: a lower quality.
    expect(plexStreamMethod({ videoDecision: "transcode", sourceVideoCodec: "h264", videoCodec: "h264" }).reasons).toEqual(["bandwidth"]);
    expect(plexStreamMethod({ videoDecision: "copy", audioDecision: "transcode", subtitleDecision: "burn" }).reasons).toEqual(["audio", "subtitles"]);
  });

  it("reads Tautulli's decisions and quality", () => {
    expect(tautulliStreamMethod({ transcode_decision: "direct play" })).toEqual({ method: "direct-play", reasons: [] });
    expect(tautulliStreamMethod({ transcode_decision: "copy", quality_profile: "Original" })).toEqual({ method: "direct-stream", reasons: ["container"] });
    expect(
      tautulliStreamMethod({ transcode_decision: "transcode", video_decision: "transcode", audio_decision: "copy", subtitle_decision: "burn", quality_profile: "8 Mbps 1080p" })
    ).toEqual({ method: "transcode", reasons: ["video", "subtitles", "bandwidth"] });
  });

  it("reads Jellyfin's play method and its reasons, a list or a string", () => {
    expect(jellyfinStreamMethod("DirectPlay", null)).toEqual({ method: "direct-play", reasons: [] });
    expect(jellyfinStreamMethod("DirectStream", { TranscodeReasons: ["ContainerNotSupported"] })).toEqual({ method: "direct-stream", reasons: ["container"] });
    expect(jellyfinStreamMethod("DirectStream", null)?.reasons).toEqual(["container"]);
    expect(
      jellyfinStreamMethod("Transcode", { TranscodeReasons: ["VideoCodecNotSupported", "AudioCodecNotSupported", "SubtitleCodecNotSupported"] })?.reasons
    ).toEqual(["video", "audio", "subtitles"]);
    expect(jellyfinStreamMethod("Transcode", { TranscodeReasons: "ContainerBitrateExceedsLimit, VideoRangeTypeNotSupported" })?.reasons).toEqual([
      "video",
      "bandwidth",
    ]);
  });

  it("reads Emby's, whose names those are, and nothing where it leaves the method out", () => {
    const session = (PlayMethod?: string) => ({ PlayState: { PlayMethod }, TranscodingInfo: { TranscodeReasons: ["VideoCodecNotSupported"] } });
    expect(embyStreamMethod(session("Transcode"))).toEqual({ method: "transcode", reasons: ["video"] });
    // What it last converted may still be there.
    expect(embyStreamMethod(session("DirectPlay"))).toEqual({ method: "direct-play", reasons: [] });
    expect(embyStreamMethod(session())).toEqual({ reasons: [] });
    expect(embyStreamMethod(null)).toEqual({ reasons: [] });
  });

  // #1495: its schema lets it leave the method out, which read as direct.
  it("says nothing of a stream whose server didn't", () => {
    for (const none of [undefined, null, ""]) expect(jellyfinStreamMethod(none, null)).toBeNull();
    expect(streamMethodOf({})).toBeNull();
    expect(streamMethodOf({ playback: "direct" })).toBe("direct-play");
    expect(streamMethodOf({ playback: "transcode" })).toBe("transcode");
    expect(streamMethodOf({ playback: "direct", method: "direct-stream" })).toBe("direct-stream");
  });

  it("says it in a few words", () => {
    expect(streamHow("direct-play", [])).toBe("Direct Play");
    expect(streamHow("direct-stream", ["container"])).toBe("Direct Stream: container");
    expect(streamHow("transcode", ["video", "bandwidth"])).toBe("Transcode: video, bandwidth");
    expect(streamHow("transcode", [])).toBe("Transcode");
  });
});
