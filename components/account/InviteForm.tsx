"use client";

import { WELCOME_PATH, type SignedIn } from "@/lib/after-sign-in";
import { useState, type FormEvent } from "react";
import { buttonClasses } from "@/lib/buttons";
import { TextField } from "@/components/admin/ui";

// Choosing a password from a one-time link (#579): for a new account, or
// for one whose password was lost. The link is spent when this succeeds.
export default function InviteForm({
  token,
  purpose,
  id,
  name,
  secondFactor,
}: {
  token: string;
  purpose: "invite" | "reset";
  // The account's sign-in name, and its display name when it has one.
  id: string;
  name: string;
  // The account has an authenticator or a passkey: it signs in afterwards,
  // the usual way.
  secondFactor: boolean;
}) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== again) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/invites/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as ({ error?: string; signedIn?: boolean } & SignedIn) | null;
    if (!res?.ok) {
      setBusy(false);
      setError(data?.error || "Couldn't reach CtrlCenter. Check the connection and try again.");
      return;
    }
    // Signed in: a new account on to its welcome (#644), unless a second
    // factor is required first; else on to the account page, where a
    // passkey or an authenticator can be added straight away. A full load,
    // so the page is rendered for the session that was just made.
    if (data?.signedIn) {
      const next = data.welcome && !data.mustSetUpTwoFactor ? WELCOME_PATH : "/account?section=sign-in&welcome=1";
      window.location.assign(new URL(next, window.location.origin).href);
    }
    else setDone(true);
  }

  if (done) {
    return (
      <div role="status" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
        <h1 className="text-2xl font-bold">Password set</h1>
        <p className="text-sm text-ink-80">Sign in with your new password{secondFactor ? " and your second factor" : ""}.</p>
        <a href="/login?next=/account" className={`${buttonClasses("primary")} text-center`}>
          Sign in
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="glass-card flex w-full max-w-sm flex-col gap-4 p-8">
      <h1 className="text-2xl font-bold">{purpose === "invite" ? "Welcome" : "Choose a new password"}</h1>
      <p className="text-sm text-ink-80">
        {purpose === "invite" ? "Choose the password for your account" : "For the account"}{" "}
        <strong className="text-ink-90">{name || id}</strong>
        {name ? (
          <>
            {" "}
            <span className="font-mono text-ink-60">({id})</span>
          </>
        ) : null}
        . You sign in as <strong className="font-mono text-ink-90">{id}</strong>.
      </p>
      {/* For the password manager: the name this password belongs to. */}
      <input type="text" name="username" autoComplete="username" value={id} readOnly hidden />
      <TextField
        label="New password"
        hint="At least 12 characters."
        type="password"
        autoComplete="new-password"
        autoFocus
        required
        minLength={12}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <TextField
        label="The same again"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        value={again}
        onChange={(e) => setAgain(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={buttonClasses("primary")}>
        {busy ? "Saving…" : "Set password"}
      </button>
      <p className="text-xs text-ink-50">This link works once. {secondFactor ? "You'll sign in afterwards." : "You'll be signed in when it's done."}</p>
    </form>
  );
}
