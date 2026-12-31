"use client";

import { Fragment, useState } from "react";
import type { ContainerFigures, HostFigures } from "@/lib/services/container-figures";
import type { ContainerHealth } from "@/lib/services/portainer";
import { formatBytes } from "@/lib/format";
import { SERVICE_META } from "@/lib/services/ids";
import { useRovingFocus } from "@/components/useRovingFocus";
import { Button, controlClasses } from "@/components/admin/ui";
import RowMenu from "@/components/admin/editor/RowMenu";
import { BUSY, useKeptFocus, type useMonitorAction } from "../actions";
import { Dot, EmptyRow, MoreButton, Pill, type Tone } from "../kit";
import { keepRestarting, sinceRestart } from "../container-words";
import { keyOf, useHeldRows, useInUse } from "./held-rows";
import { CONTAINER_SORTS, cpuLabel, takenBy, useContainerFigures, useContainerSort, type ContainerSort, type FiguresFrom } from "./container-figures";

// The containers a page lists, the same on a Docker host's (#650), an open
// Portainer environment's (#514) and an Unraid's (#1133): any in trouble
// first, each with what it's doing and, with actions on, its buttons. A long
// list shows its first few with a filter over it (#1138: 140 of them ran to
// 25,000 px on a phone). Docker's and Portainer's say what each running one
// takes, once it's been read, and can go by that (#1445).

export type ContainerAction = "start" | "stop" | "restart";

export type ListedContainer = {
  id: string;
  name: string;
  state: string;
  status: string;
  health: ContainerHealth;
  image?: string;
  // The Compose project it's from, on a Docker host.
  project?: string;
  updateAvailable?: boolean;
};

export function containerTone(state: string): Tone {
  if (state === "running") return "up";
  if (state === "exited" || state === "dead" || state === "created") return "muted";
  return "warn"; // restarting, paused, removing, …
}
const failing = (c: ListedContainer) => c.health === "unhealthy" || c.health === "restarting";
const toneOf = (c: ListedContainer): Tone => (failing(c) ? "down" : containerTone(c.state));

// What may need fixing: failing its health check, restarting over and over
// (#1528), stopped by something going wrong, or between the two. Shown however
// long the list.
const needsALook = (c: ListedContainer) => failing(c) || c.health === "stopped" || toneOf(c) === "warn";

// Where it comes: failing its health check or restarting over and over, then in
// trouble otherwise, then the rest as listed.
const rankOf = (c: ListedContainer) => (failing(c) ? 0 : needsALook(c) ? 1 : 2);

// One to restart or stop, rather than start: going, or on the way there
// (one that keeps restarting had only Start, which does nothing for it).
const GOING = new Set(["running", "restarting", "paused"]);

// How many show before "Show all".
export const CONTAINERS_SHOWN = 20;

const LABEL: Record<ContainerAction, string> = { start: "Start", stop: "Stop", restart: "Restart" };
const DOING: Record<ContainerAction, string> = { start: "Starting…", stop: "Stopping…", restart: "Restarting…" };

// The busiest stand out in any order, and none is cut from a long list: those
// that take most, of those that take half a CPU or more.
const HALF_A_CPU = 50;
const BUSIEST = 3;

// What there is to know of the figures before they're read.
function aboutFigures(read: HostFigures | null, portainer: boolean): string {
  const from = SERVICE_META[portainer ? "portainer" : "docker"].label;
  if (read === null) return "Reading what each container takes…";
  if (read.none === "refused")
    return portainer
      ? "Portainer doesn’t let the access token’s user read what each container takes, so there’s no CPU or memory here. That user’s role in this environment decides it."
      : "The socket proxy doesn’t pass on what each container takes. For CPU and memory here, have it allow GET\u00a0/containers/{id}/stats as well: LinuxServer’s does with CONTAINERS=1.";
  if (read.none) return `${from} didn’t say what each container takes. It’s asked again at each refresh.`;
  // Portainer's own row over the list has them.
  const host = portainer ? [] : [read.cpus !== null && `${read.cpus} CPU${read.cpus === 1 ? "" : "s"}`, read.memory !== null && `${formatBytes(read.memory)} of memory`].filter(Boolean);
  return `100% is all of one CPU.${host.length > 0 ? ` This host has ${host.join(" and ")}.` : ""}`;
}

