"use client";

import Link from "next/link";
import { integrationPath } from "@/lib/admin-nav";
import type { GluetunSnapshot } from "@/lib/services/gluetun";
import { guardVerdict, portReaches, portsForwarded, portTrouble, sameAddress } from "@/lib/vpn-guard";
import { List, Notices, Row, Section, Stat, StatGrid, type Tone } from "../kit";

// Gluetun's page (#205), on the page kit (#508): whether the tunnel is up,
// where it comes out and the port it forwards, and the guard: what the
// qBittorrent behind it is doing, and whether it comes out at the VPN's
// address. Torrents moving while the tunnel is down, or from another
// address, lead the page. And whether the port it listens on is the one that's
// forwarded (#802), as others can't connect to it otherwise: worth a look, and
// nothing the guard is about.

const LEVEL_TONE: Record<ReturnType<typeof guardVerdict>["level"], Tone> = { ok: "up", warn: "warn", bad: "down" };

export default function GluetunDetail({ data }: { data: GluetunSnapshot }) {
  const verdict = guardVerdict(data);
  const client = data.guarding;
  const up = data.tunnel === "running";
  const same = sameAddress(data);
  const theirs = client?.address ? (client.address.v4 ?? client.address.v6) : null;
  const reaches = portReaches(data);
  const listens = client?.listensOn;
  const ports = portsForwarded(data);
  const trouble = portTrouble(data);
  // Whether one is forwarded isn't known, which isn't the same as none.
  const portHint = data.portUnread
    ? data.portUnread === "refused"
      ? "Not read: the key's role needs GET /v1/portforward"
      : "Gluetun didn't say just now"
    : !up
      ? ports.length > 0
        ? "Not open while the tunnel is down"
        : "None while the tunnel is down"
      : ports.length === 0
        ? "No port is forwarded"
        : reaches === null
          ? "Open to the internet through the VPN"
          : listens === "random"
            ? `${client?.label} listens on another`
            : reaches && ports.length === 1
              ? `${client?.label} listens on it`
              : `${client?.label} listens on ${listens}`;

  return (
    <div className="flex flex-col gap-6">
      {(verdict.level !== "ok" || reaches === false) && (
        <Section title={verdict.level !== "ok" ? "Guard" : "Forwarded port"} flush>
          <Notices
            items={[
              ...(verdict.level !== "ok"
                ? [
                    {
                      tone: LEVEL_TONE[verdict.level],
                      label: verdict.unguarded ? "No VPN" : verdict.exposed ? "Exposed" : verdict.level === "bad" ? "Down" : "Check",
                      message: `${verdict.headline}. ${verdict.detail}`,
                    },
                  ]
                : []),
              ...(trouble ? [{ tone: "warn" as const, message: trouble.says, detail: trouble.fix }] : []),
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
          label={ports.length > 1 ? "Forwarded ports" : "Forwarded port"}
          value={ports.length > 0 ? ports.join(", ") : data.portUnread ? "Unknown" : "—"}
          tone={reaches === false || data.portUnread ? "warn" : undefined}
          hint={portHint}
        />
        <Stat
          label="Guard"
          value={!client ? (data.guardingUnread ? "Unknown" : "Off") : verdict.level === "ok" ? "Holding" : verdict.level === "warn" ? "Check" : "Broken"}
          tone={!client ? (data.guardingUnread ? "warn" : "muted") : LEVEL_TONE[verdict.level]}
          hint={client ? (verdict.level === "ok" && same ? `No leak seen from ${client.label}` : `Watching ${client.label}`) : data.guardingUnread ? `${data.guardingUnread} can't be read just now` : "No qBittorrent is set to run behind it"}
        />
      </StatGrid>

      <Section
        title="What it guards"
        description={
          client
            ? "The qBittorrent set to run behind this tunnel, and whether it reaches the internet through it. No other download client is watched."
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
            {listens !== undefined && (
              <Row
                primary="The port it listens on"
                secondary={
                  listens === null
                    ? "Not read just now: its settings didn't come back."
                    : !up
                      ? "Not compared while the tunnel is down."
                      : data.portUnread
                        ? "Not compared: the VPN's port couldn't be read."
                        : reaches === null
                          ? "The VPN forwards no port, so others can't connect to it, and downloads can be slower."
                          : reaches
                            ? `${ports.length > 1 ? "One" : "The one"} the VPN forwards: others can connect to it.`
                            : `Not ${ports.length > 1 ? "one" : "the one"} the VPN forwards, ${ports.join(" or ")}: others can't connect to it.`
                }
                trailing={
                  <span className={reaches === false ? "text-status-warning" : undefined}>{listens === "random" ? "a random one" : (listens ?? "—")}</span>
                }
              />
            )}
          </List>
        )}
      </Section>
    </div>
  );
}
