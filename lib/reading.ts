// The reading page (#841, #1147): every feed widget a visitor can see, its
// stories together, newest first, with what's new since they last looked,
// the day's lead stories and the rest by day. Pure, so the merge, the keys,
// the days and the words are tested; the page
// (components/site-pages/ReadingPage.tsx) reads the feeds.
import { dayKeyAt } from "./calendar";
import { addDays, clock, formatDay } from "./calendar-page";
import type { TimeFormat } from "./datetime";
import type { Feed, FeedItem } from "./feed";
import { shortId } from "./short-id";

// How many stories each feed widget gives the page. A feed is parsed and
// cached whole (up to MAX_FEED_ENTRIES), so asking for more than its card
// shows reads nothing more from the network.
export const READING_PER_FEED = 30;

// How long the page waits for a feed before it's drawn without it: one on
// the same network answers well inside it, and a slow one is left for a
// reload rather than holding every other feed's stories.
export const READING_WAIT_MS = 2_500;

// A story dated further ahead of now than this isn't sorted by its date
// (#1147): a feed of events, or one whose clock is hours out, sat above
// today's news. A few minutes ahead is a clock that's a little fast.
export const AHEAD_SLACK_MS = 10 * 60_000;

// One feed as the page's chips show it (#1147): a card with three feeds
// gives three, and a feed two cards carry gives one. Only a feed with a
// story on the page has one. Its id is lib/feed-id.ts's, which says
// nothing of its address.
// `twin`: another goes by the same name, and only a number tells them apart,
// so which of them the name is can change with the cards' order.
export type ReadingFeed = { id: string; name: string; twin?: true };

// One story. `key` is what "read" is remembered by on the device: its link,
// or its title and time when it has none. `feeds` are the feeds that carry
// it (the same story in two is listed once). `picture` is this server's
// address for it, never the feed's own.
export type ReadingItem = {
  key: string;
  title: string;
  url: string;
  // Its page here, where there's something to read on it (#1431).
  page?: string;
  // And where there's no more on it than the list says: the list doesn't lead
  // there, but the story before it does (#1501), as it does within a feed.
  brief?: string;
  // Its own date, unless it has none or the feed dates it ahead of now.
  at: number | null;
  // The date of one dated ahead of now: shown, never sorted by.
  ahead?: number;
  // The time it's listed by: its own, or for one without (or dated ahead)
  // the dated story above it in its card's list, so it stays beside its
  // neighbours. Null when its card has no date to go by.
  when: number | null;
  summary?: string;
  feeds: string[];
  picture?: string;
  // Its feed says it's a video, or has one with it (#1501).
  video?: true;
};

// One of a widget's feeds, read on its own: which stories are its, its own
// title, and whether it could be read. `id` (lib/feed-id.ts) tells one
// feed from another across cards, and `host` names one with no title among
// several.
export type ReadingPart = { id: string; host: string; feed: Feed | null };

// A widget's feeds as read: `feed` is its card's list (every feed merged,
// as the card and the picture route have it), null when none could be
// read, "late" when it hadn't answered in time; `parts` are its feeds one
// by one, once the card's list is there.
export type ReadingSource = { id: string; title: string; feed: Feed | null | "late"; parts: ReadingPart[] };

// What the page shows: the feeds with a story (its chips), every story,
// what couldn't be read, in words, and the cards that have more than the
// newest READING_PER_FEED shown. `cards` is each card's feeds among the
// chips, for the card's own link to the page.
export type Reading = { feeds: ReadingFeed[]; cards: Record<string, string[]>; items: ReadingItem[]; notes: ReadingNote[]; capped: ReadingCapped[] };

// Each says which card it's about, so a page showing only some feeds says
// only what's about them. A card that couldn't be read has no chips.
export type ReadingNote = { card: string; text: string };
export type ReadingCapped = { card: string; name: string };

const LONG_NAME = 30;

// A card's name: its own title, else its first feed's, as the card on the
// board names it.
export function readingName(title: string, feed: Feed | null | "late"): string {
  return title.trim() || (feed && feed !== "late" ? feed.title.trim() : "") || "Feed";
}