const SORT_LABELS: Record<ContainerSort, string> = { status: "Status", cpu: "CPU", memory: "Memory" };

// Its CPU and its memory: one under the other where there isn't the room for
// them side by side. Null keeps their room until they've been read, and a dash
// is for one whose own didn't come: with nothing, it looked stopped (#1530).
function Takes({ figures, busy }: { figures: ContainerFigures | null; busy: boolean }) {
  const { cpu, memory } = figures ?? { cpu: 88, memory: 888 * 1024 ** 2 };
  const none = cpu === null && memory === null;
  return (
    <span aria-hidden={figures ? undefined : true} className={`flex shrink-0 flex-col items-end text-xs text-ink-70 tabular-nums @md:flex-row ${figures ? "" : "invisible"}`}>
      {/* As wide whatever they are, so each is under the one before it. */}
      <span className="text-right @md:min-w-[4.75rem]">
        {none && (
          <>
            <span aria-hidden="true" className="text-ink-50">
              –
            </span>
            <span className="sr-only">CPU and memory not read</span>
          </>
        )}
        {cpu !== null && (
          <>
            <span className={busy ? "font-semibold text-ink-90" : ""}>{cpuLabel(cpu)}</span> <span className="text-ink-50">CPU</span>
          </>
        )}
      </span>
      <span className="text-right @md:min-w-[5rem]">
        {none && (
          <span aria-hidden="true" className="text-ink-50 @max-md:hidden">
            –
          </span>
        )}
        {memory !== null && (
          <>
            {formatBytes(memory)}
            <span className="sr-only"> of memory</span>
          </>
        )}
      </span>
    </span>
  );
}

// Under how many run: of how many, how many keep restarting, and how many are
// neither running, stopped nor that (`between`).
export function RunningHint({ total, restarting = 0, between }: { total: number; restarting?: number; between: number }) {
  return (
    <>
      of {total} container{total === 1 ? "" : "s"}
      {restarting > 0 && (
        <>
          , <span className="font-medium text-status-down">{keepRestarting(restarting)}</span>
        </>
      )}
      {between > 0 && `, ${between} paused or restarting`}
    </>
  );
}

type Acting = Pick<ReturnType<typeof useMonitorAction>, "busy" | "error" | "failed" | "done">;

