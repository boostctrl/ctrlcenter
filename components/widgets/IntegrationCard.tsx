"use client";

// An integration's card on a board (#301, #1232): its tile, or the list it's
// set to be where the card is wide enough for one, as every card is where they
// stack, on a phone (#1487). Which of the two is told
// from around it (`WideEnough`), as its width is the board's to say and
// changes under the layout editor's hand: a card the server is still waiting
// for (#1171) is drawn there, with no prop left to say it by.
import { createContext, useContext } from "react";
import type { IntegrationTile } from "@/lib/widgets/integration-tiles";
import Complication from "@/components/monitor/Complication";
import IntegrationList from "@/components/monitor/IntegrationList";
import { Bone, Loading } from "../kit/states";
import SectionTitle from "../SectionTitle";

const Wide = createContext(false);
export const WideEnough = Wide.Provider;

export default function IntegrationCard({ tile, now }: { tile: IntegrationTile; now: number }) {
  const wide = useContext(Wide);
  const { label, list, ...content } = tile;
  const face = <Complication label={label} fill {...content} />;
  if (!list) return face;
  const rows = <IntegrationList label={label} list={list} href={tile.href} newTab={tile.newTab} now={now} />;
  return wide ? (
    rows
  ) : (
    <>
      <div className="off-tablet:hidden">{rows}</div>
      <div className="hidden off-tablet:block">{face}</div>
    </>
  );
}

// Its place while its service answers: the card's name and about its size,
// saying it's coming. Not role="status": every card on a slow board would
// speak at once.
export function IntegrationPending({ label, list }: { label: string; list: boolean }) {
  const wide = useContext(Wide);
  if (list && wide)
    return (
      <section aria-busy="true">
        <SectionTitle>{label}</SectionTitle>
        <div className="glass-card min-h-[15rem] p-6">
          <Loading live={false} />
        </div>
      </section>
    );
  return (
    <div role="group" aria-label={label} aria-busy="true" className="glass-card flex min-h-[7rem] w-full items-center gap-4 p-4">
      <span aria-hidden className="h-16 w-16 shrink-0 rounded-full border-[2.5px] border-fg/10" />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="truncate text-[11px] font-medium tracking-wide text-ink-40 section-label">{label}</span>
        <Loading live={false} rows={1} className="max-w-40">
          <Bone className="h-3" />
        </Loading>
      </span>
    </div>
  );
}
