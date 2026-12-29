// Inbound webhook payload parsers (#204, #345, #346). Sonarr/Radarr/Seerr POST
// an event to /api/hooks/<service>; these pure functions fold each app's
// payload into a WebhookReport — the structured record the email renders in
// full (lib/webhook-email.ts) — and the flat { title, body, url } every other
// alert channel relays (lib/alerts.ts sendNotification). An event that may be
// one of a burst (a season's episodes, one event each) also names the digest
// it joins; lib/webhook-digest.ts holds the burst and mergeDigest() below
// folds it into one notification. Parsing is lenient — the apps let the admin
// choose which triggers fire, and payload shapes drift across versions, so a
// recognized event gets a tidy report and anything else falls back to a
// humanized "<App> <event>: <title>" rather than being dropped. Client-safe
// (imports only ./schema) so a preview can run it in the browser; unit-tested
// directly (no IO here).

import type { TimeFormat } from "./datetime";
import type { WebhookService } from "./schema";

export type NotificationLevel = "info" | "success" | "warning" | "error";

// One labelled row of a report. `value` is plain text ("\n" breaks a line,
// never HTML); `href` links it only when the renderer finds it http(s); `mono`
// marks release and file names for a monospace, breakable rendering.
export type ReportFact = {
  label: string;
  value: string;
  href?: string;
  mono?: boolean;
};

// Everything a channel might show about one event. The email renders it
// all, and so does each chat and push service as far as it can (#534);
// toContent() flattens it to the one line a channel without reports sends.
// Every string here is payload text, cut to a readable length as it is read
// (the bounds below) but never escaped — the renderer escapes.
export type WebhookReport = {
  service: WebhookService;
  // The sender's instanceName when it is short, else the fixed app name.
  app: string;
  // The raw instanceName; the footer shows it only when it differs from app.
  instance?: string;
  // The upstream event id ("Download", "MEDIA_PENDING").
  eventType: string;
  // A short label for the event: a fixed one ("Imported") for the types we
  // know, the humanized event type for the rest.
  event: string;
  level: NotificationLevel;
  // The series or movie title; the event's own line when there is no media.
  headline: string;
  // "Season 4 · Episodes 3–4 · Aired Jun 25, 2025"
  subtitle?: string;
  // The subject tail, and what the other channels say: "The Bear S04E03-E04".
  summary: string;
  // Up to five scan tokens (quality, size, group…) for the preheader and the
  // flat body; the facts carry the same in full.
  chips?: string[];
  facts: ReportFact[];
  messageLabel?: "Overview" | "Message" | "Description" | "Comment";
  // Free text (an overview, a health message), at most MAX_MESSAGE; the
  // email shows 600 of it.
  message?: string;
  // https only — a plain-http poster would be blocked or mixed-content.
  image?: { url: string; alt: string };
  // The title's TMDB page, whose link preview shows its poster where no
  // image can go (Nextcloud Talk, #536). A burst keeps the one of the title
  // whose poster it shows.
  page?: string;
  // The one button; a non-http(s) URL renders as text.
  link?: { label: string; url: string };
  // The hidden inbox preview; the renderer derives summary + chips when absent.
  preheader?: string;
};

// One thing a burst is made of — an episode, a movie, a request — with what
// its own event knew about it, so the merged report can show a quality or a
// size when every item agrees. `id` dedupes a resent event; `season` and
// `episode` let the merged title carry a range — `airDate` ("YYYY-MM-DD")
// in their place for a daily series' episode, whose code means nothing
// (#351) — and `upgrade` lets a burst of nothing but upgrades say so, and
// marks the delete an upgrade made, which its import folds away (#351).
export type DigestItem = {
  id: string;
  label: string;
  season?: number;
  episode?: number;
  airDate?: string;
  upgrade?: boolean;
  quality?: string;
  sizeBytes?: number;
  indexer?: string;
  client?: string;
  requester?: string;
  image?: WebhookReport["image"];
  page?: string;
  link?: WebhookReport["link"];
};

export type DigestNoun = "episodes" | "movies" | "requests" | "series";

// How an event joins a burst (#346): events sharing `key` — the service, the
// sender's instance, the event type and, for a Sonarr series, the series,
// "sonarr|Sonarr 4K|Download|12" — merge into one notification whose title
// is `lead` with {n} for the count — "Sonarr imported {n} episodes of The
// Bear" — and whose report leads with `headline`. Absent when the event is
// never held (a Test, a health issue, anything without a subject).
export type WebhookDigest = {
  key: string;
  // The sender alone — the service and its instance, "sonarr|Sonarr 4K" —
  // for a burst scope that holds everything one app posts together (#359).
  sender: string;
  lead: string;
  headline: string;
  // The merged report's event label — the group's, not the opening event's:
  // a Download burst says "Imported" whether its files were new or upgrades
  // (the key doesn't tell them apart), so a burst mixing both is never
  // mislabelled; one of nothing but upgrades says "Upgraded", read off its
  // items (#351). Its level is the opener's; labels sharing a key share one.
  event: string;
  noun: DigestNoun;
  items: DigestItem[];
  // An upgrade's delete and its import, paired by key (#351): Sonarr posts
  // the delete of the file an upgrade replaces (EpisodeFileDelete, reason
  // Upgrade) beside the import, which already says what it replaced. The
  // delete names the import burst it adds nothing to (`foldInto`), the
  // import the delete burst whose covered items it makes redundant
  // (`folds`); lib/webhook-digest.ts folds the pair into one notification.
  foldInto?: string;
  folds?: string;
};

// What a renderer reads of a report: everything but where it was parsed from.
export type ReportSheet = Omit<WebhookReport, "service" | "eventType">;

// What the channels relay: the flat contract every builder reads, plus the
// report the email renders and, for an event that may be one of a burst, the
// digest it joins. `sheet` is a report made here rather than parsed from a
// payload — an alert's (#534) — which every renderer shows as it would a
// relayed one, without the "relayed from" line.
export type WebhookNotification = {
  title: string;
  body?: string;
  url?: string;
  report?: WebhookReport;
  sheet?: ReportSheet;
  digest?: WebhookDigest;
  // What a summary made here is of, and how many more it only counts, so one
  // that's sent late with others can hand them on (mergeLate).
  held?: { parts: WebhookNotification[]; more: number };
};

// A burst as the digest store hands it to mergeDigest(): the first event
// whole (sent unchanged when it stayed alone), the last one (sent when every
// event was about the one item — an upgrade re-import supersedes the import
// it replaced), how many events joined, the items kept (deduped by id, in
// arrival order) and how many were dropped past the store's cap — counted so
// the merged title stays honest.
export type DigestGroup = {
  first: WebhookNotification;
  last?: WebhookNotification;
  events: number;
  items: DigestItem[];
  dropped: number;
};

// What a renderer needs beyond the notification: when it happened, the site's
// zone for the local-time line, the site title for the footer, and the admin's
// report options, taken from settings.webhooks through reportOptions() below
// (#347) — every field defaults to the full report.
export type ReportOptions = {
  poster?: boolean;
  facts?: boolean;
  synopsis?: boolean;
  subjectPrefix?: string;
};
export type NotificationContext = {
  at: number;
  timeZone: string;
  // How its times are written (#1225).
  timeFormat: TimeFormat;
  siteTitle: string;
  options?: ReportOptions;
  // Called when a service's cap leaves some of the facts out, which is how
  // what a channel missed finds what one message holds (#1364). Only for a
  // message built to measure: never kept with one.
  onCut?: () => void;
};

// The report options out of the webhooks settings (#347): the four keys the
// renderer reads and nothing beside them, so the service tokens stored next
// to them never ride along in a context.
export function reportOptions(w: ReportOptions): ReportOptions {
  return { poster: w.poster, facts: w.facts, synopsis: w.synopsis, subjectPrefix: w.subjectPrefix };
}

// What the relay knows beyond the payload (#352): the service's own address
// as saved in Settings → Monitoring → Inbound webhooks, the target of the
// report's "Open in …" button and the push channels' link when the payload
// names none — Seerr's never does, and an Arr's applicationUrl is blank
// until set in its own settings. Checked like a payload URL (httpUrl
// below): http(s) and bounded, or no link.
//
// `app` and `source` say which integration posted (#801): its name heads the
// report in place of the sender's own ("Sonarr 4K imported …"), `label`
// stands in for the type's name when neither names one, and its id
// keeps its bursts apart from another's of the same type, whatever their
// payloads call themselves.
export type ParseOptions = { url?: string; app?: string; label?: string; source?: string };

