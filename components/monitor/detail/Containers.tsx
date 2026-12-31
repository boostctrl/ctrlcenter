"use client";

import { useState } from "react";
import type { ContainerHealth } from "@/lib/services/portainer";
import { Button, controlClasses } from "@/components/admin/ui";
import RowMenu from "@/components/admin/editor/RowMenu";
import { BUSY, useKeptFocus, type useMonitorAction } from "../actions";
import { Dot, EmptyRow, MoreButton, Pill, type Tone } from "../kit";

// The containers a page lists, the same on a Docker host's (#650), an open
// Portainer environment's (#514) and an Unraid's (#1133): any in trouble
// first, each with what it's doing and, with actions on, its buttons. A long
// list shows its first few with a filter over it (#1138: 140 of them ran to
// 25,000 px on a phone).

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
const toneOf = (c: ListedContainer): Tone => (c.health === "unhealthy" ? "down" : containerTone(c.state));

// What may need fixing: failing its health check, stopped by something
// going wrong, or between the two. Shown however long the list.
const needsALook = (c: ListedContainer) => c.health === "unhealthy" || c.health === "stopped" || toneOf(c) === "warn";

// Where it comes: failing its health check, then in trouble otherwise, then
// the rest as listed.
const rankOf = (c: ListedContainer) => (c.health === "unhealthy" ? 0 : needsALook(c) ? 1 : 2);

// One to restart or stop, rather than start: going, or on the way there
// (one that keeps restarting had only Start, which does nothing for it).
const GOING = new Set(["running", "restarting", "paused"]);

// How many show before "Show all".
export const CONTAINERS_SHOWN = 20;

const LABEL: Record<ContainerAction, string> = { start: "Start", stop: "Stop", restart: "Restart" };
const DOING: Record<ContainerAction, string> = { start: "Starting…", stop: "Stopping…", restart: "Restarting…" };

type Acting = Pick<ReturnType<typeof useMonitorAction>, "busy" | "error" | "failed" | "done">;

function ContainerRow<C extends ListedContainer>({
  container: c,
  acting,
  startable,
  inset,
  onAction,
  onLogs,
}: {
  container: C;
  acting: Acting;
  startable: boolean;
  inset: boolean;
  onAction?: (action: ContainerAction, c: C) => void;
  onLogs?: (c: C) => void;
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
    ...(onAction && c.id ? (GOING.has(c.state) ? [act("restart"), act("stop")] : startable ? [act("start")] : []) : []),
    ...(onLogs && c.id ? [{ label: "Logs", named: `Logs for ${c.name}`, danger: false, disabled: false, onSelect: () => onLogs(c) }] : []),
  ];
  // Where there isn't room for them beside the name and its status, as on a
  // phone, two buttons or more are in a menu: under the name, they made
  // every row twice as tall (#1138).
  const menu = actions.length > 1;
  const status = [c.project, c.status || c.state].filter(Boolean).join(" · ");
  const did = acting.done?.key === c.id ? acting.done.did : null;
  return (
    <li ref={ref} className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${inset ? "py-2.5 pr-5 pl-8 sm:pl-[4.25rem]" : "px-5 py-3"} ${menu ? "@max-md:py-2 @max-md:pr-2.5" : ""}`}>
      <Dot tone={toneOf(c)} />
      <div className="min-w-[10rem] flex-1">
        {/* Whole for a finger, which gets no tooltip: a tablet's upright cut
            it beside its buttons (#1476). */}
        <p className="text-sm text-ink-85 @max-md:line-clamp-2 @max-md:[overflow-wrap:anywhere] @md:not-pointer-coarse:truncate @md:pointer-coarse:[overflow-wrap:anywhere]" title={c.name}>
          {c.name}
        </p>
        <p className="text-xs text-ink-50 @max-md:truncate @md:not-pointer-coarse:truncate @md:pointer-coarse:[overflow-wrap:anywhere]" title={c.image || undefined}>
          {busy && last ? (
            DOING[last.action]
          ) : (
            <>
              {/* What was done, for a moment: a restart only changed the
                  status after it (#1138). On its own until the status is
                  read again: "Started · Exited (0) 1 hour ago". */}
              {did && <span className="font-medium text-status-up">{did}</span>}
              {did && c.status === last?.status ? null : did ? ` · ${status}` : status}
            </>
          )}
        </p>
      </div>
      {c.updateAvailable && <Pill tone="info">Update</Pill>}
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
          <RowMenu label={`More for ${c.name}`} actions={actions} />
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
  const rows = [...containers].sort((x, y) => place(x) - place(y));
  // One acted on stays where its row says what came of it, whatever's
  // looked for; and once it's well, it isn't gone from under the button that
  // was just pressed, as one far down the list would be.
  const held = (c: C) => c.id !== "" && (c.id === acting.failed || acting.busy.has(c.id) || c.id === acting.done?.key);
  const act = onAction && ((action: ContainerAction, c: C) => {
    if (!touched.has(c.id)) setTouched(new Map(touched).set(c.id, rankOf(c)));
    onAction(action, c);
  });
  const found = q ? rows.filter((c) => held(c) || [c.name, c.image, c.project].some((t) => t?.toLowerCase().includes(q))) : rows;
  const listed = all ? found : found.filter((c, i) => i < CONTAINERS_SHOWN || needsALook(c) || touched.has(c.id) || held(c));
  const capped = total > containers.length;
  return (
    <div className="@container">
      {long && (
        <div className={`border-b border-fg/[0.07] py-3 ${inset ? "pr-5 pl-8 sm:pl-[4.25rem]" : "px-5"}`}>
          <label className="block sm:max-w-64">
            <span className="sr-only">Filter containers</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter containers"
              className={`${controlClasses} w-full py-1.5 text-sm max-md:min-h-11`}
            />
          </label>
          <p role="status" className="sr-only">
            {q ? `${found.length} of ${containers.length} containers` : ""}
          </p>
        </div>
      )}
      <p role="status" className="sr-only">
        {acting.done?.said ?? ""}
      </p>
      {listed.length > 0 ? (
        <ul className="divide-y divide-fg/[0.07]">
          {listed.map((c) => (
            <ContainerRow key={c.id || c.name} container={c} acting={acting} startable={startable(c)} inset={inset} onAction={act} onLogs={onLogs} />
          ))}
        </ul>
      ) : (
        <EmptyRow>{q ? `No container matches “${query.trim()}”.` : "No containers."}</EmptyRow>
      )}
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
