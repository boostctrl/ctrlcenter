"use client";

import Link from "next/link";
import { useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import ChangePassword from "@/components/admin/ChangePassword";
import TwoFactor from "@/components/admin/TwoFactor";
import Passkeys from "@/components/admin/Passkeys";
import ProviderLink from "@/components/account/ProviderLink";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import { Row } from "./Row";

const NOTE = "rounded-xl border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-sm text-ink-90";

// How you prove it's you (#578, #638): the second factor summed up, the
// password, the authenticator app, passkeys and a sign-in provider; and
// what an admin requires of the account (#449), or a password set for it
// that it should change first.
export default function SignInSection({
  twoFactor,
  setTwoFactor,
  codesLeft,
  passkeys,
  setPasskeys,
  required,
  mustChangePassword,
  envPassword,
  welcome,
  welcomePending = false,
  provider,
}: {
  twoFactor: boolean;
  setTwoFactor: (on: boolean) => void;
  codesLeft?: number;
  passkeys: number;
  setPasskeys: (n: number) => void;
  required: boolean;
  mustChangePassword: boolean;
  envPassword: boolean;
  welcome: boolean;
  welcomePending?: boolean;
  provider: { label: string; connected: { name: string; linkedAt: number } | null } | null;
}) {
  const second = secondFactorSummary(twoFactor, passkeys, required);
  // A password set or changed here (#909): the section said ADMIN_PASSWORD,
  // or that the password was set for you, until the page loaded again.
  const [ownPassword, setOwnPassword] = useState(false);
  const mustChange = mustChangePassword && !ownPassword;
  return (
    <>
      {/* Held for a second factor first (#449), a new account goes on to
          its welcome once it has one (#644). */}
      {welcomePending && (!required || twoFactor) && (
        <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-up/40 bg-status-up/10 px-4 py-3 text-sm text-ink-90">
          <p className="min-w-0 flex-1 basis-60">Your account is ready. A few quick choices make the dashboard yours.</p>
          <Link href="/welcome" className={buttonClasses("primary", "sm")}>
            Continue
          </Link>
        </div>
      )}
      {welcome && !mustChange && !welcomePending && (
        <p role="status" className="mb-5 rounded-xl border border-status-up/40 bg-status-up/10 px-4 py-3 text-sm text-ink-90">
          Your password is set, and you&apos;re signed in.
          {second.on ? "" : " Add an authenticator app below, so a password alone can't sign in as you."}
        </p>
      )}
      {mustChange && (
        <p role="status" className={`${NOTE} mb-5`}>
          The password you signed in with was set for you. Choose your own below before you go on.
        </p>
      )}
      {/* Held to this page until it has a second factor (#449). A passkey
          is one, but only a sign-in made with it shows it (#575). */}
      {required && !twoFactor && passkeys === 0 && (
        <p role="status" className={`${NOTE} mb-5`}>
          An admin requires two-factor authentication for your account. Set up an authenticator app or add a passkey below; until you do,
          the rest of the site stays closed to you.
        </p>
      )}
      {required && !twoFactor && passkeys > 0 && (
        <div role="status" className={`${NOTE} mb-5 flex flex-wrap items-center justify-between gap-3`}>
          <p className="min-w-0 flex-1 basis-60">
            An admin requires two-factor authentication for your account, and your passkey counts. You signed in with your password alone
            this time: sign in with the passkey to reach the rest of the site.
          </p>
          <Link href="/login" className={buttonClasses("primary", "sm")}>
            Sign in with your passkey
          </Link>
        </div>
      )}
      <p className="flex items-center gap-2 pb-5 text-sm">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${second.on ? "bg-status-up" : "bg-status-warning-mark"}`} />
        <span data-second-factor className={second.on ? "text-ink-90" : "text-status-warning"}>
          {second.text}
        </span>
      </p>
      <Row>
        <ChangePassword envPassword={envPassword} onChanged={() => setOwnPassword(true)} />
      </Row>
      <Row>
        <TwoFactor enabled={twoFactor} onChange={setTwoFactor} required={required} codesLeft={codesLeft} />
      </Row>
      <Row
        label="Passkeys"
        hint="Your fingerprint, face or device PIN instead of a password and code. Signing in with one counts as two-factor; your password stays as the way back in, and signs in alone unless the authenticator app is on too."
        stacked
      >
        <Passkeys onCount={setPasskeys} />
      </Row>
      {provider && (
        <Row label={`Sign in with ${provider.label}`} hint={`Connect your ${provider.label} account to sign in with it. Only the account connected here can.`} stacked>
          {/* No Suspense boundary: the page renders per request (#648). */}
          <ProviderLink label={provider.label} connected={provider.connected} />
        </Row>
      )}
    </>
  );
}
