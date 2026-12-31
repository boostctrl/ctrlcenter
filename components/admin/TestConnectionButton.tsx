"use client";

import { useState, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { fetchConfirming } from "@/components/admin/reauth";

// The shared "test/probe" button behind the admin's connection checks (#213):
// CalendarTest, FeedTest, AlertTest, and IntegrationTest all POST a probe
// endpoint, parse a JSON result, and render a ✓/✗ outcome. This owns the
// identical loading → fetch → parse → error state machine and the canonical
// ghost/sm button (so the corners follow the design's --control-radius token
// like every other button, per CLAUDE.md). Each caller supplies its endpoint,
// request body, labels, and a renderer that turns the successful response into
// its own ✓/✗ badges; an optional `renderExtra` renders a block beneath the row
// (the RSS probe's autodiscovered-feed picker). A transport failure — a network
// error, a non-2xx like an expired session's 401, or a 2xx whose body isn't a
// JSON result — renders a standard ✗ badge so no probe ever fails silently.
export default function TestConnectionButton<T>({
  endpoint,
  body,
  label,
  ariaLabel,
  pendingLabel,
  disabled = false,
  renderResult,
  renderExtra,
  onDone,
  onResult,
  about,
}: {
  endpoint: string;
  // Omit for a bodyless POST (the alert test fires through the saved config).
  body?: unknown;
  label: string;
  // An accessible name beyond the visible label, for a row of like buttons
  // ("Send sample to Chat"); the label stays its visible prefix.
  ariaLabel?: string;
  pendingLabel: string;
  disabled?: boolean;
  renderResult: (data: T) => ReactNode;
  renderExtra?: (data: T) => ReactNode;
  // After each try, whatever came of it: for a page whose own view the
  // probe changes (a channel's Recent deliveries, #875).
  onDone?: () => void;
  // What a try that answered said, for a form that acts on it (an
  // integration's refused key, #651).
  onResult?: (data: T) => void;
  // What's tried, where the field that says so is beside it: a try of what the
  // field said before says nothing once it's changed.
  about?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(about);

  async function run() {
    if (loading) return;
    setLoading(true);
    setTried(about);
    setResult(null);
    setError(null);
    try {
      const res = await fetchConfirming(endpoint, {
        method: "POST",
        ...(body === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError((data as { error?: string } | null)?.error ?? "Request failed");
      } else if (data === null || typeof data !== "object") {
        // A 2xx that isn't a JSON result (an auth proxy's HTML page, say)
        // would otherwise settle on nothing at all (#470).
        setError("Unexpected response");
      } else {
        onResult?.(data as T);
        setResult(data as T);
      }
    } catch {
      setError("Request failed");
    } finally {
      setLoading(false);
      onDone?.();
    }
  }

  const settled = !loading && error === null && result !== null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-3">
        {/* Busy, it's aria-disabled rather than disabled: a disabled
            button drops the focus to the page (#875), where it stayed once
            the test was done. */}
        <button
          type="button"
          onClick={run}
          disabled={disabled}
          aria-disabled={loading || undefined}
          aria-label={ariaLabel}
          className={`${buttonClasses("ghost", "sm")} aria-disabled:cursor-wait aria-disabled:opacity-50`}
        >
          {loading ? pendingLabel : label}
        </button>
        {/* A live region, so the outcome is announced (#399). */}
        <span role="status" aria-live="polite" className="contents">
          {!loading && error !== null && tried === about && (
            <span className="text-xs text-status-down">✗ {error}</span>
          )}
          {settled && tried === about && renderResult(result)}
        </span>
      </div>
      {settled && renderExtra?.(result)}
    </div>
  );
}
