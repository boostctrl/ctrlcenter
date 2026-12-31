"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PortainerContainer, PortainerDetail as PortainerDetailData, PortainerEndpoint } from "@/lib/services/portainer";
import { formatBytes } from "@/lib/format";
import { PORTAINER_CONTAINER_CAP } from "@/lib/services/ids";
import { Button } from "@/components/admin/ui";
import { useConfirm } from "@/components/admin/Confirm";
import { fetchContainerLogs, fetchContainers, useMonitorAction, useMonitorIntegration } from "../actions";
import { containersWrong, keepRestarting } from "../container-words";
import { Dialog, Donut, EmptyRow, Glyph, LINE_FIT, List, NAME_FIT, Row, GlyphBubble, Pill, Section, Stat, StatGrid, TurnOnActions, UsageBar } from "../kit";
import { HistoryCharts } from "../kit/timeline";
import Containers, { RunningHint, type ContainerAction } from "./Containers";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// Portainer's page (#514), on the page kit (#508): container counts across
// every environment, then each environment with its tallies. With actions
// on (#203), an environment opens to its containers, which can be started,
// stopped or restarted (stop and restart confirmed) and their logs read.

// Read-only, scrollable, capped log tail, in the kit's dialog (portaled to
// the body: a card is a glass surface, which would otherwise trap it).
// Docker's page (#650) shows its logs in it too.
export function LogModal({
  name,
  logs,
  loading,
  error,
  onClose,
}: {
  name: string;
  logs: string;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      title={`Logs — ${name}`}
      wide
      onClose={onClose}
      initialFocus={closeRef}
      actions={
        <Button ref={closeRef} variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading ? (
        <p className="text-sm text-ink-50">Loading…</p>
      ) : error ? (
        <p className="text-sm text-status-down">{error}</p>
      ) : (
        <pre className="min-h-0 flex-1 overflow-auto rounded-lg bg-black/70 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-neutral-200">
          {logs.trim() ? logs : "No log output."}
        </pre>
      )}
    </Dialog>
  );
}

