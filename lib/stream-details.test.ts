import { describe, it, expect } from "vitest";
import {
  bandwidthSaid,
  bothBandwidths,
  bandwidthOf,
  bitrateSaid,
  convertedSaid,
  embyDetails,
  jellyfinDetails,
  plexDetails,
  plexSourceOf,
  plexSourceQuality,
  plexVersions,
  qualitySaid,
  tautulliDetails,
} from "./stream-details";

// #802: what each service says of a stream's bandwidth and quality, and of
// what converts it. Jellyfin's and Emby's are as Jellyfin 12.4 and Emby 4.10
// answered; Plex's and Tautulli's are from Tautulli 2.19, which reads both.
const media = (id: string, videoResolution: string, videoCodec: string, more = {}) => ({
  id,
  videoResolution,
  videoCodec,
  selected: true,
  Part: [{ selected: true, Stream: [{ streamType: 1, codec: videoCodec, ...more }, { streamType: 2, codec: "aac" }] }],
});

describe("Plex's", () => {
  const converting = {
    ratingKey: "1144",
    Session: { bandwidth: 8420, location: "wan" },
    Media: [media("7", "1080p", "h264")],
    TranscodeSession: { videoDecision: "transcode", sourceVideoCodec: "hevc", videoCodec: "h264", transcodeHwRequested: true, transcodeHwDecoding: "vaapi", transcodeHwEncoding: "vaapi" },
  };

  it("has the file's quality of one it doesn't convert", () => {
    expect(plexDetails({ Session: { bandwidth: 22780 }, Media: [media("1", "4k", "hevc")] })).toEqual({ kbps: 22780, video: { size: "4K", codec: "HEVC" } });
    // The video copied, the sound alone converted: no hardware in it.
    expect(plexDetails({ Media: [media("1", "1080", "h264")], TranscodeSession: { videoDecision: "copy", audioDecision: "transcode", transcodeHwRequested: true } })).toEqual({
      video: { size: "1080p", codec: "H.264" },
    });
    // Plex's own word for a picture in lines, and one it names no size of.
    expect(plexDetails({ Media: [media("1", "1080", "mpeg2video", { scanType: "interlaced" })] })?.video).toEqual({ size: "1080i", codec: "MPEG-2" });
    expect(plexDetails({ Media: [{ width: 1920, height: 804, videoCodec: "av1" }] })?.video).toEqual({ size: "1080p", codec: "AV1" });
    // A song has no video, and a paused one no session with its bandwidth.
    expect(plexDetails({ Session: { bandwidth: 320 }, Media: [{ audioCodec: "flac" }] })).toEqual({ kbps: 320 });
    expect(plexDetails({ title: "x" })).toBeUndefined();
  });

  it("has what's sent of one it converts, and the file's from the library", () => {
    expect(plexSourceOf(converting)).toEqual({ item: "1144", media: "7" });
    const library = plexVersions({ MediaContainer: { Metadata: [{ Media: [media("6", "720", "h264"), media("7", "4k", "hevc")] }] } });
    const source = plexSourceQuality(library, "7");
    expect(source).toEqual({ size: "4K", codec: "HEVC" });
    expect(plexDetails(converting, source)).toEqual({ kbps: 8420, video: { size: "4K", codec: "HEVC" }, to: { size: "1080p", codec: "H.264" }, decoded: "hardware", encoded: "hardware" });
    // Unread, the file's codec is all that's known of it.
    expect(plexDetails(converting)?.video).toEqual({ codec: "HEVC" });
    // Which of two it plays isn't known by neither's id, and is with one.
    expect(plexSourceQuality(library, "9")).toBeUndefined();
    expect(plexSourceQuality(library.slice(1), "9")).toEqual({ size: "4K", codec: "HEVC" });
    expect(plexVersions(null)).toEqual([]);
  });

  it("asks the library only about a film or an episode it converts", () => {
    expect(plexSourceOf({ ...converting, TranscodeSession: { videoDecision: "copy" } })).toBeNull();
    expect(plexSourceOf({ ...converting, live: "1" })).toBeNull();
    expect(plexSourceOf({ ...converting, ratingKey: "../../status" })).toBeNull();
    // Live TV's picture is the one that comes in, and isn't said to be sent.
    expect(plexDetails({ ...converting, live: "1" })).toMatchObject({ video: { codec: "HEVC" }, to: { codec: "H.264" } });
  });

  it("says what converts it only where it's known", () => {
    const by = (t: object) => {
      const { decoded, encoded } = plexDetails({ Media: [media("7", "720p", "h264")], TranscodeSession: { videoDecision: "transcode", videoCodec: "h264", ...t } }) ?? {};
      return [decoded, encoded];
    };
    expect(by({ transcodeHwRequested: false })).toEqual(["software", "software"]);
    expect(by({ transcodeHwRequested: true, transcodeHwEncoding: "nvenc" })).toEqual(["software", "hardware"]);
    // A name that isn't one of Plex's for hardware, and a Plex that says
    // nothing of it at all.
    expect(by({ transcodeHwRequested: true, transcodeHwEncoding: "somethingnew" })).toEqual(["software", undefined]);
    expect(by({})).toEqual([undefined, undefined]);
  });
});