export function readingKey(item: { url: string; title: string; publishedAt: number | null }): string {
  return item.url || `${item.title}|${item.publishedAt ?? ""}`;
}

// Every widget's stories in one list, newest first. Each widget's list is
// newest first already (lib/feed.ts merges its feeds that way); an undated
// story, or one dated ahead of `now`, takes the time of the dated one above
// it in its own list, so it stays beside its neighbours, and a list with no
// dates sinks below every dated story. A story two feeds carry (by its key)
// is listed once, with both. `picture` gives this server's address for a
// story's picture, or null for a card kept off Reading's pictures (#1147),
// `page` a story's page here, for one with something to read on it (#1431), and
// `brief` its page whatever's on it.
export function readingItems(
  sources: ReadingSource[],
  picture: (widget: string, image: string) => string | null,
  now: number,
  page: (widget: string, item: FeedItem) => string | undefined = () => undefined,
  brief: (widget: string, item: FeedItem) => string | undefined = () => undefined
): Reading {
  const feeds: (ReadingFeed & { other: string })[] = [];
  const known = new Set<string>();
  const cards: Record<string, string[]> = {};
  const notes: ReadingNote[] = [];
  // `feed` is the chip of a card with one feed, whose name it goes by.
  const over: (ReadingCapped & { feed?: string })[] = [];
  type Ranked = { item: ReadingItem; effective: number; order: number };
  const ranked: Ranked[] = [];
  const byKey = new Map<string, ReadingItem>();
  let order = 0;
  for (const { id, title, feed, parts } of sources) {
    const name = readingName(title, feed);
    if (feed === "late") {
      notes.push({ card: id, text: `${name} is slow to answer. Reload the page in a moment to look again.` });
      continue;
    }
    if (feed === null) {
      notes.push({ card: id, text: `Can't read ${name} right now.` });
      continue;
    }
    // One of several that can't be read is said, never by its address:
    // its card's other stories were shown with no word of it (#1147).
    const unread = parts.filter((p) => p.feed === null).length;
    if (unread > 0 && parts.length > 1) notes.push({ card: id, text: `${name}: ${unread === 1 ? "one" : unread} of its ${parts.length} feeds can't be read right now.` });

    // Which of the card's feeds carry each story.
    const carriers = new Map<string, number[]>();
    parts.forEach((part, n) => {
      for (const i of part.feed?.items ?? []) {
        const key = readingKey(i);
        const at = carriers.get(key);
        if (!at) carriers.set(key, [n]);
        else if (!at.includes(n)) at.push(n);
      }
    });

    // A feed's id on the page, one for every card that carries it. Its name
    // is, from the first of them, the card's where it's the card's only feed, else its own title, or
    // its host, as the card labels its stories. `other` is the name it
    // didn't get, to tell it from another feed by the same one.
    const idOf = (n: number): string => {
      const part = parts[n];
      const made = part?.id ?? `${id}.${n}`;
      if (known.has(made)) return made;
      known.add(made);
      const own = part?.feed?.title.trim() ?? "";
      feeds.push(parts.length > 1 ? { id: made, name: own || part.host || "Feed", other: name } : { id: made, name, other: own });
      return made;
    };
    // Chips in the card's own order, not the order its stories came in.
    const carrying = new Set(feed.items.flatMap((i) => carriers.get(readingKey(i)) ?? [0]));
    if (carrying.size > 0) cards[id] = [...new Set([...carrying].sort((a, b) => a - b).map(idOf))];
    if (feed.items.length >= READING_PER_FEED && carriers.size > feed.items.length) over.push({ card: id, name, ...(parts.length === 1 ? { feed: cards[id]?.[0] } : {}) });

    const dated = (at: number | null): at is number => at !== null && at <= now + AHEAD_SLACK_MS;
    let inherited = feed.items.find((i) => dated(i.publishedAt))?.publishedAt ?? Number.NEGATIVE_INFINITY;
    for (const i of feed.items) {
      if (dated(i.publishedAt)) inherited = i.publishedAt;
      const key = readingKey(i);
      const from = (carriers.get(key) ?? [0]).map(idOf);
      const seen = byKey.get(key);
      if (seen) {
        for (const f of from) if (!seen.feeds.includes(f)) seen.feeds.push(f);
        // Two cards can carry it, and only one of them its text.
        const here = seen.page ?? page(id, i);
        if (here) {
          seen.page = here;
          delete seen.brief;
        }
        if (i.video) seen.video = true;
        continue;
      }
      const src = i.image ? picture(id, i.image) : null;
      const here = page(id, i);
      const other = here ? undefined : brief(id, i);
      const item: ReadingItem = {
        key,
        title: i.title,
        url: i.url,
        ...(here ? { page: here } : {}),
        ...(other ? { brief: other } : {}),
        at: dated(i.publishedAt) ? i.publishedAt : null,
        ...(i.publishedAt !== null && !dated(i.publishedAt) ? { ahead: i.publishedAt } : {}),
        when: inherited === Number.NEGATIVE_INFINITY ? null : inherited,
        ...(i.summary ? { summary: i.summary } : {}),
        feeds: from,
        ...(src ? { picture: src } : {}),
        ...(i.video ? { video: true } : {}),
      };
      byKey.set(key, item);
      ranked.push({ item, effective: inherited, order: order++ });
    }
  }
  ranked.sort((a, b) => (a.effective === b.effective ? a.order - b.order : b.effective - a.effective));

  // Two feeds by one name (two cards titled "News", or a feed's own title
  // that's another card's) are told apart by their other name, the feed's
  // own title or its card's, where they have one, else by a number (#1147).
  const taken = new Map<string, number>();
  for (const f of feeds) taken.set(f.name, (taken.get(f.name) ?? 0) + 1);
  const used = new Set<string>();
  const apart = feeds.map(({ id, name, other }) => {
    let said = name;
    // A long name goes last, so what tells the two apart isn't cut off.
    if ((taken.get(name) ?? 0) > 1 && other && other !== name) said = name.length > LONG_NAME ? `${other} (${name})` : `${name} (${other})`;
    return { id, name, said };
  });
  const named = apart.map(({ id, name, said }): ReadingFeed => {
    let unique = said;
    for (let n = 2; used.has(unique); n++) unique = `${name} ${n}`;
    used.add(unique);
    return { id, name: unique, ...(apart.some((f) => f.id !== id && f.said === said) ? { twin: true as const } : {}) };
  });
  // "Local news 2" has more, not "Local news", where its chip says so.
  const capped = over.map(({ card, name, feed }) => ({ card, name: named.find((f) => f.id === feed)?.name ?? name }));
  return { feeds: named, cards, items: ranked.map((r) => r.item), notes, capped };
}

