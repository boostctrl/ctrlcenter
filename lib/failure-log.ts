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

type Trouble = {
  since: number; // its first failure
  saidAt: number; // the last line that said it fails
  count: number; // failures since that line
  reasons: Set<string>; // said since the last hourly line
  lastAt: number; // its last failure
  answeredAt: number | null; // the first answer since that
  over: boolean; // said to answer again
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

// A read of `url` failed. `what` is what was read ("service"), and `server`
// tells this one apart where its host alone doesn't (two feeds of one site):
// it's kept in memory and never logged.
export function readFailed(what: string, url: string, e: unknown, server = hostOf(url)): void {
  const now = Date.now();
  const key = `${what} ${server}`;
  const reason = errorReason(e);
  const at = { host: hostOf(url), reason };
  let t = troubles.get(key);
  // Or it has answered since, and its last line was an hour ago or more.
  if (t && (now - t.lastAt >= FORGOTTEN_MS || (t.over && now - t.saidAt >= HOUR_MS))) t = undefined;
  if (t) {
    // Failing now and then: the trouble starts again from here if no answer
    // comes in between.
    if (t.over && t.answeredAt !== null) t.since = now;
    t.count++;
    t.lastAt = now;
    t.answeredAt = null;
    // The one that failed last is forgotten last.
    troubles.delete(key);
    troubles.set(key, t);
    if (t.over && now - t.since < SETTLED_MS) return log.debug(`${what} fetch error`, at);
    if (t.over || (!t.reasons.has(reason) && t.reasons.size < MAX_REASONS)) {
      log.warn(`${what} fetch error`, at);
      t.reasons.add(reason);
    } else if (now - t.saidAt >= HOUR_MS) {
      log.warn(`${what} still failing`, { ...at, failures: t.count, for: lasted(now - t.since) });
      t.reasons = new Set([reason]);
    } else return log.debug(`${what} fetch error`, at);
    t.over = false;
    t.saidAt = now;
    t.count = 0;
    return;
  }
  log.warn(`${what} fetch error`, at);
  troubles.delete(key);
  troubles.set(key, { since: now, saidAt: now, count: 0, reasons: new Set([reason]), lastAt: now, answeredAt: null, over: false });
  if (troubles.size > MAX_SERVERS) troubles.delete(troubles.keys().next().value as string);
}

// And one was answered, by whatever status.
export function readAnswered(what: string, url: string, server = hostOf(url)): void {
  const t = troubles.get(`${what} ${server}`);
  if (!t) return;
  const now = Date.now();
  t.answeredAt ??= now;
  if (t.over || now - t.lastAt < SETTLED_MS) return;
  log.info(`${what} answers again`, { host: hostOf(url), after: lasted(t.answeredAt - t.since) });
  t.over = true;
}
