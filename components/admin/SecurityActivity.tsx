"use client";

import { useEffect, useRef, useState } from "react";
import { EmptyState, Loading } from "@/components/kit/states";
import { useToast } from "./Toast";
import { apiErrorMessage } from "./apiError";
import { relativeTime } from "../StatusTimeline";
import { describeUserAgent } from "./Sessions";
import { sameValue } from "@/lib/same-value";
import type { SecurityEvent, SecurityEventKind } from "@/lib/security-events";

// The Recent activity card's body (#368): the latest security events,
// newest first, each as a sentence with where it came from.

const LABEL: Record<SecurityEventKind, string> = {
  "signin.ok": "Signed in",
  "signin.fail": "Failed sign-in",
  "signin.locked": "Login locked after repeated failures",
  signout: "Signed out",
  "session.ended": "Session ended",
  "sessions.ended": "Signed out everywhere else",
  "password.changed": "Password changed",
  "totp.enabled": "Two-factor authentication turned on",
  "totp.disabled": "Two-factor authentication turned off",
  "totp.codes": "New two-factor recovery codes made",
  "reauth.ok": "Confirmed password",
  "reauth.fail": "Failed confirmation",
  "password.fail": "Wrong current password",
  "session.moved": "Session used from a new address",
  "secret.revealed": "Revealed a stored secret",
  "export.secrets": "Exported with secrets",
  // Adding one is logged so too (#916).
  "integration.changed": "Integration connected, or its address or credentials changed",
  "channel.changed": "Alert channel changed",
  "actions.enabled": "Dashboard actions turned on",
  action: "Dashboard action",
  "account.created": "Account added",
  "account.changed": "Account changed",
  "account.deleted": "Account removed",
  "password.reset": "Password reset for an account",
  "group.changed": "Group changed",
  "permissions.changed": "Permissions changed",
  "key.rotated": "Encryption key for stored credentials replaced",
  "signin.provider": "Sign-in provider changed",
  "token.created": "API token made",
  "token.revoked": "API token revoked",
  "token.used": "API token used from a new address",
  "provider.linked": "Sign-in provider connected",
  "provider.unlinked": "Sign-in provider disconnected",
  "passkey.added": "Passkey added",
  "passkey.removed": "Passkey removed",
  "invite.created": "One-time sign-in link made",
  "invite.used": "Password chosen from a one-time link",
  "copy.deleted": "Old config copy deleted",
  "copy.restored": "Went back to an earlier version of the config",
  "config.imported": "Config replaced with an imported file",
};

// The entries that mean something went wrong, or that reshape the account.
const NOTABLE: ReadonlySet<SecurityEventKind> = new Set([
  "signin.fail",
  "signin.locked",
  "reauth.fail",
  "password.fail",
  "session.moved",
  "secret.revealed",
  "totp.disabled",
  "totp.codes",
  "password.changed",
  "account.created",
  "account.deleted",
  "password.reset",
  "actions.enabled",
  "export.secrets",
  "config.imported",
  "invite.created",
  "invite.used",
]);

export function describeEvent(e: SecurityEvent): string {
  const base = LABEL[e.kind] ?? e.kind;
  const times = e.count && e.count > 1 ? ` × ${e.count}` : "";
  const spread = e.addresses && e.addresses > 1 ? ` from ${e.addresses} addresses` : "";
  const targets = e.manyAccounts ? " for several accounts" : "";
  const detail = e.detail ? `: ${e.detail}` : "";
  // One with no address isn't new (#1069), though one kept from before 3.8.0
  // was marked so.
  const fresh = e.kind === "signin.ok" && e.newAddress && e.ip !== null ? " (new address)" : "";
  return `${base}${times}${spread}${targets}${detail}${fresh}`;
}

// `given`: the events as the page was drawn with them, and when, till they're
// read again.
export default function SecurityActivity({ given, version }: { given?: { events: SecurityEvent[]; at: number }; version: number }) {
  const [events, setEvents] = useState<SecurityEvent[] | null>(given?.events ?? null);
  const [now, setNow] = useState(() => given?.at ?? Date.now());
  const givenRef = useRef(given);
  const toast = useToast();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/security/events");
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          toast(apiErrorMessage(data, "Couldn't load the activity"), "error");
          return;
        }
        // As the page was just drawn: not a word of it moves (Sessions too).
        const drawn = givenRef.current;
        givenRef.current = undefined;
        if (drawn && Math.abs(Date.now() - drawn.at) < 60_000 && sameValue(data.events, drawn.events)) return;
        setEvents(data.events);
        setNow(Date.now());
      } catch {
        if (!cancelled) toast("Couldn't load the activity", "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [version, toast]);

  if (events === null) return <Loading what="the activity" rows={5} />;
  if (events.length === 0) return <EmptyState inset title="Nothing yet">Sign-ins and security changes will show here.</EmptyState>;
  return (
    <ul className="flex flex-col divide-y divide-fg/10 text-sm">
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} className="flex items-start justify-between gap-4 py-2">
          <div className="min-w-0">
            <span className={NOTABLE.has(e.kind) ? "font-medium text-ink-90" : "text-ink-80"}>
              {describeEvent(e)}
            </span>
            <p className="text-xs text-ink-45" title={e.userAgent}>
              {e.account && !e.manyAccounts ? `${e.account} · ` : ""}
              {e.ip ?? "Unknown address"} · {describeUserAgent(e.userAgent)}
            </p>
          </div>
          <time dateTime={new Date(e.at).toISOString()} className="shrink-0 text-xs text-ink-45">
            {relativeTime(e.at, now)}
          </time>
        </li>
      ))}
    </ul>
  );
}
