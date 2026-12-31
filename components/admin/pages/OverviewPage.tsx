"use client";

import SetupSkipped from "../SetupSkipped";
import type { AppVersion } from "@/lib/version";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { bugReportHref } from "@/lib/docs-site";
import type { AttentionItem, Overview, OverviewLevel, OverviewStat } from "@/lib/admin-overview";
import type { SecurityEvent } from "@/lib/security-events";
import { useNow } from "@/components/useNow";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { withZone } from "@/lib/datetime";
import { announcementWindowLabel } from "@/lib/status-announcements";
import { useMounted } from "@/components/monitor/kit/time";
import { sinceLabel } from "@/components/monitor/state";
import { LiveDot } from "@/components/monitor/kit/states";
import { relativeTime } from "../../StatusTimeline";
import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import { describeEvent } from "../SecurityActivity";
import { useShowAll } from "../useShowAll";

// The Overview (#591): where the admin opens. What needs attention across
// the site, worst first, each with a link to where it is fixed; how the four
// areas stand; the latest security activity; and what is coming up. The
// content is the frame's own reading (AdminContext), so the page and the
// counts in the sidebar never disagree, re-read every minute.

const DOT: Record<OverviewLevel | "ok" | "off", string> = {
  ok: "bg-status-up",
  bad: "bg-status-down",
  warn: "bg-status-warning-mark",
  info: "bg-status-info",
  off: "bg-fg/25",
};
// What a dot's colour says, for a screen reader.
const LEVEL: Record<OverviewLevel, string> = {
  bad: "Needs fixing",
  warn: "Worth a look",
  info: "For your information",
};

// A reading older than this has missed two refreshes: the dot says so.
const STALE_MS = 3 * 60_000;

function Dot({ level, className = "" }: { level: keyof typeof DOT; className?: string }) {
  return <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[level]} ${className}`} />;
}

function Stat({ stat }: { stat: OverviewStat }) {
  return (
    <Link href={stat.href} data-stat={stat.id} className="glass-card flex min-w-0 flex-col gap-1 px-[18px] py-4">
      <span className="text-[11px] font-semibold tracking-wider text-ink-50 section-label">{stat.label}</span>
      {/* Words with figures in them ("6 of 7 healthy", "3 accounts"), so
          in the text's font, not the theme's font for numbers (#824). */}
      <span className="even-figures text-2xl font-bold tracking-tight text-ink-90">{stat.value}</span>
      <span className="flex items-start gap-2 text-[13px] text-ink-60">
        <Dot level={stat.level} className="mt-[5px] h-2 w-2" />
        <span className="min-w-0 break-words">{stat.detail}</span>
      </span>
    </Link>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="glass-card flex min-w-0 flex-col px-2 pt-1.5 pb-2 [--surface-lift:0px]">
      <div className="flex items-center justify-between gap-3 px-3 pt-3 pb-2">
        <h2 className="text-[15px] leading-snug font-semibold text-ink-90">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const asideLink = "text-[13px] font-medium text-ink-60 underline-offset-2 hover:text-ink-90 hover:underline";

// Of an item's names (#1459), how many are there before a press for the rest.
const NAMES_SHOWN = 5;

// One thing that needs attention. A fold (#603) stands for several of one
// kind, named in its detail, and opens them in place under itself.
function AttentionRow({ item: a, nested = false }: { item: AttentionItem; nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const { all, toggle, listRef, buttonRef } = useShowAll(NAMES_SHOWN);
  const listId = `attention-${a.id.replace(/[^a-z0-9-]/gi, "-")}`;
  // One more than that is shown too: a press for one name saves nothing.
  const cut = (a.names?.length ?? 0) > NAMES_SHOWN + 1;
  return (
    <li data-attention={a.id} className={`border-t border-fg/10 ${nested ? "pl-6" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3 py-3">
        <Dot level={a.level} />
        <div className="min-w-0 flex-[1_1_18rem]">
          <p className="font-semibold text-ink-90">
            {/* Said once: "Sonarr is worth a look" says it already (#936). */}
            {!a.title.toLowerCase().includes(LEVEL[a.level].toLowerCase()) && <span className="sr-only">{LEVEL[a.level]}: </span>}
            {a.title}
          </p>
          <p className="text-[13px] break-words text-ink-50">{a.detail}</p>
          {a.names && (
            <ul ref={listRef} id={listId} className="mt-1 list-disc pl-4 text-[13px] [overflow-wrap:anywhere] text-ink-70">
              {(all || !cut ? a.names : a.names.slice(0, NAMES_SHOWN)).map((name, i) => (
                <li key={i} tabIndex={i === NAMES_SHOWN ? -1 : undefined} className="accent-focus rounded-sm px-1 outline-none">
                  {name}
                </li>
              ))}
            </ul>
          )}
        </div>
        {/* Where it is, as plain words: a pill here read as one more button
            beside the real ones (#787). */}
        <span className="text-xs whitespace-nowrap text-ink-50">{a.where}</span>
        {a.folded && (
          <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} className={buttonClasses("ghost", "sm")}>
            {open ? "Hide them" : "Show them"}
          </button>
        )}
        {cut && (
          <button ref={buttonRef} type="button" aria-expanded={all} aria-controls={listId} onClick={toggle} className={buttonClasses("ghost", "sm")}>
            {all ? "Show fewer" : `Show all ${a.names!.length}`}
          </button>
        )}
        {a.more && (
          <Link href={a.more.href} className={buttonClasses("ghost", "sm")}>
            {a.more.label}
            <span className="sr-only">: {a.title}</span>
          </Link>
        )}
        <Link href={a.href} className={buttonClasses("ghost", "sm")}>
          {a.action}
          <span className="sr-only">: {a.title}</span>
        </Link>
      </div>
      {a.folded && open && (
        <ul id={listId} aria-label={a.title} className="flex flex-col">
          {a.folded.map((f) => (
            <AttentionRow key={f.id} item={f} nested />
          ))}
        </ul>
      )}
    </li>
  );
}

