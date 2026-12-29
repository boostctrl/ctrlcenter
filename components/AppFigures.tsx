"use client";

import { useEffect, useState } from "react";
import { useResponse } from "./StatusProvider";
import { RESPONSE_FIGURE } from "@/lib/schema";
import type { AppFigures as Figures, AppFiguresRead } from "@/lib/widgets/app-figures";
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

// The row under an app's name: each figure over its short label, in columns of
// one width where there's room, so they line up from card to card. As many as
// fit on one line, in their order: the rest are under it, out of sight, and
// still read out. Its height is the same whatever is in it, so nothing on
// the board moves as they come.
export default function AppFigures({ app, service, faded = false }: { app: PublicApp; service: Figures; faded?: boolean }) {
  const response = useResponse(app.id);
  const fade = faded ? "opacity-50" : "";
  if (service.note !== undefined)
    return (
      <p className={`flex h-[2.25rem] w-full items-center text-xs leading-[1.125rem] text-ink-60 ${fade}`}>
        <span className="line-clamp-2">{service.note}</span>
      </p>
    );
  return (
    <dl className={`flex h-[2.25rem] w-full flex-wrap gap-x-4 overflow-hidden on-phone:gap-x-3 ${fade}`}>
      {service.figures.map((f) => {
        const value = f.key === RESPONSE_FIGURE ? response : f.value;
        return (
          <div key={f.key} className="flex min-w-max flex-1 flex-col-reverse">
            <dt className="whitespace-nowrap text-[11px] leading-[1rem] text-ink-55">{f.label}</dt>
            <dd className="whitespace-nowrap text-sm leading-[1.25rem] font-semibold text-ink-90 tabular-nums">{value ?? "–"}</dd>
          </div>
        );
      })}
    </dl>
  );
}
