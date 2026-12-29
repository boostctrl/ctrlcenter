// Push / heartbeat checks (#294): instead of CtrlCenter reaching out, a cron
// job or backup script calls the app's secret URL (/api/push/<token>) when it
// runs; the app is up while the last ping is recent. Pings are kept in memory
// on globalThis (the route and the poller live in different bundles), and in
// the status history's database for the next start (#1360).
import { randomBytes } from "node:crypto";
import { globalSingleton } from "./singleton";

const MINUTE = 60_000;
// A run due within this of the start is put down to the stop too: its job may
// have called a little earlier than last time, or before the server answered.
const STARTING_MS = 2 * MINUTE;
// How many runs in a row may be put down to stops. On a server that's off, or
// restarts, at the same time every day, each start gave a job one more, and
// one that had stopped for good read as up for ever.
const MOST_SPARED = 2;

export type PushCall = {
  // Its last call. Unset when none has come since calls are kept (#1360).
  at?: number;
  // That call said the job had failed (#775).
  failed?: boolean;
  // When its next one was seen to be overdue. A run that was due while
  // CtrlCenter was off never is.
  missed?: number;
  // The last start it was let go at, which its job has a whole interval from,
  // and how many times in a row it has been.
  resumed?: number;
  spared?: number;
  // When it was first checked, for one nothing has ever called (#1373): its
  // wait was counted from each start, and had no end on a server that restarts
  // every day.
  first?: number;
};

const state = globalSingleton("__ctrlcenterPush", () => ({
  // By the clock that only counts, or a set time in a test.
  began: performance.now(),
  setStart: undefined as number | undefined,
  calls: new Map<string, PushCall>(),
  // Since when calls are kept, where the database says.
  keptSince: undefined as number | undefined,
  // The apps whose first check isn't in the database yet.
  fresh: new Set<string>(),
  // The apps called, and those let go, since this process started.
  heard: new Set<string>(),
  let: new Set<string>(),
}));
state.fresh ??= new Set(); // tolerate a state created by an older build
state.calls ??= new Map();
state.heard ??= new Set();
state.let ??= new Set();
state.began ??= performance.now();

// When this process started, by the clock as it's set now. A small computer
// with no clock of its own starts at about the time it stopped, and is put
// right a moment later: kept as it read then, a run that was due while the
// server was off was missed, and a call since the start came before it.
const startedAt = (): number => state.setStart ?? Date.now() - (performance.now() - state.began);

export function recordPush(appId: string, at = Date.now(), failed = false): void {
  state.calls.set(appId, failed ? { at, failed } : { at });
  state.heard.add(appId);
  state.let.delete(appId);
}

// Every app's, for the history to write and to prune.
export const pushCalls = (): Map<string, PushCall> => state.calls;

// What the database kept, under any call that has come since the start.
export function restorePushes(rows: readonly ({ app: string } & PushCall)[], keptSince?: number): void {
  state.keptSince = keptSince;
  for (const { app, ...call } of rows) if (!state.calls.get(app)?.at) state.calls.set(app, call);
}

// Whether its last call said the job had failed.
export const pushFailed = (appId: string): boolean => state.calls.get(appId)?.failed === true;

// Its last call, or 0 when none is known.
export const lastPushAt = (appId: string): number => state.calls.get(appId)?.at ?? 0;

// Whether that call came since this process started.
export const pingedSinceStart = (appId: string): boolean => state.heard.has(appId);

const waitsFrom = ({ at }: PushCall, started: number): number => at ?? state.keptSince ?? started;

// The start a job has a whole interval from, when its run was due while
// CtrlCenter was off: it may have called and got no answer (#1360). A later
// start gives it no more, unless that interval ran out while it was off too,
// and then only so many times until it calls.
function letGo(appId: string, call: PushCall, every: number, started: number): Pick<PushCall, "resumed" | "spared"> {
  const from = waitsFrom(call, started);
  if (state.heard.has(appId) || from >= started || call.missed !== undefined) return {};
  const { resumed, spared = 0 } = call;
  if (state.let.has(appId)) return { resumed: started, spared };
  if ((resumed ?? from) + every > started + STARTING_MS || spared >= MOST_SPARED) return { resumed, spared };
  return { resumed: started, spared: spared + 1 };
}

// When an app's job is to call next: its interval after its last call, or
// after calls began to be kept. The interval is the longest it may go without
// calling, not the time it calls at, so one let go at a start isn't due at the
// next multiple of it: a job that calls more often, or a little late each time,
// was said to be down until it did. Nor before that multiple, which is when one
// that keeps to its interval calls.
export function pushDue(appId: string, intervalMinutes: number): number {
  const call = state.calls.get(appId) ?? {};
  const every = intervalMinutes * MINUTE;
  const started = startedAt();
  const due = waitsFrom(call, started) + every;
  const { resumed, spared = 0 } = letGo(appId, call, every, started);
  if (resumed === undefined) return due;
  const past = (spared < MOST_SPARED ? started : resumed) + STARTING_MS;
  const next = due + Math.max(0, Math.ceil((past - due) / every)) * every;
  return Math.max(next, resumed + every);
}

