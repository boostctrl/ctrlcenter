"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { PortainerContainer } from "@/lib/services/portainer";
import type { SeerrChoices, SeerrWent } from "@/lib/services/seerr";
import { fetchWithReauth } from "@/components/admin/reauth";
import { SERVICE_META } from "@/lib/services/ids";
import { COULDNT_CONNECT, MAYBE_DONE, TIMED_OUT } from "@/lib/service-errors";

// Client helper for the Monitor cards' write actions (#201/#202/#203): POST the
// action to the admin-gated /api/monitor/action dispatcher and surface the
// result. The body union mirrors the route's zod schema; each service adds its
// own variant as its actions ship.

export type MonitorActionBody =
  | {
      service: "qbittorrent";
      action: "pause" | "resume" | "recheck" | "delete";
      hash: string;
      deleteFiles?: boolean;
    }
  | {
      service: "seerr";
      action: "approve" | "decline";
      id: number;
      // Approved to these rather than where Seerr would send it (#985).
      server?: number;
      profile?: number;
      // Or where the page said it goes, which it's held to.
      to?: string;
    }
  | {
      service: "portainer";
      action: "start" | "stop" | "restart";
      endpoint: number;
      container: string;
    }
  | {
      service: "docker" | "unraid";
      action: "start" | "stop" | "restart";
      container: string;
    };

// `went`: where a Seerr request that was approved goes, by its own answer.
export type ActionResult = { ok: boolean; error?: string; went?: SeerrWent };

// Which integration the detail page shows (#300): its actions and drill-down
// reads name it, so they reach that one of possibly several of its type.
// MonitorDetail provides it.
export const MonitorIntegrationContext = createContext("");
export const useMonitorIntegration = () => useContext(MonitorIntegrationContext);
// And what it's called ("qBittorrent", "Seedbox"), for what an action says
// (#869); empty where nobody provides it, and the type's name is used.
export const MonitorLabelContext = createContext("");
export const useMonitorLabel = () => useContext(MonitorLabelContext);
// Whether it's not answering, and the page shows what it last said: none of
// that is how it is now (#1444).
export const MonitorStaleContext = createContext(false);
export const useMonitorStale = () => useContext(MonitorStaleContext);
// Whether its actions are on, and all that keeps this admin from them is a
// second factor of their own.
export const NeedsTwoFactorContext = createContext(false);
export const useNeedsTwoFactor = () => useContext(NeedsTwoFactorContext);

// Why an action didn't happen, in words (#869). The route passes on what
// the service said, which is a bare "HTTP 404" when it refused the call.
const GENERIC = "Action failed";
// This page's own request didn't get through.
const NETWORK_ERROR = "Network error";
// What the ones an action meets mean of it: a container or a torrent gone
// since the page was read, or a sign-in that only reads.
const ANSWERED: Record<string, string> = {
  "401": "it turned down the sign-in (401)",
  "403": "its sign-in isn't allowed to (403)",
  "404": "it's no longer there (404)",
};
function reasonInWords(reason: string): string {
  const status = /^HTTP (\d{3})$/.exec(reason);
  if (status) return ANSWERED[status[1]] ?? `it answered ${status[1]}`;
  if (reason === COULDNT_CONNECT) return "it couldn't be reached";
  if (reason === TIMED_OUT) return "it didn't answer in time";
  if (reason === NETWORK_ERROR) return "CtrlCenter couldn't be reached";
  return reason;
}

// "qBittorrent didn't recheck Aftersun: it answered 404". `doing` is the
// action and what it was on, as a verb phrase: "recheck Aftersun".
export function actionFailure(label: string, doing: string, reason: string | undefined): string {
  const what = `${label} didn't ${doing}`;
  return !reason || reason === GENERIC ? `${what}.` : `${what}: ${reasonInWords(reason)}`;
}

// One asked for that wasn't answered in time: it may have been done, as the
// service goes on with it.
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const actionUnsure = (label: string, doing: string): string => `${label} didn't answer in time, but may have ${lowerFirst(actionDone(doing)).replace(/^rechecking/, "begun to recheck")}.`;

// What an action did, once it has (#1138): "Restarted plex" for "restart
// plex". A recheck has only begun.
const DONE: Record<string, string> = {
  start: "Started",
  stop: "Stopped",
  restart: "Restarted",
  pause: "Paused",
  resume: "Resumed",
  recheck: "Rechecking",
  delete: "Deleted",
  remove: "Removed",
  approve: "Approved",
  decline: "Declined",
};
export const actionDone = (doing: string): string => doing.replace(/^\w+/, (verb) => DONE[verb] ?? verb);

const NONE: ReadonlySet<string> = new Set();

// How long a page says so.
const DONE_MS = 8_000;

// A control whose action is under way says so with aria-disabled, not
// `disabled`: a disabled button lets go of the keyboard's focus, which fell
// to the page and stayed there when the action failed (#869). These dim it
// as `disabled` would; run() refuses a second press.
export const BUSY = "aria-disabled:cursor-wait aria-disabled:opacity-50";

