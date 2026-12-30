// Typed client for Nginx Proxy Manager's API (#653). Server-side only: calls
// happen inside admin-gated routes via the monitor cache and discovery, and
// the sign-in never reaches the browser. NPM signs a user in by email and
// password (POST /api/tokens) for a token good for a day, kept here until
// it's near its end; an account with two-factor on can't be used.
//
// The tile answers "is the proxy healthy, and is a certificate about to
// lapse"; the page lists each proxy host and certificate. Discovery (#542)
// reads the proxy hosts to offer a service found at its domain. Read-only.

import { ServiceError, serviceBase, serviceRequest, parseJson, throwForStatus, runProbe, type ProbeResult } from "./http";
import { createHash } from "node:crypto";
import { globalSingleton } from "../singleton";

export type NpmConfig = { url: string; username: string; password: string };

export type NpmProxyHost = {
  id: number;
  domains: string[];
  forwardScheme: "http" | "https";
  forwardHost: string;
  forwardPort: number;
  // Forces https, so its address is https:// (one without a certificate is
  // reached over http).
  https: boolean;
  enabled: boolean;
  // Whether nginx took its configuration; null when NPM didn't say.
  online: boolean | null;
  // Behind an access list (a sign-in or address rule of NPM's own).
  restricted: boolean;
};

export type NpmCertificate = {
  id: number;
  name: string;
  domains: string[];
  // Epoch ms; null when NPM didn't say.
  expiresAt: number | null;
  provider: string;
};

export type NpmSnapshot = {
  hosts: number;
  enabled: number;
  // Hosts nginx refused the configuration of.
  offline: number;
  certificates: number;
  // Certificates within EXPIRING_DAYS of their end, and past it.
  expiring: number;
  expired: number;
  // The certificate that ends next.
  soonest: { name: string; expiresAt: number } | null;
  // When each one ends, for the alert that watches them (#1443). Absent when
  // NPM's certificates couldn't be read, which is no reading for it.
  certificateEnds?: { id: number; name: string; expiresAt: number }[];
};

export type NpmDetail = NpmSnapshot & { version: string; proxyHosts: NpmProxyHost[]; certificateList: NpmCertificate[] };

export const NPM_EXPIRING_DAYS = 14;
export const NPM_HOST_CAP = 200;
const DAY = 86_400_000;

// --- Raw API shapes (only the fields read). NPM's switches come back as
// true/false or 1/0, depending on the path. ---

type RawHost = {
  id?: unknown;
  domain_names?: unknown;
  forward_scheme?: unknown;
  forward_host?: unknown;
  forward_port?: unknown;
  ssl_forced?: unknown;
  certificate_id?: unknown;
  enabled?: unknown;
  access_list_id?: unknown;
  meta?: { nginx_online?: unknown } | null;
};
type RawCertificate = { id?: unknown; nice_name?: unknown; domain_names?: unknown; expires_on?: unknown; provider?: unknown };

const flag = (v: unknown) => v === true || v === 1 || v === "1";
const str = (v: unknown, max = 255) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);
const domains = (v: unknown) => (Array.isArray(v) ? v.map((d) => str(d, 253).toLowerCase()).filter(Boolean).slice(0, 20) : []);

// NPM writes an expiry as "2026-12-24 04:17:54" (UTC, no zone) or as ISO.
export function npmTime(v: unknown): number | null {
  const s = str(v, 40);
  if (!s) return null;
  const t = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? `${s.replace(" ", "T")}Z` : s);
  return Number.isFinite(t) ? t : null;
}

