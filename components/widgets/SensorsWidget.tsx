"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import CardScroll from "./CardScroll";
import SensorGlyph from "./SensorGlyph";
import SectionTitle from "../SectionTitle";
import { useViewerUnits, useViewerZone } from "../PrefsProvider";
import { useNow } from "../useNow";
import { WIDGET_LABELS } from "@/lib/layout";
import { saidWords, unitGap, type Clock } from "@/lib/services/homeassistant-words";
import type { SensorRow, SensorsView } from "@/lib/widgets/sensors";

// A card of the Home Assistant entities an admin picked (#1233): each by name
// with what it says, made on the server (lib/widgets/sensors.ts). For reading
// alone: nothing on it can be pressed, but the admin's way to put it right.
//
// Across a wide card they run down each column in turn, as they're ordered in
// its settings, and no column is left empty: one alone has the whole width.
const across = (count: number, most: number) => {
  const down = Math.ceil(count / most);
  return { down, columns: Math.ceil(count / down) };
};
const columnsFor = (count: number): CSSProperties => {
  const [two, three] = [across(count, 2), across(count, 3)];
  return { "--c2": two.columns, "--r2": two.down, "--c3": three.columns, "--r3": three.down } as CSSProperties;
};

export default function SensorsWidget({ title, view: { rows, note } }: { title: string; view: SensorsView }) {
  const { timezone: timeZone, timeFormat } = useViewerZone();
  const units = useViewerUnits();
  const clock = { now: useNow(60_000), timeZone, timeFormat, units };
  return (
    <section>
      <SectionTitle>{title.trim() || WIDGET_LABELS.sensors}</SectionTitle>
      <div className="glass-card @container p-6">
        <CardScroll>
          {rows.length > 0 && (
            <dl
              // A line over each but the first in its column, as the top one is
              // cut off, and each column has one. By 2px, as a card that starts
              // half way down a pixel draws the line up to 1.5px in.
              className="-my-2.5 grid grid-cols-1 [clip-path:inset(2px_0_0)] gap-x-12 @xl:grid-flow-col @xl:grid-cols-[repeat(var(--c2),minmax(0,1fr))] @xl:grid-rows-[repeat(var(--r2),auto)] @5xl:grid-cols-[repeat(var(--c3),minmax(0,1fr))] @5xl:grid-rows-[repeat(var(--r3),auto)]"
              style={columnsFor(rows.length)}
              data-rows
            >
              {rows.map((row, i) => (
                <Sensor key={i} row={row} clock={clock} />
              ))}
            </dl>
          )}
          {note && (
            <p className={rows.length > 0 ? "mt-3.5 border-t border-fg/10 pt-3 text-xs text-ink-60" : "text-sm text-ink-70"}>
              {rows.length > 0 && note.from !== undefined ? note.says.replace(/\.$/, "") : note.says}
              {note.from !== undefined && `. These are from ${saidWords({ at: note.from }, clock).value}.`}
              {note.fix && note.from === undefined && !note.says.endsWith(".") && "."}
              {note.fix && (
                <>
                  {" "}
                  <Link href={note.fix.href} className="accent-focus rounded-sm underline decoration-fg/25 underline-offset-4 outline-none hover:text-ink-90 hover:decoration-current">
                    {note.fix.label}
                  </Link>
                </>
              )}
            </p>
          )}
        </CardScroll>
      </div>
    </section>
  );
}

const INK = { down: "font-semibold text-status-down", warn: "font-semibold text-status-warning" };

function Sensor({ row: { name, says, icon, tone }, clock }: { row: SensorRow; clock: Clock }) {
  const { value, unit, missing, also } = saidWords(says, clock);
  const whole = `${unit ? `${value}${unitGap(unit)}${unit}` : value}${also ? `, ${also}` : ""}`;
  return (
    <div className="flex min-h-10 min-w-0 items-center justify-between gap-4 border-t border-fg/10 py-1.5">
      <dt title={name} className="flex min-w-0 items-start gap-2.5 text-sm text-ink-70">
        <SensorGlyph icon={icon} className={`h-5 w-4 shrink-0 ${tone && !missing ? INK[tone] : "text-ink-45"}`} />
        <span className="line-clamp-4 min-w-0 [overflow-wrap:anywhere]">{name}</span>
      </dt>
      <dd title={whole} className={`line-clamp-2 max-w-[60%] shrink-0 text-right text-sm tabular-nums [overflow-wrap:anywhere] ${missing ? "text-ink-55" : tone ? INK[tone] : "font-semibold text-ink-90"}`}>
        {value}
        {unit && (
          <span className="font-medium text-ink-60">
            {unitGap(unit)}
            {unit}
          </span>
        )}
        {also && <span className="font-medium text-ink-60"> · {also}</span>}
      </dd>
    </div>
  );
}
