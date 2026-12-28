import net from "node:net";
import tls from "node:tls";
import dns from "node:dns/promises";
import { execFile } from "node:child_process";
import { DNS_PROBE_NAME, checkQuestion, gatewayWarning, isDnsName, matchesStatus, passingOnGateway, type AppStatus } from "./status";
import { readCapped, timeoutSignal } from "./fetch-body";
import { BAD_CHECK_URL, CONTENT_REASONS, DNS_NAME_REASONS, PING_REASONS, PUSH_REASONS, failureReason } from "./check-failure";
import { evaluateJsonQuery, parseJsonQuery } from "./json-query";
import { firstCallDue, lastPushAt, pingedSinceStart, pushFailed, pushOverdue } from "./push";
import { lastRead } from "./status-history";
import type { AppItem } from "./schema";
import { checkPort } from "./check-port";
import { checkedUrl, isWebAddress } from "./urls";

// A check's time budget when the app doesn't set its own `timeout` (#292).
export const DEFAULT_TIMEOUT_MS = 5000;
// Pause between a failed attempt and its retry, so a brief blip (a restarting
// container, a dropped packet) has a moment to clear.
const RETRY_DELAY_MS = 1000;
// Keyword checks read the body; cap what gets buffered so a check pointed at a
// huge response (say, a download URL instead of a landing page) can't spike the
// Node heap on every poll. The keyword is expected in page HTML, so 2 MB is
// plenty.
const KEYWORD_MAX_BYTES = 2 * 1024 * 1024;

// The fields a check needs. Callers pass a whole AppItem; this narrows to what
// matters so the live /api/status endpoint and the background history poller
// evaluate reachability identically.
type CheckInput = Pick<
  AppItem,
  "url" | "expectStatus" | "checkType" | "port" | "keyword" | "timeout" | "retries" | "interval"
> &
  Partial<Pick<AppItem, "jsonQuery" | "dnsName" | "id" | "certWarnDays" | "checkUrl">>;

// What a check can't read off the app itself.
export type CheckContext = {
  // The interval (minutes) the app is checked on, for the push check's grace
  // period. Defaults to the global default.
  intervalMinutes?: number;
};

// The app's time budget for one attempt.
const timeoutOf = (app: CheckInput): number =>
  app.timeout ? app.timeout * 1000 : DEFAULT_TIMEOUT_MS;

// Why an attempt got no answer (#666), from the fixed list in
// check-failure.ts; nothing when the error is none of those.
function reasonOf(e: unknown, app: CheckInput): { reason?: string } {
  const reason = failureReason(e, timeoutOf(app));
  return reason ? { reason } : {};
}
const timedOut = (app: CheckInput): { reason: string } => ({ reason: `Timed out after ${Math.round(timeoutOf(app) / 1000)}s` });

// What a check depends on (#278), in lib/status.ts so the admin can tell a
// changed check too (#895).
export { checkSignature } from "./status";

// Checks in flight at once when probing every app (the poller, /api/status).
// Enough to finish a typical homelab list in a few seconds, without opening a
// socket to every service in the same instant.
export const CHECK_CONCURRENCY = 8;

