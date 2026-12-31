"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useStatuses } from "./StatusProvider";
import { cardState } from "@/lib/status-style";
import type { AppFiguresRead } from "@/lib/widgets/app-figures";

// What the board's apps have of their integrations (#1231), by app id, for a
// folded title to say which need a look.
export const AppServices = createContext<Readonly<Record<string, AppFiguresRead>>>({});

// Which of these apps' integrations need a look, as their cards' amber dots
// have it. While one that was slow to answer is asked again, what it last said
// stands, as on its card.
function useNeedALook(ids: readonly string[]): ReadonlySet<string> {
  const services = useContext(AppServices);
  const [held, setHeld] = useState<Readonly<Record<string, boolean>>>({});
  const key = ids.join("\n");
  useEffect(() => {
    let on = true;
    for (const id of key.split("\n")) void services[id]?.late?.then((f) => on && setHeld((h) => ({ ...h, [id]: Boolean(f.mark) })));
    return () => {
      on = false;
    };
  }, [key, services]);
  return new Set(ids.filter((id) => (services[id]?.late ? held[id] : services[id]?.mark)));
}

// What a folded title says of the apps under it that aren't up (#1221), after
// how many there are: folded away, a tile's own mark can't be seen, and the
// board looked fine with an app down. So does one whose integration needs a
// look (#1486), unless its own check says worse. `named`: apps are what it has
// just counted, so "7 apps · 1 down", where "1 card · 1 app down" has to say so.
// The statuses are the ones the viewer may see, and none come where nothing
// is checked.
export function useFoldedApps(ids: readonly string[], named = true): { state: "down" | "maintenance" | "warning"; text: string }[] {
  const statuses = useStatuses();
  const all = [...new Set(ids)];
  const amber = useNeedALook(all);
  const states = all.map((id) => {
    const own = cardState(statuses?.get(id));
    return own === "down" || own === "maintenance" ? own : amber.has(id) ? "warning" : null;
  });
  const say = (state: "down" | "maintenance" | "warning", one: string, more = one) => {
    const many = states.filter((s) => s === state).length;
    return many === 0 ? [] : [{ state, text: `${many} ${named ? "" : many === 1 ? "app " : "apps "}${many === 1 ? one : more}` }];
  };
  return [...say("down", "down"), ...say("warning", "needs a look", "need a look"), ...say("maintenance", "in maintenance")];
}

// Those words, each on one line.
export function FoldedApps({ said }: { said: ReturnType<typeof useFoldedApps> }) {
  return said.map(({ state, text }) => (
    <span key={state}>
      {" · "}
      <span className={`whitespace-nowrap ${state === "down" ? "font-semibold text-status-down" : ""}`}>{text}</span>
    </span>
  ));
}
