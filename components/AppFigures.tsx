"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useResponse } from "./StatusProvider";
import { RESPONSE_FIGURE } from "@/lib/schema";
import type { AppFigures as Figures, AppFiguresRead } from "@/lib/widgets/app-figures";
import type { ShownFigure } from "@/components/monitor/figures";
import type { PublicApp } from "@/lib/widgets/public";

// What an app's card has of its integration (#1231), as it stands: at once
// when the service answered in time, else once it has. While a late one is
// waited for, the last there was stays, so a board drawn again every half
// minute doesn't blink.
export function useAppFigures(read: AppFiguresRead | undefined): Figures | undefined {
  const [held, setHeld] = useState(read);
  const [arrived, setArrived] = useState<{ from: Promise<Figures>; figures: Figures }>();
  const late = read?.late;
  // The last whole one, kept as the props change rather than after it.
  if (!late && held !== read) setHeld(read);
  if (late && arrived?.from === late && held !== arrived.figures) setHeld(arrived.figures);
  useEffect(() => {
    if (!late) return;
    let on = true;
    void late.then((figures) => on && setArrived({ from: late, figures }));
    return () => {
      on = false;
    };
  }, [late]);
  if (!late) return read;
  return arrived?.from === late ? arrived.figures : held;
}

// Why an app's dot is amber: two things on a line each, as "1 warning · 1
// download" over "stuck" took the room of a figure and read as one that's
// downloading.
export function Reason({ says }: { says: string }) {
  const parts = says.split(" · ");
  if (parts.length !== 2) return says;
  return (
    <>
      {parts[0]} · <br />
      {parts[1]}
    </>
  );
}

// The row under an app's name: each figure over its short label, in columns of
// one width where there's room, so they line up from card to card. As many as
// fit on one line, in their order: the rest are under it, out of sight, and
// still read out. Its height is the same whatever is in it, so nothing on
// the board moves as they come.
export default function AppFigures({ app, service, faded = false }: { app: PublicApp; service: Figures; faded?: boolean }) {
  const response = useResponse(app.id);
  const fade = faded ? "opacity-50" : "";
  const { note, details, mark } = service;
  // Why its dot is amber, in a few words, where a phone and the keyboard read
  // it too (#1486), but where the figures say all of it.
  const says = note === undefined && mark?.why && !mark.said ? mark.why : null;
  // To where it's said what the integration needs (#1231): over the card's
  // own link, and as tall as a finger wants on a phone. It says why itself
  // (#1475): a stuck download was said only to those with no link.
  const leads = note === undefined ? "Details" : "Settings";
  const why = details && (
    <Link
      href={details}
      aria-label={`${says ? `${says}. ` : ""}${leads}: ${mark?.title ?? `${app.name}. ${note}`}`}
      className="relative z-10 flex h-full max-w-[min(60%,7rem)] shrink-0 items-end text-right text-[11px] leading-[1rem] text-ink-60 underline decoration-fg/30 underline-offset-2 before:absolute before:-inset-x-2 before:-inset-y-1 hover:text-fg"
    >
      <span className="line-clamp-2">{says ? <Reason says={says} /> : leads}</span>
    </Link>
  );
  // For whoever has no such link, the words alone.
  const reason = !details && says ? (
    <span className="flex h-full max-w-[min(60%,7rem)] shrink-0 items-end text-right text-[11px] leading-[1rem] text-ink-60">
      <span className="line-clamp-2">
        <Reason says={says} />
      </span>
    </span>
  ) : null;
  const figure = (f: ShownFigure, className = "") => (
    <div key={f.key} className={`flex min-w-max flex-col-reverse ${className}`}>
      <dt className="whitespace-nowrap text-xs leading-[1rem] text-ink-55 on-phone:text-[length:calc(11px*var(--text-grow))] not-pointer-coarse:text-[length:calc(11px*var(--text-grow))]">{f.label}</dt>
      <dd className="whitespace-nowrap text-sm leading-[1.25rem] font-semibold text-ink-90 tabular-nums">{(f.key === RESPONSE_FIGURE ? response : f.value) ?? "–"}</dd>
    </div>
  );
  if (note !== undefined)
    return (
      <div className={`flex h-[2.25rem] w-full gap-x-3 ${fade}`}>
        {/* The app's own time, which its integration has no part in (#1486).
            A phone's card has room for the reason alone. */}
        {service.figures.length > 0 && <dl className="flex shrink-0 on-phone:hidden">{service.figures.map((f) => figure(f))}</dl>}
        <p className="flex min-w-0 flex-1 items-end text-xs leading-[1.125rem] text-ink-60">
          <span className="line-clamp-2">{note}</span>
        </p>
        {why}
      </div>
    );
  const row = (
    // A line of its own under the name, or all of one but for its link, whose
    // figures stand closer: four fit there as they do without it.
    <dl className={`flex h-[2.25rem] flex-wrap overflow-hidden ${why || reason ? "min-w-0 flex-1 gap-x-2.5" : `w-full gap-x-4 on-phone:gap-x-3 ${fade}`}`}>
      {/* On a phone, where one or two fit, the one its dot is amber for. */}
      {service.figures.map((f) => figure(f, `flex-1 ${mark && f.wrong ? "on-phone:order-first" : ""}`))}
    </dl>
  );
  return why || reason ? (
    <div className={`flex h-[2.25rem] w-full gap-x-2.5 ${fade}`}>
      {row}
      {why || reason}
    </div>
  ) : (
    row
  );
}
