"use client";

import SectionTitle from "../SectionTitle";
import { SiteLink } from "../SiteHref";
import CardScroll from "./CardScroll";
import StateWord from "../StateWord";
import { StatusSummary, useActiveIncidents, useBoardStatusStyle, useStatusHealth, useStatuses } from "../StatusProvider";
import { rowStyle, stateOf } from "@/lib/status-style";
import { StateDot, TONE_DOT, UptimeStrip, downDuration } from "../StatusTimeline";
import { useNow } from "../useNow";
import { useUptime } from "../useUptime";
import { useViewerZone } from "../PrefsProvider";
import { daysBetween } from "@/lib/datetime";
import { CANT_CHECK_WORDS, WAITING_WORDS, cardRange, formatSince, isOutage, outagesFirst, uptimeWords, type AppStatus, type CardRangeKey } from "@/lib/status";

type Listed = { id: string; name: string };

// How many apps a list has room for; the rest are on the Status page, and
// what's down is never among them, being first.
export const STATUS_LISTED = 12;

// Apps first checked this close together are checked since the same time.
const TOGETHER_MS = 10 * 60_000;
const UNKNOWN: AppStatus = { up: true, status: null, ms: 0 };
const hasResponse = (s: AppStatus | undefined): s is AppStatus => s !== undefined && s.up && !s.untimed;

// A board's status card (#1227): the header card's status line on a card of
// its own, or a list of the apps with each one's uptime. `apps` are the ones
// it's about, `some` of those the viewer could see where it has a filter.
export default function StatusWidget({
  apps,
  some = false,
  title,
  view,
  range,
  showTitle = true,
}: {
  apps: Listed[];
  some?: boolean;
  title: string;
  view: "summary" | "list";
  range: CardRangeKey;
  showTitle?: boolean;
}) {
  const named = title.trim();
  if (view === "list") return <StatusList apps={apps} title={named || "Status"} range={range} showTitle={showTitle} />;
  const line = <StatusSummary apps={apps} some={some} variant="card" />;
  // The line speaks for itself, so it has a heading only when it's given one.
  if (!named) return line;
  return (
    <section aria-label={showTitle ? undefined : named}>
      {showTitle && <SectionTitle>{named}</SectionTitle>}
      {line}
    </section>
  );
}