// --- Bounds ---

// Every string the parsers read is the sender's, from a body of up to 256 KB
// (the route's MAX_BYTES), and what leaves here is held as is — by the
// report, by the flat title and body every channel posts, by the digest
// store. So each kind of text is cut where it is read, to what it can be
// read as, and no renderer is trusted to: a name, a title or a fact value
// is a line or three; a message or an overview a few paragraphs (the email
// shows 600 of it); a URL is taken whole, as browsers do, or not at all; a
// list is walked only as far as the digest store keeps items per event.
// What heads the report — headline, summary, subtitle, event label,
// instance, the poster's alt — is composed of those and could outgrow them,
// so toContent() cuts it once more. What the digest store keeps per item
// and per group is cut where it is made (digestOf). A fact holds at most a
// lineList — FACT_LINES lines of MAX_LABEL and the "and N more" line — and
// a joined list of names (languages, custom formats) is cut to that.
const MAX_TEXT = 300;
const MAX_MESSAGE = 2000;
const MAX_URL = 2048;
const MAX_LIST = 200;
const MAX_HEAD = 200;
const MAX_LABEL = 120;
const MAX_LEAD = 200;
const FACT_LINES = 24;
const MAX_FACT = (FACT_LINES + 1) * (MAX_LABEL + 1);

// --- Small value helpers ---

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

// A trimmed string, or "" for anything else — including Seerr's "{{var}}"
// placeholders, which its default JSON template leaves in a field it has no
// value for. `text` is the whole of it, for a URL; `str` is a line of it,
// and `prose` a message.
const text = (v: unknown): string => {
  if (typeof v !== "string") return "";
  const s = v.trim();
  return /^\{\{\w+\}\}$/.test(s) ? "" : s;
};
const str = (v: unknown): string => clamp(text(v), MAX_TEXT);
const prose = (v: unknown): string => clamp(text(v), MAX_MESSAGE);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_LIST) : []);
const strs = (v: unknown): string[] => list(v).map(str).filter(Boolean);
// An id Seerr sends as a number or a numeric string.
const idOf = (v: unknown): string => {
  const s = typeof v === "number" ? String(v) : str(v);
  return /^\d+$/.test(s) ? s : "";
};
const pad2 = (n: number) => String(n).padStart(2, "0");
// A title's TMDB page from its id (#536): Sonarr sends 0 for a series TMDB
// doesn't know.
const tmdbPage = (kind: "movie" | "tv", v: unknown): string | undefined => {
  const id = idOf(v);
  return /^[1-9]/.test(id) ? `https://www.themoviedb.org/${kind}/${id}` : undefined;
};
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// "GrabbedFromInteractiveSearch" → "Grabbed from interactive search",
// "PARTIALLY_AVAILABLE" → "Partially available". A last resort for event
// types we don't special-case, so nothing goes unlabeled.
export function humanize(s: string): string {
  const spaced = s
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1).toLowerCase() : s;
}

// "1.4 GiB" / "58.3 GiB" / "812 MiB", as the apps that send them show them;
// one decimal from a gibibyte up, where it tells a remux from an encode, whole numbers below.
export function fmtBytes(n: unknown): string {
  if (typeof n !== "number" || !(n > 0)) return "";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  let s = i < 3 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");
  // The unit is picked before rounding, so 1023.6 MiB would print as "1024
  // MiB": a rounded 1024 rolls over to one of the next unit (never past TiB).
  if (Number(s) >= 1024 && i < units.length - 1) {
    i += 1;
    s = "1";
  }
  return `${s} ${units[i]}`;
}

// The "YYYY-MM-DD" an air date starts with; "" for anything else.
const isoDate = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "");

// A "YYYY-MM-DD" air date as "Jun 25, 2025"; "" for anything else. Formatted
// in UTC on purpose: an air date is a calendar day, not an instant.
export function fmtDate(s: string): string {
  const day = isoDate(s);
  if (!day) return "";
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium" }).format(d);
}

// Cut at a word boundary with one ellipsis. Mid-word only when no space sits
// past 60% of the room; trailing punctuation goes so it never reads "Title:…".
// Counted and cut in characters (Unicode code points), not UTF-16 units, so
// the mid-word cut never lands inside an emoji and leaves half of one (#441).
export function clamp(s: string, max: number): string {
  if (s.length <= max) return s;
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  if (max < 2) return "…";
  const cut = chars.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  const kept = sp >= Math.floor(max * 0.6) ? cut.slice(0, sp) : cut;
  return `${kept.join("").replace(/[\s,:;.(–—-]+$/, "")}…`;
}

// A URL stripped to what a reader scans: "themoviedb.org/movie/402431".
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

// Only https: a plain-http poster is blocked by most mail clients, and Seerr's
// template yields ".../bestv2null" when it has no image to offer. A URL past
// MAX_URL is no URL at all — cut, it would link nowhere.
function httpsUrl(v: unknown): string | undefined {
  const s = text(v);
  return s.length <= MAX_URL && /^https:\/\//i.test(s) && !/(null|undefined)$/i.test(s) ? s : undefined;
}
// The hosts Sonarr, Radarr and Seerr take their artwork from. A poster
// arrives in a webhook's payload, so it is no address to hand on unseen: a
// channel's server (Apprise, Telegram), a phone (ntfy, Gotify) and a mail
// client all fetch it, and so does CtrlCenter for Pushover. One of these
// hosts, or no poster at all (#623).
export const POSTER_HOSTS: ReadonlySet<string> = new Set(["image.tmdb.org", "artworks.thetvdb.com"]);
export function posterUrl(v: unknown): string | undefined {
  const url = httpsUrl(v);
  if (!url) return undefined;
  try {
    return POSTER_HOSTS.has(new URL(url).hostname) ? url : undefined;
  } catch {
    return undefined;
  }
}
function httpUrl(v: unknown): string | undefined {
  const s = text(v);
  return s.length <= MAX_URL && /^https?:\/\//i.test(s) ? s : undefined;
}

// "3–5, 7" from sorted numbers, with the caller's own label for each. The
// en dash is for prose; an episode code passes "-" (see episodeCodes).
function runs(nums: number[], label: (n: number) => string, dash = "–"): string {
  const out: string[] = [];
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j += 1;
    out.push(j > i ? `${label(nums[i])}${dash}${label(nums[j])}` : label(nums[i]));
    i = j + 1;
  }
  return out.join(", ");
}

// "2026-10-01 – 2026-10-07" from sorted air dates, or the one date when
// every episode aired the same day. Spaced, since the dates carry hyphens
// of their own; the merged title passes "-" (see episodeCodes).
function dateRange(dates: string[], dash = "–"): string {
  if (!dates.length) return "";
  const first = dates[0];
  const last = dates[dates.length - 1];
  return first === last ? first : `${first} ${dash} ${last}`;
}

// `daily` is the series' type: a daily series' episode is named by its air
// date, not its code (#351).
type Episode = { id?: number; season: number; episode: number; title: string; airDate: string; daily: boolean };

// "S04E03-E05" for a run within one season, "S04E01-E03, E05" with a gap,
// seasons joined with ", "; more than three seasons collapse to "S01-S05".
// An ASCII hyphen, not an en dash: the code reaches ntfy's Title header,
// which takes latin-1 only, and an en dash there would drop the header.
export function episodeCodes(eps: { season: number; episode: number }[]): string {
  const bySeason = new Map<number, Set<number>>();
  for (const e of eps) {
    const set = bySeason.get(e.season) ?? new Set<number>();
    set.add(e.episode);
    bySeason.set(e.season, set);
  }
  const seasons = [...bySeason.keys()].sort((a, b) => a - b);
  if (seasons.length > 3) return runs(seasons, (s) => `S${pad2(s)}`, "-");
  return seasons
    .map((s) => {
      const nums = [...(bySeason.get(s) ?? [])].sort((a, b) => a - b);
      return `S${pad2(s)}${runs(nums, (n) => `E${pad2(n)}`, "-")}`;
    })
    .join(", ");
}

// The sender's instanceName when it reads as a name; a long one would crowd
// the subject and the band, so it falls back to the fixed app name (the raw
// value still reaches the footer as `instance`).
function appOf(p: Record<string, unknown>, fixed: string): string {
  const name = str(p.instanceName);
  return name && name.length <= 20 ? name : fixed;
}