export function mapNpmHosts(raw: unknown): NpmProxyHost[] {
  return (Array.isArray(raw) ? (raw as RawHost[]) : []).slice(0, NPM_HOST_CAP).flatMap((h): NpmProxyHost[] => {
    const id = int(h?.id);
    const port = int(h?.forward_port);
    const names = domains(h?.domain_names);
    if (id === null || names.length === 0) return [];
    const certificate = int(h.certificate_id);
    const online = h.meta && typeof h.meta === "object" && "nginx_online" in h.meta ? flag(h.meta.nginx_online) : null;
    return [
      {
        id,
        domains: names,
        forwardScheme: str(h.forward_scheme) === "https" ? "https" : "http",
        forwardHost: str(h.forward_host).toLowerCase(),
        forwardPort: port !== null && port > 0 && port < 65536 ? port : 80,
        https: certificate !== null && certificate > 0,
        enabled: h.enabled === undefined ? true : flag(h.enabled),
        online,
        restricted: (int(h.access_list_id) ?? 0) > 0,
      },
    ];
  });
}

export function mapNpmCertificates(raw: unknown): NpmCertificate[] {
  return (Array.isArray(raw) ? (raw as RawCertificate[]) : []).slice(0, NPM_HOST_CAP).flatMap((c): NpmCertificate[] => {
    const id = int(c?.id);
    if (id === null) return [];
    const names = domains(c.domain_names);
    return [{ id, name: str(c.nice_name, 200) || names.join(", ") || `Certificate ${id}`, domains: names, expiresAt: npmTime(c.expires_on), provider: str(c.provider, 40) }];
  });
}

// `read` is null when the certificates couldn't be.
export function npmSummary(hosts: NpmProxyHost[], read: NpmCertificate[] | null, now = Date.now()): NpmSnapshot {
  const certificates = read ?? [];
  const dated = certificates.filter((c): c is NpmCertificate & { expiresAt: number } => c.expiresAt !== null);
  const next = dated.filter((c) => c.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt)[0];
  return {
    hosts: hosts.length,
    enabled: hosts.filter((h) => h.enabled).length,
    offline: hosts.filter((h) => h.enabled && h.online === false).length,
    certificates: certificates.length,
    expiring: dated.filter((c) => c.expiresAt > now && c.expiresAt - now <= NPM_EXPIRING_DAYS * DAY).length,
    expired: dated.filter((c) => c.expiresAt <= now).length,
    soonest: next ? { name: next.name, expiresAt: next.expiresAt } : null,
    ...(read ? { certificateEnds: dated.map(({ id, name, expiresAt }) => ({ id, name, expiresAt })) } : {}),
  };
}

// --- Signing in ---

// A token per NPM and user, used until a few minutes before NPM's end for
// it, so each read isn't a sign-in.
const tokens = globalSingleton("__ctrlcenterNpmTokens", () => new Map<string, { token: string; until: number }>());
// Per NPM, user and password: a changed password signs in afresh.
const keyOf = (cfg: NpmConfig) =>
  `${serviceBase(cfg.url)}|${cfg.username.trim().toLowerCase()}|${createHash("sha256").update(cfg.password).digest("hex").slice(0, 16)}`;

// A sign-in under way, which reads at the same moment share.
const signingIn = globalSingleton("__ctrlcenterNpmSignIns", () => new Map<string, Promise<string>>());

// For the tests: forget the tokens held.
export function forgetNpmTokens(): void {
  tokens.clear();
}

function tokenFor(cfg: NpmConfig): Promise<string> {
  const key = keyOf(cfg);
  const held = tokens.get(key);
  if (held && held.until > Date.now()) return Promise.resolve(held.token);
  let pending = signingIn.get(key);
  if (!pending) {
    pending = signIn(cfg).finally(() => signingIn.delete(key));
    signingIn.set(key, pending);
  }
  return pending;
}

