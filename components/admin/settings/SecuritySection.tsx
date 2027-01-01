"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "../ui";
import Sessions from "../Sessions";
import { buttonClasses } from "@/lib/buttons";
import { secondFactorSummary } from "@/lib/sign-in-summary";
import type { SecurityPageData } from "@/lib/security-page";
import SecurityChecklist from "../SecurityChecklist";
import SecurityActivity from "../SecurityActivity";
import StoredCredentials from "../StoredCredentials";
import { useAdmin } from "../AdminContext";

// What is about the site (#578): the checklist, everyone's sessions and the
// idle timeout, the stored credentials and the recent activity. An admin's
// own password, second factor and passkeys are on its account page, like
// everyone's; a short card here says so and where things stand.
export default function SecuritySection({ me, data }: { me: { twoFactor: boolean; passkeys: number; twoFactorRequired: boolean }; data: SecurityPageData }) {
  // Bumped when the stored credentials change, so the checklist re-reads.
  const [version, setVersion] = useState(0);
  const { refreshOverview } = useAdmin();
  const second = secondFactorSummary(me.twoFactor, me.passkeys, me.twoFactorRequired);
  const checklist = (
    <Card
      title="Checklist"
      intro="What this deployment looks like from the app's side. Before putting the portal on a public port, clear the red rows and have it served over HTTPS."
    >
      {/* A copy deleted there is in Recent activity and the counts (#888's try-out). */}
      <SecurityChecklist
        given={data.checklist}
        version={version}
        onChange={() => {
          setVersion((v) => v + 1);
          refreshOverview();
        }}
      />
    </Card>
  );
  const sessions = (
    <Card
      title="Sessions"
      intro="Where everyone is signed in. End a session you don't recognize, and set how long an unused one lasts."
    >
      <Sessions given={{ ...data.sessions, at: data.at }} />
    </Card>
  );
  const yours = (
    <Card title="Your sign-in" intro="Your own password, authenticator app and passkeys are under My account, like everyone's, with your API tokens.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${second.on ? "bg-status-up" : "bg-status-warning-mark"}`} />
          <span className={second.on ? "text-ink-90" : "text-status-warning"}>{second.text}</span>
        </p>
        <Link href="/account?section=sign-in" className={buttonClasses("ghost", "sm")}>
          Open your sign-in
        </Link>
      </div>
    </Card>
  );
  const credentials = (
    <Card
      title="Stored credentials"
      intro={
        <>
          The passwords, keys and tokens the portal keeps for integrations, alert channels, inbound webhooks, API widgets and
          calendars, and each account&apos;s two-factor secret, encrypted in config.yaml so a copy of the file on its own gives
          none of them away. The key here is CtrlCenter&apos;s own: a service&apos;s API key is changed on{" "}
          {/* A way there (#875): it was plain text. */}
          <Link href="/admin/integrations" className="underline underline-offset-2 hover:text-fg">
            its integration
          </Link>
          .
        </>
      }
    >
      <StoredCredentials given={data.credentials} onChange={() => setVersion((v) => v + 1)} />
    </Card>
  );
  const activity = (
    <Card
      title="Recent activity"
      intro="Sign-ins and the changes that matter, with where they came from. Channels with Security on are told about a sign-in from a new address, a lockout, the second factor or password changing, a passkey added, an export with secrets, a backup imported or an earlier version put back, and actions turned on."
    >
      <SecurityActivity given={{ events: data.events, at: data.at }} version={version} />
    </Card>
  );
  // One to a row, like every settings page's cards (#670): two columns of
  // them ended at different heights. The admin's own sign-in follows the
  // checklist, whose first row is often their second factor.
  return (
    <>
      {checklist}
      {yours}
      {sessions}
      {credentials}
      {activity}
    </>
  );
}