// Check one app and decide up/down. Dispatches on `checkType`; every branch
// returns the same { up, status, ms } shape and treats a timeout/error as down.
// `status` carries the HTTP code for http/keyword checks and is null for the
// transport/name/ping checks (which have no HTTP code).
//
// A failed attempt is retried up to `retries` times (#292) before it counts:
// the reported result is the first success, or the last failure. `ms` is that
// attempt's own time, so a retry doesn't inflate the latency figures.
export async function checkApp(stored: CheckInput, ctx: CheckContext = {}): Promise<AppStatus> {
  // A push check reads what has arrived, so there's nothing to retry.
  if (stored.checkType === "push") return checkPush(stored, ctx);
  // From here on, its address is the one its check asks (#1406).
  const app = { ...stored, url: checkedUrl(stored) };
  if (stored.checkUrl?.trim() && !isWebAddress(app.url)) return { up: false, status: null, ms: 0, reason: BAD_CHECK_URL };
  const attempts = 1 + (app.retries ?? 0);
  let result = await checkOnce(app);
  for (let i = 1; i < attempts && !result.up; i++) {
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    result = await checkOnce(app);
  }
  // Passing on a proxy's 502 or 504 under "Any response" (#667): still up, as
  // chosen, but amber.
  if (passingOnGateway(app, result)) result = { ...result, warning: gatewayWarning(result.status!) };
  // The certificate watch alongside an https HTTP-family check (#294): only
  // a warning — an expired certificate already fails the request itself. A
  // proxy's error above says more than a certificate's date.
  if (
    result.up &&
    !result.warning &&
    app.certWarnDays &&
    (app.checkType === "http" || app.checkType === "keyword" || app.checkType === "json") &&
    hostFromUrl(app.url).https
  ) {
    const cert = await certificateExpiry(app);
    const warning = cert.expiresAt === null ? null : expiryWarning(cert.expiresAt, app.certWarnDays);
    if (warning) result = { ...result, warning };
  }
  return result;
}

// TLS certificate (#294): connect, read the peer certificate, and judge its
// expiry — down once it has expired (or no certificate could be read), up
// with a warning inside the warning window (certWarnDays, default 14). Trust
// isn't judged here: a homelab's self-signed certificate is normal, and
// expiry is what sneaks up on people.
const DEFAULT_CERT_WARN_DAYS = 14;
const DAY_MS = 86_400_000;

async function checkTls(app: CheckInput): Promise<AppStatus> {
  const { expiresAt, ms, reason } = await certificateExpiry(app);
  if (expiresAt === null || expiresAt <= Date.now()) {
    return {
      up: false,
      status: null,
      ms,
      ...(expiresAt !== null ? { warning: "Certificate expired", reason: "Certificate expired" } : reason ? { reason } : {}),
    };
  }
  const warning = expiryWarning(expiresAt, app.certWarnDays ?? DEFAULT_CERT_WARN_DAYS);
  return { up: true, status: null, ms, ...(warning ? { warning } : {}) };
}

function expiryWarning(expiresAt: number, warnDays: number): string | null {
  const left = expiresAt - Date.now();
  if (left > warnDays * DAY_MS) return null;
  if (left <= 0) return "Certificate expired";
  const days = Math.floor(left / DAY_MS);
  return days === 0
    ? "Certificate expires today"
    : `Certificate expires in ${days} day${days === 1 ? "" : "s"}`;
}

// The peer certificate's expiry (epoch ms), or null when the handshake or the
// certificate couldn't be read, with why (#666). Port: the explicit `port`,
// else the URL's, else 443.
function certificateExpiry(app: CheckInput): Promise<{ expiresAt: number | null; ms: number; reason?: string }> {
  const start = Date.now();
  const { host, urlPort, https } = hostFromUrl(app.url);
  const port = checkPort("tls", app.port, { urlPort, https })!;
  return new Promise((resolve) => {
    if (!host) return resolve({ expiresAt: null, ms: 0 });
    const socket = tls.connect({
      host,
      port,
      // SNI only takes a hostname, never an IP literal.
      servername: net.isIP(host) ? undefined : host,
      rejectUnauthorized: false,
    });
    const done = (expiresAt: number | null, why: { reason?: string } = {}) => {
      socket.destroy();
      resolve({ expiresAt, ms: Date.now() - start, ...why });
    };
    socket.setTimeout(timeoutOf(app));
    socket.once("secureConnect", () => {
      const validTo = socket.getPeerCertificate()?.valid_to;
      const at = validTo ? Date.parse(validTo) : NaN;
      done(Number.isFinite(at) ? at : null);
    });
    socket.once("timeout", () => done(null, timedOut(app)));
    socket.once("error", (e) => done(null, reasonOf(e, app)));
  });
}

