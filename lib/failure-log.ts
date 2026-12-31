// Failures of the servers CtrlCenter reads, said once and not at every read
// (#1497). A service that's off was a line in the log each time anything asked
// for it, a few a minute, which left no room for whatever else went wrong.
// Also in a browser's console, for the weather it reads itself.
//
// Each server (the caller says what tells it from the others) is:
//   - said to fail when it starts to, and when it fails for a new reason;
//   - said to fail still, once an hour, with how many times since;
//   - said to answer again, and how long it didn't.
// Every failure is still there at LOG_LEVEL=debug.
//
// One read of a server may fail while its others are answered: an endpoint
// that's slow, or that a key may not read. So an answer counts as the end only
// once nothing has failed for a while, and one that has been said to answer
// again isn't said to fail at each such read, only once no read is answered.
//
// A service that answers with an error, or with a sign-in page, is a failure
// too, where a whole reading of it comes to nothing (wholeReading). It's its
// own, not its host's: behind one proxy, one can be off and the rest well. So
// it's named, and over once a whole reading is made.
//
// An alert channel that can't be reached goes the same way (lib/alerts.ts).
import { globalSingleton } from "./singleton";
import { errorReason, hostOf, log } from "./log";

const HOUR_MS = 3_600_000;
// How long without a failure an answer is the end of the trouble, and how long
// without an answer the trouble is back.
const SETTLED_MS = 2 * 60_000;
// Not read for this long since it failed, nothing's known of the time between:
// it's said to fail as if for the first time.
const FORGOTTEN_MS = 3 * HOUR_MS;
// Reasons said in one hour: a server going down can refuse, then not be
// found, then time out, and some errors carry words of their own.
const MAX_REASONS = 5;
// Servers remembered at once. Past it the one that failed longest ago is
// forgotten, and at its next failure is said to fail as if for the first time.
const MAX_SERVERS = 500;

// How a line starts, by what became of it, and what it says of where it was.
type Says = { failed: string; still: string; over: string };
type Where = { host: string; [more: string]: unknown };
const saysOf = (what: string): Says => ({ failed: `${what} fetch error`, still: `${what} still failing`, over: `${what} answers again` });

type Trouble = {
  says: Says;
  where: Where;
  since: number; // its first failure
  saidAt: number; // the last line that said it fails
  count: number; // failures since that line
  reasons: Set<string>; // said since the last hourly line
  lastAt: number; // its last failure
  answeredAt: number | null; // the first answer since that
  over: boolean; // said to answer again
  requestAt: number; // the last request of it that got no answer
  by: Set<string>; // whose alerts it keeps, where it's a channel's
};

const troubles = globalSingleton<Map<string, Trouble>>("__ctrlcenterFailureLog", () => new Map());

// "45s", "12m", "3h 5m", "2d 4h".
function lasted(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return `${Math.round(ms / 1000)}s`;
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
  return `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60) ? ` ${Math.floor((m % 1440) / 60)}h` : ""}`;
}

export type Failure = {
  key: string;
  says: Says;
  where: Where;
  reason: string;
  now?: number;
  settledMs?: number;
  // What the first line says besides, and the hourly one in place of how many
  // times it failed since the last.
  first?: Record<string, unknown>;
  still?: (by: ReadonlySet<string>) => Record<string, unknown>;
  // Nothing more is tried, so what stands is said now and not in an hour.
  last?: boolean;
  by?: string;
};

export function failing({ key, says, where, reason, now = Date.now(), settledMs = SETTLED_MS, first, still, last = false, by }: Failure): Trouble {
  const at = { ...where, reason };
  let t = troubles.get(key);
  // Or it has answered since, and its last line was an hour ago or more.
  if (t && (now - t.lastAt >= FORGOTTEN_MS || (t.over && now - t.saidAt >= HOUR_MS))) t = undefined;
  if (!t) {
    log.warn(says.failed, { ...at, ...first });
    troubles.delete(key);
    t = { says, where, since: now, saidAt: now, count: 0, reasons: new Set([reason]), lastAt: now, answeredAt: null, over: false, requestAt: 0, by: new Set(by === undefined ? [] : [by]) };
    troubles.set(key, t);
    if (troubles.size > MAX_SERVERS) troubles.delete(troubles.keys().next().value as string);
    return t;
  }
  // Failing now and then: the trouble starts again from here if no answer
  // comes in between.
  if (t.over && t.answeredAt !== null) t.since = now;
  t.count++;
  t.lastAt = now;
  t.answeredAt = null;
  t.where = where;
  if (by !== undefined) t.by.add(by);
  // The one that failed last is forgotten last.
  troubles.delete(key);
  troubles.set(key, t);
  const isNew = t.over || (!t.reasons.has(reason) && t.reasons.size < MAX_REASONS);
  if (t.over && now - t.since < settledMs) {
    log.debug(says.failed, at);
    return t;
  }
  if (isNew) {
    log.warn(says.failed, { ...at, ...first });
    t.reasons.add(reason);
  } else if (last || now - t.saidAt >= HOUR_MS) {
    log.warn(says.still, { ...at, ...(still ? still(t.by) : { failures: t.count }), for: lasted(now - t.since) });
    t.reasons = new Set([reason]);
  } else {
    log.debug(says.failed, at);
    return t;
  }
  t.over = false;
  t.saidAt = now;
  t.count = 0;
  return t;
}

