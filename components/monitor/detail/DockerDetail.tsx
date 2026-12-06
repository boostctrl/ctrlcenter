"use client";

import { useRef, useState } from "react";
import type { DockerContainer, DockerDetail as DockerDetailData } from "@/lib/services/docker";
import { Button } from "@/components/admin/ui";
import { useConfirm } from "@/components/admin/Confirm";
import { fetchDockerLogs, useMonitorAction, useMonitorIntegration } from "../actions";
import { Dot, EmptyRow, Section, Stat, StatGrid, UsageBar, type Tone } from "../kit";
import { HistoryCharts } from "../kit/timeline";
import { containerTone, LogModal } from "./PortainerDetail";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// A Docker host's page (#650), on the page kit: its containers, counted and
// listed, one failing its health check first. With actions on, each can be
// started, stopped or restarted (stop and restart confirmed) and its logs
// read. When the socket proxy refuses one, the error under the container
// names the setting that allows it.

const tone = (c: DockerContainer): Tone => (c.health === "unhealthy" ? "down" : containerTone(c.state));

function ContainerRow({
  container: c,
  actionsAllowed,
  busy,
  error,
  onAction,
  onLogs,
}: {
  container: DockerContainer;
  actionsAllowed: boolean;
  busy: boolean;
  error: string | null;
  onAction: (action: "start" | "stop" | "restart", c: DockerContainer) => void;
  onLogs: (c: DockerContainer) => void;
}) {
  const running = c.state === "running";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
      <Dot tone={tone(c)} />
      {/* Wide enough for a name and its status on a phone: the buttons wrap
          under it there, rather than cutting "(unhealthy)" off. */}
      <div className="min-w-[13rem] flex-1">
        <p className="truncate text-sm text-ink-85" title={c.name}>
          {c.name}
        </p>
        <p className="truncate text-xs text-ink-50" title={c.image || undefined}>
          {[c.project, c.status || c.state].filter(Boolean).join(" · ")}
        </p>
      </div>
      {actionsAllowed && c.id && (
        <span className="ml-auto flex shrink-0 gap-2">
          {running ? (
            <>
              <Button aria-label={`Restart ${c.name}`} variant="ghost" size="sm" disabled={busy} onClick={() => onAction("restart", c)}>
                Restart
              </Button>
              <Button aria-label={`Stop ${c.name}`} variant="danger" size="sm" disabled={busy} onClick={() => onAction("stop", c)}>
                Stop
              </Button>
            </>
          ) : (
            <Button aria-label={`Start ${c.name}`} variant="ghost" size="sm" disabled={busy} onClick={() => onAction("start", c)}>
              Start
            </Button>
          )}
          <Button aria-label={`Logs for ${c.name}`} variant="ghost" size="sm" onClick={() => onLogs(c)}>
            Logs
          </Button>
        </span>
      )}
      {error && (
        <p role="alert" className="basis-full pl-5 text-xs text-status-down">
          {error}
        </p>
      )}
    </li>
  );
}

export default function DockerDetail({
  data,
  actionsAllowed,
  onActed,
}: {
  data: DockerDetailData;
  actionsAllowed: boolean;
  onActed?: () => void;
}) {
  const confirm = useConfirm();
  const { busy, error, run } = useMonitorAction(onActed);
  const integration = useMonitorIntegration();
  // The container last acted on, whose row shows the action's error.
  const [acted, setActed] = useState<string | null>(null);
  const [logTarget, setLogTarget] = useState<DockerContainer | null>(null);
  const [logs, setLogs] = useState("");
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  // A slow log lands only while it's still the one asked for last (#463).
  const logSeq = useRef(0);

  const onAction = async (action: "start" | "stop" | "restart", c: DockerContainer) => {
    if (action !== "start") {
      const verb = action === "stop" ? "Stop" : "Restart";
      const ok = await confirm({
        title: `${verb} container`,
        message: `${verb} “${c.name}”?`,
        confirmLabel: verb,
        danger: action === "stop",
      });
      if (!ok) return;
    }
    setActed(c.id);
    await run(c.id, { service: "docker", action, container: c.id });
  };

  const openLogs = async (c: DockerContainer) => {
    const seq = ++logSeq.current;
    setLogTarget(c);
    setLogs("");
    setLogError(null);
    setLogLoading(true);
    const res = await fetchDockerLogs(integration, c.id);
    if (seq !== logSeq.current) return;
    setLogLoading(false);
    if (res.error) setLogError(res.error);
    else setLogs(res.logs ?? "");
  };

  const t = data.totals;
  const projects = new Set(data.containers.map((c) => c.project).filter(Boolean)).size;
  // One failing its health check first; the rest stay in name order.
  const rows = [...data.containers].sort((a, b) => Number(b.health === "unhealthy") - Number(a.health === "unhealthy"));
  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Running"
          value={t.running}
          hint={`of ${t.total} container${t.total === 1 ? "" : "s"}`}
          visual={<UsageBar ratio={t.total ? t.running / t.total : 0} tone="up" />}
        />
        <Stat label="Stopped" value={t.stopped} hint={t.stopped ? "Exited or never started" : "None stopped"} />
        <Stat
          label="Unhealthy"
          value={t.unhealthy}
          tone={t.unhealthy > 0 ? "down" : undefined}
          hint={t.unhealthy ? "Failing their health check" : "All health checks pass"}
        />
        <Stat label="Compose projects" value={projects} hint={data.version ? `Docker ${data.version}` : "Docker"} />
      </StatGrid>

      <HistoryCharts
        charts={[
          {
            title: "Containers",
            metrics: [
              { key: "running", label: "Running", color: 3 },
              { key: "unhealthy", label: "Unhealthy", color: "down" },
              { key: "stopped", label: "Stopped", color: "muted" },
            ],
            format: count,
          },
        ]}
      />

      <Section
        title="Containers"
        count={t.total}
        description={
          actionsAllowed
            ? "Start, stop or restart a container, or read its logs."
            : "Turn on actions for this integration in Settings to start, stop and restart containers and read their logs."
        }
        flush
      >
        {rows.length > 0 ? (
          <>
            <ul className="divide-y divide-fg/[0.07]">
              {rows.map((c) => (
                <ContainerRow
                  key={c.id || c.name}
                  container={c}
                  actionsAllowed={actionsAllowed}
                  busy={busy === c.id}
                  error={acted === c.id && busy !== c.id ? error : null}
                  onAction={onAction}
                  onLogs={openLogs}
                />
              ))}
            </ul>
            {t.total > rows.length && (
              <p className="border-t border-fg/[0.07] px-5 py-3 text-xs text-ink-50">
                The first {rows.length} of {t.total}, by name.
              </p>
            )}
          </>
        ) : (
          <EmptyRow>No containers.</EmptyRow>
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