// Push (#294): up while the last ping to the app's secret URL is within its
// interval plus a minute of slack — set the interval to how often the job
// runs. There's no request to time, so nothing is (`untimed`).
//
// A push app nothing has ever pinged waits for its first ping (#766): pending
// for its first interval, an hour at least, to give its job the address in,
// then down. It read Up, at 0 ms, when the server had started within the
// interval, and Down at once when it hadn't. A restart doesn't start that wait
// again (#1373).
//
// Its last ping is kept across a restart (#1360), and only a run that was due
// while the server was off is let go, twice in a row at most (pushDue). One
// that was down before the start stays down until it's pinged: it read as up
// after a restart, or once it was given a longer interval, though nothing had
// called it (#775's try-out).
// Down says why (#873): no ping yet, the last one is overdue, or the job
// called to say it had failed.
const FIRST_PING_MS = 60 * 60_000;
function checkPush(app: CheckInput, ctx: CheckContext): AppStatus {
  const id = app.id ?? "";
  const now = Date.now();
  const every = app.interval ?? ctx.intervalMinutes ?? 5;
  const last = lastPushAt(id);
  const none = { up: false, status: null, ms: 0, untimed: true } as const;
  const down = (reason: string): AppStatus => ({ ...none, reason });
  const missed = last ? PUSH_REASONS.late : PUSH_REASONS.none;
  if (pushFailed(id)) return down(PUSH_REASONS.failed);
  if (!pingedSinceStart(id)) {
    const was = lastRead(id, checkQuestion({ url: "", checkType: "push" }));
    if (!last && was === null) {
      const waitMs = Math.max((every + 1) * 60_000, FIRST_PING_MS);
      return now <= firstCallDue(id, waitMs, FIRST_PING_MS, now) ? { ...none, pending: true } : down(missed);
    }
    if (was && !was.up && was.at > last) return down(was.reason ?? missed);
  }
  return pushOverdue(id, every, now) ? down(missed) : { up: true, status: null, ms: 0, untimed: true };
}

function checkOnce(app: CheckInput): Promise<AppStatus> {
  switch (app.checkType) {
    case "tcp":
      return checkTcp(app);
    case "dns":
      return checkDns(app);
    case "icmp":
      return checkIcmp(app);
    case "keyword":
      return checkHttp(app, (app.keyword ?? "").trim());
    case "json":
      return checkJson(app);
    case "tls":
      return checkTls(app);
    case "http":
    default:
      return checkHttp(app, "");
  }
}

