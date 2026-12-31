"use client";

import { Fragment, useMemo, type ReactNode } from "react";
import { Panel } from "./turns";
import { NUMBERS_NAME, ageOf, inDays, type AmbientHeadline, type AmbientNumber, type AmbientText, type AmbientTitle, type ComingUp } from "@/lib/ambient";
import { mediaDetail, mediaWhen } from "@/components/media/when";
import MoonGlyph from "@/components/calendar/MoonGlyph";
import SunGlyph from "@/components/calendar/SunGlyph";
import { dayKeyAt } from "@/lib/calendar";
import { clock, dayLength } from "@/lib/calendar-page";
import type { TimeFormat } from "@/lib/datetime";
import type { MediaCardType } from "@/lib/media-access";
import { MOON_PHASES } from "@/lib/moon";
import type { SkyPart } from "@/lib/schema";
import { holidaysAhead, nextMoonWords, skyWhere, type SkyData } from "@/lib/sky";
import { parseMarkdown, type InlineToken, type MarkdownBlock } from "@/lib/markdown";
import { unitGap } from "@/lib/services/homeassistant-words";

// The ambient view's panels (#847): each of the board's other widgets in a
// form to read from across a room. Nothing here is for pressing (the
// favorites are), so a tap anywhere holds what's on show. A panel's list
// turns its own pages when it holds more than fits, and its text is sized
// to what it holds, so every size here is in ems of that (./turns).

// An item of a panel's list: kept whole, with room under it.
const item = "mb-[0.6em] break-inside-avoid";
// What's said under an item, smaller: where it's from, how old, how far off.
const underSize = "text-[max(0.76em,0.8rem)] leading-snug";
const under = `${underSize} text-ink-60`;
// A panel whose source hasn't answered yet says so in its place (#892), so
// nothing moves when it does. On a wall its box is the stage's to give; on
// a phone, where a panel is as tall as its list, `room` keeps what the
// list will likely take.
const reading = (what: string, room = "") => <li className={`${item} leading-snug text-ink-60 ${room}`}>Reading {what}…</li>;

// A feed's headlines, large, with where each is from and how old it is. A
// single feed's say where too (#883): the heading is the card's own title,
// which needn't be the feed's name. A headline runs to three lines, and to
// fewer in a box too short for three (--amb-lines, ./turns). With none,
// it's on show only while the feed is read and for the turn after (#903),
// and says which.
export function NewsPanel({
  id,
  label,
  title,
  items,
  now,
  pending = false,
  unread = false,
}: {
  id: string;
  label: string;
  title: string;
  items: AmbientHeadline[];
  now: number;
  pending?: boolean;
  unread?: boolean;
}) {
  return (
    <Panel id={id} title={title} label={label} columns="18em" pending={items.length === 0}>
      {items.length === 0 &&
        (pending ? reading("the news") : <li className={`${item} leading-snug text-ink-60`}>{unread ? "Can't be read just now" : "No headlines just now"}</li>)}
      {items.map((headline, i) => (
        <li key={i} className={item}>
          <p className="line-clamp-[var(--amb-lines,3)] text-[1.04em] leading-snug font-semibold [overflow-wrap:anywhere] text-ink-90">{headline.title}</p>
          <p className={`mt-[0.1em] truncate ${under}`}>{[headline.source, ageOf(headline.at, now)].filter(Boolean).join(" · ")}</p>
        </li>
      ))}
    </Panel>
  );
}

