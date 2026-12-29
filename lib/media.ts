// The household's Media page (#840): what's new to watch on Plex and
// Jellyfin, and what's coming from Sonarr and Radarr, read only, for the
// people an admin chose. Server-side only.
//
// What leaves the server is the titles, years, episode codes, dates and
// which kind of server has it ("Plex"): never a server's name or address,
// a file path, a user, or a link into a service. Each poster is named by a
// token that stands for one image an integration listed, and the poster
// route (app/api/media/poster) fetches only what a token stands for, from
// the integration it came from, with that integration's key: the browser
// never names a path, a server or an address.
import { createHmac, randomBytes } from "node:crypto";
import type { Integration, MediaSettings, MediaSource } from "./schema";
import { swrCache, type SwrLoader } from "./swr-cache";
import { within } from "./within";
import { troubleLine } from "./service-errors";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import { dayKeyAt } from "./calendar";
import { addDays } from "./calendar-page";
import { episodeGroupDetail } from "./episode-group";
import { resolveIntegration } from "./services/resolve";
import { integrationLabels, SERVICE_META } from "./services/ids";
import { isMediaSource } from "./schema/media";
import { ServiceError } from "./services/http";
import { getPlexLibraries, getPlexShelf, plexImage, ARTWORK_PATH } from "./services/plex";
import { getJellyfinLibraries, getJellyfinShelf, jellyfinImage } from "./services/jellyfin";
import { arrPoster, getArrComing, RELEASE_KINDS, type ArrComingItem, type ArrRelease, type ArrReleaseKind } from "./services/arr";
import type { MediaShelfKind, ShelfItem, ShelfLibrary } from "./services/shelf";

import { MEDIA_CARD_SOURCES, feedsMedia, type MediaCardType } from "./media-access";
export { canSeeMedia, mediaForViewer, mediaOpenTo } from "./media-access";

// The integrations feeding the page: the ones the admin chose that are
// still there, switched on, set up, and of a kind that can feed it, in
// the config's order.
// `leftOut`: the libraries of its own that don't feed it (#1151), by id.
export type MediaFeed = Integration & { type: MediaSource; leftOut?: string[] };
export function mediaFeeds(media: Pick<MediaSettings, "integrations"> & Partial<Pick<MediaSettings, "leaveOut">>, integrations: readonly Integration[]): MediaFeed[] {
  return integrations
    .filter((i): i is MediaFeed => feedsMedia(media, i))
    .map((i) => {
      const leftOut = (media.leaveOut ?? []).flatMap((l) => (l.integration === i.id ? [l.library] : []));
      return leftOut.length > 0 ? { ...i, leftOut: leftOut.sort() } : i;
    });
}

// --- What the page shows ---

export type MediaCard = {
  key: string;
  kind: MediaShelfKind | "movie";
  name: string;
  year: number | null;
  detail: string;
  // When it was added, or when it airs or comes out.
  at: number | null;
  // A film's: `at` is the day it comes out, as that day's UTC midnight,
  // and `release` every way it comes out that day ("Cinemas", "Digital").
  allDay?: true;
  release?: ArrReleaseKind[];
  // Where to watch it: the kinds of server that have it ("Plex").
  on?: string[];
  // The poster's address on CtrlCenter, or null for none.
  poster: string | null;
};

export type MediaRow = {
  cards: MediaCard[];
  // What there was past the cards shown: episodes in This week on TV,
  // else cards.
  more: number;
  // Whether anything the admin chose feeds this row at all.
  fed: boolean;
  // Whether no source of it could be read, with nothing from before: the
  // row says only that.
  unread: boolean;
  // What the row says of a source it couldn't read whole this time: by
  // its kind where the cards name it ("Jellyfin can't be read just now"),
  // else in words that name none. Never a server's or an integration's
  // own name.
  notes: string[];
  // Whether a source of it hadn't answered yet, so there may be more soon.
  late?: true;
  // Whether a source of it is from longer ago than it's kept, with a newer
  // reading on its way: the first visit in a while.
  stale?: true;
  // Whether some of its sources could be read and some not.
  partly?: true;
  // The admin's alone: which integration it was, and why.
  trouble?: MediaTrouble[];
};