// HTTP reachability. Keyword-less checks send a cheap HEAD, then fall back to
// GET once when the HEAD misbehaves in any of the ways real servers do: it threw
// with budget left (a dropped/reset connection), answered 405/501 (method not
// implemented), or returned a status outside `expectStatus` (some servers
// 403/400 a HEAD they'd happily serve as GET). An empty `expectStatus` matches
// anything, so a well-behaved server settles on the single HEAD. A reachable
// host is "up" unless `expectStatus` restricts the codes. When `keyword` is set
// we must read the body (always GET) and also require the keyword to appear in
// it — catching "up but broken" pages.
async function checkHttp(app: CheckInput, keyword: string): Promise<AppStatus> {
  const signal = timeoutSignal(timeoutOf(app));
  const start = Date.now();
  // Shared across the HEAD and its GET fallback so the whole check stays within
  // one time budget.
  const opts = { redirect: "manual" as const, signal };
  try {
    if (keyword) {
      const res = await fetch(app.url, { method: "GET", ...opts });
      // An over-cap (or unreadable) body reads as null: the keyword couldn't be
      // verified, so treat it like a keyword miss.
      const body = await readCapped(res, KEYWORD_MAX_BYTES);
      const ms = Date.now() - start;
      // A code it didn't expect is the clue on its own; one it did says
      // what the page lacked (#1071), where it read "HTTP 200" alone.
      if (!matchesStatus(res.status, app.expectStatus ?? "")) return { up: false, status: res.status, ms };
      if (body === null) return { up: false, status: res.status, ms, reason: CONTENT_REASONS.tooLarge };
      return body.toLowerCase().includes(keyword.toLowerCase())
        ? { up: true, status: res.status, ms }
        : { up: false, status: res.status, ms, reason: CONTENT_REASONS.keyword };
    }

    let res: Response | null = null;
    let needGet: boolean;
    try {
      res = await fetch(app.url, { method: "HEAD", ...opts });
      // Retry as GET when HEAD is method-not-implemented (405/501) or its status
      // fails expectStatus. The GET response then supplies up/status, so the
      // displayed code stays honest. Empty expectStatus matches anything, so no
      // fallback fires — same "any response is up" default as before.
      needGet =
        res.status === 405 ||
        res.status === 501 ||
        !matchesStatus(res.status, app.expectStatus ?? "");
    } catch {
      // HEAD threw. If the abort timer fired the budget is spent, so report down
      // without retrying; otherwise it's a dropped/reset connection (some
      // servers hang up on HEAD) and the shared timer still has room for a GET.
      if (signal.aborted) {
        return { up: false, status: null, ms: Date.now() - start, ...timedOut(app) };
      }
      needGet = true;
    }

    if (needGet) {
      res = await fetch(app.url, { method: "GET", ...opts });
      // The fallback GET's body is never read; cancel it so the connection is
      // released back to the pool instead of dangling until GC.
      void res.body?.cancel().catch(() => {});
    }

    // res is set here: either HEAD returned, or the fallback GET did (a throwing
    // GET propagates to the outer catch → down).
    return {
      up: matchesStatus(res!.status, app.expectStatus ?? ""),
      status: res!.status,
      ms: Date.now() - start,
    };
  } catch (e) {
    return { up: false, status: null, ms: Date.now() - start, ...reasonOf(e, app) };
  }
}

// JSON query (#294): GET the URL, parse the body as JSON, and require the
// query (`$.status == "ok"`) to hold — plus the status code, when
// `expectStatus` restricts it. A body that isn't JSON, or a query that doesn't
// parse, counts as down: the check can't vouch for the service. With the
// code it expected, a down check says which of these it was (#1071).
async function checkJson(app: CheckInput): Promise<AppStatus> {
  const start = Date.now();
  const query = parseJsonQuery(app.jsonQuery ?? "");
  try {
    const res = await fetch(app.url, {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "application/json" },
      signal: timeoutSignal(timeoutOf(app)),
    });
    const body = await readCapped(res, KEYWORD_MAX_BYTES);
    const ms = Date.now() - start;
    if (!matchesStatus(res.status, app.expectStatus ?? "")) return { up: false, status: res.status, ms };
    const down = (reason: string): AppStatus => ({ up: false, status: res.status, ms, reason });
    if ("error" in query) return down(CONTENT_REASONS.badQuery);
    if (body === null) return down(CONTENT_REASONS.tooLarge);
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      return down(CONTENT_REASONS.notJson);
    }
    return evaluateJsonQuery(query, data) ? { up: true, status: res.status, ms } : down(CONTENT_REASONS.jsonNoMatch);
  } catch (e) {
    return { up: false, status: null, ms: Date.now() - start, ...reasonOf(e, app) };
  }
}

// Host + (optional) explicit port parsed from the app URL.
function hostFromUrl(raw: string): { host: string; urlPort: number | null; https: boolean } {
  try {
    const u = new URL(raw);
    // IPv6 literals come back bracketed ("[::1]"); every caller here wants the
    // bare address (net.isIP, socket.connect, and ping don't understand
    // brackets), so strip them once instead of leaving each check to do it.
    const host = u.hostname.replace(/^\[(.+)\]$/, "$1");
    // A hostname can't legitimately begin with "-" (RFC 1123 labels), but
    // `new URL("http://-x/")` yields hostname "-x", which checkIcmp would hand to
    // `ping` as the final argv entry — where a leading dash reads as an option,
    // not a destination. Reject it here so no reachability check (ping via
    // execFile, or the socket/resolver) ever receives a bare flag (#159).
    if (host.startsWith("-")) return { host: "", urlPort: null, https: false };
    return {
      host,
      urlPort: u.port ? Number(u.port) : null,
      https: u.protocol === "https:",
    };
  } catch {
    return { host: "", urlPort: null, https: false };
  }
}

