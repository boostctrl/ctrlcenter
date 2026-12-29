"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import CardScroll from "./CardScroll";
import SectionTitle from "../SectionTitle";
import { SiteLink } from "../SiteHref";
import { useActiveIncidents, useBoardStatusStyle, useStatusHealth, useStatuses } from "../StatusProvider";
import { STATE_DOT, TONE_DOT, downDuration } from "../StatusTimeline";
import { useNow } from "../useNow";
import { ADMIN_HOME, PROBLEMS_HREF } from "@/lib/admin-nav";
import { CANT_CHECK_WORDS, CHECKING_WORDS, WAITING_WORDS, isOutage, type AppStatus } from "@/lib/status";
import { pastWord, rowStyle } from "@/lib/status-style";
import { WIDGET_LABELS } from "@/lib/layout";
import { ATTENTION_LISTED, type AttentionIntegrations, type AttentionLine } from "@/lib/widgets/attention-shape";

type Line = AttentionLine & { app?: true };

// A Needs a look card (#1230): one line for each app or integration that's
// down, can't be reached or is worth a look, the worst first, or one saying
// nothing is.
// `integrations` are built on the server, of what this viewer may see
// (lib/widgets/attention.ts); the apps are theirs too, and how they are comes
// with the checks the whole page shares.
export default function AttentionWidget({
  title,
  admin,
  apps,
  integrations,
}: {
  title: string;
  admin: boolean;
  apps: readonly { id: string; name: string }[];
  integrations: AttentionIntegrations;
}) {
  const statuses = useStatuses();
  const health = useStatusHealth();
  const incidents = useActiveIncidents();
  const now = useNow(60_000);
  const bar = rowStyle(useBoardStatusStyle()) === "bar";

  const known = apps.flatMap((a) => {
    const s = statuses?.get(a.id);
    return s && !s.pending ? [{ ...a, s }] : [];
  });
  const appLine = (id: string, name: string, level: Line["level"], says: string): Line => ({ app: true, level, name, says, href: `/status/${encodeURIComponent(id)}` });
  const of = (level: Line["level"], pressing = false) => integrations.lines.filter((l) => l.level === level && (l.pressing ?? false) === pressing);
  const lines: Line[] = [
    ...of("down", true),
    ...known.filter(({ s }) => isOutage(s)).map(({ id, name, s }) => appLine(id, name, "down", downWords(s, now))),
    ...of("down"),
    ...of("stale"),
    // One the admin announced, as the status cards say it (#767).
    ...(apps.length > 0 ? incidents : []).map((said): Line => ({ app: true, level: "warn", name: said || "Incident in progress", says: said ? "Incident in progress" : "", href: "/status" })),
    ...known.flatMap(({ id, name, s }) => (s.up && s.warning ? [appLine(id, name, "warn", s.warning)] : [])),
    ...of("warn"),
  ];
  const listed = lines.slice(0, ATTENTION_LISTED);
  const rest = lines.slice(ATTENTION_LISTED);
  const more = rest.length + integrations.beyond;

  // What isn't known yet, or any more: never "all fine".
  const asked = apps.length === 0 || health.at !== null || health.failing;
  const unsure = health.failing && apps.length > 0 ? CANT_CHECK_WORDS : !asked || integrations.waiting ? CHECKING_WORDS : null;
  const first = apps.length - known.length;
  const waits = unsure || first === 0 ? null : apps.length === 1 ? WAITING_WORDS : `${first} ${first === 1 ? "app is" : "apps are"} waiting for ${first === 1 ? "its" : "their"} first check`;
  // An app or an integration it can say is fine.
  const fine = known.length + integrations.of > 0;
  const planned = known.filter(({ s }) => s.maintenance).length;
  const watched = [
    known.length > 0 && count(known.length, "app"),
    integrations.of > 0 && count(integrations.of, "integration"),
    planned > 0 && `${planned} under maintenance`,
  ].filter(Boolean);

  // Everything past the list is on one page, or for the admin on the
  // Overview, which has both kinds.
  const restApps = rest.filter((l) => l.app).length;
  const all = restApps === more ? "/status" : !admin ? null : restApps > 0 ? ADMIN_HOME : PROBLEMS_HREF;
  const notes = lines.length > 0 ? (unsure ?? waits) : unsure ? null : fine ? waits : null;

  return (
    <section>
      <SectionTitle>{title.trim() || WIDGET_LABELS.attention}</SectionTitle>
      <div className="glass-card @container p-6">
        <CardScroll>
          {listed.length > 0 ? (
            <ul className={`-my-1.5 grid grid-cols-1 gap-x-12 ${listed.length > 1 ? "@5xl:grid-cols-2" : ""}`} data-rows>
              {listed.map((l, i) => (
                <li key={`${i}-${l.name}`} className="min-w-0">
                  <Row line={l} bar={bar} />
                </li>
              ))}
            </ul>
          ) : unsure || !fine ? (
            <Said dot={TONE_DOT.checking}>{unsure ?? waits}</Said>
          ) : (
            <Said dot={STATE_DOT.up}>
              Nothing needs a look
              <span className="font-normal text-ink-60"> · {watched.join(", ")}</span>
            </Said>
          )}
          {(more > 0 || notes) && (
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 border-t border-fg/10 pt-3 text-xs text-ink-60">
              {notes && <span>{notes}</span>}
              {more > 0 &&
                (all ? (
                  <SiteLink href={all} className="accent-focus inline-flex min-h-11 items-center rounded-sm underline decoration-fg/25 underline-offset-4 outline-none hover:text-ink-90 hover:decoration-current off-phone:not-pointer-coarse:min-h-0">
                    +{more} more
                  </SiteLink>
                ) : (
                  <span>+{more} more</span>
                ))}
            </div>
          )}
        </CardScroll>
      </div>
    </section>
  );
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

// "Down for 1h 12m · HTTP 502" for an admin, "Down for 1h 12m · Not
// responding" for anyone else, whose answer comes in words (forHousehold).
function downWords(s: AppStatus, now: number): string {
  const why = s.answer !== undefined ? pastWord(s.answer) : (s.reason ?? (s.status !== null ? `HTTP ${s.status}` : null));
  return [s.downSince ? `Down for ${downDuration(s.downSince, now)}` : "Down", why].filter(Boolean).join(" · ");
}

function Said({ dot, children }: { dot: string; children: ReactNode }) {
  return (
    <p className="flex items-start gap-3 text-sm font-medium text-ink-90">
      <span aria-hidden className={`mt-[0.3125rem] h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

// How bad is the mark's to say, as in the Integrations deck's list: eight lines
// of red words shouted over the board.
const MARK: Record<Line["level"], { dot: string; bar: string; words: string }> = {
  down: { dot: STATE_DOT.down, bar: "state-is-down", words: "Needs fixing: " },
  stale: { dot: STATE_DOT.warning, bar: "state-is-warning", words: "Needs a look: " },
  warn: { dot: STATE_DOT.warning, bar: "state-is-warning", words: "Needs a look: " },
};

// A line, a link where there's a page of it for them. The name over what's
// wrong, or beside it where the card has room for both.
function Row({ line: { app, level, name, says, more, href }, bar }: { line: Line; bar: boolean }) {
  const mark = MARK[level];
  const look = `relative -mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1 off-phone:not-pointer-coarse:min-h-9 ${bar ? `state-bar pl-4 [--state-bar-at:0.125rem] ${mark.bar}` : ""}`;
  const body = (
    <>
      {!bar && <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${mark.dot}`} />}
      <span className="min-w-0 flex-1 @xl:grid @xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @xl:items-center @xl:gap-x-4">
        <span title={name} className="line-clamp-2 text-sm font-medium text-ink-90 [overflow-wrap:anywhere]">
          <span className="sr-only">{mark.words}</span>
          {name}
        </span>
        {says && (
          // How much more there is stays whole where the words are cut.
          <span className="flex flex-wrap gap-x-1.5 text-xs text-ink-70">
            <span title={says} className="line-clamp-2 [overflow-wrap:anywhere]">
              <span className="sr-only">, </span>
              {says}
            </span>
            {more && (
              <span className="text-ink-60">
                <span className="sr-only">, </span>+{more} more
              </span>
            )}
          </span>
        )}
      </span>
    </>
  );
  if (!href) return <div className={look}>{body}</div>;
  const link = `${look} accent-focus outline-none hover:bg-fg/[0.04]`;
  // An integration's page is the admin's own, never one under View as.
  return app ? (
    <SiteLink href={href} className={link}>
      {body}
    </SiteLink>
  ) : (
    <Link href={href} className={link}>
      {body}
    </Link>
  );
}