// "Local news", "Local news and Release notes", "A, B and C".
export function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The page's foot, where a card has more than the page shows (#1147): the
// page stopped at thirty a card without a word.
export function cappedWords(capped: readonly string[]): string | null {
  if (capped.length === 0) return null;
  return `${listed(capped)} ${capped.length === 1 ? "has" : "each have"} more stories than the newest ${READING_PER_FEED} shown here.`;
}

// ---- The lead stories, and the rest by day ----------------------------------

// How many stories lead the page, larger than the rest.
export const READING_LEADS = 3;
const LEAD_WINDOW_MS = 24 * 3_600_000;

// The day's lead stories (#1147): up to three from the day before the
// newest story. Those not read when the page was opened come first
// (`readBefore`), then those of the newest story's own day, so yesterday's
// don't stand over today's, then those with pictures; and among
// stories alike in all that, one from each feed before a second from any,
// so one busy feed doesn't take every place.
// Only a story with a date of its own leads. What's read while the page is
// open changes nothing: a lead that left its place once it was opened would
// move the page under the reader.
export function leadStories(items: readonly ReadingItem[], timeZone: string, readBefore: ReadonlySet<string> = new Set()): ReadingItem[] {
  const newest = items.find((i) => i.at !== null)?.at;
  if (newest == null) return [];
  const day = dayKeyAt(newest, timeZone);
  const recent = items.filter((i) => i.at !== null && i.at >= newest - LEAD_WINDOW_MS);
  // Each feed's stories in turn: the newest of each, then the next.
  const inTurn = (pool: ReadingItem[]): ReadingItem[] => {
    const byFeed = new Map<string, ReadingItem[]>();
    for (const i of pool) {
      const list = byFeed.get(i.feeds[0] ?? "");
      if (list) list.push(i);
      else byFeed.set(i.feeds[0] ?? "", [i]);
    }
    const out: ReadingItem[] = [];
    for (let round = 0; out.length < pool.length; round++) for (const list of byFeed.values()) if (list[round]) out.push(list[round]);
    return out;
  };
  const rank = (i: ReadingItem) => (readBefore.has(i.key) ? 4 : 0) + (dayKeyAt(i.at!, timeZone) === day ? 0 : 2) + (i.picture ? 0 : 1);
  return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((r) => inTurn(recent.filter((i) => rank(i) === r))).slice(0, READING_LEADS);
}