describe("Tautulli's", () => {
  const playing = { bandwidth: "8420", video_decision: "transcode", video_codec: "hevc", video_full_resolution: "4K", stream_video_codec: "h264", stream_video_full_resolution: "1080p" };

  it("has both qualities, and what converts it", () => {
    expect(tautulliDetails({ ...playing, transcode_hw_decoding: 0, transcode_hw_encoding: 1, transcode_hw_encode: "nvenc" })).toEqual({
      kbps: 8420,
      video: { size: "4K", codec: "HEVC" },
      to: { size: "1080p", codec: "H.264" },
      decoded: "software",
      encoded: "hardware",
    });
    // An older one that doesn't say, and a name Tautulli doesn't know.
    expect(tautulliDetails(playing)?.encoded).toBeUndefined();
    expect(tautulliDetails({ ...playing, transcode_hw_encoding: 0, transcode_hw_encode: "somethingnew" })?.encoded).toBeUndefined();
  });

  it("has the file's of one that isn't converted, and leaves out what's blank", () => {
    expect(tautulliDetails({ ...playing, video_decision: "direct play", stream_video_codec: "hevc", stream_video_full_resolution: "4K" })).toEqual({ kbps: 8420, video: { size: "4K", codec: "HEVC" } });
    // A song's: no video, and "p" for no size.
    expect(tautulliDetails({ bandwidth: "", video_decision: "", video_codec: "", video_full_resolution: "p" })).toBeUndefined();
    expect(tautulliDetails({ ...playing, video_full_resolution: undefined, video_resolution: "480" })?.video).toEqual({ size: "480p", codec: "HEVC" });
    expect(tautulliDetails({ ...playing, live: 1 })).toMatchObject({ video: { codec: "HEVC" }, to: { codec: "H.264" } });
  });
});

describe("Jellyfin's and Emby's", () => {
  const film = { MediaStreams: [{ Type: "Audio", Codec: "aac" }, { Type: "Video", Codec: "h264", Width: 1920, Height: 800, IsInterlaced: false, BitRate: 2_940_619 }] };
  const converting = (t: object) => ({
    NowPlayingItem: film,
    PlayState: { PlayMethod: "Transcode" },
    TranscodingInfo: { VideoCodec: "h264", IsVideoDirect: false, Bitrate: 1_436_000, Width: 1280, Height: 533, ...t },
  });

  it("have what the video is converted to", () => {
    expect(jellyfinDetails(converting({ HardwareAccelerationType: "none" }))).toEqual({
      kbps: 1436,
      video: { size: "1080p", codec: "H.264" },
      to: { size: "720p", codec: "H.264" },
      decoded: "software",
      encoded: "software",
    });
    expect(embyDetails(converting({ VideoDecoderIsHardware: false, VideoEncoderIsHardware: true }))).toMatchObject({ decoded: "software", encoded: "hardware" });
  });

  // Seen on Jellyfin 12.4: "vaapi" of a video it only copied, as it's the
  // server's setting.
  it("don't take Jellyfin's setting for what a stream uses", () => {
    const d = jellyfinDetails(converting({ HardwareAccelerationType: "vaapi" }));
    expect(d).not.toHaveProperty("decoded");
    expect(d).not.toHaveProperty("encoded");
    expect(jellyfinDetails(converting({}))).not.toHaveProperty("encoded");
    expect(embyDetails(converting({}))).not.toHaveProperty("encoded");
    // But say that it's on.
    expect(d).toMatchObject({ hardwareOn: true });
    expect(jellyfinDetails(converting({ HardwareAccelerationType: "none" }))).not.toHaveProperty("hardwareOn");
    expect(jellyfinDetails(converting({}))).not.toHaveProperty("hardwareOn");
  });

  it("say nothing of converting a video that's copied, or a file played as it is", () => {
    const copied = converting({ IsVideoDirect: true, Bitrate: 6_009_238, HardwareAccelerationType: "none", VideoEncoderIsHardware: false });
    expect(jellyfinDetails(copied)).toEqual({ video: { size: "1080p", codec: "H.264" } });
    expect(embyDetails({ ...copied, TranscodingInfo: { ...copied.TranscodingInfo, Bitrate: 3_324_619 } })).toEqual({ kbps: 3325, video: { size: "1080p", codec: "H.264" } });
    // What it converted before is still there.
    expect(jellyfinDetails({ ...converting({}), PlayState: { PlayMethod: "DirectPlay" } })).toEqual({ video: { size: "1080p", codec: "H.264" } });
    // A song, and a session that says nothing.
    expect(jellyfinDetails({ NowPlayingItem: { MediaStreams: [{ Type: "Audio", Codec: "flac" }] }, PlayState: { PlayMethod: "Transcode" }, TranscodingInfo: { AudioCodec: "aac", IsVideoDirect: false } })).toBeUndefined();
    for (const none of [null, {}, { NowPlayingItem: null, TranscodingInfo: null }]) expect(jellyfinDetails(none)).toBeUndefined();
  });

  it("name a size by the smallest it fits", () => {
    const size = (Width: number, Height: number, IsInterlaced = false) => jellyfinDetails({ NowPlayingItem: { MediaStreams: [{ Type: "Video", Width, Height, IsInterlaced }] } })?.video?.size;
    expect([size(3840, 1608), size(4096, 1716), size(1920, 1088), size(1440, 1080), size(1080, 1920), size(720, 576), size(720, 480), size(720, 300)]).toEqual([
      "4K", "4K", "1080p", "1080p", "1080p", "576p", "480p", "480p",
    ]);
    expect(size(1920, 1080, true)).toBe("1080i");
    expect(size(0, 0)).toBeUndefined();
  });
});