// A fact's value is a line (str) or a list its builder cut (lineList, the
// renames) — but a joined list of names runs as long as the sender's list,
// so every value is cut at MAX_FACT here.
function push(facts: ReportFact[], label: string, value: string, extra?: Partial<ReportFact>) {
  if (value) facts.push({ label, value: clamp(value, MAX_FACT), ...extra });
}

const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))];

// "Requested Seasons" → "Requested seasons" (an all-caps word stays).
const factLabel = (name: string) =>
  name
    .split(" ")
    .map((w, i) => (i === 0 || w === w.toUpperCase() ? w : w.toLowerCase()))
    .join(" ");

const TEST_MESSAGE = "This was a test event — the webhook is wired up.";

// --- Sonarr / Radarr (shared `eventType` shape) ---

type ArrService = "sonarr" | "radarr";

const ARR_EVENTS: Record<string, [string, NotificationLevel]> = {
  Test: ["Test", "info"],
  Grab: ["Grabbed", "info"],
  Download: ["Imported", "success"],
  DownloadFailed: ["Download failed", "error"],
  ManualInteractionRequired: ["Needs attention", "warning"],
  Health: ["Health warning", "warning"],
  HealthIssue: ["Health warning", "warning"],
  HealthRestored: ["Health restored", "success"],
  ApplicationUpdate: ["Updated", "info"],
  Rename: ["Renamed", "info"],
  SeriesAdd: ["Added", "info"],
  MovieAdded: ["Added", "info"],
  SeriesDelete: ["Deleted", "warning"],
  EpisodeFileDelete: ["Deleted", "warning"],
  MovieDelete: ["Deleted", "warning"],
  MovieFileDelete: ["Deleted", "warning"],
};

const SERIES_TYPES: Record<string, string> = {
  standard: "Series",
  anime: "Anime",
  daily: "Daily series",
};

function episodesOf(p: Record<string, unknown>): Episode[] {
  const daily = str(asRecord(p.series).type).toLowerCase() === "daily";
  return list(p.episodes).flatMap((e) => {
    const ep = asRecord(e);
    const season = num(ep.seasonNumber);
    const episode = num(ep.episodeNumber);
    return season === undefined || episode === undefined
      ? []
      : [{ id: num(ep.id), season, episode, title: str(ep.title), airDate: str(ep.airDate), daily }];
  });
}

// One episode's line: S04E03 "Scrap" — or, for a daily series, whose code
// Sonarr makes of the year and a running number (S2026E271), its air date,
// 2026-10-01 "Day 1", the way Sonarr names the file (#351). A daily episode
// with no date yet keeps its code rather than go unnamed.
const episodeLine = (e: Episode) => {
  const date = e.daily ? isoDate(e.airDate) : "";
  return `${date || `S${pad2(e.season)}E${pad2(e.episode)}`}${e.title ? ` "${e.title}"` : ""}`;
};

// `lines` one per line, stopping at `max` and saying how many of `total`
// remain — a season pack's episodes, a burst's items. Each line is cut at
// MAX_LABEL, so a fact of FACT_LINES lines never passes MAX_FACT.
function lineList(lines: string[], total: number, max: number): string {
  const kept = lines.slice(0, max).map((l) => clamp(l, MAX_LABEL));
  if (total > max) kept.push(`and ${total - max} more`);
  return kept.join("\n");
}

// One line per episode: S04E03 "Scrap". Long lists (a season pack) stop at
// 24 lines and say how many more.
function episodeLines(eps: Episode[]): string {
  return lineList(eps.map(episodeLine), eps.length, FACT_LINES);
}

// "Season 4 · Episodes 3–4 · Aired Jun 25, 2025". The air date shows only
// when every episode shares it (a season drop); a weekly pair has two.
function episodeSubtitle(eps: Episode[]): string {
  if (!eps.length) return "";
  const seasons = unique(eps.map((e) => String(e.season))).map(Number).sort((a, b) => a - b);
  const parts: string[] = [];
  if (seasons.length === 1) {
    const nums = unique(eps.map((e) => String(e.episode))).map(Number).sort((a, b) => a - b);
    parts.push(`Season ${seasons[0]}`);
    parts.push(nums.length === 1 ? `Episode ${nums[0]}` : `Episodes ${runs(nums, String)}`);
  } else {
    parts.push(`Seasons ${runs(seasons, String)}`, `${eps.length} episodes`);
  }
  // Every episode, not every episode with a date: unique() drops an empty
  // one, and a pair with one TBA episode would read as aired together.
  const dates = eps.map((e) => e.airDate);
  const aired = dates[0] && dates.every((d) => d === dates[0]) ? fmtDate(dates[0]) : "";
  if (aired) parts.push(`Aired ${aired}`);
  return parts.join(" · ");
}

// The first https artwork, preferring the poster.
function arrImage(images: unknown, title: string): WebhookReport["image"] {
  const imgs = list(images).map(asRecord);
  for (const type of ["poster", "fanart", "banner"]) {
    const hit = imgs.find((i) => str(i.coverType).toLowerCase() === type);
    const url = hit && posterUrl(hit.remoteUrl);
    if (url) return { url, alt: title ? `${title} poster` : "Poster" };
  }
  return undefined;
}

type Media = {
  title: string;
  year?: number;
  genres: string[];
  type: string;
  summary: string;
  subtitle?: string;
  image?: WebhookReport["image"];
  page?: string;
  episodes: Episode[];
  // A daily series' episodes by air date, "2026-10-01 - 2026-10-03", when
  // every one has a date (see arrMedia).
  aired?: string;
};

// The series or movie an arr event is about, in the words every event shares.
function arrMedia(service: ArrService, p: Record<string, unknown>): Media {
  if (service === "radarr") {
    const movie = asRecord(p.movie);
    const remote = asRecord(p.remoteMovie);
    const title = str(movie.title) || str(remote.title);
    const year = num(movie.year) || num(remote.year) || undefined;
    const genres = strs(movie.genres).slice(0, 3);
    return {
      title,
      year,
      genres,
      type: "Movie",
      summary: title && year ? `${title} (${year})` : title,
      subtitle: title
        ? [year ? String(year) : "", "Movie", genres.join(", ")].filter(Boolean).join(" · ")
        : undefined,
      image: arrImage(movie.images, title),
      page: tmdbPage("movie", movie.tmdbId) ?? tmdbPage("movie", remote.tmdbId),
      episodes: [],
    };
  }
  const series = asRecord(p.series);
  const title = str(series.title);
  const year = num(series.year) || undefined;
  const genres = strs(series.genres).slice(0, 3);
  const type = SERIES_TYPES[str(series.type).toLowerCase()] ?? "Series";
  const episodes = episodesOf(p);
  // A daily series' episodes go by their air dates, not the codes Sonarr
  // makes of the year and a running number (S2026E271), as their lines and
  // the digest already do (#351): in the title and summary (ASCII, see
  // episodeCodes) and the subtitle. One with no date yet keeps them all on
  // their codes (#452).
  const days = episodes.map((e) => (e.daily ? isoDate(e.airDate) : "")).sort();
  const aired = episodes.length && days.every(Boolean) ? dateRange(days, "-") : "";
  const codes = aired || episodeCodes(episodes);
  return {
    title,
    year,
    genres,
    type,
    summary: codes ? [title, codes].filter(Boolean).join(" ") : title && year ? `${title} (${year})` : title,
    subtitle: aired
      ? dailySubtitle(episodes.length, unique(days))
      : episodes.length
        ? episodeSubtitle(episodes)
        : title
          ? [year ? String(year) : "", type, genres.join(", ")].filter(Boolean).join(" · ")
          : undefined,
    image: arrImage(series.images, title),
    page: tmdbPage("tv", series.tmdbId),
    episodes,
    ...(aired ? { aired } : {}),
  };
}

// "Aired Oct 1, 2026", or "3 episodes · Aired Oct 1, 2026 – Oct 3, 2026":
// a daily series' subtitle, from its episodes' sorted air dates (#452).
function dailySubtitle(count: number, days: string[]): string {
  const first = fmtDate(days[0]);
  const last = fmtDate(days[days.length - 1]);
  const when = first === last ? first : `${first} – ${last}`;
  return [count > 1 ? `${count} episodes` : "", `Aired ${when}`].filter(Boolean).join(" · ");
}

