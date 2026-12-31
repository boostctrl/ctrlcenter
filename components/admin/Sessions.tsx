"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loading } from "@/components/kit/states";
import { Button, SelectField, subCardClasses } from "./ui";
import { useToast } from "./Toast";
import { apiErrorMessage } from "./apiError";
import { relativeTime } from "../StatusTimeline";
import { noteSignedOut } from "@/lib/sign-out";
import { sameValue } from "@/lib/same-value";
import type { SessionLine, SessionLines } from "@/lib/security-page";

// The admin Security section's sessions card (#365): the idle timeout, the
// sessions currently signed in (this one marked), each with a way to end it,
// and "Sign out everywhere else". Ending this session sends the browser to
// the login page.

const IDLE_CHOICES: { hours: number; label: string }[] = [
  { hours: 1, label: "1 hour" },
  { hours: 6, label: "6 hours" },
  { hours: 12, label: "12 hours" },
  { hours: 24, label: "1 day" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];

// A short "Chrome on macOS" from a User-Agent, for telling sessions apart; the
// raw string stays available as the row's title. Order matters: Chrome's UA
// also says Safari, Edge's also says Chrome.
export function describeUserAgent(ua: string): string {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  if (browser && os) return `${browser} on ${os}`;
  if (browser || os) return browser ?? os ?? "";
  return ua ? "Unknown browser" : "Unknown client";
}

// `idleControl` off hides the site-wide idle timeout (an admin setting) on a
// member's own account page (#423).
// `signIn` is where ending this very session leads: the admin login from
// the portal, the plain one from an account's own page (#450). `own` keeps
// the list, and "Sign out everywhere else", to the signed-in account's own
// sessions: the account page's, where an admin otherwise saw, and ended,
// everyone's (#574).
export default function Sessions({
  idleControl = true,
  signIn = "/admin/login",
  own = false,
  onCount,
  given,
}: {
  idleControl?: boolean;
  signIn?: string;
  own?: boolean;
  // How many sessions are listed, as it loads and as one is ended (#638).
  onCount?: (n: number) => void;
  // The list as the page was drawn with it, and when, till it's read again.
  given?: SessionLines & { at: number };
} = {}) {
  const scope = own ? "?own=1" : "";
  const [sessions, setSessions] = useState<SessionLine[] | null>(given?.sessions ?? null);
  const [idleHours, setIdleHours] = useState<number | null>(given?.idleHours ?? null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => given?.at ?? Date.now());
  const toast = useToast();

  // Read through a ref, so a caller's inline callback doesn't reload the list.
  const countRef = useRef(onCount);
  const givenRef = useRef(given);
  useEffect(() => {
    countRef.current = onCount;
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/sessions${scope}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't load sessions"), "error");
        return;
      }
      countRef.current?.(data.sessions.length);
      // As the page was just drawn: not a word of it moves. Brought back later,
      // by Back, it says how long ago by now.
      const drawn = givenRef.current;
      givenRef.current = undefined;
      if (drawn && Math.abs(Date.now() - drawn.at) < 60_000 && sameValue(data, { idleHours: drawn.idleHours, sessions: drawn.sessions })) return;
      setSessions(data.sessions);
      setIdleHours(data.idleHours);
      setNow(Date.now());
    } catch {
      toast("Couldn't load sessions", "error");
    }
  }, [toast, scope]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function changeIdle(hours: number) {
    const previous = idleHours;
    setIdleHours(hours);
    try {
      const res = await fetch("/api/sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idleHours: hours }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setIdleHours(previous);
        toast(apiErrorMessage(data, "Couldn't save the timeout"), "error");
        return;
      }
      setIdleHours(data.idleHours);
      // A shorter timeout may have ended idle sessions.
      void load();
    } catch {
      setIdleHours(previous);
      toast("Couldn't save the timeout", "error");
    }
  }

  // Those still there once some have been ended.
  function keep(left: (s: SessionLine) => boolean) {
    const kept = sessions?.filter(left) ?? null;
    setSessions(kept);
    if (kept) onCount?.(kept.length);
  }

  async function end(session: SessionLine) {
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't end the session"), "error");
        return;
      }
      if (session.current) {
        // A full load, as Sign out does: it drops the account's state in
        // this page, and Back can't bring its pages back as they were
        // (#1109).
        noteSignedOut();
        window.location.assign(signIn);
        return;
      }
      toast("Session ended");
      keep((s) => s.id !== session.id);
    } catch {
      toast("Couldn't end the session", "error");
    } finally {
      setBusy(false);
    }
  }

  async function endOthers() {
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/others${scope}`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't sign out other sessions"), "error");
        return;
      }
      const ended = typeof data?.ended === "number" ? data.ended : 0;
      toast(ended === 1 ? "Signed out 1 other session" : `Signed out ${ended} other sessions`);
      keep((s) => s.current);
    } catch {
      toast("Couldn't sign out other sessions", "error");
    } finally {
      setBusy(false);
    }
  }

  const others = sessions?.filter((s) => !s.current).length ?? 0;
  // The stored timeout may be a value the picker doesn't list (set by hand
  // or by a later version); show it rather than snap to the nearest choice.
  const choices =
    idleHours !== null && !IDLE_CHOICES.some((c) => c.hours === idleHours)
      ? [...IDLE_CHOICES, { hours: idleHours, label: `${idleHours} hours` }].sort((a, b) => a.hours - b.hours)
      : IDLE_CHOICES;

  return (
    <div className="flex flex-col gap-4">
      {idleControl && (
        <SelectField
          label="Sign out after"
          hint="A session unused for this long ends on its own. Every session ends 7 days after it signed in regardless."
          value={idleHours ?? 24}
          disabled={idleHours === null}
          onChange={(e) => void changeIdle(Number(e.target.value))}
        >
          {choices.map((c) => (
            <option key={c.hours} value={c.hours}>
              {c.label}
            </option>
          ))}
        </SelectField>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-sm text-ink-70">Signed-in sessions</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || others === 0}
            onClick={() => void endOthers()}
          >
            Sign out everywhere else
          </Button>
        </div>
        {sessions === null ? (
          <Loading what="the sessions" shape="rows" />
        ) : (
          <ul className="flex flex-col gap-2">
            {sessions.map((s) => (
              <li
                key={s.id}
                className={`${subCardClasses} flex items-center justify-between gap-4 px-4 py-3`}
              >
                <div className="min-w-0 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink-90" title={s.userAgent}>
                      {describeUserAgent(s.userAgent)}
                    </span>
                    {s.current && (
                      <span className="rounded-full border border-fg/15 px-2 py-0.5 text-[11px] font-medium text-ink-60">
                        This device
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-45">
                    {s.account ?? "admin"} · {s.ip ?? "Unknown address"} · signed in {relativeTime(s.createdAt, now)} · last seen{" "}
                    {relativeTime(s.lastSeenAt, now)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant={s.current ? "danger" : "ghost"}
                  size="sm"
                  disabled={busy}
                  className="shrink-0"
                  onClick={() => void end(s)}
                >
                  {/* One's own sessions each say what ending one does (#638);
                      the admin's list of everyone's ends someone else's. */}
                  {s.current || own ? "Sign out" : "End"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
