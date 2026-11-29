"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "../ui";
import ChangePassword from "../ChangePassword";
import TwoFactor from "../TwoFactor";
import Sessions from "../Sessions";
import Passkeys from "../Passkeys";
import SecurityChecklist from "../SecurityChecklist";
import SecurityActivity from "../SecurityActivity";
import StoredCredentials from "../StoredCredentials";

export default function SecuritySection({
  twoFactorEnabled,
  onTwoFactorChange,
}: {
  // Held by the admin frame (#384, AdminContext): this page unmounts when
  // another opens, and Integrations reads the same value.
  twoFactorEnabled: boolean;
  onTwoFactorChange: (enabled: boolean) => void;
}) {
  // Bumped when the second factor turns on or off, so the checklist re-reads.
  const [version, setVersion] = useState(0);
  return (
    <>
      <Card
        title="Checklist"
        intro="What this deployment looks like from the app's side. Clear the red rows before putting the portal on a public port."
      >
        <SecurityChecklist version={version} />
      </Card>

      <Card
        title="Password"
        intro="The password used to sign in to this admin portal."
      >
        <ChangePassword />
      </Card>

      <Card
        title="Two-factor authentication"
        intro="Add a second factor — a time-based code from an authenticator app — to admin sign-in. Optional for signing in; dashboard actions on integrations need it."
      >
        <TwoFactor
          enabled={twoFactorEnabled}
          onChange={(enabled) => {
            onTwoFactorChange(enabled);
            setVersion((v) => v + 1);
          }}
        />
      </Card>

      {/* The signed-in admin's own (#572), the same card as on its account
          page: this section is where an admin looks for it. */}
      <Card
        title="Passkeys"
        intro={
          <>
            Sign in with your fingerprint, face or device PIN instead of your password and code. A passkey counts as
            two-factor on its own; your password stays as the way back in. Your API tokens are on{" "}
            <Link href="/account" className="underline underline-offset-2 hover:text-ink-80">
              your account page
            </Link>
            .
          </>
        }
      >
        <Passkeys />
      </Card>

      <Card
        title="Sessions"
        intro="Where this portal is signed in. End a session you don't recognise, or sign out everywhere else after using a shared device."
      >
        <Sessions />
      </Card>

      <Card
        title="Stored credentials"
        intro="The passwords, keys and tokens the portal keeps for integrations, alert channels, inbound webhooks, API widgets and calendars, encrypted in config.yaml so a copy of the file on its own gives none of them away."
      >
        <StoredCredentials onChange={() => setVersion((v) => v + 1)} />
      </Card>

      <Card
        title="Recent activity"
        intro="Sign-ins and the changes that matter, with where they came from. Channels with Security on are told about a sign-in from a new address, a lockout, the second factor or password changing, and actions turned on."
      >
        <SecurityActivity version={version} />
      </Card>
    </>
  );
}
