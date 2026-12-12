"use client";

import { Fragment, useMemo } from "react";
import { Panel } from "./turns";
import { NUMBERS_NAME, ageOf, inDays, type AmbientHeadline, type AmbientNumber, type ComingUp } from "@/lib/ambient";
import { parseMarkdown, type InlineToken, type MarkdownBlock } from "@/lib/markdown";

// The ambient view's panels (#847): each of the board's other widgets in a
// form to read from across a room. Nothing here is for pressing (the
// favorites are), so a tap anywhere holds what's on show. A panel's list
// turns its own pages when it holds more than fits, and its text is sized
// to what it holds, so every size here is in ems of that (./turns).

// An item of a panel's list: kept whole, with room under it.
const item = "mb-[0.6em] break-inside-avoid";
// What's said under an item, smaller: where it's from, how old, how far off.
const under = "text-[max(0.76em,0.8rem)] leading-snug text-ink-60";
// A panel whose source hasn't answered yet says so in its place (#892), so
// nothing moves when it does. On a wall its box is the stage's to give; on
// a phone, where a panel is as tall as its list, `room` keeps what the
// list will likely take.
const reading = (what: string, room = "") => <li className={`${item} leading-snug text-ink-60 ${room}`}>Reading {what}…</li>;

// A feed's headlines, large, with where each is from and how old it is. A
// single feed's say where too (#883): the heading is the card's own title,
// which needn't be the feed's name. A headline runs to three lines, and to
// fewer in a box too short for three (--amb-lines, ./turns).
export function NewsPanel({
  id,
  label,
  title,
  items,
  now,
  pending = false,
}: {
  id: string;
  label: string;
  title: string;
  items: AmbientHeadline[];
  now: number;
  pending?: boolean;
}) {
  return (
    <Panel id={id} title={title} label={label} columns="18em" pending={pending && items.length === 0}>
      {pending && items.length === 0 && reading("the news")}
      {items.map((headline, i) => (
        <li key={i} className={item}>
          <p className="line-clamp-[var(--amb-lines,3)] text-[1.04em] leading-snug font-semibold [overflow-wrap:anywhere] text-ink-90">{headline.title}</p>
          <p className={`mt-[0.1em] truncate ${under}`}>{[headline.source, ageOf(headline.at, now)].filter(Boolean).join(" · ")}</p>
        </li>
      ))}
    </Panel>
  );
}

// What's coming up: each with how far off it is, and its date. With
// nothing in it, it's on show only while its calendar is read and for the
// turn after (#904), and says which.
export function ComingUpPanel({ id, label, items, pending = false }: { id: string; label: string; items: ComingUp[]; pending?: boolean }) {
  return (
    <Panel id={id} title="Coming up" label={label} columns="12em" pending={pending && items.length === 0}>
      {/* On a phone, the room of two things coming up, each with its date
          under it (#904: the panels under it moved when they came). */}
      {items.length === 0 && (pending ? reading("the calendar", "min-h-[5.75em] wall:min-h-0") : <li className={`${item} leading-snug text-ink-60`}>Nothing after this week</li>)}
      {items.map((c, i) => (
        <li key={i} className={item}>
          <p className="line-clamp-[var(--amb-lines,2)] leading-snug [overflow-wrap:anywhere] text-ink-90">{c.label}</p>
          <p className={`mt-[0.1em] ${under}`}>
            <span className="font-semibold text-ink-90 tabular-nums">{inDays(c.days)}</span> · {c.date}
          </p>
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
            <span aria-hidden={!block.ordered} className="shrink-0 text-ink-60 tabular-nums">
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

const TONE = { warn: "text-status-warning", critical: "text-status-down" } as const;
// A short figure is large; words in its place (a state, a version) less so.
const sizeOf = (value: string) => (value.length <= 5 ? "text-[2.5em]" : value.length <= 9 ? "text-[1.8em]" : "text-[1.25em]");

// Integrations, API cards and system stats: each a large number with its
// name, under one heading. The name comes first for a screen reader; the
// number leads the eye. Neither is cut for the other (#892: in a third of
// a tablet they read "20 this …" and "Grabbed or…"). On a wall the name
// stands under its number, every one the same (#905: a short "5 %" had its
// name beside it where the rest had theirs under), so a wide panel holds
// several across and a narrow one a few down. On a phone the names run
// down the left and the numbers down the right, each in line with the
// rest (#905: a name started wherever its number ended).
export function NumbersPanel({ id, label, items }: { id: string; label: string; items: AmbientNumber[] }) {
  return (
    <Panel id={id} title={NUMBERS_NAME} label={label} columns="8.5em">
      {items.map((n, i) => (
        <li key={i} className="mb-[0.7em] flex break-inside-avoid items-center gap-x-[0.7em] gap-y-[0.2em] wall:flex-col wall:items-start">
          <p className="min-w-0 flex-1 wall:flex-none">
            <span className="line-clamp-2 text-[0.95em] leading-tight font-semibold [overflow-wrap:anywhere] text-ink-90">{n.name}</span>
            {n.detail && <span className={`line-clamp-[var(--amb-lines,2)] ${under}`}>{n.detail}</span>}
          </p>
          <p
            className={`flex max-w-[65%] min-w-0 shrink-0 flex-wrap items-baseline justify-end gap-x-[0.14em] leading-none font-semibold tabular-nums wall:order-first wall:max-w-full wall:justify-start ${sizeOf(n.value)} ${n.tone ? TONE[n.tone] : ""}`}
          >
            <span className="max-w-full truncate">{n.value}</span>
            {/* A space of its own, small as the unit is: without one a
                screen reader said "20this week" (#883). */}
            {n.unit && (
              <span className="text-[max(0.36em,0.8rem)] leading-tight font-medium text-ink-60">
                {" "}
                {n.unit}
              </span>
            )}
          </p>
        </li>
      ))}
    </Panel>
  );
}