// An integration that didn't answer as it should, as an admin is told:
// its name on Admin → Integrations, what went wrong, and a link to it.
export type MediaTrouble = { name: string; line: string; href: string };

// `at`: when it was drawn, which day the page left open redraws itself
// after (components/media/MediaRefresh.tsx).
export type MediaPage = { recent: MediaRow; episodes: MediaRow; movies: MediaRow; at: number };

// Which of the page's rows each of its cards on a board is (#1202), and how
// many of its titles a card is given, the newest or soonest first: the page,
// behind View all, has the rest.
export const MEDIA_CARD_ROWS = { mediaAdded: "recent", mediaEpisodes: "episodes", mediaFilms: "movies" } as const satisfies Record<MediaCardType, keyof MediaPage>;
export const MEDIA_CARD_ITEMS = 12;

// A poster a token stands for: the integration it came from, by id and
// kind, the image as that integration named it, and when it last listed it.
export type PosterRef = { integration: string; type: MediaSource; ref: string; listedAt: number };
// How long a poster is still served once its integration no longer lists
// it. A page is drawn from the last reading while the next is on its way
// (swrCache), so its posters are asked for after that one is in: when the
// address had changed in between, as Plex's does with its artwork, the page
// showed a letter until it was reloaded (#1202's try-out).
const POSTER_KEPT_MS = 15 * 60_000;

// The most cards a row shows; past them, it says how many more there are.
// A busy week of television is read whole, and with a show's episodes on a
// day one card, a heavy household's week fits: ten shows every night and
// eight seasons out at once (#840's try-out stopped at 24).
export const MEDIA_ROW_CAP = 100;
// How long a reading is kept before the next visit reads again: the page
// is open to people who aren't admins, so a stream of visits never becomes
// a stream of requests to the media servers.
const READING_MS = 2 * 60_000;
// How long the page waits for a source before it's drawn without it (as
// the reading page's READING_WAIT_MS): one on the same network answers well
// inside it, and a slow one held the whole page blank for six seconds
// (#840's try-out). Its reading goes on, for the next visit.
export const MEDIA_WAIT_MS = 2_500;

// What one integration said. One that fails keeps what it said before,
// with when that was, and why it failed this time ("Invalid API key").
export type FeedReading = {
  ok: boolean;
  items: (ShelfItem | ArrComingItem)[];
  // How many more an *arr's cap left out of `items` (capComing).
  cut: number;
  readAt: number | null;
  error: string | null;
  posters: Map<string, PosterRef>;
};
// Each feed as this visit found it, by its id: its reading, or "late" when
// it hadn't answered in MEDIA_WAIT_MS. A feed missing here said nothing.
export type Reading = Record<string, FeedReading | "late">;

// One reading for each integration, so a slow or new one holds up none of
// the others.
const readings = swrCache<FeedReading>("mediaFeeds", READING_MS);

// A secret of this process's own, that a poster's token and a card's key
// are sealed with: what the page hands a visitor says nothing of an
// integration's id, address or key, and offers no way to check a guess at
// one against it. A restart makes new ones, as it empties what they name.
const PAGE_SECRET = globalSingleton("__ctrlcenterMediaPageSecret", () => randomBytes(32));
const sealed = (text: string, length: number) => createHmac("sha256", PAGE_SECRET).update(text).digest("hex").slice(0, length);