// A card of the Media page's (#1202): each title large, with when under it,
// and which episode, or where to watch it.
const MEDIA_SHELF = { mediaAdded: "added", mediaEpisodes: "airs", mediaFilms: "out" } as const;
export function MediaPanel({
  id,
  label,
  title,
  type,
  items,
  now,
  timezone,
  timeFormat,
  pending = false,
  unread = false,
}: {
  id: string;
  label: string;
  title: string;
  type: MediaCardType;
  items: AmbientTitle[];
  now: number;
  timezone: string;
  timeFormat: TimeFormat;
  pending?: boolean;
  unread?: boolean;
}) {
  const kind = MEDIA_SHELF[type];
  return (
    <Panel id={id} title={title} label={label} columns="14em" pending={items.length === 0}>
      {items.length === 0 && (pending ? reading("the titles") : <li className={`${item} leading-snug text-ink-60`}>{unread ? "Can't be read just now" : "Nothing just now"}</li>)}
      {items.map((t) => (
        <li key={t.key} className={item}>
          <p className="line-clamp-[var(--amb-lines,2)] text-[1.04em] leading-snug font-semibold [overflow-wrap:anywhere] text-ink-90">{t.name}</p>
          <p className={`mt-[0.1em] truncate ${under}`}>
            {/* Without a film's year beside its date: "Jan 31 · 2023". */}
            {[mediaWhen(t, kind, now, timezone, undefined, timeFormat), kind === "out" ? t.detail : mediaDetail(t, kind), t.on?.length ? `On ${t.on.join(" and ")}` : ""].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </Panel>
  );
}

// The sky and the days (#1229): the sun's times, the moon, and the next
// public holidays, each with how far off it is. The holidays keep together,
// apart from the sun and the moon: beside them on a wide panel, else under
// them or on the next page. A line under a name is as large as the least a
// wall is read at, as there's a page to turn to instead.
export function SkyPanel({ id, label, title, parts, sky, now, timezone, timeFormat }: { id: string; label: string; title: string; parts: readonly SkyPart[]; sky: SkyData; now: number; timezone: string; timeFormat: TimeFormat }) {
  const today = dayKeyAt(now, timezone);
  const sun = parts.includes("sun") ? sky.sun[today] : undefined;
  const moon = parts.includes("moon") ? sky.moon[today] : undefined;
  const holidays = parts.includes("holidays") ? holidaysAhead(sky.holidays, today) : [];
  const above = sun !== undefined || moon !== undefined;
  const name = "line-clamp-[var(--amb-lines,2)] text-[1.3em] leading-snug [overflow-wrap:anywhere] text-ink-90";
  const detail = "mt-[0.1em] block leading-snug text-ink-60";
  const row = (key: string, glyph: ReactNode, what: ReactNode, more: string[]) => (
    <li key={key} className={`${item} flex items-center gap-[0.7em]`}>
      {glyph}
      <span className="min-w-0">
        <span className={`${name} font-semibold`}>{what}</span>
        <span className={detail}>{listed(more)}</span>
      </span>
    </li>
  );
  const both = above && holidays.length > 0;
  return (
    <Panel id={id} title={title} label={label} columns={both ? "var(--amb-halves, 16em)" : "16em"} whole={both ? "var(--amb-halves)" : undefined}>
      {sun &&
        row(
          "sun",
          <SunGlyph size="2.5em" />,
          typeof sun === "string" ? (
            dayLength(sun)
          ) : (
            <>
              <span className="whitespace-nowrap tabular-nums">{clock(sun[0], sky.placeZone, timeFormat)}</span> to{" "}
              <span className="whitespace-nowrap tabular-nums">{clock(sun[1], sky.placeZone, timeFormat)}</span>
            </>
          ),
          [typeof sun === "string" ? "" : `${dayLength(sun)} of daylight`, skyWhere(sky, timezone, typeof sun !== "string")]
        )}
      {moon && row("moon", <MoonGlyph phase={moon[0]} lit={moon[1]} southern={sky.southern} size="2.5em" />, MOON_PHASES[moon[0]], [`${moon[1]}% lit`, nextMoonWords(sky.moons, today, sky.placeZone)])}
      {holidays.map((h, i) => (
        <li key={`${h.date}-${h.name}`} className={item} data-starts={above && i === 0 ? "" : undefined}>
          <p className={name}>{h.name}</p>
          <p className={detail}>
            <span className="font-semibold text-ink-90 even-figures">{inDays(h.days)}</span> · {h.when}
          </p>
        </li>
      ))}
    </Panel>
  );
}
// What there is of a line's parts, each part kept whole, with a dot between two
// on one line. Each has its dot before it, and what starts a line has it out of
// sight, past the line's start: "50% lit ·" ended one, with the rest under it.
const listed = (parts: string[]) => (
  <span className="block overflow-x-clip">
    <span className="-ml-[0.5em] block">
      {parts.filter(Boolean).map((part, i) => (
        <Fragment key={part}>
          {i > 0 && " "}
          <span className="relative inline-block pl-[0.5em]">
            {i > 0 && <span className="absolute left-0">· </span>}
            {part}
          </span>
        </Fragment>
      ))}
    </span>
  </span>
);

// What's coming up: each with how far off it is, and its date. With
// nothing in it, it's on show only while its calendar is read and for the
// turn after (#904), and says which: `reading` is what's being read ("the
// calendar", "one of the calendars").
export function ComingUpPanel({
  id,
  label,
  items,
  pending = false,
  reading: what = "the calendar",
}: {
  id: string;
  label: string;
  items: ComingUp[];
  pending?: boolean;
  reading?: string;
}) {
  return (
    <Panel id={id} title="Coming up" label={label} columns="12em" pending={pending && items.length === 0}>
      {/* On a phone, the room of two things coming up, each with its date
          under it (#904: the panels under it moved when they came). */}
      {items.length === 0 && (pending ? reading(what, "min-h-[5.75em] wall:min-h-0") : <li className={`${item} leading-snug text-ink-60`}>Nothing after this week</li>)}
      {items.map((c, i) => (
        <li key={i} className={item}>
          <p className="line-clamp-[var(--amb-lines,2)] leading-snug [overflow-wrap:anywhere] text-ink-90">
            {c.label}
            {c.detail && <span className="text-ink-60">, {c.detail}</span>}
          </p>
          <p className={`mt-[0.1em] ${under}`}>
            <span className="font-semibold text-ink-90 even-figures">{inDays(c.days)}</span> · {c.date}
          </p>
        </li>
      ))}
    </Panel>
  );
}

// A to-do list (#1438): what's still to do. Nothing on a wall is for pressing,
// so there are no boxes to tick.
export function TodoPanel({ id, label, title, items }: { id: string; label: string; title: string; items: string[] }) {
  return (
    <Panel id={id} title={title} note={`${items.length} left`} label={label} columns="12em">
      {items.map((text, i) => (
        <li key={i} className={`${item} line-clamp-[var(--amb-lines,2)] leading-snug [overflow-wrap:anywhere] text-ink-90`}>
          {text}
        </li>
      ))}
    </Panel>
  );
}

// A note's inline text. A link is its words alone: nothing on a panel is
// for pressing.
function Inline({ tokens }: { tokens: InlineToken[] }) {
  return tokens.map((t, i) => {
    switch (t.kind) {
      case "text":
        return <Fragment key={i}>{t.text}</Fragment>;
      case "break":
        return <br key={i} />;
      case "code":
        return (
          <code key={i} className="rounded bg-fg/10 px-[0.3em] font-mono text-[0.88em]">
            {t.text}
          </code>
        );
      case "bold":
        return (
          <strong key={i} className="font-semibold text-ink-90">
            <Inline tokens={t.children} />
          </strong>
        );
      case "italic":
        return (
          <em key={i}>
            <Inline tokens={t.children} />
          </em>
        );
      case "link":
        return <Inline key={i} tokens={t.children} />;
    }
  });
}

// A row of a note: its words, kept whole.
const row = "break-inside-avoid leading-snug [overflow-wrap:anywhere] text-ink-80";

// A note's blocks as the rows a panel turns through: a list is a row an
// item, so a long one runs onto the next page between items. Its headings
// come under the card's title, or under the page's where it has none.
function noteRows(blocks: MarkdownBlock[], titled: boolean) {
  const Heading = titled ? "h3" : "h2";
  return blocks.flatMap((block, b) => {
    switch (block.kind) {
      case "heading":
        return [
          // Never the last thing in a column, over nothing (#905: "Laundry"
          // stood at the foot of one, its list at the head of the next).
          <Heading key={b} className={`${row} mb-[0.5em] break-after-avoid text-[1.1em] font-semibold text-ink-90 [-webkit-column-break-after:avoid]`}>
            <Inline tokens={block.children} />
          </Heading>,
        ];
      case "paragraph":
        return [
          <p key={b} className={`${row} mb-[0.6em]`}>
            <Inline tokens={block.children} />
          </p>,
        ];
      case "list":
        return block.items.map((tokens, i) => (
          <p key={`${b}-${i}`} className={`${row} mb-[0.45em] flex gap-[0.6em]`}>
            <span aria-hidden={!block.ordered} className="shrink-0 text-ink-60 even-figures">
              {block.ordered ? `${i + 1}.` : "•"}
            </span>
            <span className="min-w-0">
              <Inline tokens={tokens} />
            </span>
          </p>
        ));
      case "quote":
        return [
          <blockquote key={b} className={`${row} mb-[0.6em] border-l-2 border-[var(--accent-from)] pl-[0.7em] italic`}>
            <Inline tokens={block.children} />
          </blockquote>,
        ];
      case "codeBlock":
        return [
          <pre key={b} className={`${row} mb-[0.6em] overflow-hidden rounded-lg bg-fg/[0.06] p-[0.6em] font-mono text-[0.8em] leading-relaxed whitespace-pre-wrap`}>
            {block.text}
          </pre>,
        ];
      case "rule":
        return [<hr key={b} className="mb-[0.6em] break-inside-avoid border-fg/10" />];
    }
  });
}

// A note, as a card: its title, and its words large.
export function NotePanel({ id, label, title, content }: { id: string; label: string; title: string; content: string }) {
  const blocks = useMemo(() => parseMarkdown(content), [content]);
  return (
    <Panel id={id} title={title || undefined} label={label} columns="18em" list={false}>
      {noteRows(blocks, title !== "")}
    </Panel>
  );
}

// An API card's texts (#1416): a job's last message, a log's last lines. One
// alone is words to read down, as a note is, and runs on to the next page where
// it must. Of several, each is whole on its page: a long one has as many lines
// as there's room for.
const TEXT_LINES = 12;
export function TextsPanel({ id, label, title, items, more = 0 }: { id: string; label: string; title: string; items: AmbientText[]; more?: number }) {
  if (items.length === 1 && more === 0) {
    const [{ text, label: name }] = items;
    return (
      <Panel id={id} title={title} label={label} columns="18em" list={false}>
        {name && <p className={`${row} mb-[0.3em] break-after-avoid font-semibold text-ink-90 [-webkit-column-break-after:avoid]`}>{name}</p>}
        <p className={row}>{text}</p>
      </Panel>
    );
  }
  const lines = "line-clamp-[var(--amb-lines,none)] leading-snug [overflow-wrap:anywhere]";
  return (
    <Panel id={id} title={title} label={label} columns="18em" lines={TEXT_LINES}>
      {items.map((t, i) => (
        <li key={i} className={item}>
          {t.label && <p className={`${lines} font-semibold text-ink-90`}>{t.label}</p>}
          <p className={`${lines} text-ink-80`}>{t.text}</p>
        </li>
      ))}
      {more > 0 && <li className={`${item} leading-snug text-ink-60`}>And {more.toLocaleString("en-US")} more</li>}
    </Panel>
  );
}

const TONE = { warn: "text-status-warning", critical: "text-status-down" } as const;
// A short figure is large; words in its place (a state, a version) less so,
// and the longest (a day and its time) go over two lines (#1233). On a wall
// each stands on the same line whatever its size, 2.5em tall, so the names
// under them are level: "Locked" had its own higher than "Home"'s.
const sizeOf = (value: string) =>
  value.length <= 5 ? "text-[2.5em]" : value.length <= 8 ? "text-[1.8em] wall:min-h-[1.389em]" : "text-[1.25em] wall:min-h-[2em]";

// Integrations, API cards and system stats: each a large number with its
// name, under one heading. The name comes first for a screen reader; the
// number leads the eye. Neither is cut for the other (#892: in a third of
// a tablet they read "20 this …" and "Grabbed or…"). On a wall the name
// stands under its number, every one the same (#905: a short "5%" had its
// name beside it where the rest had theirs under), so a wide panel holds
// several across and a narrow one a few down. On a phone the names run
// down the left and the numbers down the right, each in line with the
// rest (#905: a name started wherever its number ended).
export function NumbersPanel({ id, label, title = NUMBERS_NAME, items }: { id: string; label: string; title?: string; items: AmbientNumber[] }) {
  return (
    <Panel id={id} title={title} label={label} columns="8.5em">
      {items.map((n, i) => (
        <li key={i} className="mb-[0.7em] flex break-inside-avoid items-center gap-x-[0.7em] gap-y-[0.2em] wall:flex-col wall:items-start">
          <p className="min-w-0 flex-1 wall:flex-none">
            <span className="line-clamp-3 text-[0.95em] leading-tight font-semibold [overflow-wrap:anywhere] text-ink-90">{n.name}</span>
            {n.detail && <span className={`line-clamp-[var(--amb-lines,2)] ${n.detailTone ? `${underSize} ${TONE[n.detailTone]}` : under}`}>{n.detail}</span>}
          </p>
          <p
            className={`flex max-w-[65%] min-w-0 shrink-0 flex-wrap items-baseline justify-end gap-x-[0.14em] leading-none tabular-nums wall:order-first wall:max-w-full wall:content-end wall:justify-start ${sizeOf(n.value)} ${n.missing ? "font-normal text-ink-55" : "font-semibold"} ${n.tone ? TONE[n.tone] : ""}`}
          >
            {/* Room for a letter's tail ("Dry") within what's cut. */}
            <span className={`max-w-full ${n.value.length <= 8 ? "-my-[0.14em] truncate py-[0.14em]" : "line-clamp-2 leading-[1.2] [overflow-wrap:anywhere]"}`}>{n.value}</span>
            {/* A space of its own, small as the unit is: without one a
                screen reader said "20this week" (#883). None before a "%",
                which the cards have right by its figure (#1233). */}
            {n.unit && (
              <span className={`text-[max(0.36em,0.8rem)] leading-tight font-medium text-ink-60 ${unitGap(n.unit) ? "" : "-ml-[0.25em]"}`}>
                {unitGap(n.unit)}
                {n.unit}
              </span>
            )}
          </p>
        </li>
      ))}
    </Panel>
  );
}