// Stories under their days, as a reader in `timeZone` counts them, newest
// day first; `day` is null for the last group, the stories with no date to
// go by. The list comes newest first, so a day's stories are together.
export type ReadingDay = { day: string | null; items: ReadingItem[] };
export function storiesByDay(items: readonly ReadingItem[], timeZone: string): ReadingDay[] {
  const days: ReadingDay[] = [];
  for (const item of items) {
    const day = item.when === null ? null : dayKeyAt(item.when, timeZone);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

// How many sixths of the row a day's story `n` of `count` takes, in two
// columns on a tablet and three on a wide screen, so that every row is
// full: a last story alone takes its row, and on a wide screen the last
// four stand two by two, not three over one.
export function rowSpans(n: number, count: number): { two: 3 | 6; three: 2 | 3 | 6 } {
  const over = count % 3;
  const inPairs = over === 1 ? 4 : over === 2 ? 2 : 0;
  return {
    two: count % 2 === 1 && n === count - 1 ? 6 : 3,
    three: count === 1 ? 6 : n >= count - inPairs ? 3 : 2,
  };
}

// A day's heading: "Today" and "Yesterday" with the date beside them, else
// the date, with its year once it isn't this one.
export function dayHeading(day: string, today: string): { name: string; date: string | null } {
  const date = formatDay(day, { weekday: "long", month: "long", day: "numeric", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
  if (day === today) return { name: "Today", date };
  if (day === addDays(today, -1)) return { name: "Yesterday", date };
  return { name: date, date: null };
}

// A story's time under its day's heading: "9:14 AM". One with no date says
// so, and one dated ahead says when: "Dated Dec 25", or "Dated 9:40 PM"
// later today.
export function storyTime(item: Pick<ReadingItem, "at" | "ahead">, now: number, timeZone: string, format: TimeFormat = "12h"): string {
  if (item.at !== null) return clock(item.at, timeZone, format);
  if (item.ahead === undefined) return "No date";
  const day = dayKeyAt(item.ahead, timeZone);
  return `Dated ${day === dayKeyAt(now, timeZone) ? clock(item.ahead, timeZone, format) : formatDay(day, { month: "short", day: "numeric", ...(day.slice(0, 4) === dayKeyAt(now, timeZone).slice(0, 4) ? {} : { year: "numeric" }) })}`;
}

// A moment by its day and time, mid-sentence: "today at 9:14 AM",
// "yesterday at 6:12 PM", "on Friday at 6:12 PM" within the week, else "on
// December 3" (with its year once it isn't this one).
export function dayAndTime(ms: number, now: number, timeZone: string, format: TimeFormat = "12h"): string {
  const day = dayKeyAt(ms, timeZone);
  const today = dayKeyAt(now, timeZone);
  const at = `at ${clock(ms, timeZone, format)}`;
  if (day === today) return `today ${at}`;
  if (day === addDays(today, -1)) return `yesterday ${at}`;
  if (day > addDays(today, -7) && day < today) return `on ${formatDay(day, { weekday: "long" })} ${at}`;
  return `on ${formatDay(day, { month: "long", day: "numeric", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) })}`;
}

// A lead story's time, standing alone: "Today, 9:14 AM", "Yesterday,
// 6:12 PM", "Friday, 6:12 PM", "December 3".
export function leadTime(ms: number, now: number, timeZone: string, format: TimeFormat = "12h"): string {
  const words = dayAndTime(ms, now, timeZone, format).replace(/^on /, "").replace(" at ", ", ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ---- What's read, on the device ---------------------------------------------

// The read stories remembered on the device: their keys, oldest first,
// kept to the newest READ_KEEP so the list can't grow for ever.
export const READ_KEEP = 1_000;

export function rememberRead(read: readonly string[], keys: readonly string[]): string[] {
  const adding = new Set(keys);
  const kept = read.filter((k) => !adding.has(k));
  return [...kept, ...keys].slice(-READ_KEEP);
}

export function forgetRead(read: readonly string[], keys: readonly string[]): string[] {
  const dropping = new Set(keys);
  return read.filter((k) => !dropping.has(k));
}

// The stored list, as it was written, or nothing for anything else.
export function parseRead(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((k): k is string => typeof k === "string").slice(-READ_KEEP) : [];
  } catch {
    return [];
  }
}

// ---- What's new since the reader last looked (#1147) ------------------------
//
// Remembered on the device, like what's read, and never sent anywhere: the
// stories the page has shown here before, so the ones it hasn't are new. A
// story is new by having arrived, not by its date: a feed's dates can be
// wrong, missing or hours behind what it publishes, and the page itself may
// have shown a copy some hours old.
//
// A look lasts a sitting: reloading the page, or coming back to it within
// the half hour, keeps the same stories new and the same "you last looked",
// where taking each load as a look would have said "nothing new" at the
// first reload.

export const SITTING_MS = 30 * 60_000;
// The stories remembered as shown, newest last: several times what a page
// holds, so a feed that's away for a day isn't all new when it's back.
export const SEEN_KEEP = 1_500;

export type ReadingLook = {
  // When this sitting began, and the last time the page was opened in it.
  began: number;
  at: number;
  // When the reader last looked before this sitting; null on a first visit.
  since: number | null;
  // Every story shown here so far, and those new at this sitting, each by
  // its short id (`seenId`), not its link.
  seen: string[];
  fresh: string[];
  // The feeds shown here so far, by the short id of their name on the page,
  // as a feed's own id changes when CtrlCenter restarts; but of a twin's
  // own id, as its name can be another's next time.
  feeds: string[];
};
const FEEDS_KEEP = 300;

// What a look asks of a story, by its key: its feeds' names, and its date.
export type StoryAbout = { feeds: readonly string[]; at: number | null };

// A story's key as a short id for the lists above.
export const seenId = shortId;

// The stored look, as it was written, or null for anything else.
export function parseLook(raw: string | null): ReadingLook | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof ReadingLook, unknown>> | null;
    if (typeof value !== "object" || value === null) return null;
    const ids = (list: unknown) => (Array.isArray(list) ? list.filter((k): k is string => typeof k === "string").slice(-SEEN_KEEP) : []);
    const time = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t);
    if (!time(value.began) || !time(value.at)) return null;
    return { began: value.began, at: value.at, since: time(value.since) ? value.since : null, seen: ids(value.seen), fresh: ids(value.fresh), feeds: ids(value.feeds) };
  } catch {
    return null;
  }
}

// The page opened at `now` with these stories on it: what to remember, and
// in it what's new (`fresh`) and since when (`since`). Within a sitting the
// new stays new, and what has arrived meanwhile joins it; after one, the
// new is what has arrived since, and "last looked" is the sitting's last
// opening. On a first visit nothing is new, as there's no last look to be
// new since, but what arrives while it lasts is. A feed that's never had a
// story here (its card was just added, or it was slow or down until now)
// brings its whole backlog, of which only what's dated since the page was
// last opened is new. A clock set back is taken as the same sitting.
export function lookAgain(before: ReadingLook | null, keys: readonly string[], now: number, about?: (key: string) => StoryAbout): ReadingLook {
  const ids = [...new Set(keys.map(seenId))];
  const onNow = [...new Set(keys.flatMap((k) => about?.(k).feeds ?? []).map(seenId))];
  if (!before) return { began: now, at: now, since: null, seen: ids.slice(-SEEN_KEEP), fresh: [], feeds: onNow };
  const known = new Set(before.seen);
  let arrived = ids.filter((id) => !known.has(id));
  if (about) {
    // A story seen before vouches for its feed only when it's that feed's
    // alone: one a new feed shares with an old one was the old one's.
    const met = new Set([...before.feeds, ...keys.filter((k) => known.has(seenId(k)) && about(k).feeds.length === 1).flatMap((k) => about(k).feeds.map(seenId))]);
    const backlog = new Set(keys.filter((k) => !about(k).feeds.some((f) => met.has(seenId(f))) && (about(k).at ?? 0) <= before.at).map(seenId));
    arrived = arrived.filter((id) => !backlog.has(id));
  }
  const feeds = [...before.feeds.filter((f) => !onNow.includes(f)), ...onNow].slice(-FEEDS_KEEP);
  // What's on the page now goes to the end, so a story that stays on it
  // for weeks isn't dropped from the oldest end and called new again.
  const onPage = new Set(ids);
  const seen = [...before.seen.filter((id) => !onPage.has(id)), ...ids].slice(-SEEN_KEEP);
  if (now - before.began < SITTING_MS) {
    const fresh = new Set(before.fresh);
    return {
      ...before,
      at: Math.max(now, before.at),
      seen,
      feeds,
      fresh: [...before.fresh, ...arrived.filter((id) => !fresh.has(id))].slice(-SEEN_KEEP),
    };
  }
  return { began: now, at: now, since: before.at, seen, fresh: arrived, feeds };
}

// When the reader last looked, mid-sentence: "a moment ago", "12 minutes
// ago", then by its day and time as `dayAndTime` says them.
export function lastLooked(since: number, now: number, timeZone: string, format: TimeFormat = "12h"): string {
  const minutes = Math.floor((now - since) / 60_000);
  if (minutes < 2) return "a moment ago";
  if (minutes < 60) return `${minutes} minutes ago`;
  return dayAndTime(since, now, timeZone, format);
}

// What the page says up top (#1147): what's new since the reader last
// looked, or on a first visit (and under View as, where nothing is
// remembered) what's there. `stories`, `unread`, `arrived` (new
// since then) and `fresh` (those of them not read yet) count the stories on
// show, `feeds` the feeds they're from, and `latest` is the
// newest one's time.
export function whatsNew(
  { stories, unread, arrived, fresh, feeds, since, latest }: { stories: number; unread: number; arrived: number; fresh: number; feeds: number; since: number | null; latest: number | null },
  now: number,
  timeZone: string,
  format: TimeFormat = "12h"
): { headline: string; detail: string } {
  const read = stories === 0 ? "" : unread === 0 ? "All read." : unread === stories ? "" : `${unread} of ${stories} unread.`;
  if (since !== null) {
    return {
      headline: fresh > 0 ? `${fresh} new since you last looked` : arrived > 0 ? "You've read everything new" : "Nothing new since you last looked",
      detail: [`That was ${lastLooked(since, now, timeZone, format)}.`, read].filter(Boolean).join(" "),
    };
  }
  return {
    // Stories that came while a first visit lasted.
    headline: fresh > 0 ? `${fresh} new since you first looked` : `${stories === 1 ? "1 story" : `${stories} stories`}${feeds > 1 ? ` from ${feeds} feeds` : ""}`,
    detail: [latest !== null ? `The latest is from ${dayAndTime(latest, now, timeZone, format)}.` : "", read].filter(Boolean).join(" "),
  };
}