function working(key: string, now = Date.now(), settledMs = SETTLED_MS): void {
  const t = troubles.get(key);
  if (!t) return;
  t.answeredAt ??= now;
  if (t.over || now - t.lastAt < settledMs) return;
  log.info(t.says.over, { ...t.where, after: lasted(t.answeredAt - t.since) });
  t.over = true;
}

// Every trouble of `by` is over, wherever it was: put right by changing its
// address, that's another server's.
export function workingFor(by: string, now: number): void {
  for (const [key, t] of troubles) if (t.by.has(by)) working(key, now, 0);
}

// A read of `url` failed. `what` is what was read ("service"), and `server`
// tells this one apart where its host alone doesn't (two feeds of one site):
// it's kept in memory and never logged.
export function readFailed(what: string, url: string, e: unknown, server = hostOf(url)): void {
  const t = failing({ key: `${what} ${server}`, says: saysOf(what), where: { host: hostOf(url) }, reason: errorReason(e) });
  t.requestAt = t.lastAt;
}

// And one was answered, by whatever status.
export function readAnswered(what: string, url: string, server = hostOf(url)): void {
  working(`${what} ${server}`);
}

// One trouble goes on as another, which knows better what it is: a server
// that was off answers with an error, or the other way around.
function goesOnAs(was: string, now: string, where: Where): void {
  const t = troubles.get(was);
  if (!t || t.over) return;
  troubles.delete(was);
  const next = troubles.get(now);
  if (next && !next.over) next.since = Math.min(next.since, t.since);
  else troubles.set(now, { ...t, where });
}

// Where each service is read, so one put right by changing its address is said
// to answer again, at the new one.
const places = globalSingleton<Map<string, string>>("__ctrlcenterFailurePlaces", () => new Map());

// A page's words, for the log: they may name an address, of which only the
// host is said, or pass on a service's own words. `secrets` never are.
function forLog(reason: string, secrets: readonly string[]): string {
  const said = secrets.filter((x) => x.length > 3).reduce((words, x) => words.replaceAll(x, "…"), reason);
  return said.replace(/(https?:\/\/)(?:[^\s/@]*@)?([^\s/?#,]+)[^\s,]*/gi, "$1$2").replace(/ \(\/[^)\s]*\)/g, "");
}

// All it takes to show a service: an integration's reading, its page's, an API
// card's. One that comes to nothing is said, whatever the service answered, in
// the words the page has; a request of it that got no answer already was, by
// readFailed. `whose` names it in the line, and `secrets` is what it signs in
// with.
export async function wholeReading<T>(url: string, whose: { integration: string } | { widget: string }, read: () => Promise<T>, secrets: readonly string[] = []): Promise<T> {
  const where: Where = { host: hostOf(url), ...whose };
  const own = `service ${JSON.stringify(whose)}`;
  const host = `service ${where.host}`;
  const was = places.get(own);
  places.set(own, host);
  if (was !== undefined && was !== host) goesOnAs(was, own, where);
  const from = Date.now();
  try {
    const value = await read();
    const t = troubles.get(own);
    if (t) t.where = where;
    working(own);
    return value;
  } catch (e) {
    const unanswered = [...troubles.values()].some((t) => t.where.host === where.host && t.requestAt >= from);
    if (unanswered) {
      if (troubles.has(host)) goesOnAs(own, host, { host: where.host });
    } else {
      goesOnAs(host, own, where);
      failing({ key: own, says: saysOf("service"), where, reason: forLog(errorReason(e), secrets) });
    }
    throw e;
  }
}
