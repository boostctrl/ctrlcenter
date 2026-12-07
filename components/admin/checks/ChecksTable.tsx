"use client";

import Link from "next/link";
import type { AppItem } from "@/lib/schema";
import { isOutage, passingOnGateway, type AppStatus } from "@/lib/status";
import { StateDot } from "@/components/StatusTimeline";
import { stateDetail, stateWord } from "../apps/appDraft";
import { checkHref, intervalOf, methodLabel, upRule } from "./checksView";

// Every app's check in one table (#589): how it is checked, what counts as
// up, how often, and how it is doing. A check is edited in one place, the
// app's own editor: each row leads to its Monitoring section.
export default function ChecksTable({
  apps,
  statuses,
  checksOn,
  siteInterval,
}: {
  apps: AppItem[];
  statuses: Map<string, AppStatus>;
  checksOn: boolean;
  siteInterval: number;
}) {
  const checked = apps.filter((a) => a.monitor);
  const down = checked.filter((a) => {
    const s = statuses.get(a.id);
    return s ? isOutage(s) : false;
  }).length;
  const summary = [
    `${apps.length} ${apps.length === 1 ? "app" : "apps"}`,
    `${checked.length} checked`,
    checksOn && down > 0 ? `${down} down` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section aria-labelledby="checks-table-title" className="glass-card @container flex flex-col gap-3 p-4 [--surface-lift:0px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="checks-table-title" className="text-[15px] leading-snug font-semibold text-ink-90">
          Every app&apos;s check
        </h2>
        <p className="text-xs text-ink-50">{summary}</p>
      </div>
      {apps.length === 0 ? (
        <p className="text-sm text-ink-70">
          No apps yet. Add one on{" "}
          {/* Straight to the new app's form (#735). */}
          <Link href="/admin/apps?add=1" className="underline underline-offset-2 hover:text-fg">
            Apps
          </Link>
          , and its check appears here.
        </p>
      ) : (
        // Fixed layout: the columns keep their shares of the width, so a long
        // rule is cut short instead of squeezing the app's name.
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
            {apps.map((app) => {
              const status = statuses.get(app.id);
              const every = intervalOf(app, siteInterval);
              const everyText = `Every ${every.minutes} min`;
              // Passing on a proxy's 502 or 504 under "Any response" (#667),
              // said beside the rule that lets it.
              const gateway = checksOn && app.monitor && passingOnGateway(app, status) ? `Passing on its proxy's ${status!.status}` : null;
              return (
                <tr key={app.id} data-check={app.id} className="border-t border-fg/10 align-top">
                  <th scope="row" className="px-2 py-2.5 font-medium">
                    <Link href={checkHref(app.id)} className="block truncate underline-offset-2 hover:underline">
                      {app.name}
                    </Link>
                    {/* Narrow: the other columns, as one line under the name. */}
                    <span className="block truncate text-xs font-normal text-ink-50 @[46rem]:hidden">
                      {app.monitor ? `${methodLabel(app)} · ${upRule(app)} · ${everyText.toLowerCase()}` : "Not checked"}
                    </span>
                    {gateway && <span className="block text-xs font-normal text-status-warning @[46rem]:hidden">{gateway}</span>}
                  </th>
                  {app.monitor ? (
                    <>
                      <td className="hidden px-2 py-2.5 whitespace-nowrap text-ink-80 @[46rem]:table-cell">{methodLabel(app)}</td>
                      <td className="hidden px-2 py-2.5 text-ink-80 @[46rem]:table-cell">
                        <span className="block truncate" title={upRule(app)}>
                          {upRule(app)}
                        </span>
                        {gateway && <span className="block text-xs text-status-warning">{gateway}</span>}
                      </td>
                      <td className="hidden px-2 py-2.5 whitespace-nowrap text-ink-80 @[46rem]:table-cell">
                        {everyText}
                        {!every.own && <span className="text-ink-50"> (site)</span>}
                      </td>
                    </>
                  ) : (
                    <td colSpan={3} className="hidden px-2 py-2.5 text-ink-50 @[46rem]:table-cell">
                      Not checked: no status dot, no row on the status page, no alerts.
                    </td>
                  )}
                  {/* Wide, the detail ("HTTP 200 · 103 ms") wraps under the word
                      rather than running past the column (#748). */}
                  <td className="px-2 py-2.5 text-right whitespace-nowrap @[46rem]:text-left @[46rem]:whitespace-normal">
                    {!app.monitor ? (
                      <span className="text-ink-50">Off</span>
                    ) : !checksOn ? (
                      <span className="text-ink-50">Checks are off</span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-2">
                          <StateDot status={status} />
                          {stateWord(status, app.checkType)}
                        </span>
                        {stateDetail(status) && <span className="hidden pl-[1.125rem] text-xs text-ink-50 @[46rem]:block">{stateDetail(status)}</span>}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="text-xs text-ink-50">
        Press an app to change how it is checked. An interval marked (site) follows the one above.
      </p>
    </section>
  );
}