// "WEBDL-1080p · Proper" — a repack/proper bumps the quality's version.
function qualityOf(r: Record<string, unknown>): string {
  const q = str(r.quality);
  return q && (num(r.qualityVersion) ?? 1) > 1 ? `${q} · Proper` : q;
}

// "1920×1080 h264 HDR10 · EAC3 5.1" from a file's probed mediaInfo.
function mediaInfoOf(file: Record<string, unknown>): string {
  const mi = asRecord(file.mediaInfo);
  const w = num(mi.width);
  const h = num(mi.height);
  const video = [w && h ? `${w}×${h}` : "", str(mi.videoCodec), str(mi.videoDynamicRangeType)]
    .filter(Boolean)
    .join(" ");
  const ch = num(mi.audioChannels);
  const audio = [str(mi.audioCodec), ch ? ch.toFixed(1) : ""].filter(Boolean).join(" ");
  return [video, audio].filter(Boolean).join(" · ");
}

// "+1,250 (Remux, HDR10)" — the score and the names that earned it, when
// either says anything.
function customFormatsOf(p: Record<string, unknown>, release: Record<string, unknown>): string {
  const info = asRecord(p.customFormatInfo);
  const score = num(info.customFormatScore) ?? num(release.customFormatScore) ?? 0;
  const named = list(info.customFormats).map((c) => str(asRecord(c).name)).filter(Boolean);
  const names = named.length ? named : strs(release.customFormats);
  if (!score && !names.length) return "";
  const signed = score ? `${score > 0 ? "+" : ""}${score.toLocaleString("en-US")}` : "";
  if (signed && names.length) return `${signed} (${names.join(", ")})`;
  return signed || names.join(", ");
}

const languagesOf = (v: unknown) =>
  list(v)
    .map((l) => str(asRecord(l).name))
    .filter(Boolean)
    .join(", ");
const clientOf = (p: Record<string, unknown>) => str(p.downloadClient) || str(p.downloadClientType);

// --- Digest membership (#346) ---

// The event labels that read as a verb in a merged title ("Sonarr imported
// {n} episodes of The Bear"); any other label keeps the single-event shape
// ("Sonarr something new: {n} series").
const DIGEST_VERBS = new Set(["Grabbed", "Imported", "Upgraded", "Added", "Deleted", "Renamed"]);

function digestLead(app: string, event: string, noun: DigestNoun, of = ""): string {
  return DIGEST_VERBS.has(event)
    ? `${app} ${lowerFirst(event)} {n} ${noun}${of}`
    : `${app} ${lowerFirst(event)}: {n} ${noun}${of}`;
}

// What the digest store keeps per item and per group is payload text, so it
// is bounded here, where it is made, rather than trusted to stay short.
function digestOf(d: WebhookDigest): WebhookDigest {
  return {
    ...d,
    lead: clamp(d.lead, MAX_LEAD),
    headline: clamp(d.headline, MAX_LABEL),
    event: clamp(d.event, MAX_LABEL),
    items: d.items.map((it) => ({ ...it, label: clamp(it.label, MAX_LABEL) })),
  };
}

// A payload string as one segment of a digest key — the sender's instance,
// the event type, a title standing in for a series id. Control characters
// and runs of whitespace collapse to one space, and the rest is trimmed and
// cut at 64: a key is held for the burst and logged at every flush, so it
// must carry neither an escape sequence (lib/log.ts collapses whitespace
// only) nor a body-sized string. 64 holds any real event type or name.
const MAX_KEY_PART = 64;
const cleanText = (s: string) => s.replace(/[\p{Cc}\s]+/gu, " ").trim();
const keyPart = (s: string) => clamp(cleanText(s), MAX_KEY_PART);

// The sender's instanceName as a key part: two Sonarr (or Radarr) instances
// posting to the same relay URL never share a group, and their ids — series
// 12 on each — never collide.
const instanceKey = (r: Pick<WebhookReport, "instance">) => keyPart(r.instance ?? "");

// A key as a log line may carry it: cleaned once more and cut at 80, so a
// log never holds more of a sender's text than that, whatever a key segment
// lets through. The digest store and the hook route log keys only this way.
const MAX_KEY_LOG = 80;
export function keyForLog(key: string): string {
  return clamp(cleanText(key), MAX_KEY_LOG);
}

// Which burst an arr event joins. A Sonarr event about episodes groups by
// instance and series, one item per episode, so a season import reads "8
// episodes of The Bear (S04E01-E08)" — a daily series' week "7 episodes of
// The Daily Show (2026-10-01 - 2026-10-07)"; anything else groups by
// instance and event alone — Radarr's payload names no collection — with
// the series or movie as the item. An event with no subject joins nothing.
// A series' or movie's import names the delete burst it folds, and the
// delete of a file an upgrade replaced the import burst it folds into
// (#351, #452).
function arrDigest(
  service: ArrService,
  p: Record<string, unknown>,
  r: Pick<WebhookReport, "app" | "instance" | "eventType" | "event" | "image" | "page" | "link">,
  media: Media,
  file: Pick<DigestItem, "quality" | "sizeBytes" | "indexer" | "client" | "upgrade">
): WebhookDigest | undefined {
  if (!media.title) return undefined;
  const shared = { image: r.image, page: r.page, link: r.link };
  if (service === "sonarr" && media.episodes.length) {
    const series = asRecord(p.series);
    const sid = num(series.id) ?? num(series.tvdbId) ?? media.title;
    const keyOf = (eventType: string) => `sonarr|${instanceKey(r)}|${keyPart(eventType)}|${keyPart(String(sid))}`;
    // A daily series' episodes are numbered by year and order (S2026E274),
    // a code that means nothing to a reader: its items carry their air date
    // instead, and the merged title ranges over the dates (#351).
    const daily = media.episodes.every((e) => e.daily);
    const upgradeDelete = r.eventType === "EpisodeFileDelete" && str(p.deleteReason).toLowerCase() === "upgrade";
    return digestOf({
      key: keyOf(r.eventType),
      sender: `sonarr|${instanceKey(r)}`,
      lead: digestLead(r.app, r.event, "episodes", ` of ${media.title}`),
      headline: media.title,
      event: r.event,
      noun: "episodes",
      ...(r.eventType === "Download" ? { folds: keyOf("EpisodeFileDelete") } : {}),
      ...(upgradeDelete ? { foldInto: keyOf("Download") } : {}),
      // A multi-episode event's quality, indexer and client hold for each of
      // its episodes; its size belongs to the event (one file can span two
      // episodes), so it rides on the first item and the rest carry 0 — the
      // group's sum stays right either way.
      items: media.episodes.map((e, i) => ({
        id: `ep:${e.id ?? `S${pad2(e.season)}E${pad2(e.episode)}`}`,
        label: episodeLine(e),
        ...(daily ? { airDate: isoDate(e.airDate) || undefined } : { season: e.season, episode: e.episode }),
        ...file,
        ...(upgradeDelete ? { upgrade: true } : {}),
        sizeBytes: file.sizeBytes === undefined ? undefined : i === 0 ? file.sizeBytes : 0,
        ...shared,
      })),
    });
  }
  const movie = service === "radarr";
  const subject = asRecord(movie ? p.movie : p.series);
  const keyOf = (eventType: string) => `${service}|${instanceKey(r)}|${keyPart(eventType)}`;
  // Radarr pairs an upgrade's delete with its import as Sonarr does: the
  // movie is the item on both sides (#452).
  const upgradeDelete = movie && r.eventType === "MovieFileDelete" && str(p.deleteReason).toLowerCase() === "upgrade";
  return digestOf({
    key: keyOf(r.eventType),
    sender: `${service}|${instanceKey(r)}`,
    lead: digestLead(r.app, r.event, movie ? "movies" : "series"),
    headline: r.app,
    event: r.event,
    noun: movie ? "movies" : "series",
    ...(movie && r.eventType === "Download" ? { folds: keyOf("MovieFileDelete") } : {}),
    ...(upgradeDelete ? { foldInto: keyOf("Download") } : {}),
    items: [
      {
        id: `${movie ? "movie" : "series"}:${num(subject.id) ?? keyPart(media.title)}`,
        label: media.summary,
        ...file,
        ...(upgradeDelete ? { upgrade: true } : {}),
        ...shared,
      },
    ],
  });
}