// A poster's token, and the key its bytes are held by: the image as the
// integration named it, and which server that integration reaches, by its
// address and key as resolved. An integration pointed at another server
// lists other posters under new tokens, so the old server's artwork, held
// under the old ones, is never shown for the new server's ("movie 30" on
// each box is a different film).
export function posterToken(feed: Pick<Integration, "id" | "type" | "url" | "username" | "password" | "apiKey" | "allowInsecureTls">, ref: string): string {
  const { url, username, apiKey } = resolveIntegration(feed);
  return sealed(`${feed.id}\n${feed.type}\n${url}\n${username}\n${apiKey}\n${ref}`, 32);
}
export const POSTER_TOKEN = /^[0-9a-f]{32}$/;
export const posterHref = (token: string) => `/api/media/poster/${token}`;

// A feed's reading's key: its address and credentials, and the libraries left
// out, so a changed key or address reads afresh, and nothing read before a
// library was left out is shown, or served as a poster, after.
function readingKey(f: MediaFeed): string {
  return sealed(`${f.id}\n${f.type}\n${f.url}\n${f.username}\n${f.password}\n${f.apiKey}\n${(f.leftOut ?? []).join("\n")}`, 64);
}

// What a feed lists, and how many more its cap left out (an *arr's).
async function readFeed(feed: MediaFeed, now: number): Promise<{ items: (ShelfItem | ArrComingItem)[]; cut: number }> {
  const { url, apiKey } = resolveIntegration(feed);
  const cfg = { url, apiKey };
  switch (feed.type) {
    case "plex":
      return { items: await getPlexShelf(cfg, feed.leftOut), cut: 0 };
    case "jellyfin":
      return { items: await getJellyfinShelf(cfg, feed.leftOut), cut: 0 };
    case "sonarr":
    case "radarr":
      return getArrComing(feed.type, cfg, now);
  }
}

const read =
  (f: MediaFeed): SwrLoader<FeedReading> =>
  async (prev) => {
    try {
      const { items, cut } = await readFeed(f, Date.now());
      const readAt = Date.now();
      const posters = new Map([...(prev?.value.posters ?? [])].filter(([, p]) => readAt - p.listedAt < POSTER_KEPT_MS));
      for (const item of items) if (item.image !== null) posters.set(posterToken(f, item.image), { integration: f.id, type: f.type, ref: item.image, listedAt: readAt });
      return { ok: true, items, cut, readAt, error: null, posters };
    } catch (e) {
      const error = errorReason(e);
      log.debug("media feed unread", { integration: f.id, reason: error });
      const kept = prev?.value;
      return { ok: false, items: kept?.items ?? [], cut: kept?.cut ?? 0, readAt: kept?.readAt ?? null, error, posters: kept?.posters ?? new Map() };
    }
  };

// `wanted`: the kinds to read, where not all are.
async function reading(feeds: readonly MediaFeed[], waitMs: number, wanted?: readonly MediaSource[]): Promise<Reading> {
  // The feeds the admin chose: one no longer chosen, or since pointed
  // elsewhere, goes.
  const keys = new Set(feeds.map(readingKey));
  readings.deleteWhere((k) => !keys.has(k));
  const out: Reading = {};
  await Promise.all(
    feeds.map(async (f) => {
      if (wanted && !wanted.includes(f.type)) return;
      const answer = await within(readings.get(readingKey(f), read(f)), waitMs);
      out[f.id] = answer.late ? "late" : (answer.value ?? { ok: false, items: [], cut: 0, readAt: null, error: null, posters: new Map() });
    })
  );
  return out;
}

const label = (type: MediaSource) => SERVICE_META[type].label;