export async function runMonitorAction(
  body: MonitorActionBody & { integration: string }
): Promise<ActionResult> {
  try {
    const res = await fetchWithReauth("/api/monitor/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; went?: SeerrWent };
    if (!res.ok) return { ok: false, error: data.error ?? `HTTP ${res.status}` };
    return { ok: true, went: data.went };
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }
}

// Portainer's on-demand reads (#203): one environment's container list, and a
// container's log tail. GETs to the admin-gated drill-down routes; the card
// calls them only when the admin expands an environment or opens the logs.
export async function fetchContainers(
  integration: string,
  endpoint: number
): Promise<{ containers?: PortainerContainer[]; error?: string }> {
  try {
    const res = await fetch(
      `/api/monitor/portainer/containers?integration=${encodeURIComponent(integration)}&endpoint=${endpoint}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      containers?: PortainerContainer[];
      error?: string;
    };
    if (!res.ok) return { error: data.error ?? `HTTP ${res.status}` };
    return { containers: data.containers ?? [] };
  } catch {
    return { error: "Network error" };
  }
}

export async function fetchContainerLogs(
  integration: string,
  endpoint: number,
  container: string
): Promise<{ logs?: string; error?: string }> {
  try {
    const res = await fetch(
      `/api/monitor/portainer/logs?integration=${encodeURIComponent(integration)}&endpoint=${endpoint}&container=${encodeURIComponent(container)}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      logs?: string;
      error?: string;
    };
    if (!res.ok) return { error: data.error ?? `HTTP ${res.status}` };
    return { logs: data.logs ?? "" };
  } catch {
    return { error: "Network error" };
  }
}

// A container's log tail on a Docker host (#650), through its socket proxy.
export async function fetchDockerLogs(integration: string, container: string): Promise<{ logs?: string; error?: string }> {
  try {
    const res = await fetch(
      `/api/monitor/${encodeURIComponent(integration)}/logs?container=${encodeURIComponent(container)}`
    );
    const data = (await res.json().catch(() => ({}))) as { logs?: string; error?: string };
    if (!res.ok) return { error: data.error ?? `HTTP ${res.status}` };
    return { logs: data.logs ?? "" };
  } catch {
    return { error: "Network error" };
  }
}

// What a waiting Seerr request can be approved to (#985): its servers, and the
// quality profiles of `server`, or of the one it goes to as it stands. Why it
// couldn't be read, in words.
export async function fetchSeerrChoices(
  integration: string,
  label: string,
  request: number,
  server: number | undefined,
  signal: AbortSignal
): Promise<{ choices?: SeerrChoices; error?: string }> {
  const failed = (reason: string | undefined) => ({ error: actionFailure(label, "say where it can go", reason) });
  try {
    const res = await fetch(
      `/api/monitor/seerr/choices?integration=${encodeURIComponent(integration)}&request=${request}${server === undefined ? "" : `&server=${server}`}`,
      { signal }
    );
    const data = (await res.json().catch(() => ({}))) as SeerrChoices & { error?: string };
    return res.ok ? { choices: data } : failed(data.error ?? `HTTP ${res.status}`);
  } catch {
    return failed(NETWORK_ERROR);
  }
}

// Per-card action state: which controls are mid-flight (`busy`, opaque keys the
// card picks — a torrent hash, a request id, …; two can be under way at once), the latest failure, and a
// `run` that fires one action, marks its control busy, and calls `onActed` (a
// snapshot refetch) after it so the card reflects the change promptly rather
// than waiting for the next poll, and after a failure what there is now: it may
// have been done all the same, or in part. A failure is said in words, naming the
// service and what didn't happen (#869); `failed` is the key it was for, so
// the card can say it in that row. `done` is what the last one did, for a
// moment and by its key too: "Restarted", and all of it, "Restarted plex".
export function useMonitorAction(onActed?: () => void) {
  const integration = useMonitorIntegration();
  const named = useMonitorLabel();
  const [busy, setBusy] = useState<ReadonlySet<string>>(NONE);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState<{ key: string; did: string; said: string } | null>(null);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), DONE_MS);
    return () => clearTimeout(timer);
  }, [done]);
  // What's under way, so a second press of a busy control does nothing.
  const running = useRef(new Set<string>());

  const run = useCallback(
    async (key: string, body: MonitorActionBody, doing: string): Promise<ActionResult | null> => {
      if (running.current.has(key)) return null;
      running.current.add(key);
      setBusy(new Set(running.current));
      setError(null);
      setFailed(null);
      setDone(null);
      const res = await runMonitorAction({ ...body, integration });
      running.current.delete(key);
      setBusy(new Set(running.current));
      if (res.ok) {
        const said = actionDone(doing);
        setDone({ key, did: said.split(" ")[0], said });
      } else {
        const label = named || SERVICE_META[body.service].label;
        // Seerr's own says which it is: it's asked again before one is.
        const unsure = res.error === MAYBE_DONE || (res.error === TIMED_OUT && body.service !== "seerr");
        setError(unsure ? actionUnsure(label, doing) : actionFailure(label, doing, res.error));
        setFailed(key);
      }
      onActed?.();
      return res.ok ? res : null;
    },
    [onActed, integration, named]
  );

  return { busy, error, failed, done, run };
}

// Keeps the keyboard's place in a row whose buttons an action changes:
// Start, once pressed, is gone for Restart and Stop, and the next Tab began
// the page again (#1138's try-out). `ref` is the row. Only where the button
// that had the focus is gone: one left for the page itself stays left.
export function useKeptFocus<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const held = useRef<Element | null>(null);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const came = (e: FocusEvent) => {
      held.current = e.target as Element;
    };
    // A browser may say so of one taken off the page too: a frame on, one
    // still there was left on purpose.
    const went = (e: FocusEvent) => {
      const was = e.target as Element;
      requestAnimationFrame(() => {
        if (held.current === was && was.isConnected) held.current = null;
      });
    };
    row.addEventListener("focusin", came);
    row.addEventListener("focusout", went);
    return () => {
      row.removeEventListener("focusin", came);
      row.removeEventListener("focusout", went);
    };
  }, []);
  useEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement !== document.body) return;
    const buttons = [...(ref.current?.querySelectorAll("button") ?? [])];
    // The menu or the buttons it stands for, whichever shows.
    (buttons.find((b) => b.offsetParent !== null) ?? buttons[0])?.focus({ preventScroll: true });
  });
  return ref;
}