export function parseArrWebhook(
  service: ArrService,
  payload: unknown,
  opts: ParseOptions = {}
): WebhookNotification | null {
  const p = asRecord(payload);
  const eventType = str(p.eventType);
  if (!eventType) return null;
  const fixed = service === "sonarr" ? "Sonarr" : "Radarr";
  const app = opts.app || appOf(p, opts.label || fixed);
  const media = arrMedia(service, p);
  // The sender's own address, else the one saved for it (#352).
  const url = httpUrl(p.applicationUrl) ?? httpUrl(opts.url);
  const [event, level] = ARR_EVENTS[eventType] ?? [humanize(eventType), "info" as const];
  const base = {
    service,
    app,
    instance: str(p.instanceName) || undefined,
    eventType,
    event,
    level,
    headline: media.title || event,
    subtitle: media.subtitle,
    summary: media.summary || "Untitled",
    image: media.image,
    page: media.page,
    link: url ? { label: `Open in ${app}`, url } : undefined,
  };
  const facts: ReportFact[] = [];
  const release = asRecord(p.release);
  const overview = service === "radarr" ? prose(asRecord(p.movie).overview) : "";

  switch (eventType) {
    case "Test":
      return toContent({
        ...base,
        headline: "Webhook connected",
        subtitle: undefined,
        summary: "Webhook connected",
        image: undefined,
        page: undefined,
        facts,
        message: TEST_MESSAGE,
        messageLabel: "Message",
      });

    case "Grab": {
      const quality = qualityOf(release);
      const size = fmtBytes(release.size);
      const group = str(release.releaseGroup);
      const indexer = str(release.indexer);
      push(facts, "Episodes", episodeLines(media.episodes));
      push(facts, "Quality", quality);
      push(facts, "Size", size);
      push(facts, "Release group", group);
      push(facts, "Indexer", indexer);
      push(facts, "Download client", clientOf(p));
      push(facts, "Languages", languagesOf(release.languages));
      push(facts, "Custom formats", customFormatsOf(p, release));
      push(facts, "Flags", strs(release.indexerFlags).join(", "));
      push(facts, "Release", str(release.releaseTitle), { mono: true });
      return toContent(
        {
          ...base,
          chips: [quality, size, group, indexer].filter(Boolean),
          facts,
          message: overview ? clamp(overview, 300) : undefined,
          messageLabel: overview ? "Overview" : undefined,
        },
        arrDigest(service, p, base, media, {
          quality: quality || undefined,
          sizeBytes: num(release.size),
          indexer: indexer || undefined,
          client: clientOf(p) || undefined,
        })
      );
    }

    case "Download": {
      const upgrade = p.isUpgrade === true;
      const files = list(p.episodeFiles).map(asRecord);
      if (files.length > 1) {
        // A season pack lands as one import-complete event listing every
        // file; the per-file detail would be a wall, so it gets the sums.
        const count = num(p.fileCount) ?? files.length;
        const quality = qualityOf(files[0]);
        const bytes = files.reduce((sum, f) => sum + (num(f.size) ?? 0), 0);
        const size = fmtBytes(bytes);
        const indexer = str(release.indexer);
        // What an upgraded pack replaced, as a single file's report says (#452).
        const replaced = unique(list(p.deletedFiles).map((f) => str(asRecord(f).quality))).join(", ");
        const seasons = unique(media.episodes.map((e) => String(e.season)));
        const n = media.episodes.length || count;
        const code = media.aired ? ` ${media.aired}` : seasons.length === 1 ? ` S${pad2(Number(seasons[0]))}` : "";
        push(facts, "Episodes", episodeLines(media.episodes));
        push(facts, "Files", String(count));
        push(facts, "Quality", quality);
        push(facts, "Size", size);
        push(facts, "Replaced", replaced);
        push(facts, "Indexer", indexer);
        push(facts, "Download client", clientOf(p));
        push(facts, "Release", str(release.releaseTitle), { mono: true });
        // The event's own verb, as a single episode's below; the digest
        // keeps `base` — "Imported" — for the same reason.
        return toContent(
          {
            ...base,
            event: upgrade ? "Upgraded" : "Imported",
            summary: `${media.title || "Untitled"}${code} (${n} episodes)`,
            chips: [quality, size, `${count} files`, indexer, replaced ? `was ${replaced}` : ""].filter(Boolean),
            facts,
          },
          arrDigest(service, p, base, media, {
            quality: quality || undefined,
            sizeBytes: bytes || undefined,
            indexer: indexer || undefined,
            client: clientOf(p) || undefined,
            upgrade: upgrade || undefined,
          })
        );
      }
      const file = asRecord(service === "sonarr" ? (p.episodeFile ?? files[0]) : p.movieFile);
      const plain = qualityOf(file) || qualityOf(release);
      const bytes = num(file.size) || num(release.size);
      const size = fmtBytes(bytes);
      const group = str(file.releaseGroup) || str(release.releaseGroup);
      const indexer = str(release.indexer);
      const replaced = unique(list(p.deletedFiles).map((f) => str(asRecord(f).quality))).join(", ");
      push(facts, "Episodes", episodeLines(media.episodes));
      push(facts, "Quality", [plain, mediaInfoOf(file)].filter(Boolean).join(" · "));
      push(facts, "Size", size);
      push(facts, "Replaced", replaced);
      push(facts, "Release group", group);
      push(facts, "Indexer", indexer);
      push(facts, "Download client", clientOf(p));
      push(facts, "Languages", languagesOf(file.languages) || languagesOf(release.languages));
      push(facts, "Custom formats", customFormatsOf(p, release));
      push(facts, "Release", str(release.releaseTitle) || str(file.sceneName), { mono: true });
      const event = upgrade ? "Upgraded" : "Imported";
      // The digest takes `base` — "Imported" — not the event's own verb: a
      // burst groups by eventType, so a season pack filling some gaps and
      // replacing other files joins one group, and "imported" is true of
      // every file in it. Each item says whether it was an upgrade, so a
      // burst of nothing but upgrades still reads "upgraded" (mergeDigest,
      // #351), as a lone upgrade does.
      const digest = arrDigest(service, p, base, media, {
        quality: plain || undefined,
        sizeBytes: bytes || undefined,
        indexer: indexer || undefined,
        client: clientOf(p) || undefined,
        upgrade: upgrade || undefined,
      });
      return toContent(
        {
          ...base,
          event,
          chips: [plain, size, group, indexer, replaced ? `was ${replaced}` : ""].filter(Boolean),
          facts,
        },
        digest
      );
    }

    case "DownloadFailed":
      push(facts, "Quality", qualityOf(release));
      push(facts, "Release", str(release.releaseTitle), { mono: true });
      return toContent({
        ...base,
        facts,
        message: prose(p.message) || undefined,
        messageLabel: prose(p.message) ? "Message" : undefined,
      });

    case "ManualInteractionRequired": {
      const info = asRecord(p.downloadInfo);
      push(facts, "Download", str(info.title), { mono: true });
      push(facts, "Status", str(p.downloadStatus));
      push(facts, "Size", fmtBytes(info.size));
      push(facts, "Download client", clientOf(p));
      const status = list(p.downloadStatusMessages)
        .map((m) => {
          const r = asRecord(m);
          const title = str(r.title);
          const detail = strs(r.messages).join("; ");
          return title && detail ? `${title}: ${detail}` : title || detail;
        })
        .filter(Boolean)
        .join("\n");
      const message = clamp(status, MAX_MESSAGE);
      // The usual trigger is a download Sonarr can't match to a series (or
      // Radarr to a movie): the payload names no media, so the download's
      // own name heads the report rather than "Untitled".
      return toContent({
        ...base,
        headline: media.title || str(info.title) || event,
        summary: media.summary || str(info.title) || "Untitled",
        facts,
        message: message || undefined,
        messageLabel: message ? "Message" : undefined,
      });
    }

    case "Health":
    case "HealthIssue":
    case "HealthRestored": {
      const message = prose(p.message);
      const restored = eventType === "HealthRestored";
      const severe = str(p.level).toLowerCase() === "error";
      const headline = message ? clamp(message, 120) : event;
      push(facts, "Check", humanize(str(p.type)));
      const wiki = httpUrl(p.wikiUrl);
      if (wiki) push(facts, "Wiki", displayUrl(wiki), { href: wiki });
      return toContent({
        ...base,
        event: restored ? event : severe ? "Health error" : event,
        level: restored ? level : severe ? "error" : level,
        headline,
        subtitle: undefined,
        summary: headline,
        image: undefined,
        page: undefined,
        facts,
        // The headline carries a short message whole; a long one shows in
        // full below its clamped lead.
        message: message.length > 120 ? message : undefined,
        messageLabel: message.length > 120 ? "Message" : undefined,
      });
    }

    case "ApplicationUpdate": {
      const prev = str(p.previousVersion);
      const next = str(p.newVersion);
      const message = prose(p.message);
      push(facts, "Previous version", prev);
      push(facts, "New version", next);
      return toContent({
        ...base,
        headline: next ? `Version ${next}` : event,
        subtitle: undefined,
        // Joined in ASCII, not with an arrow: the summary heads the title,
        // and ntfy's Title header goes only when that is ASCII-safe.
        summary: prev && next ? `${prev} to ${next}` : next || message || event,
        image: undefined,
        page: undefined,
        facts,
        message: message || undefined,
        messageLabel: message ? "Message" : undefined,
      });
    }

    case "Rename": {
      const renamed = list(service === "sonarr" ? p.renamedEpisodeFiles : p.renamedMovieFiles).map(
        asRecord
      );
      const lines = renamed
        .slice(0, 3)
        .map((f) => [str(f.previousRelativePath), str(f.relativePath)].filter(Boolean).join(" → "))
        .filter(Boolean);
      if (renamed.length > 3) lines.push(`and ${renamed.length - 3} more`);
      if (renamed.length) push(facts, "Files", String(renamed.length));
      push(facts, "Renamed", lines.join("\n"), { mono: true });
      return toContent({ ...base, facts }, arrDigest(service, p, base, media, {}));
    }

    case "SeriesAdd":
    case "MovieAdded": {
      push(facts, "Genres", media.genres.join(", "));
      push(facts, "Added via", humanize(str(p.addMethod)));
      return toContent(
        {
          ...base,
          // The type says what was added; the genres move to a row.
          subtitle: media.title
            ? [media.year ? String(media.year) : "", media.type].filter(Boolean).join(" · ")
            : undefined,
          facts,
          message: overview ? clamp(overview, 300) : undefined,
          messageLabel: overview ? "Overview" : undefined,
        },
        arrDigest(service, p, base, media, {})
      );
    }

    case "SeriesDelete":
    case "EpisodeFileDelete":
    case "MovieDelete":
    case "MovieFileDelete": {
      const file = asRecord(service === "sonarr" ? p.episodeFile : p.movieFile);
      push(facts, "Reason", humanize(str(p.deleteReason)));
      if (typeof p.deletedFiles === "boolean") push(facts, "Files deleted", p.deletedFiles ? "Yes" : "No");
      push(facts, "File", str(file.relativePath), { mono: true });
      push(facts, "Size", fmtBytes(p.movieFolderSize));
      return toContent({ ...base, facts }, arrDigest(service, p, base, media, {}));
    }

    default:
      return toContent(
        { ...base, headline: media.title || app, summary: media.summary || app, facts },
        arrDigest(service, p, base, media, {})
      );
  }
}