// Which build is running (#815), the way a bug report asks for it: a
// release's version, or the nightly's tag and commit and the release it
// follows.
function versionOf({ version, build }: AppVersion): string {
  if (!build) return version;
  return `${build.tag}${build.commit ? ` (${build.commit})` : ""}, after ${version}`;
}

// The version at the page's foot, with a Copy and the bug report form beside
// it (#915): on a phone it was at the end of a long page, with nothing to do
// with it but select it by hand.
function VersionLine({ version }: { version: AppVersion }) {
  const line = `CtrlCenter ${versionOf(version)}`;
  const [said, setSaid] = useState<string | null>(null);
  // A moment's word, cleared again, so a second Copy is said again too.
  const clear = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(clear.current), []);
  const text = useRef<HTMLParagraphElement>(null);
  const copy = async () => {
    clearTimeout(clear.current);
    setSaid(null);
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(line);
      setSaid("Copied");
    } catch {
      // A browser gives a page reached over plain http no clipboard, as
      // many homes reach it: the version is selected for Ctrl+C instead.
      const range = document.createRange();
      const selection = window.getSelection();
      if (text.current && selection) {
        range.selectNodeContents(text.current);
        selection.removeAllRanges();
        selection.addRange(range);
        setSaid("Selected: copy it with Ctrl+C or ⌘C, or from the menu");
      } else setSaid("Couldn't copy it: select it instead");
    }
    clear.current = setTimeout(() => setSaid(null), 4000);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-50">
      <p ref={text} data-version className="select-all">
        {line}
      </p>
      <button type="button" aria-label="Copy the version" onClick={() => void copy()} className={buttonClasses("ghost", "sm")}>
        Copy
      </button>
      {/* Beside Copy, whose word it is, not after the link. Always in the
          accessibility tree, so its word is announced; out of sight while
          empty, so it leaves no gap. */}
      <span role="status" className="text-ink-60 empty:sr-only">
        {said}
      </span>
      <a
        href={bugReportHref(versionOf(version))}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center font-medium text-ink-60 underline underline-offset-2 hover:text-ink-90 md:min-h-0"
      >
        Report a bug<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

