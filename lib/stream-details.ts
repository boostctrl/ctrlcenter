// What a media admin checks of a stream, past how it plays (#802): what it
// takes of the network, whether the server's graphics hardware converts its
// video, and from which quality to which. Plex, Tautulli, Jellyfin and Emby
// each say some of it in words of their own, and what one doesn't say is left
// out, never worked out from the rest. For an admin's pages alone: a member's
// view of what's playing has the titles, as before.
//
// The fields are as Tautulli 2.19 (and the Plex sessions it reads), Jellyfin
// 10.8 to 12.4 and Emby 4.10 send them.

export type VideoQuality = { size?: string; codec?: string };
export type ConvertedBy = "hardware" | "software";
export type StreamDetails = {
  // Kilobits a second.
  kbps?: number;
  // The video as the file has it and, while it's converted, as it's sent.
  video?: VideoQuality;
  to?: VideoQuality;
  // What reads the file's video, and what makes the new one.
  decoded?: ConvertedBy;
  encoded?: ConvertedBy;
  // Its server has hardware switched on for it, and doesn't say whether it's
  // used (Jellyfin).
  hardwareOn?: true;
};

// How many streams of one server are kept with what each is. With more, the
// count and the bandwidth are still of them all.
export const STREAMS_KEPT = 50;

type Raw = Record<string, unknown>;
const word = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const yes = (v: unknown) => v === true || v === 1 || v === "1";
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => x !== null && typeof x === "object") : []);
const obj = (v: unknown): Raw => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});

// Without what isn't known, and undefined with nothing known.
function known<T extends object>(o: T): T | undefined {
  const kept = Object.entries(o).filter(([, v]) => v !== undefined);
  return kept.length > 0 ? (Object.fromEntries(kept) as T) : undefined;
}

// A rate past any stream's is a field that means something else.
const MOST_KBPS = 1_000_000;
const rate = (kbps: number | null) => (kbps !== null && kbps > 0 && kbps < MOST_KBPS ? Math.round(kbps) : undefined);

const CODECS: Record<string, string> = {
  h264: "H.264",
  avc: "H.264",
  avc1: "H.264",
  h265: "HEVC",
  hevc: "HEVC",
  hvc1: "HEVC",
  av1: "AV1",
  vp8: "VP8",
  vp9: "VP9",
  vc1: "VC-1",
  mpeg1video: "MPEG-1",
  mpeg2video: "MPEG-2",
  mpeg4: "MPEG-4",
};
// "*" is Plex's word for a codec it keeps as it is.
function codecName(v: unknown): string | undefined {
  const c = word(v).toLowerCase();
  return CODECS[c] ?? (/^[a-z0-9][a-z0-9._-]{0,15}$/.test(c) ? c.toUpperCase() : undefined);
}

// Plex's names for a size: "1080", "1080p", "4k", "sd". `interlaced`, as its
// scan type says, where the name doesn't.
function namedSize(v: unknown, interlaced = false): string | undefined {
  const s = word(v).toLowerCase();
  if (s === "sd" || s === "2k" || s === "4k" || s === "8k") return s.toUpperCase();
  const m = /^(\d{3,4})([ip])?$/.exec(s);
  if (!m) return undefined;
  return m[1] === "2160" ? "4K" : m[1] === "4320" ? "8K" : `${m[1]}${m[2] ?? (interlaced ? "i" : "p")}`;
}

// The name of the smallest usual size a picture fits, so a wide film of
// 1920 by 800 is 1080p. The little over is what a codec rounds up to.
const SIZES: [wide: number, high: number, name: string][] = [
  [426, 240, "240p"],
  [640, 360, "360p"],
  [854, 480, "480p"],
  [1024, 576, "576p"],
  [1280, 720, "720p"],
  [1920, 1080, "1080p"],
  [2560, 1440, "1440p"],
  [4096, 2304, "4K"],
  [8192, 4608, "8K"],
];
function measuredSize(width: unknown, height: unknown, interlaced = false): string | undefined {
  const [w, h] = [num(width), num(height)];
  if (w === null || h === null || w <= 0 || h <= 0) return undefined;
  const [wide, high] = [Math.max(w, h), Math.min(w, h)];
  const name = SIZES.find(([W, H]) => wide <= W + 16 && high <= H + 16)?.[2];
  return interlaced ? name?.replace(/p$/, "i") : name;
}

// --- Plex ---

const isVideo = (s: Raw) => num(s.streamType) === 1;
const videoOf = (media: Raw): Raw | undefined => {
  const parts = list(media.Part);
  const streams = list((parts.find((p) => yes(p.selected)) ?? parts[0])?.Stream).filter(isVideo);
  return streams.find((s) => yes(s.selected)) ?? streams[0];
};
// One version of an item, in a session or in the library.
function plexQuality(media: Raw): VideoQuality | undefined {
  const video = videoOf(media);
  const interlaced = word(video?.scanType).toLowerCase() === "interlaced";
  return known({
    size: namedSize(media.videoResolution, interlaced) ?? measuredSize(media.width, media.height, interlaced),
    codec: codecName(media.videoCodec) ?? codecName(video?.codec),
  });
}
const playedMedia = (session: Raw): Raw => {
  const media = list(session.Media);
  return media.find((m) => yes(m.selected)) ?? media[0] ?? {};
};
const converts = (session: Raw) => word(obj(session.TranscodeSession).videoDecision).toLowerCase() === "transcode";