// --- Seerr (the merged Overseerr / Jellyseerr), keyed by `notification_type` ---

const SEERR_EVENTS: Record<string, [string, NotificationLevel]> = {
  MEDIA_PENDING: ["New request", "warning"],
  MEDIA_APPROVED: ["Request approved", "success"],
  MEDIA_AUTO_APPROVED: ["Auto-approved", "success"],
  MEDIA_AUTO_REQUESTED: ["Auto-requested", "info"],
  MEDIA_DECLINED: ["Request declined", "warning"],
  MEDIA_AVAILABLE: ["Now available", "success"],
  MEDIA_FAILED: ["Request failed", "error"],
  ISSUE_CREATED: ["Issue reported", "warning"],
  ISSUE_COMMENT: ["Issue comment", "info"],
  ISSUE_RESOLVED: ["Issue resolved", "success"],
  ISSUE_REOPENED: ["Issue reopened", "warning"],
};

const ISSUE_TYPES: Record<string, string> = {
  VIDEO: "Video",
  AUDIO: "Audio",
  SUBTITLES: "Subtitle",
};

// The merged title for a run of like requests (#346); an unlisted MEDIA_
// event reads "Seerr <event>: {n} requests". Issues are never held — each is
// someone's problem, and a comment thread merged would lose its order.
const SEERR_DIGEST_LEADS: Record<string, string> = {
  MEDIA_PENDING: "Seerr: {n} new requests need approval",
  MEDIA_APPROVED: "Seerr: {n} requests approved",
  MEDIA_AUTO_APPROVED: "Seerr: {n} requests auto-approved",
  MEDIA_AUTO_REQUESTED: "Seerr: {n} titles auto-requested",
  MEDIA_DECLINED: "Seerr: {n} requests declined",
  MEDIA_AVAILABLE: "Seerr: {n} requests now available",
  MEDIA_FAILED: "Seerr: {n} requests failed",
};

// Seerr's extra[] rows are a handful — "Requested Seasons", "Affected
// Season/Episode" — so the report takes the first dozen and keeps each label
// and value short. The array and its strings are the sender's, and where
// every other list the parsers emit is capped (24 episodes, 3 renames, 3
// genres), a body-sized payload of thousands of rows would otherwise become
// an email megabytes long.
const EXTRA_ROWS = 12;
const EXTRA_LABEL = 40;
const EXTRA_VALUE = 300;

export function parseSeerrWebhook(payload: unknown, opts: ParseOptions = {}): WebhookNotification | null {
  const p = asRecord(payload);
  const nt = str(p.notification_type);
  if (!nt) return null;
  // Seerr's payload names no address of its own: the saved one is the
  // button (#352), on every event, the Test included.
  const appUrl = httpUrl(opts.url);
  const app = opts.app || opts.label || "Seerr";
  const link = appUrl ? { label: `Open in ${app}`, url: appUrl } : undefined;
  const base = { service: "seerr" as const, app, eventType: nt, link };
  if (nt === "TEST_NOTIFICATION") {
    return toContent({
      ...base,
      event: "Test",
      level: "info",
      headline: "Webhook connected",
      summary: "Webhook connected",
      facts: [],
      message: TEST_MESSAGE,
      messageLabel: "Message",
    });
  }
  const media = asRecord(p.media);
  const request = asRecord(p.request);
  const issue = asRecord(p.issue);
  const comment = asRecord(p.comment);
  const known = SEERR_EVENTS[nt];
  const level: NotificationLevel = known ? known[1] : "info";
  let event = known ? known[0] : humanize(nt);
  const isIssue = nt.startsWith("ISSUE_");
  if (nt === "ISSUE_CREATED") {
    const kind = ISSUE_TYPES[str(issue.issue_type).toUpperCase()];
    if (kind) event = `${kind} issue`;
  }
  const subject = str(p.subject);
  const message = prose(p.message);
  const mediaType = str(media.media_type).toLowerCase();
  const type = mediaType === "movie" ? "Movie" : mediaType === "tv" ? "Series" : "";
  const status = humanize(str(isIssue ? issue.issue_status : media.status));
  const requester = str(request.requestedBy_username);
  // The requester names a request; an availability note goes to them, and an
  // issue is someone else's.
  const by = !isIssue && nt !== "MEDIA_AVAILABLE" && requester ? ` by ${requester}` : "";

  const facts: ReportFact[] = [];
  if (nt === "ISSUE_COMMENT") push(facts, "Comment by", str(comment.commentedBy_username));
  else if (isIssue) push(facts, "Reported by", str(issue.reportedBy_username));
  else push(facts, "Requested by", requester);
  push(facts, "Type", type);
  push(facts, "Status", status);
  // "Requested Seasons", "Affected Season/Episode" — whatever Seerr adds,
  // the first dozen rows, each kept short (EXTRA_ROWS above).
  for (const x of list(p.extra).slice(0, EXTRA_ROWS)) {
    const row = asRecord(x);
    const name = str(row.name);
    if (name) push(facts, clamp(factLabel(name), EXTRA_LABEL), clamp(str(row.value), EXTRA_VALUE));
  }
  // A comment's message is the issue's description; the new comment is the
  // message of the report.
  if (nt === "ISSUE_COMMENT") push(facts, "Description", clamp(message, 300));
  const page = mediaType === "movie" || mediaType === "tv" ? tmdbPage(mediaType, media.tmdbId) : undefined;
  if (page) push(facts, "TMDB", displayUrl(page), { href: page });

  const text = nt === "ISSUE_COMMENT" ? prose(comment.comment_message) : message;
  const url = posterUrl(p.image);
  const image = url ? { url, alt: `${subject || "Media"} poster` } : undefined;
  // A request event with a subject may be one of a run; the item names the
  // requester so a burst from several people still says who asked. The
  // payload carries no instance name, so the saved address stands in as
  // the key's instance part (#351): two Seerr instances posting to one
  // relay URL, each with its own Application URL, never share a group.
  const instance = appUrl ? keyPart(appUrl) : "";
  const digest =
    nt.startsWith("MEDIA_") && subject
      ? digestOf({
          key: `seerr|${instance}|${keyPart(nt)}`,
          sender: `seerr|${instance}`,
          lead: (SEERR_DIGEST_LEADS[nt] ?? `Seerr ${lowerFirst(event)}: {n} requests`).replace(/^Seerr/, () => app),
          headline: app,
          event,
          noun: "requests",
          items: [
            {
              id: `req:${idOf(request.request_id) || keyPart(subject)}`,
              label: subject + by,
              requester: requester || undefined,
              image,
              page,
              link,
            },
          ],
        })
      : undefined;
  return toContent(
    {
      ...base,
      event,
      level,
      headline: subject || event,
      subtitle: [type, status].filter(Boolean).join(" · ") || undefined,
      summary: (subject || event) + by,
      facts,
      message: text || undefined,
      messageLabel: text ? (nt === "ISSUE_COMMENT" ? "Comment" : isIssue ? "Description" : "Overview") : undefined,
      image,
      page,
    },
    digest
  );
}