export default function OverviewPage({
  initial,
  events,
  version,
}: {
  initial: Overview;
  events: SecurityEvent[];
  version: AppVersion;
}) {
  const { overview: shared } = useAdmin();
  // The page's own reading is fresh on arrival; the frame's takes over as it
  // refreshes.
  const overview = shared && shared.checkedAt >= initial.checkedAt ? shared : initial;
  const mounted = useMounted();
  const clock = useNow(5_000);
  const now = Math.max(clock, overview.checkedAt);
  const { attention, upcoming, stats } = overview;
  // A window's times in the admin's own zone, named where it isn't the
  // site's (#747); the server's words are the site's.
  const { timezone, zoneTag, timeFormat } = useLocalePrefs();
  const whenOf = (u: (typeof upcoming)[number]) =>
    (u.window && withZone(announcementWindowLabel(u.window, u.window.state, timezone, timeFormat), zoneTag)) || u.when;
  // Every item, the folded ones included (#603).
  const items = attention.reduce((n, a) => n + (a.folded?.length ?? 1), 0);

  return (
    <AdminPageFrame
      page="overview"
      aside={
        // After mount: the server's clock and the browser's needn't agree on
        // how many seconds ago it was.
        mounted && (
          <span className="page-control inline-flex shrink-0 items-center gap-2 rounded-full border border-fg/10 bg-fg/5 px-3 py-1 text-xs whitespace-nowrap">
            <LiveDot state={now - overview.checkedAt > STALE_MS ? "stale" : "live"} />
            <span className="text-ink-50">
              <span className="font-medium text-ink-80">Live</span> · checked {sinceLabel(now - overview.checkedAt)}
            </span>
          </span>
        )
      }
    >
      <SetupSkipped />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,calc(9.375rem*var(--text-grow))),1fr))] gap-3.5">
        {stats.map((s) => (
          <Stat key={s.id} stat={s} />
        ))}
      </div>

      <Panel
        title="Needs attention"
        aside={
          items > 0 && <span className="text-[13px] text-ink-50">{items === 1 ? "1 item" : `${items} items`}</span>
        }
      >
        {attention.length === 0 ? (
          <div data-all-clear className="flex items-center gap-3.5 border-t border-fg/10 px-3 py-4">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-up/15 text-status-up">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </span>
            <div>
              <p className="font-semibold text-ink-90">All clear</p>
              <p className="text-[13px] text-ink-50">Nothing needs you right now.</p>
            </div>
          </div>
        ) : (
          <ul className="flex flex-col">
            {attention.map((a) => (
              <AttentionRow key={a.id} item={a} />
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] items-start gap-3.5">
        <Panel
          title="Recent activity"
          aside={
            <Link href="/admin/security" className={asideLink}>
              All activity
            </Link>
          }
        >
          {events.length === 0 ? (
            <p className="border-t border-fg/10 px-3 py-3 text-[13px] text-ink-50">Nothing yet. Sign-ins and security changes will show here.</p>
          ) : (
            <ul className="flex flex-col">
              {events.map((e, i) => (
                <li key={`${e.at}-${i}`} className="flex items-baseline gap-3 border-t border-fg/10 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words text-ink-90">{describeEvent(e)}</p>
                    <p className="text-[13px] text-ink-50">
                      {e.account && !e.manyAccounts ? `${e.account} · ` : ""}
                      {e.ip ?? "Unknown address"}
                    </p>
                  </div>
                  {mounted && (
                    <time dateTime={new Date(e.at).toISOString()} className="shrink-0 text-xs whitespace-nowrap text-ink-50">
                      {relativeTime(e.at, now)}
                    </time>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Coming up"
          aside={
            <Link href="/admin/announcements" className={asideLink}>
              Announcements
            </Link>
          }
        >
          {upcoming.length === 0 ? (
            <p className="border-t border-fg/10 px-3 py-3 text-[13px] text-ink-50">
              Nothing scheduled. Maintenance windows and certificates near their end will show here.
            </p>
          ) : (
            <ul className="flex flex-col">
              {upcoming.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-fg/10 px-3 py-2.5">
                  <Dot level={u.level} />
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <p className="text-sm font-medium break-words text-ink-90">{u.what}</p>
                    <p className="text-[13px] break-words text-ink-50">{u.detail}</p>
                  </div>
                  <span className="rounded-full border border-fg/10 bg-fg/5 px-2.5 py-0.5 text-xs text-ink-60">{whenOf(u)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <VersionLine version={version} />
    </AdminPageFrame>
  );
}