// The names Plex gives a hardware decoder and encoder. Another's name isn't
// taken for either.
const HARDWARE = new Set(["d3d11va", "dxva2", "videotoolbox", "mediacodecndk", "vaapi", "nvdec", "qsv", "mf", "nvenc"]);
const engine = (v: unknown): ConvertedBy | undefined => {
  const name = word(v).toLowerCase();
  return name === "" ? "software" : HARDWARE.has(name) ? "hardware" : undefined;
};

// What a session converting its video plays from: while it does, Plex gives
// the picture as it's sent, and the item in the library has the file's. Null
// for one that converts none, and for live TV, which is in no library.
export function plexSourceOf(session: unknown): { item: string; media: string } | null {
  const s = obj(session);
  const item = word(s.ratingKey);
  if (!converts(s) || yes(s.live) || !/^\d{1,20}$/.test(item)) return null;
  return { item, media: word(playedMedia(s).id) };
}
// The versions the library has of an item, from its own page there.
export type PlexVersion = { id: string; quality?: VideoQuality };
export const plexVersions = (item: unknown): PlexVersion[] =>
  list(list(obj(obj(item).MediaContainer).Metadata)[0]?.Media).map((m) => ({ id: word(m.id), quality: plexQuality(m) }));
// The one it plays, by its id: with several, and none of them it, it isn't
// known which.
export const plexSourceQuality = (versions: readonly PlexVersion[], media: string): VideoQuality | undefined =>
  (versions.find((v) => v.id === media) ?? (versions.length === 1 ? versions[0] : undefined))?.quality;

export function plexDetails(session: unknown, source?: VideoQuality): StreamDetails | undefined {
  const s = obj(session);
  const t = obj(s.TranscodeSession);
  const now = plexQuality(playedMedia(s));
  const kbps = rate(num(obj(s.Session).bandwidth));
  if (!converts(s)) return known({ kbps, video: now });
  // A Plex too old to say whether hardware was asked for doesn't say it
  // wasn't used either.
  const says = ["transcodeHwRequested", "transcodeHwDecoding", "transcodeHwEncoding"].some((k) => t[k] !== undefined);
  return known({
    kbps,
    video: known({ size: source?.size, codec: codecName(t.sourceVideoCodec) ?? source?.codec }),
    // Live TV's picture is the one that comes in.
    to: known({ size: yes(s.live) ? undefined : now?.size, codec: codecName(t.videoCodec) ?? (yes(s.live) ? undefined : now?.codec) }),
    decoded: says ? engine(t.transcodeHwDecoding) : undefined,
    encoded: says ? engine(t.transcodeHwEncoding) : undefined,
  });
}

// --- Tautulli ---

export function tautulliDetails(session: unknown): StreamDetails | undefined {
  const s = obj(session);
  const kbps = rate(num(s.bandwidth));
  const size = (full: unknown, bare: unknown) => namedSize(full) ?? namedSize(bare);
  const live = yes(s.live);
  const video = known({ size: size(s.video_full_resolution, s.video_resolution), codec: codecName(s.video_codec) });
  const sent = known({ size: size(s.stream_video_full_resolution, s.stream_video_resolution), codec: codecName(s.stream_video_codec) });
  if (word(s.video_decision).toLowerCase() !== "transcode") return known({ kbps, video: video ?? sent });
  // Tautulli's own word for each, and the name Plex gave: one it doesn't know
  // for hardware's isn't taken for software.
  const by = (flag: unknown, name: unknown): ConvertedBy | undefined => (flag === undefined ? undefined : yes(flag) ? "hardware" : engine(name));
  return known({
    kbps,
    video: known({ size: live ? undefined : video?.size, codec: video?.codec }),
    to: known({ size: live ? undefined : sent?.size, codec: sent?.codec }),
    decoded: by(s.transcode_hw_decoding, s.transcode_hw_decode),
    encoded: by(s.transcode_hw_encoding, s.transcode_hw_encode),
  });
}

// --- Jellyfin, and Emby, which it came from ---

function sessionDetails(session: unknown, copies: boolean, by: (t: Raw) => Pick<StreamDetails, "decoded" | "encoded" | "hardwareOn">): StreamDetails | undefined {
  const s = obj(session);
  const file = list(obj(s.NowPlayingItem).MediaStreams).find((m) => word(m.Type).toLowerCase() === "video");
  const video = file && known({ size: measuredSize(file.Width, file.Height, yes(file.IsInterlaced)), codec: codecName(file.Codec) });
  const t = obj(s.TranscodingInfo);
  // What it last converted for this player may still be there once it plays
  // the next file directly. A song has no video to convert.
  if (word(obj(s.PlayState).PlayMethod).toLowerCase() === "directplay" || codecName(t.VideoCodec) === undefined) return known({ video });
  const kbps = rate((num(t.Bitrate) ?? 0) / 1000);
  if (t.IsVideoDirect !== false) return known({ kbps: copies ? kbps : undefined, video });
  return known({
    kbps,
    video,
    to: known({ size: measuredSize(t.Width, t.Height), codec: codecName(t.VideoCodec) }),
    ...by(t),
  });
}