// Flatten a report to the one line a channel without reports relays — a
// title, a short detail, a link — and carry the report along for the rest, and the
// digest for the burst store when the event may be one of a burst. Payload
// text can hold newlines; the title becomes an ntfy header, so it gets one
// line. What heads the report is composed of bounded strings but can
// outgrow them — a title and its episode codes, a humanized event type — so
// it is cut once more here, to MAX_HEAD (the <h1>, the subject line's tail,
// the band), and the message to MAX_MESSAGE.
export function toContent(r: WebhookReport, digest?: WebhookDigest): WebhookNotification {
  const event = clamp(r.event, MAX_HEAD);
  const summary = clamp(r.summary.replace(/\s+/g, " ").trim(), MAX_HEAD);
  const message = r.message ? clamp(r.message, MAX_MESSAGE) : undefined;
  const chips = (r.chips ?? []).filter(Boolean);
  const body = chips.length ? clamp(chips.join(" · "), MAX_TEXT) : message ? clamp(message, 200) : undefined;
  return {
    title: `${r.app} ${lowerFirst(event)}: ${summary}`,
    body,
    url: r.link?.url,
    report: {
      ...r,
      event,
      instance: r.instance ? clamp(r.instance, MAX_HEAD) : undefined,
      headline: clamp(r.headline, MAX_HEAD),
      subtitle: r.subtitle ? clamp(r.subtitle, MAX_HEAD) : undefined,
      summary,
      message,
      image: r.image ? { ...r.image, alt: clamp(r.image.alt, MAX_HEAD) } : undefined,
    },
    ...(digest ? { digest } : {}),
  };
}

// --- Merging a burst (#346) ---

const NOUN_LABELS: Record<DigestNoun, string> = {
  episodes: "Episodes",
  movies: "Movies",
  requests: "Requests",
  series: "Series",
};
// The flat body lists this many items; the report's fact lists FACT_LINES.
const BODY_LINES = 8;

// A value every item carries and agrees on, else "".
function uniform(items: DigestItem[], pick: (it: DigestItem) => string | undefined): string {
  const first = pick(items[0]) ?? "";
  return first && items.every((it) => pick(it) === first) ? first : "";
}

// Fold a burst into the one notification that goes out: the lead with its
// count and, when every item is an episode, the range — "Sonarr imported 8
// episodes of The Bear (S04E01-E08)", or for a daily series the air dates,
// "(2026-10-01 - 2026-10-07)" — over a body listing up to eight items, and
// a report whose facts list the items and carry a quality, indexer, client
// or requester only when the items agree, and a size only when every item
// had one (their sum). A burst of nothing but upgrades is labelled
// "Upgraded" in place of its group's "Imported" (#351). A group that saw
// one event sends it unchanged, and one that holds one item sends the
// latest event about it unchanged (a re-import or an upgrade of the same
// episode supersedes what it replaced): their own wording and facts say
// more than a count of one. Pure, so it is unit-tested apart from the
// timers that decide when it runs.
export function mergeDigest(g: DigestGroup): WebhookNotification {
  const d = g.first.digest;
  const n = g.items.length + g.dropped;
  if (!d || g.events === 1) return g.first;
  if (n === 1) return g.last ?? g.first;
  // A daily series' episodes range over their air dates, any other's over
  // their codes; sorted either way, so arrivals out of order read as a run.
  const dated = g.items.every((it) => it.airDate);
  const coded = !dated && g.items.every((it) => it.season !== undefined && it.episode !== undefined);
  const items = dated
    ? [...g.items].sort((a, b) => cmp(a.airDate ?? "", b.airDate ?? ""))
    : coded
      ? [...g.items].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
      : g.items;
  const dates = items.map((it) => it.airDate ?? "");
  // The poster, and the TMDB page of its title (#536).
  const pic = items.find((it) => it.image);
  // The title's range is ASCII — an en dash would cost ntfy its Title header
  // (see episodeCodes) — and the report's reads as prose.
  const range = dated
    ? dateRange(dates, "-")
    : coded
      ? episodeCodes(items.map((it) => ({ season: it.season ?? 0, episode: it.episode ?? 0 })))
      : "";
  const prose = dated ? dateRange(dates) : range;
  // Only the kept items are known: past the cap the rest could be anything,
  // and "imported" stays true of an upgrade.
  const upgraded = !g.dropped && d.event === "Imported" && items.every((it) => it.upgrade);
  const event = upgraded ? "Upgraded" : d.event;
  // The lead came from digestLead, its verb between the app and the count.
  const lead = upgraded ? d.lead.replace(` ${lowerFirst(d.event)} {n} `, ` ${lowerFirst(event)} {n} `) : d.lead;
  const count = lead.replace("{n}", String(n));
  const title = range ? `${count} (${range})` : count;
  const labels = items.map((it) => it.label);
  const body = lineList(labels, n, BODY_LINES);
  const r = g.first.report;
  const link = items.find((it) => it.link)?.link ?? r?.link;
  const url = link?.url ?? g.first.url;
  if (!r) return { title, body, url };
  let subtitle = `${n} ${d.noun}`;
  if (coded) {
    const seasons = unique(items.map((it) => String(it.season))).map(Number).sort((a, b) => a - b);
    subtitle += ` · ${seasons.length === 1 ? `Season ${seasons[0]}` : `Seasons ${runs(seasons, String)}`}`;
  } else if (dated) subtitle += ` · Aired ${prose}`;
  const quality = uniform(items, (it) => it.quality);
  const size = items.every((it) => typeof it.sizeBytes === "number")
    ? fmtBytes(items.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0))
    : "";
  const indexer = uniform(items, (it) => it.indexer);
  const facts: ReportFact[] = [];
  push(facts, NOUN_LABELS[d.noun], lineList(labels, n, FACT_LINES));
  push(facts, "Quality", quality);
  push(facts, "Size", size);
  push(facts, "Indexer", indexer);
  push(facts, "Download client", uniform(items, (it) => it.client));
  push(facts, "Requested by", uniform(items, (it) => it.requester));
  return {
    title,
    body,
    url,
    report: {
      service: r.service,
      app: r.app,
      instance: r.instance,
      eventType: r.eventType,
      event,
      level: r.level,
      headline: d.headline,
      subtitle,
      summary: range ? `${d.headline} ${prose}` : `${n} ${d.noun}`,
      chips: [quality, size, indexer].filter(Boolean),
      facts,
      ...(pic ? { image: pic.image, page: pic.page } : { image: r.image, page: r.page }),
      link,
    },
  };
}

// --- Merging a mixed burst (#359) ---

const LEVEL_RANK: Record<NotificationLevel, number> = { info: 0, success: 1, warning: 2, error: 3 };