// "12 containers · 31 images · Docker 27.3.1 · 16 CPUs · 64 GiB"
function environmentLine(e: PortainerEndpoint, r: PortainerDetailData["resources"][number] | undefined): string {
  return [
    `${e.total} container${e.total === 1 ? "" : "s"}`,
    r?.images ? `${r.images} images` : "",
    r?.dockerVersion ? `Docker ${r.dockerVersion}` : "",
    r?.cpus ? `${r.cpus} CPUs` : "",
    r?.memory ? formatBytes(r.memory) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// An environment's tallies as chips.
function Tallies({ endpoint }: { endpoint: PortainerEndpoint }) {
  if (!endpoint.hasSnapshot)
    return (
      <span className="ml-auto">
        <Pill>No snapshot</Pill>
      </span>
    );
  return (
    <span className="ml-auto flex flex-wrap justify-end gap-1.5">
      <Pill tone="up">{endpoint.running} running</Pill>
      {endpoint.stopped > 0 && <Pill>{endpoint.stopped} stopped</Pill>}
      {endpoint.unhealthy > 0 && <Pill tone="down">{endpoint.unhealthy} unhealthy</Pill>}
      {endpoint.restarting && <Pill tone="down">{keepRestarting(endpoint.restarting)}</Pill>}
    </span>
  );
}

export default function PortainerDetail({
  data,
  actionsAllowed,
  onActed,
}: {
  data: PortainerDetailData;
  actionsAllowed: boolean;
  onActed?: () => void;
}) {
  const confirm = useConfirm();
  const { run, ...acting } = useMonitorAction(onActed);
  const integration = useMonitorIntegration();

  const [expanded, setExpanded] = useState<number | null>(null);
  const [containers, setContainers] = useState<PortainerContainer[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [logTarget, setLogTarget] = useState<PortainerContainer | null>(null);
  const [logs, setLogs] = useState("");
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  // The environment whose list is on screen, and a counter over list and log
  // loads: a reply lands only while it is still the latest for what's open,
  // so a slow environment's list can't fill another's row (and its buttons
  // act on the wrong environment), nor a slow log another container's
  // modal (#463).
  const shown = useRef<number | null>(null);
  // The environment `containers` was read from, once it was.
  const listed = useRef<number | null>(null);
  const listSeq = useRef(0);
  const logSeq = useRef(0);

  const loadContainers = useCallback(
    async (endpointId: number, again = false) => {
      // An action's reload for an environment closed since doesn't take over.
      if (shown.current !== endpointId) return;
      const seq = ++listSeq.current;
      if (!again) {
        setLoadingList(true);
        setListError(null);
      }
      const res = await fetchContainers(integration, endpointId);
      if (seq !== listSeq.current || shown.current !== endpointId) return;
      setLoadingList(false);
      if (!res.error) {
        listed.current = endpointId;
        setListError(null);
        setContainers(res.containers ?? []);
      } else if (!again || listed.current !== endpointId) setListError(res.error);
    },
    [integration]
  );

  // The open environment's list is read again each time the page's numbers
  // are: a container stopped elsewhere stayed "Up 2 hours" beside them. One
  // that couldn't be read is too (#1138): opened in an outage, the page went
  // back to Live with "Couldn't connect" still in the open environment. What's
  // there stays until there's an answer.
  const readFor = useRef(data);
  useEffect(() => {
    if (readFor.current === data) return;
    readFor.current = data;
    if (expanded === null) return;
    const raf = requestAnimationFrame(() => void loadContainers(expanded, true));
    return () => cancelAnimationFrame(raf);
  }, [data, expanded, loadContainers]);

  // Open the first environment that can open, so the page starts on real
  // containers rather than a column of closed rows (#234). Once only: a later
  // poll or a manual close must stick.
  const autoExpanded = useRef(false);
  useEffect(() => {
    if (autoExpanded.current || !actionsAllowed) return;
    const first = data.endpoints.find((e) => e.hasSnapshot && e.id > 0);
    if (!first) return;
    autoExpanded.current = true;
    const raf = requestAnimationFrame(() => {
      shown.current = first.id;
      setExpanded(first.id);
      loadContainers(first.id);
    });
    return () => cancelAnimationFrame(raf);
  }, [actionsAllowed, data, loadContainers]);

  const toggle = (endpointId: number) => {
    if (expanded === endpointId) {
      shown.current = null;
      listSeq.current++;
      setLoadingList(false);
      setExpanded(null);
      return;
    }
    shown.current = endpointId;
    listed.current = null;
    setExpanded(endpointId);
    setContainers([]);
    loadContainers(endpointId);
  };

  const onAction = async (endpointId: number, action: ContainerAction, c: PortainerContainer) => {
    if (acting.busy.has(c.id)) return;
    if (action !== "start") {
      const ok = await confirm({
        title: `${action === "stop" ? "Stop" : "Restart"} container`,
        message: `${action === "stop" ? "Stop" : "Restart"} “${c.name}”?`,
        confirmLabel: action === "stop" ? "Stop" : "Restart",
        danger: action === "stop",
      });
      if (!ok) return;
    }
    const done = await run(c.id, { service: "portainer", action, endpoint: endpointId, container: c.id }, `${action} ${c.name}`);
    // The open list shows the new state; the snapshot refetch (onActed)
    // updates the environment tallies.
    if (done) loadContainers(endpointId);
  };

  const openLogs = async (endpointId: number, c: PortainerContainer) => {
    const seq = ++logSeq.current;
    setLogTarget(c);
    setLogs("");
    setLogError(null);
    setLogLoading(true);
    const res = await fetchContainerLogs(integration, endpointId, c.id);
    if (seq !== logSeq.current) return;
    setLogLoading(false);
    if (res.error) setLogError(res.error);
    else setLogs(res.logs ?? "");
  };

  const t = data.totals;
  // Neither running nor stopped: those that keep restarting (#1528), and the
  // rest, paused or restarting this once.
  const restarting = t.restarting ?? 0;
  const between = Math.max(0, t.total - t.running - t.stopped - restarting);
  // Whether the container an action failed on has its row on screen, to say
  // it there. `containers` keeps the last list after its environment closes.
  const failedShown = expanded !== null && !listError && containers.some((c) => c.id === acting.failed);
  const noSnapshot = data.endpoints.filter((e) => !e.hasSnapshot).length;
  const resourcesOf = (id: number) => data.resources.find((r) => r.endpointId === id);
  const images = data.resources.reduce((sum, r) => sum + r.images, 0);
  const volumes = data.resources.reduce((sum, r) => sum + r.volumes, 0);
  const activeStacks = data.stacks.filter((st) => st.active).length;
  return (
    <div className="flex flex-col gap-6">
      <StatGrid six>
        <Stat
          label="Running"
          value={t.running}
          hint={<RunningHint total={t.total} restarting={restarting} between={between} />}
          visual={<UsageBar ratio={t.total ? t.running / t.total : 0} tone="up" />}
        />
        <Stat label="Stopped" value={t.stopped} hint={t.stopped ? "Exited or created" : "None stopped"} />
        <Stat
          label="Unhealthy"
          value={t.unhealthy}
          tone={t.unhealthy > 0 ? "down" : undefined}
          hint={t.unhealthy ? "Failing their health check" : "All health checks pass"}
        />
        <Stat
          label="Environments"
          value={data.endpoints.length}
          hint={noSnapshot ? `${noSnapshot} without a snapshot` : "All reporting"}
        />
        <Stat label="Stacks" value={data.stacks.length} hint={data.stacks.length ? `${activeStacks} active` : "None deployed"} />
        <Stat label="Images" value={images} hint={`${volumes} volume${volumes === 1 ? "" : "s"}`} />
      </StatGrid>

      <HistoryCharts
        charts={[
          {
            title: "Containers",
            metrics: [
              // The cards' figures, which change with an action (#868).
              { key: "running", label: "Running", color: 3, now: t.running },
              { key: "unhealthy", label: "Unhealthy", color: "down", now: t.unhealthy },
              { key: "stopped", label: "Stopped", color: "muted", now: t.stopped },
            ],
            format: count,
          },
        ]}
      />

      {t.total > 0 && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Section title="Containers" description="Across every environment.">
            <Donut
              label="Containers by state"
              center={String(t.total)}
              caption="containers"
              parts={[
                { label: "Running", value: Math.max(0, t.running - t.unhealthy), color: 3 },
                { label: "Unhealthy", value: t.unhealthy, color: "down" },
                ...(restarting > 0 ? [{ label: "Keep restarting", value: restarting, color: "warn" as const }] : []),
                { label: "Stopped", value: t.stopped, color: "muted" },
                // Created, paused or restarting this once: the rest of the total.
                ...(between > 0 ? [{ label: "Other", value: between, color: 4 as const }] : []),
              ]}
            />
          </Section>
          <Section title="Stacks" count={data.stacks.length} flush>
            {data.stacks.length > 0 ? (
              <List>
                {data.stacks.map((st) => (
                  <Row
                    key={`${st.environment}-${st.name}`}
                    leading={<GlyphBubble name="box" tone={st.active ? "muted" : "muted"} />}
                    primary={st.name}
                    title={st.name}
                    secondary={[st.environment, st.kind].filter(Boolean).join(" · ")}
                    trailing={<Pill tone={st.active ? "up" : "muted"}>{st.active ? "Active" : "Inactive"}</Pill>}
                  />
                ))}
              </List>
            ) : (
              <EmptyRow>No stacks, or this key can&apos;t list them.</EmptyRow>
            )}
          </Section>
        </div>
      )}

      <Section
        title="Environments"
        count={data.endpoints.length}
        description={
          // Said in the container's row (#869), or here when it isn't on
          // show: its environment closed, or its list loading or failed.
          acting.error && !failedShown ? (
            <span role="alert" className="text-status-down">
              {acting.error}
            </span>
          ) : actionsAllowed ? (
            "Open an environment to see its containers."
          ) : (
            // The switch is in its settings, at Page and tile (#988).
            <TurnOnActions>to see each environment&apos;s containers and start, stop or restart them.</TurnOnActions>
          )
        }
        flush
      >
        {data.endpoints.length > 0 ? (
          <ul className="divide-y divide-fg/[0.07]">
            {data.endpoints.map((e, i) => {
              // Only Docker environments (with a snapshot) and a real id open.
              const expandable = actionsAllowed && e.hasSnapshot && e.id > 0;
              const isOpen = expandable && expanded === e.id;
              const head = (
                <>
                  <GlyphBubble name="server" tone={containersWrong(e) ? "down" : "muted"} />
                  {/* Wide enough for its name and line on a phone: the tallies
                      wrap under it there, rather than squeezing the name to
                      "l…" (#751). */}
                  <div className="min-w-[13rem] flex-1">
                    <p className={`text-sm text-ink-85 ${NAME_FIT}`} title={e.name}>
                      {e.name}
                    </p>
                    <p className={`text-xs text-ink-50 ${LINE_FIT}`}>
                      {e.hasSnapshot ? environmentLine(e, resourcesOf(e.id)) : "Not a Docker environment, or not reporting"}
                    </p>
                  </div>
                  <Tallies endpoint={e} />
                </>
              );
              return (
                <li key={`${e.id}-${e.name}-${i}`}>
                  {expandable ? (
                    <button
                      type="button"
                      onClick={() => toggle(e.id)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center gap-x-3 px-5 py-3 text-left transition-colors hover:bg-fg/[0.03]"
                    >
                      {/* The tallies wrap, not the arrow: with four of them it
                          had a line of its own on a phone. */}
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{head}</span>
                      <span className={`shrink-0 text-ink-45 transition-transform ${isOpen ? "rotate-90" : ""}`}>
                        <Glyph name="chevron" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">{head}</div>
                  )}
                  {isOpen && (
                    <div className="border-t border-fg/[0.07] bg-fg/[0.02]">
                      {/* A list read again after an action stays while it's
                          read, with what was looked for in it (#1138). */}
                      {loadingList && containers.length === 0 ? (
                        <p className="py-3 pl-8 text-xs text-ink-50 sm:pl-[4.25rem]">Loading…</p>
                      ) : listError ? (
                        <p className="py-3 pl-8 text-xs text-status-down sm:pl-[4.25rem]">{listError}</p>
                      ) : containers.length > 0 ? (
                        <Containers
                          inset
                          containers={containers}
                          // Portainer counts now and then, and this list is
                          // read live: its count says more only when the
                          // list was cut.
                          total={containers.length < PORTAINER_CONTAINER_CAP ? containers.length : Math.max(e.total, containers.length)}
                          acting={acting}
                          figuresFrom={{ integration, endpoint: e.id, reading: data }}
                          onAction={(action, c) => onAction(e.id, action, c)}
                          onLogs={(c) => openLogs(e.id, c)}
                        />
                      ) : (
                        <p className="py-3 pl-8 text-xs text-ink-50 sm:pl-[4.25rem]">No containers.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyRow>No environments.</EmptyRow>
        )}
      </Section>

      {logTarget && (
        <LogModal
          name={logTarget.name}
          logs={logs}
          loading={logLoading}
          error={logError}
          onClose={() => {
            logSeq.current++;
            setLogTarget(null);
          }}
        />
      )}
    </div>
  );
}