// What a row says of a source it couldn't read whole: one that didn't
// answer this time with nothing from before ("unread"), one whose list is
// from an earlier read ("kept"), and one too slow to wait for ("late").
type Trouble = "unread" | "kept" | "late";
// How long ago an earlier read was, for a note: "12 minutes ago" (#1478).
// Not its time, which would be the site's clock on somebody else's screen.
function agoWords(at: number, now: number): string {
  const minutes = Math.max(1, Math.floor((now - at) / 60_000));
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 24 * 60 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / (24 * 60)), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}
// By its kind, where the cards name the kind ("On Jellyfin").
const KIND_NOTE: Record<Trouble, (kind: string, ago: string) => string> = {
  unread: (kind) => `${kind} can't be read just now, so what's new on it isn't here.`,
  kept: (kind, ago) => `${kind} can't be read just now, so what's here from it is as it was ${ago}.`,
  late: (kind) => `${kind} is slow to answer, so what's new on it isn't here yet. Looking again in a moment.`,
};
// Naming none: part of the row, or all of it.
const SOME_NOTE: Record<Trouble, string> = {
  unread: "Some of this can't be read just now, so it may not be everything.",
  kept: "Some of this can't be read just now, so it may be out of date.",
  late: "Some of this is slow to answer. Looking again in a moment.",
};
const WHOLE_NOTE: Record<Trouble, (ago: string) => string> = {
  unread: () => "Can't be read just now. Try again later.",
  kept: (ago) => `Can't be read just now, so this is as it was ${ago}.`,
  late: () => "Slow to answer just now. Looking again in a moment.",
};
// What an admin is told of a late one.
const LATE_LINE = `Slow to answer: no reply within ${MEDIA_WAIT_MS / 1000} seconds, so this was drawn without it`;

// What an admin is told of one chosen for the page that feeds nothing.
const idleLine = (i: Pick<Integration, "enabled">) =>
  !i.enabled ? "Switched off, so it feeds nothing here" : "Not set up (it has no address), so it feeds nothing here";

// The libraries a Plex or a Jellyfin has, for an admin to choose from
// (#1151); null for any other kind, whose lists aren't of a library.
export async function mediaLibraries(i: Integration): Promise<ShelfLibrary[] | null> {
  const { url, apiKey } = resolveIntegration(i);
  return i.type === "plex" ? getPlexLibraries({ url, apiKey }) : i.type === "jellyfin" ? getJellyfinLibraries({ url, apiKey }) : null;
}

