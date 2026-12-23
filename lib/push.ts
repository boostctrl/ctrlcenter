// Push / heartbeat checks (#294): instead of CtrlCenter reaching out, a cron
// job or backup script calls the app's secret URL (/api/push/<token>) when it
// runs; the app is up while the last ping is recent. Pings are kept in memory
// on globalThis (the route and the poller live in different bundles).
import { randomBytes } from "node:crypto";
import { globalSingleton } from "./singleton";

const state = globalSingleton("__ctrlcenterPush", () => ({
  // When this process started: after a restart nothing has pinged yet, so
  // every push app gets one full grace window rather than reading as down.
  startedAt: Date.now(),
  last: new Map<string, number>(),
  // When this process first checked each push app (#766).
  seen: new Map<string, number>(),
}));
state.seen ??= new Map(); // tolerate a state created by an older build

export function recordPush(appId: string, at = Date.now()): void {
  state.last.set(appId, at);
}

// The last ping for an app, or the process start when none arrived since.
export function lastPushAt(appId: string): number {
  return state.last.get(appId) ?? state.startedAt;
}

// Whether a ping has come for an app since this process started.
export function pingedSinceStart(appId: string): boolean {
  return state.last.has(appId);
}

// A push check's last ping, and when its job is to call next: its interval
// after that. A minute past due it counts as down (lib/status-check.ts).
export type PushReading = { last: number; due: number };

// Those of the apps pinged since this process started, by id (#1192).
export function pushReadings(
  apps: readonly { id: string; monitor: boolean; checkType: string; interval?: number }[],
  siteInterval: number
): Record<string, PushReading> {
  const out: Record<string, PushReading> = {};
  for (const app of apps) {
    const last = app.monitor && app.checkType === "push" ? state.last.get(app.id) : undefined;
    if (last !== undefined) out[app.id] = { last, due: last + (app.interval ?? siteInterval) * 60_000 };
  }
  return out;
}

// When this process first checked an app: for one added while it runs,
// about when it was added (#766).
export function firstCheckedAt(appId: string, now = Date.now()): number {
  const at = state.seen.get(appId);
  if (at !== undefined) return at;
  state.seen.set(appId, now);
  return now;
}

// A fresh push token: 144 random bits, URL-safe.
export function newPushToken(): string {
  return randomBytes(18).toString("base64url");
}

// For tests.
export function resetPushState(startedAt = Date.now()): void {
  state.startedAt = startedAt;
  state.last.clear();
  state.seen.clear();
}