// Jellyfin gives its own setting for hardware, not whether this stream uses
// it: a video it only copies has it too, and one the hardware can't do is
// converted without. Off, it's software for certain; on, that's all it says. And of
// a video it copies, its bandwidth is no use: 6.0 Mbps for a file of 3.1.
export const jellyfinDetails = (session: unknown) =>
  sessionDetails(session, false, (t) => {
    const set = word(t.HardwareAccelerationType).toLowerCase();
    return set === "none" ? { decoded: "software", encoded: "software" } : set !== "" ? { hardwareOn: true } : {};
  });

// Emby says it of each stream.
const byHardware = (v: unknown): ConvertedBy | undefined => (v === true ? "hardware" : v === false ? "software" : undefined);
export const embyDetails = (session: unknown) =>
  sessionDetails(session, true, (t) => known({ decoded: byHardware(t.VideoDecoderIsHardware), encoded: byHardware(t.VideoEncoderIsHardware) }) ?? {});

// --- In words ---

const qualityWords = (q: VideoQuality | undefined) => [q?.size, q?.codec].filter(Boolean).join(" ");

// "4K HEVC" as it is, or what it's converted from and to: either may be known
// alone.
export function qualitySaid(d: StreamDetails): { from: string; to: string } {
  return { from: qualityWords(d.video), to: qualityWords(d.to) };
}

// What converts the video: "in hardware", "in software", or in part.
export function convertedSaid({ decoded, encoded, hardwareOn }: Pick<StreamDetails, "decoded" | "encoded" | "hardwareOn">): string | null {
  if (decoded && decoded === encoded) return `in ${decoded}`;
  if (decoded && encoded) return `partly in software (${decoded === "software" ? "decoding" : "encoding"})`;
  if (decoded) return `decoded in ${decoded}`;
  if (encoded) return `encoded in ${encoded}`;
  return hardwareOn ? "set to use hardware" : null;
}
// Whether the server's processor does it, or half of it: hard work, which it
// may not keep up with.
export const inSoftware = ({ decoded, encoded }: Pick<StreamDetails, "decoded" | "encoded">) => decoded === "software" || encoded === "software";

// "8.4 Mbps", "62 Mbps", "320 kbps", "1.4 Gbps": in bits, as Plex, Tautulli and Jellyfin
// themselves have it (#1398).
export function bitrateSaid(kbps: number): string {
  if (Math.round(kbps) < 1000) return `${Math.round(kbps)} kbps`;
  const [n, unit] = kbps < 999_500 ? [kbps / 1000, "Mbps"] : [kbps / 1_000_000, "Gbps"];
  return `${n >= 9.95 ? Math.round(n) : n.toFixed(1)} ${unit}`;
}

// What several streams take together, and how many of them say: undefined when
// none does. `away` is what of it goes outside the home, absent where the
// server doesn't say where any of them plays (Emby), and `partly` marks a sum
// with some of those in it.
export type Bandwidth = { kbps: number; streams: number; away?: number; partly?: true };
export function bandwidthOf(streams: readonly { details?: StreamDetails; remote?: boolean }[]): Bandwidth | undefined {
  const said = streams.filter((s) => s.details?.kbps);
  if (said.length === 0) return undefined;
  const sum = (of: typeof said) => of.reduce((n, s) => n + s.details!.kbps!, 0);
  return { kbps: sum(said), streams: said.length, ...(said.every((s) => s.remote !== undefined) ? { away: sum(said.filter((s) => s.remote)) } : {}) };
}
export function bothBandwidths(a: Bandwidth | undefined, b: Bandwidth | undefined): Bandwidth | undefined {
  if (!a || !b) return a ?? b;
  const partly = a.partly || b.partly || (a.away === undefined) !== (b.away === undefined);
  const away = a.away === undefined && b.away === undefined ? undefined : (a.away ?? 0) + (b.away ?? 0);
  return { kbps: a.kbps + b.kbps, streams: a.streams + b.streams, ...(away === undefined ? {} : { away }), ...(partly ? { partly } : {}) };
}

// Under their total: what of it leaves the home, which is what an upload
// speed has to carry, and how many of them don't say.
export function bandwidthSaid(b: Bandwidth, total: number): string {
  const unknown = Math.max(0, total - b.streams);
  const parts = [
    b.away ? `${b.partly ? "at least " : ""}${bitrateSaid(b.away)} outside home` : b.away === 0 && !b.partly && unknown === 0 ? "all at home" : unknown > 0 ? `of ${b.streams} ${b.streams === 1 ? "stream" : "streams"}` : null,
    unknown > 0 ? `${unknown} unknown` : null,
  ].filter(Boolean);
  const said = parts.join(" · ") || "across every stream";
  return said.charAt(0).toUpperCase() + said.slice(1);
}
