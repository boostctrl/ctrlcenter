"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "../ui";
import Sessions from "../Sessions";
import { buttonClasses } from "@/lib/buttons";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import SecurityChecklist from "../SecurityChecklist";
import SecurityActivity from "../SecurityActivity";
import StoredCredentials from "../StoredCredentials";

// What is about the site (#578): the checklist, everyone's sessions and the
// idle timeout, the stored credentials and the recent activity. An admin's
// own password, second factor and passkeys are on its account page, like
// everyone's; a short card here says so and where things stand.
export default function SecuritySection({ me }: { me: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean } }) {
  // Bumped when the stored credentials change, so the checklist re-reads.
  const [version, setVersion] = useState(0);
  const second = secondFactorSummary(me.twoFactor, me.passkeys, me.twoFactorRequired);
  const checklist = (
    <Card
      title="Checklist"
      intro="What this deployment looks like from the app's side. Clear the red rows before putting the portal on a public port."
    >
      <SecurityChecklist version={version} />
    </Card>
  );
  const sessions = (
    <Card
      title="Sessions"
      intro="Where everyone is signed in. End a session you don't recognise, and set how long an unused one lasts."
    >
      <Sessions />
    </Card>
  );
  const yours = (
    <Card title="Your sign-in" intro="Your own password, authenticator app, passkeys and API tokens are under You, like everyone's.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${second.on ? "bg-status-up" : "bg-status-warning"}`} />
          <span className={second.on ? "text-ink-90" : "text-status-warning"}>{second.text}</span>
        </p>
        <Link href="/you?section=sign-in" className={buttonClasses("ghost", "sm")}>
          Open your sign-in
        </Link>
      </div>
    </Card>
  );
  const credentials = (
    <Card
      title="Stored credentials"
      intro="The passwords, keys and tokens the portal keeps for integrations, alert channels, inbound webhooks, API widgets and calendars, encrypted in config.yaml so a copy of the file on its own gives none of them away."
    >
      <StoredCredentials onChange={() => setVersion((v) => v + 1)} />
    </Card>
  );
  const activity = (
    <Card
      title="Recent activity"
      intro="Sign-ins and the changes that matter, with where they came from. Channels with Security on are told about a sign-in from a new address, a lockout, the second factor or password changing, and actions turned on."
    >
      <SecurityActivity version={version} />
    </Card>
  );
  // Two columns of cards at their own heights, once there is room: a short
  // card beside a long one is no longer stretched to match it. Each column
  // reads top to bottom, and a card growing moves only what is under it.
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          {checklist}
          {sessions}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {yours}
          {credentials}
          {activity}
        </div>
      </div>
    </div>
  );
}
