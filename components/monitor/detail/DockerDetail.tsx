"use client";

import { useRef, useState } from "react";
import type { DockerContainer, DockerDetail as DockerDetailData } from "@/lib/services/docker";
import { useConfirm } from "@/components/admin/Confirm";
import { fetchDockerLogs, useMonitorAction, useMonitorIntegration } from "../actions";
import { Section, Stat, StatGrid, TurnOnActions, UsageBar } from "../kit";
import { HistoryCharts } from "../kit/timeline";
import Containers, { RunningHint, type ContainerAction } from "./Containers";
import { LogModal } from "./PortainerDetail";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// A Docker host's page (#650), on the page kit: its containers, counted and
// listed, one failing its health check or that keeps restarting first. With actions on, each can be
// started, stopped or restarted (stop and restart confirmed) and its logs
// read. When the socket proxy refuses one, the error under the container
// names the setting that allows it.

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
  const { run, ...acting } = useMonitorAction(onActed);
  const integration = useMonitorIntegration();
  const [logTarget, setLogTarget] = useState<DockerContainer | null>(null);
  const [logs, setLogs] = useState("");
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  // A slow log lands only while it's still the one asked for last (#463).
  const logSeq = useRef(0);

  const onAction = async (action: ContainerAction, c: DockerContainer) => {
    if (acting.busy.has(c.id)) return;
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
    await run(c.id, { service: "docker", action, container: c.id }, `${action} ${c.name}`);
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
  // Paused, or restarting this once: neither running nor stopped, and not one
  // that keeps restarting, which its state doesn't tell.
  const waiting = data.containers.filter((c) => c.health === "restarting" && c.state !== "running").length;
  const between = t.total - t.running - t.stopped - waiting;
  const projects = new Set(data.containers.map((c) => c.project).filter(Boolean)).size;
  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Running"
          value={t.running}
          hint={<RunningHint total={t.total} restarting={t.restarting} between={between} />}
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
              // The cards' figures, which change with an action (#868).
              { key: "running", label: "Running", color: 3, now: t.running },
              { key: "unhealthy", label: "Unhealthy", color: "down", now: t.unhealthy },
              { key: "stopped", label: "Stopped", color: "muted", now: t.stopped },
            ],
            format: count,
          },
        ]}
      />

      <Section
        title="Containers"
        count={t.total}
        description={
          actionsAllowed ? (
            "Start, stop or restart a container, or read its logs."
          ) : (
            // The switch is in its settings, at Page and tile (#988).
            <TurnOnActions>to start, stop and restart containers and read their logs.</TurnOnActions>
          )
        }
        flush
      >
        <Containers
          containers={data.containers}
          total={t.total}
          acting={acting}
          figuresFrom={{ integration, reading: data }}
          onAction={actionsAllowed ? onAction : undefined}
          onLogs={actionsAllowed ? openLogs : undefined}
        />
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