// "Sonarr", "Sonarr and Radarr", "Sonarr, Radarr and Seerr".
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// Fold several bursts that shared a window into one notification: a title
// counting the groups — "Sonarr: 3 updates", "Sonarr and Radarr: 4 updates"
// — over a body with each group's own merged line, and a report whose facts
// carry each group's event, summary and list, so an email reads as a short
// report of the burst. A single burst is mergeDigest's own. The level is
// the most serious of the groups'; the poster and the button are the first
// group's that has one. Pure, like mergeDigest.
export function mergeDigests(groups: DigestGroup[]): WebhookNotification {
  if (groups.length === 1) return mergeDigest(groups[0]);
  const subs = groups.map(mergeDigest);
  const reports = subs.flatMap((s) => (s.report ? [s.report] : []));
  // The first poster, and the TMDB page of its title (#536).
  const pic = reports.find((r) => r.image);
  const apps = unique(reports.map((r) => r.app));
  const names = joinNames(apps);
  const n = subs.length;
  const title = `${names || "Webhooks"}: ${n} updates`;
  const body = lineList(
    subs.map((s) => s.title),
    n,
    BODY_LINES
  );
  const link = subs.find((s) => s.report?.link)?.report?.link;
  const first = reports[0];
  if (!first) return { title, body, url: subs.find((s) => s.url)?.url };
  const several = apps.length > 1;
  // One row per group: its event as the label (with its app when several
  // apps share the digest), its summary over its list of items — or, for a
  // single event, its chips; never its message, which the synopsis switch
  // (#347) may be hiding.
  const nouns = new Set(Object.values(NOUN_LABELS));
  const facts: ReportFact[] = subs.map((s) => {
    const r = s.report;
    const head = r?.summary ?? s.title;
    const rest = r?.facts.find((f) => nouns.has(f.label))?.value ?? r?.chips?.join(" · ") ?? "";
    const value = rest && rest !== head ? `${head}\n${rest}` : head;
    const event = r?.event ?? "Event";
    return { label: clamp(several && r ? `${r.app} · ${event}` : event, MAX_LABEL), value: clamp(value, MAX_FACT) };
  });
  const level = reports.reduce<NotificationLevel>(
    (worst, r) => (LEVEL_RANK[r.level] > LEVEL_RANK[worst] ? r.level : worst),
    "info"
  );
  const events = groups.reduce((sum, g) => sum + g.events, 0);
  return {
    title,
    body,
    url: link?.url ?? subs.find((s) => s.url)?.url,
    report: {
      service: first.service,
      app: several ? "Media" : first.app,
      instance: several ? names : first.instance,
      eventType: "Digest",
      event: "Digest",
      level,
      headline: clamp(names || "Webhooks", MAX_HEAD),
      subtitle: `${n} updates · ${events} events`,
      summary: clamp(several ? `${n} updates from ${names}` : `${n} updates`, MAX_HEAD),
      chips: unique(reports.map((r) => r.event)),
      facts,
      image: pic?.image,
      page: pic?.page,
      link,
    },
  };
}

// --- What a channel held through its quiet hours (#541) ---

// How many of the held events the summary gives a row; the rest are counted.
const HELD_ROWS = 24;

// Why they come as one, and when a row's event was, for a summary whose
// events may be a day old.
// `every`: it names all of them, however long that makes it.
type HeldWords = { event: string; title: (n: number) => string; every?: boolean; when?: (first: WebhookNotification) => string | undefined };
const QUIET: HeldWords = { event: "Quiet hours", title: (n) => `${n} updates during quiet hours` };

// What a channel couldn't take when it was sent, as one (#1364). Each of
// them is taken for told once it goes, so it names them all: how many go in
// one is for its sender to see to (namesEach, and the channel's own cap).
export const mergeLate = (groups: DigestGroup[], when: HeldWords["when"]): WebhookNotification =>
  mergeHeld(groups, 0, { event: "Sent late", title: (n) => `${n} updates that couldn't be sent earlier`, every: true, when });

// Whether such a message has a row for each of these, and room on a burst's
// for each of its items.
export const namesEach = (groups: readonly DigestGroup[]): boolean =>
  groups.reduce((n, g) => n + (mergeDigest(g).held?.parts.length ?? 1), 0) <= HELD_ROWS &&
  groups.every((g) => g.events === 1 || g.items.length + g.dropped <= FACT_LINES);

// What an alert about several problems found, a line each: its headline
// names the first and counts the rest.
const problemLines = (made: ReportSheet | undefined): string =>
  made && !made.summary.endsWith(made.headline.slice(1))
    ? made.facts.map((f) => (f.value.includes("\n") ? f.value : `${f.label}: ${f.value}`)).join("\n")
    : "";

// Fold what a channel held through its quiet hours into the one notification
// it gets when they end: a count over a row per event — whose it was and how
// it stood ("Sonarr · Imported", "TrueNAS · Warning") beside what happened,
// linked to where it leads — at the level of the most serious. Like events
// have already merged (mergeDigest), so a season imported overnight is one
// row. A single held event goes out as itself: its own report says more than
// a count of one. `more` is how many came past what was kept. Pure.
export function mergeHeld(groups: DigestGroup[], past = 0, words = QUIET): WebhookNotification {
  // A quiet night's summary that's sent late with others gives them its rows
  // (#1364), or it would be one that only counts them. It doesn't have when
  // each of them was, but that it was then.
  let more = past;
  const each = groups.flatMap((g) => {
    const s = mergeDigest(g);
    if (!s.held) return [{ s, when: words.when?.(g.first) }];
    more += s.held.more;
    return s.held.parts.map((part) => ({ s: part, when: words.when && "in quiet hours" }));
  });
  const subs = each.map(({ s }) => s);
  if (subs.length === 1 && more === 0) return subs[0];
  const n = subs.length + more;
  const nouns = new Set(Object.values(NOUN_LABELS));
  const rows: ReportFact[] = each.slice(0, HELD_ROWS).map(({ s, when }) => {
    const r = s.report;
    const made = s.sheet;
    // A relayed event by its summary over its list; an alert by what
    // happened, its subject being the row's label already.
    const head = r?.summary ?? made?.headline ?? s.title;
    const rest = r?.facts.find((f) => nouns.has(f.label))?.value ?? r?.chips?.join(" · ") ?? (words.every ? problemLines(made) : "");
    const about = r ?? made;
    const link = about?.link?.url ?? s.url;
    const value = rest && rest !== head ? `${head}\n${rest}` : head;
    return {
      label: clamp(about ? `${about.app} · ${about.event}` : "Notification", MAX_LABEL) + (when ? ` · ${when}` : ""),
      value: words.every ? value : clamp(value, MAX_FACT),
      // One line can be a link; a row with its list under it is not.
      ...(link && !(rest && rest !== head) ? { href: link } : {}),
    };
  });
  if (n > rows.length) rows.push({ label: "Not listed", value: `${n - rows.length} more` });
  const level = subs.reduce<NotificationLevel>((worst, s) => {
    const l = (s.report ?? s.sheet)?.level ?? "info";
    return LEVEL_RANK[l] > LEVEL_RANK[worst] ? l : worst;
  }, "info");
  const title = words.title(n);
  const titles = each.map(({ s, when }) => s.title + (when ? ` · ${when}` : ""));
  return {
    title,
    body: words.every
      ? [...titles.slice(0, HELD_ROWS), ...(n > rows.length ? [`and ${n - Math.min(subs.length, HELD_ROWS)} more`] : [])].join("\n")
      : lineList(titles, n, BODY_LINES),
    sheet: {
      app: "CtrlCenter",
      event: words.event,
      level,
      headline: title,
      summary: title,
      facts: rows,
    },
    held: { parts: subs.slice(0, HELD_ROWS), more: n - Math.min(subs.length, HELD_ROWS) },
  };
}

// Dispatch to the right parser for the addressed service.
export function parseWebhook(
  service: WebhookService,
  payload: unknown,
  opts: ParseOptions = {}
): WebhookNotification | null {
  const n = service === "seerr" ? parseSeerrWebhook(payload, opts) : parseArrWebhook(service, payload, opts);
  return n && opts.source ? fromSource(n, opts.source) : n;
}

// An event's burst keys with the integration that posted it in front (#801):
// two Sonarrs that both call themselves "Sonarr" never share a burst.
function fromSource(n: WebhookNotification, source: string): WebhookNotification {
  if (!n.digest) return n;
  const at = (key: string) => `${keyPart(source)}@${key}`;
  const d = n.digest;
  return {
    ...n,
    digest: {
      ...d,
      key: at(d.key),
      sender: at(d.sender),
      ...(d.folds ? { folds: at(d.folds) } : {}),
      ...(d.foldInto ? { foldInto: at(d.foldInto) } : {}),
    },
  };
}