async function signIn(cfg: NpmConfig): Promise<string> {
  if (!cfg.username.trim() || !cfg.password) throw new ServiceError("Add the email and password of an NPM user");
  const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}/api/tokens`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ identity: cfg.username.trim(), secret: cfg.password }),
  });
  // NPM answers a wrong email or password with a 400.
  throwForStatus(res, { 400: "Wrong email or password", 401: "Wrong email or password", 429: "NPM is turning sign-ins away for a minute" });
  const body = parseJson<{ token?: unknown; expires?: unknown; requires_2fa?: unknown }>(text);
  if (body?.requires_2fa) throw new ServiceError("This NPM user has two-factor authentication on: give CtrlCenter a user without it");
  const token = str(body?.token, 4000);
  if (!token) throw new ServiceError("NPM didn't hand back a token");
  const expires = npmTime(body.expires) ?? Date.now() + DAY;
  tokens.set(keyOf(cfg), { token, until: expires - 5 * 60_000 });
  return token;
}

async function npmJson<T>(cfg: NpmConfig, path: string): Promise<T> {
  const key = keyOf(cfg);
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await tokenFor(cfg);
    const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    // A token NPM no longer takes (it restarted with a new secret): sign in
    // again, once. A 403 is the user not being allowed to see this, which a
    // new sign-in won't change.
    if (res.status === 401 && attempt === 0) {
      tokens.delete(key);
      continue;
    }
    throwForStatus(res, { 401: "NPM refused the sign-in", 403: "This NPM user can't see the proxy hosts and certificates" });
    return parseJson<T>(text);
  }
  throw new ServiceError("NPM refused the sign-in");
}

async function readAll(cfg: NpmConfig): Promise<{ hosts: NpmProxyHost[]; certificates: NpmCertificate[] | null }> {
  const [hosts, certificates] = await Promise.all([
    npmJson<unknown>(cfg, "/api/nginx/proxy-hosts"),
    // A user who can't see certificates still has its hosts read.
    npmJson<unknown>(cfg, "/api/nginx/certificates").catch(() => null),
  ]);
  return { hosts: mapNpmHosts(hosts), certificates: Array.isArray(certificates) ? mapNpmCertificates(certificates) : null };
}

export async function getNpmSnapshot(cfg: NpmConfig): Promise<NpmSnapshot> {
  const { hosts, certificates } = await readAll(cfg);
  return npmSummary(hosts, certificates);
}

async function version(cfg: NpmConfig): Promise<string> {
  const { res, text } = await serviceRequest(`${serviceBase(cfg.url)}/api/`, { headers: { Accept: "application/json" } });
  throwForStatus(res);
  const v = parseJson<{ version?: { major?: unknown; minor?: unknown; revision?: unknown } }>(text)?.version;
  const parts = [v?.major, v?.minor, v?.revision].map(int);
  return parts.every((p) => p !== null) ? parts.join(".") : "";
}

export async function getNpmDetail(cfg: NpmConfig): Promise<NpmDetail> {
  const [{ hosts, certificates }, v] = await Promise.all([readAll(cfg), version(cfg).catch(() => "")]);
  return {
    ...npmSummary(hosts, certificates),
    version: v,
    proxyHosts: [...hosts].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.domains[0].localeCompare(b.domains[0])),
    certificateList: [...(certificates ?? [])].sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity)),
  };
}

// The proxy hosts as discovery reads them (#653): the enabled ones.
export async function listNpmProxyHosts(cfg: NpmConfig): Promise<NpmProxyHost[]> {
  return mapNpmHosts(await npmJson<unknown>(cfg, "/api/nginx/proxy-hosts")).filter((h) => h.enabled);
}

// Fresh check for "Test connection": the version (no sign-in needed), then
// a sign-in and a read of the proxy hosts, so the user is proved too.
export async function probeNpm(cfg: NpmConfig): Promise<ProbeResult> {
  return runProbe("npm", async () => {
    tokens.delete(keyOf(cfg));
    const [v, hosts] = await Promise.all([version(cfg).catch(() => ""), npmJson<unknown>(cfg, "/api/nginx/proxy-hosts")]);
    const n = mapNpmHosts(hosts).length;
    return `Nginx Proxy Manager${v ? ` ${v}` : ""}, ${n} proxy host${n === 1 ? "" : "s"}`;
  });
}
