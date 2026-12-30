"use client";

import Link from "next/link";
import type { AppItem } from "@/lib/schema";
import { buttonClasses } from "@/lib/buttons";
import type { PushReading } from "@/lib/push";
import { isOutage, outagesFirst, passingOnGateway, type AppStatus } from "@/lib/status";
import { stateOf } from "@/lib/status-style";
import { EmptyState } from "@/components/kit/states";
import { useNow } from "@/components/useNow";
import { PushTimes } from "../apps/PushTimes";
import { StateDot } from "@/components/StatusTimeline";
import { stateDetail, stateWord, type Loaded } from "../apps/appDraft";
import { checkHref, everyText as everyWords, intervalOf, methodLabel, upRule } from "./checksView";

// Every app's check in one table (#589): how it is checked, what counts as
// up, how often, and how it is doing. A check is edited in one place, the
// app's own editor: each row leads to its Monitoring section.
export default function ChecksTable({
  apps,
  statuses,
  loaded,
  pushes = {},
  checksOn,
  siteInterval,
}: {
  apps: AppItem[];
  statuses: Map<string, AppStatus>;
  // Whether the statuses have come (#1074).
  loaded: Loaded;
  // When each push check was last pinged and is next due (#1192).
  pushes?: Record<string, PushReading>;
  checksOn: boolean;
  siteInterval: number;
}) {
  const now = useNow(15_000);
  const checked = apps.filter((a) => a.monitor);
  const down = checked.filter((a) => {
    const s = statuses.get(a.id);
    return s ? isOutage(s) : false;
  }).length;
  // One nothing has checked yet isn't checked (#1479). Until the statuses
  // come there's no telling.
  const waiting = checksOn && loaded === true ? checked.filter((a) => !stateOf(statuses.get(a.id))).length : 0;
  const summary = [
    `${apps.length} ${apps.length === 1 ? "app" : "apps"}`,
    `${checked.length - waiting} checked`,
    waiting > 0 ? `${waiting} waiting for ${waiting === 1 ? "its" : "their"} first check` : null,
    checksOn && down > 0 ? `${down} down` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // What's down is what the table is opened for (#1479): it was wherever its
  // app is in the site's order, as the rest are.
  const rows = checksOn ? outagesFirst(apps, statuses) : apps;

  return (
    <section aria-labelledby="checks-table-title" className="glass-card @container flex flex-col gap-3 p-4 [--surface-lift:0px]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="checks-table-title" className="text-[15px] leading-snug font-semibold text-ink-90">
          Every app&apos;s check
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className="text-xs text-ink-50">{summary}</p>
          {/* A push check needs no tile, so this is where one is looked for
              (#1359): it's an app all the same, opened on how it's checked. */}
          <Link href="/admin/apps?add=check" className={buttonClasses("ghost", "sm")}>
            Add a check
          </Link>
        </div>
      </div>
      {apps.length === 0 ? (
        <EmptyState inset title="No apps yet">
          <p>
            Add one on{" "}
            {/* Straight to the new app's form (#735). */}
            <Link href="/admin/apps?add=1" className="underline underline-offset-2 hover:text-fg">
              Apps
            </Link>
            , and its check appears here.
          </p>
        </EmptyState>
      ) : (
        // Fixed layout: the columns keep their shares of the width, so a long
        // rule wraps in its own instead of squeezing the app's name. It
        // isn't cut short: a certificate watch at its end went unseen (#874).
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <thead>
            <tr className="text-xs text-ink-50">
              <th scope="col" className="px-2 py-1.5 font-medium @[46rem]:w-[26%]">
                App
              </th>
              <th scope="col" className="hidden w-[14%] px-2 py-1.5 font-medium @[46rem]:table-cell">
                Method
              </th>
              <th scope="col" className="hidden px-2 py-1.5 font-medium @[46rem]:table-cell">
                Up when
              </th>
              <th scope="col" className="hidden w-[17%] px-2 py-1.5 font-medium @[46rem]:table-cell">
                Checked
              </th>
              <th scope="col" className="w-36 px-2 py-1.5 text-right font-medium @[46rem]:w-[15%] @[46rem]:text-left">
                Now
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((app) => {
              const status = statuses.get(app.id);
              const every = intervalOf(app, siteInterval);
              const everyText = everyWords(app, every.minutes);
              // Passing on a proxy's 502 or 504 under "Any response" (#667),
              // said beside the rule that lets it.
              const gateway = checksOn && app.monitor && passingOnGateway(app, status) ? `Passing on its proxy's ${status!.status}` : null;
              return (
                <tr key={app.id} data-check={app.id} className="border-t border-fg/10 align-top">
                  <th scope="row" className="px-2 py-2.5 font-medium">
                    <Link href={checkHref(app.id)} className="block underline-offset-2 [overflow-wrap:anywhere] hover:underline">
                      {app.name}
                    </Link>
                    {/* Narrow: the other columns under the name, wrapping
                        rather than cut to a few letters, so two checks of
                        one server read apart (#896). */}
                    <span className="block text-xs font-normal text-ink-50 [overflow-wrap:anywhere] @[46rem]:hidden">
                      {/* A number keeps its unit on its line ("every 5" over
                          "min" read apart). */}
                      {app.monitor ? `${methodLabel(app)} · ${upRule(app)} · ${everyText.toLowerCase().replace(/(\d) /g, "$1\u00a0")}${every.own ? "" : " (site)"}` : "Not checked"}
                    </span>
                    {gateway && <span className="block text-xs font-normal text-status-warning @[46rem]:hidden">{gateway}</span>}
                  </th>
                  {app.monitor ? (
                    <>
                      <td className="hidden px-2 py-2.5 whitespace-nowrap text-ink-80 @[46rem]:table-cell">{methodLabel(app)}</td>
                      <td className="hidden px-2 py-2.5 text-ink-80 @[46rem]:table-cell">
                        <span className="block [overflow-wrap:anywhere]">{upRule(app)}</span>
                        {gateway && <span className="block text-xs text-status-warning">{gateway}</span>}
                      </td>
                      <td className="hidden px-2 py-2.5 text-ink-80 @[46rem]:table-cell">
                        {everyText}
                        {!every.own && <span className="text-ink-50"> (site)</span>}
                      </td>
                    </>
                  ) : (
                    <td colSpan={3} className="hidden px-2 py-2.5 text-ink-50 @[46rem]:table-cell">
                      Not checked: no status on the boards, no row on the status page, no alerts.
                    </td>
                  )}
                  {/* The detail ("HTTP 200 · 103 ms", or why it's down) wraps
                      under the word rather than running past the column
                      (#748), on a phone too, where a down row said only
                      "Down" (#896). */}
                  <td className="px-2 py-2.5 text-right @[46rem]:text-left">
                    {!app.monitor ? (
                      <span className="text-ink-50">Off</span>
                    ) : !checksOn ? (
                      <span className="text-ink-50">Checks are off</span>
                    ) : (
                      <span className="flex flex-col items-end gap-0.5 @[46rem]:items-start">
                        <span className="flex items-start gap-2">
                          {/* On the word's first line when it wraps. */}
                          <span className="flex h-5 items-center">
                            <StateDot status={status} />
                          </span>
                          {stateWord(status, loaded)}
                        </span>
                        {stateDetail(status) && (
                          <span className="text-xs text-ink-50 [overflow-wrap:anywhere] @[46rem]:pl-[1.125rem]">{stateDetail(status)}</span>
                        )}
                        {/* Under why it's down, as its editor has it. */}
                        {pushes[app.id] && <PushTimes reading={pushes[app.id]} now={now} className="flex-col @[46rem]:pl-[1.125rem]" />}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {apps.length > 0 && (
        <p className="text-xs text-ink-50">
          Press an app to change how it is checked.
          {/* Only with one marked (site) in the table (#1098), and while the
              site's interval is on the page: with checks off it isn't, so it
              has nothing above to follow (#967). */}
          {checksOn && checked.some((a) => !intervalOf(a, siteInterval).own) && " An interval marked (site) follows the one above."}
        </p>
      )}
    </section>
  );
}
