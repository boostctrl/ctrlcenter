"use client";

import Link from "next/link";
import { integrationPath } from "@/lib/admin-nav";
import type { GluetunSnapshot } from "@/lib/services/gluetun";
import { guardVerdict, sameAddress } from "@/lib/vpn-guard";
import { List, Notices, Row, Section, Stat, StatGrid, type Tone } from "../kit";

// Gluetun's page (#205), on the page kit (#508): whether the tunnel is up,
// where it comes out and the port it forwards, and the guard: what the
// qBittorrent behind it is doing, and whether it comes out at the VPN's
// address. Torrents moving while the tunnel is down, or from another
// address, lead the page.

const LEVEL_TONE: Record<ReturnType<typeof guardVerdict>["level"], Tone> = { ok: "up", warn: "warn", bad: "down" };

export default function GluetunDetail({ data }: { data: GluetunSnapshot }) {
  const verdict = guardVerdict(data);
  const client = data.guarding;
  const up = data.tunnel === "running";
  const same = sameAddress(data);
  const theirs = client?.address ? (client.address.v4 ?? client.address.v6) : null;

  return (
    <div className="flex flex-col gap-6">
      {verdict.level !== "ok" && (
        <Section title="Guard" flush>
          <Notices
            items={[
              {
                tone: LEVEL_TONE[verdict.level],
                label: verdict.unguarded ? "No VPN" : verdict.exposed ? "Exposed" : verdict.level === "bad" ? "Down" : "Check",
                message: `${verdict.headline}. ${verdict.detail}`,
              },
            ]}
          />
        </Section>
      )}

      <StatGrid>
        <Stat
          label="Tunnel"
          value={up ? "Up" : data.tunnel === "stopped" ? "Down" : "Unknown"}
          tone={up ? "up" : "down"}
          hint={up ? "Gluetun reports the VPN running" : "Gluetun reports the VPN stopped"}
        />
        <Stat
          label="Comes out at"
          value={<span className="truncate text-xl">{data.publicIp ?? "—"}</span>}
          hint={data.publicIp ? (data.location ?? "The address the internet sees") : up ? "Not read: the key's role needs GET /v1/publicip/ip" : "No address while the tunnel is down"}
        />
        <Stat
          label="Forwarded port"
          value={data.forwardedPort ?? "—"}
          hint={data.forwardedPort ? "Open to the internet through the VPN" : "No port is forwarded"}
        />
        <Stat
          label="Guard"
          value={!client ? (data.guardingUnread ? "Unknown" : "Off") : verdict.level === "ok" ? "Holding" : verdict.level === "warn" ? "Check" : "Broken"}
          tone={!client ? (data.guardingUnread ? "warn" : "muted") : LEVEL_TONE[verdict.level]}
          hint={client ? `Watching ${client.label}` : data.guardingUnread ? `${data.guardingUnread} can't be read just now` : "No qBittorrent is set to run behind it"}
        />
      </StatGrid>

      <Section
        title="What it guards"
        description={
          client
            ? "The qBittorrent set to run behind this tunnel, and whether it reaches the internet through it."
            : data.guardingUnread
              ? `${data.guardingUnread} is set to run behind this tunnel, and can't be read just now, so nothing here says whether it's moving data or from where.`
            : "Set the qBittorrent that runs behind this tunnel in its settings (Configure, on the Integrations page) and this page says when it moves data without the VPN."
        }
        flush={!!client}
      >
        {client && (
          <List>
            <Row
              primary={
                <Link href={integrationPath(client.id)} className="hover:underline">
                  {client.label}
                </Link>
              }
              secondary={
                // What it counts, named (#733): the deck's "downloading"
                // leaves out seeding and stalled torrents. Stalled ones
                // count here, as the guard's (#722), so they're named too.
                client.transferring
                  ? `Moving data · ${client.active} downloading, stalled or seeding`
                  : client.active > 0
                    ? `${client.active} downloading, stalled or seeding, nothing moving right now`
                    : "Idle"
              }
              trailing={
                <span className={same === false ? (client.transferring ? "text-status-down" : "text-status-warning") : undefined}>
                  {theirs ?? "address not reported"}
                </span>
              }
            />
            <Row
              primary="Its address and the VPN's"
              secondary={
                same === true
                  ? "The same: its traffic comes out through the tunnel."
                  : same === false
                    ? client.transferring
                      ? "Different while it is moving data: it is reaching the internet some other way."
                      : "Different, but it isn't moving data, and it reports the address it last detected."
                    : !up
                      ? "Not compared while the tunnel is down."
                      : "Can't be compared: qBittorrent 5.1 and later report their own address, once they have detected it."
              }
              trailing={same === true ? "Match" : same === false ? "Mismatch" : "—"}
            />
          </List>
        )}
      </Section>
    </div>
  );
}