function StatusList({ apps, title, range, showTitle }: { apps: Listed[]; title: string; range: CardRangeKey; showTitle: boolean }) {
  const statuses = useStatuses();
  const health = useStatusHealth();
  const incidents = useActiveIncidents();
  // How the boards show a status (#833), as a row can.
  const style = rowStyle(useBoardStatusStyle());
  const { uptime, failed } = useUptime(range);
  const now = useNow(60_000);
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  const listed = outagesFirst(apps, statuses ?? new Map()).slice(0, STATUS_LISTED);
  const more = apps.length - listed.length;
  const history = new Map(uptime?.apps.map((a) => [a.id, a]));
  const { label, ms: windowMs } = cardRange(range);
  // What a row opens, and the foot, is over the card's own window (#1256).
  const over = `?range=${range}`;
  // Since when each has been checked, where that's less than the window
  // (#112: a check five minutes old has 100% of any): the time today, else
  // the date. Where it's the same for every row, as on a new install, the
  // foot says it once.
  const shortOf = (id: string): number | null => {
    const from = history.get(id)?.since ?? null;
    return from !== null && from - (now - windowMs) > windowMs * 0.05 ? from : null;
  };
  const sinceWords = (at: number): string =>
    formatSince(at, timezone, daysBetween(now, at, timezone) === 0 ? "h1" : "d1", zoneTag, timeFormat).replace(/\s/g, "\u00a0");
  const shorts = listed.map((a) => shortOf(a.id)).filter((at) => at !== null);
  const first = Math.min(...shorts);
  // Its check changed in the window, which it counts from (#1196): not when it
  // was first checked, so each such row says so itself.
  const changed = (id: string) => history.get(id)?.changed !== undefined;
  const allSince = !listed.some((a) => changed(a.id)) && listed.length > 1 && shorts.length === listed.length && shorts.every((at) => at - first < TOGETHER_MS || sinceWords(at) === sinceWords(first)) ? sinceWords(first) : null;
  // The rest, past the ones listed: some of them can be down too.
  const moreDown = apps.filter((a) => isOutage(statuses?.get(a.id) ?? UNKNOWN)).length - listed.filter((a) => isOutage(statuses?.get(a.id) ?? UNKNOWN)).length;
  const responses = listed.some((a) => hasResponse(statuses?.get(a.id)));
  return (
    <section aria-label={showTitle ? undefined : title}>
      {showTitle && <SectionTitle>{title}</SectionTitle>}
      <div className="glass-card @container p-6" data-status-list>
        <CardScroll>
          {/* An incident the site has announced, which the line says too (#767):
              here whatever is down, as what's down has its own rows. */}
          {incidents.map((incident, i) => (
            <SiteLink key={i} href="/status" className="accent-focus -mx-2 mb-1 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1 text-sm font-medium text-ink-90 outline-none hover:bg-fg/[0.04] off-phone:not-pointer-coarse:min-h-9">
              <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT.incident}`} />
              <span className="min-w-0">{incident || "Incident in progress"}</span>
            </SiteLink>
          ))}
          {/* Two columns where the card is as wide as a large screen's board. */}
          <ul className="-mt-1.5 grid grid-cols-1 gap-x-12 @5xl:grid-cols-2" data-rows>
            {listed.map((app) => {
              const s = statuses?.get(app.id);
              const h = history.get(app.id);
              const short = shortOf(app.id);
              const state = stateOf(s);
              return (
                <li key={app.id} className="min-w-0">
                  <SiteLink
                    href={`/status/${app.id}${over}`}
                    // On the narrowest card the figures go under the name.
                    className={`accent-focus relative -mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1 outline-none hover:bg-fg/[0.04] off-phone:not-pointer-coarse:min-h-9 @max-[11rem]:flex-wrap @max-[11rem]:gap-y-0 ${style === "bar" ? `pl-4 [--state-bar-at:0.125rem] ${state ? `state-bar state-is-${state}` : ""}` : ""}`}
                  >
                    {style === "dot" && <StateDot status={s} />}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span title={app.name} className="line-clamp-2 text-sm font-medium text-ink-90 [overflow-wrap:anywhere]">
                          {app.name}
                        </span>
                        {style === "pill" && state && <StateWord state={state} />}
                      </span>
                      <Notes pill={style === "pill"} status={s} answered={health.at !== null} now={now} since={allSince || short === null ? null : `${changed(app.id) ? "check changed" : "checked since"} ${sinceWords(short)}`} />
                    </span>
                    {uptime && h ? (
                      <UptimeStrip
                        bars={h.bars}
                        since={h.since}
                        changed={h.changed}
                        from={uptime.from}
                        barMs={uptime.barMs}
                        timeZone={timezone}
                        zoneTag={zoneTag}
                        className="hidden max-w-sm flex-1 @sm:flex"
                      />
                    ) : (
                      <span aria-hidden className="hidden max-w-sm flex-1 @sm:block" />
                    )}
                    {/* The uptime over how fast it last answered, side by side
                        where there's room, each its own column. */}
                    <span className={`flex shrink-0 flex-col items-end tabular-nums @max-[11rem]:w-full @max-[11rem]:flex-row @max-[11rem]:flex-wrap @max-[11rem]:items-baseline @max-[11rem]:gap-x-2 @2xs:flex-row @2xs:items-baseline @2xs:gap-x-1.5 ${style === "dot" ? "@max-[11rem]:pl-5.5" : ""}`}>
                      <span className="text-right text-sm font-semibold text-ink-90 @2xs:min-w-[calc(3.5rem*var(--text-grow))]">
                        {h && h.uptime !== null ? (
                          <>
                            <span className="sr-only">uptime </span>
                            {uptimeWords(h.uptime)}
                          </>
                        ) : uptime || failed ? (
                          <>
                            <span aria-hidden>—</span>
                            <span className="sr-only">{uptime ? "no uptime yet" : "uptime not known"}</span>
                          </>
                        ) : null}
                      </span>
                      <span className="text-right text-xs whitespace-nowrap text-ink-60 @2xs:min-w-[calc(3.625rem*var(--text-grow))]">{hasResponse(s) ? `${s.ms} ms` : null}</span>
                    </span>
                  </SiteLink>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 border-t border-fg/10 pt-3 text-xs text-ink-60">
            <span>
              {health.failing
                ? CANT_CHECK_WORDS
                : failed && !uptime
                  ? "Can’t read the uptime right now"
                  : `Uptime over ${label}${allSince ? ` (checked since ${allSince})` : ""}${responses ? ", last response time" : ""}`}
            </span>
            <SiteLink href={`/status${over}`} className="accent-focus inline-flex min-h-11 items-center rounded-sm underline decoration-fg/25 underline-offset-4 outline-none hover:text-ink-90 hover:decoration-current off-phone:not-pointer-coarse:min-h-0">
              {more > 0 ? `${more} more ${more === 1 ? "app" : "apps"}${moreDown > 0 ? `, ${moreDown} down` : ""}` : "Uptime & outages"}
            </SiteLink>
          </div>
        </CardScroll>
      </div>
    </section>
  );
}

// What a row says under the app's name, when it has more to say than its
// figures: that it isn't simply up, in words, as the dot is only a colour (what
// needs a look, as the Status page has it),
// and since when it's been checked. "Up" is for a screen reader, the dot
// saying it to the rest.
function Notes({
  pill,
  status: s,
  answered,
  now,
  since,
}: {
  // The pill beside the name (#833) has the word, so the line under it says
  // only what more there is.
  pill: boolean;
  status: AppStatus | undefined;
  // The statuses have come: an app with none is waiting for its first check.
  answered: boolean;
  now: number;
  since: string | null;
}) {
  const [words, tone] =
    !s || s.pending
      ? [answered ? WAITING_WORDS : null, ""]
      : isOutage(s)
        ? [s.downSince ? `Down for ${downDuration(s.downSince, now)}` : "Down", "text-status-down"]
        : s.maintenance
          ? ["Under maintenance", "text-status-info"]
          : s.warning
            ? [s.warning, "text-status-warning"]
            : [null, ""];
  const quiet = pill && (words === "Down" || words === "Under maintenance");
  return (
    <>
      {!words && s && <span className="sr-only">up</span>}
      {(words || since) && (
        <span className="block text-xs text-ink-60">
          {words && (
            <span className={quiet ? "sr-only" : tone} title={s?.warning}>
              {tone && words === s?.warning && <span className="sr-only">needs a look, </span>}
              {words}
            </span>
          )}
          {words && since && (quiet ? <span className="sr-only"> · </span> : " · ")}
          {since && (words && !quiet ? since : since[0].toUpperCase() + since.slice(1))}
        </span>
      )}
    </>
  );
}