// TCP connect: up if the socket opens within the timeout. Port precedence:
// the explicit `port` field, else the URL's port, else the scheme default.
function checkTcp(app: CheckInput): Promise<AppStatus> {
  const start = Date.now();
  const { host, urlPort, https } = hostFromUrl(app.url);
  const port = checkPort("tcp", app.port, { urlPort, https })!;
  return new Promise((resolve) => {
    if (!host) return resolve({ up: false, status: null, ms: 0 });
    const socket = new net.Socket();
    const done = (up: boolean, why: { reason?: string } = {}) => {
      socket.destroy();
      resolve({ up, status: null, ms: Date.now() - start, ...why });
    };
    socket.setTimeout(timeoutOf(app));
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false, timedOut(app)));
    socket.once("error", (e) => done(false, reasonOf(e, app)));
    socket.connect(port, host);
  });
}

function rejectAfter(ms: number): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "TimeoutError" })), ms)
  );
}

// DNS: treats the app URL's host as the DNS server under test. With no
// `dnsName` it asks for DNS_PROBE_NAME, the natural "is my Pi-hole answering
// queries?" check, where any answer counts. With one (#780), such as a
// split-horizon home.lan, it's up only when the server gives that name an
// address: IPv4, or IPv6 when it has none.
async function checkDns(app: CheckInput): Promise<AppStatus> {
  const start = Date.now();
  const { host } = hostFromUrl(app.url);
  if (!host) return { up: false, status: null, ms: 0 };
  const name = (app.dnsName ?? "").trim();
  if (name && !isDnsName(name)) return { up: false, status: null, ms: 0, reason: DNS_NAME_REASONS.invalid };

  // The server's address. An IP literal is used directly; a hostname has to be
  // resolved (via the OS resolver) once just to reach the box at all — a failure
  // here means we never found the server, so it's down.
  let address: string;
  try {
    if (net.isIP(host) !== 0) {
      address = host;
    } else {
      const looked = await Promise.race([dns.lookup(host), rejectAfter(timeoutOf(app))]);
      address = looked.address;
    }
  } catch (e) {
    return { up: false, status: null, ms: Date.now() - start, ...reasonOf(e, app) };
  }

  // DNS listens on 53; the URL's own port is the web UI (e.g. :8080 on Pi-hole),
  // never the resolver, so it must not leak in — take an explicit `port` or 53.
  // Off-53 servers need host:port form, bracketed for IPv6.
  const port = checkPort("dns", app.port, { urlPort: null, https: false })!;
  const family = net.isIP(address);
  const server =
    port === 53
      ? address
      : family === 6
        ? `[${address}]:${port}`
        : `${address}:${port}`;

  // The query only gets whatever budget the lookup left, so the whole check —
  // like every other check type — stays within one time budget.
  const budget = () => Math.max(1, timeoutOf(app) - (Date.now() - start));
  const resolverFor = () => {
    const r = new dns.Resolver({ timeout: budget(), tries: 1 });
    r.setServers([server]);
    return r;
  };
  const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code;

  if (name) return checkDnsName(app, name, resolverFor, codeOf, start);

  try {
    const addrs = await resolverFor().resolve4(DNS_PROBE_NAME);
    return { up: addrs.length > 0, status: null, ms: Date.now() - start };
  } catch (err) {
    // NXDOMAIN / no-data / refused-recursion are *answers* from a live server
    // (an authoritative-only resolver refuses to recurse), so they prove it's
    // answering queries. Timeouts, ECONNREFUSED, and anything else → down.
    const code = codeOf(err);
    const answered =
      code === "ENOTFOUND" || code === "ENODATA" || code === "EREFUSED";
    return { up: answered, status: null, ms: Date.now() - start, ...(answered ? {} : reasonOf(err, app)) };
  }
}