// The page's rows from what the feeds said. `zone` is the site's: a
// show's episodes on one of its days are one card. `admin` is for an
// admin's page alone: `labels`, the integrations' names as Admin →
// Integrations has them, with which each row says which integration
// failed, and why; and `idle`, the ones chosen for it that feed nothing
// (switched off, or with no address), which its row names too.
export function mediaRows(
  feeds: readonly MediaFeed[],
  r: Reading,
  now = Date.now(),
  zone = "UTC",
  admin?: { labels: Record<string, string>; idle?: readonly Integration[] }
): MediaPage {
  const poster = (f: MediaFeed, image: string | null) => (image === null ? null : posterHref(posterToken(f, image)));
  const of = (types: MediaSource[]) => feeds.filter((f) => types.includes(f.type));
  const itemsOf = (f: MediaFeed) => {
    const read = r[f.id];
    return read === undefined || read === "late" ? [] : read.items;
  };
  const staleOf = (f: MediaFeed) => {
    const read = r[f.id];
    return read !== undefined && read !== "late" && read.ok && read.readAt !== null && now - read.readAt >= READING_MS;
  };
  const troubleOf = (f: MediaFeed): Trouble | null => {
    const read = r[f.id];
    if (read === undefined || (read !== "late" && read.ok)) return null;
    return read === "late" ? "late" : read.items.length > 0 ? "kept" : "unread";
  };

  // Recently added: newest first. A film both servers have is one card
  // saying both, and a show's new episodes and seasons are one card for
  // the show, as a streaming app's "new episodes".
  const servers = of(["plex", "jellyfin"]);
  const recent: MediaCard[] = [];
  const seen = new Map<string, { card: MediaCard; episodes: Set<string> }>();
  // A date added in the future (a server's clock, or a file's own date)
  // is now: it was added by the time it's read.
  const added = servers
    .flatMap((f) => itemsOf(f).map((i) => ({ f, item: { ...(i as ShelfItem), at: i.at === null ? null : Math.min(i.at, now) } })))
    .sort((a, b) => (b.item.at ?? 0) - (a.item.at ?? 0));
  for (const { f, item } of added) {
    const show = item.kind === "episode" || item.kind === "season" || item.kind === "show";
    const same = show ? `show\n${item.name.toLowerCase()}` : `${item.kind}\n${item.name.toLowerCase()}\n${item.year ?? ""}\n${item.detail.toLowerCase()}`;
    const had = seen.get(same);
    if (had) {
      const { card, episodes } = had;
      if (!card.on?.includes(label(f.type))) card.on = [...(card.on ?? []), label(f.type)];
      if (!card.poster) card.poster = poster(f, item.image);
      if (item.kind === "episode") episodes.add(item.detail.toLowerCase());
      if (episodes.size > 1) card.detail = `${episodes.size} new episodes`;
      continue;
    }
    const card: MediaCard = {
      key: sealed(`${f.id}\n${item.id}`, 16),
      kind: show ? "show" : item.kind,
      name: item.name,
      year: item.year,
      detail: item.detail,
      at: item.at,
      on: [label(f.type)],
      poster: poster(f, item.image),
    };
    seen.set(same, { card, episodes: new Set(item.kind === "episode" ? [item.detail.toLowerCase()] : []) });
    recent.push(card);
  }

  // What's coming. An episode or a film two *arrs list (an HD and a 4K
  // Sonarr) is one card, by which one it is rather than how each writes
  // it: at the sooner of their times, with the fuller of their details
  // ("S01E04 · The Hollow" over a "S01E04" not yet named), the first
  // poster, and a film's releases from both.
  type Coming = { card: MediaCard; item: ArrComingItem; releases: ArrRelease[]; hasFile: boolean };
  const coming = (types: MediaSource[]): Coming[] => {
    const cards = new Map<string, Coming>();
    for (const f of of(types)) {
      for (const i of itemsOf(f)) {
        const item = i as ArrComingItem;
        const had = cards.get(item.same);
        if (had) {
          const { card } = had;
          if (item.at !== null && (card.at === null || item.at < card.at)) card.at = item.at;
          if (item.detail.length > card.detail.length) card.detail = item.detail;
          card.poster ??= poster(f, item.image);
          had.releases.push(...(item.releases ?? []));
          had.hasFile ||= item.hasFile === true;
          continue;
        }
        cards.set(item.same, {
          item,
          releases: [...(item.releases ?? [])],
          hasFile: item.hasFile === true,
          card: {
            key: sealed(`${f.id}\n${item.id}`, 16),
            kind: f.type === "sonarr" ? "episode" : "movie",
            name: item.name,
            year: item.year,
            detail: item.detail,
            at: item.at,
            poster: poster(f, item.image),
          },
        });
      }
    }
    return [...cards.values()];
  };
  const soonest = (a: { card: MediaCard }, b: { card: MediaCard }) => (a.card.at ?? Infinity) - (b.card.at ?? Infinity);

  // This week on TV: a show's episodes on one day are one card, at the
  // first one's time ("3 episodes · S02E03–E05"), as Recently added's "2
  // new episodes": a season out at once, or two back to back, is one
  // poster, not a row of the same one.
  // Still to come this week, or aired in the last day; soonest first. One
  // with no air date isn't this week's (#840's second try-out). The week is
  // today and the six days after it: Sonarr is asked for seven times 24
  // hours, which on a Monday had the next Monday's too (#1478).
  const lastDay = addDays(dayKeyAt(now, zone), 6);
  const days = new Map<string, Coming[]>();
  for (const c of coming(["sonarr"])
    .filter((c) => c.card.at !== null && c.card.at >= now - 86_400_000 && dayKeyAt(c.card.at, zone) <= lastDay)
    .sort(soonest)) {
    const day = `${c.item.series ?? c.item.same}\n${c.card.at === null ? "" : dayKeyAt(c.card.at, zone)}`;
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  const episodes = [...days.entries()].map(([day, group]): { card: MediaCard; count: number } => {
    if (group.length === 1) return { card: group[0].card, count: 1 };
    return {
      card: {
        ...group[0].card,
        key: sealed(`episodes\n${day}`, 16),
        detail: episodeGroupDetail(group.map((g) => g.item)),
        poster: group.find((g) => g.card.poster)?.card.poster ?? null,
      },
      count: group.length,
    };
  });

  // A row, and what it says of the sources it couldn't read whole (#840's
  // try-out: one down while another answered said nothing, nor did a list
  // kept from before). `named`: its cards say which kind of server has
  // each, so a note may too, where only one of that kind feeds it.
  const row = (types: MediaSource[], counted: { card: MediaCard; count: number }[], named = false): MediaRow => {
    const fs = of(types);
    const troubled = fs.flatMap((f) => {
      const t = troubleOf(f);
      return t ? [{ f, t }] : [];
    });
    const readAt = (f: MediaFeed) => {
      const read = r[f.id];
      return read === undefined || read === "late" ? null : read.readAt;
    };
    // Of several, the longest ago, which holds for them all.
    const oldest = Math.min(now, ...troubled.flatMap(({ f }) => readAt(f) ?? []));
    const unread = counted.length === 0 && fs.length > 0 && troubled.length === fs.length && troubled.every((x) => x.t === "unread");
    const notes = unread
      ? []
      : troubled.map(({ f, t }) => {
          if (named && fs.filter((o) => o.type === f.type).length === 1) return KIND_NOTE[t](label(f.type), agoWords(readAt(f) ?? now, now));
          return troubled.length === fs.length && troubled.every((x) => x.t === t) ? WHOLE_NOTE[t](agoWords(oldest, now)) : SOME_NOTE[t];
        });
    // What a source's own cap left out counts too: the most any one of
    // them left out, as two of a kind (an HD and a 4K Sonarr) leave out
    // much the same episodes.
    const cut = Math.max(
      0,
      ...fs.map((f) => {
        const read = r[f.id];
        return read === undefined || read === "late" ? 0 : read.cut;
      })
    );
    return {
      cards: counted.slice(0, MEDIA_ROW_CAP).map((c) => c.card),
      more: counted.slice(MEDIA_ROW_CAP).reduce((n, c) => n + c.count, 0) + cut,
      fed: fs.length > 0,
      unread,
      notes: [...new Set(notes)],
      ...(troubled.some((x) => x.t === "late") ? { late: true as const } : {}),
      ...(fs.some(staleOf) ? { stale: true as const } : {}),
      ...(troubled.length > 0 && troubled.length < fs.length ? { partly: true as const } : {}),
      ...(admin
        ? {
            trouble: [
              ...troubled.map(({ f, t }) => {
                const read = r[f.id];
                const error = read === "late" || read === undefined ? null : read.error;
                return {
                  name: admin.labels[f.id] ?? label(f.type),
                  line: t === "late" ? LATE_LINE : `${troubleLine(error)}${t === "kept" ? `. What's here is what it said ${agoWords(readAt(f) ?? now, now)}` : ""}`,
                  href: `/admin/integrations?edit=${encodeURIComponent(f.id)}`,
                };
              }),
              ...(admin.idle ?? [])
                .filter((i) => (types as readonly string[]).includes(i.type))
                .map((i) => ({ name: admin.labels[i.id] ?? i.id, line: idleLine(i), href: `/admin/integrations?edit=${encodeURIComponent(i.id)}` })),
            ],
          }
        : {}),
    };
  };
  // Coming soon: the films with a release still to come, from the site's
  // today on, that Radarr doesn't have yet (any Radarr: an HD copy is one
  // to watch already). By the next of their releases, saying every way it
  // comes out that day ("In cinemas and digital"): one already out, as a
  // digital release yesterday ahead of the disc, is no news (#840's
  // try-out).
  const today = Date.parse(`${dayKeyAt(now, zone)}T00:00:00Z`);
  const films = coming(["radarr"]).flatMap((c): Coming[] => {
    const ahead = c.releases.filter((rel) => rel.at >= today);
    if (c.hasFile || ahead.length === 0) return [];
    const next = Math.min(...ahead.map((rel) => rel.at));
    const release = RELEASE_KINDS.filter((kind) => ahead.some((rel) => rel.kind === kind && rel.at === next));
    return [{ ...c, card: { ...c.card, at: next, allDay: true, release } }];
  });

  const one = (card: MediaCard) => ({ card, count: 1 });
  return {
    at: now,
    recent: row(["plex", "jellyfin"], recent.map(one), true),
    episodes: row(["sonarr"], episodes),
    movies: row(["radarr"], films.sort(soonest).map((c) => one(c.card))),
  };
}

// The page, read through the cache: each source that answers within
// `waitMs`, and the rest said to be slow. `zone` is the site's time zone;
// `admin`, whether it's an admin's page, which says which integration
// failed and why.
export async function readMediaPage(
  media: MediaSettings,
  integrations: readonly Integration[],
  opts: { zone?: string; admin?: boolean; waitMs?: number } = {}
): Promise<MediaPage> {
  const feeds = mediaFeeds(media, integrations);
  const read = await reading(feeds, opts.waitMs ?? MEDIA_WAIT_MS);
  // Chosen, of a kind that can feed it, but switched off or not set up
  // (#840's second try-out: the only Sonarr, switched off, took the TV row
  // away without a word, the admin's page too).
  const idle = integrations.filter((i) => media.integrations.includes(i.id) && isMediaSource(i.type) && !feeds.some((f) => f.id === i.id));
  return mediaRows(feeds, read, Date.now(), opts.zone, opts.admin ? { labels: integrationLabels(integrations), idle } : undefined);
}

// One of the page's rows as a card on a board has it (#1202): read as the
// page is, waiting for the row's own sources alone, so a Radarr that hangs
// holds up no card but its own.
export async function readMediaCard(
  type: MediaCardType,
  media: MediaSettings,
  integrations: readonly Integration[],
  opts: { zone?: string; waitMs?: number; admin?: boolean } = {}
): Promise<MediaRow> {
  const feeds = mediaFeeds(media, integrations);
  const read = await reading(feeds, opts.waitMs ?? MEDIA_WAIT_MS, MEDIA_CARD_SOURCES[type]);
  const row = mediaRows(feeds, read, Date.now(), opts.zone, opts.admin ? { labels: integrationLabels(integrations) } : undefined)[MEDIA_CARD_ROWS[type]];
  return { ...row, cards: row.cards.slice(0, MEDIA_CARD_ITEMS), more: row.more + Math.max(0, row.cards.length - MEDIA_CARD_ITEMS) };
}

// --- Posters ---

// The poster a token stands for, while the integration it came from still
// feeds the page and lists it, or did lately; else null. It reads nothing: a token is only ever handed out
// from a reading there is, so one made up can't set a server reading.
export async function posterRef(media: MediaSettings, integrations: readonly Integration[], token: string): Promise<{ feed: MediaFeed; ref: PosterRef } | null> {
  if (!POSTER_TOKEN.test(token)) return null;
  for (const feed of mediaFeeds(media, integrations)) {
    const ref = readings.peek(readingKey(feed))?.value.posters.get(token);
    if (ref && ref.integration === feed.id && ref.type === feed.type) return { feed, ref };
  }
  return null;
}

// The Media page's poster size: twice what a card shows on a phone.
export const POSTER_SIZE = { width: 240, height: 360 };

// The posters fetched lately, by token, so a page opened by many doesn't
// fetch each poster from its server for each of them. Bounded by count
// and by bytes; the oldest go first.
const POSTER_CACHE_MS = 6 * 3_600_000;
const POSTER_CACHE_BYTES = 24 * 1024 * 1024;
type HeldPoster = { at: number; type: string; body: Uint8Array<ArrayBuffer> };
const posterCache = globalSingleton<Map<string, HeldPoster>>("__ctrlcenterMediaPosters", () => new Map());

function hold(token: string, poster: HeldPoster) {
  posterCache.delete(token);
  posterCache.set(token, poster);
  let bytes = 0;
  for (const p of posterCache.values()) bytes += p.body.byteLength;
  for (const [k, p] of posterCache) {
    if (bytes <= POSTER_CACHE_BYTES) break;
    posterCache.delete(k);
    bytes -= p.body.byteLength;
  }
}

// A poster that couldn't be had isn't asked for again for five minutes, as
// the reading page's pictures aren't (lib/feed-picture.ts): one whose
// server never answered held its card's tile grey for six seconds on every
// load, each time asked afresh (#840's second try-out). And a poster asked
// for twice at once (a show's episodes share one) is fetched once.
// The first time it's only half a minute: a server that was restarting, or
// slow the once, left letters for posters for the whole five (#1478).
const POSTER_FAILURE_MS = 5 * 60_000;
const POSTER_FIRST_FAILURE_MS = 30_000;
const MAX_POSTER_FAILURES = 1_000;
const posterFailures = globalSingleton<Map<string, { at: number; again: boolean }>>("__ctrlcenterMediaPosterFailures", () => new Map());
const posterFetches = globalSingleton<Map<string, Promise<{ type: string; body: Uint8Array<ArrayBuffer> }>>>("__ctrlcenterMediaPosterFetches", () => new Map());

// For the tests: forget what's held.
export function forgetMedia(): void {
  posterCache.clear();
  posterFailures.clear();
  readings.deleteWhere(() => true);
}

// The poster's bytes, from the cache or from its integration; a ServiceError
// at once while it failed lately.
export async function fetchPoster(token: string, feed: MediaFeed, ref: PosterRef): Promise<{ type: string; body: Uint8Array<ArrayBuffer> }> {
  const held = posterCache.get(token);
  if (held && Date.now() - held.at < POSTER_CACHE_MS) return held;
  const failed = posterFailures.get(token);
  if (failed && Date.now() - failed.at < (failed.again ? POSTER_FAILURE_MS : POSTER_FIRST_FAILURE_MS)) throw new ServiceError("Couldn't be had lately");
  let pending = posterFetches.get(token);
  if (!pending) {
    pending = downloadPoster(feed, ref)
      .then(
        (image) => {
          posterFailures.delete(token);
          hold(token, { at: Date.now(), ...image });
          return image;
        },
        (e: unknown) => {
          posterFailures.delete(token);
          if (posterFailures.size >= MAX_POSTER_FAILURES) posterFailures.delete(posterFailures.keys().next().value!);
          const again = failed !== undefined && Date.now() - failed.at < 2 * POSTER_FAILURE_MS;
          posterFailures.set(token, { at: Date.now(), again });
          throw e;
        }
      )
      .finally(() => posterFetches.delete(token));
    posterFetches.set(token, pending);
  }
  return pending;
}

async function downloadPoster(feed: MediaFeed, ref: PosterRef): Promise<{ type: string; body: Uint8Array<ArrayBuffer> }> {
  const { url, apiKey } = resolveIntegration(feed);
  const cfg = { url, apiKey };
  let image: { type: string; body: Uint8Array<ArrayBuffer> };
  switch (feed.type) {
    case "plex":
      if (!ARTWORK_PATH.test(ref.ref)) throw new Error("not artwork");
      image = await plexImage(cfg, ref.ref, POSTER_SIZE);
      break;
    case "jellyfin":
      image = await jellyfinImage(cfg, ref.ref, POSTER_SIZE);
      break;
    case "sonarr":
    case "radarr":
      image = await arrPoster(feed.type, cfg, ref.ref);
      break;
  }
  return image;
}
