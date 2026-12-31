// Typed client for Gluetun's control server (#205), the HTTP API of the VPN
// container qBittorrent is commonly run behind. Server-side only: calls
// happen inside admin-gated routes via the monitor cache, and the key never
// reaches the browser.
//
// The card answers "is the tunnel up, and where does it come out": the VPN's
// status, its public address and the port it forwards. Beside a qBittorrent
// integration it also guards it (lib/vpn-guard.ts): torrents moving while
// the tunnel is down, or from an address that isn't the VPN's, is the
// failure a healthy-looking qBittorrent hides.
//
// Since Gluetun 3.40 every route needs a role in its auth config
// (/gluetun/auth/config.toml), so the integration takes an API key, sent as
// X-API-Key. The role has to list the routes read here. An older Gluetun, or
// a role with auth "none", answers without one: the key may be left blank.

import {
  serviceBase,
  serviceRequest,
  notTheService,
  parseJson,
  throwForStatus,
  runProbe,
  type ProbeResult,
} from "./http";

export type GluetunConfig = { url: string; apiKey: string };

// What Gluetun guards (#205): the qBittorrent integration set to run behind
// it, as lib/monitor.ts reads it from that integration's own snapshot.
export type GuardedClient = {
  id: string;
  label: string;
  // Whether it is moving data right now, either way.
  transferring: boolean;
  // Its downloads and uploads in progress, moving or not.
  active: number;
  // The address the internet sees it at, as qBittorrent last detected it
  // (5.1 and later); null when it doesn't say.
  address: { v4: string | null; v6: string | null } | null;
  // The port it listens on for other clients (#802): "random" when it picks
  // one each time it starts, null when it couldn't be read. For an admin's
  // cards and pages: absent from what anyone else's are made of.
  listensOn?: number | "random" | null;
};

export type GluetunSnapshot = {
  // The VPN's status as Gluetun reports it: "running" or "stopped". Another
  // word (a future one) reads as "unknown", which is not up.
  tunnel: "running" | "stopped" | "unknown";
  // The address the tunnel comes out at; null while it is down or when the
  // key's role doesn't list the route.
  publicIp: string | null;
  // Where that is, as Gluetun looked it up: "Amsterdam, Netherlands".
  location: string | null;
  // The port the provider forwards, when port forwarding is on.
  forwardedPort: number | null;
  // All of them, where it forwards several.
  forwardedPorts?: number[];
  // Whether it forwards one couldn't be read: the key's role doesn't list the
  // route, or it didn't answer. Not the same as forwarding none.
  portUnread?: "refused" | "failed";
  // Attached by lib/monitor.ts when a qBittorrent runs behind this tunnel
  // and its own snapshot was read.
  guarding?: GuardedClient;
  // On its page, the name of that qBittorrent while it can't be read.
  guardingUnread?: string;
};

// --- Raw API shapes (only the fields the snapshot uses) ---

type RawStatus = { status?: string };
type RawPublicIp = { public_ip?: string; city?: string; region?: string; country?: string };
type RawPort = { port?: number; ports?: number[] };

const NOT_ALLOWED =
  "Not allowed: check the API key, and that its role in Gluetun's auth config lists GET /v1/vpn/status";

async function gluetunRequest(cfg: GluetunConfig, path: string): Promise<{ res: Response; text: string }> {
  const key = cfg.apiKey.trim();
  return serviceRequest(`${serviceBase(cfg.url)}${path}`, { headers: key ? { "X-API-Key": key } : {} });
}

// The VPN's status: the one read that has to work. Gluetun before 3.39 has
// it under /v1/openvpn/status only. Its shape tells Gluetun from some other
// service that speaks JSON (#1489).
async function readStatus(cfg: GluetunConfig): Promise<RawStatus> {
  let { res, text } = await gluetunRequest(cfg, "/v1/vpn/status");
  if (res.status === 404) ({ res, text } = await gluetunRequest(cfg, "/v1/openvpn/status"));
  throwForStatus(res, { 401: NOT_ALLOWED, 403: NOT_ALLOWED });
  const status = parseJson<RawStatus | null>(text);
  if (typeof status?.status !== "string") throw notTheService("Gluetun control server");
  return status;
}

// A read the card can do without: null when the route isn't there, isn't
// allowed to this key ("refused"), or fails. `paths` are tried in turn while
// each is missing (a route an older Gluetun names differently).
async function readOptional<T>(cfg: GluetunConfig, paths: string[]): Promise<{ value: T | null; unread?: "refused" | "failed" }> {
  for (const path of paths) {
    try {
      const { res, text } = await gluetunRequest(cfg, path);
      if (res.status === 404) continue;
      if (!res.ok) return { value: null, unread: res.status === 401 || res.status === 403 ? "refused" : "failed" };
      return { value: parseJson<T>(text) };
    } catch {
      break;
    }
  }
  return { value: null, unread: "failed" };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// Exported for the unit tests: fold the three reads into the snapshot.
export function mapGluetun(status: unknown, ip: unknown, port: unknown, portUnread?: GluetunSnapshot["portUnread"]): GluetunSnapshot {
  const s = text((status as RawStatus | null)?.status).toLowerCase();
  const tunnel: GluetunSnapshot["tunnel"] = s === "running" || s === "stopped" ? s : "unknown";
  const where = (ip ?? {}) as RawPublicIp;
  const publicIp = text(where.public_ip) || null;
  const place = [text(where.city) || text(where.region), text(where.country)].filter(Boolean).join(", ");
  const p = (port ?? {}) as RawPort;
  // Gluetun answers 0 while no port is forwarded.
  const ports = [...new Set([p.port, ...(Array.isArray(p.ports) ? p.ports : [])])].filter(
    (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n < 65536
  );
  return {
    tunnel,
    publicIp,
    location: publicIp && place ? place.slice(0, 80) : null,
    forwardedPort: ports[0] ?? null,
    ...(ports.length > 1 ? { forwardedPorts: ports.slice(0, 10) } : {}),
    ...(portUnread ? { portUnread } : {}),
  };
}

export async function getGluetunSnapshot(cfg: GluetunConfig): Promise<GluetunSnapshot> {
  const [status, ip, port] = await Promise.all([
    readStatus(cfg),
    readOptional<RawPublicIp>(cfg, ["/v1/publicip/ip"]),
    readOptional<RawPort>(cfg, ["/v1/portforward", "/v1/openvpn/portforwarded"]),
  ]);
  return mapGluetun(status, ip.value, port.value, port.unread);
}

// Fresh reachability check for the admin's "Test connection" button.
export async function probeGluetun(cfg: GluetunConfig): Promise<ProbeResult> {
  return runProbe("gluetun", async () => {
    return `Gluetun, tunnel ${(await readStatus(cfg)).status}`;
  });
}
