"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { Button, Card } from "@/components/admin/ui";
import { ToastProvider } from "@/components/admin/Toast";
import { ConfirmProvider } from "@/components/admin/Confirm";
import ChangePassword from "@/components/admin/ChangePassword";
import TwoFactor from "@/components/admin/TwoFactor";
import Sessions from "@/components/admin/Sessions";
import ApiTokens from "@/components/admin/ApiTokens";
import Passkeys from "@/components/admin/Passkeys";
import ReauthDialog from "@/components/admin/ReauthDialog";
import { signOut } from "@/lib/sign-out";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import ProviderLink from "./ProviderLink";
import ProfileCard from "./ProfileCard";

// A signed-in account's own page (#423), and the only home for anyone's own
// sign-in, admins included (#578): its name, its password, its second
// factor and passkeys, its sessions and tokens, and a way out.

const NOTE = "rounded-xl border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-sm text-ink-90";

export default function AccountPanels({
  id,
  name,
  twoFactorEnabled,
  passkeyCount = 0,
  twoFactorRequired = false,
  mustChangePassword,
  envPassword = false,
  welcome = false,
  isAdmin = false,
  provider = null,
}: {
  // The account's sign-in name and display name, for its Profile.
  id: string;
  name: string;
  // The sign-in provider, when it's on (#555), and this account's
  // connection to it.
  provider?: { label: string; connected: { name: string; linkedAt: number } | null } | null;
  twoFactorEnabled: boolean;
  // How many passkeys the account has as the page loads; the list keeps it
  // current.
  passkeyCount?: number;
  // An admin's tokens can be given the actions scope (#538).
  isAdmin?: boolean;
  // An admin requires a second factor of this account (#449): until it has
  // one, this page is the only one it can open.
  twoFactorRequired?: boolean;
  mustChangePassword: boolean;
  // ADMIN_PASSWORD stands in for this account's password right now (#576).
  envPassword?: boolean;
  // Just arrived from an invite link (#579).
  welcome?: boolean;
}) {
  const [twoFactor, setTwoFactor] = useState(twoFactorEnabled);
  const [passkeys, setPasskeys] = useState(passkeyCount);
  const second = secondFactorSummary(twoFactor, passkeys, twoFactorRequired);
  return (
    <ToastProvider>
      <ConfirmProvider>
        {/* Making a token asks for the password again (#538). */}
        <ReauthDialog />
        <div className="flex flex-col gap-6">
          {welcome && !mustChangePassword && (
            <p role="status" className="rounded-xl border border-status-up/40 bg-status-up/10 px-4 py-3 text-sm text-ink-90">
              Your password is set, and you&apos;re signed in.
              {second.on ? "" : " Add an authenticator app below, so a password alone can't sign in as you."}
            </p>
          )}
          {mustChangePassword && (
            <p role="status" className={NOTE}>
              The password you signed in with was set for you. Choose your own below before you go on.
            </p>
          )}
          {/* Held to this page until it has a second factor (#449). A passkey
              is one, but only a sign-in made with it shows it (#575). */}
          {twoFactorRequired && !twoFactor && passkeys === 0 && (
            <p role="status" className={NOTE}>
              An admin requires two-factor authentication for your account. Set up an authenticator app or add a passkey below; until you do,
              the rest of the site stays closed to you.
            </p>
          )}
          {twoFactorRequired && !twoFactor && passkeys > 0 && (
            <div role="status" className={`${NOTE} flex flex-wrap items-center justify-between gap-3`}>
              <p className="min-w-0 flex-1 basis-60">
                An admin requires two-factor authentication for your account, and your passkey counts. You signed in with your password alone
                this time: sign in with the passkey to reach the rest of the site.
              </p>
              <Link href="/login" className={buttonClasses("primary", "sm")}>
                Sign in with your passkey
              </Link>
            </div>
          )}

          <Card title="Profile" intro="How you appear here. Your role and groups are set by an admin.">
            <ProfileCard id={id} name={name} />
          </Card>

          <Card
            title="Sign-in"
            intro="How you prove it's you. A password alone can be guessed or phished: an authenticator app makes a password sign-in ask for a code too, and a passkey signs you in without the password at all."
          >
            <p className="flex items-center gap-2 text-sm">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${second.on ? "bg-status-up" : "bg-status-warning"}`} />
              <span data-second-factor className={second.on ? "text-ink-90" : "text-status-warning"}>
                {second.text}
              </span>
            </p>
            <div className="border-t border-fg/10 pt-4">
              <ChangePassword envPassword={envPassword} />
            </div>
            <div className="border-t border-fg/10 pt-4">
              <TwoFactor enabled={twoFactor} onChange={setTwoFactor} required={twoFactorRequired} />
            </div>
            <div className="flex flex-col gap-3 border-t border-fg/10 pt-4">
              <div>
                <span className="text-sm text-ink-70">Passkeys</span>
                <p className="text-xs text-ink-40">
                  Your fingerprint, face or device PIN instead of a password and code. Signing in with one counts as two-factor;
                  your password stays as the way back in, and signs in alone unless the authenticator app is on too.
                </p>
              </div>
              <Passkeys onCount={setPasskeys} />
            </div>
            {provider && (
              <div className="flex flex-col gap-3 border-t border-fg/10 pt-4">
                <div>
                  <span className="text-sm text-ink-70">Sign in with {provider.label}</span>
                  <p className="text-xs text-ink-40">
                    Connect your {provider.label} account to sign in with it. Only the account connected here can.
                  </p>
                </div>
                <Suspense>
                  <ProviderLink label={provider.label} connected={provider.connected} />
                </Suspense>
              </div>
            )}
          </Card>

          <Card
            title="Sessions"
            intro={
              isAdmin
                ? "Where you are signed in. Only your own; Admin → Security lists everyone's."
                : "Where you are signed in. End one you don't recognise, or sign out everywhere else."
            }
          >
            <Sessions idleControl={false} signIn="/login" own />
          </Card>
          <Card
            title="API tokens"
            intro="For a script, Home Assistant or an assistant to read CtrlCenter as you, with “Authorization: Bearer <token>”. A token sees what you see, on the status and Monitor APIs only, and never changes settings or accounts."
          >
            <ApiTokens canAct={isAdmin} />
          </Card>
          <div>
            <Button type="button" variant="ghost" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </ConfirmProvider>
    </ToastProvider>
  );
}
