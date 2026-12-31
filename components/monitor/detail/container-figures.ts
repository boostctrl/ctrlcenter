"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ContainerFigures, HostFigures } from "@/lib/services/container-figures";

// What each running container takes (#1445), for the list on a Docker host's
// page and in an open Portainer environment: asked for once the list is there,
// at each refresh of the page, and when the list shows others.

// Where to ask: a Docker host's integration, or one environment of a
// Portainer's. `reading`: the page's last one, a new one at each refresh.
export type FiguresFrom = { integration: string; endpoint?: number; reading: unknown };

// `asked`: which were asked for by name, so one that isn't among the figures
// is one whose own didn't come. By twelve characters, as they're asked for.
export type ReadFigures = HostFigures & { asked: string[] };
const short = (id: string) => id.slice(0, 12);

const NONE: HostFigures = { figures: {}, cpus: null, memory: null };
const UNREAD: ReadFigures = { ...NONE, asked: [] };

async function fetchFigures({ integration, endpoint }: FiguresFrom, all: boolean, shown: string): Promise<HostFigures | null> {
  const query = new URLSearchParams(all ? { all: "1" } : { shown });
  if (endpoint !== undefined) {
    query.set("integration", integration);
    query.set("endpoint", String(endpoint));
  }
  try {
    const res = await fetch(`/api/monitor/${endpoint === undefined ? encodeURIComponent(integration) : "portainer"}/figures?${query}`);
    if (!res.ok) return null;
    const read = (await res.json()) as Partial<HostFigures>;
    return read.figures ? { ...NONE, ...read } : null;
  } catch {
    return null;
  }
}

// The figures, null until the first answer. None, and why, where they can't be
// had: a socket proxy that refuses them still gives the list. A reading that
// fails leaves the last ones, as the page leaves the last list. `running`: the
// ids of those running, `shown`: of those on the screen, `all`: whether each is
// wanted, to list them by it.
export function useContainerFigures(from: FiguresFrom | undefined, running: string[], shown: string[], all: boolean): ReadFigures | null {
  const [got, setGot] = useState<ReadFigures | null>(null);
  const asked = useRef({ seq: 0, reading: undefined as unknown });
  const held = useRef<ReadFigures>({ ...UNREAD, none: "unanswered" });
  const going = running.join(",");
  const onScreen = shown.map(short).join(",");
  const { integration, endpoint, reading } = from ?? {};
  useEffect(() => {
    if (integration === undefined || going === "") return;
    // Within one reading of the page, only for what isn't here yet.
    const wanted = all ? going.split(",") : onScreen.split(",");
    const have = Object.keys(held.current.figures).map((id) => (all ? id : short(id)));
    if (asked.current.reading === reading && wanted.every((id) => have.includes(id))) return;
    const { current } = asked;
    const seq = ++current.seq;
    // A filter being typed settles first.
    const timer = setTimeout(
      async () => {
        current.reading = reading;
        const read = await fetchFigures({ integration, endpoint, reading }, all, onScreen);
        if (seq !== current.seq) return;
        if (read) held.current = { ...read, asked: wanted.map(short) };
        setGot(held.current);
      },
      current.reading === reading ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [integration, endpoint, reading, going, onScreen, all]);
  return from && running.length > 0 ? got : UNREAD;
}

// "0.4%", "1.0%", "37%", "212%": of one CPU, as `docker stats` counts it.
export const cpuLabel = (cpu: number): string => `${cpu < 9.95 ? cpu.toFixed(1) : Math.round(cpu)}%`;

// --- The order the list is in, as last picked in this browser. ---

export const CONTAINER_SORTS = ["status", "cpu", "memory"] as const;
export type ContainerSort = (typeof CONTAINER_SORTS)[number];
export const CONTAINER_SORT_KEY = "ctrlcenter:container-sort";

const listeners = new Set<() => void>();
// A browser that keeps no site data remembers for as long as the page is open.
let unsaved: ContainerSort | null = null;

function picked(): ContainerSort {
  if (unsaved) return unsaved;
  try {
    const kept = window.localStorage.getItem(CONTAINER_SORT_KEY);
    return CONTAINER_SORTS.find((s) => s === kept) ?? "status";
  } catch {
    return "status";
  }
}
function pick(sort: ContainerSort): void {
  try {
    window.localStorage.setItem(CONTAINER_SORT_KEY, sort);
    unsaved = null;
  } catch {
    unsaved = sort;
  }
  for (const l of listeners) l();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useContainerSort = () => [useSyncExternalStore(subscribe, picked, () => "status" as const), pick] as const;

// What a row says it takes: its figures; null while they're to come, which
// keeps their room; none of its own, where the others' came; and nothing where
// it isn't running, or nobody's came, as the line over the list says so.
export function takenBy(c: { id: string; state: string }, read: ReadFigures | null): ContainerFigures | null | undefined {
  if (c.state !== "running" || c.id === "" || read?.none) return undefined;
  if (read === null) return null;
  return read.figures[c.id] ?? (read.asked.includes(short(c.id)) ? { cpu: null, memory: null } : null);
}
