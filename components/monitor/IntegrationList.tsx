"use client";

// An integration's card as a list (#1232): the first rows of its page, in the
// pages' own kit, under a heading the board can hide. What the rows say, and
// to whom, is lists.ts's; the server builds them.
import Link from "next/link";
import CardScroll from "@/components/widgets/CardScroll";
import SectionTitle, { useHeadingShown } from "@/components/SectionTitle";
import { useAppLink } from "@/components/useAppLink";
import { useMinute } from "@/components/useMinute";
import { useViewerZone } from "@/components/PrefsProvider";
import { dayKeyAt } from "@/lib/calendar";
import type { ListContent, ListRow } from "./lists";
import { DateBadge, EmptyRow, Glyph, GlyphBubble, List, Pill, Row, TONE_TEXT, UsageBar, clock, dayName } from "./kit";

export default function IntegrationList({ label, list, href, newTab = false, now: drawnAt }: { label: string; list: ListContent; href?: string; newTab?: boolean; now: number }) {
  const appLink = useAppLink();
  const now = useMinute(drawnAt);
  const { of, rows, notice, empty, foot } = list;
  const titled = useHeadingShown();
  // Where its tile leads: its page, or a lighter one's service itself.
  const name = newTab ? `Open ${label}${appLink.target ? " (opens in a new tab)" : ""}` : `Details of ${label}`;
  const open = href && (
    <Link
      href={href}
      {...(newTab ? appLink : {})}
      aria-label={name}
      className="group-hover/list:text-ink-80 inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:min-w-11 on-phone:justify-end on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
    >
      {newTab ? "Open" : "Details"}
    </Link>
  );
  return (
    <section aria-label={label} className="group/list">
      <SectionTitle action={open}>
        {label}
        {/* What it's a list of: the name alone didn't say (#1487). */}
        {of && (
          <>
            {" "}
            <span className="font-normal tracking-normal normal-case text-ink-50">· {of}</span>
          </>
        )}
      </SectionTitle>
      <div className="glass-card @container [--scroll-pad:0px] [--surface-lift:0px]">
        <CardScroll className="relative">
          {/* All of it leads there, as all of its tile does (#1487), under the
              rows that lead somewhere of their own. For a pointer: the keyboard
              has the heading's, or this where the heading's hidden. */}
          {href && <Link href={href} {...(newTab ? appLink : {})} {...(titled ? { "aria-hidden": true, tabIndex: -1 } : { "aria-label": name })} className="absolute inset-0 focus-visible:-outline-offset-2" />}
          {notice && (
            <p className={`flex items-start gap-3 px-5 py-3 text-sm text-ink-80 ${rows.length > 0 || empty ? "border-b border-fg/[0.07]" : ""}`}>
              {/* As wide as a row's marker, so its words start where theirs do. */}
              <span className={`flex h-5 w-9 shrink-0 items-center justify-center ${TONE_TEXT[notice.tone]}`}>
                <Glyph name={notice.tone === "down" ? "error" : "alert"} />
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{notice.text}</span>
            </p>
          )}
          {rows.length > 0 ? (
            <List columns>
              {rows.map((r) => (
                <Item key={r.key} row={r} now={now} />
              ))}
            </List>
          ) : (
            empty && <EmptyRow>{empty}</EmptyRow>
          )}
          {foot && <p className="border-t border-fg/[0.07] px-5 py-3 text-xs text-ink-60">{foot}</p>}
        </CardScroll>
      </div>
    </section>
  );
}

function Item({ row: r, now }: { row: ListRow; now: number }) {
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  // A film is out on a day, the service's own, whatever the hour here: a day
  // from today's here, though, or an evening's "Tomorrow" read "Today".
  const zone = r.whole ? "UTC" : timezone;
  const when = r.at == null ? null : r.whole ? dayName(r.at, Date.parse(dayKeyAt(now, timezone)), zone) : `${dayName(r.at, now, zone)} · ${clock(r.at, timezone, zoneTag, timeFormat)}`;
  const trailing = (r.pill || r.end || when) && (
    <>
      {r.pill && <Pill tone={r.pill.tone}>{r.pill.label}</Pill>}
      {r.end && <span>{r.end}</span>}
      {when && <span>{when}</span>}
    </>
  );
  const bars = r.bars ?? [];
  return (
    <Row
      leading={r.lead === "day" ? <DateBadge at={r.at ?? null} zone={zone} /> : <GlyphBubble name={r.lead.glyph} tone={r.lead.tone} />}
      href={r.href}
      cover
      wrap
      primary={<span className="line-clamp-3">{r.title}</span>}
      secondary={r.facts.join(" · ")}
      trailing={trailing || undefined}
      below={
        bars.length > 0 ? (
          <div className={`grid gap-3 text-[11px] text-ink-50 ${bars.length > 1 ? "grid-cols-2" : ""}`}>
            {bars.map((b, i) => (
              <span key={i} className="flex flex-col gap-1">
                {b.label && <span>{b.label}</span>}
                <UsageBar ratio={b.ratio} tone={b.tone} className="h-1" />
              </span>
            ))}
          </div>
        ) : undefined
      }
    />
  );
}