// A minute past due, it counts as down.
export const pushOverdue = (appId: string, intervalMinutes: number, now: number): boolean => now > pushDue(appId, intervalMinutes) + MINUTE;

type PushApp = { id: string; checkType: string; interval?: number };

// Note the push checks that are overdue as of this tick, those checked for the
// first time, and those let go at this start, for a restart to tell a run
// missed from one that was due while CtrlCenter was off (#1360), and forget
// the call of an app checked another way now. Returns the ids changed.
export function notePushes(apps: readonly PushApp[], siteInterval: number, now: number): string[] {
  const changed: string[] = [];
  const started = startedAt();
  for (const { id, checkType, interval } of apps) {
    const call = state.calls.get(id);
    if (checkType !== "push") {
      if (state.calls.delete(id)) changed.push(id);
      state.heard.delete(id);
      state.let.delete(id);
      state.fresh.delete(id);
      continue;
    }
    const isFresh = state.fresh.delete(id);
    const every = interval ?? siteInterval;
    const overdue = pushOverdue(id, every, now);
    const { resumed, spared } = overdue ? (call ?? {}) : letGo(id, call ?? {}, every * MINUTE, started);
    if (spared && spared !== call?.spared) state.let.add(id);
    // A start by a clock that was put right since is another one.
    const same = resumed === undefined || call?.resumed === undefined ? resumed === call?.resumed : Math.abs(resumed - call.resumed) < MINUTE;
    if (overdue === (call?.missed !== undefined) && same && (spared || 0) === (call?.spared || 0) && !isFresh) continue;
    state.calls.set(id, { ...call, missed: overdue ? now : undefined, resumed, spared: spared || undefined });
    changed.push(id);
  }
  return changed;
}

// A push check's last ping, null before the first, and when its job is to
// call next (#1192), or by when it's to have called for the first time.
export type PushReading = { last: number | null; due: number };

// Those of the apps that have been pinged, or are waiting to be, by id.
// `isDown`: one counted as down already stays so through a start, so it's not
// given the hour from there.
export function pushReadings(
  apps: readonly (PushApp & { monitor: boolean })[],
  siteInterval: number,
  isDown: (id: string) => boolean = () => false
): Record<string, PushReading> {
  const out: Record<string, PushReading> = {};
  for (const app of apps) {
    const call = app.monitor && app.checkType === "push" ? state.calls.get(app.id) : undefined;
    const every = app.interval ?? siteInterval;
    if (call?.at !== undefined) out[app.id] = { last: call.at, due: pushDue(app.id, every) };
    else if (call?.first !== undefined) out[app.id] = { last: null, due: isDown(app.id) ? call.first + firstWait(every) : firstBy(call.first, every) };
  }
  return out;
}

// How long an app nothing has ever called waits for its first call: its
// interval and a minute, and an hour at least, from when it was first checked,
// about when it was added (#766), whatever restarts come in between. If that
// ran out while CtrlCenter was off, its job may have called and got no answer,
// so it has the hour from the start.
const FIRST_PING_MS = 60 * MINUTE;
const firstWait = (intervalMinutes: number): number => Math.max((intervalMinutes + 1) * MINUTE, FIRST_PING_MS);
function firstBy(first: number, intervalMinutes: number): number {
  const by = first + firstWait(intervalMinutes);
  const started = startedAt();
  return first < started ? Math.max(by, started + FIRST_PING_MS) : by;
}
export function firstCallDue(appId: string, intervalMinutes: number, now = Date.now()): number {
  const call = state.calls.get(appId);
  // One noted by a clock that has been put back since began now: it would
  // have waited until the clock got there again.
  const noted = call?.first !== undefined && call.first <= now;
  const first = noted ? call.first! : now;
  if (!noted) {
    state.calls.set(appId, { ...call, first });
    state.fresh.add(appId);
  }
  return firstBy(first, intervalMinutes);
}

// An app that isn't checked now isn't waiting for its first call either: the
// wait begins once it's checked again. Returns the ids changed.
export function endWaits(checked: ReadonlySet<string>): string[] {
  const changed: string[] = [];
  for (const [id, call] of state.calls) {
    if (call.first === undefined || checked.has(id)) continue;
    state.calls.set(id, { ...call, first: undefined });
    state.fresh.delete(id);
    changed.push(id);
  }
  return changed;
}

// A fresh push token: 144 random bits, URL-safe.
export function newPushToken(): string {
  return randomBytes(18).toString("base64url");
}

// For tests.
export function resetPushState(startedAt = Date.now()): void {
  state.setStart = startedAt;
  state.keptSince = undefined;
  state.calls.clear();
  state.fresh.clear();
  state.heard.clear();
  state.let.clear();
}