describe("in words", () => {
  it("say what's known", () => {
    expect(qualitySaid({ video: { size: "4K", codec: "HEVC" }, to: { codec: "H.264" } })).toEqual({ from: "4K HEVC", to: "H.264" });
    expect(convertedSaid({ decoded: "hardware", encoded: "hardware" })).toBe("in hardware");
    expect(convertedSaid({ decoded: "software", encoded: "hardware" })).toBe("partly in software (decoding)");
    expect(convertedSaid({ decoded: "hardware", encoded: "software" })).toBe("partly in software (encoding)");
    expect(convertedSaid({ encoded: "hardware" })).toBe("encoded in hardware");
    expect(convertedSaid({})).toBeNull();
    expect(convertedSaid({ hardwareOn: true })).toBe("set to use hardware");
  });

  it("count a rate in megabits, as the services do", () => {
    expect([320, 999.6, 1436, 8420, 9960, 62_400, 999_400, 999_600, 1_436_000, 12_400_000].map(bitrateSaid)).toEqual(["320 kbps", "1.0 Mbps", "1.4 Mbps", "8.4 Mbps", "10 Mbps", "62 Mbps", "999 Mbps", "1.0 Gbps", "1.4 Gbps", "12 Gbps"]);
  });

  it("add up only the rates that are given", () => {
    const of = (kbps?: number, remote?: boolean) => ({ details: kbps ? { kbps } : { video: { size: "4K" } }, remote });
    expect(bandwidthOf([of(100), {}, of(), of(50)])).toEqual({ kbps: 150, streams: 2 });
    expect(bandwidthOf([{}, of()])).toBeUndefined();
    // And what leaves the home, where each says where it plays.
    expect(bandwidthOf([of(100, true), of(50, false), of(undefined, true)])).toEqual({ kbps: 150, streams: 2, away: 100 });
    // Not a rate, or no stream's.
    expect(tautulliDetails({ bandwidth: "-5" })).toBeUndefined();
    expect(plexDetails({ Session: { bandwidth: 9e12 } })).toBeUndefined();
  });

  it("add up several servers', saying what leaves the home as far as it's known", () => {
    const plex = { kbps: 42_000, streams: 2, away: 11_000 };
    const emby = { kbps: 2_600, streams: 1 };
    expect(bothBandwidths(undefined, plex)).toBe(plex);
    expect(bothBandwidths(plex, { kbps: 8_000, streams: 1, away: 0 })).toEqual({ kbps: 50_000, streams: 3, away: 11_000 });
    expect(bothBandwidths(plex, emby)).toEqual({ kbps: 44_600, streams: 3, away: 11_000, partly: true });
    expect(bothBandwidths(emby, emby)).toEqual({ kbps: 5_200, streams: 2 });
    expect(bandwidthSaid(plex, 2)).toBe("11 Mbps outside home");
    expect(bandwidthSaid(plex, 5)).toBe("11 Mbps outside home · 3 unknown");
    expect(bandwidthSaid(bothBandwidths(plex, emby)!, 3)).toBe("At least 11 Mbps outside home");
    expect(bandwidthSaid({ ...plex, away: 0 }, 2)).toBe("All at home");
    expect(bandwidthSaid({ ...plex, away: 0 }, 3)).toBe("Of 2 streams · 1 unknown");
    expect(bandwidthSaid(emby, 1)).toBe("Across every stream");
  });
});