// A named DNS check (#780): the server must give the name an address. An A
// record, else an AAAA one; a name the server says doesn't exist, one with
// no address, or a refusal is down with its own reason, and no answer at all
// is down with the usual one. Like every reason, these are fixed words from
// check-failure.ts: the name stays off the status page and out of alerts.
async function checkDnsName(
  app: CheckInput,
  name: string,
  resolverFor: () => InstanceType<typeof dns.Resolver>,
  codeOf: (err: unknown) => string | undefined,
  start: number
): Promise<AppStatus> {
  const down = (reason: string): AppStatus => ({ up: false, status: null, ms: Date.now() - start, reason });
  const answer = (err: unknown): AppStatus => {
    const code = codeOf(err);
    if (code === "ENOTFOUND") return down(DNS_NAME_REASONS.missing);
    if (code === "EREFUSED") return down(DNS_NAME_REASONS.refused);
    return { up: false, status: null, ms: Date.now() - start, ...reasonOf(err, app) };
  };
  try {
    const v4 = await resolverFor().resolve4(name);
    if (v4.length > 0) return { up: true, status: null, ms: Date.now() - start };
  } catch (err) {
    if (codeOf(err) !== "ENODATA") return answer(err);
  }
  // No IPv4 address: an IPv6-only name still counts.
  try {
    const v6 = await resolverFor().resolve6(name);
    if (v6.length > 0) return { up: true, status: null, ms: Date.now() - start };
  } catch (err) {
    if (codeOf(err) !== "ENODATA") return answer(err);
  }
  return down(DNS_NAME_REASONS.noAddress);
}

// ICMP: one ping to the app URL's host. Uses the system `ping` binary via
// execFile (args as an array — no shell, and the host is a parsed URL hostname,
// so there's no command-injection surface). NOTE: in a container ICMP needs the
// permissive net.ipv4.ping_group_range, which Docker sets by default: the app
// runs as uid 1001 with no capabilities, so NET_RAW never reaches it (#891,
// checked on Docker 29 against the image); without it
// `ping` errors and the app simply reports down rather than crashing.
// Why a ping failed (#781), from #666's short list: there's no ping to run,
// ping refused to (a container whose ping_group_range shuts it out), the name didn't resolve,
// or no reply came. Exported for the tests.
export function pingReason(err: { code?: unknown } | null, stderr: string, seconds: number): string {
  if (err?.code === "ENOENT") return PING_REASONS.missing;
  if (/not permitted|permission denied|socket:|cap_net_raw|setuid/i.test(stderr)) return PING_REASONS.notAllowed;
  if (/unknown host|not known|cannot resolve|bad address|name resolution|no address associated/i.test(stderr)) return "Name not found";
  return `No reply in ${seconds}s`;
}

function checkIcmp(app: CheckInput): Promise<AppStatus> {
  const start = Date.now();
  const { host } = hostFromUrl(app.url);
  return new Promise((resolve) => {
    if (!host) return resolve({ up: false, status: null, ms: 0 });
    const deadline = Math.max(1, Math.ceil(timeoutOf(app) / 1000));
    // A bare IPv6 literal is unambiguous, but nudge ping with -6 anyway: some
    // builds otherwise try to resolve it as a hostname first.
    const args =
      net.isIP(host) === 6
        ? ["-6", "-c", "1", "-w", String(deadline), host]
        : ["-c", "1", "-w", String(deadline), host];
    execFile(
      "ping",
      args,
      { timeout: timeoutOf(app) },
      (err, _stdout, stderr) => {
        resolve({
          up: !err,
          status: null,
          ms: Date.now() - start,
          ...(err ? { reason: pingReason(err as { code?: unknown }, String(stderr ?? ""), deadline) } : {}),
        });
      }
    );
  });
}