function ContainerRow<C extends ListedContainer>({
  container: c,
  gone,
  figures,
  busiest,
  acting,
  startable,
  inset,
  onAction,
  onLogs,
  onMenu,
}: {
  container: C;
  // It isn't there any more, and only keeps its place while the list is in use.
  gone: boolean;
  // What it takes, null until that's been read, and left out where it has none.
  figures?: ContainerFigures | null;
  // One of those that take the most of the host's CPUs.
  busiest: boolean;
  acting: Acting;
  startable: boolean;
  inset: boolean;
  onAction?: (action: ContainerAction, c: C) => void;
  onLogs?: (c: C) => void;
  onMenu: (open: boolean) => void;
}) {
  // What was last pressed, said while it's under way: on a phone the menu
  // has closed on it by then.
  const [last, setLast] = useState<{ action: ContainerAction; status: string } | null>(null);
  const busy = acting.busy.has(c.id);
  const ref = useKeptFocus<HTMLLIElement>();
  const act = (action: ContainerAction) => ({
    label: LABEL[action],
    named: `${LABEL[action]} ${c.name}`,
    danger: action === "stop",
    disabled: busy,
    onSelect: () => {
      if (!busy) setLast({ action, status: c.status });
      onAction?.(action, c);
    },
  });
  const actions = [
    ...(onAction && c.id && !gone ? (GOING.has(c.state) ? [act("restart"), act("stop")] : startable ? [act("start")] : []) : []),
    ...(onLogs && c.id && !gone ? [{ label: "Logs", named: `Logs for ${c.name}`, danger: false, disabled: false, onSelect: () => onLogs(c) }] : []),
  ];
  // Where there isn't room for them beside the name and its status, as on a
  // phone, two buttons or more are in a menu: under the name, they made
  // every row twice as tall (#1138).
  const menu = actions.length > 1;
  const looping = c.health === "restarting" && !gone;
  const status = gone ? "No longer here" : [c.project, looping ? sinceRestart(c.status) : c.status || c.state].filter(Boolean).join(" · ");
  const did = acting.done?.key === c.id ? acting.done.did : null;
  return (
    <li ref={ref} className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${inset ? "py-2.5 pr-5 pl-8 sm:pl-[4.25rem]" : "px-5 py-3"} ${menu ? "@max-md:py-2 @max-md:pr-2.5" : ""}`}>
      <Dot tone={gone ? "muted" : toneOf(c)} />
      {/* Room for the figures and the menu beside it on the narrowest phone. */}
      <div className={`${figures !== undefined ? "min-w-[6rem] @md:min-w-[10rem]" : "min-w-[10rem]"} flex-1`}>
        {/* Whole for a finger, which gets no tooltip: a tablet's upright cut
            it beside its buttons (#1476), and a phone those that differ at
            their end. */}
        <p className="text-sm text-ink-85 @max-md:[overflow-wrap:anywhere] @md:not-pointer-coarse:truncate @md:pointer-coarse:[overflow-wrap:anywhere]" title={c.name}>
          {c.name}
        </p>
        <p className="text-xs text-ink-50 @max-md:line-clamp-2 @max-md:[overflow-wrap:anywhere] @md:not-pointer-coarse:truncate @md:pointer-coarse:[overflow-wrap:anywhere]" title={c.image || undefined}>
          {busy && last ? (
            DOING[last.action]
          ) : (
            <>
              {/* What was done, for a moment: a restart only changed the
                  status after it (#1138). On its own until the status is
                  read again: "Started · Exited (0) 1 hour ago". */}
              {did && <span className="font-medium text-status-up">{did}</span>}
              {!did && looping && <span className="font-medium text-status-down">Keeps restarting · </span>}
              {did && c.status === last?.status ? null : did ? ` · ${status}` : status}
            </>
          )}
        </p>
      </div>
      {figures !== undefined && <Takes figures={figures} busy={busiest} />}
      {c.updateAvailable && !gone && <Pill tone="info">Update</Pill>}
      {actions.length > 0 && (
        <span className={`ml-auto flex shrink-0 gap-2 ${menu ? "@max-md:hidden" : ""}`}>
          {actions.map((a) => (
            <Button
              key={a.label}
              aria-label={a.named}
              variant={a.danger ? "danger" : "ghost"}
              size="sm"
              className={BUSY}
              aria-disabled={a.disabled || undefined}
              onClick={a.onSelect}
            >
              {a.label}
            </Button>
          ))}
        </span>
      )}
      {menu && (
        <span className="@md:hidden">
          <RowMenu label={`More for ${c.name}`} actions={actions} onOpenChange={onMenu} />
        </span>
      )}
      {acting.failed === c.id && acting.error && (
        // Wrapped anywhere: Docker names a container by its 64 characters.
        <p role="alert" className="basis-full pl-5 text-xs text-status-down [overflow-wrap:anywhere]">
          {acting.error}
        </p>
      )}
    </li>
  );
}

export default function Containers<C extends ListedContainer>({
  containers,
  total,
  acting,
  startable = () => true,
  inset = false,
  figuresFrom,
  onAction,
  onLogs,
}: {
  // In the order listed, any in trouble aside: they're first.
  containers: C[];
  // How many there are, where that's more than are listed.
  total: number;
  acting: Acting;
  // Which of those not going can be started.
  startable?: (c: C) => boolean;
  // Under an environment's own row.
  inset?: boolean;
  // Where what each takes is read, where it can be.
  figuresFrom?: FiguresFrom;
  // Without them, there are no buttons.
  onAction?: (action: ContainerAction, c: C) => void;
  onLogs?: (c: C) => void;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  // Those acted on, and where each came as it was: "Restarted" is said in
  // its row, which stays put for it.
  const [touched, setTouched] = useState<ReadonlyMap<string, number>>(() => new Map());
  const long = containers.length > CONTAINERS_SHOWN;
  const q = long ? query.trim().toLowerCase() : "";
  const place = (c: C) => touched.get(c.id) ?? rankOf(c);
  const inTrouble = [...containers].sort((x, y) => place(x) - place(y));
  // One acted on stays where its row says what came of it, whatever's
  // looked for; and once it's well, it isn't gone from under the button that
  // was just pressed, as one far down the list would be.
  const held = (c: C) => c.id !== "" && (c.id === acting.failed || acting.busy.has(c.id) || c.id === acting.done?.key);
  // One acted on says what came of it where it is, so the rest stay put too.
  const acted = containers.some((c) => c.id !== "" && (acting.busy.has(c.id) || c.id === acting.done?.key));
  const act = onAction && ((action: ContainerAction, c: C) => {
    if (!touched.has(c.id)) setTouched(new Map(touched).set(c.id, rankOf(c)));
    onAction(action, c);
  });
  const matching = (rows: C[]) => (q ? rows.filter((c) => held(c) || [c.name, c.image, c.project].some((t) => t?.toLowerCase().includes(q))) : rows);
  const cut = (rows: C[], also: C[] = []) => (all ? rows : rows.filter((c, i) => i < CONTAINERS_SHOWN || needsALook(c) || touched.has(c.id) || held(c) || also.includes(c)));
  const use = useInUse<HTMLDivElement>();
  const [sort, setSort] = useContainerSort();
  const sortRove = useRovingFocus();
  const running = containers.filter((c) => c.state === "running" && c.id !== "");
  const ids = (cs: C[]) => cs.map((c) => c.id);
  const read = useContainerFigures(figuresFrom, ids(running), ids(cut(matching(inTrouble)).filter((c) => running.includes(c))), sort !== "status" || all || q !== "");
  const figures = read && read.figures;
  const takes = (c: C) => figures?.[c.id]?.cpu ?? 0;
  const busiest = running.filter((c) => takes(c) >= HALF_A_CPU).sort((x, y) => takes(y) - takes(x)).slice(0, BUSIEST);
  // By what they take, the most first; those with no figure after them, as
  // they'd be otherwise. Not while a proxy refuses them; those that are late
  // may come yet, and the choice stays for them.
  const sorts = CONTAINER_SORTS.filter((key) => key === "status" || figures === null || read?.none === "unanswered" || running.some((c) => typeof figures[c.id]?.[key] === "number"));
  const by = sorts.includes(sort) ? sort : "status";
  const taken = (c: C) => (by === "status" ? 0 : (figures?.[c.id]?.[by] ?? -1));
  const found = matching([...inTrouble].sort((x, y) => taken(y) - taken(x)));
  const listed = cut(found, by === "status" ? busiest : []);
  // Each with those left out before it, where it's listed all the same.
  const rows = useHeldRows(
    listed.map((c, i) => ({ item: c, before: found.slice(i > 0 ? found.indexOf(listed[i - 1]) + 1 : 0, found.indexOf(c)).map(keyOf) })),
    containers,
    { inUse: use.inUse || acted, pressing: use.pressing || acted, picked: JSON.stringify([by, q, all]), sorted: by === "status" || figures !== null }
  );
  const shown = new Set(rows.map((r) => keyOf(r.item)));
  const there = new Set(containers.map(keyOf));
  const leftOut = (keys: string[]) => keys.filter((k) => there.has(k) && !shown.has(k)).length;
  const about = figuresFrom !== undefined && running.length > 0;
  const sortable = about && containers.length > 1 && sorts.length > 1;
  const bar = useKeptFocus<HTMLDivElement>();
  const capped = total > containers.length;
  const side = inset ? "pr-5 pl-8 sm:pl-[4.25rem]" : "px-5";
  return (
    <div className="@container">
      {(long || about) && (
        <div ref={bar} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-fg/[0.07] ${long ? "py-3" : "py-1.5"} ${side}`}>
          {long && (
            <label className="block w-full @md:w-64">
              <span className="sr-only">Filter containers</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter containers"
                className={`${controlClasses} w-full py-1.5 text-sm max-md:min-h-11`}
              />
            </label>
          )}
          {/* In one place whatever there is to say, so the list stays put as it
              changes, and before the figures it's about. */}
          {about && (
            <p role={read === null || read.none ? "status" : undefined} className={`min-w-0 py-1.5 text-xs text-ink-55 ${long ? "order-last basis-full pt-0" : sortable ? "@max-md:order-last @max-md:basis-full @max-md:pt-0 @md:flex-1" : ""}`}>
              {aboutFigures(read, figuresFrom?.endpoint !== undefined)}
            </p>
          )}
          {sortable && (
            <div role="group" aria-label="Sort containers" {...sortRove.props} className="flex flex-wrap items-center gap-1 text-xs max-md:min-h-11 max-md:gap-y-5 @md:ml-auto">
              {sortRove.hint}
              <span aria-hidden="true" className="text-ink-55">
                Sort by
              </span>
              {sorts.map((key) => (
                <button
                  key={key}
                  type="button"
                  data-rove-item
                  aria-pressed={by === key}
                  onClick={() => setSort(key)}
                  // As tall as the charts' Hour, and a finger's 44px to press.
                  className={`marks-chosen relative rounded-full px-2.5 py-1 transition-colors before:absolute before:inset-x-0 max-md:before:-inset-y-2.5 ${by === key ? "bg-fg/10 text-ink-90" : "text-ink-55 hover:text-ink-85"}`}
                >
                  {SORT_LABELS[key]}
                </button>
              ))}
            </div>
          )}
          {long && (
            <p role="status" className="sr-only">
              {q ? `${found.length} of ${containers.length} containers` : ""}
            </p>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {acting.done?.said ?? ""}
      </p>
      <div {...use.props}>
        {rows.length > 0 ? (
          <ul className="divide-y divide-fg/[0.07]">
            {rows.map(({ item: c, before, gone }) => (
              <Fragment key={keyOf(c)}>
                {before.length > 0 && <li className={`py-2 text-xs text-ink-50 ${side}`}>{leftOut(before) > 0 ? `And ${leftOut(before)} more.` : "\u00a0"}</li>}
                <ContainerRow
                  container={c}
                  gone={gone === true}
                  busiest={busiest.includes(c)}
                  figures={figuresFrom && !gone ? takenBy(c, read) : undefined}
                  acting={acting}
                  startable={startable(c)}
                  inset={inset}
                  onAction={act}
                  onLogs={onLogs}
                  onMenu={use.setMenu}
                />
              </Fragment>
            ))}
          </ul>
        ) : (
          <EmptyRow>{q ? `No container matches “${query.trim()}”.` : "No containers."}</EmptyRow>
        )}
      </div>
      {(all ? found.length > CONTAINERS_SHOWN : listed.length < found.length) && (
        <MoreButton expanded={all} total={found.length} of={q ? undefined : total} onToggle={() => setAll((v) => !v)} />
      )}
      {capped && (all || q) && (
        <p className="border-t border-fg/[0.07] px-5 py-3 text-xs text-ink-50">
          The first {containers.length} of {total}, by name.
        </p>
      )}
    </div>
  );
}
