// The VPN guard's verdict (#205): what a Gluetun tunnel and the qBittorrent
// behind it add up to. A qBittorrent that looks healthy while its VPN is
// down, or while it reaches the internet from another address, is the
// failure this is for. A plain function of the snapshot, shared by the card,
// the page and the alerts, so the three never disagree. Imports types only:
// the card is a client component.
import type { GluetunSnapshot } from "./services/gluetun";

export type GuardLevel = "ok" | "warn" | "bad";

export type GuardVerdict = {
  level: GuardLevel;
  // The tunnel in two words, and what follows from it in a sentence.
  headline: string;
  detail: string;
  // The client's address isn't the VPN's while it is moving data: it is
  // reaching the internet some other way.
  exposed: boolean;
  // Moving data while the tunnel is down.
  unguarded: boolean;
  // Whether the two addresses could be compared at all, and matched.
  compared: boolean;
};

const isV6 = (ip: string) => ip.includes(":");

// Whether the client's address is the tunnel's: true or false when both say
// one of the same kind, null when they can't be compared (the client doesn't
// report one, or only of the other kind).
export function sameAddress(d: Pick<GluetunSnapshot, "publicIp" | "guarding">): boolean | null {
  const mine = d.publicIp?.trim().toLowerCase();
  const theirs = d.guarding?.address;
  if (!mine || !theirs) return null;
  const other = (isV6(mine) ? theirs.v6 : theirs.v4)?.trim().toLowerCase();
  return other ? other === mine : null;
}

// Whether the client can be reached through the VPN (#802): the port it
// listens on is one the provider forwards. Null when that isn't known: no
// tunnel, no port forwarded, or a client that didn't say. Gluetun can send a
// forwarded port on to another, and says not to for a torrent client, which
// tells others the port it listens on.
type Ports = Pick<GluetunSnapshot, "tunnel" | "forwardedPort" | "forwardedPorts" | "guarding">;
export const portsForwarded = (d: Pick<GluetunSnapshot, "forwardedPort" | "forwardedPorts">): number[] => d.forwardedPorts ?? (d.forwardedPort === null ? [] : [d.forwardedPort]);
export function portReaches(d: Ports): boolean | null {
  const port = d.guarding?.listensOn;
  const forwarded = portsForwarded(d);
  if (d.tunnel !== "running" || port === undefined || port === null || forwarded.length === 0) return null;
  return port !== "random" && forwarded.includes(port);
}

// The client that can't be, as an admin's cards and both pages say it, and what
// to set, by the names its options have.
export function portTrouble(d: Ports): { says: string; fix: string } | null {
  if (portReaches(d) !== false) return null;
  const { label, listensOn } = d.guarding!;
  const ports = portsForwarded(d);
  const random = listensOn === "random";
  return {
    says: `The VPN forwards ${ports.join(" and ")}, and ${label} listens on ${random ? "another port each time it starts" : listensOn}, so others can't connect to it, and downloads can be slower.`,
    fix: `In ${label}'s options, under Connection, set "Port used for incoming connections" to ${ports.join(" or ")}${random ? `, and turn off "Use different port on each startup" if it's there` : ""}. The VPN may forward another port the next time it connects, and this says so then.`,
  };
}

export function guardVerdict(d: GluetunSnapshot): GuardVerdict {
  const client = d.guarding;
  const up = d.tunnel === "running";
  const same = sameAddress(d);
  if (!up) {
    const unguarded = client?.transferring === true;
    return {
      level: "bad",
      headline: d.tunnel === "stopped" ? "Tunnel down" : "Tunnel state unknown",
      detail: unguarded
        ? `${client.label} is moving data while the VPN is down.`
        : client
          ? `${client.label} has no way out until it is back.`
          : "Nothing behind it can reach the internet until it is back.",
      exposed: false,
      unguarded,
      compared: false,
    };
  }
  // qBittorrent reports the address it last detected, which trails a change
  // of exit by a few minutes and stands still while nothing is moving: a
  // difference only means something while it is transferring.
  if (client && same === false) {
    const exposed = client.transferring;
    return {
      level: exposed ? "bad" : "warn",
      headline: "Tunnel up",
      detail: exposed
        ? `${client.label} is moving data from an address that isn't the VPN's.`
        : `${client.label} last saw itself at another address. It isn't moving data now, so that may be out of date.`,
      exposed,
      unguarded: false,
      compared: true,
    };
  }
  return {
    level: "ok",
    headline: "Tunnel up",
    detail: !client
      ? "The VPN is connected."
      : same === true
        ? `${client.label} comes out at the VPN's address.`
        : `${client.label} is behind it. It doesn't report its own address (qBittorrent 5.1 and later do), so the two can't be compared.`,
    exposed: false,
    unguarded: false,
    compared: same === true,
  };
}
